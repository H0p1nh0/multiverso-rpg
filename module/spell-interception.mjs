import {combatTick,isActionBlocked} from './action-economy.mjs';
import {tokenDocumentDistance} from './creature-bonds.mjs';
import {signedResourceBalance} from './extra-flux.mjs';
import {createPrivateCombat,registerPrivateCombatType,requestPrivateChoice,waitPrivateCombat,waitPrivateCombatDialog} from './private-combat.mjs';
import {reactionStatus,spendReaction} from './reaction-combat.mjs';
import {rollOriginalResistance} from './resistance-test.mjs';
import {rollData} from './universal-resistance-chat.mjs';
import {acquireUniversalAuthority,releaseUniversalAuthority,verifyUniversalServerAuthority} from './universal-authority.mjs';

const scope='multiverso-rpg',query='multiversoSpellInterception';
const pending=new Set(),attempts=new Map(),nativeChecks=new Map();
const promptTimeout=25000;
const activeMaster=()=>game.user?.id===game.users?.activeGM?.id&&game.user?.isGM;
const current=(scene,tick)=>activeMaster()&&game.combat?.started&&
    (!game.combat.scene||game.combat.scene.id===scene.id)&&combatTick()===tick;

export function spellCombatScene(combat,caster,sceneHint){
    if(combat?.scene)return combat.scene;
    // A global encounter has no scene of its own. Its combatants retain their tokens and scenes.
    const participants=[...(combat?.combatants??[])].filter(entry=>entry.token?.actor?.uuid===caster?.uuid);
    const currentToken=combat?.combatant?.token;
    const scenes=new Map(participants.flatMap(entry=>{
        const scene=entry.token.parent;
        return scene?[[scene.id,scene]]:[];
    }));
    if(currentToken?.actor?.uuid===caster?.uuid&&currentToken?.parent)return currentToken.parent;
    return scenes.get(sceneHint)??(scenes.size===1?scenes.values().next().value:null);
}
export const spellReactionOf=item=>item?.getFlag?.(scope,'spellReactionV1');

export function activationClassification(item){
    const legacy=item.getFlag?.(scope,'spellProfileV1');
    const explicit=item.getFlag?.(scope,'activationClassificationV1')??{};
    const friendly=legacy==='friendly'||Object.entries(item.system?.props??{}).some(([key,value])=>
        /^mvAreaTargetMode\d*$/.test(key)&&value==='friendly');
    return {
        nature:['','physical','nonphysical','magic'].includes(explicit.nature)?explicit.nature:
            legacy==='friendly'||legacy==='spell'?'magic':'',
        interaction:['neutral','friendly','hostile'].includes(explicit.interaction)?explicit.interaction:friendly?'friendly':'neutral',
        legacyMundane:legacy==='mundane'
    };
}

export function castIsHostileMagic(item,activationId){
    if(!['skill','tecnica'].includes(item?.type))return false;
    const {nature,interaction,legacyMundane}=activationClassification(item);
    if(interaction==='friendly'||nature==='physical'||nature==='nonphysical')return false;
    if(nature==='magic')return true;
    if(legacyMundane)return false;
    const original=item.parent?.items?.get(item.getFlag?.(scope,'originItemId'));
    if(item.getFlag?.(scope,'itemCastCloneV1')&&original?.getFlag(scope,'itemMotorV1')?.magical===true)return true;
    const rows=item.getFlag?.(scope,'universalAbility')?.activations??[];
    return rows.some(row=>(activationId?row.id===activationId:rows.length===1)&&
        (row.steps??[]).some(step=>step.damageOrigin==='magico'));
}

export function opposingDispositions(first,second){
    return Math.abs(first)===1&&Math.abs(second)===1&&first!==second;
}

export function committedSpellPatch(actor,costs){
    const balance=signedResourceBalance(actor,costs);
    if(!balance.ok)throw Error('Fluxos insuficientes para concluir a conjuração interrompida.');
    return Object.fromEntries([...balance.totals].map(([key,amount])=>['system.'+key,Number(actor.system[key])-amount]));
}

