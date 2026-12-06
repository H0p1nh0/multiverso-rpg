import {worldRadius} from './area-targeting.mjs';
import {acquireUniversalAuthority,verifyUniversalServerAuthority,releaseUniversalAuthority} from './universal-authority.mjs';

const scope='multiverso-rpg', flag='universalCreatureBonds', counters='universalBondCounters';
export const bondOperations={create:'Criar vínculo',prepare:'Preparar uso do vínculo',use:'Usar vínculo',weapon:'Atacar com arma vinculada'};
export const bondPeriods={link:'Vínculo',turno:'Turno da fonte',rodada:'Rodada',cena:'Cena',descanso_curto:'Descanso curto',descanso_longo:'Descanso longo'};
export const bondConditions={zero:'PV zerados',unconscious:'Inconsciência',incapacitated:'Incapacidade',dead:'Morte'};
export const attackModes={melee:'Corpo a corpo',ranged:'À distância'};
export const attackOrigins={fisico:'Físico',magico:'Mágico'};
const identity=/^[a-z][a-z0-9_-]{0,63}$/i;
const owns=(object,key)=>Object.hasOwn(object,key);
function fields(data,mandatory,optional){
    if(!data||typeof data!=='object'||Array.isArray(data)||mandatory.some(key=>!owns(data,key))||
        Object.keys(data).some(key=>!mandatory.includes(key)&&!optional.includes(key)))throw Error('Configuração de vínculo inválida.');
}
const int=(value,max=100)=>Number.isSafeInteger(value)&&value>=1&&value<=max;
const distance=value=>Number.isFinite(value)&&value>0&&value<=10000;
function filters(data,extra=[]){
    fields(data,[],['mode','origin',...extra]);
    if(data.mode!==undefined&&!owns(attackModes,data.mode)||data.origin!==undefined&&!owns(attackOrigins,data.origin))
        throw Error('Perfil de ataque do vínculo inválido.');
}

