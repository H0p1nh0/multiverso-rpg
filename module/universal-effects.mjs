import {validActionMap} from './configurable-combat.mjs';
import {validateRouteConfig} from './route-config.mjs';
import {validateBondActivation,eventMatchesBond,bondOperations,attackModes} from './creature-bonds.mjs';
import {attackDeliveries,validateAttackReaction} from './attack-reaction-config.mjs';
import {checkResult,resultMatches,resultFields,resultComparisons,booleanResults,resultFormulaFields,fieldsForStep} from './universal-results.mjs';
import {evaluateArithmetic,prepareFormula} from './effect-formulas.mjs';
import {damageTypes,damageOrigins,validProtectionFilters,describeProtectionFilters} from './damage-profile.mjs';
import {availablePericias,resolveTestKey,testLabel} from './pericia-fields.mjs';

export const UNIVERSAL_SCOPE = 'multiverso-rpg';
export const UNIVERSAL_FLAG = 'universalAbility';
export const universalResources = Object.freeze({pv: 'Vida (PV)', pm: 'Mana (PM)', sta: 'Stamina (STA)', san: 'Sanidade (SAN)',extra:'Fluxo Extra'});
export const summonEndRules=Object.freeze({
    summonZeroPv:'PV da criatura zerados',sourceZeroPv:'PV do invocador zerados',
    summonUnconscious:'Criatura inconsciente',sourceUnconscious:'Invocador inconsciente',
    summonIncapacitated:'Criatura incapacitada',sourceIncapacitated:'Invocador incapacitado'
});
export const linkCategories=Object.freeze({skill:'Skill',tecnica:'Técnica',equipamento:'Equipamento',classe:'Classe',subclasse:'Subclasse',especie:'Espécie',vantagem:'Vantagem',desvantagem:'Desvantagem'});

function validateWoundTransfer(rule) {
    fields(rule,['bypass'],['damageType','damageOrigin'],'Transferência de ferimentos');
    if(typeof rule.bypass!=='boolean'||rule.damageType!==undefined&&!Object.hasOwn(damageTypes,rule.damageType)||
        rule.damageOrigin!==undefined&&!Object.hasOwn(damageOrigins,rule.damageOrigin))throw Error('Configure as proteções e o perfil de dano da transferência.');
}

export function summonPreviewName(summon) {
    return globalThis.game?.actors?.get(summon.actorUuid.split('.')[1])?.name??summon.modelName??'NPC modelo';
}

export const universalOperations = Object.freeze({recover: 'Recuperar', spend: 'Reduzir', damage: 'Causar dano', condition:'Aplicar condição', modifier:'Modificar atributo',test:'Rolar teste',contest:'Disputa de testes',choice:'Oferecer escolha',protection:'Aplicar proteção', narrative:'Decisão do mestre',teleport:'Teletransportar', summon:'Invocar criatura',disarm:'Desarmar equipamento'});
export const universalAttributes=Object.freeze({forcanumero:'Força',agilidadenumero:'Agilidade',resistencianumero:'Resistência',
    inteligencianumero:'Inteligência',carismanumero:'Carisma',percepcaonumero:'Percepção',deslocamentonumero:'Deslocamento',
    esquivabonus:'Esquiva',bloqueiobonus:'Bloqueio'});
export const universalTemporaryAttributes=Object.freeze({...universalAttributes,pv_max:'Vida máxima',pm_max:'Mana máxima',sta_max:'Stamina máxima',san_max:'Sanidade máxima',fluxoextramax:'Fluxo Extra máximo',...Object.fromEntries(availablePericias().map(({key,label})=>[key,label]))});
export const universalDamageTypes=damageTypes;
export const universalRecipients = Object.freeze({self: 'Próprio personagem', selected: 'Alvos marcados', area:'Alvos na área',eventTarget:'Alvo confirmado no evento',bondTarget:'Alvo original do vínculo',routeTarget:'Alvo no percurso'});
export const universalOutcomes = Object.freeze({full: 'Efeito completo', half: 'Metade', none: 'Sem efeito'});
export const universalDamageOrigins = Object.freeze({fisico:'Física',magico:'Mágica'});
export const universalComparisons = Object.freeze({gte:'no mínimo', lte:'no máximo'});
export const universalActions = Object.freeze({livre: 'Livre', acao: 'Padrão', movimento: 'Movimento', bonus: 'Bônus', completa: 'Completa', reacao:'Reação',passiva:'Passiva contínua'});
export const universalTriggers = Object.freeze({manual:'Manual',turnStart:'Início do próprio turno',
    habilidade_usada:'Uso de habilidade confirmado',ataque:'Ataque resolvido',esquiva:'Esquiva bem-sucedida',
    dano_causado:'Dano causado',dano_recebido:'Dano recebido',
    turnEnd:'Fim do próprio turno',roundStart:'Início da rodada',roundEnd:'Fim da rodada',
    equipar:'Equipamento colocado',desequipar:'Equipamento guardado',equipamento_usado:'Uso confirmado de equipamento',ultima_carga:'Última carga consumida',
    area_enter:'Entrada em área persistente',area_exit:'Saída de área persistente',
    resourceThreshold:'Ao cruzar limiar de Fluxo',beforeDying:'Antes de entrar em Morrendo',
    conditionGained:'Ao receber condição',conditionLost:'Ao perder condição',
    effectApplied:'Ao aplicar efeito ativo',effectEnded:'Ao encerrar efeito ativo',
    ataque_acertado:'Ataque confirmado',ataque_errado:'Erro confirmado',ataque_critico:'Crítico confirmado',inimigo_derrotado:'Derrota confirmada',reacao_usada:'Reação confirmada'});
export const universalTargetedTriggers=Object.freeze(['ataque','ataque_acertado','ataque_errado','ataque_critico','inimigo_derrotado','dano_causado','dano_recebido','area_enter','area_exit']);
export const universalLifecycleTriggers=Object.freeze(['conditionGained','conditionLost','effectApplied','effectEnded']);
export const universalRecharges = Object.freeze({nunca:'Sem recarga',manual:'Manual pelo mestre',turno:'Turno próprio',rodada:'Rodada',
    combate:'Combate',cena:'Cena',descanso_curto:'Descanso curto',descanso_longo:'Descanso longo',novo_dia:'Novo dia',
    ...Object.fromEntries(Object.entries(universalTriggers).filter(([event])=>!['manual','turnStart','resourceThreshold','beforeDying'].includes(event))
        .map(([event,label])=>['event:'+event,label]))});
const legacyFormulaAliases=Object.fromEntries([
    ...Object.keys(universalTemporaryAttributes).filter(key=>key.endsWith('numero')).flatMap(key=>[[key,key.slice(0,-6)],[key.slice(0,-6),key.slice(0,-6)]]),
    ...Object.keys(universalTemporaryAttributes).filter(key=>key.endsWith('_max')).map(key=>[key,key]),
    ['fluxoextraatual','extra'],['fluxoextramax','extra_max'],['pv_atual','pv'],['pm_atual','pm'],['sta_atual','sta'],['san_atual','san'],
    ['nivel','nivelpersonagem'],['nivelpersonagem','nivelpersonagem'],['nivelskill','nivelhabilidade'],['niveltecnica','nivelhabilidade'],['nivelhabilidade','nivelhabilidade']
]);
const variableNames = new Set(['forca', 'agilidade', 'resistencia', 'inteligencia', 'carisma', 'percepcao',
    'deslocamentonumero', ...Object.keys(universalResources), ...Object.keys(universalResources).map(key => key + '_max'),...Object.values(legacyFormulaAliases)]);
const contextualNames = new Set(['alvos','resistencia_total','dano_evento']);
const identifier = /^[a-z][a-z0-9_-]{0,63}$/i;
const formulaPattern = /^(?:\s|\d|[.,+*/()-]|@[a-z][a-z0-9_]*(?:\[[a-z][a-z0-9_-]{0,63}\])?|d(?=\d))+$/i;
const legacyWord=/(@?)([a-z_][a-z_0-9]*)/gi;
const legacyNames=new Set([...Object.keys(legacyFormulaAliases),...variableNames]);
function normalizeFormula(value){
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(legacyWord,(word,prefix,name,offset,input)=>{
        if((prefix&&input[offset+word.length]==='[')||input.lastIndexOf('[',offset)>input.lastIndexOf(']',offset))return word;
        const key=name.toLowerCase();
        return legacyNames.has(key)?'@'+(legacyFormulaAliases[key]??key):word;
    });
}
const formulaToken = /@([a-z][a-z0-9_]*)(?:\[([a-z][a-z0-9_-]{0,63})\])?/gi;

export function universalAbilityOf(item) {
    return item?.getFlag?.(UNIVERSAL_SCOPE, UNIVERSAL_FLAG);
}

export function hasUniversalManualActivation(item) {
    const data=universalAbilityOf(item);
    if(!data)return false;
    try{return compileUniversalAbility(data).activations.some(entry=>entry.action!=='passiva'&&!entry.attackReaction&&(!entry.trigger||entry.trigger==='manual'));}
    catch{return false;}
}

