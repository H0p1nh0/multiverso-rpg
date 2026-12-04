import {combatCard,combatMetric,diceResults,escapeCombatText as escape,rollDetails,serializeCombatRoll} from './compact-combat-card.mjs';
import {naturalD20} from './universal-results.mjs';
import {rollOriginalResistance} from './resistance-test.mjs';
import {resolveTestKey,testLabel} from './pericia-fields.mjs';

const scope='multiverso-rpg';
const requestFlag='universalResistanceRequest';
const replyFlag='universalResistanceReply';
const waiting=new Map();
const rolling=new Set();
const isActiveGM=()=>game.user?.isGM&&game.users?.activeGM?.id===game.user.id;
const permitted=(actor,user)=>Boolean(user&&(user.isGM||actor?.testUserPermission(user,'OWNER')));

export function universalCastMarkup(cast,detail=''){
    const results=cast.resistances.map(({target,label,total,roll,dc})=>
        `<div class="mv-resistance-result">${combatMetric(label+' · DT '+dc,total,rollDetails(total,roll))}${target!==cast.source?`<small class="mv-result-target">${escape(target)}</small>`:''}</div>`);
    const damage=new Map(cast.damageBlocks??[]);
    const attacks=(cast.attacks??[]).map(({entry,targetUuid,result,roll,label,defenseRoll,defenseLabel})=>{
        const metric=combatMetric(label??'Ataque',result.total,rollDetails(result.total,roll));
        const value=damage.get(targetUuid)??'';
        damage.delete(targetUuid);
        const defense=defenseRoll?combatMetric(defenseLabel??'Defesa',result.defense,rollDetails(result.defense,defenseRoll)):'';
        return `<div class="mv-compact-pair"><small class="mv-result-target">${escape(entry)}</small>${metric}${value}${defense}</div>`;
    });
    const others=(cast.otherRolls??[]).map(({name,label,roll})=>
        combatMetric(name===cast.source?label:label+' · '+name,roll.total,rollDetails(roll.total,roll)));
    const standalone=Array.from(damage,([uuid,rows])=>
        `<div class="mv-compact-pair"><small class="mv-result-target">${escape(cast.damageNames?.get(uuid)??'')}</small>${rows}</div>`);
    return '<section class="mv-chat-effect mv-cast-story mv-universal-cast">'+combatCard({name:cast.item,source:cast.source,img:cast.img,
        status:cast.label===cast.item?'':cast.label,attack:[...attacks,...results,...others,...standalone].join(''),description:cast.description,footer:detail})+'</section>';
}
export function resistancePrompt(request){
    const caption=request.choices?'Escolher alternativa':'Realizar teste';
    const test=request.choices?'Escolha':escape(request.label);
    return `<div class="mv-cast-resistance"><div class="mv-resistance-prompt"><strong class="mv-resistance-label">${test}</strong>
        ${request.choices?'':`<strong class="mv-resistance-dt">DT ${escape(request.dc)}</strong>`}</div>
        ${request.target===request.source?'':`<small class="mv-result-target">${escape(request.target)}</small>`}
        <div class="mv-resistance-actions"><button type="button" data-mv-universal-resist hidden>${caption}</button>
        <button type="button" data-mv-universal-cancel-resist hidden>Cancelar</button></div></div>`;
}

export function verifiedStageReply(request,message,actor){
    const reply=message.getFlag(scope,replyFlag);
    if(!actor||!permitted(actor,message.author)||reply?.id!==request.id||reply.cardId!==request.cardId||message.speaker?.actor!==actor.id)return null;
    if(request.choices)return request.choices.some(option=>option.id===reply.choice)?reply.choice:null;
    const roll=message.rolls?.[0];
    if(message.getFlag(scope,'universalResistanceRoll')!==reply.id||!Number.isFinite(roll?.total))return null;
    return rollData(roll);
}

export function rollData(roll){
    return {total:roll.total,natural:naturalD20(roll),...(roll.formula?{formula:roll.formula,dice:diceResults(roll),...(roll.toJSON?{serialized:serializeCombatRoll(roll)}:{})}:{})};
}

