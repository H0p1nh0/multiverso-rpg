import {actorFromBondUuid,bondsForEvent} from './creature-bonds.mjs';
import {createPrivateCombat,registerPrivateCombatType} from './private-combat.mjs';
import {resumeBondWeapons} from './item-motor.mjs';
import {combatTick} from './action-economy.mjs';
import {compileUniversalAbility,universalAbilityOf,universalTriggerMatches} from './universal-effects.mjs';
import {runUniversalAbility,universalRuntimeIssues} from './universal-runtime.mjs';
import {isItemEffectSource,itemForSource,itemSourceActive,sourceForItem} from './item-effect-links.mjs';
import {isTraitEffectSource,sourceForTrait} from './trait-effect-links.mjs';
import {emitEffectLifecycle,emitResourceChange,resourceSnapshot} from './universal-signals.mjs';

let queue=Promise.resolve();
const scope='multiverso-rpg';
function offer(item,actor,event,activation){
    const key=`${actor.uuid}:${item.id}:${activation.id}:${event.id}:${event.bondId??''}`;
    if(actor.getFlag(scope,'universalTriggerReceipts')?.[`${item.id}:${activation.id}`]?.includes?.(event.id))return;
    const named=actorFromBondUuid(event.bondId?event.attackerUuid:event.targetUuid);
    void createPrivateCombat('offer',key,actor,{itemUuid:item.uuid,event:{...event,activationId:activation.id},tick:combatTick()},
        {title:item.name,reason:activation.label+(named?' · '+named.name:''),
            description:String(item.system?.descricao??'').slice(0,8000),
            cost:activation.costs.map(cost=>cost.value+' '+cost.resource.toUpperCase()).join(' + ')||'Sem custo'})
        .catch(error=>console.error('Multiverso | Oferta privada de ativação',error));
}
async function settleOffer(def,answer){
    if(answer.choice!=='accept'||def.expires<Date.now()||combatTick()!==def.data.tick)return {choice:'decline'};
    const item=await fromUuid(def.data.itemUuid);
    if(item?.parent?.uuid!==def.actorUuid)return {choice:'decline'};
    const used=await runUniversalAbility(item,{event:def.data.event});
    return {choice:used?'accept':'decline'};
}
function enqueueVerified(actor,event){
    enqueue(actor,event);
    if(!game.user?.isGM||game.users?.activeGM?.id!==game.user.id)return;
    for(const entry of bondsForEvent(actor,event))enqueue(entry.source,entry.event);
}
export function confirmedWeaponOutcome(change,attack){
    if(!attack||!change)return null;
    if(change.status==='miss'&&attack.status==='miss')return 'ataque_errado';
    if(change.status==='damage'&&attack.status==='damage')return 'ataque_acertado';
    if(change.defense&&attack.defense&&attack.defense.choice!=='manual')
        return (attack.defense.cancelled??attack.defense.succeeded)?'ataque_errado':'ataque_acertado';
    return null;
}
async function weaponTransition(message,changes,userId){
    if(!game.user?.isGM||game.users?.activeGM?.id!==game.user.id)return;
    const source=changes.flags?.[scope];
    const changedAttack=source?.itemAttackRollV2;
    const attack=changedAttack?.status||changedAttack?.defense?message.getFlag(scope,'itemAttackRollV2'):null;
    const damage=source?.itemDamageRollV2?.status?message.getFlag(scope,'itemDamageRollV2'):null;
    const attackEvent=confirmedWeaponOutcome(changedAttack,attack);
    const applied=damage?.status==='applied'&&!damage.redirected;
    const itemData=attackEvent?attack:applied?damage:null;
    if(!itemData)return;
    const item=await fromUuid(itemData.itemUuid);
    const actor=item?.parent,user=game.users.get(userId);
    if(!actor||!user||!actor.testUserPermission(user,'OWNER')&&!user.isGM||message.speaker?.actor!==actor.id||
        !message.author||!actor.testUserPermission(message.author,'OWNER')&&!message.author.isGM)return;
    const base={attack:itemData.profile,originId:item.id,attackerUuid:actor.uuid};
    const id=`equipamento:${item.id}:${message.id}`;
    if(attackEvent&&!attack.profile?.counterattack){
        const targetUuid=attack.targetUuid;
        const context={...base,id,targetUuid};
        enqueueVerified(actor,{...context,type:'ataque'});
        enqueueVerified(actor,{...context,type:attackEvent});
        if(attackEvent==='ataque_acertado'&&attack.critical)enqueueVerified(actor,{...context,type:'ataque_critico'});
    }
    if(applied)for(const r of damage.verifiedTargets??[]){
        if(!Number.isFinite(r.amount)||r.amount<=0||damage.targetUuid&&r.uuid!==damage.targetUuid)continue;
        const target=await fromUuid(r.uuid);
        if(!target)continue;
        enqueueVerified(actor,{...base,type:'dano_causado',id:id+':'+r.uuid,targetUuid:r.uuid,amount:r.amount});
        enqueueVerified(target,{type:'dano_recebido',id:id+':recebido:'+r.uuid,targetUuid:actor.uuid,attackerUuid:actor.uuid,damageRecipientUuid:r.uuid,attack:itemData.profile,amount:r.amount});
    }
}

