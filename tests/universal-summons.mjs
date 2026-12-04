import test from 'node:test';
import assert from 'node:assert/strict';
import {compileUniversalAbility,describeUniversalStep,universalTriggerMatches} from '../module/universal-effects.mjs';
import {editAdvancedAbility,renderUniversalStep} from '../module/universal-advanced-editor.mjs';
import {effectivePvLoss,settleWounds,trackEffectiveWounds,woundCounter,woundCheckpoint,restoreWounds} from '../module/universal-links.mjs';
import {summonActionOwner,summonBlockReason,summonMustEnd,validateSummonPlacement} from '../module/universal-summons.mjs';
import {combatActionState,reserveAction,refundAction} from '../module/action-economy.mjs';
import {reactionStatus,spendReaction} from '../module/reaction-combat.mjs';

const scope='multiverso-rpg';
const config={actorUuid:'Actor.model',modelName:'Criatura de teste',range:3,kind:'untilEnd',link:{
    sharedActions:['acao','reacao'],endOn:['summonZeroPv','sourceUnconscious','sourceIncapacitated'],
    concentration:{test:'Vontade',dc:15,resource:'pv',percent:25},
    block:{category:'skill',resource:'pm'},persistScene:true,persistCombat:true,wounds:{bypass:true}
}};
const draft=()=>({schemaVersion:1,name:'Manifestação',activations:[{id:'ativar',label:'Manifestar',action:'livre',
    steps:[{id:'invocar',operation:'summon',summon:structuredClone(config)}]}]});
const set=(object,path,value)=>{
    const fields=path.split('.'),last=fields.pop();
    fields.reduce((current,key)=>current[key]??={},object)[last]=value;
};
function actor(id,pv=20){
    return {id,uuid:'Actor.'+id,name:id,system:{pv_atual:pv},effects:[],flags:{[scope]:{}},
        getFlag(ns,key){return this.flags[ns]?.[key];},
        async setFlag(ns,key,value){this.flags[ns][key]=structuredClone(value);},
        async update(patch){for(const [key,value] of Object.entries(patch))set(this,key,value);}
    };
}
const template=copy=>({id:'t',getFlag:()=>copy});

test('invocação até encerramento sem custo aceita seletores e valida limites e categorias',()=>{
    const spec=draft();
    const plan=compileUniversalAbility(spec);
    assert.equal(plan.activations[0].steps[0].summon.kind,'untilEnd');
    assert.match(describeUniversalStep(plan.activations[0].steps[0],plan.activations[0]),/Criatura de teste.*até encerramento/);
    assert.match(renderUniversalStep(spec,0,0,{simple:true}),/Até encerramento/);
    const advanced=renderUniversalStep(spec,0,0);
    assert.match(advanced,/Ações compartilhadas/);
    assert.match(advanced,/Ferimentos|ferimentos/);
    editAdvancedAbility(spec,{dataset:{path:'activations.0.steps.0.summon.link.sharedActions',kind:'linkChecks'},value:'bonus',checked:true});
    assert.deepEqual(spec.activations[0].steps[0].summon.link.sharedActions,['acao','reacao','bonus']);
    spec.activations[0].steps[0].summon.link.concentration.percent=101;
    assert.throws(()=>compileUniversalAbility(spec),/concentração/);
});

test('limiar percentual usa o máximo observado nos dois momentos',()=>{
    const rule={trigger:'resourceThreshold',threshold:{resource:'pv',comparison:'lte',value:25,basis:'percent'}};
    const event={type:'resourceThreshold',before:{pv:6},after:{pv:5},beforeMax:{pv:20},afterMax:{pv:20}};
    assert.equal(universalTriggerMatches(rule,event),true);
    assert.equal(universalTriggerMatches(rule,{...event,before:{pv:5},afterMax:{pv:19}}),false);
    assert.equal(universalTriggerMatches(rule,{...event,afterMax:{pv:0}}),false);
    assert.equal(universalTriggerMatches(rule,{...event,before:{pv:6},after:{pv:6},afterMax:{pv:24}}),true);
});

test('perda efetiva limita excesso e mantém o total após cura',()=>{
    assert.equal(effectivePvLoss(7,-20),7);
    assert.equal(effectivePvLoss(0,-20),0);
    assert.equal(effectivePvLoss(7,8),0);
    globalThis.foundry={utils:{setProperty:set}};
    const subject=actor('alvo',12);
    const marker={id:'pacto',baseline:0,receiverUuid:'Actor.origem',bypass:true};
    subject.effects=[{getFlag:()=>marker}];
    const loss={system:{pv_atual:7}};
    trackEffectiveWounds(subject,loss,{});
    assert.equal(loss.flags[scope].universalWoundLedger.pacto.total,5);
    subject.flags=loss.flags;
    subject.system.pv_atual=7;
    const cure={system:{pv_atual:10}};
    trackEffectiveWounds(subject,cure,{});
    assert.equal(cure.flags,undefined);
    assert.equal(woundCounter(subject),5);
    const temporary={system:{pv_atual:3}};
    trackEffectiveWounds(subject,temporary,{multiversoNotDamage:true});
    assert.equal(temporary.flags,undefined);
});

