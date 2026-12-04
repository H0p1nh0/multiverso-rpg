import assert from 'node:assert/strict';
import test from 'node:test';
import {compileUniversalAbility,planUniversalResourceChanges} from '../module/universal-effects.mjs';
import {groupUniversalDamage} from '../module/universal-damage.mjs';
import {changeModifierDuration,stepNeedsAdvanced,renderUniversalEffectList} from '../module/universal-editor.mjs';
import {passiveAttributeBonuses,universalPassiveTests} from '../module/passive-attributes.mjs';
import {universalActivationSummary} from '../module/universal-summary.mjs';
import {initiativeProfile} from '../module/combat-tools.mjs';
import {planNarrativePulse} from '../module/effect-tracking.mjs';

import {captureUniversalTargets,restoreUniversalTargets} from '../module/universal-runtime.mjs';
import {finishPersistentArea} from '../module/persistent-areas.mjs';
import {testSummary} from '../module/vision-general.mjs';

const activation=steps=>({schemaVersion:1,name:'Teste',activations:[{id:'a',label:'Golpe rápido',action:'livre',steps}]});

test('cancelamento inesperado de DialogV2 nunca é convertido em aprovação',async()=>{
    const ability=activation([{id:'decisao',operation:'narrative',instruction:'Escolha'},
        {id:'cura',operation:'recover',resource:'pv',value:3,after:'decisao'}]);
    const plan=compileUniversalAbility(ability).activations[0];
    for(const decision of [undefined,null,'cancel','close'])await assert.rejects(
        planUniversalResourceChanges(plan,{pv:1,pv_max:10},undefined,{decide:()=>decision}),/cancelada/);
    assert.deepEqual(await planUniversalResourceChanges(plan,{pv:1,pv_max:10},undefined,{decide:()=>false}),{});
});

test('reforço pode somar ao mesmo golpe, com separação por alvo, resistência e ataques independentes',()=>{
    const target={uuid:'Actor.alvo'};
    const step={operation:'damage',damageType:'fogo',value:'1d6'};
    const hit={target,origin:'magico',step,amount:4};
    const extra={...hit,step:{...step,after:'base',requiresOption:'reforco',value:'1d8'},amount:6};
    const separate=[{...hit,step:{...step,hits:2}},{...hit,step:{...step,separateDamage:true}},
        {...hit,origin:'fisico'},{...hit,target:{uuid:'Actor.outro'}},{...hit,step:{...step,resistance:{test:'resistir'}}}];
    assert.deepEqual(groupUniversalDamage([hit,extra,...separate]),[[hit,extra],...separate.map(component=>[component])]);
    assert.equal(stepNeedsAdvanced(extra.step,{}),true);
    assert.equal(stepNeedsAdvanced(step,{}),false);
});

test('passiva criada pela duração preserva ID e soma bônus de teste sem mudar atributo',()=>{
    const ability=activation([{id:'forca',operation:'modifier',modifierScope:'test',attribute:'forcanumero',value:2,
        condition:{name:'Treino',duration:{kind:'turns',amount:1},reapply:'refresh'}}]);
    const moved=changeModifierDuration(ability,0,0,'passive');
    assert.deepEqual(moved,{index:0,stepIndex:0});
    assert.equal(ability.activations[0].id,'a');
    assert.equal(compileUniversalAbility(ability).activations[0].steps[0].id,'forca');
    const item={name:'Treino',type:'skill',getFlag:(_scope,name)=>name==='universalAbility'?ability:undefined};
    const additional=structuredClone(ability);
    additional.activations[0].steps[0].value=5;
    const actor={items:[item,{...item,name:'Rotina',getFlag:(_scope,name)=>name==='universalAbility'?additional:undefined}],system:{forcanumero:3}};
    assert.deepEqual(passiveAttributeBonuses(actor),{});
    assert.deepEqual(universalPassiveTests(actor,'forcanumero').map(effect=>effect.formula),['2','5']);
    assert.equal(actor.system.forcanumero,3);
});

test('prévia diferencia ativações e inclui usos e recarga',()=>{
    const ability=activation([{id:'cura',operation:'recover',resource:'pv',value:1}]);
    ability.activations[0].usage={limit:2,recharge:'cena'};
    ability.activations.push({...ability.activations[0],id:'b',label:'Golpe pesado',costs:[{resource:'sta',value:2}]});
    const groups=universalActivationSummary({getFlag:()=>ability});
    assert.deepEqual(groups.map(row=>row.name),['Golpe rápido','Golpe pesado']);
    assert.equal(Object.fromEntries(groups[1].fields).Custo,'2 STA');
    assert.equal(Object.fromEntries(groups[1].fields).Usos,2);
    assert.equal(Object.fromEntries(groups[1].fields).Recarga,'Cena');
});

