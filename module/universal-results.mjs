export const resultFields=Object.freeze({
 total:'Total',natural:'Dado natural',success:'Sucesso',failure:'Falha',margin:'Margem com sinal',defense:'Total da defesa',
 defended:'Defesa bem-sucedida',critical:'Crítico confirmado',damage:'Dano calculado',choice:'Escolha'
});
export const resultComparisons=Object.freeze({eq:'Igual a',gte:'No mínimo',lte:'No máximo',gt:'Maior que',lt:'Menor que'});
export const booleanResults=new Set(['success','failure','defended','critical']);
export function naturalD20(roll){
 const die=roll?.dice?.find(term=>term.faces===20);
 return die?.results?.find(result=>result.active!==false&&result.discarded!==true)?.result;
}
export function checkResult(roll,dc){
 const total=typeof roll==='number'?roll:roll?.total;
 if(!Number.isFinite(total))throw Error('Teste cancelado ou inválido.');
 const success=total>=dc;
 return {total,natural:roll?.natural,success,failure:!success,margin:total-dc,
  ...(roll?.formula?{roll:{formula:roll.formula,dice:roll.dice,...(roll.serialized?{serialized:roll.serialized}:{})}}:{})};
}
export function attackResult(attack,defense,{hit,half=false,reduction=0,criticalThreshold=20,defended=!hit&&Number.isFinite(defense)}){
 const {total,natural}=attack;
 return {total,natural,defense,defended,critical:hit&&Number.isFinite(natural)&&natural>=criticalThreshold,
  success:hit,failure:!hit,hit,half,reduction,margin:Number.isFinite(defense)?total-defense:undefined};
}
export function resultMatches(rule,result){
 const actual=result?.[rule.field];
 if(actual===undefined||actual===null)return false;
 switch(rule.comparison){
  case 'eq':return actual===rule.value;
  case 'gte':return actual>=rule.value;
  case 'lte':return actual<=rule.value;
  case 'gt':return actual>rule.value;
  case 'lt':return actual<rule.value;
 }
 return false;
}
export const resultFormulaFields=Object.freeze({resultado_total:'total',resultado_natural:'natural',
 resultado_margem:'margin',resultado_defesa:'defense',resultado_dano:'damage'});

export function fieldsForStep(step){
 const flags=['success','failure'];
 const check=['total','natural',...flags,'margin'];
 if(step.operation==='test')return check;
 if(step.operation==='choice')return ['choice',...flags];
 if(step.operation==='contest')return [...check,'defense','defended'];
 if(step.operation==='damage'&&step.opposed)return [...check,'defense','defended','critical','damage'];
 if(step.operation==='damage')return [...(step.resistance?check:flags),'damage'];
 if(step.resistance)return check;
 if(['recover','spend','modifier'].includes(step.operation))return ['total'];
 if(['condition','protection','summon','teleport','narrative','disarm'].includes(step.operation))return flags;
 return [];
}
