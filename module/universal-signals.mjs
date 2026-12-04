import {availableFluxes} from './extra-flux.mjs';

const scope='multiverso-rpg';
export const universalWrite=Object.freeze({multiversoUniversalWrite:true});

export function resourceSnapshot(actor) {
    const fluxes=availableFluxes(actor);
    const snapshot=Object.fromEntries(fluxes.map(({id,key})=>[id,actor?.system?.[key]]));
    Object.defineProperty(snapshot,'maxima',{value:Object.fromEntries(fluxes.map(({id,max})=>[id,actor?.system?.[max]]))});
    return snapshot;
}

export function emitResourceChange(actor,id,before,after=resourceSnapshot(actor)){
    if(before&&Object.keys(after).some(key=>Number.isFinite(before[key])&&(Number.isFinite(after[key])&&before[key]!==after[key]||before.maxima?.[key]!==after.maxima?.[key])))
        globalThis.Hooks?.callAll?.('multiversoVerifiedAbilityEvent',actor,{type:'resourceThreshold',id,before,after,beforeMax:before.maxima,afterMax:after.maxima});
}

export function emitEffectLifecycle(actor,effect,starting,id,confirmedTransition=false){
    if(!actor||!effect||(!confirmedTransition&&(effect.disabled||effect.isSuppressed)))return;
    const types=[starting?'effectApplied':'effectEnded'];
    if(effect.getFlag?.(scope,'isCondition')===true)types.push(starting?'conditionGained':'conditionLost');
    for(const type of types)
        globalThis.Hooks?.callAll?.('multiversoVerifiedAbilityEvent',actor,{type,id,effectName:effect.name});
}
