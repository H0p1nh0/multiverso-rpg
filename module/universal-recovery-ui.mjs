import {recoverUniversalJournal} from './universal-journal.mjs';

const canRecover=()=>game.user?.isGM&&game.users?.activeGM?.id===game.user.id;

export async function offerUniversalRecovery(reason=''){
    if(!canRecover())return;
    const escape=foundry.utils.escapeHTML;
    const accepted=await foundry.applications.api.DialogV2.confirm({
        window:{title:'Multiverso — Recuperar ativações'},rejectClose:false,
        content:'<div class="mv-conf-original"><div class="mv-conf-top"><h2>Recuperar ativações</h2></div>'+`<div class="mv-conf-inner"><p>${escape(reason)}</p><p>Confere as gravações e desfaz apenas aplicações incompletas que podem ser revertidas com segurança.</p></div></div>`,
        yes:{label:'Verificar gravações'},no:{label:'Fechar',default:true}
    });
    if(!accepted||!canRecover())return;
    try{
        const {recovered,blocked}=await recoverUniversalJournal();
        if(blocked.length)ui.notifications.warn(blocked.join(' '));
        else ui.notifications.info(recovered.length?`Ativações resolvidas: ${recovered.length}.`:'Nenhuma ativação pendente.');
    }catch(error){ui.notifications.warn(error.message);}
}

export function notifyUniversalRecovery(reason){
    ui.notifications.warn(reason);
    if(canRecover())void offerUniversalRecovery(reason).catch(error=>console.error('Multiverso | recuperação',error));
}
