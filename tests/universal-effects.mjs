import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compileUniversalAbility, parseUniversalAbility, planUniversalResourceChanges, selectUniversalOptions, universalRequirementIssues, universalTriggerMatches} from '../module/universal-effects.mjs';
import {bleedingSeverity,debilitatedDefensePenalty,planBleedingAction} from '../module/bleeding-condition.mjs';
import {runUniversalAbility} from '../module/universal-runtime.mjs';
import {resolveDamageProtection} from '../module/damage-protection.mjs';
import {editAdvancedAbility, renderAdvancedAbility, renderUniversalSettings, renderUniversalStep} from '../module/universal-advanced-editor.mjs';
import {planUniversalConditions} from '../module/universal-conditions.mjs';
import {advanceDurationsAtTurnStart,expireUniversalRoundConditions,expireUniversalTurnEndConditions} from '../module/effect-tracking.mjs';
import {conditionTestModifiers,incomingAttackAdvantage} from '../module/condition-mechanics.mjs';
import {areaGeometry, tokensInsideArea} from '../module/area-targeting.mjs';
import {passiveAttributeBonuses} from '../module/passive-attributes.mjs';
import {applyUniversalTeleport,teleportDestination} from '../module/universal-movement.mjs';
import {changeUniversalEffect,renderUniversalEffectList,stepNeedsAdvanced,universalEditorNeedsRender, universalWorldIssues} from '../module/universal-editor.mjs';
import {nativeDefenseOutcome} from '../module/combat-native-ui.mjs';
import {planReactionDebit} from '../module/reaction-combat.mjs';
import {actionStatus} from '../module/action-economy.mjs';
import {universalAuraData} from '../module/universal-auras.mjs';
import {persistentAuraDocument} from '../module/persistent-areas.mjs';
import {resetUniversalUsage,universalUsage,universalUsagePatch} from '../module/skill-uses.mjs';
import {beginUniversalJournal,journalReceipt,recoverUniversalJournal,releaseJournalLock} from '../module/universal-journal.mjs';

test('o limiar dispara ao chegar ou cruzar e o filtro de efeito usa o nome confirmado',()=>{
    const activation={trigger:'resourceThreshold',threshold:{resource:'pv',comparison:'lte',value:3}};
    const event={type:'resourceThreshold',before:{pv:4},after:{pv:3}};
    assert.equal(universalTriggerMatches(activation,event),true);
    assert.equal(universalTriggerMatches(activation,{...event,before:{pv:3},after:{pv:1}}),false);
    assert.equal(universalTriggerMatches(activation,{...event,after:{pv:5}}),false);
    assert.equal(universalTriggerMatches({trigger:'effectEnded',effectName:'Hemorragia'},
        {type:'effectEnded',effectName:'hemorragia'}),true);
});

test('maior modificador numérico e progressão de Sangrando planejam retirada após confirmação',async()=>{
    const state={trackedDurations:[]};
    const actor={id:'a',uuid:'Actor.a',name:'Alvo',type:'npc',system:{pv_atual:15,pv_max:15},items:[],effects:[],
        getFlag:(_scope,key)=>state[key]};
    const item={uuid:'Item.first',name:'Fonte',type:'skill',system:{props:{}}};
    let next=0;
    globalThis.game={combat:null};
    globalThis.canvas={scene:{id:'cena'}};
    globalThis.foundry={utils:{randomID:()=>String(++next)}};
    const materialize=(plan,id)=>{
        state.trackedDurations=plan.after;
        actor.effects.push({id,getFlag:(scope,key)=>plan.create[0].flags[scope][key]});
    };
    const base={name:'Bônus',duration:{kind:'scene'},reapply:'strongest',stackGroup:'resistência',testBonus:{test:'Resistência',value:3}};
    const original=planUniversalConditions(actor,item,[{id:'bonus',condition:base}]);
    materialize(original,'original');
    const external={...item,uuid:'Item.other'};
    assert.equal(planUniversalConditions(actor,external,[{id:'outro',condition:base}]).changed,false);
    const stronger=planUniversalConditions(actor,external,[{id:'outro',condition:{...base,testBonus:{...base.testBonus,value:5}}}]);
    assert.deepEqual(stronger.retire,[{id:'original',trackingId:state.trackedDurations[0].id}]);
    assert.equal(stronger.after.length,1);
    const bleed={id:'sangra',condition:{name:'Sangrando',duration:{kind:'scene'},reapply:'refresh',rule:'bleeding'}};
    const first=planUniversalConditions(actor,item,[bleed]);
    materialize(first,'bleed');
    assert.equal(bleedingSeverity(actor),1);
    const second=planUniversalConditions(actor,external,[bleed]);
    materialize(second,'escalated');
    assert.equal(bleedingSeverity(actor),2);
    assert.equal(debilitatedDefensePenalty(actor),5);
    assert.equal(second.create[0].name,'Hemorragia');
    assert.equal(second.retire[0].id,'bleed');
    globalThis.Roll=class {constructor(formula){this.formula=formula;}async evaluate(){this.total=7;return this;}};
    const action=await planBleedingAction(actor,{'system.pv_atual':13});
    assert.equal(action.roll.formula,'1d12');
    assert.equal(action.patch['system.pv_atual'],6);
    assert.equal(actor.system.pv_atual,15);
    actor.system.pv_atual=4;
    const lethal=await planBleedingAction(actor,{'system.pv_atual':13,'system.pm_atual':9});
    assert.equal(lethal.incapacitated,true);
    assert.deepEqual(lethal.patch,{'system.pv_atual':0});
    actor.system.pv_atual=0;
    assert.deepEqual(await planBleedingAction(actor),{incapacitated:true});
    state.trackedDurations=[];
    actor.effects=[];
    const standalone=planUniversalConditions(actor,item,[{id:'debilitado',condition:{
        name:'Debilitado',duration:{kind:'scene'},reapply:'refresh',rule:'debilitated'}}]);
    materialize(standalone,'debilitado');
    assert.equal(bleedingSeverity(actor),0);
    assert.equal(debilitatedDefensePenalty(actor),5);
    actor.effects[0].disabled=true;
    assert.equal(debilitatedDefensePenalty(actor),0);
});

test('janela de um efeito separa ativação e campos, sem alterar relações na lista',()=>{
    const data={schemaVersion:1,name:'Pulso',activations:[
        {id:'ataque',label:'Golpe',action:'acao',costs:[{resource:'pm',value:2}],steps:[
            {id:'primeiro',operation:'recover',value:2,resource:'pv'},
            {id:'segundo',operation:'recover',value:3,resource:'sta',after:'primeiro'}
        ]},
        {id:'livre',label:'Livre',action:'livre',steps:[{id:'terceiro',operation:'recover',value:5,resource:'pm'}]}
    ]};
    const list=renderUniversalEffectList(data,0,true);
    assert.match(list,/Cadastrar novo efeito/);
    assert.match(list,/Editar efeito 2/);
    assert.doesNotMatch(list,/data-path|ativações\.1\.steps/);
    const settings=renderUniversalSettings(data,0,{collapsible:true});
    assert.match(settings,/activations\.0\.costs\.0\.value/);
    assert.doesNotMatch(settings,/\.steps\./);
    const fields=renderUniversalStep(data,0,1,{collapsible:true});
    assert.match(fields,/<details/);
    assert.match(fields,/steps\.1\.after/);
    assert.doesNotMatch(fields,/steps\.0\.value|activations\.0\.action/);
    assert.equal(stepNeedsAdvanced(data.activations[0].steps[0],data.activations[0]),false);
    assert.equal(stepNeedsAdvanced(data.activations[0].steps[1],data.activations[0]),true);
    const duplicated=changeUniversalEffect(data,0,1,'duplicate');
    const [first,second,copy]=duplicated.activations[0].steps;
    assert.equal(copy.after,first.id);
    assert.notEqual(copy.id,second.id);
    const reordered=changeUniversalEffect(duplicated,0,2,'up');
    assert.deepEqual(reordered.activations[0].steps.map(step=>step.id),[first.id,copy.id,second.id]);
    assert.deepEqual(reordered.activations[1],data.activations[1]);
    assert.throws(()=>changeUniversalEffect(data,0,0,'remove'),/dependência inexistente/);
    assert.deepEqual(changeUniversalEffect(data,1,0,'remove').activations,[data.activations[0]]);
    assert.equal(changeUniversalEffect({...data,activations:[data.activations[1]]},0,0,'remove'),null);
});

