import {restoreWounds} from './universal-links.mjs';
import {CORE_FLUXES} from './extra-flux.mjs';
import {recoverUniversalAuthority,releaseUniversalAuthority,verifyUniversalAuthority} from './universal-authority.mjs';
import {applyUniversalTeleport} from './universal-movement.mjs';
import {REACTION_FLAG} from './reaction-combat.mjs';
import {universalWrite} from './universal-signals.mjs';

const scope='multiverso-rpg', key='universalPendingActivations', receipt='universalActivationReceipts';
const resourceKeys=new Set([...Object.values(CORE_FLUXES).map(flow=>flow.key),'fluxoextraatual']);
let queue=Promise.resolve();
const inFlight=new Set();
let recovering=false;
const serialize=task=>{
    const result=queue.then(task);
    queue=result.catch(()=>{});
    return result;
};
const activeGM=()=>game.user?.isGM&&game.users?.activeGM?.id===game.user.id;
const ledger=()=>game.settings.get(scope,key)??{};
const flagPath=(id)=>`flags.${scope}.${receipt}.${id}`;
const asPatch=values=>Object.fromEntries(Object.entries(values).map(([field,value])=>[`system.${field}`,value]));

export function registerUniversalJournal() {
    game.settings.register(scope,key,{scope:'world',config:false,restricted:true,type:Object,default:{}});
}

export function journalAvailable() {
    return Boolean(game.settings?.settings?.has(`${scope}.${key}`));
}

export function beginUniversalJournal(source,targets,sourceMarkers=[],documents={}) {
    return serialize(async()=>{
        if(!activeGM())throw Error('A recuperação exige o mestre ativo.');
        if(recovering)throw Error('A recuperação de ativações está em andamento neste cliente.');
        const live=ledger();
        const uuids=new Set([source.uuid,...targets.map(entry=>entry.uuid)]);
        if(Object.values(live).some(entry=>uuids.has(entry.source)||entry.targets.some(target=>uuids.has(target.uuid))))
            throw Error('Há uma ativação persistente pendente nestas fichas. Use Recuperar ativações interrompidas.');
        const id=crypto.randomUUID();
        await game.settings.set(scope,key,{...live,[id]:{source:source.uuid,targets,sourceMarkers,documents}});
        inFlight.add(id);
        return id;
    });
}

export function journalReceipt(id,role){
    return id?{[flagPath(id)]:role}:{};
}
export function journalCommitted(source,id){
    return id&&source.getFlag(scope,receipt)?.[id]==='committed';
}
export function releaseJournalLock(id){inFlight.delete(id);}

export function clearUniversalJournal(id,actors=[]) {
    if(!id)return Promise.resolve();
    return serialize(async()=>{
        if(!activeGM())throw Error('O mestre ativo mudou.');
        const remaining={...ledger()};
        delete remaining[id];
        await game.settings.set(scope,key,remaining);
        for(const actor of actors){
            try{await actor.update({[`flags.${scope}.${receipt}.-=${id}`]:null});}
            catch(error){console.warn('Multiverso | recibo de ativação concluída',error);}
        }
    });
}

export async function recoverUniversalJournal() {
    if(!activeGM())throw Error('A recuperação exige o mestre ativo.');
    if(recovering)throw Error('A recuperação de ativações já está em andamento neste cliente.');
    recovering=true;
    let authority;
    try{authority=await recoverUniversalAuthority();return await recoverPending(authority);}
    finally{
        recovering=false;
        if(authority)await releaseUniversalAuthority(authority);
    }
}

export async function recoverUniversalExecution(id,authority){
    return recoverPending(authority,id);
}

