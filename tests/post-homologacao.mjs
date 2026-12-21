
import assert from 'node:assert/strict';
import test from 'node:test';
import {compileUniversalAbility,manualActivationChoices,resolveManualActivation,planUniversalResourceChanges} from '../module/universal-effects.mjs';
import {activationClassification,castIsHostileMagic} from '../module/spell-interception.mjs';
import {isNaturalAttack,naturalAttacksOf,weaponDamageFormulaLabel,weaponTargetChoices} from '../module/item-motor.mjs';
import {rollDetails} from '../module/compact-combat-card.mjs';
import {changeUniversalEffect} from '../module/universal-editor.mjs';

const itemWith=(type,flags={},props={})=>({type,system:{props},getFlag:(_scope,key)=>flags[key]});
const definition=activations=>({schemaVersion:1,name:'Habilidade',activations});

test('uso narrativo preserva custos, usos por cena e duração sem efeito artificial',async()=>{
 const [active]=compileUniversalAbility(definition([{id:'narracao',label:'Narrar',action:'acao',narrative:true,
  costs:[{resource:'sta',value:3}],usage:{limit:1,recharge:'cena'},durationText:'Até o fim da cena',steps:[]}])).activations;
 assert.equal(active.usage.recharge,'cena');
 assert.equal(active.durationText,'Até o fim da cena');
 assert.deepEqual(await planUniversalResourceChanges(active,{sta:10}),{sta:7});
 await assert.rejects(planUniversalResourceChanges(active,{sta:2}),/insuficiente/);
 const legacy=definition([{id:'uso',label:'Usar',action:'acao',costs:active.costs,usage:active.usage,
  steps:[{id:'cura',operation:'recover',resource:'pv',value:1}]}]);
 const [afterRemoval]=changeUniversalEffect(legacy,0,0,'remove').activations;
 assert.deepEqual(afterRemoval,{...legacy.activations[0],narrative:true,steps:[]});
});

test('uma opção manual seleciona exatamente a modalidade elegível de acordo com o Fluxo efetivo',()=>{
 const options=manualActivationChoices(compileUniversalAbility(definition([
  {id:'normal',label:'Transformar',action:'movimento',autoGroup:'forma',narrative:true,steps:[],
   requirements:[{stat:'extra',comparison:'lte',value:2}]},
  {id:'pico',label:'Transformar',action:'movimento',autoGroup:'forma',narrative:true,steps:[],
   requirements:[{stat:'extra',comparison:'gte',value:3},{stat:'extra',comparison:'lte',value:3}]}
 ])).activations);
 assert.equal(options.length,1);
 for(const points of [0,1,2,3])assert.equal(resolveManualActivation(options[0],()=>points).id,points===3?'pico':'normal');
 assert.throws(()=>resolveManualActivation(options[0],()=>4),/Nenhuma modalidade/);
});

test('legado amigável continua excluído e uma execução física com dano mágico não é conjuração',()=>{
 const legacy=itemWith('skill',{spellProfileV1:'friendly'});
 assert.deepEqual(activationClassification(legacy),{nature:'magic',interaction:'friendly',legacyMundane:false});
 assert.equal(castIsHostileMagic(legacy),false);
 assert.equal(activationClassification(itemWith('skill',{spellProfileV1:'mundane'})).nature,'');
 for(const nature of ['physical','nonphysical']){
  const item=itemWith('skill',{spellProfileV1:'spell',activationClassificationV1:{nature,interaction:'hostile'}});
  assert.equal(castIsHostileMagic(item),false);
 }
 assert.equal(castIsHostileMagic(itemWith('tecnica',{activationClassificationV1:{nature:'magic',interaction:'hostile'}})),true);
});

test('um ataque racial mantém vínculo com o traço e seu ID pode ser usado nas ações favoritas',()=>{
 const trait={...itemWith('habilidadeEspecie',{naturalAttackIds:['garra']}),id:'anatomia'};
 const attack={...itemWith('habilidadeEspecie',{naturalAttackTrait:'anatomia'}),id:'garra'};
 const parent={items:new Map([[trait.id,trait],[attack.id,attack]])};
 trait.parent=parent;attack.parent=parent;
 assert.deepEqual(naturalAttacksOf(trait),[attack]);
 assert.equal(isNaturalAttack(attack),true);
 parent.items.delete('anatomia');
 assert.equal(isNaturalAttack(attack),false);
});

test('alvo marcado e NPC visível são selecionáveis sem expor tokens ocultos ou fora da visão',()=>{
 const create=(id,visible=false)=>({id,name:id,uuid:'Actor.'+id,visible});
 const source=create('source'), ally=create('ally',true), npc=create('private-name'), hidden=create('oculto'),
  obscured=create('fora-visao',true), offScene=create('outra-cena');
 const token=(actor,name,{hidden=false,isVisible=true}={})=>({actor,name,isVisible,document:{hidden}});
 const marked=token(npc,'nome do token');
 const pick=weaponTargetChoices(source,{isGM:false,targets:new Set([marked])},
  [marked,token(hidden,'oculto',{hidden:true}),token(obscured,'fora-visao',{isVisible:false})],
  [source,ally,npc,hidden,obscured,offScene]);
 assert.deepEqual(pick.map(entry=>entry.name),['nome do token','ally']);
 assert.equal(pick[0].selected,true);
});
test('chat mostra referências como seus valores numéricos',()=>{
 assert.equal(rollDetails(22,{data:{cutnumero:10}},'1d20 + @cutnumero').formula,'1d20 + 10');
});

test('fórmula de dano exibe os dados e o bônus garantido sem operações redundantes',()=>{
 assert.equal(weaponDamageFormulaLabel('max(0,floor((1d10 + 1d4))) + max(0,floor(2 + (0)))'),'1d10 + 1d4 + 2');
 assert.equal(weaponDamageFormulaLabel('max(0, floor((2d8))) + max(0, floor(5 + (3)))'),'2d8 + 5 + 3');
 assert.equal(weaponDamageFormulaLabel('max(0, floor((2d8))) + max(0, floor(0 + (0)))'),'2d8');
});

test('apresentação do dano preserva a ordem do crítico, os limites e o arredondamento da defesa',()=>{
 assert.equal(weaponDamageFormulaLabel('max(0,floor((1d10))) + (1d10)'),'1d10 + (1d10)');
 assert.equal(weaponDamageFormulaLabel('(max(0,floor((1d10 + 1d4)))) * 2 + max(0,floor(2 + (0)))'),'(1d10 + 1d4) * 2 + 2');
 assert.equal(weaponDamageFormulaLabel('max(0,(floor((max(0,floor((2d8))) + max(0,floor(5 + (0))))/2)) - 3)'),'[(⌊(2d8 + 5)/2⌋) - 3 (mín. 0)]');
 assert.equal(weaponDamageFormulaLabel('max(0,floor((1d4 - 5)))'),'[⌊(1d4 - 5)⌋ (mín. 0)]');
 assert.equal(weaponDamageFormulaLabel('2d8 * 2 + 5'),'2d8 * 2 + 5');
});
