import {combatRolls} from './compact-combat-card.mjs';
import {resolveDamageProtection} from './damage-protection.mjs';
import {damageRedirectOf} from './damage-redirect.mjs';
import {damageFlag,manualDamageEntry,renderManualDamageRows} from './damage-cards.mjs';
import {temporaryTotal} from './temporary-pv.mjs';

const scope='multiverso-rpg';
const hp='system.pv_atual';

export function bleedingSeverity(actor){
    const tracked=actor?.getFlag?.(scope,'trackedDurations');
    if(!Array.isArray(tracked)||!tracked.some(entry=>entry.universalBleeding))return 0;
    const live=new Set([...actor.effects??[]].filter(effect=>!effect.disabled&&!effect.isSuppressed)
        .map(effect=>effect.getFlag(scope,'trackingId')));
    const active=tracked.filter(entry=>live.has(entry.id));
    return active.some(entry=>entry.universalBleeding===2)?2:active.some(entry=>entry.universalBleeding===1)?1:0;
}

export async function planBleedingAction(actor,patch){
    const severity=bleedingSeverity(actor);
    if(!severity)return null;
    const before=Number(actor.system.pv_atual);
    if(!Number.isFinite(before))throw Error('PV inválidos para aplicar Sangramento.');
    if(before<=0)return {incapacitated:true};
    const roll=await new Roll(severity===2?'1d12':'1d6').evaluate();
    if(bleedingSeverity(actor)!==severity||Number(actor.system.pv_atual)!==before)
        throw Error('O Sangramento ou os PV mudaram. Confira a ação antes de prosseguir.');
    const amount=Number(roll.total);
    const name=severity===2?'Hemorragia':'Sangrando';
    const protection=resolveDamageProtection(actor,amount,'sangue',{damageOrigin:'fisico',legacyDamageOrigin:null});
    // O caminho do chat já preserva vínculos, PV temporários e proteções
    // que exigem decisão do mestre.
    if(temporaryTotal(actor)||damageRedirectOf(actor)||protection.blocked)
        return {manual:manualDamageEntry({actor,effect:name,amount,formula:roll.formula,damageType:'sangue',roll}),roll,name};
    const base=Number(patch?.[hp]??before);
    if(!Number.isFinite(base))throw Error('PV inválidos para aplicar Sangramento.');
    const incapacitated=before-protection.final<=0;
    return {patch:incapacitated?{[hp]:0}:{...patch,[hp]:Math.max(0,base-protection.final)},
        incapacitated,roll,name,amount:protection.final};
}

export async function announceBleedingAction(actor,result){
    if(!result?.roll)return;
    const content=result.manual?await renderManualDamageRows([result.manual]):
        `<div data-mv-no-apply>${combatRolls([{label:"Dano de sangue",roll:result.roll}])}</div>`;
    await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),rolls:[result.roll],
        flavor:result.name,content,...(result.manual?{flags:{[scope]:damageFlag([result.manual])}}:{})});
}

export async function startBleedingAction(actor,options={}){
    if(actor?.isOwner===false)return true;
    const result=await planBleedingAction(actor);
    if(result?.patch)await actor.update(result.patch,options);
    await announceBleedingAction(actor,result).catch(error=>console.error('Multiverso | aviso de Sangramento',error));
    if(result?.incapacitated){
        globalThis.ui?.notifications?.warn('A ação foi interrompida por falta de PV após o Sangramento.');
        return false;
    }
    return true;
}

export function isDebilitated(actor){
    return bleedingSeverity(actor)===2||Array.from(actor?.effects??[]).some(effect=>
        !effect.disabled&&!effect.isSuppressed&&effect.getFlag?.(scope,'universalDebilitated')===true);
}

export function debilitatedDefensePenalty(actor){
    return isDebilitated(actor)?5:0;
}
