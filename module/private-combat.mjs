import {reactionOfferMarkup} from './private-reaction-prompt.mjs';
import {combatTick} from './action-economy.mjs';

const scope='multiverso-rpg',masterFlag='privateCombatJob',participantFlag='privateCombatView',keyFlag='privateCombatPublicKey';
const pending=new Map(),shown=new Set(),creating=new Map(),viewCreation=new Map(),handlers=new Map(),renderers=new Map(),settling=new Set(),jobIndex=new Map();
const activeMaster=()=>game.user?.isGM&&game.users?.activeGM?.id===game.user.id;
const escape=value=>foundry.utils.escapeHTML(String(value??''));
const bytes=new TextEncoder(),decoder=new TextDecoder();
const algorithm={name:'ECDH',namedCurve:'P-256'};
const queryName='multiversoRpgPrivateCombat',liveQueries=new Map();
const awaitingAuthority=new Set();
const staleTick=tick=>Boolean(tick&&tick!==combatTick());
let keyPair;
const packet=buffer=>Array.from(new Uint8Array(buffer));
const masterKeys=()=>Array.from(game.users??[]).filter(user=>user.isGM).map(user=>user.getFlag(scope,keyFlag)).filter(Boolean);

async function localKeys(){
    if(!keyPair)keyPair=(async()=>{
        if(!crypto.subtle)throw Error('Abra o Foundry por HTTPS ou localhost para usar decisões privadas.');
        const slot=`multiverso-private:${game.world.id}:${game.user.id}`;
        let keys=JSON.parse(localStorage.getItem(slot)??'null');
        if(!keys){
            const generated=await crypto.subtle.generateKey(algorithm,true,['deriveKey']);
            keys={public:await crypto.subtle.exportKey('jwk',generated.publicKey),secret:await crypto.subtle.exportKey('jwk',generated.privateKey)};
            localStorage.setItem(slot,JSON.stringify(keys));
        }
        const privateKey=await crypto.subtle.importKey('jwk',keys.secret,algorithm,false,['deriveKey']);
        const known=game.user.getFlag(scope,keyFlag);
        if(known?.x!==keys.public.x)await game.user.setFlag(scope,keyFlag,keys.public);
        return {privateKey,public:keys.public};
    })().catch(error=>{keyPair=null;throw error;});
    return keyPair;
}
async function symmetric(privateKey,publicJwk){
    const publicKey=await crypto.subtle.importKey('jwk',publicJwk,algorithm,false,[]);
    return crypto.subtle.deriveKey({name:'ECDH',public:publicKey},privateKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function sealCombatData(value,publicKeys){
    const ephemeral=await crypto.subtle.generateKey(algorithm,true,['deriveKey']);
    const sender=await crypto.subtle.exportKey('jwk',ephemeral.publicKey);
    const encoded=bytes.encode(JSON.stringify(value));
    const items=await Promise.all([...new Map(publicKeys.filter(Boolean).map(key=>[key.x,key])).values()].map(async key=>{
        const iv=crypto.getRandomValues(new Uint8Array(12));
        const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},await symmetric(ephemeral.privateKey,key),encoded);
        return {key:key.x,iv:packet(iv),cipher:packet(cipher)};
    }));
    return {sender,items};
}
export async function openCombatData(envelope,identity){
    const pair=identity??await localKeys();
    const entry=envelope?.items?.find(candidate=>candidate.key===pair.public.x);
    if(!entry)return null;
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:Uint8Array.from(entry.iv)},
        await symmetric(pair.privateKey,envelope.sender),Uint8Array.from(entry.cipher));
    return JSON.parse(decoder.decode(plain));
}
async function privateForMasters(value){
    const keys=await localKeys();
    return sealCombatData(value,[keys.public,...masterKeys()]);
}
export async function readPrivateCombatSecret(entry,key){
    return openCombatData(entry.getFlag(scope,key));
}
export async function writePrivateCombatSecret(entry,key,value){
    return entry.setFlag(scope,key,await privateForMasters(value));
}

