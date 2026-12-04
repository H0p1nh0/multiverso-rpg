import assert from 'node:assert/strict';
import test from 'node:test';
import {damageProfile,itemDamageOrigin} from '../module/damage-profile.mjs';
import {resolveDamageProtection,resolveMultiTargetDamage} from '../module/damage-protection.mjs';
import {compileUniversalAbility} from '../module/universal-effects.mjs';
import {planUniversalConditions} from '../module/universal-conditions.mjs';
import {editAdvancedAbility,renderUniversalStep} from '../module/universal-advanced-editor.mjs';
import {changeModifierDuration} from '../module/universal-editor.mjs';

const ns='multiverso-rpg';
const rule=(filtros,valor=2)=>({natureza:'resistencia',modo:'fixo',valor,filtros});
const effect=(name,protecaoDano,disabled=false)=>({name,disabled,flags:{[ns]:{protecaoDano}}});
function data(protection,kind='passive'){
 return {schemaVersion:1,name:'Proteção',activations:[{id:'a',label:'Ativa',action:kind==='passive'?'passiva':'livre',steps:[
  {id:'p',operation:'protection',condition:{name:'Resistência',duration:{kind},reapply:'refresh',protection}}
 ]}]};
}
function item(id,type,universalAbility,flags={},system={}){
 return {id,uuid:'Item.'+id,type,name:id,system:{props:{},...system},
  getFlag:(_ns,key)=>({universalAbility,...flags})[key]};
}
function actor(items=[],effects=[]){
 const result={uuid:'Actor.demo',documentName:'Actor',system:{resistencianumero:7},items:Object.assign(items,{get:id=>items.find(i=>i.id===id)}),effects};
 items.forEach(i=>i.parent=result);
 return result;
}
const damage=(target,type,origin,options)=>resolveDamageProtection(target,10,type,{damageOrigin:origin,...options});

test('tipo cortante exato funciona nas duas origens e distingue todas as outras entradas',()=>{
 const a=actor([item('Foco','skill',data(rule({tipo:'cortante'})))]);
 for(const origin of ['fisico','magico',undefined]){
  assert.equal(damage(a,'Cortante',origin).final,8);
  for(const type of ['perfurante','contundente','impacto','eletrico','fisico','balistico'])
   assert.equal(damage(a,type,origin).final,10,type+' '+origin);
 }
 assert.equal(a.system.resistencianumero,7);
 assert.equal(a.effects.length,0);
 assert.deepEqual(damageProfile('Eletricidade','fisico'),{tipo:'eletrico',familia:'elemental',origem:'fisico'});
 assert.equal(damageProfile('Veneno').tipo,'veneno');
});

test('filtros combinados usam interseção e proteções independentes somam',()=>{
 const a=actor([],[
  effect('Corte',rule({tipo:'cortante'})),
  effect('Família',rule({familia:'fisico'},1)),
  effect('Filtro combinado',rule({familia:'fisico',origem:'magico',tipo:'cortante'},3)),
  effect('Origem',rule({origem:'magico'},1)),
  effect('Qualquer',rule({},1)),
  effect('Desativada',rule({},9),true)
 ]);
 assert.equal(damage(a,'cortante','magico').final,2);
 assert.equal(damage(a,'cortante','fisico').final,6);
 assert.equal(damage(a,'perfurante','magico').final,7);
 assert.equal(damage(a,'eletrico','fisico').final,9);
 assert.equal(damage(a,'eletrico',undefined).final,9);
});

test('legados preservam seus filtros e somam aos filtros separados',()=>{
 const old={natureza:'resistencia',modo:'fixo',valor:3,tipoDano:'cortante'};
 const a=actor([], [effect('Legada',old),effect('Exata',rule({tipo:'cortante'}))]);
 assert.equal(damage(a,'contundente',undefined).final,7);
 assert.equal(damage(a,'eletrico','fisico').final,7);
 assert.equal(damage(a,'eletrico','fisico',{legacyDamageOrigin:null}).final,10);
 assert.equal(damage(a,'cortante','magico').final,8);
 assert.equal(damage(a,'cortante','magico',{legacyDamageOrigin:null}).final,5);
 const legacyItem=item('Item legado','equipamento',null,{},{equipado:true,quantidade:1});
 legacyItem.flags={[ns]:{itemMotorV1:{protections:[{type:'resistencia',mode:'flat',damageType:'fogo',value:2}]}}};
 assert.equal(damage(actor([legacyItem]),'fogo','magico').final,8);
});