test('editor cadastra Contra-ataque sem perder o teste e a regra de empate',()=>{
    const opposed={attack:'Físico',defense:'Acrobacia',tie:'defender'};
    const data={schemaVersion:1,name:'Ataque',activations:[{id:'ataque',label:'Golpe',action:'acao',maxTargets:1,steps:[
        {id:'golpe',operation:'damage',resource:'pv',value:5,recipient:'selected',damageType:'fisico',opposed}
    ]}]};
    editAdvancedAbility(data,{dataset:{path:'activations.0.steps.0.opposed.defenseMode'},value:'counterattack'});
    assert.equal(opposed.counterattack,true);
    assert.equal(opposed.defense,'Acrobacia');
    assert.match(compileUniversalAbility(data).preview[0],/Contra-ataque/);
    assert.match(renderAdvancedAbility(data),/value="counterattack" selected/);
    editAdvancedAbility(data,{dataset:{path:'activations.0.steps.0.opposed.defenseMode'},value:'test'});
    assert.equal(opposed.counterattack,undefined);
});

test('pré-requisitos e condições independentes por alvo usam o mesmo plano e editor',async()=>{
    const gate={stat:'pm',comparison:'gte',value:3};
    const data={schemaVersion:1,name:'Triagem',activations:[{id:'a',label:'Recuperar',action:'livre',
        maxTargets:2,requirements:[gate],steps:[
            {id:'ajuda',operation:'recover',recipient:'selected',resource:'pv',value:4,when:[
                {subject:'source',...gate},{stat:'pv',comparison:'lte',value:5}
            ]},
            {id:'seguimento',operation:'recover',recipient:'selected',resource:'pv',value:1,after:'ajuda'}
        ]}]};
    const {activations:[activation],advanced,preview:[description]}=compileUniversalAbility(data);
    assert.match(description,/Mana \(PM\) de no mínimo 3/);
    assert.match(description,/Vida \(PV\) de no máximo 5/);
    assert.ok(advanced.some(text=>text.includes('condições de aplicação')));
    assert.deepEqual(universalRequirementIssues(activation,()=>3),[]);
    assert.match(universalRequirementIssues(activation,()=>2)[0],/Mana/);
    assert.match(renderAdvancedAbility(data),/Ficha avaliada/);
    assert.deepEqual(await planUniversalResourceChanges(activation,{pv:5,pv_max:15},undefined,{sourceStats:{pm:3}}),{pv:10});
    assert.deepEqual(await planUniversalResourceChanges(activation,{pv:6,pv_max:15},undefined,{sourceStats:{pm:3}}),{});
    assert.deepEqual(parseUniversalAbility(JSON.stringify(data)),data);
});

test('fórmulas referenciam apenas resultados anteriores, alvos e reforços válidos',async()=>{
    const data={schemaVersion:1,name:'Triagem',activations:[{id:'a',label:'Recuperar',action:'livre',
        maxTargets:2,options:[{id:'reforco',label:'Reforçar',costs:[]}],steps:[
            {id:'primeira-etapa',operation:'recover',recipient:'selected',resource:'pv',value:2},
            {id:'segunda',operation:'recover',recipient:'selected',resource:'pv',after:'primeira-etapa',
                value:'@etapa[primeira-etapa] + @alvos + @reforco[reforco]'}
        ]}]};
    const {activations:[activation]}=compileUniversalAbility(data);
    const selected=selectUniversalOptions(activation,new Set(['reforco']));
    assert.deepEqual(await planUniversalResourceChanges(selected,{pv:5,pv_max:15},undefined,{targetCount:2}),{pv:12});
    data.activations[0].steps[1].value='@etapa[segunda]';
    assert.throws(()=>compileUniversalAbility(data),/referência indisponível/);
    data.activations[0].steps[1].value='@constructor[segunda]';
    assert.throws(()=>compileUniversalAbility(data),/referência indisponível/);
});

test('o cadastro avançado permite selecionar mais de um bloqueio pela interface',()=>{
    const data={schemaVersion:1,name:'Condição',activations:[{id:'a',label:'Aplicar',action:'livre',steps:[
        {id:'condicao',operation:'condition',condition:{name:'Restrição',duration:{kind:'scene'},reapply:'refresh'}}
    ]}]};
    editAdvancedAbility(data,{dataset:{path:'activations.0.steps.0.condition.blocks',kind:'checks'},value:'acao',
        closest:()=>({querySelectorAll:()=>[{value:'acao'},{value:'reacao'}]})});
    assert.deepEqual(data.activations[0].steps[0].condition.blocks,['acao','reacao']);
    assert.match(renderAdvancedAbility(data),/data-kind="checks"/);
    editAdvancedAbility(data,{dataset:{list:"activations.0.steps.0.condition.blocks",listAction:"clear-blocks"}});
    assert.equal(data.activations[0].steps[0].condition.blocks,undefined);
    assert.doesNotThrow(()=>compileUniversalAbility(data));
});

const recover = (id, value = 1) => ({id, operation: 'recover', resource: 'pv', value});
const definition = () => ({schemaVersion: 1, name: 'Curar', activations: [{
    id: 'principal', label: 'Curar', action: 'completa', costs: [{resource: 'pm', value: 2}], steps: [recover('cura', 3)]
}]});

test('JSON preserva ativações, fórmulas e dependências com mais de cinco efeitos', async () => {
    const original = definition();
    const activation = original.activations[0];
    activation.steps = [{...recover('final', '@pm'), after: 'inicio'},
        ...Array.from({length: 6}, (_, i) => recover('extra-' + i)), recover('inicio')];
    original.activations.push({...structuredClone(activation), id: 'outra'});
    assert.deepEqual(parseUniversalAbility(JSON.stringify(original)), original);
    const plan = compileUniversalAbility(original);
    assert.deepEqual(plan.activations[0].steps.slice(0, 2).map(step => step.id), ['inicio', 'final']);
    assert.equal(plan.activations[0].steps.length, 8);
    assert.ok(plan.advanced.includes('Múltiplas ativações'));
    assert.deepEqual(await planUniversalResourceChanges(plan.activations[0], {pv: 0, pv_max: 20, pm: 4}), {pm: 2, pv: 9});
});

test('recusa referências ausentes e circulares, fórmulas perigosas e custos inválidos', () => {
    const data = definition();
    const activation = data.activations[0];
    activation.steps[0].after = 'outro';
    assert.throws(() => compileUniversalAbility(data), /inexistente/);
    activation.steps[0].after = 'cura';
    assert.throws(() => compileUniversalAbility(data), /circular/);
    delete activation.steps[0].after;
    for (const formula of ['alert(1)', '@desconhecido + 2', '1000d20', '1++*2', '0d20', '1/0']) {
        activation.steps[0].value = formula;
        assert.throws(() => compileUniversalAbility(data), /fórmula|variável|dados/);
    }
    activation.steps[0].value = 1;
    activation.costs[0].value = -1;
    assert.throws(() => compileUniversalAbility(data), /Custo/);
});

