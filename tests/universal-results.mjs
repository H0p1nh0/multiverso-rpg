import assert from 'node:assert/strict';
import test from 'node:test';
import {compileUniversalAbility,planUniversalResourceChanges} from '../module/universal-effects.mjs';
import {attackResult,naturalD20} from '../module/universal-results.mjs';
import {editAdvancedAbility,renderUniversalStep} from '../module/universal-advanced-editor.mjs';
import {verifiedStageReply} from '../module/universal-resistance-chat.mjs';
import {narrativeCommitted,narrativeCommitPatch,readNarrativeDraft,writeNarrativeDraft} from '../module/universal-narrative.mjs';

const make=(steps,extra={})=>({schemaVersion:1,name:'Encadeamento',activations:[{id:'ativa',label:'Ativar',action:'livre',steps,...extra}]});
const activation=(steps,extra)=>compileUniversalAbility(make(steps,extra)).activations[0];
const branch=(step,field,value,comparison='eq',extra={})=>({step,field,value,comparison,...extra});
const check=(id,name,dc,extra={})=>({id,operation:'test',check:{name,dc},...extra});
const condition=(id,name,extra={})=>({id,operation:'condition',condition:{name,reapply:'refresh',duration:{kind:'scene'}},...extra});
const attack=(id,hits=1)=>({id,hits,recipient:'selected',operation:'damage',resource:'pv',value:6,
 damageType:'cortante',opposed:{attack:'Cortantes',defense:'Agilidade',tie:'defender',criticalThreshold:18}});

test('um único teste de Vontade seleciona o débito; saldo e margem são reutilizados',async()=>{
 const plan=activation([check('vontade','Vontade',15),
  {id:'sucesso',operation:'spend',resource:'pm',value:'@pm',resultsWhen:[branch('vontade','success',true)]},
  {id:'falha',operation:'spend',resource:'pm',value:'@pm - 1',resultsWhen:[branch('vontade','margin',0,'lt')]}
 ]);
 for(const [total,natural,pm] of [[14,10,1],[15,11,0],[23,19,0]]){
  let calls=0;const ledger=new Map();
  assert.deepEqual(await planUniversalResourceChanges(plan,{pm:7,pm_max:10},undefined,{
    performTest:()=>{calls++;return {total,natural};},outcomeLedger:ledger
  }),{pm});
  assert.equal(calls,1);
  assert.deepEqual(ledger.get('vontade')[0],{total,natural,success:pm===0,failure:pm===1,margin:total-15});
 }
});

test('dado natural e defesa decidem por golpe; valor de dano e alvos são independentes',async()=>{
 const plan=activation([attack('golpe',2),
  condition('abertura','Abertura',{recipient:'selected',forEachHit:'golpe',
   resultsWhen:[branch('golpe','natural',15,'gte'),branch('golpe','defended',true)]}),
  {id:'dreno',operation:'spend',recipient:'selected',resource:'pm',value:'@resultado_dano[golpe]',forEachHit:'golpe',
   resultsWhen:[branch('golpe','success',true)]}
 ],{maxTargets:2});
 const rolls=[
  [
   attackResult({total:20,natural:15},21,{hit:false}),
   attackResult({total:23,natural:18},19,{hit:true,criticalThreshold:18})
  ],
  [
   attackResult({total:20,natural:14},24,{hit:false}),
   attackResult({total:20,natural:19},22,{hit:false})
  ]
 ];
 for(const [index,hits] of rolls.entries()){
  const ledger=new Map(),applied=[],damages=[],opposedIndices=[];
  const patch=await planUniversalResourceChanges(plan,{pm:10,pm_max:10},undefined,{
   outcomeLedger:ledger,oppose:(_step,i)=>{opposedIndices.push(i);return hits[i];},onCondition:c=>applied.push(c.id),manualDamage:(n)=>damages.push(n)
  });
  assert.deepEqual(opposedIndices,[0,1]);
  assert.deepEqual(applied,['abertura']); // há uma abertura diferente por destinatário
  assert.deepEqual(damages,index===0?[6]:[]);
  assert.deepEqual(patch,index===0?{pm:4}:{});
  assert.equal(ledger.get('golpe')[1].critical,index===0);
  const opened=ledger.get('abertura');
  assert.equal(opened[index]?.success,true);
  assert.equal(opened[1-index],undefined);
 }
});