class InterruptedSpell extends Error{}
export function checkNativeSpellConfirmation(item,costs){return nativeChecks.get(item)?.(costs);}
export async function executeWithNativeSpellCheck(item,execute,pay){
    if(!castIsHostileMagic(item)||!game.combat?.started)return execute();
    if(nativeChecks.has(item))return false;
    nativeChecks.set(item,async costs=>{
        const result=await interceptSpell(item);
        if(result==='blocked')throw Error('Uma conjuração já está sendo resolvida ou o turno mudou.');
        if(!result)return;
        if(!await pay(costs))throw Error('Não foi possível registrar o custo da conjuração interrompida.');
        await announceInterruptedSpell(item,result);
        throw new InterruptedSpell();
    });
    try{return await execute();}
    catch(error){if(error instanceof InterruptedSpell)return true;throw error;}
    finally{nativeChecks.delete(item);}
}

export async function announceInterruptedSpell(item,result){
    const text=result==='partial'?'Anulação parcial. O mestre conduz os efeitos restantes.':'Conjuração anulada.';
    const title=foundry.utils.escapeHTML(item.name);
    await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:item.parent}),
        content:'<section class="mv-ability-descriptive"><h3>'+title+'</h3><p>'+text+'</p></section>'})
        .catch(error=>console.error('Multiverso | Registro de conjuração',error));
}

export async function interceptSpell(item,activationId){
    const combat=game.combat,tick=combatTick(combat);
    if(!combat?.started||!castIsHostileMagic(item,activationId))return null;
    const scene=spellCombatScene(combat,item.parent,globalThis.canvas?.scene?.id);
    if(!scene)return null;
    const master=game.users.activeGM;
    if(!master)return null;
    const message={id:foundry.utils.randomID(),item:item.uuid,activationId,scene:scene.id,tick};
    if(activeMaster())return handleCast(message,{user:game.user});
    try{return await master.query(query,message,{timeout:115000});}
    catch(error){
        console.warn('Multiverso | A janela de conjuração foi interrompida',error);
        return 'blocked';
    }
}

async function handleCast(message,{user}){
    if(!activeMaster()||!user?.active||!/^[a-z0-9]{16}$/i.test(message?.id??'')||typeof message.item!=='string')return 'blocked';
    const scene=game.scenes.get(message.scene);
    if(!scene||!current(scene,message.tick))return 'blocked';
    const item=await fromUuid(message.item);
    const actor=item?.parent;
    if(actor?.documentName!=='Actor'||!actor.testUserPermission(user,'OWNER')||!castIsHostileMagic(item,message.activationId)||
        spellCombatScene(game.combat,actor,scene.id)?.id!==scene.id)return 'blocked';
    const key=actor.uuid;
    if(attempts.has(message.id))return 'blocked';
    if(pending.has(key))return 'blocked';
    pending.add(key);
    attempts.set(message.id,Date.now());
    for(const [id,time] of attempts)if(Date.now()-time>240000)attempts.delete(id);
    try{return await resolveSpell(scene,message,actor,item);}
    finally{pending.delete(key);}
}