function object(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fields(value, required, optional, path) {
    if (!object(value)) throw Error(`${path}: esperado um objeto.`);
    for (const key of required) if (!Object.hasOwn(value, key)) throw Error(`${path}: campo obrigatório ${key}.`);
    for (const key of Object.keys(value)) if (![...required, ...optional].includes(key)) throw Error(`${path}: campo desconhecido ${key}.`);
}

function requireId(id, path, seen) {
    if (typeof id !== 'string' || !identifier.test(id) || seen.has(id)) throw Error(`${path}: ID inválido ou repetido.`);
    seen.add(id);
}

function requireText(value, path) {
    if (typeof value !== 'string' || !value.trim() || value.length > 240) throw Error(`${path}: informe um nome de até 240 caracteres.`);
}

function validateFormula(value, path, context = null) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return;
    if(typeof value==='string')value=normalizeFormula(value);
    if (typeof value !== 'string' || value.length > 200 || !formulaPattern.test(value.replace(/\b(?:floor|ceil|round|abs|min|max)(?=\()/gi,''))) throw Error(`${path}: fórmula inválida.`);
    const substituted = value.replace(/\s+/g, '').replace(formulaToken, (token, key, reference) => {
        if (!(reference ? (['etapa','reforco'].includes(key)||Object.hasOwn(resultFormulaFields,key)) && context?.[key].has(reference) :
            variableNames.has(key) || context?.variables.has(key)))
            throw Error(`${path}: variável ou referência indisponível ${token}.`);
        return '1';
    }).replace(/(\d*)d(\d+)/gi, (_, count, faces) => {
        if (Number(count || 1) < 1 || Number(count || 1) > 100 || Number(faces) < 2 || Number(faces) > 1000) throw Error(`${path}: dados fora dos limites.`);
        return '1';
    });
    if (!Number.isFinite(evaluateArithmetic(prepareFormula(substituted,{},null)))) throw Error(`${path}: fórmula inválida.`);
}

function validateCosts(costs) {
    if (!Array.isArray(costs)) throw Error('Custos devem ser uma lista.');
    for (const cost of costs) {
        fields(cost, ['resource', 'value'], [], 'Custo');
        if (!Object.hasOwn(universalResources, cost.resource) || !Number.isSafeInteger(cost.value) || cost.value < 1) throw Error('Custo deve ter um Fluxo válido e valor inteiro positivo.');
    }
}

function validateRequirements(requirements, scoped = false) {
    if (!Array.isArray(requirements)) throw Error('Pré-requisitos devem ser uma lista.');
    for (const requirement of requirements) {
        fields(requirement,['stat','comparison','value'],scoped?['subject']:[],'Pré-requisito');
        if (!(Object.hasOwn(universalResources, requirement.stat) || Object.hasOwn(universalAttributes, requirement.stat)) ||
            !Object.hasOwn(universalComparisons, requirement.comparison) || !Number.isFinite(requirement.value) ||
            (requirement.subject!==undefined && !['source','recipient'].includes(requirement.subject)))
            throw Error('Pré-requisito exige um Fluxo ou atributo, uma comparação e um valor numérico.');
    }
}

export function compileUniversalAbility(data) {
    fields(data, ['schemaVersion', 'name', 'activations'], [], 'Habilidade');
    if (data.schemaVersion !== 1) throw Error('Versão do esquema incompatível.');
    requireText(data.name, 'Habilidade');
    if (!Array.isArray(data.activations) || !data.activations.length) throw Error('Adicione pelo menos uma ativação.');
    const activations = new Set();
    const advanced = [];
    const plans = data.activations.map(activation => {
        fields(activation, ['id', 'label', 'action', 'steps'], ['costs', 'options', 'maxTargets', 'tests', 'area', 'range','usage','trigger','requirements','threshold','effectName','bond','sharedUse','offer','attackFilter','route','attackReaction','ownEffect','narrative','durationText','autoGroup','survival'], 'Ativação');
        requireId(activation.id, 'Ativação', activations);
        requireText(activation.label, 'Ativação');
        if (!Object.hasOwn(universalActions, activation.action)) throw Error('Tipo de ação indisponível no cadastro experimental.');
        validateAttackReaction(activation);
        if(activation.narrative!==undefined&&(activation.narrative!==true||activation.bond||activation.attackReaction||
            !activation.steps?.length&&(activation.action==='passiva'||activation.trigger&&activation.trigger!=='manual')))
            throw Error('Uso narrativo exige uma ativação manual.');
        if(activation.durationText!==undefined&&activation.durationText!=='')requireText(activation.durationText,'Duração declarada');
        if(activation.autoGroup!==undefined&&(typeof activation.autoGroup!=='string'||!identifier.test(activation.autoGroup)||
            !activation.requirements?.length||activation.attackReaction||activation.action==='passiva'||activation.trigger&&activation.trigger!=='manual'))
            throw Error('Uma modalidade automática exige um grupo e pré-requisitos de uso manual.');
        if(activation.ownEffect!==undefined){
            fields(activation.ownEffect,['step','present'],[],'Condição da própria habilidade');
            if(!identifier.test(activation.ownEffect.step)||typeof activation.ownEffect.present!=='boolean')throw Error('Informe a etapa e se seu efeito deve estar ativo.');
        }
        if (activation.usage !== undefined) {
            fields(activation.usage,['limit','recharge'],[],'Limite de usos');
            if (!Number.isSafeInteger(activation.usage.limit)||activation.usage.limit<1||activation.usage.limit>1000000||
                !Object.hasOwn(universalRecharges,activation.usage.recharge)) throw Error('Configure um limite de usos inteiro e uma recarga válida.');
        }
        if (activation.trigger !== undefined && !Object.hasOwn(universalTriggers,activation.trigger)) throw Error('Gatilho inválido.');
        if(activation.trigger==='beforeDying'){
            fields(activation.survival,['recoverPercent'],['drain'],'Sobrevivência');
            const {recoverPercent,drain=[]}=activation.survival;
            if(!Number.isSafeInteger(recoverPercent)||recoverPercent<1||recoverPercent>100||
                !Array.isArray(drain)||new Set(drain).size!==drain.length||
                drain.some(resource=>resource==='pv'||!Object.hasOwn(universalResources,resource)))
                throw Error('Configure uma recuperação percentual de PV e Fluxos distintos a zerar.');
            const allowed=['id','label','action','steps','costs','usage','trigger','survival'];
            if(Object.keys(activation).some(key=>!allowed.includes(key))||
                activation.costs?.length||activation.usage?.limit!==1||activation.usage?.recharge!=='combate'||
                activation.steps?.length!==1)throw Error('A prevenção de Morrendo exige um uso por combate, sem custo e com uma condição própria.');
            const [step]=activation.steps;
            if(step?.operation!=='condition'||Object.keys(step).some(key=>!['id','operation','condition'].includes(key))||
                step.condition?.duration?.kind!=='combat'||step.condition.reapply!=='replace'||
                Object.keys(step.condition).some(key=>!['name','duration','reapply','attributeFactors','resourceDamageMaximum'].includes(key)))
                throw Error('Configure uma condição própria, substituível e com duração até o fim do combate.');
        }else if(activation.survival!==undefined)throw Error('A regra de sobrevivência exige o gatilho antes de entrar em Morrendo.');
        if(activation.trigger==='resourceThreshold'){
            fields(activation.threshold,['resource','comparison','value'],['basis'],'Limiar de Fluxo');
            const {resource,comparison,value,basis}=activation.threshold;
            if(basis!==undefined&&(basis!=='percent'||value>100))throw Error('Limiar percentual inválido.');
            if(!Object.hasOwn(universalResources,resource)||!Object.hasOwn(universalComparisons,comparison)||!Number.isFinite(value)||value<0)
                throw Error('Configure um Fluxo, um sentido de cruzamento e um valor de limiar válido.');
        }else if(activation.threshold!==undefined)throw Error('O limiar requer o gatilho de Fluxo.');
        if(activation.effectName!==undefined){
            if(!universalLifecycleTriggers.includes(activation.trigger))throw Error('O filtro por nome requer um gatilho de ciclo de efeito.');
            requireText(activation.effectName,'Nome do efeito observado');
        }
        const requirements = Object.hasOwn(activation,'requirements') ? activation.requirements : [];
        validateRequirements(requirements);
        if(requirements.length) advanced.push(`${activation.label}: pré-requisitos`);
        validateBondActivation(activation);
        if(activation.route){validateRouteConfig(activation.route);if(activation.action==='passiva'||activation.trigger&&activation.trigger!=='manual')throw Error('O percurso exige uma ativação manual.');}
        if (!Array.isArray(activation.steps) || !activation.steps.length&&!activation.bond&&!activation.attackReaction&&!activation.narrative) throw Error('Adicione pelo menos um efeito à ativação.');
        validateCosts(Object.hasOwn(activation, 'costs') ? activation.costs : []);
        const optionIds = new Set();
        const options = Object.hasOwn(activation, 'options') ? activation.options : [];
        if (!Array.isArray(options)) throw Error('Reforços devem ser uma lista.');
        if (options.length) advanced.push(`${activation.label}: reforços opcionais`);
        for (const option of options) {
            fields(option, ['id', 'label', 'costs'], [], 'Reforço');
            requireId(option.id, 'Reforço', optionIds);
            requireText(option.label, 'Reforço');
            validateCosts(option.costs);
        }

        if (activation.maxTargets !== undefined && (!Number.isSafeInteger(activation.maxTargets) || activation.maxTargets < 1 || activation.maxTargets > 25)) throw Error('Informe um limite de 1 a 25 alvos.');
        if (activation.range !== undefined && (!Number.isFinite(activation.range) || activation.range <= 0)) throw Error('Informe um alcance positivo em metros.');
        if (activation.area !== undefined) {
            const area = activation.area;
            fields(area,['type','size'],['angle','width','persistence','anchor'],'Área');
            if (!['circle','cone','ray'].includes(area.type) || !Number.isFinite(area.size) || area.size <= 0) throw Error('Área inválida.');
            if(area.anchor!==undefined&&!['source','point'].includes(area.anchor))throw Error('Centro da área inválido.');
            if (area.type === 'cone' && (!Number.isFinite(area.angle) || area.angle <= 0 || area.angle > 180)) throw Error('Informe uma abertura de cone entre 0 e 180 graus.');
            if (area.type === 'ray' && (!Number.isFinite(area.width) || area.width <= 0)) throw Error('Informe uma largura positiva para a linha.');
            if (area.persistence !== undefined) {
                const p=area.persistence;
                fields(p,['kind','reentry'],['amount','maintenance'],'Aura');
                if (!['turns','rounds','sustained'].includes(p.kind) || !['once','renew'].includes(p.reentry) ||
                    (p.kind!=='sustained'&&(!Number.isSafeInteger(p.amount)||p.amount<1))) throw Error('Duração ou reentrada da aura inválida.');
                const maintenance=Object.hasOwn(p,'maintenance')?p.maintenance:[];
                validateCosts(maintenance);
                if (p.kind==='sustained'&&!maintenance.length) throw Error('Configure o custo para sustentar a aura.');
            }
        }
        const tests = Object.hasOwn(activation, 'tests') ? activation.tests : [];
        if (!Array.isArray(tests)) throw Error('Resistências devem ser uma lista.');
        const testIds = new Set();
        for (const test of tests) {
            fields(test, ['id', 'name', 'dc'], [], 'Resistência');
            requireId(test.id, 'Resistência', testIds);
            requireText(test.name, 'Resistência');
            validateFormula(test.dc, test.id);
            if (typeof test.dc === 'string') advanced.push(`${test.name}: DT dinâmica`);
            if (typeof test.dc === 'string' && /d\d/i.test(test.dc)) throw Error('A DT aceita fórmula sem dados.');
        }
        const ids = new Set();
        for (const step of activation.steps) {
            fields(step, ['id', 'operation'], ['resource', 'value', 'after', 'requiresOption', 'recipient', 'damageType', 'damageOrigin','resistance', 'condition','attribute','instruction','hits','distance','movementMode','opposed','summon','when','periodic','separateDamage','modifierScope','check','choices','choiceSubject','resultsWhen','forEachHit','limitOnce','applyTo','privateChoice','requiredDecision'], 'Efeito');
            if(step.privateChoice!==undefined&&(step.operation!=='choice'||typeof step.privateChoice!=='boolean'))throw Error('A configuração privada exige uma etapa de escolha.');
            if(step.applyTo!==undefined&&(step.applyTo!=='source'||step.operation!=='condition'||step.recipient!=='routeTarget'))throw Error('A aplicação na fonte exige condição derivada de um alvo do percurso.');
            if (step.when !== undefined) {
                validateRequirements(step.when,true);
                if (step.when.length) advanced.push(`${step.id}: condições de aplicação`);
            }
            requireId(step.id, 'Efeito', ids);
            if(step.resultsWhen!==undefined){
                if(!Array.isArray(step.resultsWhen)||step.resultsWhen.length>12)throw Error('Configure até 12 condições de resultados.');
                for(const rule of step.resultsWhen){
                    fields(rule,['step','field','comparison','value'],['hit','scope'],'Condição de resultado');
                    if(typeof rule.step!=='string'||!Object.hasOwn(resultFields,rule.field)||!Object.hasOwn(resultComparisons,rule.comparison)||
                        (rule.scope!==undefined&&!['recipient','source'].includes(rule.scope))||
                        (rule.hit!==undefined&&(!Number.isInteger(rule.hit)||rule.hit<1||rule.hit>12))||
                        (booleanResults.has(rule.field)?typeof rule.value!=='boolean'||rule.comparison!=='eq':
                            rule.field==='choice'?typeof rule.value!=='string'||rule.comparison!=='eq':!Number.isFinite(rule.value)))
                        throw Error('Configure o resultado, a comparação e o valor correspondente.');
                }
            }
            if(step.limitOnce!==undefined&&(!identifier.test(step.limitOnce)||typeof step.limitOnce!=='string'))throw Error('Informe um identificador para o limite por ativação.');
            if(['test','contest','choice'].includes(step.operation)&&(step.resource!==undefined||step.value!==undefined||step.condition!==undefined))throw Error('Etapa de resolução não recebe Fluxo, valor nem condição diretamente.');
            if(step.forEachHit!==undefined&&typeof step.forEachHit!=='string')throw Error('Selecione o ataque repetido.');
            if(step.operation!=='test'&&step.check!==undefined)throw Error('O teste independente exige a operação Rolar teste.');
            if(step.operation!=='choice'&&(step.choices!==undefined||step.choiceSubject!==undefined))throw Error('As alternativas exigem a operação Oferecer escolha.');
            if(step.periodic!==undefined){
                fields(step.periodic,['kind'],['amount'],'Repetição');
                if(!['recover','spend','damage'].includes(step.operation)||!['turns','scene'].includes(step.periodic.kind)||
                    step.opposed||(step.hits??1)>1||activation.area?.persistence&&step.recipient==='area'||
                    step.periodic.kind==='turns'&&(!Number.isSafeInteger(step.periodic.amount)||step.periodic.amount<2))
                    throw Error('O efeito periódico exige dano, recuperação ou redução simples e dura pelo menos dois turnos ou até o fim da cena.');
            }
            if (!Object.hasOwn(universalOperations, step.operation)) throw Error(`Efeito ${step.id}: operação inválida.`);
            if(step.modifierScope!==undefined&&(step.operation!=='modifier'||step.modifierScope!=='test'||!resolveTestKey(step.attribute)))
                throw Error('Escolha um teste válido para o modificador.');
            if (step.operation === 'modifier'&&activation.action==='passiva') {
                if (!(step.modifierScope==='test'||Object.hasOwn(universalAttributes,step.attribute)) || !Number.isFinite(step.value) || activation.action!=='passiva' ||
                    (step.recipient??'self')!=='self'||step.after||step.requiresOption||step.resistance) throw Error('Modificador contínuo exige passiva própria e valor fixo.');
            } else if(step.operation==='test'){
                fields(step.check,['name','dc'],['subject'],'Teste independente');
                if(!resolveTestKey(step.check.name)||step.resistance||step.check.subject!==undefined&&!['source','recipient'].includes(step.check.subject))
                    throw Error('Escolha um teste e quem vai rolar.');
                if(step.check.dc!=='gm')validateFormula(step.check.dc,step.id);
                if(typeof step.check.dc==='string'&&/d\d/i.test(step.check.dc))throw Error('A DT aceita fórmula sem dados.');
            } else if(step.operation==='contest'){
                fields(step.opposed,['attack','defense','tie'],[],'Disputa de testes');
                if(!resolveTestKey(step.opposed.attack)||!resolveTestKey(step.opposed.defense)||!['attacker','defender'].includes(step.opposed.tie)||
                    !['selected','area','bondTarget','routeTarget'].includes(step.recipient)||step.resistance)
                    throw Error('Escolha os testes da disputa, o empate e um alvo externo.');
            } else if(step.operation==='choice'){
                if(step.resistance||step.choiceSubject!==undefined&&!['source','recipient'].includes(step.choiceSubject)||
                    !Array.isArray(step.choices)||step.choices.length<2||step.choices.length>8)throw Error('Cadastre de duas a oito alternativas para a escolha.');
                const alternatives=new Set();
                for(const option of step.choices){
                    fields(option,['id','label'],[],'Alternativa');
                    requireId(option.id,'Alternativa',alternatives);
                    requireText(option.label,'Alternativa');
                }
            } else if(step.operation==='summon'){
                fields(step.summon,['actorUuid','range','kind'],['rounds','maintenance','concentration','modelName','link'],'Invocação');
                const summon=step.summon;
                if(!/^Actor\.[a-z0-9]+$/i.test(summon.actorUuid)||!Number.isFinite(summon.range)||summon.range<=0||
                    !['rounds','sustained','untilEnd'].includes(summon.kind)||(step.recipient??'self')!=='self'||step.resistance)
                    throw Error('Configure um NPC, alcance positivo e uma duração válida na invocação própria.');
                if(summon.modelName!==undefined&&(typeof summon.modelName!=='string'||!summon.modelName.trim()||summon.modelName.length>120))throw Error('Nome do NPC inválido.');
                if(summon.link!==undefined){
                    const link=summon.link;
                    fields(link,[],['sharedActions','endOn','concentration','block','wounds','persistScene','persistCombat','maskSignature'],'Vínculo');
                    for(const key of ['persistScene','persistCombat','maskSignature'])
                        if(link[key]!==undefined&&typeof link[key]!=='boolean')throw Error('Opção de vínculo inválida.');
                    if(link.sharedActions!==undefined&&(!Array.isArray(link.sharedActions)||new Set(link.sharedActions).size!==link.sharedActions.length||
                        link.sharedActions.some(action=>!['acao','movimento','bonus','reacao'].includes(action))))throw Error('Categorias de ações compartilhadas inválidas.');
                    if(link.endOn!==undefined&&(!Array.isArray(link.endOn)||new Set(link.endOn).size!==link.endOn.length||
                        link.endOn.some(rule=>!Object.hasOwn(summonEndRules,rule))))throw Error('Condição de término inválida.');
                    if(link.concentration!==undefined){
                        const rule=link.concentration;
                        fields(rule,['test','dc','resource','percent'],[],'Concentração');
                        if(!resolveTestKey(rule.test)||!Object.hasOwn(universalResources,rule.resource)||
                            !Number.isInteger(rule.dc)||rule.dc<1||rule.dc>100||
                            !Number.isFinite(rule.percent)||rule.percent<0||rule.percent>100)throw Error('Teste de concentração inválido.');
                    }
                    if(link.block!==undefined){
                        const block=link.block;
                        fields(block,['category','resource'],[],'Bloqueio durante vínculo');
                        if(!Object.hasOwn(linkCategories,block.category)||!Object.hasOwn(universalResources,block.resource))throw Error('Bloqueio de habilidade inválido.');
                    }
                    if(link.wounds!==undefined)validateWoundTransfer(link.wounds);
                }
                const costs=Object.hasOwn(summon,'maintenance')?summon.maintenance:[];
                validateCosts(costs);
                if(summon.kind==='rounds'&&(!Number.isSafeInteger(summon.rounds)||summon.rounds<1))throw Error('Informe a quantidade de rodadas.');
                if(summon.kind==='sustained'&&!costs.length)throw Error('A invocação sustentada precisa de custos.');
                if(summon.concentration!==undefined&&!['multiple','always'].includes(summon.concentration))throw Error('Modo de concentração inválido.');
            } else if(step.operation==='disarm'){
                if(!['selected','routeTarget','bondTarget'].includes(step.recipient)||step.resistance)throw Error('Desarmar requer um destinatário externo e nenhuma resistência direta.');
            } else if(step.operation==='teleport'){
                if(step.movementMode!==undefined&&!['teleport','safeWalk'].includes(step.movementMode))throw Error('Modo de deslocamento inválido.');
                const limit=typeof step.distance==='string'&&!/d\d/i.test(step.distance);
                if(limit)validateFormula(step.distance,'Distância');
                if((!limit&&(!Number.isFinite(step.distance)||step.distance<=0))||step.resistance||
                    !['self','selected','routeTarget'].includes(step.recipient??'self'))throw Error('Teletransporte exige alcance positivo e alvo próprio ou marcado, sem resistência.');
            } else if (step.operation === 'narrative') {
                requireText(step.instruction,'Instrução ao mestre');
                if(step.resistance)throw Error('A decisão narrativa usa a resposta do mestre.');
            } else if (['condition','modifier','protection'].includes(step.operation)) {
                if(step.operation==='modifier'&&(!Object.hasOwn(universalTemporaryAttributes,step.attribute)||
                    step.resource!==undefined||!(Number.isFinite(step.value)||typeof step.value==='string')))
                    throw Error('Selecione o atributo ou valor derivado e informe um bônus ou penalidade.');
                fields(step.condition, ['name','duration','reapply'], ['blocks','maintenance','redirectPercent','stackLimit','stackGroup','testBonus','incomingAttackAdvantage','rule','protection','wounds','abilityActionMap','resourceDamageMaximum','attributeFactors'], 'Condição');
                requireText(step.condition.name, 'Efeito mantido');
                if(step.operation==='protection'){
                    const protection=step.condition.protection;
                    fields(protection,['natureza','modo','valor'],['tipoDano','filtros'],'Proteção');
                    const validType=Object.hasOwn(protection,'filtros')? !Object.hasOwn(protection,'tipoDano')&&validProtectionFilters(protection.filtros) :
                        (Object.hasOwn(universalDamageTypes,protection.tipoDano)&&protection.tipoDano!=='outro')||protection.tipoDano==='magico';
                    if(!validType||!['resistencia','vulnerabilidade','imunidade'].includes(protection.natureza)||
                        !['fixo','percentual'].includes(protection.modo)||!Number.isFinite(protection.valor)||protection.valor<0||
                        protection.natureza==='resistencia'&&(protection.valor<=0||protection.modo==='percentual'&&protection.valor>100))
                        throw Error('Escolha o tipo de dano e uma proteção válida. A redução percentual vai de 1 a 100.');
                }else if(step.condition.protection)throw Error('Cadastre esta regra na operação Aplicar proteção.');
                if(step.condition.abilityActionMap!==undefined&&!validActionMap(step.condition.abilityActionMap))throw Error('Conversão de ações inválida.');
                if(step.condition.resourceDamageMaximum!==undefined&&step.condition.resourceDamageMaximum!==true)throw Error('Patamar máximo de defesa inválido.');
                if(step.condition.attributeFactors!==undefined){
                    const factors=step.condition.attributeFactors;
                    if(step.operation!=='condition'||!factors||typeof factors!=='object'||Array.isArray(factors)||
                        Object.keys(factors).length<1||Object.keys(factors).length>5||Object.entries(factors).some(([key,factor])=>
                            !Object.hasOwn(universalTemporaryAttributes,key)||key.endsWith('_max')||key==='fluxoextramax'||
                            !Number.isFinite(factor)||factor<0||factor>5))
                        throw Error('Multiplicadores de atributos inválidos.');
                }
                const duration = step.condition.duration;
                fields(duration,['kind'],['amount'],'Duração');
                const passiveProtection=step.operation==='protection'&&activation.action==='passiva';
                if(passiveProtection&&(duration.kind!=='passive'||(step.recipient??'self')!=='self'||step.after||step.requiresOption||step.resistance||
                    duration.amount!==undefined||step.condition.reapply!=='refresh'||Object.keys(step.condition).some(key=>!['name','duration','reapply','protection'].includes(key))))
                    throw Error('Proteção passiva exige duração Passiva e aplicação própria, sem resistência ou efeitos adicionais.');
                if (!(passiveProtection||['turns','turnEnd','rounds','scene','sustained','manual','combat','turnsOrManual'].includes(duration.kind)) ||
                    (['turns','turnEnd','rounds','combat','turnsOrManual'].includes(duration.kind) && typeof duration.amount!=='string' && (!Number.isSafeInteger(duration.amount) || duration.amount < 1))) throw Error('Duração de condição inválida.');
                if(typeof duration.amount==='string')validateFormula(duration.amount,'Duração');
                const maintenance=Object.hasOwn(step.condition,'maintenance')?step.condition.maintenance:[];
                validateCosts(maintenance);
                if (maintenance.length && ((step.recipient??'self')!=='self'||!['turns','sustained'].includes(duration.kind))) throw Error('A manutenção atual exige condição própria com duração em turnos ou sustentada.');
                if (duration.kind==='sustained'&&!maintenance.length) throw Error('Adicione um custo de manutenção antes de escolher Sustentada.');
                if (!['stack','refresh','ignore','replace','strongest'].includes(step.condition.reapply)) throw Error('Regra de reaplicação inválida.');
                if(step.condition.reapply==='strongest'&&(step.operation==='protection'||(!step.condition.testBonus&&step.operation!=='modifier')))throw Error('Manter o mais forte exige um modificador numérico de teste.');
                if(step.condition.rule!==undefined&&!['bleeding','debilitated'].includes(step.condition.rule))throw Error('Regra do livro inválida.');
                if(step.condition.rule==='bleeding'&&(step.condition.reapply!=='refresh'||step.condition.stackGroup))
                    throw Error('Sangrando usa sua própria progressão para Hemorragia.');
                if(step.condition.stackLimit!==undefined&&(step.condition.reapply!=='stack'||!Number.isSafeInteger(step.condition.stackLimit)||
                    step.condition.stackLimit<1||step.condition.stackLimit>25)) throw Error('O limite de acúmulo deve ser de 1 a 25.');
                if(step.condition.stackGroup!==undefined){
                    requireText(step.condition.stackGroup,'Grupo de acúmulo');
                    if(step.condition.reapply==='refresh')throw Error('A renovação de duração exige a mesma fonte.');
                    advanced.push(`${step.id}: acúmulo entre fontes`);
                }
                if (step.condition.blocks !== undefined && (!Array.isArray(step.condition.blocks) ||
                    step.condition.blocks.some(action=>action!=='todas'&&action!=='reacao'&&!Object.hasOwn(universalActions,action)))) throw Error('Bloqueio de ações inválido.');
                if (step.operation!=='modifier'&&step.resistance && [step.resistance.success,step.resistance.failure].includes('half')) throw Error('Condições exigem resultado inteiro ou sem efeito.');
                if ((step.condition.blocks?.length ?? 0) > 1) advanced.push(`${step.id}: bloqueios combinados`);
                if(step.condition.incomingAttackAdvantage!==undefined&&typeof step.condition.incomingAttackAdvantage!=='boolean')
                    throw Error('Informe se ataques contra o afetado têm Vantagem.');
                if(step.condition.testBonus!==undefined){
                    fields(step.condition.testBonus,['test','value'],[],'Bônus de teste');
                    const {test,value}=step.condition.testBonus;
                    if(!resolveTestKey(test)||!Number.isSafeInteger(value)||!value||Math.abs(value)>1000)
                        throw Error('Selecione um teste e configure um modificador inteiro diferente de zero.');
                }
                if(step.condition.wounds!==undefined){
                    if(passiveProtection||step.recipient==='area'&&activation.area?.persistence)
                        throw Error('O vínculo de ferimentos requer um efeito com duração própria.');
                    validateWoundTransfer(step.condition.wounds);
                }
                if(step.condition.redirectPercent!==undefined&&
                    (!Number.isSafeInteger(step.condition.redirectPercent)||step.condition.redirectPercent<1||step.condition.redirectPercent>100||
                    !['selected','eventTarget'].includes(step.recipient))) throw Error('O redirecionamento exige um alvo externo e entre 1% e 100%.');
            } else {
                if (step.condition !== undefined || !Object.hasOwn(universalResources, step.resource)) throw Error('Selecione um Fluxo para o efeito.');
                if(typeof step.value!=='string')validateFormula(step.value, step.id);
            }
            if (step.recipient !== undefined && !Object.hasOwn(universalRecipients, step.recipient)) throw Error(`${step.id}: destinatário inválido.`);
            if(step.separateDamage!==undefined&&(step.operation!=='damage'||typeof step.separateDamage!=='boolean'))
                throw Error('A opção de golpe separado só se aplica a dano.');
            if (step.operation === 'damage') {
                if (step.resource !== 'pv') throw Error(`${step.id}: dano deve afetar PV.`);
                requireText(step.damageType, 'Tipo de dano');
                if(step.damageOrigin!==undefined&&!Object.hasOwn(universalDamageOrigins,step.damageOrigin))throw Error('Origem de dano inválida.');
                if(step.hits!==undefined&&(!Number.isSafeInteger(step.hits)||step.hits<1||step.hits>12))throw Error('Configure entre 1 e 12 golpes.');
                if(step.opposed!==undefined){
                    fields(step.opposed,['attack'],['defense','tie','native','blockReduction','advantageOption','counterattack','criticalThreshold','mode','defenseWindow','delivery'],'Ataque contestado');
                    if(step.opposed.delivery!==undefined&&(!Object.hasOwn(attackDeliveries,step.opposed.delivery)||
                        step.opposed.delivery==='projectile'&&(step.opposed.mode!=='ranged'||step.recipient==='area'||step.periodic)))
                        throw Error('Um projétil exige ataque à distância contra a criatura.');
                    if(step.opposed.defenseWindow!==undefined&&step.opposed.defenseWindow!=='manual')throw Error('Janela de defesa inválida.');
                    if(step.opposed.mode!==undefined&&!Object.hasOwn(attackModes,step.opposed.mode))throw Error('Perfil do ataque contestado inválido.');
                    if(step.opposed.counterattack!==undefined&&(typeof step.opposed.counterattack!=='boolean'||step.opposed.native))
                        throw Error('Contra-ataque exige um teste contestado configurado.');
                    requireText(step.opposed.attack,'Teste de ataque');
                    if(step.opposed.criticalThreshold!==undefined&&(!Number.isInteger(step.opposed.criticalThreshold)||step.opposed.criticalThreshold<1||step.opposed.criticalThreshold>20))
                        throw Error('Margem de crítico deve estar entre 1 e 20.');
                    if(step.opposed.advantageOption!==undefined&&!optionIds.has(step.opposed.advantageOption))
                        throw Error('O reforço que concede Vantagem ao ataque precisa existir nesta ativação.');
                    if(!step.opposed.native||step.opposed.defense!==undefined)requireText(step.opposed.defense,'Teste de defesa');
                    if((!step.opposed.native||step.opposed.tie!==undefined)&&!['attacker','defender'].includes(step.opposed.tie))
                        throw Error('Informe a regra de empate do teste contestado.');
                    if(!['selected','area','bondTarget','routeTarget'].includes(step.recipient))throw Error('Ataque contestado exige alvo externo.');
                    if(step.opposed.native!==undefined&&!['esquiva','bloqueio'].includes(step.opposed.native))
                        throw Error('Defesa nativa inválida.');
                    if(step.opposed.native==='bloqueio'&&(!Number.isSafeInteger(step.opposed.blockReduction)||step.opposed.blockReduction<0))
                        throw Error('Informe a redução de Bloqueio aprovada pelo mestre.');
                    advanced.push(`${step.id}: testes por golpe`);
                }
            } else if (step.damageType !== undefined || step.damageOrigin !== undefined) throw Error(`${step.id}: tipo e origem exigem a operação Dano.`);
            if(step.operation!=='damage'&&step.hits!==undefined)throw Error('Número de golpes exige dano.');
            if(!['damage','contest'].includes(step.operation)&&step.opposed!==undefined)throw Error('Ataque contestado exige uma etapa de dano.');
            if(step.requiredDecision!==undefined&&(step.operation!=='narrative'||typeof step.requiredDecision!=='boolean'))throw Error('Confirmação obrigatória exige decisão do mestre.');
            if(step.operation!=='narrative'&&step.instruction!==undefined)throw Error('A instrução exige decisão do mestre.');
            if(step.operation!=='teleport'&&(step.distance!==undefined||step.movementMode!==undefined))throw Error('Distância e modo exigem deslocamento especial.');
            if(step.operation!=='summon'&&step.summon!==undefined)throw Error('O NPC modelo exige invocação.');
            if (step.resistance !== undefined) {
                fields(step.resistance, ['test', 'success', 'failure'], [], 'Resultado da resistência');
                if (!testIds.has(step.resistance.test) || !Object.hasOwn(universalOutcomes, step.resistance.success) || !Object.hasOwn(universalOutcomes, step.resistance.failure)) throw Error('Selecione uma resistência cadastrada e os resultados de sucesso e falha.');
            }
            if (step.requiresOption !== undefined && !optionIds.has(step.requiresOption)) throw Error(`${step.id}: reforço inexistente.`);
            if (typeof step.value === 'string') advanced.push(`${step.id}: fórmula dinâmica`);
            if (step.after !== undefined) {
                if (typeof step.after !== 'string') throw Error(`${step.id}: dependência inválida.`);
                advanced.push(`${step.id}: dependência de ${step.after}`);
            }
        }
        const byId = new Map(activation.steps.map(step => [step.id, step]));
        const applied = new Set();
        const ordered = [];
        for (const step of activation.steps) {
            const chain = [];
            const visiting = new Set();
            let current = step;
            while (current && !applied.has(current.id)) {
                if (visiting.has(current.id)) throw Error(`${current.id}: dependência circular.`);
                visiting.add(current.id);
                chain.push(current);
                if (current.after !== undefined && !byId.has(current.after)) throw Error(`${current.id}: dependência inexistente.`);
                current = byId.get(current.after);
            }
            for (const dependency of chain.reverse()) {
                applied.add(dependency.id);
                ordered.push({...dependency});
            }
        }
        const previousResults=new Map();
        const resultRecipient=step=>step.recipient??'self';
        for(const step of ordered){
            if(step.forEachHit){
                const parent=previousResults.get(step.forEachHit);
                if(!parent||parent.operation!=='damage'||!parent.opposed||resultRecipient(parent)!==resultRecipient(step)||
                    !['choice','contest','test','condition','modifier','protection','spend','recover','narrative'].includes(step.operation)||step.periodic)
                    throw Error('A repetição deve usar um ataque anterior do mesmo destinatário e um efeito compatível por golpe.');
            }
            for(const rule of step.resultsWhen??[]){
                const parent=previousResults.get(rule.step);
                const expected=rule.scope==='source'?'self':resultRecipient(step);
                if(!parent||resultRecipient(parent)!==expected)throw Error('Escolha um resultado anterior do mesmo destinatário ou do conjurador.');
                if(!fieldsForStep(parent).includes(rule.field))throw Error('A etapa selecionada não fornece esse resultado.');
                if(rule.field==='choice'&&!parent.choices?.some(option=>option.id===rule.value))throw Error('Escolha uma alternativa existente na etapa anterior.');
                if(rule.hit!==undefined&&rule.hit>(parent.hits??1)&&!parent.forEachHit)throw Error('O golpe selecionado não existe.');
            }
            previousResults.set(step.id,step);
        }
        const usesTargets = ordered.some(step => step.recipient === 'selected');
        const priorValues = new Map();
        const resistanceRecipients=new Set();
        for (const step of ordered) {
            if(!['recover','spend','damage','modifier'].includes(step.operation)&&!step.resistance)continue;
            const recipient = step.recipient ?? 'self';
            if (!priorValues.has(recipient)) priorValues.set(recipient,new Set());
            const prior = priorValues.get(recipient);
            if(step.resistance)resistanceRecipients.add(recipient);
            if(typeof step.value==='string'){
                const variables=new Set(contextualNames);
                if(!resistanceRecipients.has(recipient))variables.delete('resistencia_total');
                if(!['dano_causado','dano_recebido'].includes(activation.trigger))variables.delete('dano_evento');
                const refs=new Set(ordered.slice(0,ordered.indexOf(step)).filter(other=>resultRecipient(other)===recipient).map(other=>other.id));
                validateFormula(step.value,step.id,{etapa:prior,reforco:optionIds,variables,
                    ...Object.fromEntries(Object.entries(resultFormulaFields).map(([key,field])=>[key,
                        new Set([...refs].filter(id=>fieldsForStep(byId.get(id)).includes(field)))]))});
            }
            if(['recover','spend','damage'].includes(step.operation)) prior.add(step.id);
        }
        if (usesTargets && !activation.maxTargets) throw Error('Informe o limite de alvos marcados.');
        if (ordered.some(step=>step.recipient==='area') && !activation.area) throw Error('Configure a forma e o tamanho da área.');
        if (activation.area?.persistence && (!ordered.some(step=>step.recipient==='area') ||
            ordered.some(step=>step.recipient==='area'&&(!['condition','damage','recover','spend'].includes(step.operation)||
                step.resistance||step.after||step.requiresOption||step.when?.length||step.resultsWhen?.length||step.forEachHit||step.limitOnce||step.opposed||step.hits>1||step.condition?.stackGroup||
                step.condition?.rule||['replace','strongest'].includes(step.condition?.reapply)||
                (typeof step.value==='string'&&step.value.includes('@')))))) {
            throw Error('Use condições, Fluxos ou dano periódico na aura. Cada efeito usa valor fixo ou dados, sem variáveis, testes, golpes adicionais ou dependências.');
        }
        if (activation.action==='passiva' && (activation.bond||activation.sharedUse||activation.usage || activation.costs?.length || options.length || tests.length || requirements.length ||
            ordered.some(step=>!['modifier','protection'].includes(step.operation)||step.resultsWhen?.length||step.forEachHit||step.limitOnce||(step.when?.length&&step.modifierScope!=='test')))) throw Error('Uma passiva contínua usa modificadores ou proteções, sem custos nem usos.');
        if(ordered.some(step=>step.recipient==='routeTarget')&&!activation.route)throw Error('Destinatários do percurso exigem Movimentação avançada.');
        if(ordered.some(step=>step.recipient==='bondTarget')&&!activation.bond)throw Error('Cadastre um vínculo para recuperar seu destinatário.');
        if (ordered.some(step=>step.recipient==='eventTarget')&&!universalTargetedTriggers.includes(activation.trigger)) throw Error('Esse destinatário exige um evento com alvo confirmado.');
        if (activation.trigger && activation.trigger !== 'manual') {
            if (activation.action !== 'livre' || options.length || ordered.some(step=>!['self','eventTarget','bondTarget'].includes(step.recipient??'self')||step.resistance||step.opposed||['narrative','teleport','summon','test','choice','contest','disarm'].includes(step.operation))) {
                throw Error('Ativações automáticas exigem ação Livre, destinatário próprio ou confirmado e nenhuma etapa interativa.');
            }
            advanced.push(`${activation.label}: gatilho automático`);
        }
        return {...activation, costs: structuredClone(activation.costs ?? []), options: structuredClone(options), tests: structuredClone(tests),
            requirements: requirements.length ? structuredClone(requirements) : [], steps: ordered};
    });
    for(const activation of plans){
        if(activation.ownEffect&&!plans.some(plan=>plan.steps.some(step=>step.id===activation.ownEffect.step&&step.condition)))
            throw Error('O requisito precisa apontar para uma condição da própria habilidade.');
    }
    if(plans.filter(plan=>plan.survival).length>1)throw Error('Cadastre somente uma prevenção de Morrendo por habilidade.');
    const shared=new Map();
    for(const plan of plans){
        const rule=plan.sharedUse;if(!rule)continue;
        const signature=[rule.period,rule.limit,rule.period==='link'?plan.bond.key:''].join(':');
        if(shared.has(rule.key)&&shared.get(rule.key)!==signature)throw Error('As ativações de um mesmo limite precisam compartilhar período e quantidade.');
        shared.set(rule.key,signature);
    }
    if (plans.length > 1) advanced.unshift('Múltiplas ativações');
    const preview = plans.map(plan => {
        const costs = plan.costs.map(cost => `${cost.value} de ${universalResources[cost.resource]}`).join(' + ');
        const effects = plan.steps.map(step => describeUniversalStep(step,plan));
        if(plan.bond)effects.unshift(bondOperations[plan.bond.operation]);
        if(plan.attackReaction){
            const {test,summary,redirect}=plan.attackReaction;
            effects.unshift(summary||test+' contra o resultado do ataque'+(redirect?' · redirecionamento com margem '+redirect.margin+' ou mais':''));
        }
        if(plan.route)effects.unshift('percorrer até '+plan.route.distance+' m · até '+plan.route.maxAttacks+' ataque(s) a cada '+plan.route.interval+' m');
        const options = plan.options.map(option => `${option.label} (${option.costs.map(cost => `${cost.value} de ${universalResources[cost.resource]}`).join(' + ') || 'sem custo'})`);
        const aura=plan.area?.persistence;
        const area = plan.area ? ` ${aura?'Aura':'Área'}: ${{circle:'círculo',cone:'cone',ray:'linha'}[plan.area.type]} de ${plan.area.size} m${plan.area.anchor==='source'?' a partir do conjurador':''}.` : '';
        const persistence=aura?` ${aura.kind==='sustained'?'Sustentada':aura.amount+(aura.kind==='rounds'?' rodada(s)':' turno(s) do conjurador')}. ${aura.reentry==='renew'?'Reaplica ao reentrar.':'Aplica uma vez por alvo.'}`:'';
        const range = plan.range ? ` Alcance: ${plan.range} m.` : '';
        const usage = plan.usage ? ` Usos: ${plan.usage.limit} · ${universalRecharges[plan.usage.recharge]}.` : '';
        const trigger = plan.trigger && plan.trigger !== 'manual' ? ` Gatilho: ${universalTriggers[plan.trigger]}${plan.threshold?
            ' ('+requirementText({...plan.threshold,stat:plan.threshold.resource})+(plan.threshold.basis==='percent'?'% do máximo':'')+')':plan.effectName?' ('+plan.effectName+')':''}.` : '';
        const requirements = plan.requirements.length ? ' Requer ' + plan.requirements.map(requirementText).join(' e ') + '.' : '';
        return `${plan.label} · Ação ${universalActions[plan.action]} · ${costs ? 'Custo: ' + costs : 'Sem custo'}.${usage}${trigger}${area}${persistence}${range}${requirements} ${effects.join('; ')}.${options.length ? ' Reforços: ' + options.join('; ') + '.' : ''}`;
    });
    return {activations: plans, advanced, preview};
}

export function universalConditionMechanics(condition) {
    const mechanics=condition.blocks?.length?[{blocksAction:true,blockedActionTypes:condition.blocks}]:[];
    const bonus=condition.testBonus;
    if(bonus)mechanics.push({kind:'testBonus',scope:resolveTestKey(bonus.test),delta:bonus.value,name:condition.name});
    for(const [attributeKey,delta] of Object.entries(condition.attributeDeltas??{})){
        if(delta)mechanics.push({kind:'attribute',attributeKey,delta});
    }
    if(condition.attributeBonus)mechanics.push({kind:'attribute',attributeKey:condition.attributeBonus.key,delta:condition.attributeBonus.delta});
    if(condition.incomingAttackAdvantage)mechanics.push({kind:'incomingAttackAdvantage'});
    return mechanics;
}

export function describeUniversalStep(step, plan) {
    const option = plan.options.find(option => option.id === step.requiresOption);
    const target = universalRecipients[step.recipient ?? 'self'];
    const test = plan.tests.find(test => test.id === step.resistance?.test);
    const resistance = test ? ` (${testLabel(test.name)}, DT ${test.dc}: sucesso ${universalOutcomes[step.resistance.success]}, falha ${universalOutcomes[step.resistance.failure]})` : '';
    const duration = step.condition?.duration;
    const modified=step.modifierScope==='test'?'Testes de '+testLabel(step.attribute):universalTemporaryAttributes[step.attribute];
    const protection=step.condition?.protection;
    const filter=protection?.filtros?describeProtectionFilters(protection.filtros):protection?.tipoDano;
    const protectionSummary=protection&&protection.natureza+(protection.natureza==='resistencia'?' '+protection.valor+(protection.modo==='percentual'?'%':''):'')+' · '+filter;
    const independent=step.operation==='test'?('rolar '+testLabel(step.check.name)+(step.check.dc==='gm'?' com DT definida pelo mestre':' DT '+step.check.dc)):
        step.operation==='contest'?('disputa de '+testLabel(step.opposed.attack)+' contra '+testLabel(step.opposed.defense)):
        step.operation==='choice'?('escolher '+step.choices.map(option=>option.label).join(' ou ')):null;
    const effect = independent??(step.operation==='protection'&&duration?.kind==='passive' ? protectionSummary+' (passiva)' : step.operation === 'summon' ? `invocar ${summonPreviewName(step.summon)} até ${step.summon.range} m (${step.summon.kind==='rounds'?step.summon.rounds+' rodada(s)':step.summon.kind==='untilEnd'?'até encerramento':'sustentada'})` :
        step.operation==='disarm'?'desequipar uma arma do alvo':step.operation === 'teleport' ? `${step.movementMode==='safeWalk'?'mover sem provocar reações de ataque':'teletransportar'} até ${step.distance} m` : step.operation === 'narrative' ? `decisão do mestre: ${step.instruction}` :
        step.operation === 'modifier' && !duration ? `${modified} ${step.value>=0?'+':''}${step.value} enquanto a habilidade estiver na ficha` : ['condition','modifier','protection'].includes(step.operation)
        ? `${step.operation==='modifier'?modified+' '+(step.value>=0?'+':'')+step.value:'aplicar '+step.condition.name+(protectionSummary?' ('+protectionSummary+')':'')} (${step.recipient==='area'&&plan.area?.persistence?'enquanto permanecer na aura':duration.kind === 'scene' ? 'até o fim da cena' : duration.kind==='sustained'?'sustentada':duration.kind==='manual'?'até encerrar':duration.kind==='combat'?'até o fim do combate ou '+duration.amount+' rodada(s) sem combate':duration.kind==='turnsOrManual'?duration.amount+' turno(s) em combate ou até encerrar':duration.kind==='turnEnd'?`até o fim do turno próprio seguinte (+${duration.amount-1})`:duration.amount+(duration.kind==='rounds'?' rodada(s)':' turno(s)')})${step.condition.stackLimit?` — até ${step.condition.stackLimit} acúmulo(s)`:''}${step.condition.maintenance?.length?' — manutenção: '+step.condition.maintenance.map(cost=>`${cost.value} de ${universalResources[cost.resource]}`).join(' + '):''}`
        : step.operation === 'damage' ? `${step.hits>1?step.hits+' golpes de ':''}${step.value} de dano de tipo ${step.damageType}${step.damageOrigin?' de origem '+universalDamageOrigins[step.damageOrigin].toLowerCase():''}` : `${universalOperations[step.operation]} ${universalResources[step.resource]} em ${step.value}`);
    const repetition=step.periodic?(step.periodic.kind==='scene'?' · periódico até o fim da cena':' · periódico por '+step.periodic.amount+' turnos') : '';
    const redirect=step.condition?.redirectPercent?`; transfere ${step.condition.redirectPercent}% do dano ao conjurador`:'';
    const attackOption=plan.options.find(option=>option.id===step.opposed?.advantageOption);
    const opposed=step.operation==='damage'&&step.opposed?`; por golpe: ${step.opposed.attack} contra ${step.opposed.counterattack?'Contra-ataque com ':''}${step.opposed.native??step.opposed.defense}${attackOption?' com Vantagem se escolher '+attackOption.label:''}`:'';
    const testBonus=step.condition?.testBonus;
    const bonus=(testBonus?`; ${testBonus.value>0?'+':''}${testBonus.value} em testes de ${testBonus.test}`:'')+
        (step.condition?.rule==='bleeding'?'; Sangrando causa dano de sangue por ação e evolui para Hemorragia ao reaplicar':'')+
        (step.condition?.rule==='debilitated'?'; Debilitado reduz o deslocamento à metade e impõe −5 em defesas':'')+
        (step.condition?.incomingAttackAdvantage?'; ataques contra o afetado têm Vantagem':'');
    const when = step.when?.length ? ' se ' + step.when.map(rule =>
        `${requirementText(rule)} (${rule.subject==='source'?'origem':'destinatário'})`).join(' e ') : '';
    const periodic=step.recipient==='area'&&plan.area?.persistence&&step.operation!=='condition'?
        (step.operation==='damage'?' na conjuração, entrada e início do turno do alvo, com aplicação de dano pelo chat':' na conjuração e no início do turno do alvo'):'';
    const resultRules=(step.resultsWhen??[]).map(rule=>resultFields[rule.field]+' de '+rule.step+' '+resultComparisons[rule.comparison]+' '+(typeof rule.value==='boolean'?(rule.value?'sim':'não'):rule.value));
    const branch=(resultRules.length?' se '+resultRules.join(' e '):'')+(step.forEachHit?' por golpe de '+step.forEachHit:'');
    return `${target}: ${effect}${repetition}${periodic}${opposed}${redirect}${bonus}${option ? ' com ' + option.label : ''}${resistance}${when}${branch}`;
}

function requirementText({stat,comparison,value}) {
    return `${universalResources[stat] ?? universalAttributes[stat]} de ${universalComparisons[comparison]} ${value}`;
}

export function universalRequirementIssues(activation, readStat) {
    return (activation.requirements ?? []).filter(requirement=>!requirementMet(requirement,readStat(requirement.stat)))
        .map(requirement=>`Pré-requisito: ${requirementText(requirement)}.`);
}

function requirementMet({comparison,value},current) {
    return Number.isFinite(current) && (comparison === 'gte' ? current >= value : current <= value);
}

export function universalTriggerMatches(activation,event){
    if(activation.trigger==='beforeDying')return false;
    if(activation.trigger!==event.type||!eventMatchesBond(activation,event))return false;
    if(event.type==='resourceThreshold'){
        const rule=activation.threshold;
        const measure=(values,maxima)=>{
            const value=values?.[rule.resource],max=maxima?.[rule.resource];
            return rule.basis==='percent'?(max>0?value*100/max:NaN):value;
        };
        const before=measure(event.before,event.beforeMax),after=measure(event.after,event.afterMax);
        return Number.isFinite(before)&&!requirementMet(rule,before)&&requirementMet(rule,after);
    }
    return !activation.effectName||activation.effectName.trim().toLowerCase()===event.effectName?.trim().toLowerCase();
}
export function manualActivationChoices(activations){
    const options=new Map();
    for(const activation of activations){
        if(activation.action==='passiva'||activation.attackReaction||activation.trigger&&activation.trigger!=='manual')continue;
        const id=activation.autoGroup?'group:'+activation.autoGroup:activation.id;
        if(!options.has(id))options.set(id,{id,label:activation.label,activations:[]});
        options.get(id).activations.push(activation);
    }
    return [...options.values()];
}

export function resolveManualActivation(choice,read){
    if(!choice)return null;
    if(!choice.id.startsWith('group:'))return choice.activations[0];
    const eligible=choice.activations.filter(activation=>!universalRequirementIssues(activation,read).length);
    if(eligible.length!==1)throw Error(eligible.length?'Há mais de uma modalidade elegível. Revise os pré-requisitos.':'Nenhuma modalidade pode ser usada com os Fluxos atuais.');
    return eligible[0];
}

export function selectUniversalOptions(activation, selected) {
    const options = activation.options.filter(option => selected.has(option.id));
    const enabled = new Set();
    const steps = activation.steps.filter(step => {
        if (step.requiresOption && !selected.has(step.requiresOption)) return false;
        if (step.after && !enabled.has(step.after)) return false;
        enabled.add(step.id);
        return true;
    });
    return {...activation, costs: [...activation.costs, ...options.flatMap(option => option.costs)],
        selectedOptions:new Set(options.map(option=>option.id)), steps};
}

export function parseUniversalAbility(text) {
    const data = JSON.parse(text);
    compileUniversalAbility(data);
    return data;
}

function substitute(formula, read) {
    const expanded=normalizeFormula(formula).replace(formulaToken, (_, key, reference) => `${read(key,reference)}`);
    return prepareFormula(expanded,{},null);
}

export async function planUniversalResourceChanges(activation, stats, evaluate = async formula => evaluateArithmetic(formula), {
    resistance, protectDamage, manualDamage, onOutcome=()=>{}, onFluxChange=()=>{}, onPeriodic=()=>{}, sourceStats = stats, onResistance = () => {}, onCondition, decide, teleport, disarm, oppose, summon, performTest, requestDc, choose, outcomeLedger=new Map(), sourceLedger=outcomeLedger, usedBranches=new Set(),allResultSteps=activation.steps,targetCount = 0, eventDamage, damageFormulaFor, inCombat=false
} = {}) {
    const current = new Map();
    const read = key => {
        const value = current.get(key) ?? stats[key];
        if (!Number.isFinite(value)) throw Error('Confira se '+(universalResources[key]??universalTemporaryAttributes[key]??key)+' está disponível na ficha.');
        return value;
    };
    for (const cost of activation.costs) {
        const available = read(cost.resource);
        if (available < cost.value) throw Error(`Fluxo insuficiente: ${universalResources[cost.resource]}.`);
        current.set(cost.resource, available - cost.value);
    }
    const results = new Map();
    const stepResults = new Map();
    let lastResistance;
    const readSource = key => {
        const value = sourceStats === stats ? read(key) : sourceStats[key];
        if (!Number.isFinite(value)) throw Error('Confira se '+(universalResources[key]??universalTemporaryAttributes[key]??key)+' está disponível na ficha do conjurador.');
        return value;
    };
    const indexed=new Set(allResultSteps.filter(step=>step.forEachHit||(step.hits??1)>1).map(step=>step.id));
    let iteration=null;
    const lookup=(ledger,id,hit=null)=>{
        const records=ledger.get(id);
        return records?.[hit===null?(indexed.has(id)?iteration??0:0):hit-1];
    };
    const save=(id,index,result)=>{
        if(!outcomeLedger.has(id))outcomeLedger.set(id,[]);
        outcomeLedger.get(id)[index]=result;
    };
    const readFormula = (key,reference) => {
        if(key==='alvos')return targetCount;
        if(key==='dano_evento'){
            if(!Number.isFinite(eventDamage)||eventDamage<0)throw Error('O evento não confirmou um valor de dano.');
            return eventDamage;
        }
        if(key==='resistencia_total') {
            if(lastResistance===undefined)throw Error('Ainda não houve resistência para este destinatário.');
            return lastResistance;
        }
        if(key==='etapa')return stepResults.get(reference)??0;
        if(Object.hasOwn(resultFormulaFields,key)){
            const value=lookup(outcomeLedger,reference)?.[resultFormulaFields[key]];
            if(!Number.isFinite(value))throw Error('Resultado numérico indisponível: '+reference+' / '+key);
            return value;
        }
        if(key==='reforco')return activation.selectedOptions?.has(reference)?1:0;
        return readSource(key);
    };
    const skipped=new Map();
    const run=async (step,index)=>{
        const parent=skipped.get(step.after);
        if(parent?.has(null)||parent?.has(index)||step.limitOnce&&usedBranches.has(step.limitOnce)||step.when?.some(rule=>!requirementMet(rule,
            rule.subject==='source'?readSource(rule.stat):read(rule.stat)))||
            step.resultsWhen?.some(rule=>!resultMatches(rule,lookup(rule.scope==='source'?sourceLedger:outcomeLedger,rule.step,rule.hit??null)))){
            if(!skipped.has(step.id))skipped.set(step.id,new Set());
            skipped.get(step.id).add(index);
            return;
        }
        if(step.limitOnce)usedBranches.add(step.limitOnce);
        if(step.operation==='test'){
            if(!performTest)throw Error('Teste independente indisponível.');
            const dc=step.check.dc==='gm'?await requestDc?.(step,index):
                typeof step.check.dc==='string'?evaluateArithmetic(substitute(step.check.dc,readSource)):step.check.dc;
            if(!Number.isFinite(dc))throw Error('DT do teste inválida.');
            const result=checkResult(await performTest(step,dc,index),dc);
            save(step.id,index??0,result);
            onResistance({...result,test:testLabel(step.check.name),testId:step.id+'-'+(index??0),dc,passed:result.success,
                source:step.check.subject==='source'});
            return;
        }
        if(step.operation==='choice'){
            if(!choose)throw Error('Escolha interativa indisponível.');
            const choice=await choose(step,index);
            if(!step.choices.some(option=>option.id===choice))throw Error('Escolha cancelada.');
            save(step.id,index??0,{choice,success:true,failure:false});
            return;
        }
        if(step.operation==='contest'){
            if(!oppose)throw Error('Disputa indisponível.');
            const result=await oppose(step,index??0);
            if(!result||typeof result!=='object')throw Error('Disputa cancelada.');
            save(step.id,index??0,result);
            return;
        }
        if(step.operation==='summon'){
            if(!summon)throw Error('Invocação indisponível.');
            await summon(step);
            save(step.id,index??0,{success:true,failure:false});
            return;
        }
        if(step.operation==='disarm'){
            if(!disarm)throw Error('Desarme indisponível.');
            const done=await disarm(step);
            save(step.id,index??0,{success:done,failure:!done});
            return;
        }
        if(step.operation==='teleport'){
            if(!teleport)throw Error('Teletransporte indisponível.');
            const distance=typeof step.distance==='string'?await evaluate(substitute(step.distance,readFormula),step,index??0):step.distance;
            if(!Number.isFinite(distance)||distance<=0)throw Error('A distância disponível precisa ser positiva.');
            await teleport({...step,distance});
            save(step.id,index??0,{success:true,failure:false});
            return;
        }
        if(step.operation==='narrative'){
            if(!decide)throw Error('Decisão do mestre indisponível.');
            const decision=await decide(step);
            if(typeof decision!=='boolean'||step.requiredDecision&&!decision)throw Error('Ativação cancelada pelo mestre.');
            if(!decision){if(!skipped.has(step.id))skipped.set(step.id,new Set());skipped.get(step.id).add(index);}
            save(step.id,index??0,{success:decision,failure:!decision});
            return;
        }
        let outcome = 'full', testResult;
        if (step.resistance) {
            const test = activation.tests.find(test => test.id === step.resistance.test);
            const key=index===null?test.id:test.id+'#'+index;
            if (!results.has(key)) {
                const dc = typeof test.dc === 'string' ? evaluateArithmetic(substitute(test.dc, readSource)) : test.dc;
                if (!Number.isFinite(dc) || !resistance) throw Error(`${test.name}: resistência indisponível.`);
                const result=checkResult(await resistance(test,dc,index),dc);
                results.set(key,result);
                onResistance({...result,test:testLabel(test.name),testId:key,dc,passed:result.success});
            }
            const result = testResult = results.get(key);
            save(step.id,index??0,result);
            lastResistance = result.total;
            outcome = result.success ? step.resistance.success : step.resistance.failure;
        }
        if(step.resistance)onOutcome(step,outcome);
        if (outcome === 'none'){
            if(step.operation==='damage')for(let hit=0;hit<(step.hits??1);hit++)save(step.id,index??hit,{...testResult,damage:0});
            return;
        }
        if(step.operation==='modifier'&&step.condition){
            if(!onCondition)throw Error('Aplicação de modificador indisponível.');
            let delta=typeof step.value==='string'?await evaluate(substitute(step.value,readFormula),step,index??0):step.value;
            if(!Number.isFinite(delta))throw Error('O bônus ou penalidade precisa resultar em um número.');
            if(outcome==='half')delta=Math.trunc(delta/2);
            if(!testResult&&step.operation!=='damage')save(step.id,index??0,{total:delta});
            if(delta)onCondition({...step,condition:{...step.condition,...(step.modifierScope==='test'
                ?{testBonus:{test:step.attribute,value:delta}}:{attributeBonus:{key:step.attribute,delta}})}});
            return;
        }
        if (['condition','protection'].includes(step.operation)) {
            if (!onCondition) throw Error('Aplicação de condição indisponível.');
            const duration=step.condition.duration;
            const amount=duration.kind==='combat'&&inCombat?1:typeof duration.amount==='string'?await evaluate(substitute(duration.amount,readFormula),step,index??0):duration.amount;
            if(amount!==undefined&&(!Number.isSafeInteger(amount)||amount<1))throw Error('Duração calculada inválida.');
            const factors=step.condition.attributeFactors??{};
            const attributeDeltas=Object.fromEntries(Object.entries(factors).map(([key,factor])=>{
                const value=read(key),scaled=value*factor;
                return [key,(key==='deslocamentonumero'?scaled:Math.floor(scaled))-value];
            }));
            onCondition({...step,condition:{...step.condition,attributeDeltas,duration:{...duration,...(amount===undefined?{}:{amount})}}});
            if(!testResult)save(step.id,index??0,{success:true,failure:false});
            return;
        }
        const formula = typeof step.value === 'string' ? substitute(step.value, readFormula) : null;
        let total=0;
        for(let hit=0;hit<(step.hits??1);hit++){
            const hitIndex=index??hit;
            let defense;
            if(step.opposed){
                if(!oppose)throw Error('Teste contestado indisponível.');
                defense=await oppose(step,hitIndex);
                if(defense==null)throw Error('Ataque contestado cancelado.');
                if((defense===false||defense.hit===false)&&!defense.redirectUuid){
                    save(step.id,hitIndex,{...(typeof defense==='object'?defense:{success:false,failure:true,defended:true}),damage:0});
                    continue;
                }
            }
            const damageResult=defense?.redirectUuid?{...defense,critical:defense.originalCritical}:defense;
            const rolledFormula=step.operation==='damage'?damageFormulaFor?.(step,formula,damageResult)??formula:formula;
            let amount = rolledFormula === null ? step.value : await evaluate(rolledFormula,step,hitIndex);
            if (!Number.isFinite(amount) || amount < 0) throw Error(`${step.id}: o resultado precisa ser um número não negativo.`);
            if (outcome === 'half') amount = Math.floor(amount / 2);
            if(defense?.half)amount=Math.floor(amount/2);
            if(defense?.reduction)amount=Math.max(0,amount-defense.reduction);
            if (step.operation === 'damage') {
                const result={...(testResult??{success:true,failure:false}),...(typeof defense==='object'?defense:{}),damage:amount};
                if(manualDamage){
                    save(step.id,hitIndex,defense?.redirectUuid?{...result,damage:0}:result);
                    await manualDamage(amount,step,hitIndex,rolledFormula,outcome,defense);
                    if(!defense?.redirectUuid)total+=amount;
                    continue;
                }
                if (!protectDamage) throw Error('Resolução de dano indisponível.');
                amount = await protectDamage(amount, step);
                save(step.id,hitIndex,{...result,damage:amount});
            }
            total+=amount;
        }
        if(step.periodic)onPeriodic(step,total,formula&&/d\d/i.test(formula)?(outcome==='half'?'floor(('+formula+')/2)':formula):null);
        if(step.operation==='damage'&&manualDamage){stepResults.set(step.id,(stepResults.get(step.id)??0)+total);return;}
        const before = read(step.resource);
        const signed = step.operation === 'recover' ? total : -total;
        const maximum = read(step.resource + '_max');
        const after = Math.max(0, Math.min(maximum, before + signed));
        current.set(step.resource, after);
        const delta=Math.abs(after-before);
        stepResults.set(step.id,(stepResults.get(step.id)??0)+delta);
        if(!testResult)save(step.id,index??0,{total:delta});
        if(after!==before)onFluxChange(step.resource,after-before);
    };
    for(const step of activation.steps){
        if(!step.forEachHit){iteration=null;await run(step,null);continue;}
        const hits=outcomeLedger.get(step.forEachHit)??[];
        for(let index=0;index<hits.length;index++){
            if(!hits[index])continue;
            iteration=index;
            await run(step,index);
        }
    }
    return Object.fromEntries(current);
}