test('disputa encadeia escolha ou um teste do conjurador conforme a ramificação',async()=>{
 const selected={recipient:'selected'};
 const plan=activation([
  {id:'forca',operation:'contest',...selected,opposed:{attack:'Força',defense:'Força',tie:'defender'}},
  {id:'escolha',operation:'choice',...selected,choices:[{id:'empurrar',label:'Empurrar'},{id:'desarmar',label:'Desarmar'}],
   resultsWhen:[branch('forca','success',true)]},
  {id:'empurrao',operation:'teleport',...selected,distance:1.5,resultsWhen:[branch('escolha','choice','empurrar')]},
  condition('desarme','Desarme',{...selected,resultsWhen:[branch('escolha','choice','desarmar')]}),
  check('acrobacia','Acrobacia',15,{...selected,check:{name:'Acrobacia',dc:15,subject:'source'},resultsWhen:[branch('forca','failure',true)]})
 ],{maxTargets:1});
 for(const [won,chosen,expected] of [[true,'desarmar',['escolha','desarme']],[true,'empurrar',['escolha','empurrao']],[false,null,['source']]]){
  const steps=[];
  await planUniversalResourceChanges(plan,{},undefined,{
   oppose:()=>attackResult({total:won?20:10,natural:10},15,{hit:won}),
   choose:()=>{steps.push('escolha');return chosen;},onCondition:step=>steps.push(step.id),teleport:step=>steps.push(step.id),
   performTest:step=>{steps.push(step.check.subject);return {total:12,natural:4};}
  });
  assert.deepEqual(steps,expected);
 }
});

test('crítico confirmado exige um teste separado; limite vale para a ativação inteira',async()=>{
 const plan=activation([attack('ataque',2),check('resistencia','Resistência',15,{
  recipient:'selected',forEachHit:'ataque',limitOnce:'sangramento',resultsWhen:[branch('ataque','critical',true)]
 }),condition('cond','Sangrando',{recipient:'selected',forEachHit:'ataque',resultsWhen:[branch('resistencia','failure',true)]})],{maxTargets:2});
 let rolled=0,conditionCount=0;const usedBranches=new Set();
 for(const target of [1,2]){
  await planUniversalResourceChanges(plan,{},undefined,{
   usedBranches,oppose:()=>attackResult({total:20,natural:19},12,{hit:true,criticalThreshold:18}),
   manualDamage:()=>{},performTest:()=>{rolled++;return {total:12,natural:7};},onCondition:()=>conditionCount++
  });
 }
 assert.equal(rolled,1);assert.equal(conditionCount,1);
});

test('invocação pode seguir um teste confirmado sem ler o saldo de Mana como atalho',async()=>{
 const plan=activation([check('vontade','Vontade',15),
  {id:'invocar',operation:'summon',summon:{actorUuid:'Actor.LabNPC',range:3,kind:'rounds',rounds:1},
   resultsWhen:[branch('vontade','success',true)]}
 ]);
 for(const total of [14,15]){
  let summoned=0;
  await planUniversalResourceChanges(plan,{},undefined,{performTest:()=>({total,natural:12}),summon:()=>summoned++});
  assert.equal(summoned,total===15?1:0);
 }
});

