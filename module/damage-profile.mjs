const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
export const damageTypes=Object.freeze({
 fisico:'Físico (genérico)',cortante:'Cortante',perfurante:'Perfurante',contundente:'Contundente',balistico:'Balístico',
 elemental:'Elemental (genérico)',fogo:'Fogo',frio:'Frio / Gelo',eletrico:'Elétrico',quimico:'Químico / Ácido',
 psiquico:'Psíquico',sagrado:'Sagrado',sombrio:'Sombrio / Necrótico',verdadeiro:'Verdadeiro',sangue:'Sangue',veneno:'Veneno',sonoro:'Sonoro',arcano:'Arcano',magico:'Mágico',outro:'Outro'
});
export const damageFamilies=Object.freeze({fisico:'Física',elemental:'Elemental'});
export const damageOrigins=Object.freeze({fisico:'Física',magico:'Mágica'});
const aliases={
 corte:'cortante',cortes:'cortante',perfuracao:'perfurante',impacto:'contundente',
 gelo:'frio','frio / gelo':'frio','frio/gelo':'frio',eletricidade:'eletrico',raio:'eletrico',
 acido:'quimico','quimico / acido':'quimico','quimico/acido':'quimico',
 mental:'psiquico',radiante:'sagrado',necrotico:'sombrio','sombrio / necrotico':'sombrio','sombrio/necrotico':'sombrio'
};
export function exactDamageType(value){
 const name=normalize(value);
 return Object.hasOwn(aliases,name)?aliases[name]:name.replace(/\s+/g,'_');
}
export function damageProfile(type,origin){
 const exact=exactDamageType(type);
 const family=['fisico','cortante','perfurante','contundente','balistico'].includes(exact)?'fisico':
  ['elemental','fogo','frio','eletrico','quimico','veneno'].includes(exact)?'elemental':null;
 return {tipo:exact,familia:family,origem:Object.hasOwn(damageOrigins,origin)?origin:null};
}
export function validProtectionFilters(filters){
 return !!filters&&typeof filters==='object'&&!Array.isArray(filters)&&
  Object.entries(filters).every(([key,value])=>key==='tipo'?typeof value==='string'&&
   /^[\p{L}\p{N} _-]{1,80}$/u.test(value)&&value===exactDamageType(value)&&value!=='todos':
   key==='familia'?Object.hasOwn(damageFamilies,value):key==='origem'&&Object.hasOwn(damageOrigins,value));
}
export function describeProtectionFilters({tipo,familia,origem}){
 return [tipo&&'Tipo '+(damageTypes[tipo]??tipo.replaceAll('_',' ')),familia&&'Família '+damageFamilies[familia],
  origem&&'Origem '+damageOrigins[origem]].filter(Boolean).join(' · ')||'Todos os danos';
}
export function itemDamageOrigin(item){
 const ns='multiverso-rpg';
 const equipment=item?.type==='equipamento'?item: item?.getFlag?.(ns,'itemEffectSourceV1')===true||item?.getFlag?.(ns,'itemCastCloneV1')===true?
  item.parent?.items?.get?.(item.getFlag(ns,'originItemId')):null;
 if(equipment?.type==='equipamento')return equipment.getFlag?.(ns,'itemMotorV1')?.magical===true?'magico':'fisico';
 return item?.type==='tecnica'?'fisico':item?.type==='skill'?'magico':null;
}
