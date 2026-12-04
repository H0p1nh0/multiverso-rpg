import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {combatRecipient,privateCombatQueryAllowed} from '../module/private-combat.mjs';
import {nativeCombatCard} from '../module/item-motor.mjs';
import {resistancePrompt,universalCastMarkup} from '../module/universal-resistance-chat.mjs';

test('entrega direcionada aceita somente a identidade do mestre ativo e do jogador destinatário',()=>{
    const owner={id:'owner'}, visitor={id:'visitor'}, gm={id:'gm',isGM:true}, other={id:'other',isGM:true};
    assert.equal(privateCombatQueryAllowed(gm,gm,owner.id,owner),true);
    assert.equal(privateCombatQueryAllowed(other,gm,owner.id,owner),false);
    assert.equal(privateCombatQueryAllowed(owner,gm,owner.id,owner),false);
    assert.equal(privateCombatQueryAllowed(gm,gm,owner.id,visitor),false);
});

test('NPC controlado explicitamente pelo jogador recebe a própria janela',()=>{
    const owner={id:'owner',active:true}, gm={id:'gm',isGM:true};
    const actor={id:'npc',type:'npc',ownership:{owner:3},testUserPermission:()=>true};
    assert.equal(combatRecipient(actor,[owner,gm],gm),owner);
    assert.equal(combatRecipient({...actor,ownership:{default:3}},[owner,gm],gm),gm);
});

test('card mostra as fórmulas e os totais e entrega cada rolagem ao renderer nativo',()=>{
    const item={name:'Lâmina Dourada',parent:{name:'Combatente'},system:{descricao:'Descrição da arma'}};
    const state={status:'damage',attackTotal:109,attackFormula:'1d20 + 90',targetName:'Defensor',defense:{total:20}};
    const roll={toJSON:()=>({class:'Roll',formula:'1d20 + 90',total:109})}, damage={total:105,formulaLabel:'1d6 + 100',damageType:'Cortante'};
    const markup=nativeCombatCard(item,state,roll,damage,{...roll,formula:'1d6 + 100'});
    assert.match(markup,/Ataque.*dice-formula.*1d20 \+ 90.*dice-total.*109/s);
    assert.match(markup,/Dano.*dice-formula.*1d6 \+ 100.*dice-total.*105/s);
    assert.equal((markup.match(/data-mv-native-roll=/g)??[]).length,2);
    assert.doesNotMatch(markup,/<dt>|<dl>/);
    assert.match(markup,/data-mv-native-damage-result/);
    assert.doesNotMatch(markup,/<details[^>]* open|Cortante|Total da defesa/);
});

test('resistência universal troca os botões por um único resultado recolhido',()=>{
    globalThis.foundry={utils:{escapeHTML:s=>String(s).replaceAll('<','&lt;')}};
    const cast={item:'Manifestação Bestial',source:'Defensor de teste',resistances:[]};
    const request=resistancePrompt({label:'Vontade',dc:15,target:'Defensor de teste',source:'Defensor de teste'});
    const pending=universalCastMarkup(cast,request);
    assert.match(pending,/Manifestação Bestial/);
    assert.match(pending,/Vontade/);
    assert.match(pending,/DT 15/);
    assert.match(pending,/data-mv-universal-resist/);
    assert.match(pending,/data-mv-universal-cancel-resist/);
    const resolved=universalCastMarkup({...cast,resistances:[{label:'Vontade',target:'Defensor de teste',dc:15,total:21,roll:{formula:'1d20 + 4',dice:'17'}}]});
    assert.equal((resolved.match(/mv-metric-total/g)??[]).length,1);
    assert.match(resolved,/Vontade · DT 15.*21/s);
    assert.match(resolved,/1d20 \+ 4/);
    assert.doesNotMatch(resolved,/data-mv-universal-resist|data-mv-universal-cancel-resist|<details[^>]* open/);
});

test('confirmação manual ainda dispara acerto quando a defesa foi anotada antes do alvo',async()=>{
    globalThis.foundry.applications={api:{ApplicationV2:class {}}};
    const {confirmedWeaponOutcome}=await import('../module/universal-events.mjs');
    const state={status:'damage',defense:{choice:'pass',succeeded:false},targetUuid:'Actor.alvo'};
    assert.equal(confirmedWeaponOutcome({status:'damage'},state),'ataque_acertado');
    assert.equal(confirmedWeaponOutcome({status:'pending'},state),null);
    assert.equal(confirmedWeaponOutcome({defense:{succeeded:true}},{status:'miss',defense:{choice:'bloqueio',succeeded:true}}),'ataque_errado');
    assert.equal(confirmedWeaponOutcome({defense:{}},{status:'pending',defense:{choice:'manual'}}),null);
});

test('publicação da defesa usa o Roll nativo e reaproveita a mensagem ao recuperar o trabalho',async()=>{
    const {publishDefenseRoll}=await import('../module/combat-native-ui.mjs');
    const oldChat=globalThis.ChatMessage,oldGame=globalThis.game;
    const messages=new Map();
    const actor={id:'alvo'};
    globalThis.game={messages};
    globalThis.ChatMessage={getSpeaker:({actor})=>({actor:actor.id}),
        create:(data,{keepId})=>{assert.ok(keepId);messages.set(data._id,data);return data;}};
    let calls=0;
    const roll={toMessage:(data,options)=>{calls++;assert.deepEqual(options,{messageMode:'public',create:false});return {...data,rolls:[{total:19}]};}};
    try{
        const data=await publishDefenseRoll(actor,'esquiva',roll,{id:'job',succeeded:true});
        assert.match(data.flavor,/Esquiva · Sucesso/);
        assert.equal(data.speaker.actor,actor.id);
        assert.equal((await publishDefenseRoll(actor,'esquiva',roll,{id:'job'})).rolls[0].total,19);
        assert.equal(calls,1);
    }finally{globalThis.ChatMessage=oldChat;globalThis.game=oldGame;}
});

test('o tema legado nunca oculta uma mensagem inteira por conter uma rolagem nativa',()=>{
    const css=readFileSync(new URL('../styles/personagem.css',import.meta.url),'utf8');
    const rules=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    for(const [,selectors,declarations] of rules){
        if(!/^\s*display\s*:\s*none\b/m.test(declarations))continue;
        assert.ok(!selectors.split(',').some(selector=>/\.chat-message:has\(\.dice-roll\)(?:\s*:not\([^\n]+\))?\s*$/.test(selector)),selectors);
    }
});
