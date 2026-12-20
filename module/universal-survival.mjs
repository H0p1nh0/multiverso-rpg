import {combatCard} from './compact-combat-card.mjs';
import {fluxById} from './extra-flux.mjs';
import {universalUsage,universalUsagePatch} from './skill-uses.mjs';
import {compileUniversalAbility,universalAbilityOf,UNIVERSAL_SCOPE as NS} from './universal-effects.mjs';
import {planUniversalConditions,TRACKED_PATH} from './universal-conditions.mjs';

const updateOption='multiversoSurvival';

function findSurvival(actor){
    for(const item of actor.items??[]){
        if(!['skill','tecnica'].includes(item.type)||item.getFlag(NS,'itemCastCloneV1')||
            item.getFlag(NS,'itemEffectSourceV1')||item.getFlag(NS,'itemAbilityTemplateV1'))continue;
        const definition=universalAbilityOf(item);
        if(!definition?.activations?.some?.(entry=>entry.trigger==='beforeDying'))continue;
        try{
            for(const activation of compileUniversalAbility(definition).activations){
                if(activation.trigger!=='beforeDying')continue;
                const usage=universalUsage(actor,item,activation);
                if(usage.ok)return {item,activation,usage};
            }
        }catch(error){console.warn('Multiverso | Cadastro de sobrevivência inválido',error);}
    }
    return null;
}

export function dyingTransition(before,after,maximum){
    return Number.isFinite(before)&&before>0&&Number.isFinite(after)&&after<=0&&
        Number.isFinite(maximum)&&maximum>0;
}

export function replacementDeltas(system,factors,retiring){
    return Object.fromEntries(Object.entries(factors??{}).map(([key,factor])=>{
        const previous=retiring.flatMap(entry=>entry.maintainedEffect?.mechanics??[]).reduce((sum,mechanic)=>
            mechanic.kind==='attribute'&&mechanic.attributeKey===key?sum+mechanic.delta:sum,0);
        const base=Number(system[key])-previous;
        const scaled=base*factor;
        return [key,(key==='deslocamentonumero'?scaled:Math.floor(scaled))-base];
    }).filter(([,delta])=>Number.isFinite(delta)&&delta!==0));
}

export function planDyingPrevention(actor,changes,combat=globalThis.game?.combat){
    const {getProperty}=foundry.utils;
    const requested=getProperty(changes,'system.pv_atual')??changes['system.pv_atual'];
    const maximum=getProperty(changes,'system.pv_max')??changes['system.pv_max']??actor.system.pv_max;
    if(!dyingTransition(actor.system.pv_atual,requested,maximum)||!combat?.started||
        !combat.combatants?.some(member=>member.actor?.uuid===actor.uuid))return null;

    const rule=findSurvival(actor);
    if(!rule)return null;
    const {item,activation,usage}=rule;
    const [step]=activation.steps;
    const condition={...step.condition,duration:{kind:'combat',amount:1}};
    const tracks=actor.getFlag(NS,'trackedDurations')??[];
    const active=new Set(Array.from(actor.effects??[]).filter(effect=>!effect.disabled&&!effect.isSuppressed)
        .map(effect=>effect.getFlag(NS,'trackingId')));
    const retiring=tracks.filter(entry=>entry.sourceUuid===item.uuid&&entry.universalStep===step.id&&active.has(entry.id));
    condition.attributeDeltas=replacementDeltas(actor.system,condition.attributeFactors,retiring);
    const planned=planUniversalConditions(actor,item,[{...step,condition}]);
    const ids=new Set(planned.retire.map(marker=>marker.id));
    const marker=planned.create[0];
    // Item e ActiveEffect têm coleções distintas. Reusar o ID da fonte
    // faz gravações concorrentes convergirem no mesmo marcador.
    const occupant=Array.from(actor.effects??[]).find(effect=>effect.id===item.id);
    const stableId=!occupant||occupant.getFlag(NS,'sourceUuid')===item.uuid?item.id:marker.flags[NS].trackingId;
    marker._id=stableId;
    marker.flags[NS].trackingId=stableId;
    const drain=activation.survival.drain??[];
    const effects=changes.effects??Array.from(actor.effects??[],effect=>effect.toObject());
    // Atualizações embutidas do Actor mesclam os efeitos por ID. Desativar o
    // marcador antigo agora garante que os modificadores não coexistam.
    const retired=effects.filter(effect=>ids.has(effect._id)||
        drain.includes(effect.flags?.[NS]?.manualTemporaryResource?.resource)).map(effect=>effect._id);
    const retained=effects.filter(effect=>effect._id!==stableId).map(effect=>retired.includes(effect._id)?{...effect,disabled:true,
        flags:{...effect.flags,[NS]:{...effect.flags?.[NS],survivalRetired:true}}}:effect);
    const incomingTracks=getProperty(changes,TRACKED_PATH)??changes[TRACKED_PATH];
    const kept=(incomingTracks??tracks).filter(entry=>!retiring.some(previous=>previous.id===entry.id));
    const newTracks=planned.after.filter(entry=>!planned.before.some(previous=>previous.id===entry.id))
        .map(entry=>({...entry,id:stableId,maintainedEffect:{...entry.maintainedEffect,trackingId:stableId}}));
    return {
        patch:{
            'system.pv_atual':Math.ceil(maximum*activation.survival.recoverPercent/100),
            ...Object.fromEntries(drain.map(resource=>fluxById(actor,resource)).filter(Boolean).map(flux=>['system.'+flux.key,0])),
            effects:[...retained,marker],
            [TRACKED_PATH]:[...kept,...newTracks],
            ...universalUsagePatch(usage)
        },
        card:{retired,combatId:combat.id,itemId:item.id,activationId:activation.id,label:activation.label,itemName:item.name,condition:condition.name}
    };
}

