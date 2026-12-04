const transferType='application/x-multiverso-ability-order';
const sortableTypes=new Set(['skill','tecnica']);
export const canSortAbilities=type=>sortableTypes.has(type);

export function compareAbilities(a,b){
    const byName=a.name.localeCompare(b.name,'pt-BR');
    return a.type===b.type&&canSortAbilities(a.type)?(a.sort-b.sort||byName):byName;
}

export function abilitySortUpdates(items,sourceId,targetId,sortBefore,sort){
    const source=items.find(item=>item.id===sourceId);
    const target=items.find(item=>item.id===targetId);
    if(!source||!target||source===target||source.type!==target.type||!canSortAbilities(source.type))return [];
    const category=items.filter(item=>item.type===source.type).sort(compareAbilities);
    const from=category.indexOf(source),to=category.indexOf(target);
    if(sortBefore?from===to-1:from===to+1)return [];
    return sort(source,{target,siblings:category.filter(item=>item!==source),sortBefore})
        .filter(({target,update})=>target.sort!==update.sort)
        .map(({target,update})=>({_id:target.id,sort:update.sort}));
}

export function bindAbilityOrder(sheet,mount,currentItems){
    let dragged=null;
    let indicator=null;
    let busy=false;
    const clear=()=>{
        indicator?.removeAttribute('data-mv-drop');
        indicator=null;
    };
    const transfer=event=>event.dataTransfer?.types.includes(transferType);
    const row=event=>event.target.closest('[data-mv-ab-select]');
    const before=(event,target)=>{
        const rect=target.getBoundingClientRect();
        return event.clientY<rect.top+rect.height/2;
    };
    const persist=async(source,target,sortBefore)=>{
        if(busy||!sheet.canEditStructure)return;
        const updates=abilitySortUpdates(currentItems(),source,target,sortBefore,foundry.utils.performIntegerSort);
        if(!updates.length)return;
        busy=true;
        try{await sheet.actor.updateEmbeddedDocuments('Item',updates);}
        catch(error){ui.notifications.error(error.message);}
        finally{busy=false;}
    };
    mount.addEventListener('dragstart',event=>{
        const handle=event.target.closest('[data-mv-ab-sort]');
        if(!handle||!sheet.canEditStructure||!event.dataTransfer)return;
        event.stopPropagation();
        dragged=handle.dataset.mvAbSort;
        event.dataTransfer.setData(transferType,dragged);
        event.dataTransfer.effectAllowed='move';
        event.dataTransfer.setDragImage(handle.closest('[data-mv-ab-select]'),8,8);
    });
    mount.addEventListener('dragover',event=>{
        if(!transfer(event))return;
        const target=row(event);
        if(!dragged||!sheet.canEditStructure||!target||target.dataset.mvAbSelect===dragged){clear();return;}
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect='move';
        if(indicator!==target)clear();
        indicator=target;
        target.dataset.mvDrop=before(event,target)?'before':'after';
    });
    mount.addEventListener('dragleave',event=>{
        if(indicator&&!indicator.contains(event.relatedTarget))clear();
    });
    mount.addEventListener('drop',event=>{
        if(!transfer(event))return;
        event.preventDefault();
        event.stopPropagation();
        const target=row(event);
        const source=event.dataTransfer.getData(transferType);
        if(target&&dragged===source)void persist(source,target.dataset.mvAbSelect,before(event,target));
        dragged=null;
        clear();
    });
    mount.addEventListener('dragend',()=>{dragged=null;clear();});
    mount.addEventListener('keydown',event=>{
        const handle=event.target.closest('[data-mv-ab-sort]');
        if(!handle||!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key))return;
        const rows=Array.from(mount.querySelectorAll('[data-mv-ab-select]'));
        const goingUp=event.key==='ArrowUp';
        const next=rows[rows.indexOf(row(event))+(goingUp?-1:1)];
        event.preventDefault();
        if(next)void persist(handle.dataset.mvAbSort,next.dataset.mvAbSelect,goingUp);
    });
}
