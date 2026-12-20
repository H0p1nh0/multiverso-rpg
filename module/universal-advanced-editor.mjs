import {bondOperations,bondPeriods,bondConditions,attackModes,attackOrigins} from './creature-bonds.mjs';
import {universalActions, universalAttributes, universalComparisons, universalDamageOrigins, universalDamageTypes, universalLifecycleTriggers, universalOperations, universalOutcomes, universalRecipients, universalResources, universalRecharges, universalTargetedTriggers, universalTemporaryAttributes, universalTriggers,summonEndRules,linkCategories,summonPreviewName} from './universal-effects.mjs';
import {fieldsForStep,resultFields,booleanResults,resultComparisons,resultFormulaFields} from './universal-results.mjs';
import {damageFamilies,exactDamageType} from './damage-profile.mjs';
import {availablePericias,resolveTestKey} from './pericia-fields.mjs';
import {attackDeliveries,reactionOutcomes} from './attack-reaction-config.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const control = (path, name, value, choices = null, type = 'text') => {
    const attributes = `data-path="${path}" data-kind="${type}"`;
    if (!choices) return `<label>${name}<input type="${type === 'number' ? 'number' : 'text'}" ${attributes} value="${esc(value)}"></label>`;
    return `<label>${name}<select ${attributes} ${type==='multiple'?'multiple':''}>${Object.entries(choices).map(([key, label]) =>
        `<option value="${esc(key)}" ${(type==='multiple'?value.includes(key):key===value) ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>`;
};
const button = (path, action, label) => `<button type="button" data-list="${path}" data-list-action="${action}">${label}</button>`;
const row = (path, markup) => `<div class="mv-universal-entry">${markup}${button(path, 'remove', 'Remover')}</div>`;
const group = (label, html) => `<fieldset><legend>${label}</legend>${html}</fieldset>`;
const list = (path, entries, render, label, kind) =>
    `${(entries ?? []).map((entry, index) => row(path + '.' + index, render(path + '.' + index, entry, index))).join('')}${label ? button(path, kind, label) : ''}`;

const costs = (path, entries) => list(path, entries, (p, cost) =>
    control(p + '.resource', 'Fluxo', cost.resource, universalResources) + control(p + '.value', 'Valor do custo', cost.value, null, 'number'),
    'Adicionar custo', 'cost');
const npcModels=()=>[...(globalThis.game?.actors??[])].filter(actor=>actor.type==='npc'&&actor.isOwner);
const testChoices=Object.fromEntries([...Object.entries(universalAttributes).filter(([key])=>resolveTestKey(key)),
    ...availablePericias().map(({key,label})=>[key,label])]);
const actionBlocks={todas:'Todas as ações',...Object.fromEntries(Object.entries(universalActions).filter(([value])=>value!=='passiva'))};
const testNames=Object.fromEntries(Object.values(testChoices).map(label=>[label,label]));
const testSelect=(path,label,value)=>{const known=testChoices[resolveTestKey(value)]??value;return control(path,label,known,{...testNames,...(known&&!Object.hasOwn(testNames,known)?{[known]:known}:{})});};
const formulaHelp='<small class="mv-universal-help">Exemplos: 1d6 + @Força, 2 + @pm_atual, max(10, 8 + @Vontade).</small>';
const requirements = (path, entries, scoped = false) => list(path, entries, (p, requirement) =>
    (scoped ? control(p + '.subject', 'Ficha avaliada', requirement.subject ?? 'recipient', {source:'Origem',recipient:'Destinatário'}) : '') +
    control(p + '.stat', 'Fluxo ou atributo', requirement.stat, {...universalResources,...universalAttributes}) +
    control(p + '.comparison', 'Comparação', requirement.comparison, universalComparisons) +
    control(p + '.value', 'Valor necessário', requirement.value, null, 'number'), 'Adicionar condição', 'requirement');

const toggle=(path,label,value)=>control(path,label,String(!!value),{false:'Não',true:'Sim'},'toggle');
const toggleBlock=(path,label,value)=>control(path,label,value?'yes':'no',{no:'Desativado',yes:'Ativado'},'linkToggle');
const checklist=(path,label,values,choices)=>group(label,Object.entries(choices).map(([key,text])=>
    `<label><input type="checkbox" data-path="${path}" data-kind="linkChecks" value="${key}" ${values?.includes(key)?'checked':''}>${esc(text)}</label>`).join(''));
function summonFields(path,summon,{simple=false}={}){
    const link=summon.link;
    return control(path+'.actorUuid','NPC modelo',summon.actorUuid,
        Object.fromEntries([[summon.actorUuid,summonPreviewName(summon)],...npcModels().map(actor=>[actor.uuid,actor.name])]))+
        control(path+'.range','Alcance em metros',summon.range,null,'number')+
        control(path+'.kind','Duração',summon.kind,
            {rounds:'Por rodadas',...(summon.kind==='sustained'||summon.maintenance?.length?{sustained:'Sustentada'}:{}),untilEnd:'Até encerramento'})+
        (summon.kind==='rounds'?control(path+'.rounds','Rodadas',summon.rounds,null,'number'):'')+
        (simple?'':collapse('Manutenção por rodada',costs(path+'.maintenance',summon.maintenance)+
            (!link&&summon.kind!=='untilEnd'?control(path+'.concentration','Conferir manutenção',summon.concentration??'multiple',
                {multiple:'Com várias invocações',always:'Sempre'}):'')))+
        (simple?'':collapse('Vínculo persistente',toggleBlock(path+'.link','Configurar vínculo',link)+(!link?'':
            toggle(path+'.link.persistScene','Manter ao mudar de cena',link.persistScene)+
            toggle(path+'.link.persistCombat','Manter entre combates',link.persistCombat)+
            toggle(path+'.link.maskSignature','Marcar assinatura mágica transferida',link.maskSignature)+
            checklist(path+'.link.sharedActions','Ações compartilhadas',link.sharedActions,
                Object.fromEntries(['acao','movimento','bonus','reacao'].map(key=>[key,universalActions[key]])))+
            checklist(path+'.link.endOn','Encerramento automático',link.endOn,summonEndRules)+
            toggleBlock(path+'.link.concentration','Teste de concentração no início do turno',link.concentration)+
            (link.concentration?testSelect(path+'.link.concentration.test','Teste',link.concentration.test)+
                control(path+'.link.concentration.dc','DT',link.concentration.dc,null,'number')+
                control(path+'.link.concentration.resource','Fluxo',link.concentration.resource,universalResources)+
                control(path+'.link.concentration.percent','Percentual máximo para testar',link.concentration.percent,null,'number'):'')+
            toggleBlock(path+'.link.block','Bloquear habilidades com custo',link.block)+
            (link.block?control(path+'.link.block.category','Categoria',link.block.category,linkCategories)+
                control(path+'.link.block.resource','Fluxo consumido',link.block.resource,universalResources):'')+
            woundFields(path+'.link',link))));
}
function woundFields(path,entry){
    return toggleBlock(path+'.wounds','Transferir ferimentos acumulados ao encerrar',entry.wounds)+
        (entry.wounds?toggle(path+'.wounds.bypass','Ignorar novas proteções',entry.wounds.bypass)+
        (!entry.wounds.bypass?control(path+'.wounds.damageType','Tipo do dano transferido',entry.wounds.damageType??'',{'':'Genérico',...universalDamageTypes})+
            control(path+'.wounds.damageOrigin','Origem do dano transferido',entry.wounds.damageOrigin??'',{'':'Sem origem específica',...universalDamageOrigins}):''):'');
}

const attackFilters=(path,rule={})=>control(path+'.mode','Modo de ataque',rule.mode??'',{'':'Qualquer',...attackModes})+
    control(path+'.origin','Origem do ataque',rule.origin??'',{'':'Qualquer',...attackOrigins});
function bondSettings(path,activation,simple){
    const spec=activation.bond,use=activation.sharedUse;
    const create=spec?.create;
    return control(path+'.bondMode','Vínculo entre criaturas',spec?.operation??'',{'':'Sem vínculo',...(simple&&!spec?{create:bondOperations.create,use:bondOperations.use}:bondOperations)})+
        (spec?control(path+'.bond.key','Identificador compartilhado do vínculo',spec.key)+
            (create?control(path+'.bond.create.target','Destinatário',create.target,activation.trigger&&activation.trigger!=='manual'?
                {eventTarget:'Alvo confirmado no evento'}:{selected:'Alvos marcados'})+
                control(path+'.bond.create.maximum','Máximo de criaturas',create.maximum,null,'number')+
                control(path+'.bond.create.overflow','Ao atingir o máximo',create.overflow,{replace:'Substituir os mais antigos',reject:'Impedir novo vínculo'})+
                control(path+'.bond.create.duration.kind','Até o fim do turno de',create.duration.kind,{source:'Fonte',target:'Destinatário',untilEnd:'Até encerrar'})+
                (create.duration.kind!=='untilEnd'?control(path+'.bond.create.duration.turns','Turnos',create.duration.turns,null,'number'):'')+
                control(path+'.bond.create.range','Alcance em metros',create.range,null,'number')+
                toggle(path+'.bond.create.voluntary','Permitir encerrar voluntariamente',create.voluntary)+
                (!simple?control(path+'.bond.create.visibility','Quem vê o vínculo',create.visibility??'participants',{participants:'Fonte e destinatário',source:'Fonte',gm:'Somente mestre'})+toggle(path+'.bond.create.endOutOfRange','Encerrar ao sair do alcance',create.endOutOfRange)+
                    checklist(path+'.bond.create.endOn','Condições de encerramento',create.endOn,Object.fromEntries(
                        ['source','target'].flatMap(subject=>Object.entries(bondConditions).map(([key,label])=>
                            [subject+':'+key,(subject==='source'?'Fonte · ':'Destinatário · ')+label]))))+
                    list(path+'.bond.create.endOnStatus',create.endOnStatus,(p,rule)=>
                        control(p+'.subject','Ficha avaliada',rule.subject,{source:'Fonte',target:'Destinatário'})+
                        control(p+'.name','Condição que encerra',rule.name),'Adicionar condição de término','bondCondition')+
                    toggleBlock(path+'.bond.create.modifier','Modificar ataques do vinculado',create.modifier)+
                    (create.modifier?control(path+'.bond.create.modifier.value','Bônus ou penalidade',create.modifier.value,null,'number')+
                        control(path+'.bond.create.modifier.target','Ao atacar',create.modifier.target,{any:'Qualquer alvo',source:'Somente a fonte',thirdParty:'Terceiros'})+
                        attackFilters(path+'.bond.create.modifier',create.modifier):''):''):
                control(path+'.bond.range','Distância máxima entre vinculados (m)',spec.range,null,'number')+
                (spec.operation==='weapon'?control(path+'.bond.weaponMode','Tipo de arma',spec.weaponMode??'',{'':'Qualquer',...attackModes}):'')+
                (spec.operation==='prepare'?'':toggle(path+'.bond.requirePrepared','Exigir preparo do próximo turno',spec.requirePrepared)+
                    toggle(path+'.bond.consume','Consumir o efeito vinculado',spec.consume))+
                (simple?'':control(path+'.bond.event','Evento do destinatário vinculado',spec.event??'',{'':'Evento da própria fonte',
                    ...(activation.trigger==='ataque_acertado'?{linkedAttack:'Acerto do vinculado'}:{}),
                    ...(activation.trigger==='dano_causado'?{linkedDamageOther:'Dano do vinculado contra terceiro'}:{})})))
            :'')+
        (simple?'':sharedUseSettings(path,use,spec)+
            (activation.trigger&&activation.trigger!=='manual'?toggle(path+'.offer','Pedir aceitação antes de gastar',activation.offer)+
                (['ataque','ataque_acertado','ataque_errado','ataque_critico','dano_causado','dano_recebido'].includes(activation.trigger)?
                    attackFilters(path+'.attackFilter',activation.attackFilter):''):''));
}

function sharedUseSettings(path,use,spec){
    return toggleBlock(path+'.sharedUse','Limite compartilhado entre ativações',use)+(use?
        control(path+'.sharedUse.key','Identificador do contador',use.key)+
        control(path+'.sharedUse.period','Renovar por',use.period,Object.fromEntries(Object.entries(bondPeriods)
            .filter(([period])=>period!=='link'||spec?.operation&&spec.operation!=='create')))+
        control(path+'.sharedUse.limit','Usos no período',use.limit,null,'number')+
        control(path+'.sharedUse.mode','Modalidade mutuamente exclusiva (opcional)',use.mode):'');
}

function collapse(label, body, open=false) {
    return `<details class="mv-universal-section" data-section="${esc(label)}" ${open?'open':''}><summary>${label}</summary><div>${body}</div></details>`;
}

function attackReactionSettings(path,activation,simple){
    const rule=activation.attackReaction,p=path+'.attackReaction';
    return testSelect(p+'.test','Perícia da reação',rule.test)+
        control(p+'.summary','Resumo na janela privada',rule.summary)+
        control(p+'.filter.delivery','Entrega recebida',rule.filter.delivery??'',{'':'Qualquer ataque direto',...attackDeliveries})+
        control(p+'.filter.mode','Distância',rule.filter.mode??'',{'':'Qualquer',...attackModes})+
        control(p+'.filter.origin','Origem',rule.filter.origin??'',{'':'Qualquer',...attackOrigins})+
        control(p+'.weaponType','Arma equipada exigida',rule.weaponType??'',{'':'Nenhuma',...universalDamageTypes})+
        (rule.redirect?'':control(p+'.success','Se passar no teste',rule.success,reactionOutcomes))+
        control(p+'.failure','Se falhar no teste',rule.failure,reactionOutcomes)+
        (rule.success==='cancel'?toggleBlock(p+'.redirect','Oferecer redirecionamento',rule.redirect):'')+(rule.redirect?
            control(p+'.redirect.margin','Margem mínima',rule.redirect.margin,null,'number')+
            control(p+'.redirect.defense','Defesa do atacante',rule.redirect.defense,{bloqueio:'Bloqueio',esquiva:'Esquiva'}):'')+
        (simple?'': '<small class="mv-universal-help">O custo e o limite são os da ativação. A resposta usa o resultado da perícia contra o ataque pendente.</small>');
}

export function renderUniversalSettings(draft, activationIndex, {simple=false, collapsible=false,includeName=false}={}) {
    const activation=draft.activations[activationIndex];
    const p='activations.'+activationIndex;
    const section=collapsible?collapse:group;
    const name=includeName?control('name','Nome do cadastro',draft.name):'';
    if(activation.attackReaction)return name+control(p+'.label','Nome da reação',activation.label)+
        section('Ataque recebido e resposta',attackReactionSettings(p,activation,simple),true)+
        section('Custo e usos',costs(p+'.costs',activation.costs)+
            control(p+'.usageLimit','Limite de usos',activation.usage?.limit,null,'number')+
            (activation.usage?control(p+'.usage.recharge','Renovar usos',activation.usage.recharge,universalRecharges):''),true)+
        (simple?'':section('Limite compartilhado',sharedUseSettings(p,activation.sharedUse))+
            section('Pré-requisitos',requirements(p+'.requirements',activation.requirements)));
    if(activation.action==='passiva')return name+control(p+'.label','Nome da passiva',activation.label);
    return name+control(p + '.label', 'Nome da ativação', activation.label) +
        control(p + '.action', 'Ação', activation.action, Object.fromEntries(Object.entries(universalActions).filter(([key])=>key!=='passiva'))) +
        control(p+'.durationText','Duração declarada (opcional)',activation.durationText??'') +
        (simple?'':control(p+'.trigger','Gatilho',activation.trigger??'manual',Object.fromEntries(Object.entries(universalTriggers).filter(([id])=>id!=='beforeDying'||activation.trigger===id)))) +
        section('Movimentação avançada',
            toggleBlock(p+'.route','Planejar percurso',activation.route)+(activation.route?
                control(p+'.route.distance','Distância total (m)',activation.route.distance,null,'number')+
                control(p+'.route.interval','Intervalo entre ataques (m)',activation.route.interval,null,'number')+
                control(p+'.route.reach','Alcance de cada ataque (m)',activation.route.reach,null,'number')+
                control(p+'.route.maxAttacks','Máximo de ataques',activation.route.maxAttacks,null,'number')+
                toggle(p+'.route.distinct','Alvos distintos',activation.route.distinct!==false)+
                (simple?'':control(p+'.route.weaponType','Tipo de arma equipada',activation.route.weaponType??'',{'':'Nenhum',...universalDamageTypes})+
                    toggle(p+'.route.weaponCritical','Usar regra de crítico da arma',activation.route.weaponCritical)):''
            ))+
        section('Vínculos e usos compartilhados',bondSettings(p,activation,simple)) +
        (activation.threshold?section('Limiar de Fluxo',
            control(p+'.threshold.resource','Fluxo',activation.threshold.resource,universalResources) +
            control(p+'.threshold.comparison','Ao chegar a',activation.threshold.comparison,universalComparisons) +
            control(p+'.threshold.basis','Unidade',activation.threshold.basis??'absolute',{absolute:'Valor atual',percent:'% do máximo'})+
            control(p+'.threshold.value','Valor',activation.threshold.value,null,'number')):'') +
        (universalLifecycleTriggers.includes(activation.trigger)?control(p+'.effectName','Nome do efeito observado (opcional)',activation.effectName):'') +
        control(p+'.usageLimit','Limite de usos',activation.usage?.limit,null,'number') +
        (activation.usage?control(p+'.usage.recharge','Renovar usos',activation.usage.recharge,universalRecharges):'') +
        (activation.maxTargets||activation.steps.some(step=>step.recipient==='selected')?control(p + '.maxTargets', 'Limite de alvos marcados', activation.maxTargets, null, 'number'):'') +
        (activation.range||activation.steps.some(step=>['selected','area'].includes(step.recipient))?control(p + '.range', 'Alcance em metros', activation.range, null, 'number'):'') +
        (activation.area ? section('Área',
            control(p + '.area.type','Forma',activation.area.type,{circle:'Círculo',cone:'Cone',ray:'Linha'}) +
            control(p + '.area.anchor','De onde parte',activation.area.anchor??'point',{point:'Ponto escolhido no mapa',source:'Token do conjurador'}) +
            control(p + '.area.size','Raio ou comprimento em metros',activation.area.size,null,'number') +
            (activation.area.type === 'cone' ? control(p + '.area.angle','Abertura em graus',activation.area.angle,null,'number') : '') +
            (activation.area.type === 'ray' ? control(p + '.area.width','Largura em metros',activation.area.width,null,'number') : '') +
            control(p+'.area.persistenceMode','Tipo de área',activation.area.persistence?'persistent':'instant',{instant:'Instantânea',persistent:'Aura persistente'}) +
            (activation.area.persistence?section('Duração e manutenção da aura',
                control(p+'.area.persistence.kind','Duração da aura',activation.area.persistence.kind,{
                    turns:'Turnos do conjurador',rounds:'Rodadas',...(activation.area.persistence.maintenance?.length?{sustained:'Sustentada'}:{})}) +
                (activation.area.persistence.kind!=='sustained'?control(p+'.area.persistence.amount',activation.area.persistence.kind==='rounds'?'Duração em rodadas':'Duração em turnos',activation.area.persistence.amount,null,'number'):'') +
                control(p+'.area.persistence.reentry','Ao reentrar',activation.area.persistence.reentry,{once:'Só uma vez por alvo',renew:'Reaplicar'}) +
                costs(p+'.area.persistence.maintenance',activation.area.persistence.maintenance)):'') ) : '') +
        section('Custos obrigatórios', costs(p + '.costs', activation.costs),true) +
        (simple ? '' : section('Pré-requisitos', requirements(p + '.requirements', activation.requirements))) +
        (simple ? '' : section('Reforços', list(p + '.options', activation.options, (path, option) =>
            control(path + '.label', 'Nome do reforço', option.label) + costs(path + '.costs', option.costs), 'Adicionar reforço', 'option'))) +
        section('Resistências', list(p + '.tests', activation.tests, (path, test) =>
            testSelect(path + '.name', 'Teste de resistência', test.name) + control(path + '.dc', simple ? 'DT' : 'DT ou fórmula', test.dc, null, simple ? 'number' : 'formula')+(simple?'':formulaHelp), 'Adicionar resistência', 'test'));
}

function protectionFields(path,protection){
    const p=path+'.condition.protection';
    const nature=control(p+'.natureza','Proteção',protection.natureza,{resistencia:'Resistência',imunidade:'Imunidade',vulnerabilidade:'Vulnerabilidade'});
    const reduction=protection.natureza==='resistencia'?control(p+'.modo','Tipo de redução',protection.modo,{fixo:'Valor fixo',percentual:'Percentual'})+
        control(p+'.valor','Redução',protection.valor,null,'number'):'';
    if(!protection.filtros)return nature+reduction+control(p+'.tipoDano','Filtro legado',protection.tipoDano,
        {...Object.fromEntries(Object.entries(universalDamageTypes).filter(([key])=>key!=='outro')),magico:'Mágico'})+
        control(p+'.filterMode','Configuração', 'legacy',{legacy:'Manter filtro legado',separate:'Configurar filtros separados'});
    const {tipo='',familia='',origem=''}=protection.filtros;
    return nature+reduction+group('Aplica se todos os filtros escolhidos corresponderem',
        control(p+'.filtros.tipo','Tipo exato',tipo,{'':'Qualquer tipo',...universalDamageTypes,
            ...(tipo&&!Object.hasOwn(universalDamageTypes,tipo)?{[tipo]:tipo}:{})})+
        (tipo==='outro'||tipo&&!Object.hasOwn(universalDamageTypes,tipo)?control(p+'.filtros.customType','Nome do tipo personalizado',tipo==='outro'?'':tipo):'')+
        control(p+'.filtros.familia','Família',familia,{'':'Qualquer família',...damageFamilies})+
        control(p+'.filtros.origem','Origem',origem,{'':'Qualquer origem',...universalDamageOrigins}));
}
const passiveOperations={modifier:'Modificar atributo ou valor derivado',testModifier:'Modificar teste',protection:'Aplicar proteção'};
const protectionDurations={passive:'Passiva enquanto a fonte estiver ativa',turns:'Turnos do alvo',turnEnd:'Fim de um próximo turno do alvo',rounds:'Rodadas',scene:'Até o fim da cena'};

const recipientOf=step=>step.recipient??'self';
const earlierResults=(activation,step)=>activation.steps.slice(0,activation.steps.indexOf(step))
    .filter(previous=>fieldsForStep(previous).length&&(recipientOf(previous)===recipientOf(step)||recipientOf(previous)==='self'));
const stepCaption=(activation,step)=>(activation.steps.indexOf(step)+1)+'. '+(step.condition?.name??step.check?.name??universalOperations[step.operation]);
function resetResultRule(rule,previous,step,field){
    rule.step=previous.id;
    rule.field=field??fieldsForStep(previous).find(key=>key==='success')??fieldsForStep(previous)[0];
    rule.comparison='eq';
    rule.value=booleanResults.has(rule.field)?true:rule.field==='choice'?previous.choices[0].id:0;
    if(recipientOf(previous)!==recipientOf(step))rule.scope='source';
    else delete rule.scope;
    delete rule.hit;
}
function resultControls(activation,step,path){
    const earlier=earlierResults(activation,step);
    if(!earlier.length)return '';
    const steps=Object.fromEntries(earlier.map(prior=>[prior.id,stepCaption(activation,prior)]));
    const attacks=earlier.filter(prior=>prior.operation==='damage'&&prior.opposed&&recipientOf(prior)===recipientOf(step));
    const repeat=attacks.length?control(path+'.forEachHit','Repetição do efeito',step.forEachHit??'',
        {'':'Uma vez por destinatário',...Object.fromEntries(attacks.map(attack=>[attack.id,'Por golpe de '+steps[attack.id]]))}):'';
    return group('Resultados de etapas anteriores',list(path+'.resultsWhen',step.resultsWhen,(p,rule)=>{
        const prior=earlier.find(candidate=>candidate.id===rule.step)??earlier[0];
        const fields=Object.fromEntries(fieldsForStep(prior).map(field=>[field,resultFields[field]]));
        const count=prior.hits??activation.steps.find(candidate=>candidate.id===prior.forEachHit)?.hits??1;
        const boolean=booleanResults.has(rule.field);
        return control(p+'.step','Etapa anterior',rule.step,steps)+control(p+'.field','Resultado',rule.field,fields)+
            (boolean||rule.field==='choice'?'':control(p+'.comparison','Comparação',rule.comparison,resultComparisons))+
            (boolean?control(p+'.value','Valor esperado',String(rule.value),{true:'Sim',false:'Não'},'boolean'):
                rule.field==='choice'?control(p+'.value','Alternativa esperada',rule.value,Object.fromEntries(prior.choices.map(option=>[option.id,option.label]))):
                control(p+'.value','Valor esperado',rule.value,null,'number'))+
            (count>1?control(p+'.hit','Qual golpe',String(rule.hit??''),{'':'Atual na repetição ou primeiro',
                ...Object.fromEntries(Array.from({length:count},(_,i)=>[i+1,'Golpe '+(i+1)]))}):'');
    },'Adicionar condição de resultado','result-rule')+repeat+
        control(path+'.limitOnce','Grupo de uso único na ativação',step.limitOnce??'')+
        '<small class="mv-universal-help">Todas as condições precisam corresponder. O mesmo grupo pode ser usado uma vez por ativação.</small>');
}
function numericResultControl(activation,step,path){
    const choices={'':'Usar o campo Valor'};
    for(const prior of earlierResults(activation,step).filter(previous=>recipientOf(previous)===recipientOf(step))){
        const fields=fieldsForStep(prior);
        for(const [reference,field] of Object.entries(resultFormulaFields))
            if(fields.includes(field))choices['@'+reference+'['+prior.id+']']=stepCaption(activation,prior)+' · '+resultFields[field];
    }
    return Object.keys(choices).length>1?control(path+'.valueFromResult','Usar resultado como valor',Object.hasOwn(choices,step.value)?step.value:'',choices):'';
}

export function renderUniversalStep(draft, activationIndex, stepIndex, {simple=false, collapsible=false,compact=false}={}) {
    const activation=draft.activations[activationIndex];
    const step=activation.steps[stepIndex];
    const path=`activations.${activationIndex}.steps.${stepIndex}`;
    if(activation.action==='passiva'){
        const operation=control(path+'.operation','Operação',step.modifierScope==='test'?'testModifier':step.operation,passiveOperations);
        if(step.operation==='protection')return operation+control(path+'.condition.name','Nome da proteção',step.condition.name)+
            protectionFields(path,step.condition.protection)+control(path+'.durationMode','Duração','passive',protectionDurations);
        return operation+control(path+'.attribute',step.modifierScope==='test'?'Teste':'Atributo',step.attribute,step.modifierScope==='test'?testChoices:universalAttributes)+
            control(path+'.value','Bônus ou penalidade',step.value,null,'number')+
            control(path+'.durationMode','Duração','passive',{passive:'Passiva',turns:'Turnos do alvo',rounds:'Rodadas',scene:'Até o fim da cena'})+
            (!simple&&step.modifierScope==='test'?group('Condições da passiva',requirements(path+'.when',step.when,true)):'');
    }
    const tests=Object.fromEntries([['', 'Sem resistência'], ...(activation.tests ?? []).map(test => [test.id, (testChoices[resolveTestKey(test.name)]??test.name)+' · DT '+test.dc]),['__new','Cadastrar resistência']]);
    const resistanceIndex=activation.tests?.findIndex(test=>test.id===step.resistance?.test)??-1;
    const resistanceTest=activation.tests?.[resistanceIndex];
    const resistancePath='activations.'+activationIndex+'.tests.'+resistanceIndex;
    const options=Object.fromEntries([['', 'Qualquer'], ...(activation.options ?? []).map(option => [option.id, option.label])]);
    const otherSteps=Object.fromEntries([['', 'Nenhuma'], ...activation.steps.flatMap((other,position) =>
        other.id===step.id?[]:[[other.id,`${position+1}. ${other.condition?.name??universalOperations[other.operation]}`]])]);
    const operations={...Object.fromEntries(Object.entries(universalOperations).filter(([key])=>
        !simple||!compact||!['narrative','teleport'].includes(key))),modifier:'Modificar atributo ou valor derivado',testModifier:'Modificar teste'};
    const basics=
        control(path + '.operation', 'Operação', step.modifierScope==='test'?'testModifier':step.operation, operations) +
        control(path + '.recipient', 'Quem recebe', step.recipient ?? 'self',
            Object.fromEntries(Object.entries(universalRecipients).filter(([key])=>(key!=='eventTarget'||(!simple&&universalTargetedTriggers.includes(activation.trigger)))&&(key!=='bondTarget'||!!activation.bond)&&(key!=='routeTarget'||!!activation.route))));
    const operation=
        (step.operation==='test'?
            testSelect(path+'.check.name','Teste',step.check.name)+control(path+'.check.dc','DT (número, fórmula ou gm)',step.check.dc,null,'formula')+
            control(path+'.check.subject','Quem faz o teste',step.check.subject??'recipient',{recipient:'Destinatário',source:'Conjurador'}):
        step.operation==='contest'?
            testSelect(path+'.opposed.attack','Teste do conjurador',step.opposed.attack)+testSelect(path+'.opposed.defense','Teste do alvo',step.opposed.defense)+
            control(path+'.opposed.tie','Empate',step.opposed.tie,{attacker:'Conjurador vence',defender:'Alvo vence'}):
        step.operation==='choice'?
            toggle(path+'.privateChoice','Mostrar a escolha de forma privada',step.privateChoice)+control(path+'.choiceSubject','Quem escolhe',step.choiceSubject??'source',{source:'Dono do conjurador ou mestre',recipient:'Dono do destinatário ou mestre'})+
            group('Alternativas',list(path+'.choices',step.choices,(p,option)=>control(p+'.label','Nome da alternativa',option.label),
                step.choices.length<8?'Adicionar alternativa':'','alternative')):
        step.operation === 'summon' ? summonFields(path+'.summon',step.summon,{simple}) :
            step.operation==='disarm'?'<p>Escolhe uma arma equipada do destinatário para desequipar.</p>':step.operation === 'teleport' ? control(path+'.distance','Distância máxima em metros',step.distance,null,'number') +
                control(path+'.movementMode','Modo de deslocamento',step.movementMode??'teleport',{teleport:'Teletransporte',safeWalk:'Percurso direto sem provocar reações'}) :
            step.operation === 'narrative' ? control(path+'.instruction','Instrução ao mestre',step.instruction) : ['condition','modifier','protection'].includes(step.operation) ?
            (step.operation==='modifier'?control(path+'.attribute',step.modifierScope==='test'?'Teste':'Atributo ou valor derivado',step.attribute,step.modifierScope==='test'?testChoices:universalTemporaryAttributes)+
                control(path+'.value',simple?'Bônus ou penalidade':'Bônus, penalidade ou fórmula',step.value,null,'formula'):'')+
            (step.operation==='condition'&&step.recipient==='routeTarget'?control(path+'.applyTo','Aplicar condição em',step.applyTo??'',{'':'Alvo do percurso',source:'Fonte'}):'')+
            control(path + '.condition.name', 'Nome do efeito ativo', step.condition.name) +
            (step.operation==='protection'?protectionFields(path,step.condition.protection):'') +
            (step.operation==='condition'?control(path+'.condition.rule','Regra do livro',step.condition.rule??'',{'':'Personalizada',bleeding:'Sangrando e Hemorragia',debilitated:'Debilitado'}):'') +
            (step.recipient==='area'&&activation.area?.persistence ? '<p>Vigora enquanto o alvo estiver na aura.</p>' :
            control(['modifier','protection'].includes(step.operation)?path+'.durationMode':path + '.condition.duration.kind', 'Duração', step.condition.duration.kind,
                step.condition.maintenance?.length?{turns:'Turnos do alvo',sustained:'Sustentada'}:{turns:'Turnos do alvo',turnEnd:'Fim de um próximo turno do alvo',rounds:'Rodadas',scene:'Até o fim da cena',...(['modifier','protection'].includes(step.operation)?{passive:'Passiva'}:{})}) +
            (['turns','turnEnd','rounds'].includes(step.condition.duration.kind) ? control(path + '.condition.duration.amount', step.condition.duration.kind==='rounds'?'Duração em rodadas':'Duração em turnos', step.condition.duration.amount, null, 'number') : '') +
            ((!simple||step.condition.maintenance?.length)&&(step.recipient??'self')==='self'&&['turns','sustained'].includes(step.condition.duration.kind)
                ?group('Manutenção a cada turno',costs(path+'.condition.maintenance',step.condition.maintenance)):'') +
            (step.condition.rule!=='bleeding'?control(path + '.condition.reapply', 'Reaplicação', step.condition.reapply,{stack:'Acumular',refresh:'Renovar',ignore:'Impedir reaplicação',replace:'Substituir',
                ...((step.condition.testBonus||step.operation==='modifier')?{strongest:'Manter o maior modificador'}:{})}) +
            (!simple&&step.condition.duration.kind!=='passive'?collapse('Ferimentos acumulados',woundFields(path+'.condition',step.condition)):'')+
            (step.condition.reapply==='stack'?control(path+'.condition.stackLimit','Limite de acúmulo',step.condition.stackLimit,null,'number'):'') +
            (!simple&&step.condition.reapply!=='refresh'?control(path+'.condition.stackGroup','Grupo de acúmulo entre fontes',step.condition.stackGroup):''):'') ) +
            (['selected','eventTarget'].includes(step.recipient)?control(path+'.condition.redirectPercent','Transferir % do dano ao conjurador',step.condition.redirectPercent,null,'number'):'') +
            (step.operation==='condition'?control(path+'.condition.testBonusMode','Modificar um teste',step.condition.testBonus?'yes':'no',{no:'Não',yes:'Sim'}):'') +
            (step.operation==='condition'?control(path+'.condition.incomingAttackAdvantage','Ataques contra o afetado têm Vantagem',
                step.condition.incomingAttackAdvantage?'yes':'no',{no:'Não',yes:'Sim'}):'') +
            (step.condition.testBonus?control(path+'.condition.testBonus.test','Teste modificado',
                resolveTestKey(step.condition.testBonus.test),testChoices) +
                control(path+'.condition.testBonus.value','Bônus ou penalidade',step.condition.testBonus.value,null,'number'):'') +
            (step.operation==='condition'?group('Ações bloqueadas','<div class="mv-universal-checkboxes">'+Object.entries(actionBlocks).map(([key,label])=>
                '<label><input type="checkbox" data-path="'+path+'.condition.blocks" data-kind="checks" value="'+key+'" '+(step.condition.blocks?.includes(key)?'checked':'')+'>'+label+'</label>').join('')+
                button(path+'.condition.blocks','clear-blocks','Limpar seleção')+'</div>'):'') :
            (step.operation === 'damage' ? control(path + '.damageType', 'Tipo de dano', step.damageType, {...universalDamageTypes,...(Object.hasOwn(universalDamageTypes,step.damageType)?{}:{[step.damageType]:step.damageType})}) +
            control(path + '.damageOrigin', 'Origem do dano', step.damageOrigin ?? '', {'':'Padrão da categoria',...universalDamageOrigins}) +
            control(path+'.hits','Golpes',step.hits??1,null,'number')+(simple&&compact?'':
                control(path+'.separateDamage','Componente do golpe',step.separateDamage?'yes':'no',{no:'Agrupar se compatível',yes:'Golpe independente'})) +
                (['selected','area','bondTarget','routeTarget'].includes(step.recipient)?
                    control(path+'.opposedMode','Resolução de cada golpe',step.opposed?'opposed':'damage',{damage:'Dano direto',opposed:'Ataque contra defesa'}) +
                    (step.opposed?control(path+'.opposed.attack','Teste do atacante',step.opposed.attack) +
                        control(path+'.opposed.defenseWindow','Janela de defesa',step.opposed.defenseWindow??'',{'':'Automática no mapa',manual:'Fluxo manual'})+
                        control(path+'.opposed.delivery','Entrega do ataque',step.opposed.delivery??'',{'':'Não especificada',...attackDeliveries})+
                        control(path+'.opposed.mode','Perfil do ataque',step.opposed.mode??'',{'':'Sem perfil',...attackModes}) +
                        control(path+'.opposed.criticalThreshold','Dado mínimo para crítico',step.opposed.criticalThreshold??20,null,'number') +
                        control(path+'.opposed.advantageOption','Vantagem com reforço',step.opposed.advantageOption??'',{'':'Nenhum',...Object.fromEntries(Object.entries(options).filter(([id])=>id))}) +
                        control(path+'.opposed.defenseMode','Modo de defesa',step.opposed.native??(step.opposed.counterattack?'counterattack':'test'),
                            {test:'Teste contestado',counterattack:'Contra-ataque',esquiva:'Esquiva nativa',bloqueio:'Bloqueio nativo'}) +
                        (step.opposed.native==='bloqueio'?control(path+'.opposed.blockReduction','Redução em Bloqueio sem sucesso',step.opposed.blockReduction,null,'number'):
                            step.opposed.native==='esquiva'?'':control(path+'.opposed.defense','Teste do defensor',step.opposed.defense) +
                            control(path+'.opposed.tie','Empate',step.opposed.tie,{attacker:'Atacante vence',defender:'Defensor vence'})):''):'') :
                control(path + '.resource', 'Fluxo', step.resource, universalResources)) +
            control(path + '.value', simple ? 'Valor' : 'Valor ou fórmula', step.value, null, 'formula')+(simple?'<small class="mv-universal-help">Exemplos: 1d6, 2d8 + 3.</small>':formulaHelp));
    const periodic=['recover','spend','damage'].includes(step.operation)&&!(step.recipient==='area'&&activation.area?.persistence)&&!step.opposed&&(step.hits??1)===1
        ?control(path+'.periodicMode','Repetição',step.periodic?.kind??'',{'':'Uma vez',turns:'Periódico por turnos',scene:'Periódico até o fim da cena'})+
            (step.periodic?.kind==='turns'?control(path+'.periodic.amount','Duração em turnos',step.periodic.amount,null,'number'):''):'';
    const relations=resultControls(activation,step,path)+(['recover','spend','damage','modifier'].includes(step.operation)?numericResultControl(activation,step,path):'')+
        (simple ? '' : control(path + '.after', 'Depende de', step.after ?? '', otherSteps) +
                                control(path + '.requiresOption', 'Reforço exigido', step.requiresOption ?? '', options)) +
                                (['narrative','teleport','summon','test','contest','choice','disarm'].includes(step.operation)?'':control(path + '.test', 'Resistência', step.resistance?.test ?? '', tests)) +
                                (resistanceTest ? testSelect(resistancePath+'.name','Teste de resistência',resistanceTest.name)+
                                    control(resistancePath+'.dc',simple?'DT':'DT ou fórmula',resistanceTest.dc,null,simple?'number':'formula')+(simple?'':formulaHelp):'') +
                                (step.resistance ? ['success','failure'].map(outcome=>control(path + '.resistance.' + outcome,
                                    outcome === 'success' ? 'Se tiver sucesso' : 'Se falhar', step.resistance[outcome],
                                    ['condition','protection'].includes(step.operation) ? {full:'Aplicar efeito',none:'Sem efeito'} : universalOutcomes)).join('') : '') +
                                (simple?'':group('Condições de aplicação',requirements(path + '.when',step.when,true)));
    return collapsible ? collapse('Tipo e destinatário',basics,true)+collapse('Configuração do efeito',operation+periodic,true)+
        collapse('Dependências e resistências',relations) : basics+operation+periodic+relations;
}

export function renderAdvancedAbility(draft, {simple=false}={}) {
    return control('name', 'Nome do cadastro', draft.name) +
        list('activations', draft.activations, (p, activation, index) => {
            const settings=renderUniversalSettings(draft,index,{simple});
            const steps=list(p+'.steps',activation.steps,(path,step,position) => {
                const fields=renderUniversalStep(draft,index,position,{simple});
                if(activation.action==='passiva')return fields;
                return group(`${position+1}. ${esc(step.condition?.name??universalOperations[step.operation])}`,
                    fields+button(path,'duplicate','Duplicar')+button(path,'up','Subir')+button(path,'down','Descer'));
            },activation.action==='passiva'?'Adicionar modificador':'Adicionar efeito',activation.action==='passiva'?'modifier':'step');
            return group(activation.action==='passiva'?'Passiva contínua':'Ativação',settings+group('Efeitos',steps));
        }, simple ? '' : 'Adicionar ativação', 'activation') +
        (simple?'':button('activations','passive','Adicionar passiva'));
}

const id = prefix => prefix + '-' + crypto.randomUUID().slice(0,8);
const step = () => ({id:id('efeito'), operation:'recover', resource:'pv', value:1});
const modifier = () => ({id:id('efeito'),operation:'modifier',attribute:'forcanumero',value:0});
const constructors = {
    step, cost:()=>({resource:'pm', value:1}), test:()=>({id:id('teste'),name:'Vontade',dc:15}),
    option:()=>({id:id('reforco'),label:'Reforço',costs:[]}),
    requirement:()=>({stat:'pm',comparison:'gte',value:1}),
    activation:()=>({id:id('ativacao'),label:'Ativar',action:'livre',steps:[step()]}),
    modifier, alternative:()=>({id:id('alternativa'),label:'Alternativa'}),
    passive:()=>({id:id('passiva'),label:'Passiva',action:'passiva',steps:[modifier()]})
};

export function editAdvancedAbility(draft, element) {
    const path = (element.dataset.path ?? element.dataset.list).split('.');
    const key = path.pop();
    const parent = path.reduce((object, part)=>object[part], draft);
    if (element.dataset.listAction) {
        const action = element.dataset.listAction;
        if(action==='result-rule'){
            const activation=draft.activations[Number(path[1])];
            const rule={};resetResultRule(rule,earlierResults(activation,parent)[0],parent);
            (parent.resultsWhen??=[]).push(rule);
        }
        else if(action==='clear-blocks')delete parent.blocks;
        else if (action === 'remove') parent.splice(Number(key), 1);
        else if (action === 'duplicate') parent.splice(Number(key)+1,0,{...structuredClone(parent[key]),id:id('efeito')});
        else if (action === 'up' || action === 'down') {
            const index=Number(key),destination=index+(action==='up'?-1:1);
            if (destination>=0 && destination<parent.length) parent.splice(destination,0,...parent.splice(index,1));
        }
        else if(action==='bondCondition')(parent[key]??=[]).push({subject:'source',name:'Condição'});
        else (parent[key] ??= []).push(constructors[action]());
        return;
    }
    const chosen=element.value.trim();
    const value=key==='operation'&&chosen==='testModifier'?'modifier':chosen;
    if(key==='bondMode'){
        if(!value){delete parent.bond;return;}
        const spec={key:parent.bond?.key??'vinculo',operation:value};
        if(value==='create')spec.create={maximum:1,overflow:'replace',
            target:parent.trigger&&parent.trigger!=='manual'?'eventTarget':'selected',duration:{kind:'source',turns:1},voluntary:true};
        if(value==='weapon')spec.consume=true;
        parent.bond=spec;
        return;
    }
    if(path.at(-1)==='route'&&key==='weaponType'&&!value){delete parent.weaponType;return;}
    if(path.at(-1)==='opposed'&&['mode','defenseWindow','delivery'].includes(key)&&!value){delete parent[key];return;}
    if(path.includes('attackReaction')&&['delivery','mode','origin','weaponType','summary'].includes(key)&&!value){delete parent[key];return;}
    if(path.at(-1)==='attackFilter'){
        const activation=draft.activations[Number(path[1])];
        if(value)(activation.attackFilter??={})[key]=value;
        else if(activation.attackFilter){
            delete activation.attackFilter[key];
            if(!Object.keys(activation.attackFilter).length)delete activation.attackFilter;
        }
        return;
    }
    if(path.includes('bond')||path.includes('sharedUse')){
        if(key==='kind'&&path.at(-1)==='duration'&&value!=='untilEnd')parent.turns??=1;
        if(!value&&['weaponMode','event','mode','origin','range'].includes(key)){delete parent[key];return;}
    }
    if(element.dataset.kind==='toggle'){parent[key]=value==='true';return;}
    if(element.dataset.kind==='linkToggle'){
        if(value==='no')delete parent[key];
        else parent[key]=key==='concentration'?{test:'Vontade',dc:15,resource:'pv',percent:25}:
            key==='redirect'?{margin:5,defense:'bloqueio'}:
            key==='block'?{category:'skill',resource:'pm'}:key==='wounds'?{bypass:false}:key==='sharedUse'?{key:'usos',period:'rodada',limit:1}:
            key==='modifier'?{value:-2,target:'thirdParty'}:key==='route'?{distance:9,interval:3,reach:1.5,maxAttacks:3,distinct:true}:{};
        return;
    }
    if(element.dataset.kind==='linkChecks'){
        const selected=new Set(parent[key]??[]);
        if(element.checked)selected.add(value);
        else selected.delete(value);
        parent[key]=Array.from(selected);
        return;
    }
    if(path.at(-1)==='wounds'&&['damageType','damageOrigin'].includes(key)){
        if(value)parent[key]=value;
        else delete parent[key];
        return;
    }
    if(key==='test'&&path.at(-1)==='concentration'){parent.test=value;return;}
    if(key==='basis'){
        if(value==='percent')parent.basis=value;
        else delete parent.basis;
        return;
    }
    if(key==='actorUuid'&&path.at(-1)==='summon'){
        parent.actorUuid=value;
        parent.modelName=npcModels().find(actor=>actor.uuid===value)?.name??parent.modelName;
        return;
    }
    if(path.includes('resultsWhen')){
        const activation=draft.activations[Number(path[1])];
        const step=activation.steps[Number(path[3])];
        if(key==='step'||key==='field'){
            const previous=activation.steps.find(candidate=>candidate.id===(key==='step'?value:parent.step));
            resetResultRule(parent,previous,step,key==='field'?value:undefined);
        }else if(key==='value')parent.value=element.dataset.kind==='boolean'?value==='true':element.dataset.kind==='number'?(value?Number(value):null):value;
        else if(key==='hit'){
            if(value)parent.hit=Number(value);
            else delete parent.hit;
        }else parent[key]=value;
        return;
    }
    if(key==='valueFromResult'){
        parent.value=value||1;
        return;
    }
    if(key==='modifierScope'){
        if(value==='test'){parent.modifierScope='test';if(!resolveTestKey(parent.attribute))parent.attribute='forcanumero';}
        else{delete parent.modifierScope;if(!Object.hasOwn(universalAttributes,parent.attribute))parent.attribute='forcanumero';}
        return;
    }
    if(key==='separateDamage'){
        if(value==='yes')parent.separateDamage=true;
        else delete parent.separateDamage;
        return;
    }
    if(key==='periodicMode'){
        if(value)parent.periodic=value==='turns'?{kind:'turns',amount:2}:{kind:'scene'};
        else delete parent.periodic;
        return;
    }
    if(key==='defenseMode'){
        delete parent.counterattack;
        if(value==='test'||value==='counterattack'){
            delete parent.native;
            parent.defense??='Acrobacia';
            parent.tie??='defender';
            if(value==='counterattack')parent.counterattack=true;
        }else parent.native=value;
        if(value==='bloqueio')parent.blockReduction??=0;
        else delete parent.blockReduction;
        return;
    }
    if(key==='opposedMode'){
        if(value==='opposed'){delete parent.periodic;parent.opposed??={attack:'Físico',defense:'Acrobacia',tie:'defender'};}
        else delete parent.opposed;
        return;
    }
    if (key==='persistenceMode') {
        if(value==='persistent'){
            parent.persistence??={kind:'turns',amount:1,reentry:'renew'};
            parent.anchor??='source';
        }
        else delete parent.persistence;
        return;
    }
    if (key === 'usageLimit') {
        if (value) parent.usage = {limit:Number(value),recharge:parent.usage?.recharge??'nunca'};
        else delete parent.usage;
        return;
    }
    if (key === 'rule') {
        if(value==='bleeding'){
            parent.rule=value;
            parent.name='Sangrando';
            parent.reapply='refresh';
            delete parent.stackLimit;
            delete parent.stackGroup;
        } else if(value==='debilitated'){
            parent.rule=value;
            parent.name='Debilitado';
        } else delete parent.rule;
    } else if (key === 'testBonusMode') {
        if(value==='yes')parent.testBonus??={test:'resistencianumero',value:1};
        else {
            if(parent.reapply==='strongest')throw Error('Escolha outra regra de reaplicação antes de remover o modificador.');
            delete parent.testBonus;
        }
    } else if (key === 'test' && path.at(-1)!=='testBonus') {
        let testId=value;
        if(value==='__new'){
            const activation=draft.activations[Number(path[1])];
            const resistance=constructors.test();
            (activation.tests??=[]).push(resistance);
            testId=resistance.id;
        }
        if(testId) parent.resistance = {...parent.resistance, test:testId, success:parent.resistance?.success ?? (['condition','modifier','protection'].includes(parent.operation) ? 'none' : 'half'), failure:parent.resistance?.failure ?? 'full'};
        else delete parent.resistance;
    } else if (key === 'blocks') {
        const selected=element.dataset.kind==='checks'?[...element.closest('.mv-universal-checkboxes').querySelectorAll('input:checked')].map(input=>input.value):value?[value]:[];
        if (selected.length) parent.blocks = selected;
        else delete parent.blocks;
    } else if (key==='incomingAttackAdvantage') {
        if(value==='yes')parent[key]=true;
        else delete parent[key];
    } else if(key==='filterMode'){
        if(value==='separate'){parent.filtros={...(parent.tipoDano==='magico'?{origem:'magico'}:
            ['fisico','elemental'].includes(parent.tipoDano)?{familia:parent.tipoDano}:{tipo:exactDamageType(parent.tipoDano)})};delete parent.tipoDano;}
    } else if(path.at(-1)==='filtros'){
        if(key==='customType')parent.tipo=exactDamageType(value)||'outro';
        else if(value)parent[key]=value;
        else delete parent[key];
    } else if (element.dataset.kind === 'number') {
        if (!value && ['maxTargets','range','hits','redirectPercent','stackLimit','criticalThreshold'].includes(key)) delete parent[key];
        else parent[key] = value ? Number(value) : null;
    } else if (element.dataset.kind === 'formula') parent[key] = value && Number.isFinite(Number(value)) ? Number(value) : value;
    else if (!value && ['after','requiresOption','damageOrigin','advantageOption','stackGroup','effectName','forEachHit','limitOnce','applyTo'].includes(key)) delete parent[key];
    else parent[key] = value;
    if(key==='trigger'){
        if(value==='resourceThreshold')parent.threshold??={resource:'pv',comparison:'lte',value:1};
        else delete parent.threshold;
        if(!universalLifecycleTriggers.includes(value))delete parent.effectName;
        if(value!=='manual')parent.action='livre';
        else {delete parent.offer;delete parent.attackFilter;if(parent.bond)delete parent.bond.event;}
    }
    if (key === 'operation') {
        if(!['recover','spend','damage'].includes(value))delete parent.periodic;
        if(value!=='test')delete parent.check;
        if(value!=='choice'){delete parent.choices;delete parent.choiceSubject;delete parent.privateChoice;}
        if(value!=='summon'&&parent.summon!==undefined){
            delete parent.summon;
            parent.resource??='pv';
            parent.value??=1;
        }
        if(value!=='teleport'&&parent.distance!==undefined){
            delete parent.distance;
            delete parent.movementMode;
            parent.resource??='pv';
            parent.value??=1;
        }
        if(value!=='narrative'&&parent.instruction!==undefined){
            delete parent.instruction;
            parent.resource??='pv';
            parent.value??=1;
        }
        if (value === 'damage') {parent.resource='pv';parent.damageType='fisico';}
        else {delete parent.damageType;delete parent.damageOrigin;delete parent.hits;delete parent.opposed;delete parent.separateDamage;}
        const passive=draft.activations[Number(path[1])]?.action==='passiva';
        if(passive&&value!=='testModifier'&&chosen!=='testModifier')delete parent.when;
        if(value!=='modifier')delete parent.attribute;
        if(chosen==='testModifier')parent.modifierScope='test';
        else delete parent.modifierScope;
        if (['condition','modifier','protection'].includes(value)) {
            parent.condition = {name:'Condição',duration:{kind:'turns',amount:1},reapply:'refresh'};
            delete parent.resource;
            if(value==='modifier'){parent.attribute='forcanumero';parent.value=3;parent.condition.name='Modificador temporário';parent.condition.duration.amount=2;}
            else delete parent.value;
            if(value==='protection'){parent.condition.name='Proteção';parent.condition.protection={natureza:'resistencia',filtros:{},modo:'fixo',valor:2};}
            if(passive){
                if(value==='protection')parent.condition.duration={kind:'passive'};
                else delete parent.condition;
            }
            if (parent.resistance?.success === 'half') parent.resistance.success = 'none';
            if (parent.resistance?.failure === 'half') parent.resistance.failure = 'none';
        } else if (parent.condition) {
            delete parent.condition;
            parent.resource ??= 'pv';
            parent.value ??= 1;
        }
        if(['test','contest','choice'].includes(value)){
            delete parent.value;delete parent.resource;delete parent.resistance;
            if(value==='test')parent.check={name:'Vontade',dc:15};
            if(value==='contest'){
                parent.opposed={attack:'Força',defense:'Força',tie:'defender'};
                parent.recipient='selected';
                draft.activations[Number(path[1])].maxTargets??=1;
            }
            if(value==='choice')parent.choices=[{id:id('alternativa'),label:'Primeira alternativa'},{id:id('alternativa'),label:'Segunda alternativa'}];
        }
        if(['recover','spend','damage'].includes(value)){parent.resource??='pv';parent.value??=1;}
        if(value==='narrative'){
            parent.instruction='Descreva a decisão que o mestre deve tomar.';
            delete parent.value;
            delete parent.resource;
            delete parent.resistance;
        }
        if(value==='disarm'){parent.recipient='selected';delete parent.resource;delete parent.value;delete parent.resistance;draft.activations[Number(path[1])].maxTargets??=1;}
        if(value==='teleport'){
            parent.distance=9;
            delete parent.value;
            delete parent.resource;
            delete parent.resistance;
        }
        if(value==='summon'){
            const [npc]=npcModels();
            if(!npc)throw Error('Crie um NPC modelo editável antes de configurar a invocação.');
            parent.summon={actorUuid:npc.uuid,range:9,kind:'rounds',rounds:1};
            parent.recipient='self';
            delete parent.value;
            delete parent.resource;
            delete parent.resistance;
        }
    }
    if(key==='hits'&&Number(value)>1)delete parent.periodic;
    if (key === 'kind' && ['turns','turnEnd'].includes(value)) parent.amount ??= 1;
    if (key === 'kind' && value === 'rounds') {
        if(path.at(-1)==='summon')parent.rounds??=1;
        else parent.amount??=1;
    }
    if (key==='reapply'&&value!=='stack')delete parent.stackLimit;
    if (key==='reapply'&&value==='refresh')delete parent.stackGroup;
    if (key === 'kind' && value === 'scene') delete parent.amount;
    if (key === 'recipient' && value === 'selected') draft.activations[Number(path[1])].maxTargets ??= 1;
    if (key === 'recipient' && value === 'area') draft.activations[Number(path[1])].area ??= {type:'circle',size:3};
    if (path.at(-1)==='area' && key==='type') {
        if (value==='cone') parent.angle ??= 90;
        if (value==='ray') parent.width ??= 1.5;
        if (value!=='cone') delete parent.angle;
        if (value!=='ray') delete parent.width;
    }
}
