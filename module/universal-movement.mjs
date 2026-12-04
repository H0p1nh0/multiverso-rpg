import {placeAreaPreview,worldRadius} from './area-targeting.mjs';

export const TELEPORT_OPTION='mvUniversalTeleport';
export const SPECIAL_WALK_OPTION='mvUniversalSpecialWalk';

export function teleportDestination(scene,token,center,distance) {
    const origin=token.center;
    const radius=worldRadius({value:distance,unit:'m'},scene);
    if(!Number.isFinite(center.x)||!Number.isFinite(center.y)||Math.hypot(center.x-origin.x,center.y-origin.y)>radius+.001)
        throw Error('Destino fora do alcance do teletransporte.');
    const before={x:Number(token.document.x),y:Number(token.document.y)};
    const after={x:before.x+center.x-origin.x,y:before.y+center.y-origin.y};
    const bounds=scene.dimensions.sceneRect;
    const width=Number(token.document.width)*scene.grid.size;
    const height=Number(token.document.height)*scene.grid.size;
    if(!bounds?.contains(after.x,after.y)||!bounds.contains(after.x+width-.001,after.y+height-.001))
        throw Error('O token precisa caber no destino dentro da cena.');
    return {before,after};
}

export async function planUniversalTeleport(actor,step,record) {
    const scene=globalThis.canvas?.scene;
    const tokens=(globalThis.canvas?.tokens?.placeables??[]).filter(token=>token.actor?.uuid===actor.uuid);
    const token=tokens.find(entry=>entry.controlled)??(tokens.length===1?tokens[0]:null);
    if(!scene||!token?.document?.isOwner)throw Error(`Controle um único token de ${actor.name} para teletransportá-lo.`);
    const range={value:step.distance,unit:'m'};
    const area=await placeAreaPreview({type:'circle',value:.75,unit:'m'},{source:actor,originToken:token,range,record});
    if(!area)throw Error('Teletransporte cancelado.');
    if(canvas.scene?.id!==scene.id||area.sceneId!==scene.id)throw Error('A cena do teletransporte mudou.');
    const mode=step.movementMode??'teleport';
    if(mode==='safeWalk'&&token.checkCollision(area.center))throw Error('O trajeto direto está bloqueado por uma parede.');
    return {token:token.document,sceneId:scene.id,mode,...teleportDestination(scene,token,area.center,step.distance)};
}

export function assertTeleportFresh(move) {
    if(globalThis.canvas?.scene?.id!==move.sceneId||!move.token.isOwner||
        move.token.x!==move.before.x||move.token.y!==move.before.y)
        throw Error('O token ou a cena mudou durante o teletransporte.');
}

export async function applyUniversalTeleport(move,destination){
    const route=move.mode==='route'&&destination===move.after;
    if(route)move.validate();
    const walk=(move.mode==='safeWalk'||route)&&destination===move.after;
    const options={[walk?SPECIAL_WALK_OPTION:TELEPORT_OPTION]:true,animate:false};
    if(typeof move.token.move==='function'){
        const completed=await move.token.move(route?move.waypoints:{...destination,action:walk?'walk':'displace'},
            {...options,constrainOptions:{ignoreWalls:!walk,ignoreCost:true}});
        if(!completed)throw Error('O Foundry não concluiu o teletransporte.');
    }else await move.token.update(destination,options);
    if(move.token.x!==destination.x||move.token.y!==destination.y)throw Error('O destino do teletransporte não foi gravado.');
}