export function validateBondActivation(activation){
    const bond=activation.bond, limit=activation.sharedUse;
    if(limit!==undefined){
        fields(limit,['key','period','limit'],['mode']);
        if(!identity.test(limit.key)||typeof limit.key!=='string'||!owns(bondPeriods,limit.period)||!int(limit.limit,1000000)||
            limit.mode!==undefined&&(typeof limit.mode!=='string'||!identity.test(limit.mode))||
            limit.period==='link'&&(!bond||bond.operation==='create'))throw Error('Configure um limite compartilhado válido.');
    }
    if(activation.offer!==undefined&&(typeof activation.offer!=='boolean'||!activation.trigger||activation.trigger==='manual'))
        throw Error('A confirmação opcional exige um gatilho.');
    if(activation.attackFilter!==undefined){
        filters(activation.attackFilter);
        if(!['ataque','ataque_acertado','ataque_errado','ataque_critico','dano_causado','dano_recebido'].includes(activation.trigger))
            throw Error('O perfil exige um evento de ataque ou dano.');
    }
    if(bond===undefined)return;
    fields(bond,['key','operation'],['create','requirePrepared','consume','event','range','weaponMode']);
    if(typeof bond.key!=='string'||!identity.test(bond.key)||!owns(bondOperations,bond.operation))throw Error('Informe o vínculo e sua operação.');
    for(const option of ['requirePrepared','consume'])
        if(bond[option]!==undefined&&typeof bond[option]!=='boolean')throw Error('Opção de vínculo inválida.');
    if(bond.range!==undefined&&!distance(bond.range))throw Error('Alcance de vínculo inválido.');
    if(bond.event!==undefined&&(!['linkedAttack','linkedDamageOther'].includes(bond.event)||bond.operation==='create'||
        !['ataque_acertado','dano_causado'].includes(activation.trigger)||
        (bond.event==='linkedDamageOther')!==(activation.trigger==='dano_causado')))
        throw Error('Escolha um evento compatível com o destinatário vinculado.');
    if(bond.weaponMode!==undefined&&(bond.operation!=='weapon'||!owns(attackModes,bond.weaponMode)))throw Error('Escolha um perfil válido para a arma.');
    if(bond.operation==='weapon'&&(activation.trigger&&activation.trigger!=='manual'||activation.action==='passiva'))
        throw Error('Um ataque vinculado exige ativação manual.');
    if(bond.operation!=='create'){
        if(bond.create!==undefined)throw Error('A configuração inicial pertence à criação do vínculo.');
        return;
    }
    const create=bond.create;
    fields(create,['maximum','overflow','target','duration'],['range','endOutOfRange','voluntary','endOn','endOnStatus','modifier','visibility']);
    if(!int(create.maximum,20)||!['replace','reject'].includes(create.overflow)||!['selected','eventTarget'].includes(create.target)||
        create.target==='eventTarget'&&!['ataque_acertado','ataque_critico','dano_causado','dano_recebido'].includes(activation.trigger)||
        create.range!==undefined&&!distance(create.range))
        throw Error('Limite, destinatário ou alcance de vínculo inválido.');
    for(const option of ['voluntary','endOutOfRange'])
        if(create[option]!==undefined&&typeof create[option]!=='boolean')throw Error('Opção de encerramento inválida.');
    if(create.visibility!==undefined&&!['participants','source','gm'].includes(create.visibility))throw Error('Visibilidade de vínculo inválida.');
    if(create.endOutOfRange&&!create.range)throw Error('Informe o alcance para encerrar por distância.');
    fields(create.duration,['kind'],['turns']);
    if(!['source','target','untilEnd'].includes(create.duration.kind)||
        create.duration.kind!=='untilEnd'&&!int(create.duration.turns))throw Error('Duração de vínculo inválida.');
    if(create.endOn!==undefined&&(!Array.isArray(create.endOn)||create.endOn.length>8||
        create.endOn.some(rule=>!['source','target'].some(subject=>Object.keys(bondConditions).some(condition=>rule===subject+':'+condition)))))
        throw Error('Condição de encerramento inválida.');
    if(create.endOnStatus!==undefined){
        if(!Array.isArray(create.endOnStatus)||create.endOnStatus.length>12)throw Error('Lista de condições de término inválida.');
        for(const rule of create.endOnStatus){
            fields(rule,['subject','name'],[]);
            if(!['source','target'].includes(rule.subject)||typeof rule.name!=='string'||!rule.name.trim()||rule.name.length>120)
                throw Error('Informe a ficha e o nome da condição de término.');
        }
    }
    if(create.modifier!==undefined){
        filters(create.modifier,['value','target']);
        if(!Number.isSafeInteger(create.modifier.value)||Math.abs(create.modifier.value)>100||
            !['any','source','thirdParty'].includes(create.modifier.target))throw Error('Modificador de ataque do vínculo inválido.');
    }
}

