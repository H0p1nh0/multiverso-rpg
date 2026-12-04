import {placeAreaPreview,worldRadius} from './area-targeting.mjs';
import {fluxById} from './extra-flux.mjs';
import {acquireUniversalAuthority,releaseUniversalAuthority,verifyUniversalAuthority,verifyUniversalServerAuthority} from './universal-authority.mjs';

import {settleWounds,trackEffectiveWounds,woundCounter,woundTotal,WOUND_LINK,WOUND_LEDGER} from './universal-links.mjs';
import {testLabel} from './pericia-fields.mjs';
import {rollOriginalResistance} from './resistance-test.mjs';

const scope='multiverso-rpg',flag='universalSummon';
let queue=Promise.resolve();
const master=()=>game.user?.isGM&&game.users?.activeGM?.id===game.user.id;

const summonState=token=>token?.getFlag?.(scope,flag);
const worldSummons=()=>Array.from(globalThis.game?.scenes??[]).flatMap(scene=>Array.from(scene.tokens??[]))
    .filter(token=>summonState(token)?.id);
const castRecord=(owner,id)=>owner?.getFlag?.(scope,'universalSummonCasts')?.[id];
const castActive=(owner,state)=>!!castRecord(owner,state.id);
const currentToken=(owner,token)=>{
    const record=castRecord(owner,summonState(token).id);
    return record&&(!record.tokenUuid||record.tokenUuid===token.uuid);
};

export function summonCombatant(actor,combat){
    const state=summonState(actor?.token);
    if(!state||state.ending||!combat?.started||combat.scene?.id&&actor.token?.parent?.id!==combat.scene.id)return null;
    const member=state.combatId===combat.id?combat.combatants.get(state.combatantId):null;
    const source=member?.actor?.uuid===state.sourceUuid?member:state.link&&(!state.combatId||state.link.persistCombat)?
        combat.combatants.find(row=>row.actor?.uuid===state.sourceUuid):null;
    return castActive(source?.actor,state)?source:null;
}

export function summonActionOwner(actor,slot,combat) {
    if(!summonState(actor?.token)?.link?.sharedActions?.includes(slot))return actor;
    return summonCombatant(actor,combat)?.actor??actor;
}

export function summonBlockReason(actor,item,costs) {
    if(!Object.keys(actor?.getFlag?.(scope,'universalSummonCasts')??{}).length)return '';
    const category=typeof item==='string'?item:item?.getFlag?.(scope,'originType')??
        (item?.getFlag?.(scope,'itemEffectSourceV1')?'equipamento':item?.type);
    for(const token of worldSummons()){
        const state=summonState(token),rule=state.link?.block;
        if(state.sourceUuid===actor?.uuid&&currentToken(actor,token)&&!state.ending&&rule?.category===category&&costs?.some(cost=>
            (cost.resource??cost.id)===rule.resource&&Number(cost.value??cost.amount??cost.quantidade)>0))
            return token.name+' bloqueia esta categoria enquanto o vínculo estiver ativo.';
    }
    return '';
}

export function resolveSummonModel(summon) {
    const model=globalThis.fromUuidSync?.(summon.actorUuid);
    if(model)return model;
    const matches=Array.from(globalThis.game?.actors??[]).filter(actor=>actor.type==='npc'&&actor.name===summon.modelName);
    return matches.length===1?matches[0]:null;
}

export function validateSummonPlacement(scene,data,source,{range,obstacles}) {
    const grid=scene.grid.size,w=data.width*grid,h=data.height*grid;
    const bounds=scene.dimensions.sceneRect;
    if(!bounds.contains(data.x,data.y)||!bounds.contains(data.x+w-.001,data.y+h-.001))
        throw Error('O token invocado não cabe no destino.');
    if(!obstacles)return;
    const position={x:data.x+w/2,y:data.y+h/2};
    const token=globalThis.canvas?.tokens?.placeables?.find(t=>t.actor?.uuid===source.uuid);
    if(!token)throw Error('Coloque o invocador na cena para validar o alcance.');
    const distance=Math.hypot(token.center.x-position.x,token.center.y-position.y);
    if(distance>worldRadius({value:range,unit:'m'},scene)+.001)throw Error('O destino está fora do alcance.');
    if(token.checkCollision(position))throw Error('Uma parede bloqueia o destino.');
    if(Array.from(scene.tokens??[]).some(t=>data.x<t.x+t.width*grid&&data.x+w>t.x&&data.y<t.y+t.height*grid&&data.y+h>t.y))
        throw Error('O espaço de invocação está ocupado.');
}

