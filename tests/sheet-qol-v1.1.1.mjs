import test from 'node:test';
import assert from 'node:assert/strict';
import {availableSheetTab,isLiveSheetField,saveSheetView,sheetView} from '../module/actor-sheet-view.mjs';
import {abilitySortUpdates,compareAbilities} from '../module/ability-order.mjs';
import {movePortrait,normalizePortraitFrame,originalPortraitFrame,applyPortraitFrame} from '../module/portrait-frame.mjs';

test('enquadramento legado permanece intacto e uma imagem nova começa com o recorte original',()=>{
    const image={style:{}};
    const actor={img:'portrait.webp',getFlag:()=>null};
    applyPortraitFrame(actor,image);
    assert.deepEqual(image.style,{});
    actor.getFlag=()=>({image:'old.webp',x:0.8,y:0.9,zoom:2});
    applyPortraitFrame(actor,image);
    assert.deepEqual(image.style,{});
    actor.getFlag=()=>({image:actor.img,x:0.8,y:0.9,zoom:2});
    applyPortraitFrame(actor,image);
    assert.equal(image.style.transform,'scale(2)');
    assert.equal(image.style.objectPosition,'80% 90%');
});

test('movimento se adapta às proporções, limita o zoom e cobre o quadro em ambos os eixos',()=>{
    const landscape={width:200,height:240,imageWidth:600,imageHeight:300};
    assert.deepEqual(movePortrait(originalPortraitFrame,999,-999,landscape),{x:0,y:0.27,zoom:1});
    assert.deepEqual(movePortrait({...originalPortraitFrame,zoom:2},999,-999,landscape),{x:0,y:1,zoom:2});
    assert.deepEqual(normalizePortraitFrame({x:-1,y:8,zoom:Infinity}),{x:0,y:1,zoom:1});
    assert.deepEqual(normalizePortraitFrame({x:0.5,y:0.27,zoom:10}),{x:0.5,y:0.27,zoom:3});
});

const user=()=>{
    const stored={};
    const writes=[];
    return {writes,getFlag:()=>stored,update:async patch=>{
        writes.push(patch);
        for(const [path,value] of Object.entries(patch)){
            const [, , , actor, field]=path.split('.');
            (stored[actor]??={})[field]=value;
        }
    }};
};

test('preferências são individuais por usuário e Actor, com validação de aba e sem gravação redundante',async()=>{
    const gm=user(),player=user(),a={uuid:'Actor.a'},b={uuid:'Actor.b'};
    await saveSheetView(gm,a,'tab','habilidades');
    await saveSheetView(gm,a,'tab','habilidades');
    await saveSheetView(gm,a,'abilityTab','tecnica');
    await saveSheetView(player,a,'tab','combate');
    await saveSheetView(gm,b,'editing',true);
    assert.equal(gm.writes.length,3);
    assert.deepEqual(sheetView(gm,a),{tab:'habilidades',abilityTab:'tecnica'});
    assert.deepEqual(sheetView(player,a),{tab:'combate'});
    assert.deepEqual(sheetView(gm,b),{editing:true});
    assert.equal(availableSheetTab('apagada',['geral','combate'],'geral'),'geral');
});

test('preferências rápidas mantêm a seleção mais recente durante gravações pendentes',async()=>{
    const gm=user(),actor={uuid:'Actor.a'};
    const saves=['combate','geral','combate'].map(tab=>saveSheetView(gm,actor,'tab',tab));
    assert.equal(sheetView(gm,actor).tab,'combate');
    await Promise.all(saves);
    assert.equal(sheetView(gm,actor).tab,'combate');
    assert.equal(gm.writes.length,3);
});

test('o conjunto de campos jogáveis inclui Fluxo Extra e preserva os valores estruturais',()=>{
    for(const key of ['pv_atual','pm_atual','sta_atual','san_atual','fluxoextraatual'])assert.equal(isLiveSheetField(key),true);
    for(const key of ['pv_max','forcanumero','fluxoextramax','fluxoextranome','notaspersonagem','name'])assert.equal(isLiveSheetField(key),false);
});

test('ordenação chama o algoritmo nativo só para registros elegíveis e gera apenas atualizações de sort',()=>{
    const a={id:'a',name:'Alfa',type:'skill',sort:0,system:{props:{custo:2}}};
    const b={id:'b',name:'Beta',type:'skill',sort:0};
    const c={id:'c',name:'Charlie',type:'skill',sort:0};
    const d={id:'d',name:'Delta',type:'tecnica',sort:0};
    const list=[c,d,b,a];
    const sorter=(from,options)=>{
        assert.deepEqual([from,options.target,options.siblings,options.sortBefore],[c,a,[a,b],true]);
        return [{target:c,update:{sort:-100000}},{target:a,update:{sort:0}}];
    };
    assert.deepEqual(abilitySortUpdates(list,'c','a',true,sorter),[{_id:'c',sort:-100000}]);
    assert.deepEqual(abilitySortUpdates(list,'a','d',true,sorter),[]);
    assert.deepEqual(abilitySortUpdates(list,'a','b',true,sorter),[]);
    assert.deepEqual(a.system,{props:{custo:2}});
    assert.deepEqual([c,a,b].sort(compareAbilities).map(x=>x.id),['a','b','c']);
});