async function requestStage({item,source,target,test,dc,choices,cast,onCard,requestId}){
    const request={id:requestId??crypto.randomUUID(),item:item.name,source:source.name,target:target.name,targetUuid:target.uuid,
        testId:test?.id??'choice',itemUuid:item.uuid,expires:Date.now()+600000,test:test?.name,label:test?testLabel(test.name):null,
        dc,gm:game.user.id,...(choices?{choices}:{})};
    let resolve;
    const reply=new Promise(done=>{resolve=done;});
    waiting.set(request.id,{request,resolve});
    const timeout=setTimeout(()=>resolve({paused:true}),600000);
    try{
        let message=cast.message;
        if(!message){
            message=cast.message=await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:source}),
                content:universalCastMarkup(cast,'<p>Preparando etapa.</p>'),flags:{[scope]:{universalCastItem:item.uuid,...(cast.offerKey?{universalOfferKey:cast.offerKey}:{})}}});
        }
        request.cardId=message.id;
        // O ID do card precisa estar confirmado no rascunho antes de aceitar respostas.
        if(onCard)await onCard(message);
        const recover=()=>{for(const entry of game.messages.contents){const result=verifiedStageReply(request,entry,target);if(result!==null)return result;}};
        const existing=recover();
        if(existing===undefined){
            await message.update({content:universalCastMarkup(cast,resistancePrompt(request)),['flags.'+scope+'.'+requestFlag]:request});
            const concurrent=recover();
            if(concurrent!==undefined)resolve(concurrent);
        }else resolve(existing);
        const result=await reply;
        const status=result?.paused?'Etapa expirada. Retome a ativação para continuar.':result==null?'Etapa cancelada.':'Aguardando conclusão da ativação.';
        if(isActiveGM())await message.update({content:universalCastMarkup(cast,'<p>'+status+'</p>'),['flags.'+scope+'.-='+requestFlag]:null})
            .catch(error=>console.error('Multiverso | fechar solicitação',error));
        return result;
    }finally{clearTimeout(timeout);waiting.delete(request.id);}
}

export async function requestUniversalResistance(options){
    if(!globalThis.ChatMessage?.create||!globalThis.Hooks?.on){
        const result=await rollOriginalResistance(options.target,options.test.name,null,{silent:true,withoutConsumption:true});
        return result?result.roll?rollData(result.roll):{total:result.total}:null;
    }
    return requestStage(options);
}
export function requestUniversalChoice(options){return requestStage(options);}

async function rollReply(message,button){
    const request=message.getFlag(scope,requestFlag);
    if(!request||request.expires<Date.now()||rolling.has(message.id))return;
    rolling.add(message.id);
    button.disabled=true;
    try{
        const actor=await fromUuid(request.targetUuid);
        if(!actor||!permitted(actor,game.user))return;
        if(game.messages.contents.some(entry=>verifiedStageReply(request,entry,actor)!==null))return;
        const whisper=[...new Set([...game.users.filter(user=>user.isGM).map(user=>user.id),game.user.id])];
        const base={speaker:ChatMessage.getSpeaker({actor}),whisper};
        if(request.choices){
            const choice=await foundry.applications.api.DialogV2.wait({window:{title:'Multiverso • '+request.item},
                content:'<p>Escolha uma alternativa para '+escape(request.target)+'.</p>',
                buttons:[...request.choices.map(option=>({action:'option-'+option.id,label:escape(option.label),callback:()=>option.id})),
                    {action:'cancel-choice',label:'Fechar',callback:()=>null}],rejectClose:false});
            if(!request.choices.some(option=>option.id===choice))return;
            await ChatMessage.create({...base,content:'<p>Alternativa registrada.</p>',
                flags:{[scope]:{[replyFlag]:{id:request.id,cardId:message.id,choice}}}});
        }else{
            const result=await rollOriginalResistance(actor,request.label,resolveTestKey(request.test),{withoutConsumption:true,silent:true});
            if(!result?.roll)return;
            await result.roll.toMessage({...base,flags:{[scope]:{[replyFlag]:{id:request.id,cardId:message.id},universalResistanceRoll:request.id}}});
        }
    }finally{rolling.delete(message.id);button.disabled=false;}
}

async function acceptReply(message){
    if(!isActiveGM())return;
    const entry=waiting.get(message.getFlag(scope,replyFlag)?.id);
    if(!entry||entry.request.gm!==game.user.id)return;
    const actor=await fromUuid(entry.request.targetUuid);
    const result=verifiedStageReply(entry.request,message,actor);
    if(result!==null)entry.resolve(result);
}

function bind(message,html){
    const root=html?.querySelector?html:html?.[0];
    if(message.getFlag(scope,replyFlag)||message.getFlag(scope,'universalTestRoll')){if(root)root.hidden=true;return;}
    const request=message.getFlag(scope,requestFlag);
    if(!request)return;
    const button=root?.querySelector('[data-mv-universal-resist]');
    if(button&&!button.dataset.mvBound){
        button.dataset.mvBound='1';
        button.addEventListener('click',()=>void rollReply(message,button).catch(error=>ui.notifications.warn(error.message)));
        void fromUuid(request.targetUuid).then(actor=>{button.hidden=request.expires<Date.now()||!permitted(actor,game.user);})
            .catch(()=>{button.hidden=true;});
    }
    const cancel=root?.querySelector('[data-mv-universal-cancel-resist]');
    if(cancel){
        cancel.hidden=!(isActiveGM()&&waiting.has(request.id));
        if(!cancel.dataset.mvBound){cancel.dataset.mvBound='1';cancel.addEventListener('click',()=>waiting.get(request.id)?.resolve(null));}
    }
}

export function registerUniversalResistanceChat(){
    Hooks.on('renderChatMessageHTML',bind);
    Hooks.on('renderChatMessage',bind);
    Hooks.on('createChatMessage',message=>void acceptReply(message).catch(error=>console.error('Multiverso | validar resistência',error)));
}
