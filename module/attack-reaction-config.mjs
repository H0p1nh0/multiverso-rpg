import {resolveTestKey} from './pericia-fields.mjs';
import {damageTypes} from './damage-profile.mjs';

export const attackDeliveries=Object.freeze({
    direct:'Ataque direto',projectile:'Projétil interceptável',area:'Área / explosão',mental:'Mental'
});
export const reactionOutcomes={cancel:'Cancelar ataque',continue:'Manter ataque original'};

export function validateAttackReaction(activation){
    const rule=activation.attackReaction;
    if(rule===undefined)return;
    const object=(value)=>value&&typeof value==='object'&&!Array.isArray(value);
    const allows=(value,keys)=>Object.keys(value).every(key=>keys.includes(key));
    if(!object(rule)||!allows(rule,['test','filter','weaponType','summary','success','failure','redirect'])||
        activation.action!=='reacao'||activation.trigger&&activation.trigger!=='manual'||
        !Array.isArray(activation.steps)||activation.steps.length||['route','bond','area','attackFilter','offer','maxTargets','range'].some(key=>activation[key]!==undefined)||
        ['tests','options'].some(key=>activation[key]?.length))
        throw Error('Uma resposta a ataque exige Reação e usa apenas a configuração de resposta.');
    if(!resolveTestKey(rule.test)||!Object.hasOwn(reactionOutcomes,rule.success)||!Object.hasOwn(reactionOutcomes,rule.failure)||
        rule.weaponType!==undefined&&!Object.hasOwn(damageTypes,rule.weaponType)||
        rule.summary!==undefined&&(typeof rule.summary!=='string'||rule.summary.length>240))
        throw Error('Configure teste, arma e resultados válidos para a reação.');
    const filter=rule.filter;
    if(!object(filter)||!allows(filter,['mode','origin','delivery'])||
        filter.mode!==undefined&&!['melee','ranged'].includes(filter.mode)||
        filter.origin!==undefined&&!['fisico','magico'].includes(filter.origin)||
        filter.delivery!==undefined&&!Object.hasOwn(attackDeliveries,filter.delivery)||
        filter.delivery==='projectile'&&filter.mode==='melee')
        throw Error('O perfil do ataque recebido é inválido.');
    if(rule.redirect!==undefined){
        const redirect=rule.redirect;
        if(rule.success!=='cancel'||!object(redirect)||!allows(redirect,['margin','defense'])||
            !Number.isSafeInteger(redirect.margin)||redirect.margin<0||redirect.margin>100||
            !['bloqueio','esquiva'].includes(redirect.defense))
            throw Error('Redirecionar exige cancelar no sucesso, margem válida e tipo de defesa.');
    }
}

export function matchesAttackReaction(filter,profile={}){
    if(profile.redirected||profile.delivery==='area'&&filter.delivery!=='area'||
        profile.delivery==='mental'&&filter.delivery!=='mental')return false;
    return Object.entries(filter).every(([key,value])=>profile[key]===value);
}

export function attackReactionOutcome(rule,total,original){
    const margin=total-original,succeeded=margin>=0;
    return {margin,succeeded,cancelled:rule[succeeded?'success':'failure']==='cancel',
        canRedirect:Boolean(succeeded&&rule.redirect&&margin>=rule.redirect.margin)};
}