export function combatRecipient(actor,users=globalThis.game?.users??[],fallback=globalThis.game?.users?.activeGM){
    return Array.from(users).filter(user=>!user.isGM&&actor?.testUserPermission(user,'OWNER')&&
        (actor.type!=='npc'||actor.ownership?.[user.id]>=3||user.character?.id===actor.id))
        .sort((a,b)=>Number(b.active)-Number(a.active)||Number(b.character?.id===actor.id)-Number(a.character?.id===actor.id)||a.id.localeCompare(b.id))[0]??fallback;
}
export function registerPrivateCombatType(type,{render,settle}){
    if(render)renderers.set(type,render);
    if(settle)handlers.set(type,settle);
}
export function privateCombatAvailable(){
    return !!globalThis.JournalEntry?.create&&!!globalThis.game?.journal?.find;
}
const jobs=()=>Array.from(game.journal??[]).filter(entry=>entry.getFlag(scope,masterFlag));
const viewMeta=entry=>entry?.getFlag(scope,participantFlag);
const jobMeta=entry=>entry?.getFlag(scope,masterFlag);
async function definition(job){
    const meta=jobMeta(job);
    if(!meta)return null;
    const data=await openCombatData(meta.envelope);
    return data?{...data,...meta}:null;
}

async function attackDecisionId(key){
    const digest=await crypto.subtle.digest('SHA-256',bytes.encode(key));
    return Array.from(new Uint8Array(digest).subarray(0,8),value=>value.toString(16).padStart(2,'0')).join('');
}

export async function createPrivateCombat(type,key,actor,data,view,{expires=Date.now()+600000,onlineOnly=false,forceGM=false}={}){
    if(!activeMaster()||!privateCombatAvailable())return null;
    if(creating.has(key))return creating.get(key);
    const task=(async()=>{
        let job=game.journal.get(jobIndex.get(key));
        if(!job)for(const row of jobs()){const known=await definition(row);if(known?.key)jobIndex.set(known.key,row.id);if(known?.key===key)job=row;}
        if(!job){
            // A oferta pertence ao turno do gatilho. Se nenhum dono estiver online,
            // o mestre ativo pode decidir enquanto estiver conduzindo a ficha.
            const users=type==='offer'||onlineOnly?Array.from(game.users).filter(user=>user.active):game.users;
            const recipient=forceGM?game.users.activeGM:combatRecipient(actor,users);
            if(!recipient)return null;
            const envelope=await privateForMasters({key,type,actorUuid:actor.uuid,recipient:recipient.id,data,view});
            const id=type==='reaction-choice'||type==='defense'&&data.special?.length?await attackDecisionId(key):null;
            try{
                job=await JournalEntry.create({...(id?{_id:id}:{}),name:'Multiverso · Registro reservado',ownership:{default:0},
                    flags:{[scope]:{[masterFlag]:{envelope,expires,status:'pending'}}}},{renderSheet:false,...(id?{keepId:true}:{})});
            }catch(error){
                if(!id)throw error;
                const [existing]=await JournalEntry.database.get(JournalEntry,{query:{_id:id}},game.user);
                if((await definition(existing))?.key!==key)throw error;
                job=game.journal.get(id)??existing;
            }
        }
        jobIndex.set(key,job.id);
        await ensureView(job);
        return job;
    })();
    creating.set(key,task);
    try{return await task;}finally{creating.delete(key);}
}

