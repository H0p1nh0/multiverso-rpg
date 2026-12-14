import {naturalFailedBlockReduction} from './configurable-combat.mjs';
import {nativeCombatCard,parseItemCritical,rollPendingWeaponDamage} from './item-motor.mjs';
import {createPrivateCombat,privateCombatAvailable,registerPrivateCombatType,waitPrivateCombat,readPrivateCombatSecret,writePrivateCombatSecret} from './private-combat.mjs';
import {publishDefenseRoll,rollDefense,triggerDefenseEquipment} from './combat-native-ui.mjs';
import {consumeConditionTestModifiers} from './condition-mechanics.mjs';
import {reactionStatus,planReactionDebit,REACTION_FLAG} from './reaction-combat.mjs';
import {isActionBlocked,combatTick} from './action-economy.mjs';
import {summonActionOwner} from './universal-summons.mjs';
import {acquireUniversalAuthority,verifyUniversalServerAuthority,releaseUniversalAuthority} from './universal-authority.mjs';
import {attackReactionOptions,resolveAttackReaction,commitAttackReaction,attackReactionWasPaid} from './attack-reactions.mjs';

const scope='multiverso-rpg';
const opening=new Set();
const actorToken=actor=>(globalThis.canvas?.tokens?.placeables??[]).find(token=>token.actor?.uuid===actor?.uuid);
const escape=value=>foundry.utils.escapeHTML(String(value??''));
export function mappedDefenseAvailable(source,target){
    return Boolean(privateCombatAvailable()&&globalThis.game?.combat?.started&&actorToken(source)&&actorToken(target));
}
export function specialDefenseAvailable(target,profile,available){
    return Boolean(privateCombatAvailable()&&combatTick()&&attackReactionOptions(target,profile,available).length);
}
export async function requestCombatDefense({source,target,item,attack,id,available,profile,messageId=null}){
    const current=available??reactionStatus(target).current;
    const hasReaction=current>0&&!isActionBlocked(target,'reacao');
    const special=hasReaction&&combatTick()?attackReactionOptions(target,profile,current):[];
    const message=messageId?game.messages.get(messageId):null;
    const state=message?.getFlag(scope,'itemAttackRollV2');
    const existing=state?.reactionWindow;
    const expires=existing?.expires??(Date.now()+600000);
    if(existing&&(existing.expires<=Date.now()||existing.tick!==combatTick()))return null;
    if(message&&existing&&!special.length)await message.update({[`flags.${scope}.itemAttackRollV2.reactionWindow`]:null});
    if(!mappedDefenseAvailable(source,target)&&!special.length)return null;
    if(message&&special.length&&!existing){
        if(state?.status!=='pending'||state.defense)return null;
        await message.update({[`flags.${scope}.itemAttackRollV2.reactionWindow`]:{expires,tick:combatTick()}});
    }
    const job=await createPrivateCombat('defense','defense:'+id,target,
        {attack,targetUuid:target.uuid,sourceUuid:source.uuid,tick:combatTick(),available:current,messageId,profile,special},
        {title:'Defender '+target.name,reason:source.name+' · '+item.name,attack,reactions:hasReaction?current:0,
            ...(special.length?{tick:combatTick()}:{}),special:special.map(({label,summary,costs})=>({label,summary,costs}))},
        {expires,onlineOnly:special.length>0});
    return messageId?job:await waitPrivateCombat(job,{timeout:100000});
}
async function renderDefense(view){
    const special=view.special??[];
    const buttons=(view.reactions?[['bloqueio','Bloquear'],['esquiva','Esquivar']]:[])
        .concat(special.map(({label},index)=>['reaction-'+index,label]),[['pass','Não defender'],['manual','Deixar para o mestre']]);
    const decision=await foundry.applications.api.DialogV2.wait({window:{title:view.title},position:{width:440},content:
        `<div class="mv-private-prompt${special.length?' mv-private-reactions':''}"><div class="mv-private-heading"><strong>${escape(view.reason)}</strong></div>
        <div class="mv-private-defense-values"><span>Ataque <strong>${escape(view.attack)}</strong></span><span>Reações <strong>${escape(view.reactions)}</strong></span></div>
        ${view.reactions?'<div class="mv-private-defense-fields"><label>Modo <select name="mode"><option value="normal">Normal</option><option value="vantagem">Vantagem</option><option value="desvantagem">Desvantagem</option></select></label><label>Ajuste de defesa <input name="bonus" value="0"></label></div>':''}
        ${special.map(({label,summary,costs})=>`<section class="mv-private-reaction"><div class="mv-private-heading"><strong>${escape(label)}</strong><span class="mv-private-cost">${escape(costs.map(({resource,value})=>value+' '+resource.toUpperCase()).concat('1 Reação').join(' · '))}</span></div>${summary?`<p>${escape(summary)}</p>`:''}</section>`).join('')}</div>`,
        buttons:buttons.map(([choice,label])=>({action:choice,label:escape(label),callback:(_e,button,dialog)=>{
            const form=button.form??dialog.element;
            return {choice,mode:form.querySelector('[name="mode"]')?.value??'normal',bonus:form.querySelector('[name="bonus"]')?.value.trim()||'0'};
        }})),rejectClose:false});
    return decision|| (special.length?{choice:'manual'}:null);
}
async function commitWeaponDefense(def,result,job){
    const message=game.messages.get(def.data.messageId);
    const state=message?.getFlag(scope,'itemAttackRollV2');
    if(!state||state.status!=='pending'||state.defense||result.choice==='manual'&&!state.reactionWindow)return;
    const target=await fromUuid(def.actorUuid);
    const owner=summonActionOwner(target,'reacao',game.combat);
    const receipt='universalDefenseDebits';
    let authority;
    try{
        authority=await acquireUniversalAuthority();
        await verifyUniversalServerAuthority(authority);
        const latest=message.getFlag(scope,'itemAttackRollV2');
        if(latest.status!=='pending'||latest.defense||latest.targetUuid!==def.actorUuid||latest.attackTotal!==def.data.attack)return;
        const paid=attackReactionWasPaid(target,job.id);
        if((def.data.tick!==combatTick()||def.expires<=Date.now())&&!paid)return;
        const item=await fromUuid(latest.itemUuid);
        if(!item?.parent||item.parent.uuid!==def.data.sourceUuid)return;
        if(result.special){
            let reflected=await readPrivateCombatSecret(job,'universalRedirectedDamage');
            if(result.redirectUuid&&!reflected){
                const original=await rollPendingWeaponDamage(message.id,item,latest);
                reflected={roll:original.damage.toJSON(),detail:{...original.detail,targetUuid:item.parent.uuid,
                    profile:{...latest.profile,redirected:true},redirected:true,redirectedByUuid:target.uuid}};
                await writePrivateCombatSecret(job,'universalRedirectedDamage',reflected);
            }
            if(!await commitAttackReaction(def,result,job,target))result={choice:'manual',succeeded:false};
            else{
                const {choice,total,succeeded,cancelled,redirectUuid}=result;
                const next={...latest,defense:{choice,total,succeeded,cancelled},status:cancelled?'miss':'pending',
                    critical:!cancelled&&Number.isInteger(latest.natural)&&latest.natural>=parseItemCritical(latest.attackConfig.critical).threshold};
                const damage=reflected?Roll.fromData(reflected.roll):null;
                const cardState=redirectUuid?{...next,targetName:item.parent.name}:next;
                await message.update({content:nativeCombatCard(item,cardState,message.rolls[0],reflected?.detail,damage),
                    ...(damage?{rolls:[...message.rolls,damage],[`flags.${scope}.itemDamageRollV2`]:reflected.detail}:{}),
                    [`flags.${scope}.itemAttackRollV2`]:next});
                return;
            }
        }
        if(!['pass','manual'].includes(result.choice)){
            if(!owner.getFlag(scope,receipt)?.[job.id]){
                const debit=planReactionDebit(target,1);
                await owner.update({[`flags.${scope}.${REACTION_FLAG}`]:debit.after,
                    [`flags.${scope}.${receipt}.${job.id}`]:true,
                    [`flags.${scope}.reactionSuccessEventV1`]:{nonce:job.id,combatId:game.combat.id,round:game.combat.round,
                        ...(result.choice==='esquiva'&&result.succeeded?{dodge:true}:{})}});
            }
            await publishDefenseRoll(target,result.choice,Roll.fromData(result.roll),{...result,id:job.id});
            const tests=await Promise.all((result.consumableTests??[]).map(async ({uuid,index})=>{
                const effect=await fromUuid(uuid);
                return effect?{effect,index,uses:'once'}:null;
            }));
            await consumeConditionTestModifiers(tests.filter(Boolean)).catch(error=>console.warn('Multiverso | Condição da defesa',error));
        }
        const defense=result.choice==='bloqueio'&&!result.succeeded?{...result,naturalReduction:naturalFailedBlockReduction(target)}:result;
        const next={...latest,defense,status:result.succeeded?'miss':'pending',
            critical:!result.succeeded&&Number.isInteger(latest.natural)&&latest.natural>=parseItemCritical(latest.attackConfig.critical).threshold};
        await message.update({content:nativeCombatCard(item,next,message.rolls[0]),[`flags.${scope}.itemAttackRollV2`]:next});
        triggerDefenseEquipment(target,result.choice,result.succeeded);
    }finally{if(authority)await releaseUniversalAuthority(authority);}
}
async function settleDefense(def,answer,job){
    const target=await fromUuid(def.actorUuid);
    const stillActive=target&&def.expires>Date.now()&&def.data.tick===combatTick();
    if(def.data.messageId&&game.messages.get(def.data.messageId)?.getFlag(scope,'itemAttackRollV2')?.defense)
        return game.messages.get(def.data.messageId).getFlag(scope,'itemAttackRollV2').defense;
    if(!target||def.data.messageId&&game.messages.get(def.data.messageId)?.getFlag(scope,'itemAttackRollV2')?.status!=='pending')
        return {choice:'manual',succeeded:false,partial:false};
    let result=await readPrivateCombatSecret(job,'privateCombatDefenseRoll');
    if(!result){
        if(stillActive&&typeof answer.choice==='string'&&/^reaction-\d+$/.test(answer.choice))
            result=await resolveAttackReaction(def,answer,job,target)??{choice:'manual',succeeded:false,partial:false};
        else if(stillActive&&['esquiva','bloqueio'].includes(answer.choice)&&Math.min(reactionStatus(target).current,def.data.available)>0&&!isActionBlocked(target,'reacao')){
            const rolled=await rollDefense(target,answer.choice,{attack:def.data.attack,preview:true,available:def.data.available,
                weaponDefense:!!def.data.messageId,decision:{mode:answer.mode,bonus:String(answer.bonus??'0').slice(0,80)}})
                .catch(error=>{ui.notifications.warn(error.message);return null;});
            if(rolled?.ok)result={...rolled,choice:answer.choice};
            else if(!rolled)result={choice:'manual',succeeded:false,partial:false};
        }
        result??={choice:stillActive&&answer.choice==='manual'?'manual':'pass',succeeded:false,partial:false};
        await writePrivateCombatSecret(job,'privateCombatDefenseRoll',result);
    }
    if(def.data.messageId)await commitWeaponDefense(def,result,job);
    else if(result.special){
        let authority;
        try{
            authority=await acquireUniversalAuthority();
            await verifyUniversalServerAuthority(authority);
            if(!(def.data.tick===combatTick()&&def.expires>Date.now())&&!attackReactionWasPaid(target,job.id)||
                !await commitAttackReaction(def,result,job,target,{publish:false}))return {choice:'manual',succeeded:false,partial:false};
        }finally{if(authority)await releaseUniversalAuthority(authority);}
    }
    return result;
}

