import {acquireUniversalAuthority,releaseUniversalAuthority,verifyUniversalServerAuthority} from './universal-authority.mjs';

const scope='multiverso-rpg';
const key='universalNarrativeDrafts';
const receipt='universalNarrativeReceipts';

export function registerUniversalNarratives(){
    game.settings.register(scope,key,{scope:'world',config:false,restricted:true,type:Object,default:{}});
}

export function readNarrativeDraft(item){
    if(!narrativeStoreAvailable())return null;
    return game.settings.get(scope,key)?.[item.uuid]??null;
}

export function narrativeStoreAvailable(){
    return Boolean(game.settings?.settings?.has(`${scope}.${key}`));
}

export function narrativeCommitted(actor,item,draft){
    return actor.getFlag(scope,receipt)?.[item.id]===draft.id;
}

export function narrativeCommitPatch(item,draft){
    return {[`flags.${scope}.${receipt}.${item.id}`]:draft.id};
}

export async function writeNarrativeDraft(item,expected,next,heldAuthority=null){
    if(!narrativeStoreAvailable())return;
    const authority=heldAuthority??await acquireUniversalAuthority();
    try{
        await verifyUniversalServerAuthority(authority);
        const all={...(game.settings.get(scope,key)??{})};
        if(JSON.stringify(all[item.uuid]??null)!==JSON.stringify(expected))
            throw Error('O registro das decisões mudou em outra sessão. Reabra a habilidade.');
        if(next)all[item.uuid]=next;
        else delete all[item.uuid];
        await game.settings.set(scope,key,all);
    }finally{
        if(!heldAuthority)await releaseUniversalAuthority(authority);
    }
}