export const actorFromBondUuid=uuid=>uuid?globalThis.fromUuidSync?.(uuid)??null:null;
const allBonds=source=>Object.values(source?.getFlag?.(scope,flag)??{}).flat();
const group=(item,key)=>item.id+':'+key;
const master=()=>globalThis.game?.user?.isGM&&game.users?.activeGM?.id===game.user.id;
const actorKey=actor=>actor?.uuid??'';
function sceneActors(){
    const actors=new Map(Array.from(globalThis.game?.actors??[]).map(actor=>[actor.uuid,actor]));
    for(const token of globalThis.canvas?.tokens?.placeables??[])if(token.actor)actors.set(token.actor.uuid,token.actor);
    return Array.from(actors.values());
}
function tokenOf(actor,preferred){
    const tokens=globalThis.canvas?.tokens?.placeables??[];
    return tokens.find(t=>t.document?.uuid===preferred&&t.actor?.uuid===actor?.uuid)??tokens.find(t=>t.actor?.uuid===actor?.uuid);
}
export function tokenDocumentDistance(first,second){
    const scene=first?.parent;
    if(!scene||scene.id!==second?.parent?.id)return Infinity;
    const unit=worldRadius({value:1,unit:'m'},scene);
    const dx=first.x-second.x+(first.width-second.width)*scene.grid.size/2;
    const dy=first.y-second.y+(first.height-second.height)*scene.grid.size/2;
    return unit>0?Math.hypot(dx,dy)/unit:Infinity;
}
export function creatureDistance(source,target,{sourceToken,targetToken}={}){
    const scene=globalThis.canvas?.scene,a=tokenOf(source,sourceToken),b=tokenOf(target,targetToken);
    if(!scene||!a||!b)return tokenDocumentDistance(actorFromBondUuid(sourceToken),actorFromBondUuid(targetToken));
    const unit=worldRadius({value:1,unit:'m'},scene);
    const center=token=>Number.isFinite(token.document?.x)?{
        x:token.document.x+token.document.width*scene.grid.size/2,
        y:token.document.y+token.document.height*scene.grid.size/2
    }:token.center;
    const first=center(a),second=center(b);
    return unit>0?Math.hypot(first.x-second.x,first.y-second.y)/unit:Infinity;
}
const conditionName=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
function unavailable(actor,status,custom=false){
    if(!actor)return true;
    if(status==='zero')return Number(actor.system?.pv_atual)<=0;
    const aliases={unconscious:['unconscious','inconsciente'],incapacitated:['incapacitated','incapacitado','paralyzed','paralisado','morrendo'],
        dead:['dead','morto','morte']};
    const matching=new Set(custom?[conditionName(status)]:aliases[status]??[]);
    return Array.from(actor.statuses??[]).some(id=>matching.has(id))||Array.from(actor.effects??[]).some(effect=>
        !effect.disabled&&!effect.isSuppressed&&matching.has(conditionName(effect.name)));
}
const matches=(filters,profile)=>!filters||(!filters.mode||filters.mode===profile?.mode)&&(!filters.origin||filters.origin===profile?.origin);

function deadline(actor,turns,combat=globalThis.game?.combat){
    const index=combat?.turns?.findIndex(member=>member.actor?.uuid===actor?.uuid)??-1;
    if(!combat?.started||index<0)throw Error('Inclua a criatura que controla a duração na iniciativa.');
    const round=combat.round+turns-1+(index<=combat.turn?1:0);
    return {combat:combat.id,round,actor:actor.uuid};
}
function afterDeadline(value,combat){
    if(!value)return false;
    if(combat?.id!==value.combat)combat=globalThis.game?.combats?.get?.(value.combat);
    if(!combat?.started)return true;
    const index=combat.turns?.findIndex(member=>member.actor?.uuid===value.actor)??-1;
    return index<0||combat.round>value.round||combat.round===value.round&&combat.turn>index;
}
function live(bond,source,target,combat=globalThis.game?.combat){
    if(!source||!target||afterDeadline(bond.deadline,combat))return false;
    const cfg=bond.config;
    if(cfg.endOn?.some(rule=>{const [subject,status]=rule.split(':');return unavailable(subject==='source'?source:target,status);}))return false;
    if(cfg.endOnStatus?.some(rule=>unavailable(rule.subject==='source'?source:target,rule.name,true)))return false;
    return !cfg.endOutOfRange||creatureDistance(source,target,bond)<=cfg.range+.001;
}
function inRange(bond,source,target,range=bond.config.range) {
    return !range||creatureDistance(source,target,bond)<=range+.001;
}
export function bondAttackModifier(attacker,target,profile,sources=sceneActors()){
    if(!attacker||!target||attacker.uuid===target.uuid)return 0;
    let total=0;
    for(const source of sources){
        for(const bond of allBonds(source)){
            const rule=bond.config.modifier;
            if(!rule||bond.targetUuid!==attacker.uuid||!matches(rule,profile)||!live(bond,source,attacker)||!inRange(bond,source,attacker))continue;
            if(rule.target==='source'&&target.uuid!==source.uuid||rule.target==='thirdParty'&&target.uuid===source.uuid)continue;
            total+=rule.value;
        }
    }
    return total;
}
export function bondsForEvent(attacker,event){
    if(!['ataque_acertado','dano_causado'].includes(event?.type)||!event.targetUuid||event.type==='dano_causado'&&!(event.amount>0))return [];
    return sceneActors().flatMap(source=>allBonds(source).filter(bond=>bond.targetUuid===attacker?.uuid&&live(bond,source,attacker)&&
        inRange(bond,source,attacker)).map(bond=>({source,bond,event:{...event,bondId:bond.id,bondItemId:bond.itemId,
            bondSourceUuid:source.uuid,attackerUuid:attacker.uuid,damageRecipientUuid:event.type==='dano_causado'?event.targetUuid:null}})));
}

