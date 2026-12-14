const NS='multiverso-rpg';
const positive=value=>Number.isSafeInteger(value)&&value>0;
const effective=(actor,key)=>Math.max(0,Number(actor?.system?.[key])||0);
const actionSources=new Set(['completa','acao','movimento']);
const actionTargets=new Set(['acao','movimento','reacao']);
export const validActionMap=map=>!!map&&typeof map==='object'&&!Array.isArray(map)&&
 Object.keys(map).length>0&&Object.entries(map).every(([from,to])=>actionSources.has(from)&&actionTargets.has(to)&&from!==to);

function activeEffects(actor){
 return Array.from(actor?.effects??[]).filter(effect=>!effect.disabled&&!effect.isSuppressed);
}
export function abilityAction(item,original,combat=globalThis.game?.combat){
 if(!['skill','tecnica','habilidadeClasse','habilidadeEspecie'].includes(item?.type))
  return {action:original,available:true};
 for(const effect of activeEffects(item.parent)){
  const map=effect.getFlag?.(NS,'abilityActionMap');
  if(!validActionMap(map)||!Object.hasOwn(map,original)||effect.getFlag(NS,'sourceUuid')===item.uuid)continue;
  const action=map[original];
  const member=combat?.combatant;
  const ownTurn=member?.actor?.uuid===item.parent?.uuid||member?.actorId===item.parent?.id;
  return {action,available:action!=='reacao'||!combat?.started||!!(member&&ownTurn),convertedMovement:original==='acao'&&action==='movimento'};
 }
 return {action:original,available:true};
}

export function naturalDamageDice(actor,rule){
 if(!positive(rule?.interval)||!Array.isArray(rule.dice)||!rule.dice.length||rule.dice.length>25||
    rule.dice.some(dice=>typeof dice!=='string'||!/^\d{1,2}d\d{1,3}$/.test(dice)))return null;
 const tier=Math.floor(effective(actor,'forcanumero')/rule.interval);
 return rule.dice[Math.min(tier,rule.dice.length-1)];
}
function naturalDefenseRule(actor){
 const rule=actor?.getFlag?.(NS,'naturalDefense');
 return positive(rule?.interval)?rule:null;
}
export function naturalBlockBonus(actor){
 const rule=naturalDefenseRule(actor);
 return rule?Math.floor(effective(actor,'resistencianumero')/rule.interval):0;
}
export function naturalFailedBlockReduction(actor){
 return naturalDefenseRule(actor)?.armor===true?Math.floor(effective(actor,'resistencianumero')/2):0;
}
export function resourceDamageReduction(actor,profile){
 const rule=actor?.getFlag?.(NS,'resourceDamageReduction');
 if(!rule||actor.system?.fluxoextraativo!==true||rule.family!==profile.familia||!Array.isArray(rule.tiers))return 0;
 const override=activeEffects(actor).some(effect=>effect.getFlag?.(NS,'resourceDamageMaximum')===true);
 const points=effective(actor,'fluxoextraatual');
 const candidates=rule.tiers.filter(tier=>positive(tier?.at)&&positive(tier.percent)&&tier.percent<=100&&(override||tier.at<=points));
 return Math.max(0,...candidates.map(tier=>Math.floor(effective(actor,'resistencianumero')*tier.percent/100)));
}
export function extraRestLoss(actor,kind){
 const amount=actor?.getFlag?.(NS,'extraRestLoss')?.[kind];
 if(actor?.system?.fluxoextraativo!==true||!positive(amount))return null;
 return Math.max(0,effective(actor,'fluxoextraatual')-amount);
}
