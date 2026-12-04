import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {passiveAttributeBonuses} from '../module/passive-attributes.mjs';

function fixture(index) {
    const items = new Map();
    items[Symbol.iterator] = items.values;
    const actor = {id:'actor-'+index,documentName:'Actor',items,effects:new Map(Array.from({length:8},(_,i)=>['effect-'+i,{disabled:false}]))};
    for(let i=0;i<6;i++){
        const id='equipment-'+i;
        items.set(id,{id,type:'equipamento',system:{quantidade:1,equipado:i%3!==0},getFlag:()=>undefined});
    }
    for(let i=0;i<24;i++){
        const id='ability-'+i;
        const flags={};
        if(i<6)Object.assign(flags,{itemEffectSourceV1:true,originItemId:'equipment-'+i});
        const steps=Array.from({length:8},(_,step)=>({id:'effect-'+step,operation:'modifier',attribute:'forcanumero',value:1}));
        flags.universalAbility={schemaVersion:1,name:id,activations:[{id:'passiva',label:'Passiva',action:'passiva',steps}]};
        items.set(id,{id,type:'skill',parent:actor,system:{props:{}},getFlag:(_scope,key)=>flags[key]});
    }
    return actor;
}
const actors=Array.from({length:48},(_,i)=>fixture(i));
const elapsed=[];
const run=()=>{let sum=0;for(let i=0;i<8;i++)for(const actor of actors)sum+=passiveAttributeBonuses(actor).forcanumero;
    assert.equal(sum,48*8*22*8);
};
run();
for(let i=0;i<7;i++){const start=performance.now();run();elapsed.push(performance.now()-start);}
elapsed.sort((a,b)=>a-b);
console.log(JSON.stringify({actors:48,equipmentPerActor:6,abilitiesPerActor:24,activeEffectsPerActor:8,calculationsPerSample:384,
    medianMs:Number(elapsed[3].toFixed(2)),samplesMs:elapsed.map(value=>Number(value.toFixed(2)))}));
