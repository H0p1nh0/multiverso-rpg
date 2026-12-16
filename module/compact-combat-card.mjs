const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export {esc as escapeCombatText};
export const serializeCombatRoll=roll=>roll?.serialized??roll?.toJSON?.();
export function combatMetric(label,value,detail,attrs=''){
    if(typeof detail==='string')
        return `<details class="mv-compact-metric"><summary ${attrs}>${esc(label)} <strong>${esc(value??'—')}</strong></summary><div>${detail}</div></details>`;
    const {formula,rolls=[]}=detail??{};
    const data=rolls.length?`data-mv-native-roll="${esc(JSON.stringify(rolls))}"`:'';
    return `<section class="mv-compact-metric" ${attrs}>${label?`<div class="mv-metric-label">${esc(label)}</div>`:''}
        <div class="dice-roll mv-combat-roll" ${data}><div class="dice-result">${formula?`<div class="dice-formula">${esc(formula)}</div>`:''}
        <h4 class="dice-total mv-metric-total">${esc(value??'—')}</h4></div></div></section>`;
}
export function rollDetails(total,roll,formula=roll?.formula){
    const documents=Array.isArray(roll)?roll:[roll];
    const data=documents[0]?.data;
    const display=typeof formula==='string'&&data?formula.replace(/@([a-z][a-z0-9_.]*)/gi,(reference,key)=>{
        const value=key.split('.').reduce((parent,field)=>parent?.[field],data);
        return typeof value==='number'&&Number.isFinite(value)?String(value):reference;
    }):formula;
    return {formula:display,rolls:documents.map(serializeCombatRoll).filter(Boolean)};
}
export function combatRolls(rolls){
    if(!rolls.length)return '';
    return `<div class="mv-compact-pair">${rolls.map(({label='',roll,total=roll?.total,formula=roll?.formula})=>
        combatMetric(label,total,rollDetails(total,roll,formula))).join('')}</div>`;
}
export function registerCombatChatPresentation(){
    Hooks.on('renderChatMessageHTML',(message,root)=>{
        if(message.isContentVisible===false)return;
        for(const element of root.querySelectorAll('[data-mv-native-roll]')){
            void renderNativeCombatRoll(element).catch(error=>console.error('Multiverso | Detalhe da rolagem',error));
        }
    });
}
async function renderNativeCombatRoll(element){
    const rolls=JSON.parse(element.dataset.mvNativeRoll).map(data=>Roll.fromData(data));
    if(!rolls.length)return;
    const holder=document.createElement('template');
    holder.innerHTML=await rolls[0].render();
    const native=holder.content.firstElementChild;
    const result=native?.querySelector('.dice-result');
    if(!result)return;
    const formula=element.querySelector('.dice-formula')?.textContent;
    const total=element.querySelector('.dice-total')?.textContent;
    if(formula)result.querySelector('.dice-formula').textContent=formula;
    const number=result.querySelector('.dice-total');
    number.textContent=total;
    number.classList.add('mv-metric-total');
    if(rolls.length>1){
        const tooltip=result.querySelector('.dice-tooltip');
        for(const roll of rolls.slice(1)){
            holder.innerHTML=await roll.getTooltip();
            if(tooltip)tooltip.append(...(holder.content.querySelector('.dice-tooltip')?.children??[]));
        }
    }
    native.classList.add('mv-combat-roll');
    element.replaceWith(native);
}
export function combatDetails(rows){
    return '<dl>'+rows.filter(([,value])=>value!==undefined&&value!==null&&value!=='').map(([key,value])=>
        '<div><dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>';
}
export function combatCard({name,source,img,target,status,attack='',damage='',description='',footer=''}){
    return `<section class="mv-compact-combat"><header class="mv-compact-header"><div class="mv-compact-title">${esc(name)}</div>${target?`<small class="mv-compact-byline">${esc(target)}</small>`:''}${status?`<small class="mv-compact-status">${esc(status)}</small>`:''}</header><div class="mv-compact-results">${attack}${damage}</div>${description?
        `<details class="mv-compact-description"><summary>Descrição</summary><p>${esc(description)}</p></details>`:''}${footer?`<footer>${footer}</footer>`:''}</section>`;
}
export function diceResults(roll){
    return Array.from(roll?.dice??[]).flatMap(die=>Array.from(die.results??[]).map(d=>d.active===false?'('+d.result+')':d.result)).join(', ');
}
