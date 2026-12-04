const scope='multiverso-rpg';
const flag='universalAuthority';
const leaseMs=120000;
const claimName='Multiverso · Gravação de ativação';

function ensureAuthority(){
    if(!game.user?.isGM||game.users?.activeGM?.id!==game.user.id)
        throw Error('Somente o mestre ativo pode aplicar ou recuperar ativações.');
}

function claims(){
    return [...game.journal].filter(entry=>entry.getFlag(scope,flag)?.nonce);
}

async function serverClaims(){
    const documents=await JournalEntry.database.get(JournalEntry,{query:{name:claimName}},game.user);
    return documents.filter(entry=>entry.getFlag(scope,flag)?.nonce);
}

async function holdBrowserLock(){
    if(!globalThis.navigator?.locks)throw Error('Abra o Foundry por HTTPS ou localhost para coordenar abas com segurança.');
    let release;
    const untilReleased=new Promise(resolve=>{release=resolve;});
    return new Promise((resolve,reject)=>{
        navigator.locks.request(`multiverso:${game.world.id}:universal-writes`,{ifAvailable:true},async lock=>{
            if(!lock){reject(Error('Outra aba deste navegador já está gravando uma ativação.'));return;}
            resolve(release);
            await untilReleased;
        }).catch(reject);
    });
}

async function takeAuthority({recover=false}={}){
    if(!globalThis.JournalEntry?.create)return null;
    ensureAuthority();
    if(!game.journal?.get||!game.world?.id)throw Error('A coordenação de gravação ainda não está disponível neste mundo.');
    const release=await holdBrowserLock();
    try{
        ensureAuthority();
        const previous=await serverClaims();
        if(previous.length&&!recover)throw Error('Já existe uma gravação pendente. Conclua-a ou use a recuperação.');
        for(const entry of previous){
            const data=entry.getFlag(scope,flag);
            if(!Number.isFinite(data.created)||Date.now()-data.created<leaseMs)
                throw Error('Há uma gravação recente. Aguarde dois minutos antes de recuperar.');
            if(data.owner!==game.user.id&&game.users.get(data.owner)?.active)
                throw Error('O mestre que iniciou a gravação continua conectado.');
        }
        for(const entry of previous)await entry.delete();
        const record={nonce:crypto.randomUUID(),owner:game.user.id,created:Date.now()};
        const entry=await JournalEntry.create({name:claimName,
            ownership:{default:0},flags:{[scope]:{[flag]:record}}},{renderSheet:false});
        if(!entry?.id)throw Error('O Foundry não confirmou o registro de gravação.');
        const receipt={...record,id:entry.id,release};
        try{await verifyUniversalServerAuthority(receipt);}
        catch(error){await releaseUniversalAuthority(receipt);throw error;}
        return receipt;
    }catch(error){release();throw error;}
}

export function acquireUniversalAuthority(){
    return takeAuthority();
}

export function verifyUniversalAuthority(receipt){
    if(!receipt)return;
    ensureAuthority();
    const active=claims();
    if(active.length!==1||active[0].id!==receipt.id||
        active[0].getFlag(scope,flag)?.nonce!==receipt.nonce)
        throw Error('O registro de gravação mudou ou há uma sessão concorrente.');
}

export async function verifyUniversalServerAuthority(receipt){
    if(!receipt)return;
    ensureAuthority();
    const active=await serverClaims();
    ensureAuthority();
    if(active.length!==1||active[0].id!==receipt.id||
        active[0].getFlag(scope,flag)?.nonce!==receipt.nonce)
        throw Error('O servidor não confirmou uma única sessão de gravação.');
}

export async function releaseUniversalAuthority(receipt){
    if(!receipt)return;
    try{
        const record=game.journal.get(receipt.id);
        if(record?.getFlag(scope,flag)?.nonce===receipt.nonce)await record.delete();
    }finally{receipt.release();}
}

export function recoverUniversalAuthority(){
    return takeAuthority({recover:true});
}