function positionToken(scene,data,center){
    return {
        x:Math.round(center.x-data.width*scene.grid.size/2),
        y:Math.round(center.y-data.height*scene.grid.size/2)
    };
}

export async function planUniversalSummon(source,step,record) {
    const scene=globalThis.canvas?.scene,combat=game.combat,summon=step.summon;
    const advanced=summon.kind==='untilEnd'||!!summon.link;
    const member=combat?.combatants?.find(row=>row.actor?.uuid===source.uuid);
    if(!scene||(!advanced||summon.kind==='rounds')&&(!combat?.started||!member))
        throw Error('Inclua o conjurador na iniciativa para invocar.');
    if(advanced&&combat?.started&&!member)throw Error('Inclua o conjurador na iniciativa para invocar.');
    const model=resolveSummonModel(summon)??await fromUuid(summon.actorUuid);
    if(model?.documentName!=='Actor'||model.type!=='npc'||!model.isOwner||model.isToken)
        throw Error('Importe e selecione um NPC editável do mundo. O nome alternativo precisa ser único.');
    const range={value:summon.range,unit:'m'};
    const prototype=await model.getTokenDocument({actorLink:false});
    const data=prototype.toObject();
    const placement={range:summon.range,obstacles:advanced};
    const position=await placeAreaPreview({type:'circle',value:.75,unit:'m'},{source,range,record,
        validate:advanced?({center})=>validateSummonPlacement(scene,{...data,...positionToken(scene,data,center)},source,placement):null});
    if(!position)throw Error('Invocação cancelada.');
    if(canvas.scene?.id!==scene.id||position.sceneId!==scene.id||game.combat?.id!==combat?.id)throw Error('A cena ou o combate mudou.');
    Object.assign(data,positionToken(scene,data,position.center));
    validateSummonPlacement(scene,data,source,placement);
    delete data._id;
    if(advanced){
        const owners=Array.from(game.users??[]).filter(user=>!user.isGM&&source.testUserPermission?.(user,'OWNER'));
        data.delta??={};
        data.delta.ownership={...data.delta.ownership,...Object.fromEntries(owners.map(user=>[user.id,CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER]))};
    }
    const id=crypto.randomUUID();
    data.flags={...data.flags,[scope]:{...data.flags?.[scope],[flag]:{
        id,sourceUuid:source.uuid,combatId:combat?.started?combat.id:null,combatantId:member?.id??null,
        expires:summon.kind==='rounds'?combat.round+summon.rounds:null,
        paidRound:combat?.round??0,maintenance:summon.maintenance??[],concentration:summon.concentration??'multiple',
        ...(advanced?{link:summon.link??{},baseline:woundCounter(model),range:summon.range}:{})
    }}};
    return {id,scene,data,placement};
}

async function removeSummonLinks(scene,summonedUuid) {
    if(!summonedUuid)return;
    const actors=new Map((game.actors?.contents??[]).map(actor=>[actor.uuid,actor]));
    for(const target of scene?.tokens?.contents??[])
        if(target.actor&&target.actor.uuid!==summonedUuid)actors.set(target.actor.uuid,target.actor);
    for(const actor of actors.values()){
        const linked=[...actor.effects].filter(effect=>effect.getFlag(scope,'universalDamageRedirect')?.recipientUuid===summonedUuid);
        if(!linked.length)continue;
        const tracking=new Set(linked.map(effect=>effect.getFlag(scope,'trackingId')).filter(Boolean));
        await actor.deleteEmbeddedDocuments('ActiveEffect',linked.map(effect=>effect.id));
        const current=actor.getFlag(scope,'trackedDurations');
        if(Array.isArray(current)&&current.some(entry=>tracking.has(entry.id)))
            await actor.setFlag(scope,'trackedDurations',current.filter(entry=>!tracking.has(entry.id)));
    }
}

