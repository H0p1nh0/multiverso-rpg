import {itemDamageOrigin} from './damage-profile.mjs';
import {persistentTemplateData,validatePersistentArea} from './persistent-areas.mjs';
import {universalConditionMechanics} from './universal-effects.mjs';

export function universalAuraIssues(source,activation,combat=game.combat) {
    if (!activation.area?.persistence) return [];
    return combat?.started&&combat.combatants?.some(member=>member.actor?.uuid===source?.uuid)
        ? []:['A aura persistente exige combate iniciado e conjurador na iniciativa.'];
}

export function universalAuraData({geometry,scene,item,source,activation,castId}) {
    const persistence=activation.area.persistence;
    const duration={kind:persistence.kind,amount:persistence.amount};
    const effects=activation.steps.filter(step=>step.recipient==='area').map((step,index)=>{
        if(step.operation==='condition')return {
            index:index+1,type:'condicao',duration,cadence:'maintained',conditionName:step.condition.name,
            conditionMechanics:universalConditionMechanics(step.condition)
        };
        return {
            index:index+1,type:step.operation==='damage'?'dano':'recurso',duration,cadence:'periodic',
            value:typeof step.value==='number'?step.value:0,
            diceFormula:typeof step.value==='string'?step.value.replace(/,/g,'.'):null,
            resourceId:step.resource,op:step.operation==='spend'?'subtrair':'somar',
            ...(step.operation==='damage'?{chosenDamageType:step.damageType,
                damageOrigin:step.damageOrigin??(itemDamageOrigin(item)??'fisico')}: {})
        };
    });
    const message=validatePersistentArea(effects,source);
    if(message)throw Error(message);
    const costs=(persistence.maintenance??[]).map(({resource,value})=>({resource,amount:value}));
    const template=persistentTemplateData({area:geometry,scene,item,source,castId,effects,initialTargets:[],createdLinks:[],
        sharedSustain:costs.length?{costs}:null});
    Object.assign(template.flags['multiverso-rpg'].persistentArea,{universal:true,pendingSource:true,reapplyMode:persistence.reentry,
        includeCaster:false,...(activation.area.anchor==='source'&&geometry.origin?{followTokenUuid:geometry.origin}:{}),maxTargets:activation.maxTargets??25});
    return template;
}