test('reforço opcional controla custo e etapas dependentes', async () => {
    const data = definition();
    const entry = data.activations[0];
    entry.options = [{id: 'extra', label: 'Reforço', costs: [{resource: 'pm', value: 1}]}];
    entry.steps.push({...recover('extra-pv', 2), requiresOption: 'extra'}, {...recover('dependente'), after: 'extra-pv'});
    const activation = compileUniversalAbility(data).activations[0];
    const stats = {pm: 6, pv: 1, pv_max: 10};
    assert.deepEqual(await planUniversalResourceChanges(selectUniversalOptions(activation, new Set()), stats), {pm: 4, pv: 4});
    assert.deepEqual(await planUniversalResourceChanges(selectUniversalOptions(activation, new Set(['extra'])), stats), {pm: 3, pv: 7});
});

test('resistência compartilhada vale uma vez por alvo e decide cada efeito', async () => {
    const data = definition();
    const activation = data.activations[0];
    activation.maxTargets = 2;
    activation.tests = [{id:'vontade',name:'Vontade',dc:'10 + @inteligencia'}];
    activation.steps = [
        {id:'dano',operation:'damage',resource:'pv',damageType:'fogo',recipient:'selected',value:8,
            resistance:{test:'vontade',success:'half',failure:'full'}},
        {id:'dreno',operation:'spend',resource:'pm',recipient:'selected',value:2,
            resistance:{test:'vontade',success:'none',failure:'full'}}
    ];
    const plan = {...compileUniversalAbility(data).activations[0], costs:[]};
    const calls = [];
    for (const [total, expected] of [[15,{pv:16}], [10,{pv:12,pm:4}]]) {
        const result = await planUniversalResourceChanges(plan,{pv:20,pv_max:20,pm:6,pm_max:6},undefined,{
            sourceStats:{inteligencia:3}, protectDamage:amount=>amount,
            resistance:async (test,dc)=>{calls.push([test.name,dc,total]);return total;}
        });
        assert.deepEqual(result,expected);
    }
    assert.deepEqual(calls,[['Vontade',13,15],['Vontade',13,10]]);
});

test('proteção distingue origem mágica, física e tipo sem alterar chamadas legadas', () => {
    const protection = (name,type) => ({name,flags:{multiverso:{protecaoDano:{natureza:'resistencia',tipoDano:type,modoProtecao:'fixo',valor:2}}}});
    const actor = {effects:[protection('Magia','magico'),protection('Fogo','fogo'),protection('Físico','fisico')],items:[]};
    assert.deepEqual(resolveDamageProtection(actor,10,'fogo',{damageOrigin:'magico'}).entries.map(entry=>entry.fonte),['Magia','Fogo']);
    assert.deepEqual(resolveDamageProtection(actor,10,'fogo',{damageOrigin:'fisico'}).entries.map(entry=>entry.fonte),['Fogo','Físico']);
    assert.deepEqual(resolveDamageProtection(actor,10,'fisico',{damageOrigin:'magico'}).entries.map(entry=>entry.fonte),['Magia']);
    assert.equal(resolveDamageProtection(actor,10,'fogo').final,8);
});

test('controles avançados configuram dano, alvos e resistência preservando IDs', () => {
    const data = definition();
    const edit = (path,value) => editAdvancedAbility(data,{dataset:{path},value});
    edit('activations.0.steps.0.operation','damage');
    edit('activations.0.steps.0.recipient','selected');
    editAdvancedAbility(data,{dataset:{list:'activations.0.tests', listAction:'test'}});
    const test = data.activations[0].tests[0];
    edit('activations.0.steps.0.test',test.id);
    edit('activations.0.steps.0.resistance.success','none');
    const plan = compileUniversalAbility(data);
    assert.equal(plan.activations[0].steps[0].id,'cura');
    assert.equal(plan.activations[0].steps[0].resistance.success,'none');
    assert.match(renderAdvancedAbility(data),/Quem recebe/);
    assert.match(renderAdvancedAbility(data),/Se tiver sucesso/);
});

test('Simples configura área, dano e resistência fixa com o mesmo plano do Avançado', () => {
    const data=definition();
    const edit=(path,value)=>editAdvancedAbility(data,{dataset:{path},value});
    edit('activations.0.steps.0.operation','damage');
    edit('activations.0.steps.0.recipient','area');
    edit('activations.0.area.type','cone');
    editAdvancedAbility(data,{dataset:{list:'activations.0.tests',listAction:'test'}});
    edit('activations.0.steps.0.test',data.activations[0].tests[0].id);
    const plan=compileUniversalAbility(data);
    assert.deepEqual(plan.advanced,[]);
    assert.deepEqual(plan.activations[0].area,{type:'cone',size:3,angle:90});
    const simple=renderAdvancedAbility(data,{simple:true});
    assert.match(simple,/Abertura em graus/);
    assert.match(simple,/Se tiver sucesso/);
    assert.doesNotMatch(simple,/Reforço exigido|Depende de|Adicionar ativação/);
    const scene={grid:{size:100,distance:1.5,units:'m'}};
    const area=areaGeometry({type:'cone',value:3,unit:'m',angle:90},scene,{x:0,y:0},0);
    const token=(id,x,y)=>({actor:{uuid:id},center:{x,y}});
    const recipients=tokensInsideArea([token('source',0,0),token('alvo',150,0),token('alvo',160,0),token('fora',0,150)],area,'source',true);
    assert.deepEqual(recipients.map(({actor})=>actor.uuid),['alvo']);
});

test('uso e custo da ação completa na mesma atualização e cancelamento sem escrita', async () => {
    const data = definition();
    const writes = [];
    const warnings = [];
    const actor = {id: 'a', uuid: 'Actor.a', isOwner: true, effects: [], flags: {},
        system: {pv_atual: 2, pv_max: 4, pm_atual: 3},
        getFlag(scope, name) {return this.flags[name];},
        async update(patch) {
            writes.push(patch);
            for (const [key, value] of Object.entries(patch)) {
                if (key.startsWith('system.')) this.system[key.slice(7)] = value;
                else this.flags[key.replace('flags.multiverso-rpg.', '')] = value;
            }
        }};
    const member = {id: 'm', actor};
    const combat = {started: true, id: 'combat', combatants: [member], combatant: member, round: 1, turn: 0};
    const item = {parent: actor, getFlag: () => data};
    globalThis.game = {combat, user: {id: 'gm'}, users: {activeGM: {id: 'gm'}}};
    globalThis.ui = {notifications: {info() {}, warn(message) {warnings.push(message);}}};
    globalThis.Hooks = {callAll() {}};
    let choice = 0;
    globalThis.foundry = {utils: {escapeHTML: text => text}, applications: {api: {DialogV2: {
        wait: async ({buttons}) => buttons[choice].callback()
    }}}};
    assert.equal(await runUniversalAbility(item), false);
    assert.equal(writes.length, 0);
    choice = 1;
    assert.equal(await runUniversalAbility(item), true);
    assert.equal(writes.length, 1);
    assert.equal(writes[0]['system.pv_atual'], 4);
    assert.equal(writes[0]['system.pm_atual'], 1);
    assert.deepEqual(writes[0]['flags.multiverso-rpg.combatActionsV200'].used, {acao: true, movimento: true, bonus: false});
    assert.equal(await runUniversalAbility(item), false);
    assert.match(warnings.at(-1), /utilizada/);
    assert.equal(writes.length, 1);
    data.activations[0].action='reacao';
    data.activations[0].costs=[{resource:'pm',value:1}];
    assert.equal(await runUniversalAbility(item),true);
    assert.equal(writes.length,2);
    assert.equal(writes[1]['system.pm_atual'],0);
    assert.equal(writes[1]['flags.multiverso-rpg.combatReactionsV1'].current,1);
});