async function ensureView(job){
    if(viewCreation.has(job.id))return viewCreation.get(job.id);
    const work=(async()=>{
        const def=await definition(job);
        if(!def||def.status!=='pending'||Date.now()>def.expires||staleTick(def.view?.tick))return;
        const recipient=game.users.get(def.recipient);
        const existing=game.journal.get(def.viewId),meta=viewMeta(existing);
        const recipientKey=recipient?.getFlag(scope,keyFlag);
        if(recipient?.active&&recipient.id!==game.user.id&&typeof recipient.query==='function'){
            if(liveQueries.has(job.id))return;
            let browserKey;
            try{browserKey=await recipient.query(queryName,{identity:true},{timeout:5000});}
            catch{browserKey=recipientKey?.x;}
            if(!browserKey||browserKey!==recipientKey?.x){
                sendLiveDecision(recipient,job,def);
                return;
            }
        }
        if(meta&&(!recipientKey||meta.envelope.items.some(entry=>entry.key===recipientKey.x))){
            if(['defense','reaction-choice'].includes(def.type)&&(!recipient?.active||recipient.id===game.user.id))void display(existing);
            return;
        }
        if(!recipientKey&&def.type!=='defense')return;
        const keys=['defense','reaction-choice'].includes(def.type)?[recipientKey,...masterKeys()]:[recipientKey];
        const envelope=await sealCombatData({type:def.type,actorUuid:def.actorUuid,recipient:def.recipient,...def.view},keys);
        const viewer=await JournalEntry.create({name:'Multiverso · Decisão reservada',ownership:{default:0,[def.recipient]:3},
            flags:{[scope]:{[participantFlag]:{job:job.id,expires:def.expires,envelope}}}},{renderSheet:false});
        await job.update({[`flags.${scope}.${masterFlag}.viewId`]:viewer.id});
        if(existing)await existing.update({[`flags.${scope}.${participantFlag}.closed`]:true});
        if(viewer.getFlag(scope,'privateCombatAnswer')){
            const answer=await openCombatData(viewer.getFlag(scope,'privateCombatAnswer'));
            if(answer)void resolve(job,viewer,game.users.get(answer.user));
        }else if(recipient?.id===game.user.id||!recipient?.active&&['defense','reaction-choice'].includes(def.type))void display(viewer);
    })();
    viewCreation.set(job.id,work);
    try{return await work;}finally{viewCreation.delete(job.id);}
}

async function renderDecision(view){
    const choose=renderers.get(view.type);
    if(choose)return choose(view);
    const description=view.description?`<details class="mv-private-description"><summary>Descrição</summary><p>${escape(view.description)}</p></details>`:'';
    return foundry.applications.api.DialogV2.wait({
        window:{title:view.title},position:{width:420},
        content:`<div class="mv-private-prompt"><div class="mv-private-heading"><strong>${escape(view.reason)}</strong>
            ${view.cost?`<span class="mv-private-cost">${escape(view.cost)}</span>`:''}</div>${description}</div>`,
        buttons:[{action:'accept',label:'Aceitar',callback:()=>({choice:'accept'})},{action:'decline',label:'Recusar',callback:()=>({choice:'decline'})}],
        rejectClose:false});
}

async function display(entry){
    const meta=viewMeta(entry);
    if(!globalThis.crypto?.subtle||!meta||meta.expires<Date.now()||meta.closed||entry.getFlag(scope,'privateCombatAnswer')||shown.has(meta.job))return;
    if(!entry.isOwner&&!game.user.isGM)return;
    shown.add(meta.job);
    try{
        const view=await openCombatData(meta.envelope);
        if(!view||activeMaster()&&staleTick(view.tick))return;
        const recipient=game.users.get(view.recipient);
        if(game.user.id!==view.recipient&&!(activeMaster()&&['defense','reaction-choice'].includes(view.type)&&!recipient?.active))return;
        const result=await renderDecision({...view,expires:meta.expires});
        if(result&&!viewMeta(entry)?.closed&&!entry.getFlag(scope,'privateCombatAnswer'))
            await entry.setFlag(scope,'privateCombatAnswer',await sealCombatData({...result,user:game.user.id},masterKeys()));
    }catch(error){console.error('Multiverso | Decisão privada',error);}
    finally{shown.delete(meta.job);}
}

export function privateCombatQueryAllowed(sender,activeGM,recipient,user){
    return Boolean(sender?.isGM&&sender.id===activeGM?.id&&recipient===user?.id);
}