test('ciclo narrativo usa o saldo anterior do mesmo avanço e não grava enquanto planeja',async()=>{
    const actor={system:{pv_atual:3,pv_max:10}};
    const entry={name:'Cura',periodic:{key:'pv_atual',type:'cura',delta:2}};
    const state={};
    assert.equal((await planNarrativePulse(actor,entry,state)).event.after,5);
    assert.equal((await planNarrativePulse(actor,entry,state)).event.after,7);
    assert.equal(actor.system.pv_atual,3);
});

test('iniciativa usa bônus e desvantagem contínuos da agilidade nos dois caminhos',()=>{
    const actor={system:{agilidadenumero:4},effects:[{getFlag:(_scope,key)=>key==='conditionMechanics'?[
        {kind:'advantage',mode:'desvantagem',scope:'agilidadenumero'},{kind:'testBonus',scope:'agilidadenumero',delta:2}]:[]} ]};
    assert.equal(initiativeProfile(actor).formula,'2d20kl1 + 4 + 2');
    assert.equal(initiativeProfile(actor,{mode:'vantagem',bonus:1}).formula,'1d20 + 4 + 3');
});

test('resistência compartilhada mantém o alvo escolhido e resolve dano e condição uma vez',async()=>{
    const source={uuid:'Actor.caster'};
    const target={id:'one',actor:{uuid:'Actor.first'},document:{uuid:'Scene.lab.Token.one'}};
    const other={id:'two',actor:{uuid:'Actor.second'}};
    globalThis.game={user:{targets:new Set([target])}};
    const canvas={scene:{id:'lab'},tokens:{placeables:[target,other]}};
    const data=activation([
        {id:'fire',operation:'damage',resource:'pv',value:8,damageType:'fogo',recipient:'selected',resistance:{test:'will',success:'half',failure:'full'}},
        {id:'condition',operation:'condition',recipient:'selected',condition:{name:'Debilitado',duration:{kind:'turns',amount:2},reapply:'refresh'},resistance:{test:'will',success:'none',failure:'full'}}
    ]);
    Object.assign(data.activations[0],{maxTargets:1,tests:[{id:'will',name:'Vontade',dc:15}]});
    const plan=compileUniversalAbility(data).activations[0];
    const targets=captureUniversalTargets(source,plan,canvas);
    for(const [total,amount,expected] of [[12,8,['Debilitado']],[15,4,[]]]){
        const damage=[],conditions=[];
        let rolls=0;
        await planUniversalResourceChanges(plan,{pv:30,pv_max:30},undefined,{
            resistance:()=>{
                globalThis.game.user.targets=new Set([other]);
                assert.deepEqual(restoreUniversalTargets(targets,canvas),[target]);
                rolls++;
                return total;
            },
            manualDamage:value=>damage.push(value),onCondition:condition=>conditions.push(condition.condition.name)
        });
        assert.equal(rolls,1);
        assert.deepEqual(damage,[amount]);
        assert.deepEqual(conditions,expected);
    }
    assert.throws(()=>restoreUniversalTargets(targets,{...canvas,scene:{id:'other'}}),/cena/);
    canvas.tokens.placeables=[other];
    assert.throws(()=>restoreUniversalTargets(targets,canvas),/alvo original/);
});