test('ativação externa aplica somente após confirmação e devolve alvo se o custo falhar', async () => {
    const data = definition();
    const activation = data.activations[0];
    activation.action = 'livre';
    activation.maxTargets = 1;
    activation.steps = [{id:'cura',operation:'recover',resource:'pv',value:3,recipient:'selected'}];
    const writes = [];
    function makeActor(id) {
        return {uuid:'Actor.'+id,name:id,isOwner:true,effects:[],items:[],system:{pv_atual:5,pv_max:10,pm_atual:8},
            async update(patch) {
                writes.push([this.name,patch]);
                if (this.fail) throw Error('Falha de gravação');
                for (const [key,value] of Object.entries(patch)) this.system[key.slice(7)] = value;
            }};
    }
    const actor = makeActor('origem');
    const target = makeActor('alvo');
    const item = {type:'skill',parent:actor,getFlag:()=>data};
    const token = {id:'token',actor:target};
    globalThis.canvas = {scene:{id:'lab'},tokens:{placeables:[token]}};
    globalThis.game = {user:{id:'gm',targets:[token]},users:{activeGM:{id:'gm'}}};
    globalThis.ui = {notifications:{info(){},warn(){},error(){}}};
    let choice = 0;
    globalThis.foundry = {utils:{escapeHTML:text=>text},applications:{api:{DialogV2:{
        wait:async ({buttons})=>buttons[choice].callback()
    }}}};
    assert.equal(await runUniversalAbility(item),false);
    assert.equal(writes.length,0);
    choice = 1;
    actor.fail = true;
    assert.equal(await runUniversalAbility(item),false);
    assert.deepEqual(writes.map(([name])=>name),['alvo','origem','alvo']);
    assert.equal(target.system.pv_atual,5);
    actor.fail = false;
    assert.equal(await runUniversalAbility(item),true);
    assert.equal(target.system.pv_atual,8);
    assert.equal(actor.system.pm_atual,6);
});

test('condição falha/sucesso, renovação, bloqueio e expiração usam o rastreador de combate', async () => {
    const data = definition();
    const activation = data.activations[0];
    activation.tests = [{id:'vontade',name:'Vontade',dc:20}];
    activation.steps = [{id:'atordoado',operation:'condition',
        condition:{name:'Atordoado',duration:{kind:'turns',amount:1},reapply:'refresh',blocks:['todas']},
        resistance:{test:'vontade',success:'none',failure:'full'}}];
    const selected = {...compileUniversalAbility(data).activations[0],costs:[]};
    const steps = [];
    for (const total of [21,19]) {
        await planUniversalResourceChanges(selected,{},undefined,{resistance:async()=>total,onCondition:step=>steps.push(step)});
    }
    assert.equal(steps.length,1);
    let tracked = [];
    const actor = {id:'target',uuid:'Actor.target',name:'Alvo',effects:[],
        getFlag:()=>tracked, async setFlag(_scope,_key,value){tracked=value;}};
    const member = {id:'member',actor};
    const combat = {id:'combate',started:true,round:1,turn:0,combatant:member,combatants:[member]};
    globalThis.game = {combat};
    globalThis.canvas = {scene:{id:'scene'}};
    globalThis.foundry = {utils:{randomID:()=>crypto.randomUUID()}};
    globalThis.ChatMessage = {create:async()=>{},getSpeaker:()=>({})};
    const item = {uuid:'Item.origin',name:'Grito',type:'tecnica',system:{props:{}}};
    const applied = planUniversalConditions(actor,item,steps);
    tracked = applied.after;
    assert.equal(applied.create[0].flags['multiverso-rpg'].blocksAction,true);
    actor.effects.push({getFlag:()=>tracked[0].id,async delete(){actor.effects.length=0;}});
    const refreshed = planUniversalConditions(actor,item,steps);
    assert.equal(refreshed.create.length,0);
    assert.equal(refreshed.after[0].id,tracked[0].id);
    const ignored = planUniversalConditions(actor,item,[{...steps[0],condition:{...steps[0].condition,reapply:'ignore'}}]);
    assert.equal(ignored.changed,false);
    const stacked = planUniversalConditions(actor,item,[{...steps[0],condition:{...steps[0].condition,reapply:'stack'}}]);
    assert.equal(stacked.after.length,2);
    const maintenance = {...steps[0],condition:{...steps[0].condition,duration:{kind:'sustained'},
        maintenance:[{resource:'pm',value:1},{resource:'pm',value:2}]}};
    assert.deepEqual(planUniversalConditions(actor,item,[maintenance]).after[0].sustain,{costs:[{resource:'pm',amount:3}]});
    await advanceDurationsAtTurnStart(combat,member,'2:0:member');
    assert.deepEqual(tracked,[]);
    assert.deepEqual(actor.effects,[]);
});

test('gatilho não abre diálogos, debita uso uma vez e recarrega na rodada seguinte', async () => {
    const data = definition();
    Object.assign(data.activations[0],{action:'livre',trigger:'turnStart',usage:{limit:1,recharge:'rodada'}});
    const flags={};
    let writes=0;
    const actor={uuid:'Actor.source',isOwner:true,system:{pv_atual:0,pv_max:20,pm_atual:10},effects:[],
        getFlag(_scope,key){return flags[key];},
        async update(patch){
            writes++;
            for(const [path,value] of Object.entries(patch)){
                const parts=path.split('.');
                if(parts[0]==='system') this.system[parts[1]]=value;
                else (flags[parts[2]]??={})[parts[3]]=value;
            }
        }};
    const member={id:'member',actor};
    globalThis.game={user:{id:'gm',isGM:true},users:{activeGM:{id:'gm'}},
        combat:{id:'combat',round:1,turn:0,started:true,combatant:member,combatants:[member]}};
    globalThis.foundry={utils:{escapeHTML:text=>text},applications:{api:{DialogV2:{
        wait:()=>assert.fail('Uma ativação automática não deve abrir diálogo')
    }}}};
    globalThis.ui={notifications:{warn(){}}};
    const item={id:'item',parent:actor,getFlag:()=>data};
    const run=id=>runUniversalAbility(item,{event:{id,type:'turnStart',activationId:'principal'}});
    assert.equal(await run('turno1'),true);
    assert.equal(await run('turno1'),false);
    assert.equal(await run('outro-evento'),false);
    assert.equal(writes,1);
    assert.equal(actor.system.pm_atual,8);
    assert.equal(actor.system.pv_atual,3);
    game.combat.round=2;
    assert.equal(await run('turno2'),true);
    assert.equal(writes,2);
    assert.equal(actor.system.pm_atual,6);
    const cards=[];
    globalThis.ChatMessage={getSpeaker:()=>({}),create:message=>cards.push(message)};
    try{
        delete data.activations[0].usage;
        data.activations[0].costs=[];
        const before=actor.system.pv_atual;
        assert.equal(await run('com-resultado'),true);
        assert.equal(actor.system.pv_atual,before+3);
        assert.equal(cards.length,1);
        assert.doesNotMatch(cards[0].content,/Recuperou 3 PV/);
        actor.system.pv_atual=actor.system.pv_max;
        assert.equal(await run('sem-resultado'),true);
        assert.equal(cards.length,1);
    }finally{delete globalThis.ChatMessage;}
});

