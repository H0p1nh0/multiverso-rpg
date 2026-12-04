import test from 'node:test';
import assert from 'node:assert/strict';
import {updatePersistentAreaTurn,renderAuraResults,rollInitialAuraDamage} from '../module/persistent-areas.mjs';
import {combatRolls} from '../module/compact-combat-card.mjs';
import {createEffectChatCard} from '../module/effect-chat.mjs';
import {renderTurnEventCard} from '../module/turn-event-card.mjs';

function auraFixture({universal=false,pm=4}={}){
    const payments={};
    const caster={id:'caster',uuid:'Actor.caster',name:'Conjurador',system:{pm_atual:pm},effects:[],
        getFlag:(_scope,flag)=>flag==='universalAuraPayments'?payments:undefined,
        update:async patch=>{
            if(Object.hasOwn(patch,'system.pm_atual'))caster.system.pm_atual=patch['system.pm_atual'];
            if(Object.hasOwn(patch,'flags.multiverso-rpg.universalAuraPayments.cast'))payments.cast=patch['flags.multiverso-rpg.universalAuraPayments.cast'];
        }};
    const ally={id:'ally',actor:{id:'ally'}},owner={id:'owner',actor:caster},enemy={id:'enemy',actor:{id:'enemy'}};
    const combat={id:'combat',started:true,round:1,turn:1,turns:[ally,owner,enemy],get combatant(){return this.turns[this.turn];}};
    const data={combatId:combat.id,sceneId:'scene',sourceUuid:caster.uuid,sourceActorId:caster.id,combatantId:owner.id,
        castId:'cast',duration:'sustained',createdRound:1,createdTurn:1,lastOwnOrdinal:1,firstOwnStartSeen:true,
        sharedSustain:{costs:[{resource:'pm',amount:1}]},universal,links:[]};
    const template={id:'template',uuid:'Scene.scene.MeasuredTemplate.template',getFlag:()=>data,
        // Imita uma cena que aceita a alteração de documento sem persistir a flag.
        setFlag:async()=>{},delete:async()=>{scene.templates.contents.length=0;}};
    const scene={id:'scene',templates:{contents:[template]},getEmbeddedDocument:()=>scene.templates.contents[0]};
    template.parent=scene;
    globalThis.game={user:{isGM:true,id:'gm'},users:{activeGM:{id:'gm'}},scenes:[scene],combat};
    globalThis.fromUuid=async()=>caster;
    return {combat,caster,payments,scene};
}

for(const universal of [false,true]){
    test('sustentação cobra só no turno próprio e sobrevive à flag de aura desatualizada · '+(universal?'universal':'legada'),async()=>{
        const {combat,caster,payments}=auraFixture({universal});
        try{
            await updatePersistentAreaTurn(combat);
            assert.equal(caster.system.pm_atual,4);
            combat.round=2;combat.turn=0;
            await updatePersistentAreaTurn(combat);
            assert.equal(caster.system.pm_atual,4);
            combat.turn=1;
            await Promise.all([updatePersistentAreaTurn(combat),updatePersistentAreaTurn(combat)]);
            await updatePersistentAreaTurn(combat);
            assert.equal(caster.system.pm_atual,3);
            assert.equal(payments.cast,2);
            combat.turn=2;
            await updatePersistentAreaTurn(combat);
            assert.equal(caster.system.pm_atual,3);
            combat.round=3;combat.turn=1;
            await updatePersistentAreaTurn(combat);
            assert.equal(caster.system.pm_atual,2);
        }finally{delete globalThis.game;delete globalThis.fromUuid;}
    });
}

test('sustentação sem Mana encerra a aura apenas no começo do turno da fonte',async()=>{
    const {combat,caster,scene}=auraFixture({pm:0});
    try{
        combat.round=2;combat.turn=0;
        await updatePersistentAreaTurn(combat);
        assert.equal(scene.templates.contents.length,1);
        combat.turn=1;
        await updatePersistentAreaTurn(combat);
        assert.equal(scene.templates.contents.length,0);
        assert.equal(caster.system.pm_atual,0);
    }finally{delete globalThis.game;delete globalThis.fromUuid;}
});