async function recoverPending(authority,onlyId=null){
    const recovered=[],blocked=[];
    for(const [id,entry] of Object.entries(ledger())){
        if(onlyId&&id!==onlyId)continue;
        if(!onlyId&&inFlight.has(id)){blocked.push('Ativação ainda em andamento neste cliente.');continue;}
        const actors=[];
        try{
            const source=await fromUuid(entry.source);
            verifyUniversalAuthority(authority);
            if(source?.documentName!=='Actor'||!source.isOwner)throw Error('Origem indisponível.');
            actors.push(source);
            const committed=source.getFlag(scope,receipt)?.[id]==='committed';
            if(!committed)await removeRecordedMarkers(source,entry.sourceMarkers??[],authority);
            else await removeRecordedMarkers(source,entry.documents?.sourceRetire??[],authority);
            for(const target of entry.targets){
                const actor=await fromUuid(target.uuid);
                verifyUniversalAuthority(authority);
                if(actor?.documentName!=='Actor'||!actor.isOwner)throw Error('Alvo indisponível.');
                actors.push(actor);
                const flag=actor.getFlag(scope,receipt)?.[id];
                if(committed){
                    await removeRecordedMarkers(actor,target.conditions?.retire??[],authority);
                    continue;
                }
                if(flag==='applied'){
                    const fields=Object.keys(target.before);
                    if(!fields.every(field=>resourceKeys.has(field)&&Number.isFinite(target.before[field])&&
                        Number.isFinite(target.after[field])&&actor.system[field]===target.after[field]))
                        throw Error(`Os Fluxos de ${actor.name} mudaram desde a gravação.`);
                    const before=asPatch(target.before);
                    if(target.reactions){
                        if(JSON.stringify(actor.getFlag(scope,REACTION_FLAG)??null)!==JSON.stringify(target.reactions.after))
                            throw Error(`As reações de ${actor.name} mudaram desde a gravação.`);
                        Object.assign(before,target.reactions.before===null?{[`flags.${scope}.-=${REACTION_FLAG}`]:null}
                            :{[`flags.${scope}.${REACTION_FLAG}`]:target.reactions.before});
                    }
                    if(target.conditions){
                        if(JSON.stringify(actor.getFlag(scope,'trackedDurations')??[])!==JSON.stringify(target.conditions.after))
                            throw Error(`As condições de ${actor.name} mudaram desde a gravação.`);
                        before[`flags.${scope}.trackedDurations`]=target.conditions.before;
                    }
                    await actor.update({...before,...restoreWounds(actor,target.woundCheckpoint),...journalReceipt(id,'rolledBack')},{...universalWrite,multiversoNotDamage:true});
                }
                await removeRecordedMarkers(actor,target.conditions?.markers??[],authority);
            }
            await recoverSceneDocuments(id,entry,committed,authority);
            verifyUniversalAuthority(authority);
            await clearUniversalJournal(id,actors);
            recovered.push(id);
        }catch(error){blocked.push(error.message);}
    }
    return {recovered,blocked};
}

async function recoverSceneDocuments(id,entry,committed,authority){
    const {moves=[],creations=[],gear=[]}=entry.documents??{};
    for(const {uuid,actorUuid} of gear){
        const item=await fromUuid(uuid);
        if(!item?.isOwner||item.parent?.uuid!==actorUuid||item.type!=='equipamento')throw Error('Arma desarmada indisponível.');
        if(item.getFlag(scope,receipt)?.[id]!=='disarm')continue;
        verifyUniversalAuthority(authority);
        if(!committed&&item.system.equipado!==false)throw Error('A arma mudou após a ativação.');
        await item.update({...(!committed?{'system.equipado':true}:{}),[`flags.${scope}.${receipt}.-=${id}`]:null});
    }
    for(const move of [...moves].reverse()){
        if(![move.before?.x,move.before?.y,move.after?.x,move.after?.y].every(Number.isFinite))
            throw Error('Coordenadas inválidas no registro da movimentação.');
        const token=await fromUuid(move.uuid);
        if(!token)throw Error('Token de uma movimentação registrada está indisponível.');
        if(token.documentName!=='Token'||!token.isOwner||token.parent?.id!==move.sceneId)throw Error('Token divergente na recuperação.');
        if(token.getFlag(scope,receipt)?.[id]!=='move')continue;
        verifyUniversalAuthority(authority);
        if(!committed){
            const matches=point=>token.x===point.x&&token.y===point.y;
            if(!matches(move.before)){
                if(!matches(move.after))throw Error(`O token de ${token.name} se moveu depois da ativação.`);
                await applyUniversalTeleport({token},move.before);
            }
        }
        verifyUniversalAuthority(authority);
        await token.update({[`flags.${scope}.${receipt}.-=${id}`]:null});
    }
    for(const plan of [...creations].reverse()){
        if(!['summon','aura'].includes(plan.kind))throw Error('Tipo de documento desconhecido na recuperação.');
        const scene=game.scenes?.get(plan.sceneId);
        if(!scene)continue;
        const documents=plan.kind==='summon'?scene.tokens:scene.regions;
        const matches=(documents?.contents??[]).filter(doc=>{
            const state=doc.getFlag(scope,plan.kind==='summon'?'universalSummon':'persistentArea');
            return state?.journalId===id&&state.sourceUuid===entry.source&&
                (plan.kind==='summon'?state.id:state.castId)===plan.castId;
        });
        for(const doc of matches){
            verifyUniversalAuthority(authority);
            if(!committed)await doc.delete({multiversoSummonDismissal:true});
            else if(plan.kind==='aura'){
                const {reconcilePersistentArea}=await import('./persistent-areas.mjs');
                await reconcilePersistentArea(doc);
            }
        }
    }
}

export async function removeRecordedMarkers(actor,markers,authority){
    const effects=[];
    for(const {id,trackingId} of markers){
        const marker=actor.effects?.get(id);
        if(!marker)continue;
        if(marker.getFlag(scope,'trackingId')!==trackingId)throw Error(`Marcador divergente em ${actor.name}.`);
        effects.push(marker);
    }
    if(effects.length){
        verifyUniversalAuthority(authority);
        await actor.deleteEmbeddedDocuments('ActiveEffect',effects.map(effect=>effect.id),{...universalWrite});
    }
    return effects;
}
