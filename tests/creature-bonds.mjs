import test from 'node:test';
import assert from 'node:assert/strict';
import {compileUniversalAbility,universalTriggerMatches} from '../module/universal-effects.mjs';
import {renderUniversalSettings,editAdvancedAbility} from '../module/universal-advanced-editor.mjs';
import {bondAttackModifier,bondsForEvent,bondRows,planBond,sharedBondStatus} from '../module/creature-bonds.mjs';

const ns='multiverso-rpg';
const makeActor=(id)=>({id,uuid:'Actor.'+id,name:id,system:{pv_atual:20},effects:[],statuses:new Set(),flags:{[ns]:{}},
    getFlag(scope,key){return this.flags[scope]?.[key];}});
const step={id:'vida',operation:'recover',resource:'pv',value:1};
const base={id:'marca',label:'Marcar',action:'livre',trigger:'ataque_acertado',offer:true,attackFilter:{mode:'melee'},
    costs:[{resource:'sta',value:2}],sharedUse:{key:'marca',period:'rodada',limit:1},steps:[],
    bond:{key:'pressao',operation:'create',create:{maximum:1,overflow:'replace',target:'eventTarget',duration:{kind:'source',turns:1},
        range:4.5,voluntary:true,endOn:['source:unconscious','source:incapacitated','source:dead'],
        modifier:{value:-2,target:'thirdParty'}}}};
const prep={id:'preparar',label:'Preparar',action:'livre',trigger:'dano_causado',offer:true,
    costs:[{resource:'sta',value:1}],steps:[],bond:{key:'pressao',operation:'prepare',event:'linkedDamageOther',range:4.5},
    sharedUse:{key:'preparo',period:'link',limit:1}};
const ret={id:'retaliar',label:'Retaliar',action:'bonus',steps:[],bond:{key:'pressao',operation:'weapon',weaponMode:'melee',requirePrepared:true,consume:true}};
const ability=(...activations)=>({schemaVersion:1,name:'Vínculo de teste',activations});
function setup(){
    const [source,a,b,c]=['Fonte','Alvo A','Alvo B','Alvo C'].map(makeActor);
    const actors=[source,a,b,c], scene={id:'s',grid:{size:100,distance:1.5,units:'m'}};
    const tokens=actors.map((actor,i)=>({actor,document:{uuid:'token'+i},center:{x:i*100,y:0}}));
    const combat={id:'cb',round:1,turn:0,started:true,turns:actors.map(actor=>({actor}))};
    Object.defineProperty(combat,'combatant',{get(){return this.turns[this.turn];}});
    globalThis.game={actors,combat};
    globalThis.canvas={scene,tokens:{placeables:tokens}};
    globalThis.fromUuidSync=uuid=>actors.find(a=>a.uuid===uuid);
    const item={id:'item',name:'Vínculo de teste',getFlag(){return ability(base,prep,ret);}};
    source.items=new Map([[item.id,item]]);
    function save(plan){
        for(const [path,value] of Object.entries(plan.patch)){
            const [,scope,key,id]=path.split('.');
            (source.flags[scope][key]??={})[id]=value;
        }
        return plan;
    }
    const hit=actor=>({type:'ataque_acertado',id:'hit',targetUuid:actor.uuid,attack:{mode:'melee',origin:'fisico'}});
    const damage=(attacker,target)=>({type:'dano_causado',id:'d1',targetUuid:target.uuid,amount:4,attackerUuid:attacker.uuid});
    return {source,a,b,c,item,combat,tokens,save,hit,damage};
}