function restMarker(source,period){
    if(period==='descanso_curto'||period==='descanso_longo')return source.getFlag(scope,'recargaSequenciasV58')?.[period]??0;
    return null;
}
export function sharedBondStatus(source,item,limit,bond=null,combat=globalThis.game?.combat){
    if(!limit)return {ok:true};
    const {period,mode}=limit;
    const rests=restMarker(source,period);
    const scene=globalThis.canvas?.scene?.id??globalThis.game?.scenes?.active?.id??'fora';
    const history=source?.getFlag?.(scope,'recargaSequenciasV58')??{};
    const ownIndex=combat?.turns?.findIndex(member=>member.actor?.uuid===source?.uuid)??-1;
    const turn=combat?.started&&ownIndex>=0?`${combat.id}:${combat.round-(combat.turn<ownIndex?1:0)}`:'fora';
    const marker=({link:bond?.id,rodada:`${combat?.id??scene}:${combat?.round??0}`,turno:turn,cena:scene+':'+(history.cena??0)})[period]??String(rests??0);
    if(period==='link'&&!bond)return {ok:false,remaining:0};
    const key=item.id+':'+limit.key+(period==='link'?':'+bond.id:'');
    const record=source.getFlag(scope,counters)?.[key];
    const same=record?.marker===marker;
    const used=same?record.used:0;
    const remaining=Math.max(0,limit.limit-used);
    const compatible=!mode||!same||!record.mode||record.mode===mode;
    return {ok:remaining>0&&compatible,remaining:compatible?remaining:0,used,marker,key,mode:mode??(same?record.mode:null)??null};
}
export function bondCounterPatch(status){
    return status?.key?{[`flags.${scope}.${counters}.${status.key}`]:{marker:status.marker,used:status.used+1,mode:status.mode}}:{};
}