export function universalEventSourceActive(item,event){
    if(item.getFlag?.('multiverso-rpg','npcSupportEffectV1'))return false;
    if(isItemEffectSource(item)){
        const origin=itemForSource(item);
        if(!origin||sourceForItem(origin)?.id!==item.id||event.originId&&event.originId!==origin.id)return false;
        return event.type==='desequipar'&&event.originId===origin.id||itemSourceActive(item);
    }
    if(isTraitEffectSource(item)){
        const origin=item.parent?.items?.get(item.getFlag('multiverso-rpg','originItemId'));
        return !!origin&&sourceForTrait(origin)?.id===item.id;
    }
    return true;
}

function enqueue(actor,event) {
    if (!actor?.isOwner || !game.user?.isGM || game.users?.activeGM?.id !== game.user.id) return;
    queue=queue.then(async()=>{
        if (event.type==='turnStart' && combatTick()!==event.id) return;
        const compiled=[];
        for (const item of actor.items ?? []) {
            const data=universalAbilityOf(item);
            if (!data) continue;
            if(!universalEventSourceActive(item,event))continue;
            try {
                compiled.push({item,plan:compileUniversalAbility(data)});
            } catch (error) {
                console.warn('Multiverso | Gatilho experimental inválido',item.name,error);
            }
        }
        const recharge='event:'+event.type;
        if(compiled.some(({plan})=>plan.activations.some(activation=>activation.usage?.recharge===recharge))){
            const flags=actor.getFlag('multiverso-rpg','universalRechargeEvents')??{};
            const previous=flags[event.type]??[];
            if(previous.includes(event.id))return;
            await actor.update({[`flags.multiverso-rpg.universalRechargeEvents.${event.type}`]:[...previous.slice(-31),event.id]});
        }
        for(const {item,plan} of compiled) {
            try {
                for (const activation of plan.activations) {
                    if (event.type==='turnStart' && combatTick()!==event.id) break;
                    if (universalTriggerMatches(activation,event) && !universalRuntimeIssues(item,activation,{event}).length){
                        if(activation.offer)offer(item,actor,event,activation);
                        else await runUniversalAbility(item,{event:{...event,activationId:activation.id}});
                    }
                }
            } catch (error) {
                console.warn('Multiverso | Gatilho experimental inválido',item.name,error);
            }
        }
    }).catch(error=>console.error('Multiverso | Gatilho experimental',error));
}

