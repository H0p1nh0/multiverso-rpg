const activePickers=new WeakSet();
const svgNS='http://www.w3.org/2000/svg';

export function pickRouteWaypoints(scene,{board=globalThis.canvas,doc=globalThis.document,hooks=globalThis.Hooks}={}){
    const canvasElement=board?.app?.canvas??board?.app?.view;
    const container=doc?.getElementById('interface')??doc?.body;
    if(!container||!canvasElement||typeof board.canvasCoordinatesFromClient!=='function'||
        typeof board.clientCoordinatesFromCanvas!=='function')throw Error('Abra uma cena ativa para traçar o percurso.');
    if(activePickers.has(doc))throw Error('Já existe um percurso sendo selecionado nesta janela.');

    const layer=doc.createElement('div'),hud=doc.createElement('div');
    const svg=doc.createElementNS(svgNS,'svg'),line=doc.createElementNS(svgNS,'polyline');
    layer.className='mv-route-selection';
    hud.className='mv-route-picker';
    svg.classList.add('mv-route-overlay');
    svg.setAttribute('aria-hidden','true');
    line.setAttribute('stroke','#ffd377');
    line.setAttribute('stroke-width','4');
    line.setAttribute('fill','none');
    svg.append(line);
    // Foundry's game layout is flex. Set layout and hit testing before mounting,
    // including when the system stylesheet is still unavailable.
    Object.assign(layer.style,{position:'fixed',inset:'0',pointerEvents:'none',zIndex:'10000'});
    Object.assign(svg.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
    Object.assign(hud.style,{position:'absolute',left:'50%',bottom:'1rem',transform:'translateX(-50%)',
        width:'max-content',maxWidth:'calc(100% - 2rem)',pointerEvents:'auto'});
    hud.innerHTML='<span role="status">Clique no mapa para adicionar pontos.</span><button type="button" data-action="undo">Desfazer ponto</button><button type="button" data-action="route">Concluir percurso</button><button type="button" data-action="cancel">Cancelar percurso</button>';
    layer.append(svg,hud);

    const viewport=doc.defaultView,points=[],controller=new AbortController();
    const capture={capture:true,signal:controller.signal};
    const listen={signal:controller.signal};
    let hookId;
    activePickers.add(doc);
    return new Promise((resolve,reject)=>{
        const finish=(value,error)=>{
            if(controller.signal.aborted)return;
            controller.abort();
            if(hookId!==undefined)hooks.off('canvasTearDown',hookId);
            layer.remove();
            activePickers.delete(doc);
            if(error)reject(error);
            else resolve(value);
        };
        const cancel=()=>finish(null);
        const draw=()=>{
            line.setAttribute('points',points.map(point=>{
                const client=board.clientCoordinatesFromCanvas(point);
                return client.x+','+client.y;
            }).join(' '));
            hud.querySelector('[role="status"]').textContent=points.length?points.length+' ponto(s) adicionados.':'Clique no mapa para adicionar pontos.';
        };
        const positionHud=()=>{
            const hotbar=doc.getElementById('hotbar')?.getBoundingClientRect();
            if(hotbar?.height&&hotbar.top>0&&viewport)
                hud.style.bottom=Math.max(16,viewport.innerHeight-hotbar.top+12)+'px';
            draw();
        };
        const run=work=>event=>{
            try{work(event);}catch(error){finish(null,error);}
        };
        try{
            container.append(layer);
            positionHud();
            hookId=hooks?.on?.('canvasTearDown',cancel);
            canvasElement.addEventListener('pointerdown',run(event=>{
                if(board.scene?.id!==scene.id){cancel();return;}
                if(event.button!==0)return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if(points.length>=50)return;
                const position=board.canvasCoordinatesFromClient({x:event.clientX,y:event.clientY});
                const point=board.grid?.getCenterPoint?.(position)??position;
                if(!Number.isFinite(point?.x)||!Number.isFinite(point?.y))return;
                points.push({x:Math.round(point.x),y:Math.round(point.y)});
                draw();
            }),capture);
            canvasElement.addEventListener('contextmenu',event=>{
                event.preventDefault();
                event.stopImmediatePropagation();
                cancel();
            },capture);
            doc.addEventListener('keydown',event=>{
                if(event.key!=='Escape')return;
                event.preventDefault();
                event.stopImmediatePropagation();
                cancel();
            },capture);
            hud.addEventListener('click',run(event=>{
                const action=event.target.closest?.('button[data-action]')?.dataset.action;
                if(action==='undo'){points.pop();draw();}
                else if(action==='route'&&points.length)finish(points);
                else if(action==='cancel')cancel();
            }),listen);
            viewport?.addEventListener('resize',run(positionHud),listen);
            viewport?.addEventListener('pagehide',cancel,listen);
        }catch(error){finish(null,error);}
    });
}
