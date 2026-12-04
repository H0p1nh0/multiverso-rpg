import assert from 'node:assert/strict';
import test from 'node:test';
import {attackReactionOutcome,matchesAttackReaction} from '../module/attack-reaction-config.mjs';
import {compileUniversalAbility,hasUniversalManualActivation,planUniversalResourceChanges} from '../module/universal-effects.mjs';
import {attackReactionOptions,commitAttackReaction} from '../module/attack-reactions.mjs';
import {renderUniversalSettings} from '../module/universal-advanced-editor.mjs';

const reaction={id:'aparar',label:'Aparar',action:'reacao',steps:[],costs:[{resource:'sta',value:4}],usage:{limit:1,recharge:'rodada'},
    sharedUse:{key:'modo',period:'rodada',limit:100,mode:'defesa'},attackReaction:{test:'Cortantes',weaponType:'cortante',
        filter:{mode:'ranged',delivery:'projectile'},success:'cancel',failure:'continue',redirect:{margin:5,defense:'bloqueio'}}};
const incoming={mode:'ranged',delivery:'projectile',origin:'fisico'};
const ability=(...activations)=>({schemaVersion:1,name:'Aparar',activations});
const item=data=>({type:'tecnica',id:'ability',uuid:'Actor.defender.Item.ability',getFlag:(_ns,key)=>key==='universalAbility'?data:null});

test('reação de ataque é válida sem efeito artificial e não vira ativação manual',()=>{
    const data=ability(reaction);
    assert.match(compileUniversalAbility(data).preview[0],/Cortantes contra o resultado do ataque/);
    assert.equal(hasUniversalManualActivation(item(data)),false);
    for(const changes of [{action:'acao'},{trigger:'ataque_acertado'},{steps:[{id:'x',operation:'narrative',instruction:'Aguardar'}]}]){
        assert.throws(()=>compileUniversalAbility(ability({...reaction,...changes})),/resposta a ataque/);
    }
});

test('filtros compõem modo, origem e entrega e descartam redirecionamentos recursivos',()=>{
    const filter=reaction.attackReaction.filter;
    assert.ok(matchesAttackReaction(filter,incoming));
    assert.ok(matchesAttackReaction(filter,{...incoming,origin:'magico'}));
    assert.equal(matchesAttackReaction({...filter,origin:'magico'},incoming),false);
    for(const delivery of ['area','mental','direct',undefined]){
        assert.equal(matchesAttackReaction(filter,{...incoming,delivery}),false);
    }
    assert.equal(matchesAttackReaction(filter,{...incoming,redirected:true}),false);
    assert.equal(matchesAttackReaction(filter,{...incoming,mode:'melee'}),false);
});

test('empate desvia e só margem de cinco abre redirecionamento; fracasso mantém ataque',()=>{
    const rule=reaction.attackReaction;
    assert.deepEqual(attackReactionOutcome(rule,14,15),{margin:-1,succeeded:false,cancelled:false,canRedirect:false});
    assert.deepEqual(attackReactionOutcome(rule,15,15),{margin:0,succeeded:true,cancelled:true,canRedirect:false});
    assert.equal(attackReactionOutcome(rule,19,15).canRedirect,false);
    assert.equal(attackReactionOutcome(rule,20,15).canRedirect,true);
});

test('janela oferece só com arma cortante equipada, STA, reação e modalidade disponível',()=>{
    const flags={},stats={pv_atual:30,sta_atual:4};
    const actor={id:'defender',uuid:'Actor.defender',type:'personagem',system:stats,items:[],effects:[],statuses:new Set(),
        getFlag:(_ns,key)=>flags[key]};
    const sword={type:'equipamento',system:{equipado:true,quantidade:1},getFlag:(_ns,key)=>key==='itemMotorV1'?{
        kind:'ataque',enableAttack:true,damageType:'cortante'
    }:null};
    actor.items.push(item(ability(reaction)),sword);
    const combatant={id:'c1',actor};
    globalThis.game={combat:{id:'combat',round:1,turn:0,started:true,combatant,combatants:[combatant],turns:[combatant]}};
    assert.equal(attackReactionOptions(actor,incoming).length,1);
    assert.equal(attackReactionOptions(actor,incoming,0).length,0);
    sword.system.equipado=false;
    assert.equal(attackReactionOptions(actor,incoming).length,0);
    sword.system.equipado=true;
    stats.sta_atual=3;
    assert.equal(attackReactionOptions(actor,incoming).length,0);
    stats.sta_atual=4;
    actor.statuses.add('Incapacitado');
    assert.equal(attackReactionOptions(actor,incoming).length,0);
    actor.statuses.clear();
    flags.universalBondCounters={'ability:modo':{marker:'combat:1',mode:'investida',used:1}};
    assert.equal(attackReactionOptions(actor,incoming).length,0);
    game.combat.round=2;
    assert.equal(attackReactionOptions(actor,incoming).length,1);
    delete globalThis.game;
});