test('passivas universais somam fontes sem gravar valores-base e somem após remoção', () => {
    const data={schemaVersion:1,name:'Passiva',activations:[{id:'passiva',label:'Treino',action:'passiva',steps:[
        {id:'forca',operation:'modifier',attribute:'forcanumero',value:2}
    ]}]};
    const ability={type:'skill',system:{props:{}},getFlag:(_scope,key)=>key==='universalAbility'?data:undefined};
    const actor={items:[ability,{...ability}],system:{forcanumero:5}};
    assert.deepEqual(passiveAttributeBonuses(actor),{forcanumero:4});
    assert.deepEqual(passiveAttributeBonuses(actor),{forcanumero:4});
    actor.items.pop();
    assert.deepEqual(passiveAttributeBonuses(actor),{forcanumero:2});
    data.activations[0].steps[0].value=3;
    assert.deepEqual(passiveAttributeBonuses(actor),{forcanumero:3});
    actor.items[0].getFlag=()=>undefined;
    assert.deepEqual(passiveAttributeBonuses(actor),{});
    assert.equal(actor.system.forcanumero,5);
    assert.match(renderAdvancedAbility(data,{simple:true}),/Bônus ou penalidade/);
});

test('edição escalar preserva o formulário, alterações estruturais o atualizam',()=>{
    const same={advanced:[]};
    const needs=(path,next=same)=>universalEditorNeedsRender({dataset:{path}},same,next,'simple');
    assert.equal(needs('activations.0.steps.0.value'),false);
    assert.equal(needs('activations.0.steps.0.damageType'),false);
    assert.equal(needs('activations.0.steps.0.operation'),true);
    assert.equal(needs('activations.0.tests.1.name'),true);
    assert.equal(needs('activations.0.steps.0.value',{advanced:['fórmula']}),true);
});

test('destino de teletransporte respeita alcance e dimensões do token',()=>{
    const scene={grid:{size:100,distance:1.5,units:'m'},dimensions:{sceneRect:{contains:(x,y)=>x>=0&&y>=0&&x<1000&&y<1000}}};
    const token={center:{x:450,y:450},document:{x:400,y:400,width:1,height:1}};
    assert.deepEqual(teleportDestination(scene,token,{x:650,y:450},3),{before:{x:400,y:400},after:{x:600,y:400}});
    assert.throws(()=>teleportDestination(scene,token,{x:651,y:450},3),/alcance/);
    assert.throws(()=>teleportDestination(scene,token,{x:990,y:450},20),/caber/);
});

test('deslocamento protegido usa trajeto normal e devolução usa teletransporte',async()=>{
    const calls=[];
    const token={
        x:100,y:100,
        async move({x,y,action},options){
            calls.push({action,options});
            Object.assign(this,{x,y});
            return true;
        }
    };
    const move={token,mode:'safeWalk',before:{x:100,y:100},after:{x:300,y:100}};
    await applyUniversalTeleport(move,move.after);
    await applyUniversalTeleport(move,move.before);
    assert.equal(calls[0].action,'walk');
    assert.equal(calls[0].options.constrainOptions.ignoreWalls,false);
    assert.equal(calls[0].options.mvUniversalSpecialWalk,true);
    assert.equal(calls[1].action,'displace');
    assert.equal(calls[1].options.mvUniversalTeleport,true);
});

test('invocação sustentada exige custo e encaminha o NPC modelo ao executor',async()=>{
    const data={schemaVersion:1,name:'Invocar',activations:[{id:'a',label:'Invocar',action:'livre',steps:[
        {id:'npc',operation:'summon',summon:{actorUuid:'Actor.Modelo1',range:9,kind:'sustained'}}
    ]}]};
    assert.throws(()=>compileUniversalAbility(data),/precisa de custos/);
    data.activations[0].steps[0].summon.maintenance=[{resource:'pm',value:2}];
    const plan=compileUniversalAbility(data);
    assert.match(universalWorldIssues(plan,new Map())[0],/Actor\.Modelo1/);
    assert.deepEqual(universalWorldIssues(plan,new Map([['Modelo1',{type:'npc',isOwner:true}]])),[]);
    const summons=[];
    assert.deepEqual(await planUniversalResourceChanges(plan.activations[0],{},undefined,{
        summon:async step=>summons.push(step.summon.actorUuid)
    }),{});
    assert.deepEqual(summons,['Actor.Modelo1']);
});

test('aura compila condições vinculadas ao modelo persistente e concentra manutenção no conjurador',()=>{
    const data={schemaVersion:1,name:'Aura',activations:[{id:'aura',label:'Aura',action:'livre',area:{type:'circle',size:3,
        persistence:{kind:'sustained',reentry:'renew',maintenance:[{resource:'pm',value:2}]}},
        steps:[
            {id:'marca',operation:'condition',recipient:'area',condition:{name:'Marca',duration:{kind:'scene'},reapply:'refresh'}},
            {id:'recupera',operation:'recover',recipient:'area',resource:'sta',value:2},
            {id:'queima',operation:'damage',recipient:'area',resource:'pv',value:'1d4',damageType:'fogo'}
        ]} ]};
    const activation=compileUniversalAbility(data).activations[0];
    const source={id:'origem',uuid:'Actor.origem'},member={id:'m',actor:source};
    const scene={id:'cena',grid:{size:100,distance:1.5,units:'m'}};
    globalThis.game={combat:{id:'cmb',started:true,round:1,turn:0,turns:[member],combatants:[member],combatant:member}};
    globalThis.canvas={};
    const geometry={...areaGeometry({type:'circle',value:3,unit:'m'},scene,{x:50,y:50}),definition:{value:3,unit:'m'}};
    const dataTemplate=universalAuraData({geometry,scene,item:{uuid:'Item.aura',type:'skill',system:{props:{}}},source,activation,castId:'cast'});
    const state=dataTemplate.flags['multiverso-rpg'].persistentArea;
    assert.equal(state.pendingSource,true);
    assert.equal(state.includeCaster,false);
    assert.equal(state.effects[0].conditionName,'Marca');
    assert.equal(state.effects[1].resourceId,'sta');
    assert.equal(state.effects[1].cadence,'periodic');
    assert.equal(state.effects[2].diceFormula,'1d4');
    assert.equal(state.effects[2].damageOrigin,'magico');
    assert.deepEqual(state.sharedSustain,{costs:[{resource:'pm',amount:2}]});
    assert.match(renderAdvancedAbility(data,{simple:true}),/Duração e manutenção da aura/);
    const region={documentName:'Region'};
    const wrapper={id:'cast',parent:{regions:new Map([['cast',region]])},getFlag:()=>state};
    assert.equal(persistentAuraDocument(wrapper),region);
    assert.equal(persistentAuraDocument({...wrapper,getFlag:()=>({})}).id,'cast');
});

test('recarga manual e evento verificado renovam o contador de uma ativação',async()=>{
    const ids={universalRechargeEvents:{ataque_acertado:['antigo']}};
    let writes=0;
    const actor={isOwner:true,getFlag:(_scope,key)=>ids[key],
        async update(patch){
            writes++;
            for(const [path,value] of Object.entries(patch)){
                const [, , flag,key,field]=path.split('.');
                ids[flag]??={};
                if(field)ids[flag][key][field]=value;
                else ids[flag][key]=value;
            }
        }};
    globalThis.game={user:{id:'gm',isGM:true},users:{activeGM:{id:'gm'}}};
    const item={id:'item',parent:actor};
    const activation={id:'a',usage:{limit:1,recharge:'manual'}};
    await actor.update(universalUsagePatch(universalUsage(actor,item,activation)));
    assert.equal(universalUsage(actor,item,activation).ok,false);
    await resetUniversalUsage(item,activation);
    assert.equal(universalUsage(actor,item,activation).ok,true);
    activation.usage.recharge='event:ataque_acertado';
    await actor.update(universalUsagePatch(universalUsage(actor,item,activation)));
    assert.equal(universalUsage(actor,item,activation).ok,false);
    ids.universalRechargeEvents.ataque_acertado.push('novo');
    assert.equal(universalUsage(actor,item,activation).ok,true);
    assert.equal(writes,3);
});