async function resolveSpell(scene,{id,tick},caster,item){
    const tokens=Array.from(scene.tokens);
    const combatToken=game.combat.combatant?.token;
    const source=combatToken?.parent?.id===scene.id&&combatToken.actor?.uuid===caster.uuid?combatToken:
        tokens.find(token=>token.actor?.uuid===caster.uuid);
    if(!source)return null;
    const candidates=new Map();
    for(const target of tokens){
        const actor=target.actor;
        if(!actor||actor.uuid===caster.uuid||!opposingDispositions(source.disposition,target.disposition))continue;
        const ability=Array.from(actor.items).find(row=>spellReactionOf(row));
        const rule=spellReactionOf(ability);
        if(!rule||typeof rule.test!=='string'||typeof rule.opposingTest!=='string'||!(rule.range>0))continue;
        const distance=tokenDocumentDistance(source,target);
        if(distance>rule.range+.001||distance>=(candidates.get(actor.uuid)?.distance??Infinity))continue;
        if(isActionBlocked(actor,'reacao')||!reactionStatus(actor).ok)continue;
        candidates.set(actor.uuid,{actor,ability,rule,distance});
    }
    const choices=[{id:'accept',label:'Usar reação'},{id:'ignore',label:'Ignorar'}];
    // One decision window per cast. Order nearby reactors deterministically.
    const [candidate]=[...candidates.values()].sort((a,b)=>a.distance-b.distance||a.actor.uuid.localeCompare(b.actor.uuid));
    if(!candidate)return null;
    const {actor,ability,rule}=candidate;
    const accepted=await requestPrivateChoice(id+'-offer',actor,{title:ability.name,
        choices,timeout:promptTimeout,reaction:{
            reactor:actor.name,source:caster.name,action:item.name,eventLabel:'Conjuração detectada',sourceLabel:'Conjurador',
            test:rule.test,opposingTest:rule.opposingTest,
            tie:rule.tie==='reactor'?'Empates favorecem quem reage.':'',
            outcome:'Ao vencer a disputa, o mestre poderá anular a magia.',cost:'Consome 1 Reação'
        }});
    if(!current(scene,tick))return 'blocked';
    if(accepted!=='accept'||!await paySpellReaction(actor,id,scene,tick))return null;
    const result=await Promise.all([requestPrivateSpellTest(id+'-reactor',actor,rule.test,tick),
        requestPrivateSpellTest(id+'-caster',caster,rule.opposingTest,tick)]);
    if(!current(scene,tick))return 'blocked';
    if(result.some(roll=>!Number.isFinite(roll?.total)))return null;
    if(!(result[0].total>result[1].total||result[0].total===result[1].total&&rule.tie==='reactor'))return null;
    const choice=await requestPrivateChoice(id+'-outcome',actor,{title:ability.name,forceGM:true,
        reason:rule.test+' '+result[0].total+' · '+rule.opposingTest+' '+result[1].total,
        choices:[{id:'cancelled',label:'Anular magia'},{id:'partial',label:'Anulação parcial'}],timeout:promptTimeout});
    return current(scene,tick)?choice==='partial'?'partial':'cancelled':'blocked';
}

async function paySpellReaction(actor,id,scene,tick){
    const authority=await acquireUniversalAuthority();
    try{
        await verifyUniversalServerAuthority(authority);
        if(!current(scene,tick)||isActionBlocked(actor,'reacao'))return false;
        const previous=actor.getFlag(scope,'spellReactionReceiptsV1')??[];
        if(previous.includes(id))return true;
        return (await spendReaction(actor,{actorPatch:{['flags.'+scope+'.spellReactionReceiptsV1']:[...previous.slice(-31),id]}})).ok;
    }finally{await releaseUniversalAuthority(authority);}
}

async function requestPrivateSpellTest(key,actor,test,tick){
    const job=await createPrivateCombat('spell-test',key,actor,{},{
        actorUuid:actor.uuid,test,tick
    },{expires:Date.now()+promptTimeout,onlineOnly:true});
    return waitPrivateCombat(job,{timeout:promptTimeout});
}

export function registerSpellInterception(){
    CONFIG.queries[query]=handleCast;
    registerPrivateCombatType('spell-test',{
        render:async view=>{
            const actor=await fromUuid(view.actorUuid);
            if(!actor?.isOwner)return null;
            const result=await rollOriginalResistance(actor,view.test,null,{silent:true,withoutConsumption:true,optionalEquipment:true,
                waitForRoll:options=>waitPrivateCombatDialog(view.expires,options)});
            return result?.roll?rollData(result.roll):{cancel:true};
        },
        settle:(def,answer)=>def.expires>Date.now()&&Number.isFinite(answer.total)?{total:answer.total}:null
    });
}
