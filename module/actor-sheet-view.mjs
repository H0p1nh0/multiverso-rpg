const scope='multiverso-rpg';
const flag='actorSheetViewV1';
const pending=new WeakMap();
const keyFor=actor=>actor.uuid.replaceAll('.','_');

export function sheetView(user,actor){
    const key=keyFor(actor);
    const draft=pending.get(user)?.get(key)?.values??{};
    return {...user.getFlag(scope,flag)?.[key],...Object.fromEntries(Object.entries(draft).map(([field,entry])=>[field,entry.value]))};
}

export async function saveSheetView(user,actor,field,value){
    if(sheetView(user,actor)[field]===value)return;
    const key=keyFor(actor);
    let actors=pending.get(user);
    if(!actors)pending.set(user,actors=new Map());
    let entry=actors.get(key);
    if(!entry)actors.set(key,entry={values:{},queue:Promise.resolve()});
    const change={value};
    entry.values[field]=change;
    const path=`flags.${scope}.${flag}.${key}.${field}`;
    const save=entry.queue.then(()=>user.update({[path]:value}));
    entry.queue=save.catch(()=>{});
    try{await save;}
    finally{
        if(entry.values[field]===change)delete entry.values[field];
        if(!Object.keys(entry.values).length)actors.delete(key);
    }
}

export function rememberSheetView(actor,field,value){
    void saveSheetView(game.user,actor,field,value).catch(error=>{
        console.error('Multiverso | Preferência da ficha',error);
        ui.notifications.warn('Não foi possível gravar a preferência da ficha.');
    });
}

export function availableSheetTab(value,available,fallback){
    return available.includes(value)?value:fallback;
}

const currentFluxes=new Set(['pv_atual','pm_atual','sta_atual','san_atual','fluxoextraatual']);
export const isLiveSheetField=key=>currentFluxes.has(key);

const structuralButtons=[
    '[data-mv-portrait-change]','[data-mv-portrait-adjust]',
    '[data-mv-item-create]','[data-mv-item-open]','[data-mv-item-delete]','[data-mv-combat-edit-favorite]',
    '[data-mv-ab-create]','[data-mv-ab-edit]','[data-mv-ab-delete]','[data-mv-ab-change-image]',
    '[data-mv-inv-create]','[data-mv-inv-edit]','[data-mv-inv-discard]','[data-mv-inv-selected="discard"]',
    '[data-mv-inv-currency-add]','[data-mv-ef-edit]','[data-mv-ef-photo]','[data-mv-ef-source-delete]'
].join(',');
const sheetFields='[name="name"],[name^="system."],[data-mv-visao-edit]';

const lockedControls='[data-mv-disabled-by-lock],[data-mv-field-locked]';

export function bindSheetLockTooltip(root){
    let active, timer, tooltip;
    const clear=()=>{
        clearTimeout(timer);
        tooltip?.remove();
        tooltip=null;
        active=null;
        delete root.dataset.mvLockHover;
    };
    root.addEventListener('pointermove',event=>{
        if(event.pointerType==='touch'||!root.hasAttribute('data-mv-lock-tooltips'))return;
        const {clientX:x,clientY:y}=event;
        const blocked=event.target.closest(lockedControls)??Array.from(root.querySelectorAll(lockedControls)).find(control=>{
            if(!control.getClientRects().length||!(control.parentElement===event.target||control.parentElement?.contains(event.target)))return false;
            const rect=control.getBoundingClientRect();
            return x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;
        });
        if(blocked===active)return;
        clear();
        if(!blocked)return;
        active=blocked;
        root.dataset.mvLockHover='';
        timer=setTimeout(()=>{
            if(!active?.isConnected||!active.matches(lockedControls)){clear();return;}
            tooltip=document.createElement('div');
            tooltip.className='mv-sheet-lock-tooltip';
            tooltip.setAttribute('role','tooltip');
            tooltip.innerHTML='<i class="fa-solid fa-lock" aria-hidden="true"></i> Desbloqueie a ficha para editar.';
            document.body.append(tooltip);
            const rect=active.getBoundingClientRect();
            tooltip.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-tooltip.offsetWidth-8))+'px';
            tooltip.style.top=(rect.bottom+tooltip.offsetHeight+10<window.innerHeight?rect.bottom+6:rect.top-tooltip.offsetHeight-6)+'px';
        },1000);
    });
    root.addEventListener('pointerleave',clear);
    root.addEventListener('mv-structure-mode',clear);
}

export function applySheetEditingState(sheet,root){
    if(sheet.canEditStructure===undefined)return;
    const locked=!sheet.canEditStructure;
    if(root.matches('.mv-native'))root.toggleAttribute('data-mv-lock-tooltips',Boolean(sheet.actor.isOwner));
    for(const button of root.querySelectorAll(structuralButtons)){
        const control=button.closest('button');
        if(locked&&control&&!control.disabled){
            control.disabled=true;
            control.dataset.mvDisabledByLock='';
        }else if(!locked&&control?.hasAttribute('data-mv-disabled-by-lock')){
            control.disabled=false;
            delete control.dataset.mvDisabledByLock;
        }
    }
    for(const field of root.querySelectorAll(sheetFields)){
        const key=field.dataset.mvVisaoEdit??field.name.replace(/^system\./,'');
        if(isLiveSheetField(key)&&sheet.actor.isOwner)continue;
        const kind=field.matches('select,[type=checkbox],[type=radio]')?'disabled':'readOnly';
        if(locked&&!field[kind]){
            field[kind]=true;
            field.dataset.mvFieldLocked=kind;
        }else if(!locked&&field.dataset.mvFieldLocked){
            field[field.dataset.mvFieldLocked]=false;
            delete field.dataset.mvFieldLocked;
        }
    }
}

export function guardSheetEditing(event,sheet){
    if(sheet.canEditStructure)return;
    const target=event.target;
    const blocked=event.type==='change'
        ?target.matches(sheetFields)&&!isLiveSheetField(target.dataset.mvVisaoEdit??target.name.replace(/^system\./,''))
        :target.closest(structuralButtons);
    if(blocked){
        event.preventDefault();
        event.stopImmediatePropagation();
    }
}
