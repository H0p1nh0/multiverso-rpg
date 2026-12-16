import {manualActivationChoices,resolveManualActivation} from './universal-effects.mjs';
import {abilityAction,naturalFailedBlockReduction} from './configurable-combat.mjs';
const effectiveActionLabel=action=>({acao:'Ação Padrão',movimento:'Ação de Movimento',reacao:'Reação'}[action]??action);
import {announceInterruptedSpell,committedSpellPatch,interceptSpell} from './spell-interception.mjs';
import {requestPrivateChoice} from './private-combat.mjs';
import {planDisarm,planRoute,routeWeapon} from './advanced-route.mjs';
import {mappedDefenseAvailable,requestCombatDefense,specialDefenseAvailable} from './combat-windows.mjs';
import {criticalDamageBonusDie} from './item-motor.mjs';
import {bondAttackModifier,planBond} from './creature-bonds.mjs';
import {assertBondWeapon,bondWeaponPatch,prepareBondWeapon,publishBondWeapon} from './item-motor.mjs';
import {restoreWounds,woundCheckpoint} from './universal-links.mjs';
import {itemDamageOrigin} from './damage-profile.mjs';
import {actionStatus, beginAbilityAction, combatTick, finishAbilityAction, isActionBlocked} from './action-economy.mjs';
import {reactionStatus, spendReaction, planReactionDebit, REACTION_FLAG} from './reaction-combat.mjs';
import {rollDefense} from './combat-native-ui.mjs';
import {evaluateArithmetic,levelOf} from './effect-formulas.mjs';
import {testLabel} from './pericia-fields.mjs';
import {CORE_FLUXES,fluxById} from './extra-flux.mjs';
import {selectedExternalTokens} from './selected-targets.mjs';
import {placeAreaPreview, tokensInsideArea, worldRadius} from './area-targeting.mjs';
import {rollOriginalResistance} from './resistance-test.mjs';
import {incomingAttackAdvantage} from './condition-mechanics.mjs';
import {confirmOriginalUse} from './confirmation-original.mjs';
import {makeUniversalDamageCards} from './universal-damage.mjs';
import {damageFlag,renderManualDamageRows} from './damage-cards.mjs';
import {conditionDamageBonus} from './condition-mechanics.mjs';
import {attackResult} from './universal-results.mjs';
import {requestUniversalResistance,requestUniversalChoice,rollData,universalCastMarkup} from './universal-resistance-chat.mjs';
import {planUniversalConditions, TRACKED_PATH} from './universal-conditions.mjs';
import {readTracked} from './effect-tracking.mjs';
import {universalUsage,universalUsagePatch} from './skill-uses.mjs';
import {universalAuraData,universalAuraIssues} from './universal-auras.mjs';
import {persistentAuraDocument,reconcilePersistentArea,rollInitialAuraDamage,renderAuraResults} from './persistent-areas.mjs';
import {applyUniversalTeleport,assertTeleportFresh,planUniversalTeleport} from './universal-movement.mjs';
import {planUniversalSummon,validateSummonPlacement,summonBlockReason,summonActionOwner} from './universal-summons.mjs';
import {beginUniversalJournal,clearUniversalJournal,journalAvailable,journalCommitted,journalReceipt,recoverUniversalExecution,releaseJournalLock,removeRecordedMarkers} from './universal-journal.mjs';
import {acquireUniversalAuthority,releaseUniversalAuthority,verifyUniversalAuthority,verifyUniversalServerAuthority} from './universal-authority.mjs';
import {compileUniversalAbility, planUniversalResourceChanges, selectUniversalOptions, universalAbilityOf, universalRequirementIssues,universalResources,universalTriggerMatches} from './universal-effects.mjs';
import {emitEffectLifecycle,emitResourceChange,resourceSnapshot,universalWrite} from './universal-signals.mjs';
import {narrativeCommitted,narrativeCommitPatch,narrativeStoreAvailable,readNarrativeDraft,writeNarrativeDraft} from './universal-narrative.mjs';
import {notifyUniversalRecovery} from './universal-recovery-ui.mjs';
import {announceBleedingAction,planBleedingAction} from './bleeding-condition.mjs';

const running = new Set();
const eventFlag = 'universalTriggerReceipts';
const statKey = key => key==='extra'?'fluxoextraatual':key==='extra_max'?'fluxoextramax':CORE_FLUXES[key]?.key ?? key;
export const readUniversalStat = (actor, key) => {
    if((key==='extra'||key==='extra_max')&&!fluxById(actor,'extra'))return undefined;
    return actor.system[statKey(key)] ?? actor.system[key + 'numero'];
};


export function captureUniversalTargets(source,activation,canvas=globalThis.canvas){
    if(!activation.steps.some(step=>step.recipient==='selected')&&activation.bond?.create?.target!=='selected')return null;
    const marked=selectedExternalTokens(source).filter(token=>token.actor?.uuid&&token.actor.uuid!==source.uuid);
    const tokens=marked.map(token=>({id:token.id,actorUuid:token.actor.uuid,uuid:token.document?.uuid,token}));
    const origin=(canvas?.tokens?.controlled??[]).find(token=>token.actor?.uuid===source.uuid)
        ??(canvas?.tokens?.placeables??[]).find(token=>token.actor?.uuid===source.uuid);
    return {sceneId:canvas?.scene?.id??null,tokens,originId:origin?.id??null};
}

export function restoreUniversalTargets(snapshot,canvas=globalThis.canvas){
    if(snapshot.sceneId&&(canvas?.scene?.id!==snapshot.sceneId))throw Error('A cena dos alvos mudou durante a ativação.');
    return snapshot.tokens.map(saved=>{
        const token=snapshot.sceneId?(canvas.tokens?.get?.(saved.id)??canvas.tokens?.placeables?.find(entry=>entry.id===saved.id)):saved.token;
        if(!token||token.actor?.uuid!==saved.actorUuid||(saved.uuid&&token.document?.uuid!==saved.uuid))
            throw Error('Um alvo original foi removido ou mudou durante a ativação.');
        return token;
    });
}

function markedActors(source, activation,markedTargets=null) {
    if (!activation.steps.some(step => step.recipient === 'selected')&&activation.bond?.create?.target!=='selected') return [];
    const tokens = markedTargets?restoreUniversalTargets(markedTargets):selectedExternalTokens(source).filter(token => token.actor?.uuid && token.actor.uuid !== source?.uuid);
    if (activation.range) {
        const scene = globalThis.canvas?.scene;
        const placeables = globalThis.canvas?.tokens?.placeables ?? [];
        const sourceToken=markedTargets?placeables.find(token=>token.id===markedTargets.originId&&token.actor?.uuid===source?.uuid):
            (globalThis.canvas?.tokens?.controlled??[]).find(token=>token.actor?.uuid===source?.uuid)??placeables.find(token=>token.actor?.uuid===source?.uuid);
        if (!scene || !sourceToken) throw Error('Coloque o token do conjurador na cena para medir o alcance.');
        const maximum = worldRadius({value:activation.range,unit:'m'},scene);
        if (tokens.some(token=>!placeables.includes(token) || Math.hypot(sourceToken.center.x-token.center.x,sourceToken.center.y-token.center.y)>maximum+.001)) throw Error('Um alvo marcado está fora do alcance.');
    }
    const actors = [...new Map(tokens.map(({actor}) => [actor.uuid, actor])).values()];
    if (!actors.length || actors.length > (activation.maxTargets??activation.bond?.create?.maximum??1)) throw Error(`Marque de 1 a ${activation.maxTargets} outros alvos no mapa.`);
    if (actors.some(actor => !actor.isOwner)) throw Error('Um dos alvos marcados não pode ser editado.');
    return actors;
}

function areaActors(source, geometry, persistent=false) {
    if (!geometry) return [];
    if (globalThis.canvas?.scene?.id !== geometry.sceneId) throw Error('A cena mudou durante a ativação.');
    const actors = tokensInsideArea(canvas.tokens.placeables,geometry,source.uuid,true).map(token=>token.actor);
    if (!actors.length && !persistent) throw Error('Nenhum alvo dentro da área.');
    if (actors.some(actor=>!actor.isOwner)) throw Error('Um alvo na área não pode ser editado.');
    return actors;
}

function collectRecipients(source, activation, geometry,eventActor=null,markedTargets=null,bondTargets=[],routeTargets=[]) {
    const targets = new Map([[source.uuid,{actor:source,modes:new Set(['self'])}]]);
    for (const [mode, actors] of [['selected',markedActors(source,activation,markedTargets)],['area',areaActors(source,geometry,!!activation.area?.persistence)],
        ['eventTarget',eventActor?[eventActor]:[]],['bondTarget',bondTargets],['routeTarget',routeTargets]]) {
        for (const actor of actors) {
            if (!targets.has(actor.uuid)) targets.set(actor.uuid,{actor,modes:new Set()});
            targets.get(actor.uuid).modes.add(mode);
        }
    }
    return [...targets.values()];
}

