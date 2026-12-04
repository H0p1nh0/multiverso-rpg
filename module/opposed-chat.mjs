import {combatCard,combatMetric,rollDetails,serializeCombatRoll} from './compact-combat-card.mjs';
// Teste contestado narrativo no chat: inicia pela ficha, responde pela última ficha interagida.
// A resposta não executa automaticamente consequências narrativas no defensor.
import {getLastInteractedActor} from './chat-roll-apply.mjs';
import {rollOriginalResistance} from './resistance-test.mjs';
const NS='multiverso-rpg';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const locks=new Set();
function markup(state){
 const rows=state.rolls.map((r,i)=>{
   const reply=state.responses?.[i];
   const roll=r.serialized?r:game.messages.get(r.rolledMessageId)?.rolls?.[0];
   const response=reply&&(reply.serialized?reply:game.messages.get(reply.rolledMessageId)?.rolls?.[0]);
   return `<div class="mv-compact-pair">${combatMetric(r.own,r.total,rollDetails(r.total,roll))}
      ${reply?combatMetric(r.targetSkill,reply.total,rollDetails(reply.total,response)):`<button type="button" data-mv-opposed-resist="${i}">Resistir · ${esc(r.targetSkill)}</button>`}</div>`;
 }).join('');
 return combatCard({name:state.itemName,attack:rows,footer:state.content?`<details class="mv-compact-description"><summary>Descrição</summary>${state.content}</details>`:''});
}
export async function createOpposedCard({actor,item,content,rolls}){
 const state={actorUuid:actor.uuid,actorName:actor.name,itemName:item.name,ownerId:game.user.id,content,rolls, responses:{}};
 return ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:markup(state),
  rolls:rolls.filter(r=>r.serialized).map(r=>Roll.fromData(r.serialized)),flags:{[NS]:{opposedCard:state}}});
}
async function resolveCard(message,index,actor,total,roll){
 const current=message.getFlag(NS,'opposedCard');
 if(!current?.rolls?.[index]||current.responses?.[index])return;
 const next=foundry.utils.deepClone(current);
 next.responses??={};next.responses[index]={uuid:actor.uuid,name:actor.name,total:Number(total),formula:roll.formula,serialized:serializeCombatRoll(roll)};
 await message.update({content:markup(next),rolls:[...message.rolls,roll],[`flags.${NS}.opposedCard`]:next});
}
async function resist(message,index,button){
 const state=message.getFlag(NS,'opposedCard');
 if(!state?.rolls?.[index]||state.responses?.[index])return;
 const actor=await getLastInteractedActor()??game.user.character;
 if(!actor)return ui.notifications.warn('Abra a ficha do personagem defensor antes de resistir.');
 if(!game.user.isGM&&!actor.testUserPermission(game.user,'OWNER'))return ui.notifications.warn('Você não controla essa ficha.');
 if(actor.uuid===state.actorUuid)return ui.notifications.warn('O conjurador não pode resistir à própria habilidade.');
 const lock=`${message.id}:${index}:${actor.uuid}`;
 if(locks.has(lock))return;
 locks.add(lock);button.disabled=true;
 try{
  if(message.getFlag(NS,'opposedCard')?.responses?.[index])return;
  const roll=await rollOriginalResistance(actor,state.rolls[index].targetSkill,null,{silent:true});
  if(!roll)return;
  if(game.user.isGM||state.ownerId===game.user.id){
   await resolveCard(message,index,actor,roll.total,roll.roll);
  }else{
   // A mensagem de resposta é validada pelo cliente autor do card (ou GM).
   const whisper=[...new Set([game.user.id,state.ownerId,...game.users.filter(user=>user.isGM).map(user=>user.id)])];
   await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),whisper,rolls:[roll.roll],
    content:'<div data-mv-hidden-chat-plan>Resposta contestada</div>',
    flags:{[NS]:{opposedReply:{cardId:message.id,index,actorUuid:actor.uuid,total:Number(roll.total)}}}});
  }
 }catch(e){console.error('Multiverso | Resistência contestada',e);ui.notifications.error('Não foi possível registrar a resistência.');}
 finally{locks.delete(lock);button.disabled=false;}
}
async function acceptReply(message){
 const reply=message.getFlag(NS,'opposedReply');if(!reply)return;
 const card=game.messages.get(reply.cardId),state=card?.getFlag(NS,'opposedCard');
 if(!state?.rolls?.[reply.index]||state.responses?.[reply.index])return;
 const activeGM=game.users.find(u=>u.isGM&&u.active);
 const responsible=activeGM?.id??state.ownerId;
 if(responsible!==game.user.id)return;
 const actor=await fromUuid(reply.actorUuid).catch(()=>null);
 const rolled=reply.rolledMessageId?game.messages.get(reply.rolledMessageId):message;
 if(!actor||actor.documentName!=='Actor'||actor.uuid===state.actorUuid)return;
 if(!message.author||(!message.author.isGM&&!actor.testUserPermission(message.author,'OWNER')))return;
 if(message.speaker?.actor!==actor.id||!rolled?.rolls?.length||rolled.author?.id!==message.author.id||rolled.speaker?.actor!==actor.id)return;
 if(!Number.isFinite(reply.total)||Number(rolled.rolls[0].total)!==Number(reply.total))return;
 await resolveCard(card,reply.index,actor,reply.total,rolled.rolls[0]);
}
function bind(message,html){
 const root=html instanceof HTMLElement?html:html?.[0]??html;
 if(!root?.querySelectorAll)return;
 if(message.getFlag?.(NS,'opposedReply')){root.hidden=true;return;}
 if(!message.getFlag?.(NS,'opposedCard'))return;
 for(const button of root.querySelectorAll('[data-mv-opposed-resist]')){
  if(button.dataset.mvReady)return;button.dataset.mvReady='1';
  button.addEventListener('click',()=>void resist(message,Number(button.dataset.mvOpposedResist),button));
 }
}
export function registerOpposedChat(){
 Hooks.on('renderChatMessageHTML',bind);Hooks.on('renderChatMessage',bind);
 Hooks.on('createChatMessage',m=>{void acceptReply(m).catch(e=>console.error('Multiverso | resposta contestada',e));});
 Hooks.once('ready',()=>{for(const m of game.messages.contents)if(m.getFlag?.(NS,'opposedReply'))void acceptReply(m).catch(console.error);});
}