test('categorias e fontes vinculadas contam passivas sem duplicar e respeitam equipar',()=>{
 const ability=data(rule({tipo:'cortante'}));
 for(const type of ['classe','subclasse','especie','habilidadeClasse','habilidadeSubclasse','habilidadeEspecie','vantagem','skill','tecnica']){
  const a=actor([item('trait',type,ability)]);
  assert.equal(damage(a,'cortante','magico').final,8,type);
 }
 const trait=item('classe','classe',ability,{traitEffectSourceIdV1:'fonte'});
 const source=item('fonte','skill',ability,{traitEffectSourceV1:true,originItemId:'classe'});
 const cfg={syncRequired:true,synced:false,magical:true};
 const weapon=item('equip','equipamento',ability,{itemMotorV1:cfg,itemEffectSourceIdV1:'vinculo'},{equipado:true,quantidade:1});
 const linked=item('vinculo','skill',ability,{itemEffectSourceV1:true,originItemId:'equip'});
 const a=actor([trait,source,weapon,linked]);
 assert.equal(damage(a,'cortante','fisico').final,8);
 cfg.synced=true;
 assert.equal(damage(a,'cortante','fisico').final,6);
 assert.equal(itemDamageOrigin(linked),'magico');
 weapon.system.equipado=false;
 assert.equal(damage(a,'cortante','fisico').final,8);
 a.items.splice(0,1);
 assert.equal(damage(a,'cortante','fisico').final,10);
});

test('compila e edita filtros nos dois modos e preserva filtros legados até escolha explícita',()=>{
 const a=data({natureza:'resistencia',modo:'fixo',valor:2,tipoDano:'fisico'},'turns');
 a.activations[0].steps[0].condition.duration.amount=2;
 const path='activations.0.steps.0.condition.protection.';
 for(const simple of [true,false])assert.match(renderUniversalStep(a,0,0,{simple}),/Filtro legado/);
 const edit=(suffix,value)=>editAdvancedAbility(a,{dataset:{path:path+suffix},value});
 edit('filterMode','separate');
 edit('filtros.tipo','cortante');
 edit('filtros.origem','magico');
 for(const simple of [true,false]){
  const html=renderUniversalStep(a,0,0,{simple});
  for(const field of ['filtros.tipo','filtros.familia','filtros.origem'])assert.ok(html.includes(path+field));
 }
 edit('filtros.familia','');
 changeModifierDuration(a,0,0,'passive');
 assert.match(compileUniversalAbility(a).preview.join(' '),/Cortante/);
 assert.match(renderUniversalStep(a,0,0,{simple:true}),/Passiva enquanto a fonte/);
 const temp=changeModifierDuration(a,0,0,'scene');
 assert.equal(a.activations[temp.index].steps[temp.stepIndex].condition.duration.kind,'scene');
 for(const invalid of [{tipo:'Cortante'},{familia:'cortante'},{origem:'elemental'},{campo:'cortante'}])
  assert.throws(()=>compileUniversalAbility(data(rule(invalid))),/prote/i);
 assert.throws(()=>compileUniversalAbility(data({...rule({tipo:'cortante'}),tipoDano:'cortante'})),/prote/i);
});

test('resistências temporárias preservam os filtros ao gerar o marcador',()=>{
 const original=rule({tipo:'cortante',origem:'magico'});
 const ability=data(original,'scene');
 const [step]=compileUniversalAbility(ability).activations[0].steps;
 globalThis.game={};
 globalThis.foundry={utils:{randomID:()=> 'marker'}};
 const target={uuid:'Actor.target',getFlag:()=>[],items:[],effects:[]};
 const source={uuid:'Item.protection',name:'Proteção',system:{props:{}}};
 const result=planUniversalConditions(target,source,[step]);
 assert.deepEqual(result.create[0].flags[ns].protecaoDano,original);
});

test('um card legado com componentes de tipos diferentes preserva o tipo e origem de cada dano',()=>{
 const a=actor([], [effect('Foco',rule({tipo:'cortante'})),effect('Mágico',rule({origem:'magico'},1))]);
 const fromCard={type:'dano',damageOrigin:'magico',damageType:'cortante',total:12,parts:[
  {damageType:'cortante',total:6},{damageType:'eletrico',total:6}
 ]};
 const result=resolveMultiTargetDamage(a,fromCard,'completo');
 assert.equal(result.final,8);
 assert.deepEqual(result.parts.map(p=>p.final),[3,5]);
});

test('tipo elétrico exato não se confunde com família e as regras de percentuais e imunidades seguem ativas',()=>{
 const a=actor([], [
  effect('Isolante',rule({tipo:'eletrico'},2)),
  effect('Percentual',{...rule({familia:'elemental',origem:'magico'},50),modo:'percentual'}),
  effect('Imunidade',{...rule({tipo:'fogo',origem:'magico'}),natureza:'imunidade'}),
  effect('Vulnerabilidade',{...rule({tipo:'frio',origem:'fisico'}),natureza:'vulnerabilidade'})
 ]);
 assert.equal(damage(a,'eletrico','fisico').final,8);
 assert.equal(damage(a,'eletrico','magico').final,4);
 assert.equal(damage(a,'fogo','fisico').final,10);
 assert.equal(damage(a,'fogo','magico').final,0);
 assert.equal(damage(a,'frio','fisico').final,20);
 assert.equal(damage(a,'frio','magico').final,5);
});