async function receiveLiveDecision(payload,{user}){
    if(!privateCombatQueryAllowed(user,game.users.activeGM,payload.identity?game.user.id:payload.recipient,game.user))return null;
    if(payload.identity){
        if(!globalThis.crypto?.subtle)return '';
        const keys=await localKeys().catch(()=>null);
        return keys?.public.x??'';
    }
    if(payload.expires<=Date.now()||shown.has(payload.job))return null;
    const actor=await fromUuid(payload.actorUuid);
    if(!actor?.testUserPermission(game.user,'OWNER'))return null;
    shown.add(payload.job);
    try{return await renderDecision({...payload.view,expires:payload.expires});}
    finally{shown.delete(payload.job);}
}

function sendLiveDecision(recipient,job,def){
    // Foundry authenticates the sender and delivers this query only to the selected user.
    const delivery=recipient.query(queryName,{job:job.id,expires:def.expires,actorUuid:def.actorUuid,recipient:recipient.id,
        view:{...def.view,type:def.type}},{timeout:Math.max(1000,def.expires-Date.now())})
        .then(answer=>answer&&liveQueries.get(job.id)?.delivery===delivery&&activeMaster()?completeDecision(job,{...answer,user:recipient.id},recipient):null)
        .catch(error=>console.debug('Multiverso | Entrega privada interrompida',error.message))
        .finally(()=>{if(liveQueries.get(job.id)?.delivery===delivery)liveQueries.delete(job.id);});
    liveQueries.set(job.id,{recipient:recipient.id,delivery});
}

export function privateCombatAnswerAllowed(def,user){
    return !!user&&(user.id===def.recipient||user.isGM&&['defense','reaction-choice'].includes(def.type));
}

async function resolve(job,entry,user){
    if(!activeMaster()||jobMeta(job)?.viewId!==entry?.id)return;
    const answer=await openCombatData(entry.getFlag(scope,'privateCombatAnswer'));
    return completeDecision(job,answer,user,entry);
}
async function completeDecision(job,answer,user,entry){
    if(!activeMaster()||settling.has(job.id))return;
    settling.add(job.id);
    try{
        const def=await definition(job);
        if(!def||def.status!=='pending'||!answer||answer.user!==user?.id||!privateCombatAnswerAllowed(def,user))return;
        const actor=await fromUuid(def.actorUuid);
        if(!actor||!user.isGM&&!actor.testUserPermission(user,'OWNER'))return;
        const submitted=await readPrivateCombatSecret(job,'privateCombatSubmitted');
        if(!submitted)await writePrivateCombatSecret(job,'privateCombatSubmitted',answer);
        const settle=handlers.get(def.type);
        const value=await (settle?settle(def,submitted??answer,job):submitted??answer);
        await job.update({[`flags.${scope}.${masterFlag}.status`]:'done',
            [`flags.${scope}.${masterFlag}.result`]:await privateForMasters(value??{choice:'decline'})});
        const view=entry??game.journal.get(def.viewId);
        if(view)await view.update({[`flags.${scope}.${participantFlag}.closed`]:true});
        pending.get(job.id)?.(value);
    }catch(error){
        if(/gravação pendente|já está gravando/.test(error.message))awaitingAuthority.add(job.id);
        else console.error('Multiverso | Resolver decisão privada',error);
    }
    finally{settling.delete(job.id);}
}

async function retryPrivateDecisions(){
    if(!activeMaster())return;
    for(const id of [...awaitingAuthority]){
        awaitingAuthority.delete(id);
        const job=game.journal.get(id);
        if(jobMeta(job)?.status!=='pending')continue;
        const submitted=await readPrivateCombatSecret(job,'privateCombatSubmitted');
        if(submitted)await completeDecision(job,submitted,game.users.get(submitted.user));
    }
}