async function dismissSummon(token) {
    if(!token.parent?.tokens?.has(token.id))return;
    const state=summonState(token);
    if(state?.link){
        const owner=await fromUuid(state.sourceUuid);
        if(castActive(owner,state)&&!currentToken(owner,token))return;
        if(castActive(owner,state)){
            if(!state.ending)await token.update({['flags.'+scope+'.'+flag+'.ending']:true});
            if(state.link.wounds)await settleWounds(owner,state.id,woundTotal(token.actor,state.baseline),state.link.wounds);
            await owner.update({[`flags.${scope}.universalSummonCasts.-=${state.id}`]:null});
        }
    }
    if(token.actor?.isToken)await removeSummonLinks(token.parent,token.actor.uuid);
    await token.delete({multiversoSummonDismissal:true});
}

async function advanceSummons(combat,round,ending=false) {
    if(!master())return;
    const candidates=[];
    for(const scene of game.scenes??[])
        for(const token of scene.tokens?.contents??[])
            {
            const state=summonState(token);
            if(state&&(state.combatId===combat.id||state.link&&(!state.combatId||state.link.persistCombat)&&
                (!combat.scene?.id||combat.scene.id===scene.id)&&combat.combatants.find(member=>member.actor?.uuid===state.sourceUuid)))
                candidates.push(token);
        }
    if(!candidates.length)return;
    const authority=await acquireUniversalAuthority();
    try{
        verifyUniversalAuthority(authority);
        const owned=new Map();
        for(const token of candidates){
            const state=token.getFlag(scope,flag);
            if(state?.maintenance?.length&&state.expires===null)
                owned.set(state.sourceUuid,(owned.get(state.sourceUuid)??0)+1);
        }
        for(const token of candidates){
            const state=token.getFlag(scope,flag);
            if(!state||!token.parent?.tokens?.has(token.id))continue;
            const owner=await fromUuid(state.sourceUuid);
            if(state.link&&castActive(owner,state)&&!currentToken(owner,token))continue;
            const sameBattle=state.combatId===combat.id;
            if((ending&&!state.link?.persistCombat)||!owner||!state.link&&!combat.combatants?.get(state.combatantId)||
                sameBattle&&state.expires!==null&&round>=state.expires){
                await dismissSummon(token);continue;
            }
            if(ending)continue;
            if(state.link&&!state.combatId){
                const member=combat.combatants.find(row=>row.actor?.uuid===state.sourceUuid);
                if(member)await token.setFlag(scope,flag,{...state,combatId:combat.id,combatantId:member.id,paidRound:round});
                continue;
            }
            if(!state.maintenance.length||sameBattle&&round<=state.paidRound)continue;
            if(!owner.getFlag(scope,'universalSummonCasts')?.[state.id])continue;
            const payment=state.link?`${combat.id}:${round}`:round;
            const paid=owner.getFlag(scope,'universalSummonPayments')?.[state.id]===payment;
            if(!paid){
                if(!state.link&&(state.concentration==='always'||(owned.get(state.sourceUuid)??0)>1)){
                    const keep=await foundry.applications.api.DialogV2.confirm({
                        window:{title:'Multiverso • Concentração da invocação'},
                        content:`<p>${foundry.utils.escapeHTML(token.name)} continua sob controle? Confirme o resultado da concentração ou a fadiga aplicada.</p>`,
                        yes:{label:'Manter invocação'},no:{label:'Encerrar invocação'},defaultYes:false,rejectClose:false
                    });
                    verifyUniversalAuthority(authority);
                    if(!keep){await dismissSummon(token);continue;}
                }
                const totals=new Map();
                for(const {resource,value} of state.maintenance){
                    const key=fluxById(owner,resource)?.key;
                    if(!key||!Number.isSafeInteger(value)||value<1)throw Error('Custo de invocação inválido.');
                    totals.set(key,(totals.get(key)??0)+value);
                }
                if([...totals].some(([key,value])=>!Number.isFinite(owner.system[key])||owner.system[key]<value)){
                    await dismissSummon(token);continue;
                }
                await owner.update({...Object.fromEntries([...totals].map(([key,value])=>[`system.${key}`,owner.system[key]-value])),
                    [`flags.${scope}.universalSummonPayments.${state.id}`]:payment});
            }
            await token.setFlag(scope,flag,{...state,paidRound:round});
        }
    }finally{await releaseUniversalAuthority(authority);}
}