test('evento externo usa o alvo confirmado e ignora reentrega de um evento anterior',async()=>{
    const data={schemaVersion:1,name:'Acerto',activations:[{id:'a',label:'Acerto',action:'livre',trigger:'ataque_acertado',
        steps:[{id:'perda',operation:'spend',resource:'pv',value:2,recipient:'eventTarget'}]}]};
    const flags={};
    const wrong={uuid:'Actor.wrong',system:{pv_atual:10,pv_max:10}};
    const target={uuid:'Actor.target',documentName:'Actor',name:'alvo',isOwner:true,system:{pv_atual:10,pv_max:10},
        effects:[],items:[],async update(patch){this.system.pv_atual=patch['system.pv_atual'];}};
    const actor={uuid:'Actor.source',isOwner:true,system:{},effects:[],
        getFlag(_scope,key){return flags[key];},
        async update(patch){
            for(const [path,value] of Object.entries(patch)){
                const [, , flag,key]=path.split('.');
                (flags[flag]??={})[key]=value;
            }
        }};
    const item={id:'item',parent:actor,type:'skill',getFlag:()=>data};
    globalThis.game={user:{id:'gm',isGM:true,targets:[{id:'errado',actor:wrong}]},users:{activeGM:{id:'gm'}}};
    globalThis.foundry={utils:{escapeHTML:text=>text},applications:{api:{DialogV2:{wait:()=>assert.fail('Gatilho não deve abrir diálogo.')}}}};
    globalThis.fromUuid=async uuid=>uuid===target.uuid?target:null;
    const run=id=>runUniversalAbility(item,{event:{type:'ataque_acertado',id,activationId:'a',targetUuid:target.uuid}});
    assert.equal(await run('primeiro'),true);
    assert.equal(await run('segundo'),true);
    assert.equal(await run('primeiro'),false);
    assert.equal(target.system.pv_atual,6);
    assert.equal(wrong.system.pv_atual,10);
});

test('aprovação narrativa resolve dependências e rola cada golpe separadamente',async()=>{
    const data={schemaVersion:1,name:'Sequência',activations:[{id:'a',label:'Sequência',action:'livre',steps:[
        {id:'decisao',operation:'narrative',instruction:'Confirme se o ataque aconteceu.'},
        {id:'golpes',after:'decisao',operation:'damage',resource:'pv',value:'1d6',damageType:'fogo',hits:2},
        {id:'independente',operation:'recover',resource:'pm',value:1}
    ]}]};
    const activation=compileUniversalAbility(data).activations[0];
    const stats={pv:12,pv_max:12,pm:1,pm_max:5};
    let dice=0;
    const evaluate=async()=>++dice;
    assert.deepEqual(await planUniversalResourceChanges(activation,stats,evaluate,{decide:async()=>false}),{pm:2});
    assert.equal(dice,0);
    assert.deepEqual(await planUniversalResourceChanges(activation,stats,evaluate,{decide:async()=>true,protectDamage:value=>value}),{pv:9,pm:2});
    assert.equal(dice,2);
    await assert.rejects(planUniversalResourceChanges(activation,stats,evaluate,{decide:async()=>null}),/cancelada/);
});

test('cada golpe contestado tem seu teste independente e só acertos rolam dano',async()=>{
    const data={schemaVersion:1,name:'Três golpes',activations:[{id:'a',label:'Ativar',action:'livre',maxTargets:1,steps:[
        {id:'golpes',operation:'damage',recipient:'selected',resource:'pv',value:'1d6',damageType:'fisico',hits:3,
            opposed:{attack:'Físico',defense:'Acrobacia',tie:'defender'}}
    ]}]};
    const compiled=compileUniversalAbility(data);
    const hits=[];
    let rolls=0;
    const result=await planUniversalResourceChanges(compiled.activations[0],{pv:12,pv_max:12},async()=>{rolls++;return 3;},{
        oppose:async(_step,index)=>{hits.push(index);return index!==1;},protectDamage:value=>value
    });
    assert.deepEqual(hits,[0,1,2]);
    assert.equal(rolls,2);
    assert.deepEqual(result,{pv:6});
    assert.match(renderAdvancedAbility(data),/Teste do defensor/);
});

test('defesas nativas preservam empate e Esquiva parcial no dano planejado',async()=>{
    assert.equal(nativeDefenseOutcome('esquiva',12,12).succeeded,false);
    assert.equal(nativeDefenseOutcome('bloqueio',12,12).succeeded,true);
    assert.equal(nativeDefenseOutcome('esquiva',11,12).partial,true);
    const entry={costs:[],tests:[],steps:[{id:'dano',operation:'damage',resource:'pv',value:10,hits:3,
        recipient:'selected',damageType:'físico',opposed:{attack:'Físico',native:'esquiva'}}]};
    const data={schemaVersion:1,name:'Sequência',activations:[{...entry,id:'a',label:'Atacar',action:'livre',maxTargets:1}]};
    assert.match(compileUniversalAbility(data).preview[0],/contra esquiva/);
    assert.match(renderAdvancedAbility(data),/Esquiva nativa/);
    const block=structuredClone(data);
    block.activations[0].steps[0].opposed.native='bloqueio';
    assert.throws(()=>compileUniversalAbility(block),/redução de Bloqueio/);
    block.activations[0].steps[0].opposed.blockReduction=2;
    assert.match(renderAdvancedAbility(block),/Redução em Bloqueio/);
    assert.doesNotThrow(()=>compileUniversalAbility(block));
    const flags={};
    const actor={uuid:'Actor.defesa',id:'defesa',getFlag:(_scope,key)=>flags[key]};
    const other={id:'m',actor};
    globalThis.game={combat:{id:'combat',started:true,round:1,turn:0,combatant:other,combatants:[other]}};
    assert.equal(planReactionDebit(actor,2).after.current,0);
    assert.throws(()=>planReactionDebit(actor,3),/insuficientes/);
    const outcome=[{hit:false},{hit:true,half:true},{hit:true,reduction:2}];
    const changed=await planUniversalResourceChanges(entry,{pv:20,pv_max:20},undefined,{
        oppose:async(_step,index)=>outcome[index],protectDamage:amount=>amount
    });
    assert.deepEqual(changed,{pv:7});
});

test('invocação confirmada pode usar ações no turno do conjurador',()=>{
    const source={uuid:'Actor.conjurador',id:'conjurador',getFlag:(_scope,key)=>key==='universalSummonCasts'?{cast:true}:undefined};
    const member={id:'m',actor:source};
    const summon={uuid:'Scene.scene.Token.summon.Actor.model',id:'summon',effects:[],getFlag:()=>undefined,
        token:{getFlag:()=>({combatId:'combat',combatantId:'m',sourceUuid:source.uuid,id:'cast'})}};
    const combat={id:'combat',started:true,round:1,turn:0,combatant:member,combatants:new Map([[member.id,member]])};
    globalThis.game={combat};
    assert.equal(actionStatus(summon,'acao').ok,true);
    combat.combatant={id:'outro',actor:{id:'outra',uuid:'Actor.outra'}};
    assert.match(actionStatus(summon,'acao').reason,/próprio turno/);
});