test('valida oferta, separa perfil de origem e aceita gasto sem etapas artificiais',()=>{
    const data=ability(base,prep,ret);
    const plan=compileUniversalAbility(data);
    assert.equal(plan.activations.length,3);
    assert.equal(universalTriggerMatches(base,{type:'ataque_acertado',attack:{mode:'melee',origin:'magico'}}),true);
    assert.equal(universalTriggerMatches(base,{type:'ataque_acertado',attack:{mode:'ranged',origin:'fisico'}}),false);
    assert.throws(()=>compileUniversalAbility(ability({...ret,offer:true})),/gatilho/);
    const invalid=structuredClone(base);invalid.bond.create.endOutOfRange=true;delete invalid.bond.create.range;
    assert.throws(()=>compileUniversalAbility(ability(invalid)),/alcance/);
});
test('marca única e limite por rodada, substituição e término no turno seguinte da fonte',()=>{
    const {source,a,b,item,combat,save,hit}=setup();
    save(planBond(source,item,base,hit(a),[],'marca-a'));
    assert.throws(()=>planBond(source,item,base,hit(b)),/limite compartilhado/);
    combat.round=2;
    assert.equal(bondRows(source)[0].targetName,a.name);
    save(planBond(source,item,base,hit(b),[],'marca-b'));
    assert.deepEqual(bondRows(source).map(r=>r.targetName),[b.name]);
    combat.round=3;
    assert.equal(bondRows(source).length,1);
    combat.turn=1;
    assert.equal(bondRows(source).length,0);
});
test('penalidade exclui a própria fonte, suspende fora de alcance e retorna ao reentrar',()=>{
    const {source,a,b,item,tokens,save,hit}=setup();
    save(planBond(source,item,base,hit(a),[],'marca-a'));
    assert.equal(bondAttackModifier(a,b,{mode:'melee',origin:'fisico'}),-2);
    assert.equal(bondAttackModifier(a,source,{mode:'ranged',origin:'magico'}),0);
    tokens[1].center.x=301;
    assert.equal(bondAttackModifier(a,b,{mode:'melee',origin:'fisico'}),0);
    assert.equal(bondRows(source)[0].suspended,true);
    tokens[1].center.x=300;
    assert.equal(bondAttackModifier(a,b,{mode:'ranged',origin:'magico'}),-2);
    source.statuses.add('unconscious');
    assert.equal(bondRows(source).length,0);
});
test('preparo só usa dano do vinculado contra terceiro; alvo original e consumo único',()=>{
    const {source,a,b,item,combat,save,hit,damage}=setup();
    save(planBond(source,item,base,hit(a),[],'marca-a'));
    combat.turn=1;
    const wrong=bondsForEvent(a,damage(a,source))[0].event;
    assert.throws(()=>planBond(source,item,prep,wrong),/Não há vínculo/);
    const event=bondsForEvent(a,damage(a,b))[0].event;
    save(planBond(source,item,prep,event));
    assert.throws(()=>planBond(source,item,prep,event),/Não há vínculo/);
    assert.throws(()=>planBond(source,item,ret,null,[b]),/Não há vínculo/);
    combat.round=2;combat.turn=0;
    const attack=save(planBond(source,item,ret,null,[b]));
    assert.deepEqual(attack.targets,[a]);
    assert.throws(()=>planBond(source,item,ret,null),/Não há vínculo/);
});
test('modalidades exclusivas compartilham teto e retornam na rodada seguinte',()=>{
    const {source,item,combat,save}=setup();
    const use={key:'postura',period:'rodada',limit:2,mode:'a'};
    const alt={...use,mode:'b'};
    save(planBond(source,item,{sharedUse:use}));
    assert.equal(sharedBondStatus(source,item,use).remaining,1);
    assert.equal(sharedBondStatus(source,item,alt).ok,false);
    save(planBond(source,item,{sharedUse:use}));
    assert.equal(sharedBondStatus(source,item,use).ok,false);
    combat.round+=1;
    assert.equal(sharedBondStatus(source,item,alt).remaining,2);
    source.flags[ns].recargaSequenciasV58={descanso_curto:1};
    const rest={key:'foco',period:'descanso_curto',limit:1};
    save(planBond(source,item,{sharedUse:rest}));
    source.flags[ns].recargaSequenciasV58.descanso_curto++;
    assert.equal(sharedBondStatus(source,item,rest).remaining,1);
    assert.throws(()=>compileUniversalAbility(ability({ ...base },{...ret,sharedUse:{...base.sharedUse,limit:2}})),/período e quantidade/);
});
test('seleção posterior não altera destinatários, duração do alvo, perfil conjunto e limite de alvos',()=>{
    const {source,a,b,c,item,combat,save}=setup();
    const creation=structuredClone(base);
    deletion(creation);
    function deletion(a){delete a.trigger;delete a.offer;delete a.attackFilter;delete a.sharedUse;}
    Object.assign(creation.bond.create,{target:'selected',maximum:2,overflow:'reject',duration:{kind:'target',turns:1},
        modifier:{value:-2,target:'thirdParty',mode:'ranged',origin:'magico'}});
    save(planBond(source,item,creation,null,[a,b],'varios'));
    assert.throws(()=>planBond(source,item,creation,null,[c]),/máximo/);
    const use={bond:{key:'pressao',operation:'use'}};
    assert.deepEqual(planBond(source,item,use,null,[c]).targets,[a,b]);
    assert.equal(bondAttackModifier(a,c,{mode:'ranged',origin:'fisico'}),0);
    assert.equal(bondAttackModifier(a,c,{mode:'ranged',origin:'magico'}),-2);
    combat.turn=2;
    assert.deepEqual(planBond(source,item,use,null,[c]).targets,[b]);
});
test('editores oferecem cadastro básico e preservam opções avançadas na troca',()=>{
    const spec=ability(structuredClone(base),prep,ret);
    const snapshot=structuredClone(spec);
    assert.match(renderUniversalSettings(spec,0,{simple:true}),/Máximo de criaturas/);
    const advanced=renderUniversalSettings(spec,0);
    assert.match(advanced,/Pedir aceitação/);
    assert.match(advanced,/Modalidade mutuamente exclusiva/);
    assert.deepEqual(spec,snapshot);
    editAdvancedAbility(spec,{dataset:{path:'activations.0.bond.create.endOn',kind:'linkChecks'},value:'target:dead',checked:true});
    assert.ok(spec.activations[0].bond.create.endOn.includes('target:dead'));
    compileUniversalAbility(spec);
});