async function clearRetired(actor,ids){
    const retired=ids.filter(id=>{
        const effect=actor.effects.get(id);
        return effect?.disabled&&effect.getFlag(NS,'survivalRetired')===true;
    });
    if(retired.length)await actor.deleteEmbeddedDocuments('ActiveEffect',retired,{mvTempInternal:true});
}

async function announce(actor,card){
    const key=new TextEncoder().encode([actor.uuid,card.combatId,card.itemId,card.activationId].join(':'));
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',key));
    const id=Array.from(digest.slice(0,8),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(game.messages.get(id))return;
    await ChatMessage.create({_id:id,speaker:ChatMessage.getSpeaker({actor}),
        content:combatCard({name:card.label,target:actor.name,
            status:'Evitou Morrendo · '+card.condition,description:card.itemName})},{keepId:true});
}

export function registerUniversalSurvival(){
    Hooks.once('ready',()=>{
        if(game.users?.activeGM?.id!==game.user?.id||!game.user?.isGM)return;
        const actors=new Set(game.actors??[]);
        for(const scene of game.scenes??[])for(const token of scene.tokens??[])if(token.actor)actors.add(token.actor);
        for(const actor of actors){
            const ids=Array.from(actor.effects??[]).filter(effect=>effect.getFlag(NS,'survivalRetired')===true).map(effect=>effect.id);
            if(ids.length)void clearRetired(actor,ids).catch(error=>console.error('Multiverso | Limpeza dos efeitos substituídos',error));
        }
    });
    Hooks.on('preUpdateActor',(actor,changes,options)=>{
        if(options?.multiversoNotDamage)return;
        const plan=planDyingPrevention(actor,changes);
        if(!plan)return;
        for(const [key,value] of Object.entries(plan.patch)){
            delete changes[key];
            foundry.utils.setProperty(changes,key,value);
        }
        options.mvTempInternal=true;
        options[updateOption]=plan.card;
    });
    Hooks.on('updateActor',(actor,_changes,options,userId)=>{
        const card=options?.[updateOption];
        if(!card||userId!==game.user.id)return;
        void clearRetired(actor,card.retired).catch(error=>console.error('Multiverso | Limpeza dos efeitos substituídos',error));
        void announce(actor,card).catch(error=>console.error('Multiverso | Registro da passiva de sobrevivência',error));
    });
}
