import {manualDamageEntry} from './damage-cards.mjs';
import {normalizeDamageType} from './damage-protection.mjs';

export function groupUniversalDamage(components){
    const groups=new Map();
    for(const component of components){
        const {target,step,origin,outcome}=component;
        const resistance=step.resistance?[step.resistance.test,step.resistance.success,step.resistance.failure]:null;
        const timing=step.periodic?[step.periodic.kind,step.periodic.amount??null]:null;
        const key=step.opposed||(step.hits??1)>1||step.separateDamage?Symbol():JSON.stringify([target.uuid,
            normalizeDamageType(step.damageType),origin,step.recipient??'self',resistance,outcome,timing,step.when??[]]);
        const group=groups.get(key)??[];
        group.push(component);
        groups.set(key,group);
    }
    return [...groups.values()];
}

export function makeUniversalDamageCards(components,source,label){
    return groupUniversalDamage(components).flatMap(group=>{
        const {target,step,origin,bonus}=group[0];
        const amount=Math.max(0,group.reduce((sum,component)=>sum+component.amount,0)+bonus);
        if(!amount&&!group.some(component=>component.roll))return [];
        const formula=group.map(({formula,step})=>formula??String(step.value)).join(' + ')+
            (bonus?' '+(bonus>0?'+ ':'− ')+Math.abs(bonus)+' (modificador)':'');
        const roll=group.length===1?group[0].roll:null;
        const card=manualDamageEntry({actor:target,effect:label,amount,formula,damageOrigin:origin,damageType:step.damageType,roll});
        return [{...card,sourceUuid:group[0].sourceUuid??source.uuid,componentRolls:roll?[]:group.map(value=>value.roll).filter(Boolean)}];
    });
}
