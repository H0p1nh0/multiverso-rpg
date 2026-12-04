import {resolveDamageProtection} from './damage-protection.mjs';

export const LINK_SCOPE='multiverso-rpg';
export const WOUND_LINK='universalWoundLink', WOUND_LEDGER='universalWoundLedger';
const COUNTER='universalEffectiveWounds', RECEIPTS='universalWoundReceipts';

export function effectivePvLoss(before,after) {
    if(!Number.isFinite(before)||!Number.isFinite(after))return 0;
    return Math.max(0,Math.max(0,before)-Math.max(0,after));
}

export const woundCounter=actor=>Number(actor?.getFlag?.(LINK_SCOPE,COUNTER))||0;
export const woundTotal=(actor,baseline)=>Math.max(0,woundCounter(actor)-baseline);

export function trackEffectiveWounds(actor,changes,options) {
    if(options?.multiversoNotDamage)return;
    const after=changes.system?.pv_atual??changes['system.pv_atual'];
    const loss=effectivePvLoss(actor.system?.pv_atual,after);
    if(!loss)return;
    const links=Array.from(actor.effects??[]).filter(effect=>!effect.disabled&&!effect.isSuppressed)
        .map(effect=>effect.getFlag?.(LINK_SCOPE,WOUND_LINK)).filter(Boolean);
    const summon=actor.token?.getFlag?.(LINK_SCOPE,'universalSummon')?.link?.wounds;
    if(!summon&&!links.length)return;
    const total=woundCounter(actor)+loss;
    foundry.utils.setProperty(changes,'flags.'+LINK_SCOPE+'.'+COUNTER,total);
    for(const link of links)foundry.utils.setProperty(changes,`flags.${LINK_SCOPE}.${WOUND_LEDGER}.${link.id}`,{
        ...link,total:Math.max(0,total-link.baseline)
    });
}

export function woundCheckpoint(actor,nextPv){
    const loss=effectivePvLoss(actor.system?.pv_atual,nextPv);
    if(!loss)return null;
    return {loss,counter:woundCounter(actor),ledger:structuredClone(actor.getFlag?.(LINK_SCOPE,WOUND_LEDGER)??{})};
}

export function restoreWounds(actor,checkpoint){
    if(!checkpoint)return {};
    const current=woundCounter(actor);
    if(current===checkpoint.counter)return {};
    if(current!==checkpoint.counter+checkpoint.loss)throw Error('O registro de ferimentos mudou após esta aplicação.');
    const ledger=actor.getFlag?.(LINK_SCOPE,WOUND_LEDGER)??{};
    const path=`flags.${LINK_SCOPE}`;
    return {
        [path+'.'+COUNTER]:checkpoint.counter,
        ...Object.fromEntries(Object.keys(ledger).filter(id=>!Object.hasOwn(checkpoint.ledger,id))
            .map(id=>[`${path}.${WOUND_LEDGER}.-=${id}`,null])),
        ...Object.fromEntries(Object.entries(checkpoint.ledger).map(([id,value])=>[`${path}.${WOUND_LEDGER}.${id}`,value]))
    };
}

// The PV mutation and the receipt are in a single Actor update. A retry must read
// the receipt before using the present PV or re-evaluating a protection.
export async function settleWounds(receiver,id,amount,{bypass=false,damageType,damageOrigin}={}) {
    if(!receiver)throw Error('O destinatário dos ferimentos não está disponível.');
    const prior=receiver.getFlag(LINK_SCOPE,RECEIPTS)?.[id];
    if(prior)return prior;
    if(!Number.isFinite(amount)||amount<0)throw Error('Registro de ferimentos inválido.');
    const before=Math.max(0,receiver.system.pv_atual??0);
    const damage=bypass||amount===0?amount:resolveDamageProtection(receiver,amount,damageType??'',{damageOrigin,legacyDamageOrigin:null}).final;
    if(!Number.isFinite(damage))throw Error('Revise as proteções do destinatário antes de concluir o vínculo.');
    const after=Math.max(0,before-damage);
    const receipt={total:amount,applied:before-after};
    await receiver.update({
        'system.pv_atual':after,
        [`flags.${LINK_SCOPE}.${RECEIPTS}.${id}`]:receipt
    });
    if(!receiver.getFlag(LINK_SCOPE,RECEIPTS)?.[id])throw Error('O recibo de ferimentos não foi confirmado.');
    return receipt;
}
