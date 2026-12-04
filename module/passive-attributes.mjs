// Bônus passivos fixos, calculados em memória a partir das habilidades presentes.
// Não altera os valores-base persistidos e não duplica bônus ao reabrir a ficha.
import {isItemEffectSource,itemSourceActive} from './item-effect-links.mjs';
import {resolveTestKey} from './pericia-fields.mjs';
import {CORE_FLUXES,fluxById} from './extra-flux.mjs';
import {compileUniversalAbility,universalAbilityOf} from './universal-effects.mjs';
const KEYS={forca:'forcanumero',agilidade:'agilidadenumero',resistencia:'resistencianumero',inteligencia:'inteligencianumero',carisma:'carismanumero',percepcao:'percepcaonumero',esquiva:'esquivabonus',bloqueio:'bloqueiobonus',deslocamento:'deslocamentonumero',pv_max:'pv_max',pm_max:'pm_max',sta_max:'sta_max',san_max:'san_max'};
const norm=v=>String(v??'').trim().toLowerCase();
const universalPassives=new WeakMap();
function compiledPassives(item,definition){
 // A flag do Foundry pode ser mesclada no mesmo objeto em uma atualização.
 const signature=JSON.stringify(definition);
 const cached=universalPassives.get(item);
 if(cached?.signature===signature)return cached.result;
 let result=null;
 try{
  const plan=compileUniversalAbility(definition);
  const bonuses={},tests=[],protections=[];
  for(const activation of plan.activations){
   if(activation.action!=='passiva')continue;
   for(const step of activation.steps){
    if(step.operation==='protection')protections.push(step.condition.protection);
    else if(step.modifierScope==='test')tests.push(step);
    else bonuses[step.attribute]=(bonuses[step.attribute]??0)+step.value;
   }
  }
  result={bonuses,tests,protections};
 }catch{}
 universalPassives.set(item,{signature,result});
 return result;
}
export function universalPassiveProtections(item){
 const definition=universalAbilityOf(item);
 return definition?compiledPassives(item,definition)?.protections??[]:[];
}
export function activeUniversalTestSteps(actor,item,key){
 const definition=universalAbilityOf(item);
 if(!definition)return [];
 return (compiledPassives(item,definition)?.tests??[]).filter(step=>resolveTestKey(step.attribute)===key&&step.value&&!step.when?.some(rule=>{
  const field=CORE_FLUXES[rule.stat]?.key??(rule.stat==='extra'?fluxById(actor,'extra')?.key:rule.stat);
  const value=actor.system?.[field];
  return !Number.isFinite(value)||(rule.comparison==='gte'?value<rule.value:value>rule.value);
 }));
}
export function universalPassiveTests(actor,key){
 const result=[];
 for(const item of actor?.items??[]){
  if(!['skill','tecnica'].includes(item.type)||item.getFlag?.('multiverso-rpg','itemCastCloneV1')||
   item.getFlag?.('multiverso-rpg','itemAbilityTemplateV1')||item.getFlag?.('multiverso-rpg','manualEffectSourceV1'))continue;
  if(isItemEffectSource(item)&&!itemSourceActive(item))continue;
  if(item.getFlag?.('multiverso-rpg','traitEffectSourceV1')&&!actor.items.get(item.getFlag('multiverso-rpg','originItemId')))continue;
  for(const step of activeUniversalTestSteps(actor,item,key)){
   result.push({mode:step.value<0?'penalidade':'bonus',formula:String(Math.abs(step.value)),uses:'continuous',name:item.name});
  }
 }
 return result;
}
export function passiveAttributeBonuses(actor){
 const totals={};
 for(const item of actor?.items??[]){
  if(!['skill','tecnica'].includes(item.type))continue;
  const flag=(name)=>item.getFlag?.('multiverso-rpg',name);
  if(flag('itemCastCloneV1')===true||flag('itemAbilityTemplateV1')===true||flag('manualEffectSourceV1')===true)continue;
  if(isItemEffectSource(item)&&!itemSourceActive(item))continue;
  if(flag('traitEffectSourceV1')===true && !actor.items.get(flag('originItemId')))continue;
  const legacy=flag('legacyEffectId');
  if(legacy && actor.effects?.get(legacy)?.disabled===false)continue;
  const universal=universalAbilityOf(item);
  const bonuses=universal?compiledPassives(item,universal)?.bonuses:null;
  if(universal){
   if(!bonuses)continue;
   for(const [attribute,value] of Object.entries(bonuses))totals[attribute]=(totals[attribute]??0)+value;
  }
  const props=item.system?.props??{};
  for(let i=1;i<=5;i++){
   const suffix=i===1?'':String(i),prefix=`efeito${item.type}`;
   const field=k=>props[`${prefix}${k}${suffix}`];
   const activity=norm(field('atividade')??props[`ativacaotempotipo${item.type}${suffix}`]??(i===1?props[`ativacaotempotipo${item.type}`]:''));
   if(activity!=='passiva'||!['atributo','bonus','penalidade','deslocamento','defesa'].includes(norm(field('tipo'))))continue;
   if(!['','proprio'].includes(norm(field('receptor'))))continue;
   if(!['','fixo'].includes(norm(field('definicao')))||!['','fixo'].includes(norm(field('escala'))))continue;
   const key=KEYS[norm(field('afetado'))];
   if(!key)continue;
   const op=norm(field('operacao'));
   if(!['somar','subtrair'].includes(op))continue;
   const value=Number(String(field('valor')??'').replace(',','.'));
   if(!Number.isFinite(value)||String(field('valor')??'').trim()==='')continue;
   // Não aplicar automaticamente efeitos condicionais, com custo ou resistência.
   if(field('resistenciaativa')==='sim'||field('condicao')||field('prerequisitos')||field('custo')||field('sustentacao')||field('duracao'))continue;
   const delta=op==='subtrair'?-value:value;
   if(bonuses?.[key]===delta)continue;
   totals[key]=(totals[key]??0)+delta;
  }
 }
 return totals;
}