function pruneCounters(source,retired){
    const ids=new Set(retired.map(bond=>bond.id));
    return Object.fromEntries(Object.keys(source.getFlag(scope,counters)??{}).filter(key=>ids.has(key.split(':').at(-1)))
        .map(key=>[`flags.${scope}.${counters}.-=${key}`,null]));
}
export function planBond(source,item,activation,event,selected=[],operationId=null){
    const spec=activation.bond;
    if(!spec){
        const status=sharedBondStatus(source,item,activation.sharedUse);
        if(!status.ok)throw Error('O limite compartilhado foi atingido.');
        return {patch:bondCounterPatch(status),targets:[]};
    }
    const key=group(item,spec.key), path=`flags.${scope}.${flag}.${key}`;
    const stored=source.getFlag(scope,flag)?.[key]??[];
    const current=stored.filter(bond=>live(bond,source,actorFromBondUuid(bond.targetUuid)));
    if(spec.operation==='create'){
        if(event?.bondId)throw Error('Este evento pertence a um vínculo existente.');
        const recipients=spec.create.target==='eventTarget'?[actorFromBondUuid(event?.targetUuid)].filter(Boolean):selected;
        if(!recipients.length||recipients.some(target=>target.uuid===source.uuid)||recipients.length>spec.create.maximum)throw Error('Selecione destinatários válidos para vincular.');
        const remaining=current.filter(bond=>!recipients.some(target=>target.uuid===bond.targetUuid));
        const overflow=remaining.length+recipients.length-spec.create.maximum;
        if(overflow>0&&spec.create.overflow==='reject')throw Error('O máximo de criaturas vinculadas foi atingido.');
        const created=recipients.map((target,index)=>{
            const duration=spec.create.duration;
            const draft={id:operationId?(operationId+'-'+index):'prévia',key:spec.key,itemId:item.id,name:item.name,targetUuid:target.uuid,
                sourceToken:tokenOf(source)?.document?.uuid??null,targetToken:tokenOf(target)?.document?.uuid??null,config:spec.create,
                deadline:duration.kind==='untilEnd'?null:deadline(duration.kind==='source'?source:target,duration.turns)};
            if(spec.create.endOutOfRange&&!inRange(draft,source,target))throw Error('O alvo do vínculo está fora do alcance.');
            if(!live(draft,source,target))throw Error('Uma condição impede a criação do vínculo.');
            return draft;
        });
        const status=sharedBondStatus(source,item,activation.sharedUse);
        if(!status.ok)throw Error('O limite compartilhado foi atingido.');
        const kept=remaining.slice(Math.max(0,overflow));
        const retired=stored.filter(bond=>!kept.includes(bond));
        return {targets:recipients,patch:{[path]:[...kept,...created],...pruneCounters(source,retired),...bondCounterPatch(status)}};
    }
    const bound=current.filter(bond=>!event?.bondId||bond.id===event.bondId).filter(bond=>{
        const target=actorFromBondUuid(bond.targetUuid);
        if(spec.event&&(!event?.bondId||event.bondItemId!==item.id||event.attackerUuid!==bond.targetUuid))return false;
        if(spec.event==='linkedDamageOther'&&(!event.damageRecipientUuid||[source.uuid,bond.targetUuid].includes(event.damageRecipientUuid)))return false;
        if(!spec.event&&event?.bondId)return false;
        if((spec.range||spec.operation==='prepare')&&!inRange(bond,source,target,spec.range??bond.config.range))return false;
        if(spec.operation==='prepare'&&bond.prepared)return false;
        if(spec.requirePrepared){
            const combat=globalThis.game?.combat;
            if(!bond.prepared||bond.consumed||afterDeadline(bond.prepared,combat)||combat?.id!==bond.prepared.combat||
                combat?.round!==bond.prepared.round||combat?.combatant?.actor?.uuid!==source.uuid)return false;
        }
        if(spec.consume&&bond.consumed)return false;
        return sharedBondStatus(source,item,activation.sharedUse,bond).ok;
    });
    if(!bound.length)throw Error('Não há vínculo disponível para esta ativação.');
    const chosen=spec.operation==='weapon'||spec.operation==='prepare'||spec.consume||activation.sharedUse?.period==='link'?[bound.at(-1)]:bound;
    const updated=current.map(bond=>!chosen.includes(bond)?bond:spec.operation==='prepare'?{...bond,prepared:deadline(source,1)}:
        spec.consume?{...bond,consumed:true}:bond);
    return {chosen,targets:chosen.map(bond=>actorFromBondUuid(bond.targetUuid)),patch:{
        ...(spec.operation==='prepare'||spec.consume?{[path]:updated}:{}),
        ...bondCounterPatch(sharedBondStatus(source,item,activation.sharedUse,chosen[0]))
    }};
}

