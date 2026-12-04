import test from 'node:test';
import assert from 'node:assert/strict';
import {traceRoute,routeTargets,planDisarm} from '../module/advanced-route.mjs';
import {compileUniversalAbility,planUniversalResourceChanges} from '../module/universal-effects.mjs';
import {combatRecipient,privateCombatAnswerAllowed,sealCombatData,openCombatData} from '../module/private-combat.mjs';
import {combatCard,combatDetails,combatMetric} from '../module/compact-combat-card.mjs';
import {universalCastMarkup} from '../module/universal-resistance-chat.mjs';
import {nativeDefenseOutcome} from '../module/combat-native-ui.mjs';
import {bondRows} from '../module/creature-bonds.mjs';

const route={distance:18,interval:6,reach:1.5,maxAttacks:3,distinct:true,weaponType:'cortante',weaponCritical:true};
const points=[{x:6,y:0},{x:6,y:6},{x:12,y:6}];
const traceOptions={maximum:18,interval:6,maxAttacks:3};
const start={x:0,y:0};

test('distância acumulada, pontos de ataque interpolados e limite por trajetória',()=>{
    const result=traceRoute(start,points,traceOptions);
    assert.equal(result.travelled,18);
    assert.deepEqual(result.checkpoints,points);
    const turn=traceRoute(start,[{x:3,y:0},{x:3,y:6}],traceOptions);
    assert.deepEqual(turn.checkpoints,[{x:3,y:3}]);
    assert.throws(()=>traceRoute(start,points,{...traceOptions,maximum:17}),/distância total/);
});

test('valida cada segmento, inclusive intermediários, e o tamanho contra ocupação',()=>{
    assert.throws(()=>traceRoute(start,points,{...traceOptions,blocked:(a,b)=>a.x===6&&b.x===6}),/barreira/);
    assert.throws(()=>traceRoute(start,points,{...traceOptions,occupied:[{x:2,y:0.6,w:2,h:1}],footprint:{w:2,h:2}}),/ocupado/);
    assert.throws(()=>traceRoute(start,points,{...traceOptions,bounds:p=>p.x<11}),/sai da cena/);
    assert.doesNotThrow(()=>traceRoute(start,points,{...traceOptions,occupied:[{x:2,y:1,w:2,h:1}],footprint:{w:2,h:2}}));
});

test('cada ataque usa seu alcance, um intervalo pode ser pulado e duplicatas são opcionais',()=>{
    const [p1,p2,p3]=points;
    const targets=[{id:'a',actorUuid:'A',center:{x:6,y:1.5}},{id:'b',actorUuid:'B',center:{x:6,y:5.5}},
        {id:'a2',actorUuid:'A',center:{x:11,y:6}}];
    assert.deepEqual(routeTargets(points,['a','','a2'],targets,1.5,{distinct:false}),[
        {actorUuid:'A',checkpoint:0},{actorUuid:'A',checkpoint:2}]);
    assert.throws(()=>routeTargets(points,['a','','a2'],targets,1.5),/distintos/);
    assert.throws(()=>routeTargets([p1,p2,p3],['b','',''],targets,1.5),/alcance/);
});

test('rota compila com destinatário próprio e custo único; consequência ignora Proteção mesmo sem acerto',async()=>{
    const data={schemaVersion:1,name:'Rota de teste',activations:[{id:'rota',label:'Avançar',action:'completa',
        route,costs:[{resource:'sta',value:8}],steps:[
            {id:'golpe',operation:'damage',recipient:'routeTarget',resource:'pv',value:'1d6 + floor(@forca / 3)',
                damageType:'cortante',opposed:{attack:'Cortantes',defense:'Acrobacia',tie:'defender'}},
            {id:'fim',operation:'spend',resource:'pv',value:'1d3'}]}]};
    const a=compileUniversalAbility(data).activations[0];
    let consequence=0;
    const values=await planUniversalResourceChanges({...a,steps:a.steps.filter(step=>step.recipient!=='routeTarget')},
        {pv:10,pv_max:10,sta:15,sta_max:15},async()=>{consequence++;return 2;},
        {protectDamage:()=>{assert.fail('PV direto não consulta armadura');}});
    assert.equal(consequence,1);assert.deepEqual(values,{sta:7,pv:8});
    assert.throws(()=>compileUniversalAbility({...data,activations:[{...a,route:{...route,interval:19}}]}),/percurso/);
});

test('destinatário privado prefere dono conectado e NPC é resolvido pelo mestre',()=>{
    const gm={id:'gm',isGM:true,active:true},observer={id:'x',isGM:false,active:true},off={id:'off',active:false},owner={id:'owner',active:true};
    const actor={id:'a',type:'personagem',testUserPermission:u=>u===owner||u===off};
    assert.equal(combatRecipient(actor,[gm,observer,owner,off],gm),owner);
    assert.equal(combatRecipient({...actor,type:'npc'},[owner],gm),gm);
    assert.equal(privateCombatAnswerAllowed({type:'offer',recipient:owner.id},observer),false);
    assert.equal(privateCombatAnswerAllowed({type:'offer',recipient:owner.id},gm),false);
    assert.equal(privateCombatAnswerAllowed({type:'defense',recipient:owner.id},gm),true);
});

