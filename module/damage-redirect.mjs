const scope='multiverso-rpg';

export function damageRedirectOf(actor) {
    const redirects=[];
    for(const effect of actor.effects??[]){
        if(effect.disabled||effect.isSuppressed)continue;
        const link=effect.getFlag?.(scope,'universalDamageRedirect');
        if(!link)continue;
        if(typeof link.recipientUuid!=='string'||!Number.isSafeInteger(link.percent)||link.percent<1||link.percent>100)
            throw Error('Vínculo de redirecionamento inválido.');
        redirects.push({id:effect.id,recipientUuid:link.recipientUuid,percent:link.percent});
    }
    if(redirects.length>1)throw Error(`Escolha um único vínculo ativo de redirecionamento em ${actor.name}.`);
    return redirects[0]??null;
}

export async function splitRedirectedDamage(actor,amount,link,resolve=fromUuid) {
    const moved=link?Math.floor(amount*link.percent/100):0;
    if(!moved)return {remaining:amount,moved,recipient:null};
    const recipient=await resolve(link.recipientUuid);
    if(recipient?.documentName!=='Actor'||!recipient.isOwner||recipient.uuid===actor.uuid)
        throw Error('Destino do redirecionamento indisponível.');
    return {remaining:amount-moved,moved,recipient};
}
