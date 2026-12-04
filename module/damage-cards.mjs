import {combatMetric,rollDetails} from './compact-combat-card.mjs';
// Dano sempre aparece no chat e só altera PV após clique direito + confirmação.
// `entries` só contém dados vindos do motor; o navegador não decide o valor aplicado.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function countDice(formula){
 return [...String(formula??'').matchAll(/(\d*)d\d+/gi)].reduce((n,m)=>n+Number(m[1]||1),0);
}
export function manualDamageEntry({actor,effect,amount,formula,damageType='',damageOrigin,legacyTypeOnly=false,roll=null,source='',index=0}){
 const total=Number(amount);
 if(!actor?.uuid||!Number.isFinite(total)||total<0)throw Error('Dano manual inválido.');
 return {id:foundry.utils.randomID(),actorUuid:actor.uuid,actorName:actor.name,name:effect||source||'Dano',amount:Math.floor(total),formula:String(formula??total),diceCount:countDice(formula),damageType:String(damageType??''),effectIndex:index,roll,
  ...(['fisico','magico'].includes(damageOrigin)?{damageOrigin}:{}),...(legacyTypeOnly?{legacyTypeOnly}:{})};
}
export async function renderManualDamageRows(entries){
 const blocks=[];
 for(const e of entries){
  const metric=combatMetric('Dano',e.amount,rollDetails(e.amount,e.roll??e.componentRolls,e.formula),'title="Aplicar dano com o botão direito"');
  blocks.push(`<div class="mv-manual-damage-entry" data-mv-manual-damage-entry="${esc(e.id)}">${metric}
    <button type="button" data-mv-manual-apply data-mv-manual-damage="${esc(e.id)}">Aplicar dano</button></div>`);
 }
 return blocks.join('');
}
export function damageFlag(entries){return {manualDamage:entries.map(({roll,componentRolls,...rest})=>rest)};}
