import test from 'node:test';
import assert from 'node:assert/strict';
import {pickRouteWaypoints} from '../module/route-picker.mjs';

class Element extends EventTarget {
    children=[];
    style={};
    classList={add:value=>{this.className=value;}};
    status={};
    attributes={};
    append(...children){
        for(const child of children){child.parent=this;this.children.push(child);}
    }
    remove(){this.parent.children=this.parent.children.filter(child=>child!==this);}
    setAttribute(key,value){this.attributes[key]=value;}
    querySelector(){return this.status;}
    closest(){return this.control;}
}
function event(type,properties={}){
    return Object.assign(new Event(type,{cancelable:true}),properties);
}
test('o seletor permanece fora do layout sem CSS e libera a camada e os cliques ao concluir ou cancelar',async()=>{
    const body=new Element(),container=new Element(),canvasElement=new Element(),sidebar=new Element();
    body.append(container);
    container.append(sidebar,canvasElement);
    const hotbar={getBoundingClientRect:()=>({top:760,height:80})};
    const doc=new EventTarget();
    doc.body=body;
    doc.defaultView=Object.assign(new EventTarget(),{innerHeight:900});
    doc.getElementById=id=>id==='interface'?container:id==='hotbar'?hotbar:null;
    doc.createElement=()=>new Element();
    doc.createElementNS=()=>new Element();
    const scene={id:'scene'};
    const board={scene,app:{canvas:canvasElement},canvasCoordinatesFromClient:p=>p,clientCoordinatesFromCanvas:p=>p};
    const listeners=new Map();
    const hooks={on:(name,callback)=>{listeners.set(name,callback);return 0;},
        off:(name,id)=>{assert.equal(id,0);listeners.delete(name);}};
    const open=()=>pickRouteWaypoints(scene,{board,doc,hooks});
    const move=()=>canvasElement.dispatchEvent(event('pointerdown',{button:0,clientX:35,clientY:46}));
    let selected=open();
    const layer=container.children.at(-1),[svg,hud]=layer.children;
    assert.deepEqual(body.children,[container]);
    assert.equal(layer.style.position,'fixed');
    assert.equal(layer.style.pointerEvents,'none');
    assert.equal(svg.style.pointerEvents,'none');
    assert.equal(hud.style.pointerEvents,'auto');
    assert.equal(hud.style.bottom,'152px');
    assert.equal(move(),false);
    hud.control={dataset:{action:'route'}};
    hud.dispatchEvent(event('click'));
    assert.deepEqual(await selected,[{x:35,y:46}]);
    assert.deepEqual(container.children,[sidebar,canvasElement]);
    assert.equal(move(),true);

    for(const cancel of [
        ()=>doc.dispatchEvent(event('keydown',{key:'Escape'})),
        ()=>canvasElement.dispatchEvent(event('contextmenu')),
        ()=>listeners.get('canvasTearDown')(),
        ()=>{const currentHud=container.children.at(-1).children[1];currentHud.control={dataset:{action:'cancel'}};currentHud.dispatchEvent(event('click'));}
    ]){
        selected=open();
        cancel();
        assert.equal(await selected,null);
        assert.deepEqual(container.children,[sidebar,canvasElement]);
        assert.equal(move(),true);
        assert.equal(listeners.size,0);
    }

    const read=board.canvasCoordinatesFromClient;
    board.canvasCoordinatesFromClient=()=>{throw Error('Falha na projeção');};
    selected=open();
    move();
    await assert.rejects(selected,/Falha na projeção/);
    board.canvasCoordinatesFromClient=read;
    assert.equal(move(),true);
    assert.deepEqual(container.children,[sidebar,canvasElement]);
});
