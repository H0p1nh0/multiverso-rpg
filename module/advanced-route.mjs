import {pickRouteWaypoints} from './route-picker.mjs';
import {worldRadius} from './area-targeting.mjs';
import {itemMotorConfig,parseItemCritical} from './item-motor.mjs';
import {isActionBlocked} from './action-economy.mjs';

const length=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
const pointOk=point=>Number.isFinite(point?.x)&&Number.isFinite(point?.y);
const epsilon=.001;
function intersects(a,b,rect){
    let min=0,max=1;
    for(const axis of ['x','y']){
        const delta=b[axis]-a[axis],low=rect[axis]+epsilon,high=rect[axis]+rect[axis==='x'?'w':'h']-epsilon;
        if(!delta){if(a[axis]<=low||a[axis]>=high)return false;continue;}
        const lo=(low-a[axis])/delta,hi=(high-a[axis])/delta;
        min=Math.max(min,Math.min(lo,hi));max=Math.min(max,Math.max(lo,hi));
        if(min>=max)return false;
    }
    return true;
}
export function traceRoute(origin,points,{maximum,interval,maxAttacks,bounds,blocked=()=>false,occupied=[],footprint={w:0,h:0}}){
    if(!pointOk(origin)||!Array.isArray(points)||!points.length||points.length>50||points.some(point=>!pointOk(point)))throw Error('Marque um percurso válido de até 50 pontos.');
    const checkpoints=[];
    let travelled=0,from=origin;
    for(const to of points){
        const segment=length(from,to);
        if(!segment)throw Error('Pontos consecutivos do percurso precisam ser distintos.');
        if(bounds&&!bounds(to,footprint)||blocked(from,to))throw Error('O percurso passa por uma barreira ou sai da cena.');
        if(occupied.some(rect=>intersects(from,to,{x:rect.x-footprint.w/2,y:rect.y-footprint.h/2,w:rect.w+footprint.w,h:rect.h+footprint.h})))
            throw Error('O percurso cruza um espaço ocupado.');
        if(travelled+segment>maximum+epsilon)throw Error('O percurso excede a distância total.');
        while(checkpoints.length<maxAttacks&&(checkpoints.length+1)*interval<=travelled+segment+epsilon){
            const ratio=Math.min(1,((checkpoints.length+1)*interval-travelled)/segment);
            checkpoints.push({x:from.x+(to.x-from.x)*ratio,y:from.y+(to.y-from.y)*ratio});
        }
        travelled+=segment;from=to;
    }
    return {checkpoints,travelled};
}
export function routeTargets(checkpoints,selection,targets,reach,{distinct=true}={}){
    if(!Array.isArray(selection)||selection.length!==checkpoints.length)throw Error('A seleção do percurso mudou.');
    const hits=[];
    for(const [index,id] of selection.entries()){
        if(!id)continue;
        const target=targets.find(candidate=>candidate.id===id);
        if(!target||length(target.center,checkpoints[index])>reach+epsilon)throw Error('Um alvo está fora do alcance do ponto de ataque.');
        if(distinct&&hits.some(hit=>hit.actorUuid===target.actorUuid))throw Error('Os alvos precisam ser distintos.');
        hits.push({actorUuid:target.actorUuid,checkpoint:index});
    }
    return hits;
}
const centerOf=(token,grid)=>({x:token.document.x+token.document.width*grid/2,y:token.document.y+token.document.height*grid/2});
const esc=value=>foundry.utils.escapeHTML(String(value));
async function chooseRouteMode(actor,hasMap){
    return foundry.applications.api.DialogV2.wait({window:{title:'Movimentação da habilidade'},content:`<p>${esc(actor.name)}</p>`,
        buttons:[...(hasMap?[{action:'map',label:'Traçar no mapa',callback:()=>'map'}]:[]),
            {action:'manual',label:'Teatro da mente',callback:()=>'manual'},
            {action:'cancel',label:'Cancelar',callback:()=>null}],rejectClose:false});
}
async function chooseTargets(checkpoints,available,reach,route){
    if(!checkpoints.length)return [];
    const rows=checkpoints.map((point,i)=>{
        const matches=available.filter(target=>!point||length(target.center,point)<=reach+epsilon);
        return `<label>Ataque ao completar ${(i+1)*route.interval} m<select name="hit-${i}"><option value="">Sem ataque</option>${matches.map(target=>
            `<option value="${esc(target.id)}">${esc(target.name)}</option>`).join('')}</select></label>`;
    }).join('');
    return foundry.applications.api.DialogV2.wait({window:{title:'Alvos do percurso'},content:rows,buttons:[
        {action:'confirm',label:'Confirmar alvos',callback:(_e,b,d)=>checkpoints.map((_,i)=>(b.form??d.element).querySelector(`[name="hit-${i}"]`)?.value??'')},
        {action:'cancel',label:'Cancelar',callback:()=>null}],rejectClose:false});
}
function mapContext(actor,scene,token){
    const grid=scene.grid.size,footprint={w:token.document.width*grid,h:token.document.height*grid};
    const tokens=canvas.tokens.placeables.filter(other=>other.id!==token.id&&other.actor&&other.document.elevation===token.document.elevation);
    const targets=tokens.map(other=>({id:other.id,actorUuid:other.actor.uuid,name:other.actor.name,center:centerOf(other,grid),actor:other.actor}));
    const occupied=tokens.map(other=>({x:other.document.x,y:other.document.y,w:other.document.width*grid,h:other.document.height*grid}));
    const bounds=(point,size)=>scene.dimensions.sceneRect.contains(point.x-size.w/2,point.y-size.h/2)&&
        scene.dimensions.sceneRect.contains(point.x+size.w/2-epsilon,point.y+size.h/2-epsilon);
    const blocked=(from,to)=>token.checkCollision(to,{origin:from,type:'move',mode:'any'});
    return {origin:centerOf(token,grid),targets,occupied,bounds,blocked,footprint};
}
export function routeWeapon(actor,route){
    const restrained=new Set(['unconscious','inconsciente','incapacitated','incapacitado','dead','morto','morrendo']);
    const conditions=Array.from(actor.effects??[]).filter(effect=>!effect.disabled&&!effect.isSuppressed).map(effect=>String(effect.name??'').toLowerCase().trim());
    if(actor.system?.pv_atual<=0||[...Array.from(actor.statuses??[]),...conditions].some(status=>restrained.has(status))||isActionBlocked(actor,'movimento'))throw Error('Uma condição impede o deslocamento da habilidade.');
    const items=Array.from(actor.items??[]).filter(item=>item.type==='equipamento'&&item.system.equipado&&itemMotorConfig(item).enableAttack);
    const weapon=items.find(item=>!route.weaponType||itemMotorConfig(item).damageType===route.weaponType);
    if(route.weaponType&&!weapon)throw Error('Equipe uma arma do tipo exigido pelo percurso.');
    return route.weaponCritical&&weapon?parseItemCritical(itemMotorConfig(weapon).critical):null;
}
export async function planRoute(actor,route,record){
    const critical=routeWeapon(actor,route);
    const scene=globalThis.canvas?.scene;
    const tokens=(globalThis.canvas?.tokens?.placeables??[]).filter(t=>t.actor?.uuid===actor.uuid);
    const token=tokens.find(t=>t.controlled)??(tokens.length===1?tokens[0]:null);
    const mode=await record('route-mode',()=>chooseRouteMode(actor,!!scene&&!!token?.document.isOwner));
    if(!mode)return null;
    if(mode==='manual'){
        const distance=await record('route-manual-distance',()=>foundry.applications.api.DialogV2.wait({window:{title:'Distância em teatro da mente'},
            content:`<label>Distância validada pelo mestre (m)<input type="number" name="distance" min="0" max="${route.distance}" step="0.5" value="${route.distance}"></label>`,
            buttons:[{action:'continue',label:'Continuar',callback:(_e,b,d)=>Number((b.form??d.element).querySelector('[name="distance"]').value)}],rejectClose:false}));
        if(distance===null||distance===undefined)return null;
        if(!Number.isFinite(distance)||distance<0||distance>route.distance)throw Error('Distância narrativa inválida.');
        const count=Math.min(route.maxAttacks,Math.floor(distance/route.interval));
        const targets=Array.from(new Map([...Array.from(game.actors??[]),...Array.from(game.combat?.combatants??[]).map(member=>member.actor)]
            .filter(a=>a?.uuid!==actor.uuid&&a?.isOwner).map(a=>[a.uuid,{id:a.uuid,name:a.name,actor:a}])).values());
        const selected=await record('route-targets',()=>chooseTargets(Array(count).fill(null),targets,0,route));
        if(!selected)return null;
        const hits=selected.filter(Boolean).map(id=>targets.find(t=>t.id===id)?.actor);
        if(hits.some(a=>!a)||route.distinct!==false&&new Set(hits.map(a=>a.uuid)).size!==hits.length)throw Error('Escolha destinatários distintos e disponíveis.');
        return {actors:hits,critical,distance,mode:'manual'};
    }
    if(!scene||!token?.document.isOwner)throw Error('O token original do percurso não está disponível.');
    const unit=worldRadius({value:1,unit:'m'},scene);
    const points=await record('route-points',()=>pickRouteWaypoints(scene));
    if(!points)return null;
    const snapshot=await record('route-source',()=>({scene:scene.id,uuid:token.document.uuid,x:token.document.x,y:token.document.y}));
    const trace=()=>{
        if(canvas.scene?.id!==snapshot.scene||token.document.uuid!==snapshot.uuid||token.document.x!==snapshot.x||token.document.y!==snapshot.y)
            throw Error('A cena ou posição inicial do percurso mudou.');
        const context=mapContext(actor,scene,token);
        return {...context,...traceRoute(context.origin,points,{...context,maximum:route.distance*unit,interval:route.interval*unit,maxAttacks:route.maxAttacks})};
    };
    const computed=trace();
    const selected=await record('route-targets',()=>chooseTargets(computed.checkpoints,computed.targets,route.reach*unit,route));
    if(!selected)return null;
    const validate=()=>{
        routeWeapon(actor,route);
        const current=trace();
        return routeTargets(current.checkpoints,selected,current.targets,route.reach*unit,route);
    };
    const hits=validate();
    const waypoints=points.map(point=>({x:Math.round(point.x-computed.footprint.w/2),y:Math.round(point.y-computed.footprint.h/2),action:'walk'}));
    const {x,y}=waypoints.at(-1);
    return {actors:hits.map(hit=>computed.targets.find(target=>target.actorUuid===hit.actorUuid).actor),
        critical,distance:computed.travelled/unit,mode:'map',
        move:{token:token.document,sceneId:scene.id,before:{x:snapshot.x,y:snapshot.y},after:{x,y},waypoints,validate,mode:'route'}};
}

export async function planDisarm(actor,record){
    const arms=Array.from(actor.items??[]).filter(item=>item.type==='equipamento'&&item.system.equipado&&itemMotorConfig(item).enableAttack&&!itemMotorConfig(item).naturalProgression);
    if(!arms.length)return null;
    const choice=await record(()=>arms.length===1?arms[0].id:foundry.applications.api.DialogV2.wait({
        window:{title:'Desarmar '+actor.name},content:`<label>Arma equipada<select name="disarm">${arms.map(item=>
            `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select></label>`,
        buttons:[{action:'apply',label:'Desarmar',callback:(_e,b,d)=>(b.form??d.element).querySelector('[name="disarm"]').value},
            {action:'cancel',label:'Cancelar',callback:()=>null}],rejectClose:false}));
    if(!choice)throw Error('Desarme cancelado.');
    const item=arms.find(entry=>entry.id===choice);
    if(!item)throw Error('A arma escolhida está indisponível.');
    return {item,actorUuid:actor.uuid};
}