test('bloqueio mantém empate favorável; esquiva parcial continua identificada',()=>{
    assert.equal(nativeDefenseOutcome('bloqueio',15,15).succeeded,true);
    assert.equal(nativeDefenseOutcome('esquiva',15,15).succeeded,false);
    assert.equal(nativeDefenseOutcome('esquiva',14,15).partial,true);
});

test('card mantém resultado e detalhes recolhidos com conteúdo escapado',()=>{
    const metric=combatMetric('Ataque',17,combatDetails([['Natural',15],['Perícia','Cortantes'],['Defesa',12]]));
    const card=combatCard({name:'Lâmina <incerta>',source:'C',target:'A',status:'Acerto',attack:metric,
        damage:combatMetric('Dano',5,'','data-mv-native-damage-result'),description:'<texto privado publicado>'});
    assert.match(card,/Lâmina &lt;incerta&gt;/);
    assert.match(card,/data-mv-native-damage-result/);
    assert.match(card,/Cortantes/);
    assert.equal((card.match(/<details /g)??[]).length,3);
    assert.doesNotMatch(card,/<details[^>]* open/);
    const universal=universalCastMarkup({item:'Técnica',source:'C',label:'Usar',resistances:[],
        attacks:[{entry:'Alvo A',targetUuid:'A',test:'Cortantes',result:{total:17,hit:true}}],
        damageBlocks:[['A','<span data-mv-manual-damage-entry="mensagem">5</span>']]});
    assert.match(universal,/mv-compact-pair/);
    assert.match(universal,/data-mv-manual-damage-entry/);
});

test('vínculo bilateral usa o mesmo id, oculta controle e respeita visibilidade do destinatário',()=>{
    const scope='multiverso-rpg',user={id:'user',isGM:false};
    const actor=(id)=>({uuid:'Actor.'+id,name:id,testUserPermission:()=>true,getFlag(){return null;},statuses:[]});
    const source=actor('Fonte'),target=actor('Destino');
    const marker={id:'vinc',targetUuid:target.uuid,key:'k',itemId:'it',name:'Marca',config:{voluntary:true,visibility:'participants',duration:{kind:'untilEnd'}}};
    source.getFlag=(n,flag)=>n===scope&&flag==='universalCreatureBonds'?{k:[marker]}:null;
    globalThis.game={actors:[source,target],user};globalThis.fromUuidSync=uuid=>game.actors.find(a=>a.uuid===uuid);
    globalThis.canvas=null;
    assert.equal(bondRows(source)[0].id,bondRows(target)[0].id);
    assert.equal(bondRows(source)[0].canEnd,true);
    assert.equal(bondRows(target)[0].canEnd,false);
    marker.config.visibility='source';
    assert.deepEqual(bondRows(target),[]);
    assert.equal(bondRows(source).length,1);
});

test('documentos distribuídos pelo Foundry carregam apenas dados cifrados e abrem para o destinatário',async()=>{
    const identity=async()=>{
        const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveKey']);
        return {privateKey:pair.privateKey,public:await crypto.subtle.exportKey('jwk',pair.publicKey)};
    };
    const [owner,observer,master]=await Promise.all([identity(),identity(),identity()]);
    const data={skill:'Marca sem oferta pública',decision:'decline'};
    const packed=await sealCombatData(data,[owner.public,master.public]);
    assert.doesNotMatch(JSON.stringify(packed),/Marca|decline/);
    assert.deepEqual(await openCombatData(packed,owner),data);
    assert.deepEqual(await openCombatData(packed,master),data);
    assert.equal(await openCombatData(packed,observer),null);
    packed.items[0].cipher[0]^=1;
    await assert.rejects(()=>openCombatData(packed,owner));
});

test('o desarme usa somente arma que esteja efetivamente equipada e registra a escolha',async()=>{
    const scope='multiverso-rpg';
    const make=(id,equipped)=>({id,name:id,type:'equipamento',system:{equipado:equipped},
        getFlag:(ns,flag)=>ns===scope&&flag==='itemMotorV1'?{kind:'ataque'}:null});
    const actor={uuid:'Actor.alvo',items:[make('guardada',false),make('empunhada',true)]};
    const choice=await planDisarm(actor,fn=>fn());
    assert.equal(choice.item.id,'empunhada');
    assert.equal(choice.actorUuid,actor.uuid);
    assert.equal(actor.items[1].system.equipado,true);
    assert.equal(await planDisarm({...actor,items:[actor.items[0]]},fn=>fn()),null);
});