function sameRecipients(before, after) {
    const signature = entries => entries.map(({actor,modes})=>[actor.uuid,[...modes].sort()]).sort();
    return JSON.stringify(signature(before))===JSON.stringify(signature(after));
}

function prepareActor(actor,item) {
    const observed = new Map();
    const stats = new Proxy({}, {get(_target, key) {
        if (!observed.has(key)) observed.set(key,key==='nivelhabilidade'?levelOf(actor,item,'habilidade'):readUniversalStat(actor,key));
        return observed.get(key);
    }});
    return {actor,item, stats, observed, resistances: [], initialResources:resourceSnapshot(actor)};
}

function assertFresh(entry) {
    if (!entry.actor.isOwner || [...entry.observed].some(([key, before]) => (key==='nivelhabilidade'?levelOf(entry.actor,entry.item,'habilidade'):readUniversalStat(entry.actor,key)) !== before)) {
        throw Error(`A ficha de ${entry.actor.name} mudou ou está indisponível. Refaça a ativação.`);
    }
    if (entry.conditions?.changed && JSON.stringify(readTracked(entry.actor)) !== JSON.stringify(entry.conditions.before)) {
        throw Error(`As condições de ${entry.actor.name} mudaram.`);
    }
    if(entry.reactions&&(isActionBlocked(entry.actor,'reacao')||
        JSON.stringify(entry.actor.getFlag('multiverso-rpg',REACTION_FLAG)??null)!==JSON.stringify(entry.reactions.before)))
        throw Error(`As reações de ${entry.actor.name} mudaram.`);
}

const patchOf = values => Object.fromEntries(Object.entries(values).map(([key, value]) => [`system.${statKey(key)}`, value]));

async function preparePatch(entry, applied) {
    const patch = patchOf(entry.values);
    if(entry.reactions)patch[`flags.multiverso-rpg.${REACTION_FLAG}`]=entry.reactions.after;
    const application = {entry, markers:[], saved:false};
    applied.push(application);
    if (entry.conditions?.changed) {
        if (entry.conditions.create.length) application.markers = await entry.actor.createEmbeddedDocuments('ActiveEffect', entry.conditions.create,
            {...universalWrite,...(entry.conditions.create[0]._id?{keepId:true}:{})});
        if(entry.conditions.create.some(marker=>marker._id&&!application.markers.some(created=>created.id===marker._id)))
            throw Error('O Foundry alterou os identificadores dos efeitos registrados.');
        patch[TRACKED_PATH] = entry.conditions.after;
    }
    return {patch, application};
}

async function rollbackTargets(applied,journalId=null) {
    const unsettled = [];
    for (const {entry, markers, saved} of applied.reverse()) {
        try {
            if (saved) {
                if (Object.entries(entry.values).some(([key, value]) => readUniversalStat(entry.actor, key) !== value)) throw Error('O alvo foi alterado após a aplicação.');
                const patch = patchOf(Object.fromEntries(Object.keys(entry.values).map(key => [key, entry.observed.get(key)])));
                if(entry.reactions){
                    if(JSON.stringify(entry.actor.getFlag('multiverso-rpg',REACTION_FLAG)??null)!==JSON.stringify(entry.reactions.after))
                        throw Error('As reações mudaram depois da aplicação.');
                    Object.assign(patch,entry.reactions.before===null
                        ?{[`flags.multiverso-rpg.-=${REACTION_FLAG}`]:null}
                        :{[`flags.multiverso-rpg.${REACTION_FLAG}`]:entry.reactions.before});
                }
                if (entry.conditions?.changed) {
                    if (JSON.stringify(readTracked(entry.actor)) !== JSON.stringify(entry.conditions.after)) throw Error('As condições do alvo mudaram.');
                    patch[TRACKED_PATH] = entry.conditions.before;
                }
                await entry.actor.update({...patch,...restoreWounds(entry.actor,entry.woundCheckpoint),...journalReceipt(journalId,'rolledBack')},{...universalWrite,multiversoNotDamage:true});
            }
            if (markers.length) await entry.actor.deleteEmbeddedDocuments('ActiveEffect', markers.map(marker => marker.id),{...universalWrite});
        } catch (error) {
            console.error('Multiverso | Falha ao devolver alteração externa', error);
            unsettled.push(entry.actor.name);
        }
    }
    return unsettled;
}

export function universalRuntimeIssues(item, activation, {ignorePending = false, partySupport=false, markedTargets=null,event=null} = {}) {
    if (activation.action==='passiva') return [];
    const effective=event||partySupport?{action:activation.action,available:true}:abilityAction(item,activation.originalAction??activation.action);
    if(!effective.available)return ['A reação convertida só pode ser usada no próprio turno.'];
    if(activation.originalAction&&effective.action!==activation.action)return ['A categoria de ação mudou durante a ativação.'];
    activation={...activation,action:effective.action};
    const actor = item.parent;
    const issues = [];
    if(activation.ownEffect){
        const {step,present}=activation.ownEffect;
        const tracks=actor?.getFlag?.('multiverso-rpg','trackedDurations')??[];
        const live=new Set(Array.from(actor?.effects??[]).filter(effect=>!effect.disabled&&!effect.isSuppressed)
            .map(effect=>effect.getFlag('multiverso-rpg','trackingId')));
        const active=tracks.some(entry=>entry.sourceUuid===item.uuid&&entry.universalStep===step&&live.has(entry.id));
        if(active!==present)issues.push(present?'O efeito exigido precisa estar ativo.':'O efeito já está ativo.');
    }
    if (!actor?.isOwner || game.users?.activeGM?.id !== game.user?.id) issues.push('A aplicação experimental requer o mestre ativo e uma ficha editável.');
    if (actor) {
        issues.push(...universalRequirementIssues(activation,key=>readUniversalStat(actor,key)));
        if(partySupport){
            if(isActionBlocked(actor,activation.action))issues.push('Uma condição ativa impede esta ação de apoio.');
        }else if (activation.trigger && activation.trigger!=='manual') {
            if(isActionBlocked(actor,'livre'))issues.push('Uma condição ativa impede a ativação automática.');
        } else if (activation.action === 'reacao') {
            if (isActionBlocked(actor,'reacao')) issues.push('Uma condição ativa impede Reação.');
            const status = reactionStatus(actor);
            if (!status.ok) issues.push(status.reason==='not-combatant'?'O personagem não participa do combate.':'Reações indisponíveis.');
        } else {
            const status = actionStatus(actor, activation.action, game.combat, {ignorePending,exactMovement:effective.convertedMovement});
            if (!status.ok) issues.push(status.reason);
        }
    }
    if(activation.bond||activation.sharedUse)try{planBond(actor,item,activation,event,markedActors(actor,activation,markedTargets));}catch(error){issues.push(error.message);}
    const blocked=summonBlockReason(actor,item,activation.costs);
    if(blocked)issues.push(blocked);
    const remaining = new Map();
    const usage = universalUsage(actor,item,activation);
    if (!usage.ok) issues.push('Usos da ativação esgotados.');
    for (const cost of activation.costs) {
        const amount = remaining.get(cost.resource) ?? (actor&&readUniversalStat(actor,cost.resource));
        if (!Number.isFinite(amount) || amount < cost.value) issues.push(`Fluxo insuficiente: ${fluxById(actor,cost.resource)?.label??'Fluxo Extra'}.`);
        remaining.set(cost.resource, amount - cost.value);
    }
    try {markedActors(actor, activation, markedTargets);} catch (error) {issues.push(error.message);}
    if (activation.steps.some(step=>step.recipient==='area') && !globalThis.canvas?.scene) issues.push('Abra uma cena para posicionar a área.');
    issues.push(...universalAuraIssues(actor,activation));
    return [...new Set(issues)];
}

