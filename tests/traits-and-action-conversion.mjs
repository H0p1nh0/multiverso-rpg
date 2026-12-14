
import test from 'node:test';
import assert from 'node:assert/strict';
import {abilityAction,naturalDamageDice,naturalBlockBonus,naturalFailedBlockReduction,resourceDamageReduction,extraRestLoss} from '../module/configurable-combat.mjs';
import {compileUniversalAbility,planUniversalResourceChanges} from '../module/universal-effects.mjs';
import {damageProfile} from '../module/damage-profile.mjs';

const dice=['1d4','1d6','1d8','1d10','1d12','2d8','2d10','2d12','3d10'];
const readFlags=fields=>({getFlag:(_scope,key)=>fields[key]});
const actorAt=(strength,resistance,extra=0,active=[])=>({
 ...readFlags({naturalDefense:{interval:3,armor:true},resourceDamageReduction:{family:'fisico',tiers:[{at:2,percent:30},{at:3,percent:50}]},
  extraRestLoss:{curto:1,intensivo:1}}),
 id:'owner',uuid:'Actor.owner',effects:active,
 system:{forcanumero:strength,resistencianumero:resistance,fluxoextraativo:true,fluxoextraatual:extra}
});
test('progressão natural por Força efetiva em todos os patamares',()=>{
 for(let value=0;value<=25;value++){
  assert.equal(naturalDamageDice(actorAt(value,10),{interval:3,dice}),dice[Math.floor(value/3)]);
 }
 assert.equal(naturalDamageDice(actorAt(10,10),undefined),null);
 assert.equal(naturalDamageDice(actorAt(10,10),{interval:3,dice:['malformado']}),null);
});
test('Bloqueio natural acompanha a Resistência efetiva e a redução de armadura',()=>{
 for(let value=0;value<=25;value++){
  assert.equal(naturalBlockBonus(actorAt(10,value)),Math.floor(value/3));
  assert.equal(naturalFailedBlockReduction(actorAt(10,value)),Math.floor(value/2));
 }
 assert.equal(naturalBlockBonus({system:{resistencianumero:10}}),0);
});
test('proteção por patamar ignora origem, exclui dano elemental e persiste no estado máximo',()=>{
 for(const origin of ['magico','fisico']){
  const physical=damageProfile('perfurante',origin);
  assert.equal(resourceDamageReduction(actorAt(10,10,1),physical),0);
  assert.equal(resourceDamageReduction(actorAt(10,10,2),physical),3);
  assert.equal(resourceDamageReduction(actorAt(15,15,2),physical),4);
  assert.equal(resourceDamageReduction(actorAt(15,15,3),physical),7);
  const maximum=readFlags({resourceDamageMaximum:true});
  assert.equal(resourceDamageReduction(actorAt(15,15,0,[maximum]),physical),7);
  assert.equal(resourceDamageReduction(actorAt(15,15,0,[{...maximum,disabled:true}]),physical),0);
  assert.equal(resourceDamageReduction(actorAt(15,15,3),damageProfile('eletrico',origin)),0);
 }
});
test('descansos retiram um ponto sem produzir saldos negativos',()=>{
 for(const kind of ['curto','intensivo']){
  assert.equal(extraRestLoss(actorAt(10,10,0),kind),0);
  assert.equal(extraRestLoss(actorAt(10,10,3),kind),2);
  assert.equal(extraRestLoss({system:{fluxoextraativo:false}},kind),null);
 }
});
test('categorias são convertidas uma vez, somente em habilidades elegíveis e com o turno correto',()=>{
 const map={completa:'acao',acao:'movimento',movimento:'reacao'};
 const effect=readFlags({abilityActionMap:map,sourceUuid:'Item.source'});
 const owner=actorAt(10,10,0,[effect,effect]);
 const item={uuid:'Item.skill',type:'skill',parent:owner};
 const turn={started:true,combatant:{actorId:owner.id}};
 const otherTurn={started:true,combatant:{actorId:'other'}};
 assert.equal(abilityAction(item,'completa',turn).action,'acao');
 assert.equal(abilityAction(item,'acao',turn).convertedMovement,true);
 assert.equal(abilityAction(item,'movimento',turn).action,'reacao');
 assert.equal(abilityAction(item,'movimento',otherTurn).available,false);
 for(const action of ['livre','reacao','bonus'])assert.equal(abilityAction(item,action,otherTurn).action,action);
 assert.equal(abilityAction({...item,type:'equipamento'},'acao',turn).action,'acao');
 assert.equal(abilityAction({...item,uuid:'Item.source'},'acao',turn).action,'acao');
 assert.equal(abilityAction({...item,parent:{effects:[]}},'acao',turn).action,'acao');
});
test('modificadores temporários arredondam atributos, preservam deslocamento fracionário e só alteram o custo do Fluxo',async()=>{
 const definition={schemaVersion:1,name:'Forma',activations:[{id:'forma',label:'Forma',action:'movimento',costs:[{resource:'pm',value:3}],steps:[{
  id:'efeito',operation:'condition',condition:{name:'Forma',duration:{kind:'turnsOrManual',amount:2},reapply:'replace',
   attributeFactors:{agilidadenumero:.5,deslocamentonumero:.5,forcanumero:1.5}}}]}]};
 const [activation]=compileUniversalAbility(definition).activations;
 const stats={agilidadenumero:7,deslocamentonumero:9,forcanumero:10,pm:7,pm_max:7,pv:18,pv_max:25};
 const applied=[];
 const changes=await planUniversalResourceChanges(activation,stats,undefined,{onCondition:step=>applied.push(step.condition.attributeDeltas)});
 assert.deepEqual(changes,{pm:4});
 assert.deepEqual(applied,[{agilidadenumero:-4,deslocamentonumero:-4.5,forcanumero:5}]);
 assert.equal(stats.agilidadenumero,7);
});
test('cancelar verificação de requisito aborta antes de aplicar a transformação ou debitar Fluxos',async()=>{
 const definition={schemaVersion:1,name:'Consumo',activations:[{id:'usar',label:'Usar',action:'acao',costs:[{resource:'sta',value:3}],steps:[
  {id:'decidir',operation:'narrative',requiredDecision:true,instruction:'Confirme o requisito.'},
  {id:'curar',operation:'recover',after:'decidir',resource:'pv',value:7}]}]};
 const [activation]=compileUniversalAbility(definition).activations;
 const stats={sta:20,sta_max:20,pv:18,pv_max:25};
 await assert.rejects(planUniversalResourceChanges(activation,stats,undefined,{decide:async()=>false}),/cancelada/);
 assert.equal(stats.sta,20);
 assert.equal(stats.pv,18);
});