test('dano fica no card para aplicação manual e mantém origem mágica por golpe',async()=>{
    const data={schemaVersion:1,name:'Sequência',activations:[{id:'a',label:'Sequência',action:'livre',maxTargets:1,steps:[
        {id:'golpes',operation:'damage',resource:'pv',recipient:'selected',value:5,damageType:'fogo',hits:2}
    ]}]};
    const makeActor=(id,receives)=>({uuid:'Actor.'+id,name:id,documentName:'Actor',isOwner:true,
        effects:[{id:'link',getFlag:(_scope,key)=>key==='universalDamageRedirect'?{recipientUuid:'Actor.'+receives,percent:50}:undefined}],
        items:[],system:{pv_atual:20,pv_max:20},async update(patch){if('system.pv_atual' in patch)this.system.pv_atual=patch['system.pv_atual'];}});
    const actor=makeActor('origem','alvo'),target=makeActor('alvo','origem');
    globalThis.game={user:{id:'gm',targets:[{id:'t',actor:target}]},users:{activeGM:{id:'gm'}}};
    globalThis.foundry={utils:{escapeHTML:text=>text,randomID:()=>crypto.randomUUID()},applications:{api:{DialogV2:{wait:async({buttons})=>buttons[buttons[0].action==='apply'?0:1].callback()}}}};
    const sent=[];
    globalThis.ChatMessage={create:async data=>sent.push(data),getSpeaker:()=>({})};
    globalThis.fromUuid=async uuid=>uuid===actor.uuid?actor:target;
    globalThis.ui={notifications:{info(){},warn(){},error(){}}};
    assert.equal(await runUniversalAbility({type:'skill',parent:actor,getFlag:()=>data}),true);
    assert.equal(target.system.pv_atual,20);
    assert.equal(actor.system.pv_atual,20);
    assert.deepEqual(sent.at(-1).flags['multiverso-rpg'].manualDamage.map(e=>[e.actorUuid,e.amount,e.damageOrigin,e.damageType]),
        [['Actor.alvo',5,'magico','fogo'],['Actor.alvo',5,'magico','fogo']]);
});

test('condição por rodada expira sem turno próprio e não acumula além do limite',async()=>{
    const step={id:'marca',operation:'condition',condition:{name:'Marca',duration:{kind:'rounds',amount:2},
        reapply:'stack',stackLimit:1,stackGroup:'Marcas de teste'}};
    let tracked=[];
    const actor={id:'a',uuid:'Actor.a',name:'Alvo',effects:[],getFlag:()=>tracked,setFlag:async(_scope,_key,value)=>{tracked=value;}};
    globalThis.canvas={scene:{id:'scene'}};
    globalThis.game={combat:{id:'combat',started:true,round:1},actors:{contents:[actor]}};
    globalThis.foundry={utils:{randomID:()=>crypto.randomUUID()}};
    const item={uuid:'Item.a',name:'Condição',type:'skill',system:{props:{}}};
    tracked=planUniversalConditions(actor,item,[step]).after;
    assert.equal(tracked[0].universalExpiresRound,3);
    const trackingId=tracked[0].id;
    actor.effects.push({getFlag:()=>trackingId,delete:async()=>{actor.effects.length=0;}});
    assert.equal(planUniversalConditions(actor,item,[step]).changed,false);
    assert.equal(planUniversalConditions(actor,{...item,uuid:'Item.outra'},[{...step,id:'segunda'}]).changed,false);
    await expireUniversalRoundConditions(game.combat,2);
    assert.equal(actor.effects.length,1);
    await expireUniversalRoundConditions(game.combat,3);
    assert.deepEqual(actor.effects,[]);
    assert.deepEqual(tracked,[]);
});

test('modificador temporário incide apenas no teste e termina na saída do próximo turno',async()=>{
    const actor={id:'a',uuid:'Actor.a',name:'Alvo',system:{agilidadenumero:6},effects:[]};
    const member={id:'m',actor};
    let tracked=[];
    actor.getFlag=()=>tracked;
    actor.setFlag=async(_scope,_key,value)=>{tracked=value;};
    const combat={id:'combat',started:true,round:1,turn:0,combatants:new Map([[member.id,member]]),combatant:member};
    combat.combatants.find=predicate=>[...combat.combatants.values()].find(predicate);
    globalThis.canvas={scene:{id:'scene'}};
    globalThis.game={combat};
    globalThis.foundry={utils:{randomID:()=>crypto.randomUUID()}};
    const step={id:'bonus',operation:'condition',condition:{name:'Bônus',duration:{kind:'turnEnd',amount:1},
        reapply:'refresh',testBonus:{test:'Agilidade',value:5},incomingAttackAdvantage:true}};
    const {after,create:[data]}=planUniversalConditions(actor,{name:'Fonte',uuid:'Item.fonte',system:{props:{}}},[step]);
    tracked=after;
    actor.effects.push({getFlag:(scope,key)=>data.flags[scope][key],delete:async()=>{actor.effects.length=0;}});
    assert.deepEqual(data.changes,[]);
    assert.equal(conditionTestModifiers(actor,'agilidadenumero')[0].formula,'5');
    assert.deepEqual(conditionTestModifiers(actor,'resistencianumero'),[]);
    assert.equal(incomingAttackAdvantage(actor),true);
    await expireUniversalTurnEndConditions(combat,{round:1,turn:0,combatantId:'m'});
    await advanceDurationsAtTurnStart(combat,member,'2:0:m');
    assert.equal(actor.effects.length,1);
    await expireUniversalTurnEndConditions(combat,{round:2,turn:0,combatantId:'m'});
    assert.deepEqual(tracked,[]);
    assert.deepEqual(actor.effects,[]);
    assert.equal(incomingAttackAdvantage(actor),false);
    assert.equal(actor.system.agilidadenumero,6);
});

test('registro persistente devolve uma gravação interrompida e preserva a confirmada',async()=>{
    let pending={};
    const createActor=(id,pv)=>({uuid:'Actor.'+id,documentName:'Actor',isOwner:true,name:id,system:{pv_atual:pv},receipts:{},
        getFlag(){return this.receipts;},async update(patch){
            for(const [key,value] of Object.entries(patch)){
                const field=key.split('.').at(-1);
                if(key.startsWith('system.'))this.system[field]=value;
                else if(field.startsWith('-='))delete this.receipts[field.slice(2)];
                else this.receipts[field]=value;
            }
        }});
    const source=createActor('source',10),target=createActor('target',10);
    globalThis.fromUuid=async uuid=>uuid===source.uuid?source:target;
    globalThis.game={user:{id:'gm',isGM:true},users:{activeGM:{id:'gm'}},settings:{
        get:()=>structuredClone(pending),set:async(_scope,_key,value)=>{pending=structuredClone(value);}
    }};
    const entry={uuid:target.uuid,before:{pv_atual:10},after:{pv_atual:6}};
    const interrupted=await beginUniversalJournal(source,[entry]);
    await target.update({'system.pv_atual':6,...journalReceipt(interrupted,'applied')});
    releaseJournalLock(interrupted);
    assert.deepEqual(await recoverUniversalJournal(),{recovered:[interrupted],blocked:[]});
    assert.equal(target.system.pv_atual,10);
    const committed=await beginUniversalJournal(source,[entry]);
    await target.update({'system.pv_atual':6,...journalReceipt(committed,'applied')});
    await source.update(journalReceipt(committed,'committed'));
    releaseJournalLock(committed);
    assert.deepEqual(await recoverUniversalJournal(),{recovered:[committed],blocked:[]});
    assert.equal(target.system.pv_atual,6);
    assert.deepEqual(pending,{});
});