export function registerUniversalEvents() {
    registerPrivateCombatType('offer',{settle:settleOffer});
    Hooks.on('multiversoUniversalOwnTurn',enqueue);
    Hooks.on('multiversoVerifiedAbilityEvent',enqueueVerified);
    Hooks.on('updateChatMessage',(message,changes,_options,userId)=>void weaponTransition(message,changes,userId).catch(error=>console.error('Multiverso | Confirmação de arma',error)));
    Hooks.once('ready',()=>void resumeBondWeapons());
    Hooks.on('userConnected',()=>void resumeBondWeapons());
    const resources=new WeakMap();
    const effectStates=new WeakMap();
    const effectActive=effect=>!effect.disabled&&!effect.isSuppressed;
    const remember=actor=>{if(actor)resources.set(actor,resourceSnapshot(actor));};
    Hooks.once('ready',()=>{
        const actors=new Set(game.actors??[]);
        for(const scene of game.scenes??[])for(const token of scene.tokens??[])if(token.actor)actors.add(token.actor);
        for(const actor of actors){
            remember(actor);
            for(const effect of actor.effects??[])effectStates.set(effect,effectActive(effect));
        }
    });
    Hooks.on('createActor',remember);
    Hooks.on('createToken',token=>remember(token.actor));
    Hooks.on('preUpdateActor',remember);
    Hooks.on('updateActor',(actor,changes,options)=>{
        const before=resources.get(actor);
        const after=resourceSnapshot(actor);
        resources.set(actor,after);
        const stamp=options?.modifiedTime??actor._stats?.modifiedTime;
        if(!options?.multiversoUniversalWrite&&!options?.multiversoNotDamage&&Number.isFinite(stamp)&&Object.hasOwn(changes??{},'system'))
            emitResourceChange(actor,`recurso:${actor.uuid}:${stamp}`,before,after);
    });
    for(const [hook,starting] of [['createActiveEffect',true],['deleteActiveEffect',false]]){
        Hooks.on(hook,(effect,options)=>{
            if(starting)effectStates.set(effect,effectActive(effect));
            if(options?.multiversoUniversalWrite||effect.parent?.documentName!=='Actor')return;
            const stamp=options?.modifiedTime??effect._stats?.modifiedTime??effect.id;
            emitEffectLifecycle(effect.parent,effect,starting,`efeito:${effect.uuid}:${starting}:${stamp}`);
        });
    }
    Hooks.on('preUpdateActiveEffect',effect=>effectStates.set(effect,effectActive(effect)));
    Hooks.on('updateActiveEffect',(effect,changes,options)=>{
        const before=effectStates.get(effect),after=effectActive(effect);
        effectStates.set(effect,after);
        const stamp=options?.modifiedTime??effect._stats?.modifiedTime;
        if(options?.multiversoUniversalWrite||effect.parent?.documentName!=='Actor'||!Object.hasOwn(changes??{},'disabled')||
            before===undefined||before===after||!Number.isFinite(stamp))return;
        emitEffectLifecycle(effect.parent,effect,after,`efeito:${effect.uuid}:${stamp}`,true);
    });
    Hooks.on('combatTurnChange',(combat,previous,current)=>{
        if(!game.user?.isGM||game.users?.activeGM?.id!==game.user.id||!current?.round||!previous)return;
        if(current.round<previous.round||(current.round===previous.round&&current.turn<=previous.turn))return;
        if(previous.round>0&&previous.combatantId){
            const actor=combat.combatants.get(previous.combatantId)?.actor;
            enqueue(actor,{type:'turnEnd',id:`${combat.id}:${previous.round}:${previous.turn}:${previous.combatantId}:end`});
        }
        if(current.round===previous.round)return;
        const actors=new Map(combat.combatants.contents.filter(member=>member.actor).map(member=>[member.actor.uuid,member.actor]));
        for(const actor of actors.values()){
            if(previous.round>0)enqueue(actor,{type:'roundEnd',id:`${combat.id}:${previous.round}:end`});
            enqueue(actor,{type:'roundStart',id:`${combat.id}:${current.round}:start`});
        }
    });
    Hooks.on('preUpdateItem',(item,changes,options)=>{
        const equipped=changes.system?.equipado;
        if(item.type==='equipamento'&&typeof equipped==='boolean'&&equipped!==item.system.equipado)
            options.multiversoEquipmentEvent={id:foundry.utils.randomID(),equipped};
    });
    Hooks.on('updateItem',(item,changes,options)=>{
        const event=options?.multiversoEquipmentEvent;
        if(item.type==='equipamento'&&typeof changes.system?.equipado==='boolean'&&event?.id&&
            event.equipped===changes.system.equipado&&event.equipped===item.system.equipado)
            enqueue(item.parent,{type:event.equipped?'equipar':'desequipar',id:event.id,originId:item.id});
    });
}
