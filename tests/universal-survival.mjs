
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compileUniversalAbility,manualActivationChoices,universalTriggerMatches} from '../module/universal-effects.mjs';
import {dyingTransition,replacementDeltas,planDyingPrevention} from '../module/universal-survival.mjs';

const ns='multiverso-rpg';
const activation={id:'escape',label:'Passiva de teste',action:'livre',trigger:'beforeDying',
 usage:{limit:1,recharge:'combate'},survival:{recoverPercent:10,drain:['pm']},steps:[
 {id:'shape',operation:'condition',condition:{name:'Forma',duration:{kind:'combat',amount:1},
  reapply:'replace',attributeFactors:{forcanumero:1.5},resourceDamageMaximum:true}}
 ]};
const definition={schemaVersion:1,name:'Ficha de teste',activations:[activation]};
const getProperty=(source,path)=>path.split('.').reduce((parent,key)=>parent?.[key],source);

test('prevenção de Morrendo exige condição própria, sem custo, uma vez por combate e sem execução manual',()=>{
 const compiled=compileUniversalAbility(definition);
 assert.deepEqual(manualActivationChoices(compiled.activations),[]);
 assert.equal(universalTriggerMatches(compiled.activations[0],{type:'beforeDying'}),false);
 const invalid=structuredClone(definition);
 invalid.activations[0].usage.recharge='rodada';
 assert.throws(()=>compileUniversalAbility(invalid),/um uso por combate/);
 assert.equal(dyingTransition(2,0,25),true);
 assert.equal(dyingTransition(0,0,25),false);
 assert.equal(dyingTransition(2,1,25),false);
});

test('substituir uma forma recalcula a partir de atributos efetivos sem reaplicar o próprio bônus',()=>{
 const mechanics=[{kind:'attribute',attributeKey:'forcanumero',delta:5},
  {kind:'attribute',attributeKey:'agilidadenumero',delta:-4}];
 assert.deepEqual(replacementDeltas({forcanumero:15,agilidadenumero:3,deslocamentonumero:9},
  {forcanumero:1.5,agilidadenumero:1,deslocamentonumero:.5},[{maintainedEffect:{mechanics}}]),
  {forcanumero:5,deslocamentonumero:-4.5});
});

test('plano aplica cura arredondada, drena Mana zero, preserva outros efeitos e bloqueia segundo uso',()=>{
 globalThis.foundry={utils:{getProperty,randomID:()=> 'testEffectMarker'}};
 globalThis.CONST={ACTIVE_EFFECT_MODES:{ADD:2}};
 const flags={};
 const effect={id:'external',getFlag:()=>undefined,toObject:()=>({_id:'external',flags:{}})};
 const mana={id:'mana',getFlag:(_scope,key)=>key==='manualTemporaryResource'?{resource:'pm'}:undefined,
  toObject:()=>({_id:'mana',flags:{[ns]:{manualTemporaryResource:{resource:'pm'}}}})};
 const actor={id:'actor',uuid:'Actor.actor',system:{pv_atual:1,pv_max:25,pm_atual:0,pm_max:7,forcanumero:10},
  effects:[effect,mana],getFlag:(_scope,key)=>flags[key]};
 const item={id:'skill',uuid:'Actor.actor.Item.skill',type:'skill',name:'Skill',system:{},parent:actor,
  getFlag:(_scope,key)=>key==='universalAbility'?definition:undefined};
 actor.items=[item];
 const combat={id:'current',started:true,combatants:[{actor}]};
 globalThis.game={combat};
 const plan=planDyingPrevention(actor,{system:{pv_atual:0}});
 assert.equal(plan.patch['system.pv_atual'],3);
 assert.equal(plan.patch['system.pm_atual'],0);
 assert.deepEqual(plan.patch.effects.map(effect=>effect._id),['external','mana','skill']);
 assert.equal(plan.patch.effects[1].disabled,true);
 const usageEntry=Object.entries(plan.patch).find(([key])=>key.includes('usosLimitadosV58'));
 assert.ok(usageEntry);
 flags.usosLimitadosV58={'universal:skill:escape':usageEntry[1]};
 combat.round=2;
 assert.equal(planDyingPrevention(actor,{system:{pv_atual:0}}),null);
 combat.id='next';
 assert.ok(planDyingPrevention(actor,{system:{pv_atual:0}}));
 combat.started=false;
 assert.equal(planDyingPrevention(actor,{system:{pv_atual:0}}),null);
});
