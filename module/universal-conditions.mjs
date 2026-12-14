import {woundCounter} from './universal-links.mjs';
import {planTrackedEntries, readTracked} from './effect-tracking.mjs';
import {maintainedMarkerData} from './effect-chat.mjs';
import {UNIVERSAL_SCOPE,universalConditionMechanics} from './universal-effects.mjs';

export const TRACKED_PATH = `flags.${UNIVERSAL_SCOPE}.trackedDurations`;

export function planUniversalConditions(actor, item, steps, periods=[]) {
    const before = structuredClone(readTracked(actor));
    const after = [...before];
    const create = [];
    const retire = [];
    const messages = [];
    const live = new Map(Array.from(actor.effects ?? []).filter(effect=>!effect.disabled && !effect.isSuppressed)
        .map(effect=>[effect.getFlag(UNIVERSAL_SCOPE,'trackingId'),effect]));
    const createMarker=(entry,condition,severity)=>{
        const marker=maintainedMarkerData(entry);
        if(severity)marker.flags[UNIVERSAL_SCOPE].universalBleeding=severity;
        if(condition.rule==='debilitated')marker.flags[UNIVERSAL_SCOPE].universalDebilitated=true;
        if(condition.abilityActionMap)marker.flags[UNIVERSAL_SCOPE].abilityActionMap=condition.abilityActionMap;
        if(condition.resourceDamageMaximum)marker.flags[UNIVERSAL_SCOPE].resourceDamageMaximum=true;
        if(condition.wounds)marker.flags[UNIVERSAL_SCOPE].universalWoundLink={id:entry.id,baseline:woundCounter(actor),receiverUuid:item.parent.uuid,...condition.wounds};
        if(condition.redirectPercent)marker.flags[UNIVERSAL_SCOPE].universalDamageRedirect={recipientUuid:item.parent.uuid,percent:condition.redirectPercent};
        return marker;
    };
    for (const step of steps) {
        const condition = step.condition;
        const combat=game.combat;
        const tracksOwnTurn=combat?.combatants?.find(member=>member.actor?.uuid===actor.uuid||member.actor?.id===actor.id);
        const manual=condition.duration.kind==='manual'||condition.duration.kind==='turnsOrManual'&&!combat?.started;
        const combatDuration=condition.duration.kind==='combat'&&combat?.started;
        const narrativeDuration=!manual&&!combatDuration&&(condition.duration.kind==='scene'||!combat?.started||
            (condition.duration.kind!=='rounds'&&!tracksOwnTurn));
        const group=condition.stackGroup?.trim();
        const bleeding=condition.rule==='bleeding';
        let matches=after.filter(entry=>live.has(entry.id)&&(bleeding ? !!entry.universalBleeding :
            group ? entry.universalStackGroup===group : entry.sourceUuid===item.uuid&&entry.universalStep===step.id));
        if(condition.reapply==='strongest'){
            const bonus=universalConditionMechanics(condition).find(mechanic=>['attribute','testBonus'].includes(mechanic.kind));
            const scores=new Map(matches.map(entry=>[entry,entry.maintainedEffect?.mechanics?.find(mechanic=>
                mechanic.kind===bonus.kind&&mechanic.scope===bonus.scope&&mechanic.attributeKey===bonus.attributeKey&&Math.sign(mechanic.delta)===Math.sign(bonus.delta))?.delta]));
            matches=matches.filter(entry=>Number.isFinite(scores.get(entry)));
            if(matches.some(entry=>Math.abs(scores.get(entry))>=Math.abs(bonus.delta))){
                messages.push(`${condition.name}: modificador igual ou mais forte ativo`);
                continue;
            }
        }
        const match=after.indexOf(matches[0]);
        if(condition.stackLimit&&matches.length>=condition.stackLimit){
            messages.push(`${condition.name}: limite de acúmulo alcançado`);
            continue;
        }
        if (match !== -1 && condition.reapply === 'ignore') {
            messages.push(`${condition.name} já ativa`);
            continue;
        }
        const mechanics = universalConditionMechanics(condition);
        const severity=bleeding?(matches.length?2:1):null;
        const name=bleeding?(severity===2?'Hemorragia':'Sangrando'):condition.name;
        const [entry] = planTrackedEntries({actor,item,effects:[{
            type:'condicao',index:0,conditionName:name,conditionMechanics:mechanics,
            cadence:'maintained',duration:manual?{kind:'sustained'}:condition.duration.kind==='combat'?{...condition.duration,kind:'rounds'}:['turnEnd','turnsOrManual'].includes(condition.duration.kind)?{...condition.duration,kind:'turns'}:condition.duration
        }],narrativeDuration:true,...(manual||combatDuration||narrativeDuration||condition.duration.kind==='rounds'?{combat:null}:{})});
        entry.name = name;
        if(condition.wounds)entry.maintainedEffect={...entry.maintainedEffect,wounds:{...condition.wounds}};
        if(condition.protection)entry.maintainedEffect={...entry.maintainedEffect,trackingId:entry.id,protection:{...condition.protection}};
        if(narrativeDuration){entry.narrativeDuration=true;entry.remaining=entry.total;}
        if(condition.duration.kind==='combat'&&!combatDuration)entry.universalCombatOnStart=true;
        if(manual||combatDuration){entry.sceneBound=false;entry.mode=manual?'manual':'combat';}
        if(combatDuration){entry.combatId=combat.id;entry.universalUntilCombatEnds=true;}
        if(severity)entry.universalBleeding=severity;
        entry.universalStep = step.id;
        if(group)entry.universalStackGroup=group;
        if(!narrativeDuration&&condition.duration.kind==='turnEnd')entry.universalTurnEnd=true;
        if(!narrativeDuration&&condition.duration.kind==='rounds'){
            entry.sceneBound=false;
            entry.combatId=game.combat.id;
            entry.remaining=condition.duration.amount;
            entry.universalExpiresRound=game.combat.round+condition.duration.amount;
        }
        if (condition.maintenance?.length) {
            const totals=new Map();
            for (const cost of condition.maintenance) totals.set(cost.resource,(totals.get(cost.resource)??0)+cost.value);
            entry.sustain={costs:[...totals].map(([resource,amount])=>({resource,amount}))};
        }
        if (bleeding||['replace','strongest'].includes(condition.reapply)){
            for(const previous of matches){
                const marker=live.get(previous.id);
                if(marker?.id)retire.push({id:marker.id,trackingId:previous.id});
                else{
                    const planned=create.findIndex(candidate=>candidate.flags[UNIVERSAL_SCOPE].trackingId===previous.id);
                    if(planned>=0)create.splice(planned,1);
                }
                live.delete(previous.id);
                after.splice(after.indexOf(previous),1);
            }
        }
        if (!bleeding && match !== -1 && condition.reapply === 'refresh') {
            const current = after[match];
            if(JSON.stringify({...current.maintainedEffect,trackingId:null})!==JSON.stringify({...entry.maintainedEffect,trackingId:null})){
                const marker=live.get(current.id);
                if(marker?.id)retire.push({id:marker.id,trackingId:current.id});
                else{const planned=create.findIndex(candidate=>candidate.flags[UNIVERSAL_SCOPE].trackingId===current.id);if(planned>=0)create.splice(planned,1);}
                live.delete(current.id);
                after[match]=entry;
                live.set(entry.id,null);
                create.push(createMarker(entry,condition,severity));
            }else after[match] = {...entry,id:current.id,maintainedEffect:current.maintainedEffect};
            messages.push(`${condition.name} renovada`);
        } else {
            after.push(entry);
            live.set(entry.id,null);
            create.push(createMarker(entry,condition,severity));
            messages.push(`${name} aplicada`);
        }
    }
    for(const {step,amount,formula,origin} of periods){
        const combat=game.combat;
        const narrative=step.periodic.kind==='scene'||!combat?.started||
            !combat.combatants?.find(member=>member.actor?.uuid===actor.uuid||member.actor?.id===actor.id);
        const [entry]=planTrackedEntries({actor,item,narrativeDuration:true,...(narrative?{combat:null}:{}),effects:[{
            index:0,type:step.operation==='damage'?'dano':'recurso',cadence:'periodic',duration:step.periodic,
            value:amount,diceFormula:formula,resourceId:step.resource,op:step.operation==='spend'?'subtrair':'somar',
            chosenDamageType:step.damageType,damageOrigin:origin
        }]});
        if(!entry)continue;
        entry.name=item.name+' · Efeito periódico';
        entry.universalStep=step.id;
        entry.periodic.sourceUuid=item.parent?.uuid;
        if(narrative){entry.narrativeDuration=true;entry.remaining=entry.total;}
        const conflict=after.findIndex(previous=>previous.sourceUuid===entry.sourceUuid&&previous.universalStep===step.id&&previous.periodic);
        if(conflict>=0)after[conflict]=entry;
        else after.push(entry);
        messages.push(entry.name+' registrado');
    }
    return {before,after,create,retire,messages,changed:JSON.stringify(before)!==JSON.stringify(after)};
}
