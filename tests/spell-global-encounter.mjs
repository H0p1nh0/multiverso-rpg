import assert from 'node:assert/strict';
import test from 'node:test';
import {interceptSpell,spellCombatScene} from '../module/spell-interception.mjs';
import {tokenDocumentDistance} from '../module/creature-bonds.mjs';

const scene=id=>({id,grid:{size:100,distance:1.5,units:'m'}});
const token=(actor,parent,x=0)=>({actor,parent,x,y:0,width:1,height:1});

test('combate global usa o token do conjurador no turno, ainda que a cena visualizada seja outra',()=>{
 const map=scene('arena'),other=scene('outro'),caster={uuid:'Actor.conjurador'};
 const turn={token:token(caster,map)},duplicate={token:token(caster,other)};
 assert.equal(spellCombatScene({scene:null,combatant:turn,combatants:[duplicate,turn]},caster,other.id),map);
 assert.equal(spellCombatScene({scene:other,combatant:turn,combatants:[duplicate,turn]},caster,map.id),other);
});

test('uma conjuração fora do próprio turno localiza o combatente autorizado na cena correta',()=>{
 const map=scene('arena'),other=scene('outro'),caster={uuid:'Actor.conjurador'},reactor={uuid:'Actor.reator'};
 const turn={token:token(caster,map)},duplicate={token:token(caster,other)};
 const combat={scene:null,combatants:[duplicate,turn],combatant:{token:token(reactor,map)}};
 assert.equal(spellCombatScene(combat,caster,map.id),map);
 assert.equal(spellCombatScene(combat,caster,'ignorada'),null);
 assert.equal(spellCombatScene({...combat,combatants:[turn]},caster,other.id),map);
});

test('alcance usa os documentos do mesmo mapa e os seus metros por quadrado',()=>{
 const map=scene('arena'),other=scene('outro'),caster={uuid:'Actor.uri'},reactor={uuid:'Actor.mason'};
 assert.ok(Math.abs(tokenDocumentDistance(token(caster,map),token(reactor,map,600))-9)<1e-9);
 assert.ok(Math.abs(tokenDocumentDistance(token(caster,map),token(reactor,map,700))-10.5)<1e-9);
 assert.equal(tokenDocumentDistance(token(caster,map),token(reactor,other,100)),Infinity);
});

test('a confirmação de uma magia em combate global encaminha o pedido ao mestre',async()=>{
 const map=scene('arena'),caster={uuid:'Actor.conjurador'};
 const turn={id:'conjurador',token:token(caster,map)};
 const received=[];
 const original={game:globalThis.game,foundry:globalThis.foundry};
 globalThis.game={combat:{started:true,scene:null,id:'global',round:2,turn:0,combatant:turn,combatants:[turn]},
  user:{id:'owner'},users:{activeGM:{id:'gm',query:async (_name,message)=>{received.push(message);return 'partial';}}}};
 globalThis.foundry={utils:{randomID:()=> 'abcdefghijklmnop'}};
 const item={uuid:'Actor.conjurador.Item.magia',type:'skill',parent:caster,getFlag:(_scope,key)=>key==='spellProfileV1'?'spell':undefined};
 try{
  assert.equal(await interceptSpell(item), 'partial');
  assert.deepEqual(received.map(({scene,tick,item})=>[scene,tick,item]),[['arena','global:2:0:conjurador',item.uuid]]);
 }finally{Object.assign(globalThis,original);}
});
