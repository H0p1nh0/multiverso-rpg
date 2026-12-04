export function validateRouteConfig(route){
    if(!route||typeof route!=='object'||Array.isArray(route)||
        Object.keys(route).some(key=>!['distance','interval','reach','maxAttacks','distinct','weaponType','weaponCritical'].includes(key))||
        ![route.distance,route.interval,route.reach].every(n=>Number.isFinite(n)&&n>0&&n<=1000)||
        !Number.isInteger(route.maxAttacks)||route.maxAttacks<1||route.maxAttacks>12||route.interval>route.distance||
        route.distinct!==undefined&&typeof route.distinct!=='boolean'||route.weaponCritical!==undefined&&typeof route.weaponCritical!=='boolean'||
        route.weaponType!==undefined&&(typeof route.weaponType!=='string'||!route.weaponType.trim()))
        throw Error('Configure distância, intervalo, alcance e número de ataques do percurso.');
}
