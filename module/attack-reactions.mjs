import {attackReactionOutcome,matchesAttackReaction} from './attack-reaction-config.mjs';
import {compileUniversalAbility,universalAbilityOf,universalRequirementIssues} from './universal-effects.mjs';
import {readUniversalStat} from './universal-runtime.mjs';
import {isActionBlocked,combatTick} from './action-economy.mjs';
import {sharedBondStatus,bondCounterPatch} from './creature-bonds.mjs';
import {summonActionOwner,summonBlockReason} from './universal-summons.mjs';
import {fluxById} from './extra-flux.mjs';
import {universalUsage,universalUsagePatch} from './skill-uses.mjs';
import {itemMotorConfig} from './item-motor.mjs';
import {exactDamageType} from './damage-profile.mjs';
import {planReactionDebit,reactionStatus,REACTION_FLAG} from './reaction-combat.mjs';
import {rollOriginalResistance} from './resistance-test.mjs';
import {publishDefenseRoll,rollDefense} from './combat-native-ui.mjs';
import {createPrivateCombat,waitPrivateCombat,readPrivateCombatSecret,writePrivateCombatSecret} from './private-combat.mjs';
import {announceBleedingAction,planBleedingAction} from './bleeding-condition.mjs';

const scope='multiverso-rpg',paidFlag='universalAttackReactionDebits',reactionFlag='universalDefenseDebits';
const nameKey=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const inactive=new Set(['unconscious','inconsciente','incapacitated','incapacitado','paralyzed','paralisado','dead','morto','morrendo']);

function reactionPatch(actor,item,activation,profile){
    const {attackReaction:rule}=activation;
    if(!rule||!matchesAttackReaction(rule.filter,profile)||Number(actor.system.pv_atual)<=0||
        isActionBlocked(actor,'reacao')||[...(actor.statuses??[]),...Array.from(actor.effects??[])
            .filter(effect=>!effect.disabled&&!effect.isSuppressed).map(effect=>effect.name)].some(value=>inactive.has(nameKey(value))))return null;
    if(rule.weaponType&&(isActionBlocked(actor,'movimento')||!Array.from(actor.items??[]).some(weapon=>{
        if(weapon.type!=='equipamento'||!weapon.system?.equipado||Number(weapon.system.quantidade??1)<1)return false;
        const config=itemMotorConfig(weapon);
        const type=config.damageType==='outro'?config.customDamageType:config.damageType;
        return config.enableAttack&&(!config.syncRequired||config.synced)&&exactDamageType(type)===rule.weaponType;
    })))return null;
    if(summonBlockReason(actor,item,activation.costs)||
        universalRequirementIssues(activation,key=>readUniversalStat(actor,key)).length)return null;
    const use=universalUsage(actor,item,activation),shared=sharedBondStatus(actor,item,activation.sharedUse);
    if(!use.ok||!shared.ok)return null;
    const patch={...universalUsagePatch(use),...bondCounterPatch(shared)};
    for(const cost of activation.costs){
        const key=fluxById(actor,cost.resource)?.key;
        if(!key)return null;
        const path='system.'+key,current=patch[path]??actor.system[key];
        if(!Number.isFinite(current)||current<cost.value)return null;
        patch[path]=current-cost.value;
    }
    return patch;
}

export function attackReactionOptions(actor,profile,available=reactionStatus(actor).current){
    if(!profile?.mode||!profile.origin||available<1||!reactionStatus(actor).ok)return [];
    return Array.from(actor.items??[]).flatMap(item=>{
        const data=universalAbilityOf(item);
        if(!data?.activations?.some(activation=>activation.attackReaction))return [];
        let activations;
        try{activations=compileUniversalAbility(data).activations;}
        catch(error){console.warn('Multiverso | Resposta a ataque inválida',item.name,error);return [];}
        return activations.filter(activation=>reactionPatch(actor,item,activation,profile)!==null)
            .map(activation=>({itemUuid:item.uuid,activationId:activation.id,label:activation.label,
                summary:activation.attackReaction.summary??'',costs:activation.costs,
                signature:JSON.stringify(activation)}));
    });
}

async function liveActivation(actor,choice){
    const item=await fromUuid(choice.itemUuid);
    if(item?.parent?.uuid!==actor.uuid)return null;
    const data=universalAbilityOf(item);
    if(!data)return null;
    let activation;
    try{activation=compileUniversalAbility(data).activations.find(entry=>entry.id===choice.activationId);}
    catch(error){console.warn('Multiverso | A reação foi alterada durante a defesa',error);return null;}
    return activation?.attackReaction&&JSON.stringify(activation)===choice.signature?{item,activation}:null;
}

