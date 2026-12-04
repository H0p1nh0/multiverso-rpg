import test from 'node:test';
import assert from 'node:assert/strict';
import {openCombatData} from '../module/private-combat.mjs';

const scope='multiverso-rpg';

test('acerto com a Espada de Aço em combate novo oferece marca ao mestre quando o proprietário está desconectado',async()=>{
    const callbacks=new Map(),keys=new Map(),journals=[];
    const gm={id:'gm',isGM:true,active:true,getFlag:(_scope,key)=>keys.get(key),
        setFlag:(_scope,key,value)=>keys.set(key,value)};
    const owner={id:'owner',isGM:false,active:false,getFlag:()=>undefined};
    const observer={id:'observer',isGM:false,active:true,getFlag:()=>undefined};
    const users=Object.assign([gm,owner,observer],{activeGM:gm,get:id=>users.find(user=>user.id===id)});
    const actor=(id,resources)=>({
        id,uuid:'Actor.'+id,name:id,isOwner:true,type:'personagem',system:resources,items:[],effects:[],
        getFlag:()=>undefined,testUserPermission:user=>user===gm||id==='atacante'&&user===owner
    });
    const attacker=actor('atacante',{sta_atual:24,pv_atual:25}),target=actor('alvo',{pv_atual:100});
    const activation={id:'marca',label:'Marca de Pressão',action:'livre',trigger:'ataque_acertado',offer:true,
        attackFilter:{mode:'melee'},costs:[{resource:'sta',value:2}],steps:[],
        sharedUse:{key:'marcas',period:'rodada',limit:1},
        bond:{key:'pressao',operation:'create',create:{maximum:1,overflow:'replace',target:'eventTarget',
            duration:{kind:'source',turns:1},range:4.5,voluntary:false}}};
    const weapon={id:'espada',name:'Espada de Aço',uuid:attacker.uuid+'.Item.espada',type:'equipamento',parent:attacker,
        system:{equipado:true},getFlag:(_scope,key)=>key==='itemMotorV1'?{attackMode:'melee',attackReach:1.5}:undefined};
    const technique={id:'marca',uuid:attacker.uuid+'.Item.marca',name:'Marca de teste',type:'tecnica',parent:attacker,
        system:{},getFlag:(_scope,key)=>key==='universalAbility'?{schemaVersion:1,name:'Marca de teste',activations:[activation]}:undefined};
    attacker.items.push(weapon,technique);
    const actors=[attacker,target],turns=actors.map(actor=>({id:actor.id,actor}));
    const combat={id:'combate-novo',started:true,round:1,turn:0,turns,combatant:turns[0]};
    const tokens=actors.map((actor,index)=>({actor,document:{uuid:'Token.'+actor.id},center:{x:100*index,y:0}}));
    globalThis.canvas={scene:{id:'cena',grid:{size:100,distance:1.5,units:'m'}},tokens:{placeables:tokens}};
    globalThis.game={user:gm,users,combat,actors,world:{id:'qa'},journal:Object.assign(journals,
        {get:id=>journals.find(entry=>entry.id===id)})};
    globalThis.fromUuidSync=uuid=>actors.find(actor=>actor.uuid===uuid);
    globalThis.fromUuid=async uuid=>uuid===weapon.uuid?weapon:fromUuidSync(uuid);
    globalThis.Hooks={on:(name,fn)=>callbacks.set(name,fn),once:()=>{}};
    globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
    globalThis.JournalEntry={async create({flags,ownership}){
        const entry={id:String(journals.length+1),ownership,isOwner:true,getFlag:(ns,key)=>flags[ns]?.[key],
            async update(changes){for(const [path,value] of Object.entries(changes)){
                const parts=path.split('.');
                parts.slice(1,-1).reduce((obj,key)=>obj[key],flags)[parts.at(-1)]=value;
            }}};
        journals.push(entry);
        return entry;
    }};

    let show;
    const shown=new Promise(resolve=>{show=resolve;});
    globalThis.foundry={utils:{escapeHTML:String},applications:{api:{
        ApplicationV2:class {},DialogV2:{wait(options){show(options);return null;}}
    }}};
    const {registerUniversalEvents}=await import('../module/universal-events.mjs');
    registerUniversalEvents();
    const attack={itemUuid:weapon.uuid,status:'damage',attackTotal:14,targetUuid:target.uuid,
        profile:{mode:'melee',origin:'fisico'}};
    const message={id:'acerto-confirmado',speaker:{actor:attacker.id},author:gm,getFlag:(_scope,key)=>
        key==='itemAttackRollV2'?attack:{status:'ready',itemUuid:weapon.uuid,total:14,profile:attack.profile}};
    callbacks.get('updateChatMessage')(message,{flags:{[scope]:{
        itemAttackRollV2:{status:'damage'},itemDamageRollV2:{status:'ready'}
    }}},{},gm.id);

    let timer;
    const dialog=await Promise.race([shown,new Promise(resolve=>{timer=setTimeout(resolve,1500);})]);
    clearTimeout(timer);
    assert.ok(dialog,'a oferta deve abrir no mestre antes de aplicar dano');
    assert.equal(dialog.window.title,'Marca de teste');
    assert.match(dialog.content,/2 STA/);
    const job=await openCombatData(journals[0].getFlag(scope,'privateCombatJob').envelope);
    assert.equal(job.recipient,gm.id);
    assert.equal(job.data.event.type,'ataque_acertado');
    assert.equal(job.data.event.targetUuid,target.uuid);
    assert.deepEqual(journals[1].ownership,{default:0,[gm.id]:3});
    assert.equal(attacker.system.sta_atual,24);
    assert.equal(target.system.pv_atual,100);
});