test('recuperação após interrupção restaura condições rastreadas e remove só marcadores registrados',async()=>{
    let pending={};
    const tracked=[{id:'novo'}],base=[{id:'legado'}];
    const original={id:'anterior',getFlag:()=> 'legado'};
    const marker={id:'novo-effect',getFlag:()=> 'novo'};
    const makeActor=(id)=>({uuid:'Actor.'+id,documentName:'Actor',name:id,isOwner:true,system:{pv_atual:10},
        effects:new Map(),flags:{},getFlag(_scope,key){return this.flags[key];},
        async deleteEmbeddedDocuments(_type,ids){for(const item of ids)this.effects.delete(item);},
        async update(patch){
            for (const [path,value] of Object.entries(patch)){
                const keys=path.split('.');
                if(keys[0]==='system')this.system[keys[1]]=value;
                else if(keys.length===3)this.flags[keys[2]]=value;
                else if(keys[3].startsWith('-='))delete (this.flags[keys[2]]??{})[keys[3].slice(2)];
                else (this.flags[keys[2]]??={})[keys[3]]=value;
            }
        }});
    const source=makeActor('origem'),target=makeActor('alvo');
    globalThis.fromUuid=async uuid=>uuid===source.uuid?source:target;
    globalThis.game={user:{id:'gm',isGM:true},users:{activeGM:{id:'gm'}},
        settings:{get:()=>pending,set:async(_scope,_key,value)=>{pending=value;}}};
    const id=await beginUniversalJournal(source,[{uuid:target.uuid,before:{pv_atual:10},after:{pv_atual:6},
        conditions:{before:base,after:tracked,markers:[{id:marker.id,trackingId:'novo'}],
            retire:[{id:original.id,trackingId:'legado'}]}}]);
    target.effects.set(original.id,original);
    target.effects.set(marker.id,marker);
    await target.update({'system.pv_atual':6,'flags.multiverso-rpg.trackedDurations':tracked,...journalReceipt(id,'applied')});
    releaseJournalLock(id);
    assert.deepEqual(await recoverUniversalJournal(),{recovered:[id],blocked:[]});
    assert.equal(target.system.pv_atual,10);
    assert.deepEqual(target.flags.trackedDurations,base);
    assert.deepEqual([...target.effects.keys()],[original.id]);
    const committed=await beginUniversalJournal(source,[{uuid:target.uuid,before:{},after:{},
        conditions:{before:base,after:tracked,markers:[{id:marker.id,trackingId:'novo'}],
            retire:[{id:original.id,trackingId:'legado'}]}}]);
    target.effects.set(marker.id,marker);
    await target.update({'flags.multiverso-rpg.trackedDurations':tracked,...journalReceipt(committed,'applied')});
    await source.update(journalReceipt(committed,'committed'));
    releaseJournalLock(committed);
    assert.deepEqual(await recoverUniversalJournal(),{recovered:[committed],blocked:[]});
    assert.deepEqual([...target.effects.keys()],[marker.id]);
});

test('recuperação deixa o token alterado por outra operação para revisão',async()=>{
    let pending={};
    const source={uuid:'Actor.source',documentName:'Actor',isOwner:true,getFlag:()=>undefined};
    const token={uuid:'Scene.test.Token.actor',documentName:'Token',name:'Alvo',isOwner:true,
        parent:{id:'test'},x:900,y:400,getFlag:(_scope,_key)=>({[id]:'move'}),
        async update(){assert.fail('um token em posição divergente não deve ser alterado');}};
    globalThis.fromUuid=async uuid=>uuid===source.uuid?source:token;
    globalThis.game={user:{id:'gm',isGM:true},users:{activeGM:{id:'gm'}},
        settings:{get:()=>pending,set:async(_scope,_key,value)=>{pending=value;}}};
    const id=await beginUniversalJournal(source,[],[],{moves:[{uuid:token.uuid,sceneId:'test',
        before:{x:400,y:400},after:{x:600,y:400}}]});
    releaseJournalLock(id);
    const result=await recoverUniversalJournal();
    assert.deepEqual(result.recovered,[]);
    assert.match(result.blocked[0],/se moveu/);
    assert.ok(Object.hasOwn(pending,id));
});

test('dois turnos narrativos aceitam modificador reversível e fórmula legada de Fluxos',async()=>{
    const data={schemaVersion:1,name:'Força',activations:[{id:'a',label:'Força',action:'livre',
        costs:[{resource:'extra',value:2},{resource:'pm',value:1}],steps:[{id:'m',operation:'modifier',
        attribute:'forcanumero',value:'max(3, @força + pm_atual)',condition:{name:'Força temporária',
        duration:{kind:'turns',amount:2},reapply:'refresh'}}]}]};
    const activation=compileUniversalAbility(data).activations[0];
    const steps=[];
    assert.deepEqual(await planUniversalResourceChanges(activation,{extra:5,pm:3,forca:3},undefined,
        {onCondition:step=>steps.push(step)}),{extra:3,pm:2});
    assert.equal(steps[0].condition.attributeBonus.delta,5);
    globalThis.game={combat:null};
    globalThis.canvas={scene:null};
    globalThis.CONST={ACTIVE_EFFECT_MODES:{ADD:2}};
    globalThis.foundry={utils:{randomID:()=>crypto.randomUUID()}};
    const marker=planUniversalConditions({id:'a',effects:[],getFlag:()=>[]},
        {uuid:'Item.force',name:'Força',system:{props:{}}},steps);
    assert.equal(marker.after[0].remaining,2);
    assert.equal(marker.after[0].narrativeDuration,true);
    assert.deepEqual(marker.create[0].changes,[{key:'system.forcanumero',value:'5',mode:2,priority:20}]);
});

test('registra efeito periódico narrativo sem adiantar a duração e preserva a origem do dano',async()=>{
    const damage={id:'tick',operation:'damage',resource:'pv',damageType:'fogo',periodic:{kind:'turns',amount:2},value:'1d6 + 2'};
    const data={schemaVersion:1,name:'Fogo recorrente',activations:[{id:'a',label:'Fogo',action:'livre',steps:[damage]}]};
    const plan=compileUniversalAbility(data).activations[0];
    const scheduled=[],damageRows=[];
    const changes=await planUniversalResourceChanges(plan,{},async()=>5,{
        manualDamage:(amount)=>damageRows.push(amount),onPeriodic:(step,amount,formula)=>scheduled.push({step,amount,formula,origin:'magico'})});
    assert.deepEqual(changes,{});
    assert.deepEqual(damageRows,[5]);
    globalThis.game={combat:null};
    globalThis.canvas={scene:null};
    globalThis.foundry={utils:{randomID:()=>crypto.randomUUID()}};
    let tracked=[];
    const actor={id:'a',system:{pv_atual:10,pv_max:10},effects:[],getFlag:()=>tracked};
    const item={uuid:'Item.fire',name:'Fogo recorrente',system:{props:{}},parent:{uuid:'Actor.caster'}};
    tracked=planUniversalConditions(actor,item,[],scheduled).after;
    assert.equal(tracked[0].narrativeDuration,true);
    assert.equal(tracked[0].remaining,2);
    assert.equal(tracked[0].periodic.damageType,'fogo');
    assert.equal(tracked[0].periodic.damageOrigin,'magico');
    assert.equal(tracked[0].periodic.diceFormula,'1d6 + 2');
    assert.equal(planUniversalConditions(actor,item,[],scheduled).after.length,1);
});