test('recibo de transferência torna nova execução inócua mesmo depois de curar',async()=>{
    const owner=actor('origem',4);
    const receipt=await settleWounds(owner,'link',8,{bypass:true});
    assert.deepEqual(receipt,{total:8,applied:4});
    assert.equal(owner.system.pv_atual,0);
    owner.system.pv_atual=20;
    assert.deepEqual(await settleWounds(owner,'link',8,{bypass:true}),receipt);
    assert.equal(owner.system.pv_atual,20);
});

test('bloqueio combina categoria e Fluxo consumido; duração reage a estados configurados',()=>{
    const owner=actor('origem'),npc=actor('npc');
    const state={id:'id',sourceUuid:owner.uuid,link:config.link};
    owner.flags[scope].universalSummonCasts={id:true};
    globalThis.game={scenes:[{tokens:[{...template(state),name:'Criatura'}]}]};
    assert.match(summonBlockReason(owner,'skill',[{resource:'pm',value:1}]),/Criatura/);
    assert.equal(summonBlockReason(owner,'tecnica',[{resource:'pm',value:1}]),'');
    assert.equal(summonBlockReason(owner,'skill',[{resource:'pm',value:0}]),'');
    assert.equal(summonMustEnd(state,owner,npc),false);
    owner.statuses=new Set(['unconscious']);
    assert.equal(summonMustEnd(state,owner,npc),true);
    owner.statuses.clear();
    npc.system.pv_atual=0;
    assert.equal(summonMustEnd(state,owner,npc),true);
});

test('valida ocupação, obstáculo, alcance e tamanho na cena',()=>{
    const source=actor('origem'),token={actor:source,center:{x:50,y:50},checkCollision:()=>false};
    const scene={grid:{size:100,distance:1.5,units:'m'},dimensions:{sceneRect:{contains:(x,y)=>x>=0&&y>=0&&x<500&&y<500}},
        tokens:[{x:0,y:0,width:1,height:1}]};
    globalThis.canvas={tokens:{placeables:[token]}};
    const tile={x:200,y:0,width:1,height:1},rule={range:3,obstacles:true};
    assert.doesNotThrow(()=>validateSummonPlacement(scene,tile,source,rule));
    assert.throws(()=>validateSummonPlacement(scene,{...tile,x:50},source,rule),/ocupado/);
    assert.throws(()=>validateSummonPlacement(scene,{...tile,x:300},source,rule),/alcance/);
    assert.throws(()=>validateSummonPlacement(scene,{...tile,x:450},source,rule),/não cabe/);
    token.checkCollision=()=>true;
    assert.throws(()=>validateSummonPlacement(scene,tile,source,rule),/parede/);
});

test('compartilha ação padrão e reação, mantém movimento independente e aceita devolução',async()=>{
    const owner=actor('origem'),npc=actor('npc');
    const combatant={id:'comba',actor:owner};
    const combat={id:'combat',round:1,turn:0,started:true,combatant,combatants:{get:()=>combatant,[Symbol.iterator]:function*(){yield combatant;}}};
    globalThis.game={combat};globalThis.Hooks={callAll(){}};
    owner.flags[scope].universalSummonCasts={cast:true};
    npc.token=template({id:'cast',sourceUuid:owner.uuid,combatId:combat.id,combatantId:combatant.id,link:config.link});
    assert.equal(summonActionOwner(npc,'acao',combat),owner);
    assert.equal(summonActionOwner(npc,'movimento',combat),npc);
    const spent=await reserveAction(npc,'completa',combat);
    assert.equal(spent.consumed,true);
    assert.equal(combatActionState(owner,combat).acao,0);
    assert.equal(combatActionState(owner,combat).movimento,1);
    assert.equal(combatActionState(npc,combat).movimento,0);
    assert.equal(await refundAction(npc,spent,combat),true);
    assert.equal(combatActionState(npc,combat).acao,1);
    await spendReaction(npc,{combat});
    assert.equal(reactionStatus(owner,combat).current,1);
    assert.equal(reactionStatus(npc,combat).current,1);
});

test('compensação de uma aplicação desfeita restaura o registro, mas preserva perdas concorrentes',()=>{
    const subject=actor('ferido');
    subject.flags[scope].universalEffectiveWounds=3;
    subject.flags[scope].universalWoundLedger={existente:{id:'existente',total:3}};
    const checkpoint=woundCheckpoint(subject,15);
    subject.flags[scope].universalEffectiveWounds=8;
    subject.flags[scope].universalWoundLedger={existente:{id:'existente',total:8},novo:{id:'novo',total:5}};
    assert.deepEqual(restoreWounds(subject,checkpoint),{
        ['flags.'+scope+'.universalEffectiveWounds']:3,
        ['flags.'+scope+'.universalWoundLedger.-=novo']:null,
        ['flags.'+scope+'.universalWoundLedger.existente']:{id:'existente',total:3}
    });
    subject.flags[scope].universalEffectiveWounds=9;
    assert.throws(()=>restoreWounds(subject,checkpoint),/mudou/);
});