export async function resolveAttackReaction(def,answer,job,actor){
    const choice=def.data.special?.[Number(answer.choice.slice('reaction-'.length))];
    if(!choice)return null;
    let result=await readPrivateCombatSecret(job,'universalAttackReactionRoll');
    if(result?.resolved)return result;
    const resolved=await liveActivation(actor,choice);
    if(!resolved||!reactionStatus(actor).ok||!reactionPatch(actor,resolved.item,resolved.activation,def.data.profile))return null;
    const rule=resolved.activation.attackReaction;
    if(!result){
        const mode=['normal','vantagem','desvantagem'].includes(answer.mode)?answer.mode:'normal';
        const extra=String(answer.bonus??'0').trim().slice(0,80)||'0';
        if(!/^[-+*/() d0-9khl.]+$/i.test(extra))return null;
        const test=await rollOriginalResistance(actor,rule.test,null,{silent:true,withoutConsumption:true,decision:{mode,bonus:extra}});
        if(!test)return null;
        result={choice:answer.choice,special:true,payerChoice:choice,label:choice.label,test:rule.test,total:test.total,roll:test.roll.toJSON(),
            ...attackReactionOutcome(rule,test.total,def.data.attack),partial:false};
        await writePrivateCombatSecret(job,'universalAttackReactionRoll',result);
    }
    if(result.canRedirect){
        const question=await createPrivateCombat('reaction-choice','redirect:'+job.id,actor,{choices:['redirect','cancel']},
            {title:choice.label,tick:def.data.tick,reason:'Redirecionar ao atacante original?',choices:[{id:'redirect',label:'Redirecionar'},{id:'cancel',label:'Apenas desviar'}]},
            {expires:def.expires,onlineOnly:true});
        const decision=await waitPrivateCombat(question,{timeout:Math.max(1000,def.expires-Date.now())});
        const source=await fromUuid(def.data.sourceUuid);
        if(decision?.choice==='redirect'&&source&&def.data.tick===combatTick()){
            const opposing=await rollDefense(source,rule.redirect.defense,{attack:result.total,available:1,preview:true,
                decision:{mode:'normal',bonus:'0'}})
                .catch(error=>{ui.notifications.warn(error.message);return null;});
            if(opposing){
                result.redirectDefense={...opposing,choice:rule.redirect.defense,messageId:foundry.utils.randomID()};
                if(result.total>opposing.total)result.redirectUuid=source.uuid;
            }
        }
    }
    result.resolved=true;
    await writePrivateCombatSecret(job,'universalAttackReactionRoll',result);
    return result;
}

export function attackReactionWasPaid(actor,id){
    return Boolean(actor.getFlag(scope,paidFlag)?.[id]||summonActionOwner(actor,'reacao',game.combat).getFlag(scope,reactionFlag)?.[id]);
}

// O chamador mantém a autoridade de gravação e já verificou se o ataque permanece pendente.
export async function commitAttackReaction(def,result,job,actor,{publish=true}={}){
    const owner=summonActionOwner(actor,'reacao',game.combat);
    const paid=actor.getFlag(scope,paidFlag)?.[job.id];
    const debited=owner.getFlag(scope,reactionFlag)?.[job.id];
    if(paid==='incapacitated')return false;
    if(!paid){
        const resolved=await liveActivation(actor,result.payerChoice);
        const patch=resolved&&reactionPatch(actor,resolved.item,resolved.activation,def.data.profile);
        if(!patch)return false;
        if(!debited&&!reactionStatus(actor).ok)return false;
        const receipt=`flags.${scope}.${paidFlag}.${job.id}`;
        const bleeding=await planBleedingAction(actor);
        if(bleeding?.incapacitated){
            await actor.update({...bleeding.patch,[receipt]:'incapacitated'},{multiversoUniversalWrite:true});
            await announceBleedingAction(actor,bleeding).catch(error=>console.error('Multiverso | Sangramento na reação',error));
            return false;
        }
        Object.assign(patch,bleeding?.patch,{[receipt]:true});
        if(owner===actor&&!debited){
            patch[`flags.${scope}.${REACTION_FLAG}`]=planReactionDebit(actor,1).after;
            patch[`flags.${scope}.${reactionFlag}.${job.id}`]=true;
        }
        await actor.update(patch,{multiversoUniversalWrite:true});
        if(bleeding)await announceBleedingAction(actor,bleeding).catch(error=>console.error('Multiverso | Sangramento na reação',error));
    }
    if(owner!==actor&&!debited){
        await owner.update({[`flags.${scope}.${REACTION_FLAG}`]:planReactionDebit(actor,1).after,
            [`flags.${scope}.${reactionFlag}.${job.id}`]:true},{multiversoUniversalWrite:true});
    }
    if(publish)await publishDefenseRoll(actor,result.test,Roll.fromData(result.roll),{id:job.id,label:result.label,succeeded:result.succeeded});
    if(result.redirectDefense?.roll){
        const source=await fromUuid(def.data.sourceUuid);
        if(source)await publishDefenseRoll(source,result.redirectDefense.choice,Roll.fromData(result.redirectDefense.roll),
            {label:'Defesa contra redirecionamento',id:result.redirectDefense.messageId});
    }
    return true;
}