export async function runUniversalAbility(item, {skipAction = false, onlySlots = null, event = null, partySupport=false,activationId:requestedActivation=null} = {}) {
    let actor;
    const locked = [];
    let reservation;
    const applied = [];
    let sourceCommitted = false;
    let auraTemplate;
    let journalId;
    let authority;
    let narrative;
    let canceled=false;
    let publishCast;
    let auraResults=[];
    let cast;
    let journalActors=[];
    const moves=[],disarms=[],appliedDisarms=[];
    const movedTokens=[];
    const summons=[];
    const createdSummons=[];
    const endedEffects=[];
    const damageComponents=[];
    const otherRolls=[];
    try {
        actor = item.parent;
        if(onlySlots||skipAction&&!partySupport)throw Error('Gatilhos e execução parcial ainda estão indisponíveis para este cadastro experimental.');
        if(partySupport&&(event||actor?.type!=='npc'||!item.getFlag('multiverso-rpg','npcSupportEffectV1')||!game.user?.isGM))
            throw Error('A reserva coletiva pode ser usada apenas para uma ação de apoio do NPC, pelo mestre.');
        if (event && (!game.user?.isGM || game.users?.activeGM?.id !== game.user.id || !actor?.isOwner)) return false;
        const definition = structuredClone(universalAbilityOf(item));
        const plan = compileUniversalAbility(definition);
        if (!actor?.uuid || running.has(actor.uuid)) throw Error('A ficha já tem uma ativação em andamento ou está indisponível.');
        running.add(actor.uuid);
        locked.push(actor.uuid);
        const dialog = foundry.applications.api.DialogV2;
        const escape = foundry.utils.escapeHTML;
        const available = event?plan.activations.filter(activation=>universalTriggerMatches(activation,event)&&activation.id===event.activationId):
            manualActivationChoices(plan.activations).filter(choice=>!requestedActivation||choice.id===requestedActivation||
                choice.activations.some(activation=>activation.id===requestedActivation));
        if (!available.length) {
            if (event) return false;
            throw Error('Esta habilidade possui apenas ativações automáticas ou passivas.');
        }
        const eventKey = event ? `${item.id}:${event.activationId}` : null;
        const storedEvents = event?actor.getFlag('multiverso-rpg',eventFlag)?.[eventKey]:null;
        const previousEvents=Array.isArray(storedEvents)?storedEvents:storedEvents?[storedEvents]:[];
        if (event && previousEvents.includes(event.id)) return false;
        const activationId = event||available.length===1 ? available[0].id : await dialog.wait({
            window: {title: `Multiverso • ${definition.name}`},
            content: '<div class="mv-conf-original"><div class="mv-conf-top"><h2>Escolher ativação</h2></div><div class="mv-conf-inner"><ul>' + plan.preview.map(text => `<li>${escape(text)}</li>`).join('') + '</ul></div></div>',
            buttons: [...available.map((activation, index) => ({action: 'activate-' + index,
                label: escape(activation.label), callback: () => activation.id})),
                {action: 'cancel', label: 'Cancelar', callback: () => null}],
            rejectClose: false
        });
        const choice=available.find(entry=>entry.id===activationId);
        const selectedActivation = event?choice:resolveManualActivation(choice,key=>readUniversalStat(actor,key));
        if (!selectedActivation) return false;
        const preflight=universalRuntimeIssues(item,{...selectedActivation,costs:[],steps:[],area:null,bond:undefined,sharedUse:undefined},{partySupport});
        if(preflight.length)throw Error(preflight.join(' '));
        const shownAction=abilityAction(item,selectedActivation.action).action;
        const toOriginalCosts=costs=>costs.map(({resource,value})=>({resource,amount:value}));
        const confirmation=event?null:await confirmOriginalUse(item,actor,[{label:selectedActivation.label,costs:toOriginalCosts(selectedActivation.costs)}],[],{
            activationLabel:selectedActivation.label+(shownAction!==selectedActivation.action?' · '+effectiveActionLabel(shownAction):''),
            reinforcements:selectedActivation.options.map(option=>({...option,costs:toOriginalCosts(option.costs)}))
        });
        if(!event&&!confirmation)return false;
        const selectedOptions=new Set(confirmation?.reinforcements??[]);
        const activation = selectUniversalOptions(selectedActivation, selectedOptions);
        if(!event&&!partySupport){
            const effective=abilityAction(item,activation.action);
            activation.originalAction=activation.action;
            activation.action=effective.action;
            if(!effective.available)throw Error('A reação convertida só pode ser usada no próprio turno.');
            if(effective.action!==shownAction)throw Error('A categoria de ação mudou. Confirme a habilidade novamente.');
        }
        cast={item:item.name,img:item.img,description:activation.narrative?(item.system?.props?.[item.type==='tecnica'?'descricaotecnica':'descricaoskill']||item.system?.descricao):item.system?.descricao,source:actor.name,label:activation.label+(activation.originalAction&&activation.originalAction!==activation.action?' · '+effectiveActionLabel(activation.action):''),category:item.type==='skill'?'Skill':item.type==='tecnica'?'Técnica':'Habilidade',resistances:[]};
        if(confirmation)activation.costs=confirmation.costs.map(({resource,amount})=>({resource,value:amount}));
        if (!activation.steps.length&&!activation.bond&&!activation.narrative) throw Error('Nenhum efeito está habilitado com as opções escolhidas.');
        let issues,markedTargets;
        const startingTick = combatTick();
        if(confirmation&&!partySupport){
            const available=activation.action==='reacao'?reactionStatus(actor):actionStatus(actor,activation.action,game.combat,{exactMovement:activation.originalAction==='acao'&&activation.action==='movimento'});
            if(!available.ok)throw Error(available.reason??'Ação indisponível.');
            const outcome=await interceptSpell(item,activation.id);
            if(outcome==='blocked')throw Error('Uma conjuração já está sendo resolvida ou o turno mudou.');
            if(outcome){
                const reactive=activation.action==='reacao';
                reservation=reactive?reactionStatus(actor):beginAbilityAction(actor,activation.action,game.combat,{exactMovement:activation.originalAction==='acao'&&activation.action==='movimento'});
                if(!reservation.ok)throw Error(reservation.reason);
                const actorPatch=committedSpellPatch(actor,confirmation.costs);
                authority=await acquireUniversalAuthority();
                await verifyUniversalServerAuthority(authority);
                if(combatTick()!==startingTick)throw Error('O turno mudou durante a conjuração.');
                const paid=reactive?await spendReaction(actor,{actorPatch}):
                    await finishAbilityAction(actor,reservation,{success:true,actorPatch});
                reservation=null;
                if(!paid.ok)throw Error(paid.reason??'Não foi possível registrar a conjuração interrompida.');
                sourceCommitted=true;
                await announceInterruptedSpell(item,outcome);
                return true;
            }
        }
        const resumable = !event&&narrativeStoreAvailable()&&(activation.area||activation.route||activation.steps.some(step=>typeof step.condition?.duration?.amount==='string'&&/d\d/i.test(step.condition.duration.amount)||
            step.resistance||step.opposed||['narrative','teleport','summon','test','choice','contest','disarm'].includes(step.operation)||
            typeof step.value==='string'&&/d\d/i.test(step.value)));
        const narrativeContext=resumable?JSON.stringify({definition,id:activation.id,options:[...selectedOptions],costs:activation.costs,
            scene:globalThis.canvas?.scene?.id,tick:startingTick}):null;
        if(narrativeContext){
            narrative=readNarrativeDraft(item);
            if(narrative&&narrativeCommitted(actor,item,narrative)){
                await writeNarrativeDraft(item,narrative,null);
                ui.notifications.info('O rascunho já foi aplicado. Inicie uma nova ativação para repetir.');
                return true;
            }
            if(narrative){
                const compatible=narrative.context===narrativeContext;
                const choice=await dialog.wait({window:{title:'Multiverso • Ativação interrompida'},
                    content:compatible?'<p>Retomar as escolhas, rolagens e posições registradas?</p>':'<p>O cadastro, as escolhas, a cena ou o turno mudaram. Descarte o rascunho para começar de novo.</p>',
                    buttons:[...(compatible?[{action:'resume',label:'Retomar ativação',callback:()=>true}]:[]),
                        {action:'discard',label:'Descartar rascunho',callback:()=>false},
                        {action:'cancel',label:'Cancelar',callback:()=>null}],rejectClose:false});
                if(choice!==true&&choice!==false)return false;
                if(choice===false){await writeNarrativeDraft(item,narrative,null);narrative=null;}
            }
        }
        const previousCard=narrative?.decisions.castMessage?game.messages?.get(narrative.decisions.castMessage):null;
        if(previousCard?.getFlag('multiverso-rpg','universalCastItem')===item.uuid&&previousCard?.speaker?.actor===actor.id)
            cast.message=previousCard;
        const recorded = async (key,choose) => {
            if(narrative&&Object.hasOwn(narrative.decisions,key))return narrative.decisions[key];
            const value=await choose();
            if(value!=null&&narrativeContext){
                if(combatTick()!==startingTick)throw Error('O turno mudou antes de registrar a etapa.');
                const next={id:narrative?.id??crypto.randomUUID(),context:narrativeContext,
                    decisions:{...narrative?.decisions,[key]:value}};
                await writeNarrativeDraft(item,narrative??null,next);
                narrative=next;
            }
            return value;
        };
        const chained=activation.steps.some(step=>step.resultsWhen?.length||step.forEachHit||step.limitOnce||['test','choice','contest'].includes(step.operation));
        markedTargets=chained&&narrative?.decisions.markedTargets||captureUniversalTargets(actor,activation);
        issues=universalRuntimeIssues(item,activation,{partySupport,markedTargets,event});
        if(issues.length)throw Error(issues.join(' '));
        if(chained&&resumable&&markedTargets?.sceneId)
            await recorded('markedTargets',()=>({...markedTargets,tokens:markedTargets.tokens.map(({token,...identity})=>identity)}));
        const position = key => resumable?choose=>recorded(key,choose):null;
        let geometry = null;
        if (activation.steps.some(step=>step.recipient==='area')) {
            const {type,size,angle,width,anchor} = activation.area;
            geometry = await placeAreaPreview({type,value:size,unit:'m',angle,width:width?{value:width,unit:'m'}:null},
                {source:actor,anchorSource:anchor==='source',range:activation.range?{value:activation.range,unit:'m'}:null,
                    record:position('area')});
            if (!geometry){canceled=true;return false;}
        }
        let eventActor=null;
        if (event && activation.steps.some(step=>step.recipient==='eventTarget')) {
            if(!event.targetUuid)return false;
            eventActor=await fromUuid(event.targetUuid);
            if(eventActor?.documentName!=='Actor'||!eventActor.isOwner)return false;
        }
        const bondId=activation.bond||activation.sharedUse?crypto.randomUUID():null;
        const binding=bondId?planBond(actor,item,activation,event,markedActors(actor,activation,markedTargets),bondId):null;
        const weapon=activation.bond?.operation==='weapon'?await prepareBondWeapon(actor,binding.targets[0],activation.bond):null;
        if(activation.bond?.operation==='weapon'&&!weapon)return false;
        const route=activation.route?await planRoute(actor,activation.route,recorded):null;
        if(activation.route&&!route){canceled=true;return false;}
        if(route?.move)moves.push(route.move);
        const selection = collectRecipients(actor,activation,geometry,eventActor,markedTargets,
            activation.steps.some(step=>step.recipient==='bondTarget')?binding?.targets??[]:[],route?.actors??[]);
        if(resumable){
            const selected=JSON.stringify(selection.map(({actor,modes})=>[
                actor.uuid,[...modes].sort(),actor.system.toObject?.()??actor.system,
                [...(actor.effects??[])].map(effect=>[effect.id,effect.disabled,effect.isSuppressed,effect._stats?.modifiedTime]),
                [...(actor.items??[])].map(entry=>[entry.id,entry._stats?.modifiedTime]),
                actor.getFlag('multiverso-rpg',REACTION_FLAG)??null
            ]).sort(([left],[right])=>left.localeCompare(right)));
            const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(selected));
            const signature=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
            if(await recorded('targets',()=>signature)!==signature)
                throw Error('Os alvos ou as fichas do rascunho mudaram. Confira a seleção ou descarte o rascunho.');
        }
        if(chained)selection.splice(1,selection.length-1,...selection.slice(1).sort((a,b)=>a.actor.uuid.localeCompare(b.actor.uuid)));
        const targets = selection.slice(1).map(entry=>entry.actor);
        if (targets.some(target => running.has(target.uuid))) throw Error('Outra ativação já está alterando um dos alvos.');
        for (const target of targets) {running.add(target.uuid);locked.push(target.uuid);}
        const recipients = selection.map(({actor,modes})=>({...prepareActor(actor,item),modes}));
        const source = recipients[0],sourceRouteConditions=[];
        if(route)source.teleport=route.mode==='map'?'route':'manual';
        const sourceLedger=new Map(), usedBranches=new Set(), defenseDebits=new Map(), verifiedAttacks=[], displayedAttacks=[];
        const expectedUsage = universalUsage(actor,item,activation);
        const reaction = activation.action === 'reacao'&&!partySupport;
        const reactionPayer=reaction?summonActionOwner(actor,'reacao',game.combat):null;
        reservation = event||partySupport ? {ok:true,prepared:false} : reaction ? reactionStatus(actor) : beginAbilityAction(actor,activation.action,game.combat,{exactMovement:activation.originalAction==='acao'&&activation.action==='movimento'});
        if (!reservation.ok) throw Error(reservation.reason);
        const evaluate = async formula => {
            if (!/d\d/i.test(formula)) return evaluateArithmetic(formula);
            const roll = await new Roll(formula.replace(/,/g, '.')).evaluate();
            return {total:roll.total,roll:roll.toJSON()};
        };
        const defaultOrigin = itemDamageOrigin(item)??'fisico';
        for (const entry of recipients) {
            const own = entry === source;
            const steps = activation.steps.filter(step => entry.modes.has(step.recipient ?? 'self') &&
                (!activation.area?.persistence || step.recipient!=='area')).map(step=>
                    route&&step.recipient==='routeTarget'&&step.operation==='damage'&&step.opposed&&!step.forEachHit?
                        {...step,hits:route.actors.filter(target=>target.uuid===entry.actor.uuid).length}:step);
            const conditionSteps = [];
            const periods=[];
            const rolledSteps=new Map();
            entry.outcomes=own?sourceLedger:new Map();
            const keyFor=(type,...parts)=>JSON.stringify([entry.actor.uuid,type,...parts]);
            const runRequest=async (key,target,execute,fields)=>{
                const requestId=await recorded(key+'-request',()=>crypto.randomUUID());
                const result=await recorded(key,async()=>{
                    const answer=await execute({item,source:actor,target,cast,requestId,...fields,
                        onCard:message=>recorded('castMessage',()=>message.id)});
                    if(answer?.paused)throw Error('A etapa expirou. Retome a ativação para continuar com os resultados já registrados.');
                    return answer;
                });
                if(result==null)canceled=true;
                return result;
            };
            const localRoll=async (key,roller,test,options)=>{
                const value=await recorded(key,async()=>{
                    const scope='multiverso-rpg';
                    const draftId=narrative?.id;
                    const messages=globalThis.game?.messages?.contents??[];
                    const stored=draftId&&messages.find(message=>{
                        const flag=message.getFlag(scope,'universalStageRoll');
                        return flag?.draft===draftId&&flag.key===key&&flag.actorUuid===roller.uuid&&message.author?.isGM===true;
                    });
                    const roll=stored?.rolls?.[0]??(await rollOriginalResistance(roller,testLabel(test),null,{
                        ...options,messageFlags:{[scope]:{universalTestRoll:true,
                            ...(draftId?{universalStageRoll:{draft:draftId,key,actorUuid:roller.uuid}}:{})}}
                    }))?.roll;
                    return Number.isFinite(roll?.total)?rollData(roll):null;
                });
                return typeof value==='number'?{total:value}:value;
            };
            entry.values = await planUniversalResourceChanges({...activation, steps, costs: own ? activation.costs : []},
                entry.stats, async (formula,step,index)=>{
                    if(!/d\d/i.test(formula))return evaluate(formula);
                    const result=await recorded(keyFor('dice',step.id,index,formula),()=>evaluate(formula));
                    if(result?.roll){
                        const roll=Roll.fromData(result.roll);
                        if(step.operation==='damage')rolledSteps.set(step.id+':'+index,roll);
                        else otherRolls.push({name:entry.actor.name,label:activation.label,roll});
                    }
                    return typeof result==='number'?result:result.total;
                }, {
                    sourceStats: source.stats, sourceLedger,outcomeLedger:entry.outcomes,usedBranches,allResultSteps:activation.steps,
                    targetCount: targets.length,inCombat:!!game.combat?.started,
                    damageFormulaFor:(step,formula,result)=>{
                        if(step.recipient!=='routeTarget'||!route?.critical||!result?.critical)return formula;
                        const base=formula??String(step.value),rule=route.critical;
                        if(rule.mode==='multiplier')return '('+base+') * '+rule.multiplier;
                        const extra=criticalDamageBonusDie(base);return extra?'('+base+') + ('+extra+')':base;
                    },
                    eventDamage: event?.amount,
                    resistance:(test,dc,index)=>runRequest(keyFor('resistance',test.id,dc,...(index==null?[]:[index])),entry.actor,requestUniversalResistance,{test,dc}),
                    requestDc:(step,index)=>recorded(keyFor('manual-dc',step.id,index),()=>dialog.wait({
                        window:{title:item.name+' · DT'},
                        content:'<p>'+escape(entry.actor.name)+'</p><label>DT definida pelo mestre<input name="mv-manual-dc" type="number" min="1" step="1" required></label><p>Confira os limites da habilidade antes de confirmar.</p>',
                        buttons:[{action:'cancel',label:'Cancelar',callback:()=>null},{action:'confirm',label:'Confirmar DT',default:true,
                            callback:(_event,_button,window)=>{
                                const value=window.element.querySelector('[name="mv-manual-dc"]').valueAsNumber;
                                return Number.isSafeInteger(value)&&value>0?value:null;
                            }}],rejectClose:false
                    })),
                    performTest:(step,dc,index)=>step.check.dc==='gm'?
                        localRoll(keyFor('manual-test',step.id,index),step.check.subject==='source'?actor:entry.actor,step.check.name,{silent:true}):runRequest(keyFor('test',step.id,dc,index),step.check.subject==='source'?actor:entry.actor,
                        requestUniversalResistance,{test:{id:step.id,name:step.check.name},dc}),
                    choose:async(step,index)=>{
                        const target=step.choiceSubject==='recipient'?entry.actor:actor;
                        const key=keyFor('choice',step.id,index);
                        const id=step.privateChoice?await recorded(key,async()=>{
                            const request=await recorded(key+'-private-id',()=>crypto.randomUUID());
                            return requestPrivateChoice(request,target,{title:item.name,reason:activation.label+' · '+target.name,choices:step.choices});
                        }):await runRequest(key,target,requestUniversalChoice,{choices:step.choices});
                        const label=step.choices.find(option=>option.id===id)?.label;
                        if(label){
                            if(step.privateChoice)(entry.privateChoices??=[]).push(label);
                            else (entry.hits??=[]).push('Escolha: '+label);
                        }
                        return id;
                    },
                    onFluxChange:()=>{cast.resourceChanged=true;},
                    onOutcome:(step,outcome)=>{if(outcome==='none'&&step.condition)(entry.avoided??=[]).push(step.condition.name);},
                    onResistance: result => {
                        entry.resistances.push(result);
                        const tested=result.source?actor:entry.actor;
                        const reference=result.source?entry.actor.uuid+':'+result.testId:result.testId;
                        if(!cast.resistances.some(value=>value.targetUuid===tested.uuid&&value.testId===reference))
                            cast.resistances.push({...result,target:tested.name,targetUuid:tested.uuid,testId:reference,label:result.test});
                    },
                    onCondition: step => (step.applyTo==='source'?sourceRouteConditions:conditionSteps).push(step),
                    onPeriodic:(step,amount,formula)=>{
                        const bonus=step.operation==='damage'?conditionDamageBonus(actor):0;
                        periods.push({step,amount:Math.max(0,amount+bonus),formula:formula&&bonus?'max(0, ('+formula+') + ('+bonus+'))':formula,
                            origin:step.operation==='damage'?(step.damageOrigin??defaultOrigin):null});
                    },
                    oppose: async (step,index)=>{
                        const {defense,tie,native,blockReduction,advantageOption,counterattack,mode}=step.opposed;
                        const options={silent:false,withoutConsumption:true};
                        const attackAdvantage=step.operation==='damage'&&(activation.selectedOptions.has(advantageOption)||incomingAttackAdvantage(entry.actor));
                        const delivery=activation.area||step.recipient==='area'?'area':step.damageType==='psiquico'?'mental':step.opposed.delivery;
                        const profile={mode,origin:step.damageOrigin??defaultOrigin,...(delivery?{delivery}:{})};
                        const attackAdjustment=step.operation==='damage'?bondAttackModifier(actor,entry.actor,profile):0;
                        const hitRecord=(result,defenseRoll,defenseLabel)=>{
                            const record={step:step.id,index,profile,targetUuid:entry.actor.uuid,result,entry:entry.actor.name,
                                roll:attack,defenseRoll,defenseLabel,label:step.operation==='contest'?'Disputa':undefined};
                            displayedAttacks.push(record);
                            if(step.operation==='damage')verifiedAttacks.push(record);
                            return result;
                        };
                        const attack=await localRoll(keyFor('attack',step.id,index,attackAdvantage,attackAdjustment),actor,step.opposed.attack,{...options,attackAdvantage,attackAdjustment});
                        if(!attack)return null;
                        const criticalThreshold=step.operation==='contest'?Infinity:route?.critical?.threshold??step.opposed.criticalThreshold;
                        const automatic=step.operation==='damage'&&step.opposed.defenseWindow!=='manual'&&
                            (specialDefenseAvailable(entry.actor,profile)||mappedDefenseAvailable(actor,entry.actor)&&route?.mode!=='manual');
                        if(native||automatic){
                            const state=reactionStatus(entry.actor);
                            const payer=summonActionOwner(entry.actor,'reacao',game.combat);
                            const count=defenseDebits.get(payer.uuid)?.count??0;
                            const reserved=payer.uuid===reactionPayer?.uuid?1:0;
                            const remaining=state.current-count-reserved;
                            if(state.outside||!state.ok||remaining<1||isActionBlocked(entry.actor,'reacao')){
                                (entry.hits??=[]).push(`Golpe ${index+1}: ${attack.total}, sem reação disponível`);
                                return hitRecord(attackResult(attack,undefined,{hit:true,criticalThreshold}));
                            }
                            const result=await recorded(keyFor('native',step.id,index,attack.total,remaining),async()=>{
                                if(automatic){
                                    const id=await recorded(keyFor('defense-id',step.id,index),()=>crypto.randomUUID());
                                    const reply=await requestCombatDefense({source:actor,target:entry.actor,item,attack:attack.total,id,available:remaining,profile});
                                    if(!reply)throw Error('Defesa pendente. Retome a ativação ou use o fluxo manual.');
                                    if(reply.choice!=='manual')return reply;
                                    const type=native??'esquiva';
                                    const rolled=await rollDefense(entry.actor,type,{attack:attack.total,preview:true,available:remaining});
                                    return rolled.ok?{...rolled,choice:type}:null;
                                }
                                const outcome=await rollDefense(entry.actor,native,{attack:attack.total,preview:true,available:remaining});
                                return outcome.ok?{...outcome,choice:native}:null;
                            });
                            if(!result)return null;
                            if(result.choice==='pass')return hitRecord(attackResult(attack,undefined,{hit:true,criticalThreshold}));
                            if(result.special)return hitRecord({...attackResult(attack,result.total,{hit:!result.cancelled,criticalThreshold}),
                                ...(result.redirectUuid?{redirectUuid:result.redirectUuid,
                                    originalCritical:attackResult(attack,undefined,{hit:true,criticalThreshold}).critical}:{} )}, result.roll?Roll.fromData(result.roll):undefined,result.label);
                            const defenseMode=result.choice??native;
                            const defenseRoll=result.roll&&!result.published?Roll.fromData(result.roll):undefined;
                            defenseDebits.set(payer.uuid,{payer,count:count+1});
                            (entry.hits??=[]).push(`Golpe ${index+1}: ${attack.total} contra ${defenseMode} ${result.total} (${result.succeeded?'defendido':result.partial?'defesa parcial':'defesa falhou'})`);
                            return hitRecord(attackResult(attack,result.total,{hit:!result.succeeded,half:defenseMode==='esquiva'&&result.partial,
                                reduction:defenseMode==='bloqueio'&&!result.succeeded?Math.max(blockReduction??0,naturalFailedBlockReduction(entry.actor)):0,criticalThreshold}),
                                defenseRoll,defenseMode==='esquiva'?'Esquiva':'Bloqueio');
                        }
                        const defender=await localRoll(keyFor('defense',step.id,index),entry.actor,defense,{...options,counterattack});
                        if(!defender)return null;
                        const hit=attack.total>defender.total||(tie==='attacker'&&attack.total===defender.total);
                        const label=step.operation==='contest'?'Disputa':'Golpe '+(index+1);
                        const resolved=attackResult(attack,defender.total,{hit,criticalThreshold});
                        const natural=Number.isFinite(resolved.natural)?' · d20 '+resolved.natural:'';
                        (entry.hits??=[]).push(`${label}: ${attack.total} contra ${defender.total} (${resolved.critical?'crítico':hit?'sucesso':'falha'})${natural}`);
                        return hitRecord(resolved,defender,'Defesa');
                    },
                    disarm:async step=>{
                        const plan=await planDisarm(entry.actor,choose=>recorded(keyFor('disarm',step.id),choose));
                        if(!plan)return false;
                        if(!disarms.some(entry=>entry.item.uuid===plan.item.uuid))disarms.push(plan);
                        (entry.hits??=[]).push('Desarmar '+plan.item.name);
                        return true;
                    },
                    teleport: async step=>{
                        if(route?.mode==='manual'||(!canvas?.scene&&step.movementMode==='safeWalk')){
                            const result=await recorded(keyFor('narrative-move',step.id),()=>dialog.wait({
                                window:{title:'Deslocamento em teatro da mente'},
                                content:`<p>Indique na narrativa um espaço válido a até ${step.distance} m para ${escape(entry.actor.name)}.</p>`,
                                buttons:[{action:'confirm',label:'Confirmar deslocamento',callback:()=>true},
                                    {action:'cancel',label:'Cancelar',callback:()=>null}],rejectClose:false
                            }));
                            if(!result)throw Error('Deslocamento narrativo não confirmado.');
                            (entry.hits??=[]).push('Deslocamento narrativo de até '+step.distance+' m');
                            return;
                        }
                        const move=await planUniversalTeleport(entry.actor,step,position(keyFor('move',step.id)));
                        if(moves.some(previous=>previous.token.uuid===move.token.uuid))throw Error('Só é possível deslocar cada token uma vez por ativação.');
                        moves.push(move);
                        entry.teleport=move.mode;
                    },
                    summon:async step=>{summons.push(await planUniversalSummon(entry.actor,step,position(keyFor('summon',step.id))));entry.summon=true;},
                    decide: async step => {
                        const choice=await recorded(keyFor('decision',step.id),async()=>{const answer=await dialog.wait({
                            window:{title:'Multiverso • Decisão do mestre'},
                            content:`<p><b>${escape(entry.actor.name)}</b></p><p>${escape(step.instruction)}</p>`,
                            buttons:[{action:'approve',label:'Aprovar etapa',callback:()=>'approve'},
                                {action:'skip',label:'Pular etapa',callback:()=>'skip'},
                                {action:'cancel',label:'Cancelar ativação',callback:()=>'cancel'}],rejectClose:false
                        });return ['approve','skip'].includes(answer)?answer:null;});
                        if(choice==='approve'||choice===true)return true;
                        if((choice==='skip'||choice===false)&&!step.requiredDecision)return false;
                        canceled=true;return null;
                    },
                    manualDamage:(amount,step,index,formula,outcome,defense)=>{
                        const origin=step.damageOrigin??defaultOrigin;
                        const bonus=conditionDamageBonus(actor);
                        const redirected=defense?.redirectUuid===actor.uuid;
                        damageComponents.push({target:redirected?actor:entry.actor,sourceUuid:redirected?entry.actor.uuid:actor.uuid,
                            step,origin,outcome,amount,formula,bonus,roll:rolledSteps.get(step.id+':'+index)});
                    }
                });
            entry.conditionSteps=conditionSteps;entry.periods=periods;
        }
        source.conditionSteps.push(...sourceRouteConditions);
        for(const entry of recipients)if(entry.conditionSteps.length||entry.periods.length)
            entry.conditions=planUniversalConditions(entry.actor,item,entry.conditionSteps,entry.periods);
        if (!event&&(moves.length || summons.length||route||disarms.length)) {
            const rows = recipients.map(entry => {
                const results = entry.resistances.map(r => escape(`${r.test}: ${r.total}/${r.dc} (${r.passed ? 'sucesso' : 'falha'})`));
                const changes = Object.entries(entry.values).map(([key, value]) => escape(`${key.toUpperCase()}: ${entry.observed.get(key)} → ${value}`));
                const conditions = (entry.conditions?.messages ?? []).map(escape);
                if(entry.teleport)conditions.push(route?'Percorrer '+route.distance.toFixed(2)+' m':entry.teleport==='safeWalk'?'Mover pelo trajeto indicado':'Teletransportar ao destino indicado');
                if(entry.summon)conditions.push('Invocar criatura no destino indicado');
                if(activation.area?.persistence && entry.modes?.has('area'))conditions.push('Dentro da aura');
                return `<li><strong>${escape(entry.actor.name)}</strong> — ${[...results,...(entry.hits??[]).map(escape),...changes,...conditions].join(', ') || 'Sem alteração'}</li>`;
            });
            const confirm = await dialog.wait({window:{title:'Multiverso • Confirmar resultados'},
                content:'<div class="mv-conf-original"><div class="mv-conf-top"><h2>Conferir resultados</h2></div><div class="mv-conf-inner"><ul>'+rows.join('')+'</ul></div></div>', rejectClose:false,
                buttons:[{action:'apply',label:'Aplicar',callback:()=>true},{action:'cancel',label:'Cancelar',callback:()=>false}]});
            if (!confirm){canceled=true;return false;}
        }
        issues = universalRuntimeIssues(item, activation, {ignorePending: reservation.prepared,partySupport,markedTargets,event});
        if (issues.length) throw Error(issues.join(' '));
        if (combatTick() !== startingTick) throw Error('O turno mudou durante a ativação.');
        if (JSON.stringify(definition) !== JSON.stringify(universalAbilityOf(item))) throw Error('O cadastro mudou durante a ativação.');
        if (!sameRecipients(selection,collectRecipients(actor,activation,geometry,eventActor,markedTargets,activation.steps.some(step=>step.recipient==='bondTarget')?binding?.targets??[]:[],route?.actors??[]))) throw Error('Os alvos mudaram durante a ativação.');
        for (const entry of recipients) assertFresh(entry);
        authority=await acquireUniversalAuthority();
        verifyUniversalAuthority(authority);
        if(narrative&&(narrativeCommitted(actor,item,narrative)||JSON.stringify(readNarrativeDraft(item))!==JSON.stringify(narrative)))
            throw Error('As decisões narrativas já foram concluídas ou mudaram em outra sessão.');
        const liveBinding=bondId?planBond(actor,item,activation,event,markedActors(actor,activation,markedTargets),bondId):null;
        if(binding&&JSON.stringify(binding.targets.map(a=>a.uuid))!==JSON.stringify(liveBinding.targets.map(a=>a.uuid)))
            throw Error('O destinatário do vínculo mudou durante a ativação.');
        if(route){
            if(JSON.stringify(routeWeapon(actor,activation.route))!==JSON.stringify(route.critical))throw Error('A regra de crítico da arma mudou durante o percurso.');
            route.move?.validate();
        }
        if(weapon)assertBondWeapon(weapon,activation.bond);
        const requirementIssues=universalRequirementIssues(activation,key=>readUniversalStat(actor,key));
        if(requirementIssues.length)throw Error(requirementIssues.join(' '));
        for(const entry of recipients)assertFresh(entry);
        const bleeding=event?null:await planBleedingAction(actor,patchOf(source.values));
        const spentFluxes=Object.keys(universalResources).filter(resource=>Object.hasOwn(source.values,resource)&&source.values[resource]<readUniversalStat(actor,resource));
        const bindingBlock=summonBlockReason(actor,item.type,spentFluxes.map(resource=>({resource,value:1})));
        if(bindingBlock)throw Error(bindingBlock);
        if(bleeding?.incapacitated){
            if(bleeding.patch)await actor.update(bleeding.patch);
            await announceBleedingAction(actor,bleeding).catch(error=>console.error('Multiverso | aviso de Sangramento',error));
            if(narrative)await writeNarrativeDraft(item,narrative,null,authority);
            throw Error('O Sangramento incapacitou o personagem antes da ação.');
        }
        if(bleeding?.patch){
            void source.stats.pv;
            source.values.pv=bleeding.patch['system.pv_atual'];
        }
        assertFresh(source);
        const extraPayers=[];
        for(const {payer,count} of defenseDebits.values()){
            const existing=recipients.find(entry=>entry.actor.uuid===payer.uuid);
            const entry=existing??{...prepareActor(payer,item),values:{}};
            entry.reactions=planReactionDebit(payer,count);
            assertFresh(entry);
            if(!existing)extraPayers.push(entry);
        }
        const changes=[...recipients.slice(1),...extraPayers].filter(entry=>Object.keys(entry.values).length||entry.conditions?.changed||entry.reactions);
        for(const entry of changes)entry.woundCheckpoint=woundCheckpoint(entry.actor,entry.values.pv);
        const auraPlan=activation.area?.persistence?{castId:foundry.utils.randomID(),scene:canvas.scene}:null;
        if(auraPlan)auraPlan.data=universalAuraData({geometry,scene:auraPlan.scene,item,source:actor,activation,castId:auraPlan.castId});
        if(journalAvailable()&&(changes.length||source.conditions?.changed||moves.length||summons.length||auraPlan||disarms.length)){
            const markerIds=entry=>(entry.conditions?.create??[]).map(marker=>{
                marker._id=foundry.utils.randomID();
                return {id:marker._id,trackingId:marker.flags['multiverso-rpg'].trackingId};
            });
            journalActors=[actor,...changes.map(entry=>entry.actor)];
            journalId=await beginUniversalJournal(actor,changes.map(entry=>({
                uuid:entry.actor.uuid,
                before:Object.fromEntries(Object.keys(entry.values).map(key=>[statKey(key),entry.observed.get(key)])),
                after:Object.fromEntries(Object.entries(entry.values).map(([key,value])=>[statKey(key),value])),
                ...(entry.conditions?.changed?{conditions:{before:entry.conditions.before,after:entry.conditions.after,markers:markerIds(entry),retire:entry.conditions.retire}}:{}),
                ...(entry.reactions?{reactions:entry.reactions}:{}),
                ...(entry.woundCheckpoint?{woundCheckpoint:entry.woundCheckpoint}:{})
            })),markerIds(source),{
                sourceRetire:source.conditions?.retire??[],
                gear:disarms.map(({item,actorUuid})=>({uuid:item.uuid,actorUuid})),
                moves:moves.map(({token,sceneId,before,after})=>({uuid:token.uuid,sceneId,before,after})),
                creations:[...summons.map(summon=>({sceneId:summon.scene.id,kind:'summon',castId:summon.id})),
                    ...(auraPlan?[{sceneId:auraPlan.scene.id,kind:'aura',castId:auraPlan.castId}]:[])]
            });
        }
        for(const {item,actorUuid} of disarms){
            verifyUniversalAuthority(authority);
            if(!item.isOwner||item.parent?.uuid!==actorUuid||!item.system.equipado)throw Error('A arma a desarmar mudou.');
            await item.update({'system.equipado':false,...journalReceipt(journalId,'disarm')});
            appliedDisarms.push(item);
        }
        for(const move of moves){
            verifyUniversalAuthority(authority);
            assertTeleportFresh(move);
            if(journalId)await move.token.update(journalReceipt(journalId,'move'));
            verifyUniversalAuthority(authority);
            assertTeleportFresh(move);
            await applyUniversalTeleport(move,move.after);
            movedTokens.push(move);
        }
        for (const entry of changes) {
            verifyUniversalAuthority(authority);
            if (!Object.keys(entry.values).length && !entry.conditions?.changed && !entry.reactions) continue;
            assertFresh(entry);
            const {patch,application} = await preparePatch(entry,applied);
            verifyUniversalAuthority(authority);
            await entry.actor.update({...patch,...journalReceipt(journalId,'applied')},{...universalWrite});
            application.saved = true;
        }
        assertFresh(source);
        verifyUniversalAuthority(authority);
        if (combatTick() !== startingTick || game.users?.activeGM?.id !== game.user?.id) throw Error('O turno ou o mestre ativo mudou antes da gravação final.');
        const patch={...liveBinding?.patch,...bondWeaponPatch(weapon),...(source.reactions?{[`flags.multiverso-rpg.${REACTION_FLAG}`]:source.reactions.after}:{})};
        verifyUniversalAuthority(authority);
        for(const summon of summons){
            if(canvas.scene?.id!==summon.scene.id||combatTick()!==startingTick||game.users?.activeGM?.id!==game.user.id)
                throw Error('A cena, o turno ou o mestre ativo mudou antes da invocação.');
            validateSummonPlacement(summon.scene,summon.data,actor,summon.placement);
            if(journalId)summon.data.flags['multiverso-rpg'].universalSummon.journalId=journalId;
            verifyUniversalAuthority(authority);
            const [created]=await summon.scene.createEmbeddedDocuments('Token',[summon.data]);
            if(!created)throw Error('O Foundry não criou o token invocado.');
            createdSummons.push(created);
            patch[`flags.multiverso-rpg.universalSummonCasts.${summon.id}`]=created.getFlag('multiverso-rpg','universalSummon')?.link?{tokenUuid:created.uuid}:true;
        }
        Object.assign(patch,journalReceipt(journalId,'committed'));
        const usage = universalUsage(actor,item,activation);
        if (usage.period!==expectedUsage.period) throw Error('O período de recarga mudou durante a ativação.');
        Object.assign(patch,universalUsagePatch(usage));
        if (auraPlan) {
            const {castId,scene,data}=auraPlan;
            if(journalId)data.flags['multiverso-rpg'].persistentArea.journalId=journalId;
            verifyUniversalAuthority(authority);
            [auraTemplate]=await scene.createEmbeddedDocuments('MeasuredTemplate',[data]);
            if(!auraTemplate)throw Error('Não foi possível criar a aura.');
            auraTemplate=persistentAuraDocument(auraTemplate);
            patch[`flags.multiverso-rpg.universalAuraCasts.${castId}`]=true;
            assertFresh(source);
            if (combatTick()!==startingTick || canvas.scene?.id!==geometry.sceneId ||
                game.users?.activeGM?.id!==game.user?.id) throw Error('O turno, a cena ou o mestre ativo mudou.');
        }
        if(event){
            const stored=actor.getFlag('multiverso-rpg',eventFlag)?.[eventKey];
            const latest=Array.isArray(stored)?stored:stored?[stored]:[];
            if(latest.includes(event.id))throw Error('O evento já foi confirmado em outra sessão.');
            patch[`flags.multiverso-rpg.${eventFlag}.${eventKey}`]=[...latest.slice(-31),event.id];
        }
        if(narrative)Object.assign(patch,narrativeCommitPatch(item,narrative));
        if (reaction && isActionBlocked(actor,'reacao')) throw Error('Uma condição ativa impede Reação.');
        verifyUniversalAuthority(authority);
        await verifyUniversalServerAuthority(authority);
        if(narrative&&(narrativeCommitted(actor,item,narrative)||readNarrativeDraft(item)?.id!==narrative.id))
            throw Error('O rascunho mudou ou já foi aplicado. Confira a ficha antes de repetir.');
        assertFresh(source);
        if(combatTick()!==startingTick)throw Error('O turno mudou antes da gravação final.');
        const finalUsage=universalUsage(actor,item,activation);
        if(finalUsage.period!==usage.period||finalUsage.used!==usage.used)throw Error('Os usos mudaram antes da gravação final.');
        publishCast=async()=>{
            if(globalThis.ChatMessage?.create){
                try{
                    cast.attacks=displayedAttacks;
                    cast.otherRolls=otherRolls;
                    const manualDamage=makeUniversalDamageCards(damageComponents,actor,activation.label);
                    const byActor=new Map();
                    for(const damage of manualDamage){if(!byActor.has(damage.actorUuid))byActor.set(damage.actorUuid,[]);byActor.get(damage.actorUuid).push(damage);}
                    cast.damageBlocks=await Promise.all(Array.from(byActor,async ([uuid,entries])=>[uuid,await renderManualDamageRows(entries)]));
                    cast.damageNames=new Map(manualDamage.map(entry=>[entry.actorUuid,entry.actorName]));
                    const summary=recipients.map(entry=>{
                        const conditions=(entry.conditions?.messages??[]).map(message=>{
                            const active=entry.conditions.after.find(effect=>message===effect.name+' aplicada'||message===effect.name+' renovada');
                            if(!active)return message;
                            const unit=active.mode==='rounds'?'rodada':'turno';
                            const duration=active.mode==='scene'?'até o fim da cena':active.mode==='manual'?'até encerrar':active.mode==='combat'?'até o fim do combate':active.mode==='sustained'?'enquanto sustentada':
                                active.total+' '+unit+(active.total===1?'':'s')+(active.narrativeDuration?' narrativas':'');
                            return message+' · '+duration;
                        });
                        const avoided=entry.avoided??[];
                        if(!conditions.length&&!avoided.length)return '';
                        const group=(heading,lines)=>lines.length?'<p><strong>'+heading+'</strong><br>'+lines.map(escape).join('<br>')+'</p>':'';
                        return '<section class="mv-cast-effects"><h4>'+escape(entry.actor.name)+'</h4>'+
                            group('Condições aplicadas',conditions)+group('Condições evitadas',avoided)+'</section>';
                    }).join('');
                    if(event&&!cast.message&&!cast.resourceChanged&&!summary&&!otherRolls.length&&!manualDamage.length&&!displayedAttacks.length)return;
                    const details=summary?'<details class="mv-compact-description"><summary>Condições</summary>'+summary+'</details>':'';
                    const data={content:universalCastMarkup(cast,details+await renderAuraResults(auraResults)),
                        rolls:[...otherRolls.map(entry=>entry.roll),...displayedAttacks.flatMap(entry=>entry.defenseRoll instanceof Roll?[entry.defenseRoll]:[]),
                            ...manualDamage.flatMap(entry=>entry.roll?[entry.roll]:entry.componentRolls),...auraResults.flatMap(result=>result.rolls)],
                        flags:{'multiverso-rpg':{...damageFlag([...manualDamage,...auraResults.flatMap(result=>result.manual)]),universalCast:true,
                            ...(chained?{universalStageResults:recipients.map(entry=>({actorUuid:entry.actor.uuid,steps:Object.fromEntries([...entry.outcomes].filter(([id])=>!activation.steps.some(step=>step.id===id&&step.privateChoice)))}))}:{})}}};
                    if(cast.message)await cast.message.update(data);
                    else await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),...data});
                    const privateChoices=recipients.filter(entry=>entry.privateChoices?.length);
                    if(privateChoices.length){
                        await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),whisper:[game.user.id],
                            content:'<section class="mv-chat-effect"><h3>'+escape(item.name)+'</h3>'+privateChoices.map(entry=>
                                '<p><strong>'+escape(entry.actor.name)+'</strong></p><ul>'+entry.privateChoices.map(label=>'<li>'+escape(label)+'</li>').join('')+'</ul>'
                            ).join('')+'</section>'});
                    }
                }catch(error){console.error('Multiverso | publicar utilização',error);ui.notifications.warn('A habilidade foi utilizada, mas o card não pôde ser publicado.');}
            }
        };
        Object.assign(patch,(await preparePatch(source,applied)).patch);
        verifyUniversalAuthority(authority);
        const result = reaction ? await spendReaction(actor,{actorPatch:patch,quantity:reactionPayer===actor?1+(defenseDebits.get(actor.uuid)?.count??0):1,writeOptions:{...universalWrite}})
            : await finishAbilityAction(actor, reservation, {success: true, actorPatch: patch,writeOptions:{...universalWrite},bleedingHandled:true});
        reservation = null;
        if (!result.ok) throw Error(reaction?'Reação indisponível antes da gravação final.':result.reason);
        sourceCommitted = true;
        if(bleeding)await announceBleedingAction(actor,bleeding).catch(error=>console.error('Multiverso | aviso de Sangramento',error));
        for(const entry of recipients){
            const retired=await removeRecordedMarkers(entry.actor,entry.conditions?.retire??[],authority);
            for(const effect of retired)endedEffects.push({actor:entry.actor,effect});
        }
        if (auraTemplate) {
            try{
                await reconcilePersistentArea(auraTemplate);
                const ids=auraTemplate.getFlag('multiverso-rpg','persistentArea')?.insideTokenIds??[];
                auraResults=await rollInitialAuraDamage(auraTemplate,ids.map(id=>auraTemplate.parent.tokens.get(id)));
            }
            catch(error){console.error('Multiverso | Inicialização da aura universal',error);ui.notifications.warn('Aura criada. Aguarde nova atualização da área.');}
        }
        if(journalId)await clearUniversalJournal(journalId,[...journalActors,...moves.map(move=>move.token),...appliedDisarms]);
        if(narrative)await writeNarrativeDraft(item,narrative,null,authority);
        if(weapon)await publishBondWeapon(actor,weapon.receipt).catch(error=>{console.error('Multiverso | Publicação de ataque vinculado',error);ui.notifications.warn('O ataque foi debitado e está pendente de publicação.');});
        await publishCast();
        for(const attack of verifiedAttacks.filter(attack=>attack.profile.mode)){
            const id=`universal-ataque:${journalId??narrative?.id??cast.message?.id??crypto.randomUUID()}:${attack.step}:${attack.index}:${attack.targetUuid}`;
            const profile={id,targetUuid:attack.targetUuid,attack:attack.profile};
            for(const type of ['ataque',attack.result.hit?'ataque_acertado':'ataque_errado',...(attack.result.critical?['ataque_critico']:[])])
                Hooks.callAll?.('multiversoVerifiedAbilityEvent',actor,{...profile,type});
        }
        if (!event) ui.notifications.info(`${activation.label} aplicada.`);
        return true;
    } catch (error) {
        if(journalCommitted(actor,journalId))sourceCommitted=true;
        if(sourceCommitted){
            console.error('Multiverso | Ativação confirmada com finalização pendente',error);
            await publishCast?.();
            if(journalId){
                try{
                    await verifyUniversalServerAuthority(authority);
                    const {blocked}=await recoverUniversalExecution(journalId,authority);
                    if(blocked.length)notifyUniversalRecovery(blocked.join(' '));
                }catch(recoveryError){notifyUniversalRecovery(recoveryError.message);}
            }
            ui.notifications.info('A ativação foi registrada na ficha.');
            return true;
        }
        if(authority){
            try{verifyUniversalAuthority(authority);}
            catch(lost){
                console.warn('Multiverso | verificação da autoridade durante recuperação',lost);
                if(journalId)notifyUniversalRecovery('A sessão perdeu a autorização de gravação.');
                else ui.notifications.warn('A sessão perdeu a autorização de gravação. Confira a ativação antes de repetir.');
                return false;
            }
        }
        if(journalId){
            try{
                await verifyUniversalServerAuthority(authority);
                const {blocked}=await recoverUniversalExecution(journalId,authority);
                if(blocked.length)notifyUniversalRecovery(blocked.join(' '));
            }catch(recoveryError){notifyUniversalRecovery(recoveryError.message);}
            if(event)console.warn('Multiverso | Ativação automática interrompida',error.message);
            else ui.notifications.warn(error.message);
            return false;
        }
        for(const token of createdSummons.reverse()){
            try{await token.delete({multiversoSummonDismissal:true});}catch(cleanup){console.error('Multiverso | remoção de invocação não confirmada',cleanup);}
        }
        if(!sourceCommitted)for(const item of appliedDisarms.reverse()){
            try{if(item.system.equipado===false)await item.update({'system.equipado':true});}
            catch(error){console.error('Multiverso | Recuperar arma desarmada',error);}
        }
        if(!sourceCommitted)for(const move of movedTokens.reverse()){
            try{
                if(move.token.x!==move.after.x||move.token.y!==move.after.y)throw Error('Token foi deslocado por outra operação.');
                await applyUniversalTeleport(move,move.before);
            }catch(rollback){console.error('Multiverso | devolução de teletransporte',rollback);ui.notifications.error('Revise o token movido antes de repetir.');}
        }
        if (!sourceCommitted&&auraTemplate) {
            try{await auraTemplate.delete();}
            catch(cleanup){console.error('Multiverso | remoção de aura não confirmada',cleanup);}
        }
        if(!journalId&&/gravação pendente|ativação persistente pendente/.test(error.message))notifyUniversalRecovery(error.message);
        const unsettled = !sourceCommitted && applied.length ? await rollbackTargets(applied,journalId) : [];
        if (unsettled.length) ui.notifications.error(`Revise manualmente estes alvos: ${unsettled.join(', ')}.`);
        if (event) console.warn('Multiverso | Ativação automática interrompida',error.message);
        else ui.notifications.warn(error.message);
        return false;
    } finally {
        if(cast?.message&&!sourceCommitted&&game.users?.activeGM?.id===game.user?.id)await cast.message.update({content:universalCastMarkup(cast,'<p>Ativação não concluída.</p>'),
            'flags.multiverso-rpg.-=universalResistanceRequest':null}).catch(error=>console.error('Multiverso | encerrar card',error));
        if(canceled&&narrative&&!sourceCommitted)await writeNarrativeDraft(item,narrative,null,authority)
            .catch(error=>console.error('Multiverso | descartar rascunho cancelado',error));
        if (reservation?.prepared) await finishAbilityAction(actor, reservation, {success: false})
            .catch(error=>console.error('Multiverso | liberar reserva de ação',error));
        if(authority)await releaseUniversalAuthority(authority).catch(error=>console.error('Multiverso | liberar bloqueio',error));
        if(journalId)releaseJournalLock(journalId);
        for (const uuid of locked) running.delete(uuid);
        if(sourceCommitted&&!event&&globalThis.Hooks?.callAll){
            const id=journalId??crypto.randomUUID();
            for(const {entry,markers} of applied){
                emitResourceChange(entry.actor,`recurso:${id}`,entry.initialResources);
                for(const marker of markers)emitEffectLifecycle(entry.actor,marker,true,`efeito:${id}:${marker.id}`);
            }
            for(const ended of endedEffects)emitEffectLifecycle(ended.actor,ended.effect,false,`efeito:${id}:${ended.effect.id}`);
            Hooks.callAll('multiversoVerifiedAbilityEvent',actor,{type:'habilidade_usada',id:`habilidade:${id}`});
        }
    }
}