test('rejeita referência futura, campo inexistente, alternativa desconhecida e golpe fora do intervalo',()=>{
 const prior=attack('ataque');
 for(const rule of [branch('futura','critical',true),branch('ataque','choice','inexistente'),branch('ataque','natural',15,'gte',{hit:2})]){
  assert.throws(()=>activation([prior,condition('cond','Condição',{recipient:'selected',resultsWhen:[rule]})],{maxTargets:1}),/anterior|fornece|existe/);
 }
 assert.throws(()=>activation([check('vontade','Vontade',15),{id:'dano',operation:'damage',resource:'pv',
  damageType:'fisico',value:'@resultado_dano[vontade]'}]),/referência/);
});

test('editores apresentam os mesmos dados e permitem selecionar a condição e o golpe',()=>{
 const data=make([attack('ataque',2),condition('cond','Sangrando',{recipient:'selected'})],{maxTargets:1});
 const base='activations.0.steps.1.resultsWhen';
 editAdvancedAbility(data,{dataset:{list:base,listAction:'result-rule'}});
 const change=(key,value,kind)=>editAdvancedAbility(data,{dataset:{path:base+'.0.'+key,kind},value});
 change('field','natural');
 change('comparison','gte');
 change('value','15','number');
 change('hit','2');
 const rule=data.activations[0].steps[1].resultsWhen[0];
 assert.deepEqual(rule,branch('ataque','natural',15,'gte',{hit:2}));
 assert.doesNotThrow(()=>compileUniversalAbility(data));
 for(const simple of [true,false]){
  const html=renderUniversalStep(data,0,1,{simple});
  assert.match(html,/Resultados de etapas anteriores/);
  assert.match(html,/Dado natural/);
  assert.match(html,/Golpe 2/);
 }
});

test('resultado da vantagem usa o d20 ativo; resposta recuperável depende do ator, card e opções',()=>{
 const die={faces:20,results:[{result:1,active:false,discarded:true},{result:18,active:true}]};
 const roll={total:21,dice:[die,{faces:6,results:[{result:3,active:true}]}]};
 assert.equal(naturalD20(roll),18);
 const owner={id:'owner'}, stranger={id:'stranger'}, actor={id:'actor',testUserPermission:user=>user.id===owner.id};
 const request={id:'req',cardId:'card'};
 const message={author:owner,speaker:{actor:'actor'},rolls:[roll],
  getFlag:(_ns,key)=>key==='universalResistanceReply'?{id:'req',cardId:'card',choice:'keep'}:'req'};
 assert.deepEqual(verifiedStageReply(request,message,actor),{total:21,natural:18});
 assert.equal(verifiedStageReply({...request,choices:[{id:'keep'}]},message,actor),'keep');
 assert.equal(verifiedStageReply({...request,choices:[{id:'other'}]},message,actor),null);
 assert.equal(verifiedStageReply(request,{...message,author:stranger},actor),null);
 assert.equal(verifiedStageReply({...request,cardId:'outro'},message,actor),null);
});

test('rascunho persistido mantém resultado e evita segunda confirmação depois da retomada',async()=>{
 const settings=new Map([['multiverso-rpg.universalNarrativeDrafts',{}]]);
 globalThis.game={settings:{settings,get:(scope,key)=>settings.get(scope+'.'+key),set:async(scope,key,value)=>settings.set(scope+'.'+key,structuredClone(value))}};
 const item={id:'item',uuid:'Actor.a.Item.item'};
 const draft={id:'execucao',context:'configuração',decisions:{vontade:{total:17,natural:12},choice:'guardar'}};
 await writeNarrativeDraft(item,null,draft);
 assert.deepEqual(readNarrativeDraft(item),draft);
 await assert.rejects(writeNarrativeDraft(item,null,{...draft,id:'outro'}),/outra sessão/);
 const actor={getFlag:()=>({item:'execucao'})};
 assert.deepEqual(narrativeCommitPatch(item,draft),{'flags.multiverso-rpg.universalNarrativeReceipts.item':'execucao'});
 assert.equal(narrativeCommitted(actor,item,readNarrativeDraft(item)),true);
});
