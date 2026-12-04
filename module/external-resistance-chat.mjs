// Resistência postergada do executor composto (um alvo, DT fixa).
// Nenhum custo ou efeito é registrado antes da resposta do defensor.
import {rollOriginalResistance} from './resistance-test.mjs';
import {diagnose} from './native-effects.mjs';
import {executeExternalAdvanced} from './external-advanced.mjs';
import {combatCard} from './compact-combat-card.mjs';
const NS='multiverso-rpg';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const working=new Set();
function html(s){
 const state=s.status==='done'?'Resistência resolvida e habilidade executada.':s.status==='processing'?'Aplicando o resultado...':s.status==='failed'?'Falha na execução; confira o console.':'Aguardando a resistência do alvo.';
 return combatCard({name:s.itemName,target:s.targetName,description:s.description,footer:
  `<div class="mv-cast-resistance"><div class="mv-resistance-prompt"><strong class="mv-resistance-label">${esc(s.testName)}</strong>
  <strong class="mv-resistance-dt">DT ${esc(s.dt)}</strong></div>${s.status==='pending'?
   '<div class="mv-resistance-actions"><button type="button" data-mv-external-resist>Realizar teste</button></div>':`<small>${state}</small>`}</div>`});
}
export async function queueExternalResistance({item,source,target,effects}){
 const testSpecs=[...new Map(effects.filter(e=>e.resistanceActive).map(e=>[`${e.testName}|${e.dt}`,{testName:e.testName,dt:e.dt}])).values()];
 if(testSpecs.length!==1)throw Error('O card de resistência para efeitos compostos exige um único teste e uma DT fixa.');
 const spec=testSpecs[0];if(!Number.isFinite(Number(spec.dt)))throw Error('DT de resistência inválida.');
 const p=item.system?.props??{};
 const description=String(p[item.type==='tecnica'?'descricaotecnica':'descricaoskill']||item.system?.descricao||'').trim();
 const state={itemUuid:item.uuid,itemName:item.name,casterUuid:source.uuid,casterName:source.name,targetUuid:target.actor.uuid,targetName:target.actor.name,tokenId:target.token.id,sceneId:canvas.scene?.id,testName:spec.testName,dt:Number(spec.dt),description,status:'pending',createdBy:game.user.id};
 return ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:source}),content:html(state),flags:{[NS]:{externalResistanceCard:state}}});
}
async function resist(message,button){
 const s=message.getFlag(NS,'externalResistanceCard');if(s?.status!=='pending')return;
 const actor=await fromUuid(s.targetUuid);if(!actor)return ui.notifications.warn('Alvo não encontrado.');
 if(!game.user.isGM&&!actor.testUserPermission(game.user,'OWNER'))return ui.notifications.warn('Somente o defensor ou o mestre podem clicar para resistir.');
 const lock=`${message.id}:${game.user.id}`;if(working.has(lock))return;
 working.add(lock);button.disabled=true;
 try{
  const result=await rollOriginalResistance(actor,s.testName,null,{silent:true});if(!result)return;
  const whisper=[...new Set([s.createdBy,...game.users.filter(u=>u.isGM).map(u=>u.id)])];
  await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),whisper,rolls:[result.roll],
   content:'<div data-mv-hidden-chat-plan>Resultado de resistência</div>',
   flags:{[NS]:{externalResistanceReply:{cardId:message.id,targetUuid:actor.uuid,total:Number(result.total)}}}});
 }catch(e){console.error('Multiverso | resistência externa no chat',e);ui.notifications.error('Não foi possível registrar a resistência.');}
 finally{working.delete(lock);button.disabled=false;}
}
async function processReply(replyMessage){
 const reply=replyMessage.getFlag(NS,'externalResistanceReply');if(!reply)return;
 const card=game.messages?.get(reply.cardId),s=card?.getFlag(NS,'externalResistanceCard');if(!s||s.status!=='pending'||s.targetUuid!==reply.targetUuid)return;
 // Somente quem criou a conjuração ou um mestre ativo conclui a execução.
 const activeGM=game.users.find(u=>u.isGM&&u.active);
 const responsible=activeGM?.id??s.createdBy;
 if(game.user.id!==responsible)return;
 const actor=await fromUuid(reply.targetUuid);
 const rollMessage=reply.rollMessageId?game.messages.get(reply.rollMessageId):replyMessage;
 if(!actor||actor.documentName!=='Actor'||(!replyMessage.author?.isGM&&!actor.testUserPermission(replyMessage.author,'OWNER')))return;
 if(replyMessage.speaker?.actor!==actor.id||!rollMessage?.rolls?.length||rollMessage.author?.id!==replyMessage.author.id||rollMessage.speaker?.actor!==actor.id||Number(rollMessage.rolls[0].total)!==Number(reply.total))return;
 const source=await fromUuid(s.casterUuid),item=await fromUuid(s.itemUuid);
 const token=canvas?.scene?.id===s.sceneId?canvas.tokens?.get(s.tokenId):null;
 if(!source||!item||!token||token.actor?.uuid!==s.targetUuid){ui.notifications.warn('Cena, habilidade ou alvo mudou. Faça a conjuração novamente.');return;}
 if(!source.isOwner||!actor.isOwner){ui.notifications.warn('O mestre precisa executar a aplicação da condição.');return;}
 const key=`${card.id}:process`;
 if(working.has(key))return;working.add(key);
 try{
  await card.update({[`flags.${NS}.externalResistanceCard.status`]:'processing',content:html({...s,status:'processing'})});
  const result=await executeExternalAdvanced(item,source,diagnose(item),{targetTokens:[token],resistanceTotals:{[`${s.testName}|${s.dt}`]:Number(reply.total)},resistanceRoll:rollMessage.rolls[0],reuseMessage:card});
  if(!result){await card.update({[`flags.${NS}.externalResistanceCard.status`]:'failed',content:html({...s,status:'failed'})});return;}
  await card.update({[`flags.${NS}.externalResistanceCard.status`]:'done'});
 }catch(e){console.error('Multiverso | aplicar resistência postergada',e);await card.update({[`flags.${NS}.externalResistanceCard.status`]:'failed',content:html({...s,status:'failed'})}).catch(()=>{});}
 finally{working.delete(key);}
}
function bind(message,htmlElement){
 if(!message.getFlag?.(NS,'externalResistanceCard'))return;
 const root=htmlElement instanceof HTMLElement?htmlElement:htmlElement?.[0]??htmlElement;
 const button=root?.querySelector?.('[data-mv-external-resist]');if(!button||button.dataset.mvReady)return;
 button.dataset.mvReady='1';button.addEventListener('click',()=>void resist(message,button));
}
export function registerExternalResistanceChat(){
 Hooks.on('renderChatMessageHTML',bind);Hooks.on('renderChatMessage',bind);
 Hooks.on('createChatMessage',m=>{void processReply(m).catch(e=>console.error('Multiverso | resposta externa',e));});
 Hooks.once('ready',()=>{for(const m of game.messages.contents)if(m.getFlag?.(NS,'externalResistanceReply'))void processReply(m).catch(console.error);});
}