test('cura inicial de dois aliados retorna as duas rolagens ao card principal sem publicar cards próprios',async()=>{
    const actors=['Fonte','Aliado'].map((name,index)=>{
        const actor={uuid:'Actor.'+index,name,isOwner:true,system:{pv_atual:1,pv_max:12},
            update:async patch=>{actor.system.pv_atual=patch['system.pv_atual'];}};
        return actor;
    });
    const data={castId:'c',area:{type:'circle',center:{x:100,y:100},radius:300},itemUuid:'Item.aura',
        effects:[{type:'recurso',resourceId:'pv',cadence:'periodic',op:'somar',diceFormula:'1d4+2'}]};
    const template={uuid:'template',getFlag:()=>data,setFlag:async(_scope,_key,flags)=>Object.assign(data,flags)};
    const messages=[];
    globalThis.game={user:{isGM:true},combat:null};
    globalThis.fromUuid=async()=>({name:'Chama das Graças'});
    globalThis.ChatMessage={create:async message=>messages.push(message)};
    globalThis.Roll=class {constructor(formula){this.formula=formula;this.total=5;} async evaluate(){return this;} toJSON(){return {formula:this.formula,total:this.total};}};
    try{
        const tokens=actors.map((actor,index)=>({id:'token'+index,actor,x:index*100,y:0,parent:{grid:{size:100}}}));
        const results=await rollInitialAuraDamage(template,tokens);
        assert.equal(messages.length,0);
        assert.deepEqual(actors.map(actor=>actor.system.pv_atual),[6,6]);
        assert.equal(results.length,2);
        assert.equal(results.flatMap(result=>result.rolls).length,2);
        const html=await renderAuraResults(results);
        assert.match(html,/Aliado/);
        assert.equal(html.match(/dice-formula/g)?.length,2);
        assert.doesNotMatch(html,/1 → 6|PV recuperados/);
        assert.deepEqual(await rollInitialAuraDamage(template,tokens),[]);
    }finally{for(const key of ['game','fromUuid','ChatMessage','Roll'])delete globalThis[key];}
});

test('rolagens e eventos exibem fórmulas e totais, sem saldos ou recuperação efetiva',()=>{
    const roll={total:9,formula:'1d8+2',toJSON:()=>({formula:'1d8+2',total:9})};
    const group=combatRolls([{label:'Cura',roll},{label:'Resistência',roll}]);
    assert.match(group,/class="mv-compact-pair"/);
    assert.match(group,/class="dice-formula">1d8\+2</);
    assert.match(group,/class="dice-total mv-metric-total">9</);
    const html=renderTurnEventCard({actorName:'Aliado',events:[{kind:'change',resource:'pv_atual',name:'Cura',before:42,after:44,roll}]});
    assert.doesNotMatch(html,/42|44|→/);
    assert.match(html,/data-mv-no-apply/);
});

test('teste do conjurador fica no card do efeito e fora da aplicação de dano',async()=>{
    const actor={uuid:'Actor.fonte',name:'Fonte',system:{pv_atual:12,pv_max:40}};
    const roll=(formula,total)=>({formula,total,toJSON:()=>({formula,total})});
    const damage=roll('1d8',5),testRoll=roll('1d20+2',18);
    const records=[];
    globalThis.game={user:{id:'fonte'},users:[{isGM:true,id:'gm'}]};
    globalThis.ChatMessage={
        getSpeaker:()=>({actor:'fonte'}),
        create:async message=>{records.push(message);return {id:'message'+records.length,update:async()=>{}};}
    };
    try{
        await createEffectChatCard({actor,item:{name:'Ativação',uuid:'Item.ativacao'},before:{pv_atual:12},
            after:{pv_atual:15},formulas:[],resistances:[],rolls:[damage],
            testResults:[{roll:testRoll,label:'Vontade · DT 15 · Sucesso'}]});
        assert.equal(records.length,2);
        assert.deepEqual(records[0].whisper,['fonte','gm']);
        assert.deepEqual(records[1].rolls,[damage,testRoll]);
        assert.match(records[1].content,/data-mv-no-apply[^>]*>.*Vontade/s);
        assert.doesNotMatch(records[1].content,/12 → 15|PV recuperados/);
    }finally{delete globalThis.game;delete globalThis.ChatMessage;}
});
