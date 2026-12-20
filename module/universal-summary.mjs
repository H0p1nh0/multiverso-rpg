import {compileUniversalAbility,describeUniversalStep,universalAbilityOf,universalActions,universalRecharges,universalResources} from './universal-effects.mjs';
import {abilityAction} from './configurable-combat.mjs';
import {fluxById} from './extra-flux.mjs';

const esc=value=>foundry.utils.escapeHTML(String(value??''));
const plural=(amount,unit)=>amount+' '+unit+(amount===1?'':'s');
const duration=d=>d.kind==='scene'?'Até o fim da cena':d.kind==='sustained'?'Sustentada':
    d.kind==='manual'?'Até encerrar':d.kind==='combat'?'Até o fim do combate, ou '+plural(d.amount,'rodada')+' sem combate':
    d.kind==='turnsOrManual'?plural(d.amount,'turno')+' em combate, ou até encerrar':d.kind==='turnEnd'?'Até o fim de '+plural(d.amount,'turno'):plural(d.amount,d.kind==='rounds'?'rodada':'turno');

export function universalActivationSummary(item){
    const definition=universalAbilityOf(item);
    if(!definition)return null;
    try{
      const seen=new Set();
      return compileUniversalAbility(definition).activations.map(activation=>{
        const costs=entries=>entries.map(({resource,value})=>value+' '+(fluxById(item.parent,resource)?.label??universalResources[resource])).join(' + ')||'Sem custo';
        const durations=new Set(activation.steps.flatMap(step=>step.condition?[duration(step.condition.duration)]:step.periodic?[duration(step.periodic)]:step.summon?[duration({...step.summon,amount:step.summon.rounds})]:[]));
        if(activation.area?.persistence)durations.add(duration(activation.area.persistence));
        const group=activation.autoGroup;
        const show=!group||!seen.has(group);
        if(group)seen.add(group);
        return {id:group?'group:'+group:activation.id,name:activation.label,manual:show&&!activation.attackReaction&&activation.action!=='passiva'&&(!activation.trigger||activation.trigger==='manual'),
            fields:[['Ação',activation.survival?'Passiva':universalActions[abilityAction(item,activation.action).action]],
                ['Gatilho',activation.survival?'Antes de entrar em Morrendo':''],['Custo',costs(activation.costs)],
                ['Reforços',activation.options.map(option=>option.label+' ('+costs(option.costs)+')').join(' · ')],
                ['Alcance',activation.range?activation.range+' m':activation.area?activation.area.size+' m de área':'Conforme o efeito'],
                ['Duração',activation.survival?'Até o fim do combate':activation.action==='passiva'?'Passiva':activation.durationText||[...durations].join(' · ')||'Instantânea'],
                ['Usos',activation.usage?.limit??'Sem limite'],['Recarga',activation.usage?universalRecharges[activation.usage.recharge]:'Sem recarga']],
            effects:activation.steps.map(step=>describeUniversalStep(step,activation))};
    });}catch(error){return [{name:'Cadastro de efeitos com erro',fields:[],effects:[error.message]}];}
}

export function renderActivationSummary(rows){
    return rows?.map(row=>'<section class="mv-universal-use-summary"><strong>'+esc(row.name)+'</strong>'+
        '<div class="mv-ab-stats">'+row.fields.filter(([,value])=>value!=='').map(([name,value])=>'<div><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong></div>').join('')+'</div>'+
        '<ul>'+row.effects.map(effect=>'<li>'+esc(effect)+'</li>').join('')+'</ul></section>').join('')??'';
}