export async function waitPrivateCombat(job,{timeout=120000}={}){
    if(!job)return null;
    const def=jobMeta(job);
    if(def.status==='done')return openCombatData(def.result);
    return new Promise(resolve=>{
        const timer=setTimeout(()=>{pending.delete(job.id);resolve(null);},timeout);
        pending.set(job.id,value=>{clearTimeout(timer);pending.delete(job.id);resolve(value);});
    });
}
function onUpdate(entry,changes,_options,userId){
    if(changes.flags?.[scope]?.[participantFlag])void display(entry);
    if(!activeMaster()||!changes.flags?.[scope]?.privateCombatAnswer)return;
    const view=viewMeta(entry);
    const job=view&&game.journal.get(view.job);
    if(job)void resolve(job,entry,game.users.get(userId)).catch(error=>console.error('Multiverso | Resposta privada',error));
}
async function resume(){
    if(!privateCombatAvailable()||!globalThis.crypto?.subtle)return;
    await localKeys();
    if(activeMaster())for(const job of jobs()){
        const def=await definition(job);
        if(!def||def.status!=='pending'||Date.now()>def.expires)continue;
        const submitted=await readPrivateCombatSecret(job,'privateCombatSubmitted');
        if(submitted){void completeDecision(job,submitted,game.users.get(submitted.user));continue;}
        await ensureView(job);
        const entry=game.journal.get(jobMeta(job).viewId);
        const answer=await openCombatData(entry?.getFlag(scope,'privateCombatAnswer'));
        if(answer)void resolve(job,entry,game.users.get(answer.user));
    }
    for(const entry of game.journal)if(viewMeta(entry))void display(entry);
}
export async function requestPrivateChoice(key,actor,{title,reason,choices,timeout=90000,forceGM=false,reaction=null}){
    const job=await createPrivateCombat('choice','choice:'+key,actor,{choices:choices.map(option=>option.id)},
        {title,reason,choices,...(reaction?{reaction}:{})},{onlineOnly:true,forceGM,expires:Date.now()+timeout});
    const result=await waitPrivateCombat(job,{timeout});
    return result?.choice??null;
}
export async function waitPrivateCombatDialog(expires,options){
    if(expires<=Date.now())return null;
    let timer;
    try{
        return await foundry.applications.api.DialogV2.wait({...options,render:(event,dialog)=>{
            options.render?.(event,dialog);
            clearTimeout(timer);
            if(Number.isFinite(expires))timer=setTimeout(()=>void dialog.close(),Math.max(0,expires-Date.now()));
        },rejectClose:false});
    }finally{clearTimeout(timer);}
}
export function registerPrivateCombat(){
    CONFIG.queries[queryName]=receiveLiveDecision;
    registerPrivateCombatType('choice',{
        render:view=>waitPrivateCombatDialog(view.expires,{
            window:view.reaction?{title:'Reação disponível',icon:'fa-solid fa-bolt'}:{title:view.title},
            ...(view.reaction?{position:{width:Math.min(460,globalThis.innerWidth-24)}}:{}),
            content:view.reaction?reactionOfferMarkup(view.title,view.reaction):
                view.type==='reaction-choice'?`<div class="mv-private-prompt"><p>${escape(view.reason)}</p></div>`:`<p>${escape(view.reason)}</p>`,
            buttons:view.choices.map(option=>({action:'option-'+option.id,label:escape(option.label),callback:()=>({choice:option.id})})),rejectClose:false}),
        settle:(def,answer)=>def.expires>Date.now()&&def.data.choices.includes(answer.choice)?{choice:answer.choice}:null
    });
    const renderChoice=renderers.get('choice');
    registerPrivateCombatType('reaction-choice',{settle:handlers.get('choice'),
        render:async view=>await renderChoice(view)||{choice:'cancel'}});
    Hooks.on('createJournalEntry',entry=>{if(viewMeta(entry))void display(entry);});
    Hooks.on('updateJournalEntry',onUpdate);
    Hooks.on('deleteJournalEntry',entry=>{
        if(entry.getFlag(scope,'universalAuthority')&&awaitingAuthority.size)
            setTimeout(()=>void retryPrivateDecisions().catch(error=>console.error('Multiverso | Retomar decisão privada',error)),200);
    });
    const recover=()=>void resume().catch(error=>console.error('Multiverso | Retomar decisões privadas',error));
    Hooks.once('ready',recover);
    Hooks.on('userConnected',(user,connected)=>{
        if(!connected)for(const [id,query] of liveQueries)if(query.recipient===user.id)liveQueries.delete(id);
        recover();
    });
    Hooks.on('updateUser',(_user,changes)=>{if(changes.flags?.[scope]?.[keyFlag])recover();});
}