export function eventMatchesBond(activation,event){
    if(!matches(activation.attackFilter,event.attack))return false;
    if(activation.bond?.event)return !!event.bondId&&activation.bond.event===(event.type==='dano_causado'?'linkedDamageOther':'linkedAttack');
    return !event.bondId;
}
export function bondRows(actor){
    return sceneActors().concat(actor??[]).filter((source,index,list)=>list.findIndex(row=>row.uuid===source.uuid)===index).flatMap(source=>
        allBonds(source).flatMap(bond=>{
            const target=actorFromBondUuid(bond.targetUuid);
            if(!target||actor.uuid!==source.uuid&&actor.uuid!==target.uuid||!live(bond,source,target))return [];
            const user=globalThis.game?.user,visibility=bond.config.visibility??'participants';
            const sourceSide=actor.uuid===source.uuid;
            if(user&&!user.isGM&&(visibility==='gm'||!sourceSide&&visibility==='source'||
                !actor.testUserPermission?.(user,'OBSERVER')))return [];
            const item=source.items?.get(bond.itemId);
            const limits=(item?.getFlag(scope,'universalAbility')?.activations??[]).filter(a=>a.sharedUse&&a.bond?.key===bond.key)
                .filter((a,index,list)=>list.findIndex(row=>row.sharedUse.key===a.sharedUse.key)===index)
                .map(a=>a.label+' · '+sharedBondStatus(source,item,a.sharedUse,bond).remaining+' restante(s)');
            return [{...bond,sourceSide,prepared:afterDeadline(bond.prepared,globalThis.game?.combat)?null:bond.prepared,sourceName:source.name,targetName:target.name,sourceUuid:source.uuid,remaining:sourceSide?limits:[],
                suspended:!inRange(bond,source,target),canEnd:source.uuid===actor.uuid&&bond.config.voluntary===true}];
        }));
}
let queue=Promise.resolve();
function schedule(work){
    const pending=queue.then(work);
    queue=pending.catch(error=>console.error('Multiverso | Vínculos entre criaturas',error));
    return pending;
}
async function withAuthority(work){
    let receipt;
    for(let i=0;i<5;i++){
        try{receipt=await acquireUniversalAuthority();break;}
        catch(error){if(i===4||!/gravação pendente|já está gravando/.test(error.message))throw error;
            await new Promise(resolve=>setTimeout(resolve,180*(i+1)));}
    }
    try{await verifyUniversalServerAuthority(receipt);return await work();}
    finally{await releaseUniversalAuthority(receipt);}
}
async function retire(source,{id=null,user=null,endedCombat=null}={}){
    if(!source||user&&!source.testUserPermission(user,'OWNER'))return;
    const stored=source.getFlag(scope,flag)??{};
    const patch={};
    for(const [key,entries] of Object.entries(stored)){
        const next=entries.filter(bond=>id?bond.id!==id||!bond.config.voluntary:
            bond.deadline?.combat!==endedCombat&&live(bond,source,actorFromBondUuid(bond.targetUuid)));
        if(next.length===entries.length)continue;
        patch[`flags.${scope}.${flag}.${key}`]=next;
        Object.assign(patch,pruneCounters(source,entries.filter(bond=>!next.includes(bond))));
    }
    if(Object.keys(patch).length)await source.update(patch);
}
export async function requestBondEnd(actor,id){
    if(!actor?.isOwner)return;
    if(master())return schedule(()=>withAuthority(()=>retire(actor,{id,user:game.user})));
    const gm=game.users?.activeGM;
    if(!gm)throw Error('É necessário um mestre conectado.');
    await ChatMessage.create({content:'Solicitação de encerramento de vínculo.',whisper:[gm.id],flags:{[scope]:{universalBondEnd:{actor:actor.uuid,id}}}});
}

export function registerCreatureBonds(){
    const reconcile=(actor,endedCombat=null,move=false)=>{
        if(!master())return;
        return schedule(async()=>{
            for(const source of sceneActors()){
                const entries=allBonds(source);
                if(!entries.some(bond=>(!actor||actor.uuid===source.uuid||actor.uuid===bond.targetUuid)&&
                    (!move||bond.config.endOutOfRange)&&(!live(bond,source,actorFromBondUuid(bond.targetUuid))||bond.deadline?.combat===endedCombat)))continue;
                await withAuthority(()=>retire(source,{endedCombat}));
            }
        });
    };
    Hooks.on('combatTurnChange',()=>reconcile());
    Hooks.on('deleteCombat',combat=>reconcile(null,combat.id));
    Hooks.on('updateActor',(actor,changes)=>{if(changes.system?.pv_atual!==undefined)return reconcile(actor);});
    Hooks.on('updateToken',(token,changes)=>{if(changes.x!==undefined||changes.y!==undefined)return reconcile(token.actor,null,true);});
    Hooks.on('deleteToken',token=>reconcile(token.actor));
    Hooks.on('deleteActor',actor=>reconcile(actor));
    for(const hook of ['createActiveEffect','updateActiveEffect','deleteActiveEffect'])
        Hooks.on(hook,effect=>{if(effect.parent?.documentName==='Actor')return reconcile(effect.parent);});
    Hooks.on('createChatMessage',message=>{
        const request=message.getFlag(scope,'universalBondEnd');
        if(!master()||!message.author||typeof request?.actor!=='string'||typeof request?.id!=='string')return;
        return schedule(()=>withAuthority(()=>retire(actorFromBondUuid(request.actor),{id:request.id,user:message.author})));
    });
    Hooks.once('ready',()=>reconcile());
    Hooks.on('userConnected',()=>reconcile());
}