test('os dois modos exibem filtro, perícia e as regras de redirecionamento',()=>{
    for(const simple of [true,false]){
        const html=renderUniversalSettings(ability(reaction),0,{simple,collapsible:!simple});
        for(const field of ['filter.delivery','filter.origin','weaponType','redirect.margin','redirect.defense']){
            assert.ok(html.includes('attackReaction.'+field),field);
        }
    }
});

test('retomar uma defesa liquidada reutiliza o débito e a rolagem após nova execução',async()=>{
    const scope='multiverso-rpg',messages=new Map(),flags={};
    const actor={id:'defender',uuid:'Actor.defender',type:'personagem',system:{pv_atual:30,sta_atual:8},effects:[],items:[],
        getFlag:(_scope,key)=>flags[key]};
    let updates=0;
    actor.update=async patch=>{
        updates++;
        for(const [path,value] of Object.entries(patch)){
            if(path==='system.sta_atual')actor.system.sta_atual=value;
            else{
                const [key,child]=path.split('.').slice(2);
                if(child)(flags[key]??={})[child]=value;
                else flags[key]=value;
            }
        }
    };
    const technique={...item(ability(reaction)),parent:actor};
    actor.items=[technique,{type:'equipamento',system:{equipado:true},getFlag:(_scope,key)=>key==='itemMotorV1'?{kind:'ataque',damageType:'cortante'}:null}];
    const combatant={id:'t',actor};
    globalThis.game={messages,combat:{id:'c',round:1,turn:0,started:true,combatant,combatants:[combatant],turns:[combatant]}};
    globalThis.fromUuid=async uuid=>uuid===technique.uuid?technique:null;
    globalThis.Roll={fromData:()=>({toMessage:async data=>data})};
    globalThis.foundry={utils:{escapeHTML:value=>value}};
    globalThis.ChatMessage={getSpeaker:()=>({actor:actor.id}),create:async data=>messages.set(data._id,data)};
    try{
        const [payerChoice]=attackReactionOptions(actor,incoming);
        const result={payerChoice,label:'Aparar',test:'Cortantes',roll:{total:20},succeeded:true};
        for(let attempt=0;attempt<2;attempt++)assert.equal(await commitAttackReaction({data:{profile:incoming}},result,{id:'decision'},actor),true);
        assert.equal(updates,1);
        assert.equal(actor.system.sta_atual,4);
        assert.equal(actor.getFlag(scope,'combatReactionsV1').current,1);
        assert.equal(messages.size,1);
    }finally{
        for(const key of ['game','fromUuid','Roll','foundry','ChatMessage'])delete globalThis[key];
    }
});

test('dano redirecionado usa uma avaliação do dano original e registra zero no alvo defendido',async()=>{
    const data=compileUniversalAbility(ability({id:'ataque',label:'Ataque',action:'acao',maxTargets:1,steps:[
        {id:'golpe',operation:'damage',recipient:'selected',resource:'pv',value:'1d8 + 3',damageType:'perfurante',
            opposed:{attack:'Pontaria',defense:'Acrobacia',tie:'defender',mode:'ranged',delivery:'projectile'}}
    ]})).activations[0];
    const seen=[],ledger=new Map();
    await planUniversalResourceChanges(data,{pv:40},async formula=>{seen.push(formula);return 9;},{
        targetCount:1,outcomeLedger:ledger,
        oppose:async()=>({hit:false,critical:false,redirectUuid:'Actor.source',originalCritical:true}),
        damageFormulaFor:(_step,formula,result)=>result.critical?`2 * (${formula})`:formula,
        manualDamage:(amount,_step,_hit,_formula,_outcome,defense)=>seen.push([amount,defense.redirectUuid])
    });
    assert.deepEqual(seen,['2 * (1d8 + 3)',[9,'Actor.source']]);
    assert.equal([...ledger.values()][0][0].damage,0);
});