async function weaponWindow(message){
    if(!game.user?.isGM||game.users.activeGM?.id!==game.user.id)return;
    const state=message.getFlag(scope,'itemAttackRollV2');
    if(state?.status!=='pending'||!state.targetUuid||state.defense||opening.has(message.id))return;
    opening.add(message.id);
    try{
        const item=await fromUuid(state.itemUuid),target=await fromUuid(state.targetUuid);
        if(!item?.parent||!target||message.speaker?.actor!==item.parent.id||Number(message.rolls[0]?.total)!==state.attackTotal||
            !message.author||!message.author.isGM&&!item.parent.testUserPermission(message.author,'OWNER'))return;
        await requestCombatDefense({source:item.parent,target,item,attack:state.attackTotal,id:message.id,profile:state.profile,messageId:message.id});
    }finally{opening.delete(message.id);}
}
export function registerCombatWindows(){
    registerPrivateCombatType('defense',{render:renderDefense,settle:settleDefense});
    const open=message=>void weaponWindow(message).catch(error=>console.error('Multiverso | Defesa automática',error));
    Hooks.on('createChatMessage',open);
    Hooks.on('updateChatMessage',(message,changes)=>{if(changes.flags?.[scope]?.itemAttackRollV2)open(message);});
    const resume=()=>{for(const message of game.messages)if(message.getFlag(scope,'itemAttackRollV2')?.reactionWindow?.expires>Date.now())open(message);};
    Hooks.once('ready',resume);
    Hooks.on('userConnected',resume);
}
