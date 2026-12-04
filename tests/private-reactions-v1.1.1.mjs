import assert from 'node:assert/strict';
import test from 'node:test';
import {castIsHostileMagic,committedSpellPatch,opposingDispositions} from '../module/spell-interception.mjs';
import {compileUniversalAbility,planUniversalResourceChanges} from '../module/universal-effects.mjs';
import {extraIntensiveRestResource,extraRestResource} from '../module/rest-extra-config.mjs';

test('contramágica exige magia explícita e respeita Friendly e a ativação escolhida',()=>{
 const flags={};
 const item={type:'skill',system:{props:{}},getFlag:(_scope,key)=>flags[key]};
 assert.equal(castIsHostileMagic(item),false);
 flags.spellProfileV1='spell';
 assert.equal(castIsHostileMagic(item),true);
 item.system.props.mvAreaTargetMode1='friendly';
 assert.equal(castIsHostileMagic(item),false);
 delete item.system.props.mvAreaTargetMode1;
 delete flags.spellProfileV1;
 flags.universalAbility={activations:[{id:'ritual',steps:[{damageOrigin:'magico'}]},{id:'mundano',steps:[]}]};
 assert.equal(castIsHostileMagic(item,'ritual'),true);
 assert.equal(castIsHostileMagic(item,'mundano'),false);
 flags.spellProfileV1='friendly';
 assert.equal(castIsHostileMagic(item,'ritual'),false);
});

test('contramágica não oferece reação entre aliados, invisíveis ou neutros',()=>{
 assert.equal(opposingDispositions(1,-1),true);
 assert.equal(opposingDispositions(-1,1),true);
 for(const [a,b] of [[1,1],[-1,-1],[1,0],[-1,-2],[0,0]])assert.equal(opposingDispositions(a,b),false);
});

test('interrupção usa o custo confirmado e saldo ao gravar, sem tocar em outros fluxos',()=>{
 const actor={system:{pm_atual:7,sta_atual:5,fluxoextraativo:true,fluxoextranome:'Pacto',fluxoextraatual:2}};
 const costs=[{resource:'pm',key:'pm_atual',amount:1},{resource:'pm',key:'pm_atual',amount:2},{resource:'extra',key:'fluxoextraatual',amount:1}];
 assert.deepEqual(committedSpellPatch(actor,costs),{'system.pm_atual':4,'system.fluxoextraatual':1});
 actor.system.pm_atual=2;
 assert.throws(()=>committedSpellPatch(actor,costs),/Fluxos insuficientes/);
});

test('DT do mestre precede a rolagem e duas escolhas distintas só aparecem no sucesso',async()=>{
 const opts=[{id:'resistencia',label:'Resistência'},{id:'habilidade',label:'Habilidade'},{id:'fraqueza',label:'Fraqueza'}];
 const condition=(step,field,value)=>({step,field,value,comparison:'eq'});
 const result=compileUniversalAbility({schemaVersion:1,name:'Análise',activations:[{id:'analisar',label:'Analisar',action:'bonus',steps:[
  {id:'teste',operation:'test',check:{name:'Investigação',dc:'gm',subject:'source'}},
  {id:'primeira',operation:'choice',choices:opts,privateChoice:true,resultsWhen:[condition('teste','success',true)]},
  {id:'segunda',operation:'choice',choices:opts.slice(1),privateChoice:true,after:'primeira',resultsWhen:[condition('primeira','choice','resistencia')]}
 ]}]}).activations[0];
 for(const [total,expected] of [[14,['DT','rolagem']],[15,['DT','rolagem','primeira','segunda']]]){
  const trace=[];
  await planUniversalResourceChanges(result,{},undefined,{
   requestDc:()=>{trace.push('DT');return 15;},
   performTest:(_step,dc)=>{assert.equal(dc,15);trace.push('rolagem');return {total};},
   choose:step=>{trace.push(step.id);return step.choices[0].id;}
  });
  assert.deepEqual(trace,expected);
 }
});


test('executor legado suspende a aplicação até a decisão e cobra apenas a confirmação encerrada',async()=>{
 const actor={name:'Conjurador',system:{pm_atual:7}};
 const item={type:'skill',name:'Magia de teste',uuid:'Actor.fonte.Item.elegivel',parent:actor,
  getFlag:(_scope,key)=>key==='spellProfileV1'?'spell':undefined};
 const messages=[],events=[];
 const costs=[{resource:'pm',key:'pm_atual',amount:2}];
 const {executeWithNativeSpellCheck,checkNativeSpellConfirmation}=await import('../module/spell-interception.mjs');
 const previous=Object.fromEntries(['game','foundry','ChatMessage'].map(key=>[key,globalThis[key]]));
 let reply='cancelled';
 globalThis.game={user:{id:'jogador'},combat:{started:true,scene:{id:'s'},combatant:{id:'a'},round:1,turn:0},
  users:{activeGM:{id:'mestre',query:async()=>{events.push('janela');return reply;}}}};
 globalThis.foundry={utils:{randomID:()=> 'abcdefghijklmnopqrstuvwxyz'.slice(0,16),escapeHTML:String}};
 globalThis.ChatMessage={getSpeaker:()=>({}),create:async data=>messages.push(data)};
 try{
  const run=()=>executeWithNativeSpellCheck(item,async()=>{
    events.push('confirmação');
    await checkNativeSpellConfirmation(item,costs);
    events.push('efeitos');
    return true;
  },async confirmed=>{
    actor.system.pm_atual=committedSpellPatch(actor,confirmed)['system.pm_atual'];
    events.push('débito');
    return true;
  });
  assert.equal(await run(),true);
  assert.deepEqual(events,['confirmação','janela','débito']);
  assert.equal(actor.system.pm_atual,5);
  assert.equal(messages.length,1);
  events.length=0;reply=null;
  assert.equal(await run(),true);
  assert.deepEqual(events,['confirmação','janela','efeitos']);
  assert.equal(actor.system.pm_atual,5);
 }finally{Object.assign(globalThis,previous);}
});

test('Fluxo Extra configurado para descanso intensivo conserva os quatro Fluxos',()=>{
 const system={fluxoextraativo:true,fluxoextranome:'Pontos de Pacto',fluxoextradescansomodo:'intensivo'};
 assert.equal(extraRestResource(system),null);
 assert.deepEqual(extraIntensiveRestResource(system),{label:'Pontos de Pacto',current:'fluxoextraatual',max:'fluxoextramax',extra:true});
});