test('aura sem efeito no conjurador aparece e seu encerramento preserva outra conjuração',async()=>{
    globalThis.foundry={applications:{api:{ApplicationV2:class {}}}};
    const {auraOverviewRows}=await import('../module/effects-overview-ui.mjs');
    const flags={universalAuraCasts:{alpha:true,beta:true},universalAuraPayments:{alpha:'now',beta:'now'}};
    const source={uuid:'Actor.caster',items:[],effects:[],getFlag:(_ns,key)=>flags[key],
        async update(patch){for(const key of Object.keys(patch)){const [, ,group,id]=key.split('.');delete flags[group][id.slice(2)];}}};
    let tracked=['alpha','beta'].map(id=>({id,areaOwner:id,maintainedEffect:{condition:true}}));
    const target={uuid:'Actor.target',getFlag:()=>tracked,async setFlag(_ns,_key,value){tracked=value;}};
    target.effects=tracked.map(entry=>({getFlag:()=>entry.id,async delete(){target.effects=target.effects.filter(effect=>effect!==this);}}));
    globalThis.game={user:{id:'gm',isGM:true},users:{activeGM:{id:'gm'}}};
    globalThis.fromUuid=uuid=>[source,target].find(actor=>actor.uuid===uuid);
    const scene={name:'Laboratório',grid:{size:100,distance:1,units:'m'},regions:new Map(),templates:{contents:[]}};
    for(const castId of ['alpha','beta']){
        const flags={castId,sourceUuid:source.uuid,itemName:castId,universal:true,duration:'rounds',remaining:2,
            area:{type:'circle',radius:100},followTokenUuid:'Token.caster',links:[{actorUuid:target.uuid,ids:[castId]}]};
        const region={id:castId,uuid:'Region.'+castId,documentName:'Region',parent:scene,getFlag:()=>flags,
            async delete(){scene.regions.delete(castId);scene.templates.contents=scene.templates.contents.filter(doc=>doc.id!==castId);}};
        scene.regions.set(castId,region);
        scene.templates.contents.push({id:castId,parent:scene,getFlag:()=>flags});
    }
    const rows=auraOverviewRows(source,[scene]);
    assert.deepEqual(rows.map(row=>row.name),['Aura · alpha','Aura · beta']);
    assert.match(rows[0].descriptionText,/Raio 1 m.*conjurador/);
    assert.match(rows[0].duration,/2 rodadas/);
    assert.equal(await finishPersistentArea(rows[0].aura.document),true);
    assert.deepEqual(auraOverviewRows(source,[scene]).map(row=>row.source),['beta']);
    assert.deepEqual(tracked.map(entry=>entry.id),['beta']);
    assert.deepEqual(target.effects.map(effect=>effect.getFlag()),['beta']);
    assert.deepEqual(flags,{universalAuraCasts:{beta:true},universalAuraPayments:{beta:'now'}});
});

test('Visão Geral soma fontes fixas de teste, evita o passivo híbrido duplicado e preserva a base',()=>{
    const make=(name,type,value,props={})=>{
        const data=activation([{id:'strength',operation:'modifier',modifierScope:'test',attribute:'forcanumero',value}]);
        data.activations[0].action='passiva';
        return {type,name,system:{props},getFlag:(_ns,key)=>key==='universalAbility'?data:undefined};
    };
    const skill=make('Treino','skill',2,{efeitoskilltipo:'teste',efeitoskillatividade:'passiva',efeitoskillalvo:'Forca',efeitoskillvalor:'2'});
    const tecnica=make('Rotina','tecnica',5);
    const actor={items:[skill,tecnica],system:{forcanumero:0},effects:[{name:'Fadiga',getFlag:(_ns,key)=>
        key==='conditionMechanics'?[{kind:'testBonus',scope:'forcanumero',delta:-1}]:undefined}]};
    const result=testSummary(actor,'forcanumero');
    assert.equal(result.base,0);
    assert.equal(result.total,6);
    assert.deepEqual(result.sources,[{name:'Treino',delta:2},{name:'Rotina',delta:5},{name:'Fadiga',delta:-1}]);
    assert.equal(actor.system.forcanumero,0);
});

test('metadados vazios não exibem legado e a lista universal conta mais de cinco efeitos',async()=>{
    globalThis.foundry={applications:{api:{ApplicationV2:class {}}}};
    const {hasRelevantLegacyEffects}=await import('../module/skill-editor-original.mjs');
    const item={type:'skill',system:{props:{mvEffectCount:5,efeitoskillreceptor:'proprio',efeitoskilldefinicao:'fixo',efeitoskillvalor:'0'}}};
    assert.equal(hasRelevantLegacyEffects(item),false);
    assert.match(renderUniversalEffectList(null,0,true),/Efeitos cadastrados: 0/);
    item.system.props.efeitoskilltipo='dano';
    assert.equal(hasRelevantLegacyEffects(item),true);
    const data=activation(Array.from({length:12},(_,i)=>({id:'effect'+i,operation:'recover',resource:'pv',value:1})));
    item.getFlag=(_ns,key)=>key==='universalAbility'?data:undefined;
    assert.equal(hasRelevantLegacyEffects(item),true);
    const html=renderUniversalEffectList(data,0,true);
    assert.match(html,/Efeitos cadastrados: 12/);
    assert.match(html,/Editar efeito 12/);
    assert.doesNotMatch(html,/12\/5/);
});