function statusPresent(actor,ids) {
    const keys=new Set(ids);
    if(Array.from(actor?.statuses??[]).some(status=>keys.has(status)))return true;
    return Array.from(actor?.effects??[]).some(effect=>!effect.disabled&&!effect.isSuppressed&&keys.has(
        String(effect.name??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()));
}

export function summonMustEnd(state,source,summoned) {
    return (state.link.endOn??[]).some(rule=>{
        const actor=rule.startsWith('source')?source:summoned;
        if(rule.endsWith('ZeroPv'))return actor?.system?.pv_atual<=0;
        if(rule.endsWith('Unconscious'))return statusPresent(actor,['unconscious','inconsciente']);
        return statusPresent(actor,['incapacitated','incapacitado','imobilizado','paralyzed','paralisado','dead','morto','morrendo']);
    });
}

export function summonOverview(actor) {
    return worldSummons().flatMap(token=>{
        const state=summonState(token);
        if(!state.link||state.sourceUuid!==actor?.uuid||!currentToken(actor,token))return [];
        return [{id:state.id,name:token.name,scene:token.parent.name,maintenance:state.maintenance,
            wounds:state.link.wounds?woundTotal(token.actor,state.baseline):null,sharedActions:state.link.sharedActions??[],
            concentration:state.link.concentration??null,masked:state.link.maskSignature===true,canBring:master()&&state.link.persistScene&&!!globalThis.canvas?.scene&&token.parent.id!==canvas.scene.id}];
    });
}

function submit(work) {
    const next=queue.then(work);
    queue=next.catch(error=>console.error('Multiverso | Vínculos persistentes',error));
    return next;
}

async function guarded(work) {
    let authority;
    for(let attempts=0;attempts<5;attempts++){
        try{authority=await acquireUniversalAuthority();break;}
        catch(error){
            const busy=/já está gravando|gravação pendente/.test(error.message);
            if(!busy||attempts===4)throw error;
            await new Promise(resolve=>setTimeout(resolve,150*(attempts+1)));
        }
    }
    try{
        await verifyUniversalServerAuthority(authority);
        return await work();
    }finally{await releaseUniversalAuthority(authority);}
}

export async function bringSummonToScene(actor,id) {
    if(!master()||!actor?.isOwner)throw Error('O mestre ativo posiciona a invocação.');
    const scene=globalThis.canvas?.scene;
    const original=worldSummons().find(token=>summonState(token).id===id&&summonState(token).sourceUuid===actor.uuid&&currentToken(actor,token));
    const state=summonState(original);
    if(!scene||!original||original.parent.id===scene.id||!state.link?.persistScene||state.ending)return false;
    const range=state.range;
    const placement={range,obstacles:true};
    const prototype=original.toObject();
    const position=await placeAreaPreview({type:'circle',value:.75,unit:'m'},{source:actor,range:{value:range,unit:'m'},
        validate:({center})=>validateSummonPlacement(scene,{...prototype,...positionToken(scene,prototype,center)},actor,placement)});
    if(!position)return false;
    return submit(()=>guarded(async()=>{
        if(canvas.scene?.id!==scene.id||!currentToken(actor,original)||summonState(original).ending)
            throw Error('O vínculo ou a cena mudou durante o posicionamento.');
        const data=original.toObject();
        delete data._id;
        Object.assign(data,positionToken(scene,data,position.center));
        validateSummonPlacement(scene,data,actor,placement);
        const [created]=await scene.createEmbeddedDocuments('Token',[data]);
        if(!created)throw Error('O Foundry não confirmou a posição da invocação.');
        await actor.update({[`flags.${scope}.universalSummonCasts.${id}`]:{tokenUuid:created.uuid}});
        await original.delete({multiversoSummonDismissal:true});
        return true;
    }));
}

export async function requestSummonEnd(actor,id) {
    if(!actor?.isOwner||!castActive(actor,{id}))return;
    if(master())return submit(()=>endRequested(actor.uuid,id));
    const gm=game.users?.activeGM;
    if(!gm)throw Error('É necessário um mestre conectado.');
    await ChatMessage.create({content:'Solicitação de encerramento de vínculo.',whisper:[gm.id],
        flags:{[scope]:{universalSummonEnd:{sourceUuid:actor.uuid,id}}}});
}

async function endRequested(uuid,id,user) {
    const owner=await fromUuid(uuid);
    if(!castActive(owner,{id})||user&&!owner.testUserPermission(user,'OWNER'))return;
    const token=worldSummons().find(row=>summonState(row).id===id&&summonState(row).sourceUuid===uuid&&currentToken(owner,row));
    if(token&&summonState(token).link)await guarded(()=>dismissSummon(token));
}

async function reconcileSummons({actor,sceneId,turnId}={}) {
    if(!master())return;
    const candidates=worldSummons().filter(token=>summonState(token).link);
    for(const token of candidates){
        if(!token.parent.tokens.has(token.id))continue;
        const state=summonState(token),owner=await fromUuid(state.sourceUuid);
        if(!castActive(owner,state)){
            if(state.ending||!state.journalId&&!owner)await guarded(()=>dismissSummon(token));
            continue;
        }
        if(!currentToken(owner,token)||state.ending){
            await guarded(async()=>{
                if(!currentToken(owner,token))await token.delete({multiversoSummonDismissal:true});
                else if(state.ending)await dismissSummon(token);
            });
            continue;
        }
        const ownChange=!actor||actor.uuid===owner.uuid||actor.uuid===token.actor?.uuid;
        if((ownChange&&summonMustEnd(state,owner,token.actor))||
            (sceneId&&token.parent.id!==sceneId&&!state.link.persistScene)){
            await guarded(()=>dismissSummon(token));continue;
        }
        if(!turnId||actor?.uuid!==owner.uuid||!state.link.concentration)continue;
        const rule=state.link.concentration,flux=fluxById(owner,rule.resource);
        const max=owner.system[flux?.max],value=owner.system[flux?.key];
        if(!(max>0&&Number.isFinite(value)&&value*100<=max*rule.percent))continue;
        const path=`flags.${scope}.universalSummonConcentration.${state.id}`;
        const stored=owner.getFlag(scope,'universalSummonConcentration')?.[state.id];
        let total=stored?.turn===turnId?stored.total:null;
        if(!Number.isFinite(total)){
            const identity={id:state.id,turn:turnId};
            const recovered=game.messages.find(message=>{
                const mark=message.getFlag(scope,'universalConcentrationRoll');
                return mark?.id===identity.id&&mark.turn===identity.turn&&message.author?.isGM;
            });
            total=recovered?.rolls?.[0]?.total;
            if(!Number.isFinite(total)){
                const rolled=await rollOriginalResistance(owner,testLabel(rule.test),null,{withoutConsumption:true,
                    messageFlags:{[scope]:{universalConcentrationRoll:identity}}});
                total=rolled?.roll?.total;
                if(!Number.isFinite(total))continue;
            }
        }
        await guarded(async()=>{
            if(!castActive(owner,state)||!token.parent.tokens.has(token.id))return;
            let saved=owner.getFlag(scope,'universalSummonConcentration')?.[state.id];
            if(saved?.turn!==turnId){
                saved={turn:turnId,total,dc:rule.dc,passed:total>=rule.dc};
                await owner.update({[path]:saved});
            }
            if(!saved.passed)await dismissSummon(token);
        });
    }
}

export async function reconcileWoundLinks(actor) {
    const ledger=actor?.getFlag?.(scope,WOUND_LEDGER);
    if(!ledger)return;
    const active=new Set(Array.from(actor.effects??[]).filter(effect=>!effect.disabled&&!effect.isSuppressed)
        .map(effect=>effect.getFlag(scope,WOUND_LINK)?.id));
    for(const entry of Object.values(ledger)){
        if(active.has(entry.id))continue;
        await guarded(async()=>{
            if(!actor.getFlag(scope,WOUND_LEDGER)?.[entry.id])return;
            const receiver=await fromUuid(entry.receiverUuid);
            await settleWounds(receiver,entry.id,entry.total,entry);
            await actor.update({[`flags.${scope}.${WOUND_LEDGER}.-=${entry.id}`]:null});
        });
    }
}

function resumeLinks(){
    return submit(async()=>{
        const combat=game.combat,actor=combat?.started?combat.combatant?.actor:null;
        const active=actor?`${combat.id}:${combat.round}:${combat.turn}:${combat.combatant.id}`:null;
        for(const subject of [...game.actors,...Array.from(game.scenes).flatMap(scene=>Array.from(scene.tokens).map(token=>token.actor))])
            await reconcileWoundLinks(subject);
        await reconcileSummons({actor,turnId:active});
    });
}

export function registerUniversalSummons() {
    Hooks.on('preUpdateActor',trackEffectiveWounds);
    Hooks.on('updateActor',actor=>{if(master()&&(summonState(actor.token)?.link||Object.keys(actor.getFlag(scope,'universalSummonCasts')??{}).length))
        submit(()=>reconcileSummons({actor}));});
    for(const hook of ['createActiveEffect','updateActiveEffect','deleteActiveEffect'])
        Hooks.on(hook,effect=>{if(!master()||effect.parent?.documentName!=='Actor')return;
            const actor=effect.parent;
            if(actor.getFlag(scope,WOUND_LEDGER)||summonState(actor.token)?.link||
                Object.keys(actor.getFlag(scope,'universalSummonCasts')??{}).length)
                submit(async()=>{await reconcileWoundLinks(actor);await reconcileSummons({actor});});
        });
    Hooks.on('updateScene',(scene,changes)=>{if(master()&&changes.active===true)submit(()=>reconcileSummons({sceneId:scene.id}));});
    Hooks.on('canvasReady',current=>{if(master()&&current.scene?.active)submit(()=>reconcileSummons({sceneId:current.scene.id}));});
    Hooks.on('multiversoUniversalOwnTurn',(actor,event)=>{if(master())submit(()=>reconcileSummons({actor,turnId:event.id}));});
    Hooks.on('createChatMessage',message=>{
        const request=message.getFlag(scope,'universalSummonEnd');
        const user=game.users?.get(message.author?.id??message.user?.id??message._source?.author??message._source?.user);
        if(master()&&request&&user)submit(()=>endRequested(request.sourceUuid,request.id,user));
    });
    Hooks.once('ready',()=>{if(master())resumeLinks();});
    Hooks.on('updateUser',(_user,changes)=>{if(master()&&Object.hasOwn(changes??{},'active'))resumeLinks();});
    Hooks.on('userConnected',()=>{if(master())resumeLinks();});
    Hooks.on('preDeleteToken',(token,options)=>{
        const state=summonState(token);
        if(!state?.link||options?.multiversoSummonDismissal)return;
        void fromUuid(state.sourceUuid).then(owner=>requestSummonEnd(owner,state.id)).catch(error=>ui.notifications.error(error.message));
        return false;
    });

    const enqueue=(combat,round,ending)=>{queue=queue.then(()=>advanceSummons(combat,round,ending)).catch(error=>
        console.error('Multiverso | Manutenção de invocação',error));};
    Hooks.on('updateCombat',(combat,changes)=>{
        if(master()&&(Object.hasOwn(changes??{},'round')||changes?.active===false))
            enqueue(combat,combat.round,!combat.started||changes?.active===false);
    });
    Hooks.on('deleteCombat',combat=>{if(master())enqueue(combat,0,true);});
    Hooks.on('deleteToken',(token,options)=>{
        const state=token.getFlag(scope,flag);
        if(!master()||token.actorLink||!token.actorId||!state?.id||options?.multiversoSummonDismissal)return;
        const summonedUuid=token.actor?.uuid??`${token.uuid}.Actor.${token.actorId}`;
        queue=queue.then(async()=>{
            const owner=await fromUuid(state.sourceUuid);
            if(!owner?.getFlag(scope,'universalSummonCasts')?.[state.id])return;
            const authority=await acquireUniversalAuthority();
            try{
                verifyUniversalAuthority(authority);
                await removeSummonLinks(token.parent,summonedUuid);
            }finally{await releaseUniversalAuthority(authority);}
        }).catch(error=>console.error('Multiverso | Remover vínculos de invocação excluída',error));
    });
}
