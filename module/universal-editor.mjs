import {compileUniversalAbility, describeUniversalStep, parseUniversalAbility, universalAbilityOf, universalActions,
    universalOperations, universalResources, universalRequirementIssues, universalComparisons, universalTemporaryAttributes, universalRecharges, UNIVERSAL_FLAG, UNIVERSAL_SCOPE} from './universal-effects.mjs';
import {readUniversalStat,universalRuntimeIssues} from './universal-runtime.mjs';
import {editAdvancedAbility, renderUniversalSettings, renderUniversalStep} from './universal-advanced-editor.mjs';
import {resetUniversalUsage} from './skill-uses.mjs';
import {offerUniversalRecovery} from './universal-recovery-ui.mjs';

const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
const newStep = () => ({id: 'efeito-' + crypto.randomUUID(), operation: 'recover', resource: 'pv', value: 1});
const modeByItem = new WeakMap();
const formShapeFields=new Set(['operation','recipient','test','kind','type','reapply','rule','usageLimit','persistenceMode','trigger','opposedMode','defenseMode','testBonusMode','natureza','periodicMode','hits','modifierScope','durationMode','filterMode','tipo','customType','forEachHit','field','step','valueFromResult']);

export function universalEditorNeedsRender(element, current, next, mode){
    if(element.dataset.listAction)return true;
    const path=element.dataset.path;
    return (mode==='simple'&&Boolean(current.advanced.length)!==Boolean(next.advanced.length))||
        formShapeFields.has(path?.split('.').at(-1))||
        (path?.includes('.attackReaction.')&&/\.(redirect|success)$/.test(path))||
        (element.dataset.kind==='linkToggle'&&path?.endsWith('.sharedUse'))||
        /\.(?:tests\.\d+\.name|options\.\d+\.label|condition\.name|maintenance\.\d+\.value)$/.test(path??'');
}

export async function openUniversalDiagnostic(item) {
    const plan=compileUniversalAbility(universalAbilityOf(item));
    const partySupport=item.parent?.type==='npc'&&Boolean(item.getFlag(UNIVERSAL_SCOPE,'npcSupportEffectV1'));
    const costs=list=>list.map(cost=>cost.value+' '+universalResources[cost.resource]).join(' + ')||'Sem custo';
    const items=lines=>'<ul>'+lines.map(line=>'<li>'+escape(line)+'</li>').join('')+'</ul>';
    const sections=plan.activations.map(activation=>{
        const requirements=activation.requirements.map(requirement=>{
            const {stat,comparison,value}=requirement;
            const label=(universalResources[stat]??universalTemporaryAttributes[stat])+' '+universalComparisons[comparison]+' '+value;
            if(!item.parent?.system)return label+' · disponível em uma ficha';
            const missing=universalRequirementIssues({requirements:[requirement]},key=>readUniversalStat(item.parent,key)).length;
            return label+' · '+(missing?'Não atendido':'Atendido');
        });
        const issues=universalRuntimeIssues(item,activation,{partySupport});
        const preview=activation.steps.map(step=>describeUniversalStep(step,activation));
        const reinforcements=activation.options.map(option=>option.label+' · '+costs(option.costs));
        return '<section class="mv-conf-section mv-universal-diagnostic"><h3>'+escape(activation.label)+'</h3>'+
            '<p><b>Ação</b> '+escape(universalActions[activation.action])+' · <b>Custo obrigatório</b> '+escape(costs(activation.costs))+'</p>'+
            (reinforcements.length?'<b>Reforços opcionais</b>'+items(reinforcements):'')+
            '<b>Requisitos</b>'+items(requirements.length?requirements:['Nenhum pré-requisito cadastrado.'])+
            '<b>Resultados previstos</b>'+items(preview)+
            '<b>Disponibilidade agora</b>'+items(issues.length?issues:['Nenhum impedimento identificado.'])+'</section>';
    }).join('');
    const worldIssues=universalWorldIssues(plan);
    await foundry.applications.api.DialogV2.wait({
        window:{title:'Testar habilidade • '+item.name,width:640,height:600,resizable:true},
        content:'<div class="mv-conf-original"><div class="mv-conf-top"><h2>'+escape(item.name)+'</h2></div>'+
            '<div class="mv-conf-inner">'+sections+(worldIssues.length?items(worldIssues):'')+'</div></div>',
        buttons:[{action:'close',label:'Fechar'}],rejectClose:false
    });
    return plan;
}

export function universalWorldIssues(plan, actors = globalThis.game?.actors) {
    const models = new Set(plan.activations.flatMap(activation => activation.steps
        .filter(step=>step.operation==='summon').map(step=>step.summon)));
    return [...models].flatMap(({actorUuid,modelName}) => {
        const alternatives=Array.from(actors??[]).filter(actor=>actor?.type==='npc'&&actor?.name===modelName);
        const actor=actors?.get(actorUuid.slice('Actor.'.length))??(alternatives.length===1?alternatives[0]:null);
        return actor?.type==='npc' && actor.isOwner ? [] :
            [`Selecione um NPC modelo editável neste mundo para substituir ${modelName??actorUuid}.`];
    });
}

const activationByItem = new WeakMap();
const windowsByItem = new WeakMap();

function newActivation(action='livre', settings={}) {
    return {id:'ativacao-'+(crypto.randomUUID?.()??foundry.utils.randomID()),label:(settings.action??action)==='passiva'?'Passiva':'Ativar',action,costs:[],...settings,steps:[]};
}

function newEffect(action) {
    return action==='passiva'
        ? {id:'efeito-'+crypto.randomUUID(),operation:'modifier',attribute:'forcanumero',value:0}
        : newStep();
}

export function changeModifierDuration(draft,index,stepIndex,kind){
    const activation=draft.activations[index];
    const step=activation.steps[stepIndex];
    if(activation.action!=='passiva'&&kind!=='passive'){
        const amount=step.condition.duration.amount??1;
        step.condition.duration={kind,...(['turns','turnEnd','rounds'].includes(kind)?{amount}:{})};
        return {index,stepIndex};
    }
    if(activation.action==='passiva'&&kind==='passive')return {index,stepIndex};
    if(step.after||step.requiresOption||activation.steps.some(other=>other.after===step.id||String(other.value??'').includes('@etapa['+step.id+']')))
        throw Error('Remova os vínculos com outros efeitos ou reforços antes de mudar para ou de Passiva.');
    if(kind==='passive'&&step.recipient&&step.recipient!=='self')
        throw Error('Selecione Próprio personagem antes de escolher Passiva.');
    if(kind==='passive'&&(step.resistance||(step.operation!=='protection'&&!Number.isFinite(step.value))))
        throw Error('Para usar Passiva, retire a resistência e informe um modificador fixo.');
    if(kind==='passive'&&step.modifierScope!=='test'&&step.when?.length)
        throw Error('As condições de aplicação em passivas estão disponíveis para Modificar teste.');
    if(kind==='passive'&&step.operation==='protection'&&(step.condition.reapply!=='refresh'||Object.keys(step.condition).some(key=>!['name','duration','reapply','protection'].includes(key))))
        throw Error('Retire a manutenção e as regras adicionais antes de mudar para Passiva. Escolha Renovar na reaplicação.');
    const target=newActivation(kind==='passive'?'passiva':'livre');
    if(kind==='passive'){
        if(step.operation==='protection')step.condition={name:step.condition.name,protection:step.condition.protection,duration:{kind:'passive'},reapply:'refresh'};
        else delete step.condition;
        delete step.recipient;
    }else{
        const duration={kind,...(kind==='scene'?{}:{amount:1})};
        if(step.operation==='protection')step.condition={...step.condition,duration};
        else step.condition={name:'Modificador temporário',duration,reapply:'refresh'};
    }
    target.steps=[step];
    activation.steps.splice(stepIndex,1);
    if(!activation.steps.length&&!activation.bond){
        draft.activations[index]={...target,id:activation.id,label:activation.label};
        return {index,stepIndex:0};
    }
    draft.activations.push(target);
    return {index:draft.activations.length-1,stepIndex:0};
}

export function stepNeedsAdvanced(step,activation) {
    return !!(step.after||step.requiresOption||step.when?.length||(step.opposed&&step.operation==='damage'&&Boolean(step.opposed.advantageOption))||step.recipient==='eventTarget'||
        (typeof step.value==='string'&&!/^[\ddD\s.+,*/()-]+$/.test(step.value))||['narrative','teleport'].includes(step.operation)||step.summon?.link||step.summon?.maintenance?.length||step.condition?.wounds||step.separateDamage||
        step.condition?.stackGroup||
        (step.resistance&&typeof activation.tests?.find(test=>test.id===step.resistance.test)?.dc==='string'));
}

function iconButton(command,label,icon,index,disabled=false) {
    return `<button type="button" data-command="${command}" data-index="${index}" title="${label}" aria-label="${label}"
        ${disabled?'disabled':''}><i class="fa-solid fa-${icon}" aria-hidden="true"></i></button>`;
}

export function renderUniversalEffectList(data,index,editable) {
    const disabled=editable?'':'disabled';
    const active=data?.activations[index];
    const settings=active ? [universalActions[active.action],...(active.costs??[]).map(cost=>`${cost.value} ${universalResources[cost.resource]}`),
        ...(active.usage?[`${active.usage.limit} uso(s)`]:[])].join(' · ') : '';
    const rows=(active?.steps??[]).map((step,i)=>{
        const label=step.condition?.name??universalOperations[step.operation];
        const summary=describeUniversalStep(step,{...active,options:active.options??[],tests:active.tests??[]});
        const dependency=step.after?active.steps.findIndex(entry=>entry.id===step.after):-1;
        const detail=dependency>=0?`${summary} · Após o efeito ${dependency+1}`:summary;
        return `<li class="mv-universal-effect-row">
            <div><strong><i class="fa-solid fa-sparkles" aria-hidden="true"></i> ${escape(label)}</strong><p title="${escape(detail)}">${escape(detail)}</p></div>
            <div class="mv-universal-row-actions">
                ${iconButton('edit',`Editar efeito ${i+1}`,'pen-to-square',i)}
                ${iconButton('duplicate',`Duplicar efeito ${i+1}`,'copy',i,!editable)}
                ${iconButton('up',`Subir efeito ${i+1}`,'arrow-up',i,!editable||i===0)}
                ${iconButton('down',`Descer efeito ${i+1}`,'arrow-down',i,!editable||i===active.steps.length-1)}
                ${iconButton('remove',`Excluir efeito ${i+1}`,'trash',i,!editable)}
            </div></li>`;
    }).join('');
    return `<section class="mv-universal-use"><div class="mv-universal-list-head">
        <div><h3>Configurações de uso</h3><p>${active?escape(settings):'Configure ação, custos, duração e recarga da habilidade.'}</p></div>
        <div class="mv-universal-toolbar"><button type="button" data-command="settings" ${active?'':disabled} title="Ajustar ação, custos e recarga">Configurar</button>
        ${active?`
        <button type="button" data-command="activation" ${disabled} title="Cadastrar outra forma de usar a habilidade">Nova ativação</button>`:''}
        </div>
        </div>${data?.activations.length>1?`<label>Ativação<select data-activation>${data.activations.map((entry,i)=>`<option value="${i}" ${i===index?'selected':''}>${escape(entry.label)}</option>`).join('')}</select></label>`:''}
        </section>
        ${active?.attackReaction?`<div class="mv-universal-list-head mv-universal-effects-heading mv-original-effect-toolbar"><div>
        <h3>Reação a ataque</h3><p>${escape(active.attackReaction.summary||active.attackReaction.test+' contra o ataque pendente')}</p></div>
        <div class="mv-universal-toolbar"><button type="button" data-command="add" ${disabled}>Cadastrar novo efeito</button>
        <button type="button" data-command="remove-reaction" ${disabled}>Excluir reação</button></div></div>`:`<div class="mv-universal-list-head mv-universal-effects-heading mv-original-effect-toolbar"><h3>Efeitos cadastrados: ${active?.steps.length??0}</h3>
        <button type="button" data-command="add" title="Abrir a janela de cadastro de efeito" ${disabled}><i class="fa-solid fa-plus" aria-hidden="true"></i> Cadastrar novo efeito</button></div>
        ${rows?`<ul class="mv-universal-effect-list">${rows}</ul>`:'<p class="mv-original-empty">Nenhum efeito automatizado cadastrado. A habilidade pode ser utilizada normalmente.</p>'}`}
        <footer class="mv-universal-list-footer"><details class="mv-universal-list-tools"><summary>Ferramentas</summary><div class="mv-universal-toolbar">
            <button type="button" data-command="json" title="Importar, exportar ou editar o cadastro técnico">Importar ou exportar JSON</button>
            ${active?.usage?.recharge==='manual'&&globalThis.game?.user?.isGM?`<button type="button" data-command="reset-usage" ${disabled}>Recarga manual</button>`:''}
            ${globalThis.game?.user?.isGM&&globalThis.game?.users?.activeGM?.id===globalThis.game.user.id?'<button type="button" data-command="recover" title="Ferramenta administrativa do mestre ativo">Recuperar ativações interrompidas</button>':''}
        </div></details><div data-universal-test></div></footer><p data-list-error role="alert"></p>`;
}

export function changeUniversalEffect(data,index,stepIndex,command){
    const next=structuredClone(data);
    const steps=next.activations[index].steps;
    if(command==='remove'){
        steps.splice(stepIndex,1);
        const activation=next.activations[index];
        if(!steps.length&&!activation.bond&&!activation.narrative){
            const manual=!activation.trigger||activation.trigger==='manual';
            if(manual&&activation.action!=='passiva'&&(activation.action!=='livre'||activation.costs?.length||
                activation.usage||activation.durationText))activation.narrative=true;
            else next.activations.splice(index,1);
        }
    }else editAdvancedAbility(next,{dataset:{list:`activations.${index}.steps.${stepIndex}`,listAction:command}});
    if(!next.activations.length)return null;
    compileUniversalAbility(next);
    return next;
}

async function saveUniversalDraft(item,previous,next,canSave){
    if(!item.isOwner||!canSave())throw Error('Este cadastro não pode ser alterado.');
    if(JSON.stringify(universalAbilityOf(item))!==JSON.stringify(previous))
        throw Error('O cadastro mudou em outra janela. Reabra o editor.');
    if(next){
        compileUniversalAbility(next);
        await item.setFlag(UNIVERSAL_SCOPE,UNIVERSAL_FLAG,next);
    }else await item.unsetFlag(UNIVERSAL_SCOPE,UNIVERSAL_FLAG);
}

function exportDraft(data){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='habilidade-multiverso.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function openUniversalWindow(item,{kind,previous,draft,index,stepIndex,creating,canSave,onSaved}) {
    const existing=windowsByItem.get(item);
    if(existing){if(existing.rendered)existing.bringToFront();return;}
    const isEffect=kind==='effect';
    const isJson=kind==='json';
    const isReaction=kind==='settings'&&Boolean(draft.activations[index]?.attackReaction);
    const defaultAdvanced=isEffect&&stepNeedsAdvanced(draft.activations[index].steps[stepIndex],draft.activations[index]);
    let mode=defaultAdvanced?'advanced':modeByItem.get(item)??'simple';
    let plan=compileUniversalAbility(draft);
    const invalidFields=new Map();
    const openSections=new Map();
    let saving=false;
    let dirty=false;
    const heading=isEffect?(creating?'Cadastrar novo efeito':'Editar efeito'):isJson?'Cadastro JSON':isReaction?'Reação a ataque':'Configurações de uso';
    const bounds=()=>{
        const height=Math.min(window.innerHeight-80,isEffect&&mode==='simple'?600:680);
        return {width:Math.min(window.innerWidth-24,isEffect?620:700),height,top:Math.max(40,(window.innerHeight-height)/2)};
    };
    const App=foundry.applications.api.ApplicationV2;
    const app=new class extends App {
        async _renderHTML(){
            return '<div class="mv-effect-window-body mv-universal-editor"></div>';
        }
        _replaceHTML(result,content){content.innerHTML=result;}
        _onRender(context,options){
            super._onRender(context,options);
            const root=this.element.querySelector('.mv-universal-editor');
            const report=message=>{root.querySelector('[data-error]').textContent=message;};
            const display=()=>{
                const current=plan.activations[index]??plan.activations[0];
                const usage=current.usage?current.usage.limit+' uso(s) · '+universalRecharges[current.usage.recharge]:'Sem limite cadastrado';
                const costs=current.costs.map(cost=>cost.value+' '+universalResources[cost.resource]).join(' + ')||'Sem custo';
                const messages=isEffect
                    ? [describeUniversalStep(draft.activations[index].steps[stepIndex],plan.activations[index]),...universalWorldIssues(plan)]
                    : isJson?[...plan.preview,...universalWorldIssues(plan)]:isReaction?[plan.preview[index]]:[
                        current.label+' · Ação '+universalActions[current.action]+' · '+costs+' · '+usage,
                        ...current.options.map(option=>option.label+' · '+(option.costs.map(cost=>cost.value+' '+universalResources[cost.resource]).join(' + ')||'Sem custo')),
                        ...universalWorldIssues(plan)
                    ];
                root.querySelector('[data-preview]').textContent=messages.join('\n');
                report(invalidFields.size?'Corrija os campos indicados antes de salvar.':'');
            };
            const render=()=>{
                const scrollTop=root.querySelector('.mv-universal-scroll')?.scrollTop??0;
                for(const section of root.querySelectorAll('[data-section]'))openSections.set(section.dataset.section,section.open);
                const simple=mode==='simple';
                const advancedOnly=isEffect&&simple&&stepNeedsAdvanced(draft.activations[index].steps[stepIndex],draft.activations[index]);
                let body;
                if(isJson){
                    body=`<label>Definição da habilidade<textarea rows="14" spellcheck="false" data-json>${escape(JSON.stringify(draft,null,2))}</textarea></label>`;
                }else if(!isEffect){
                    body=renderUniversalSettings(draft,index,{simple:isReaction&&simple,collapsible:!isReaction||!simple,includeName:!isReaction});
                }else if(advancedOnly){
                    body='<p class="mv-original-status">Este efeito usa recursos avançados. Abra o modo Avançado para editá-lo.</p>';
                }else{
                    body=renderUniversalStep(draft,index,stepIndex,{simple,collapsible:!simple,compact:true});
                }
                root.innerHTML=`<header><h2>${heading}</h2><p>${escape(item.name)}${isEffect?` · ${escape(draft.activations[index].label)}`:''}</p></header>
                    ${isEffect||isReaction?`<nav class="mv-universal-toolbar" aria-label="Modo de cadastro">
                        <button type="button" data-command="simple" aria-pressed="${simple}">Simples</button>
                        <button type="button" data-command="advanced" aria-pressed="${!simple}">Avançado</button>
                    </nav>`:''}
                    <div class="mv-universal-scroll">
                        <div class="mv-universal-fields">${body}</div>
                    </div>
                    <div class="mv-universal-preview"><strong>Prévia</strong><p data-preview aria-live="polite"></p></div>
                    <p data-error role="alert"></p>
                    <div class="mv-effect-window-footer">
                        ${isJson?'<button type="button" data-command="preview">Validar JSON</button><button type="button" data-command="export">Exportar JSON</button>':''}
                        <button type="button" data-command="cancel">Cancelar</button>
                        <button type="button" data-command="save" ${item.isOwner&&!advancedOnly?'':'disabled'}>${isEffect?'Salvar efeito':'Salvar cadastro'}</button>
                    </div>`;
                for(const section of root.querySelectorAll('[data-section]'))
                    if(openSections.has(section.dataset.section))section.open=openSections.get(section.dataset.section);
                for(const control of root.querySelectorAll('[data-path]')){
                    const value=invalidFields.get(control.dataset.path);
                    if(value===undefined)continue;
                    control.value=value;
                    control.setAttribute('aria-invalid','true');
                }
                display();
                root.querySelector('.mv-universal-scroll').scrollTop=scrollTop;
            };
            const edit=element=>{
                try{
                    const next=structuredClone(draft);
                    const moving=isEffect&&element.dataset.path?.endsWith('.durationMode');
                    const position=moving?changeModifierDuration(next,index,stepIndex,element.value):{index,stepIndex};
                    if(!moving)editAdvancedAbility(next,element);
                    const nextPlan=compileUniversalAbility(next);
                    const advancedNew=isEffect&&mode==='simple'&&stepNeedsAdvanced(next.activations[position.index].steps[position.stepIndex],next.activations[position.index]);
                    const rebuild=advancedNew||universalEditorNeedsRender(element,plan,nextPlan,mode);
                    if(rebuild&&[...invalidFields.keys()].some(path=>path!==element.dataset.path))
                        throw Error('Corrija os campos inválidos antes de alterar a estrutura.');
                    draft=next;
                    index=position.index;
                    stepIndex=position.stepIndex;
                    plan=nextPlan;
                    dirty=true;
                    invalidFields.delete(element.dataset.path);
                    element.removeAttribute('aria-invalid');
                    if(rebuild)render();
                    else display();
                }catch(error){
                    if(element.dataset.path){
                        invalidFields.set(element.dataset.path,element.value);
                        element.setAttribute('aria-invalid','true');
                    }
                    report(error.message);
                }
            };
            root.addEventListener('change',event=>{
                if(event.target.matches('[data-path]'))edit(event.target);
            });
            root.addEventListener('click',async event=>{
                const listButton=event.target.closest('[data-list-action]');
                if(listButton){edit(listButton);return;}
                const button=event.target.closest('[data-command]');
                if(!button||saving)return;
                const command=button.dataset.command;
                try{
                    if(command==='cancel'){await this.close();return;}
                    if(command==='simple'||command==='advanced'){
                        mode=command;
                        modeByItem.set(item,mode);
                        this.setPosition(bounds());
                        render();
                        return;
                    }
                    if(invalidFields.size)throw Error('Corrija os campos indicados antes de continuar.');
                    if(isJson){
                        draft=parseUniversalAbility(root.querySelector('[data-json]').value);
                        plan=compileUniversalAbility(draft);
                    }
                    if(command==='preview'){display();return;}
                    if(command==='export'){exportDraft(draft);return;}
                    if(command==='save'){
                        if(isEffect&&!creating&&!dirty){await this.close();return;}
                        saving=true;
                        button.disabled=true;
                        await saveUniversalDraft(item,previous,draft,canSave);
                        if(!isJson)activationByItem.set(item,draft.activations[index].id);
                        await this.close();
                        onSaved();
                    }
                }catch(error){
                    saving=false;
                    button.disabled=false;
                    if(root.isConnected)report(error.message);
                }
            });
            render();
        }
        async close(options){
            try{return await super.close(options);}
            finally{if(windowsByItem.get(item)===this)windowsByItem.delete(item);}
        }
    }({window:{title:`${item.name} — ${heading}`,resizable:true},position:bounds(),
        classes:['mv-effect-edit-window','mv-universal-window']});
    windowsByItem.set(item,app);
    app.render(true).catch(error=>{
        windowsByItem.delete(item);
        ui.notifications.error(error.message);
    });
}

export function mountUniversalEditor(host,item,{canSave,onSaved,initialSettings}){
    const panel=document.createElement('section');
    panel.className='mv-universal-list';
    const testButton=host.querySelector('[data-mv-execute-test]');
    host.append(panel);
    const readData=()=>{
        const current=universalAbilityOf(item);
        return current?structuredClone(current):current;
    };
    let data=readData();
    const pickIndex=()=>Math.max(0,data?.activations.findIndex(entry=>entry.id===activationByItem.get(item))??0);
    let index=pickIndex();
    const render=()=>{
        panel.innerHTML=renderUniversalEffectList(data,index,item.isOwner);
        if(testButton){testButton.title='Ver prévia e requisitos sem usar a habilidade';panel.querySelector('[data-universal-test]').append(testButton);}
    };
    const refresh=()=>{
        data=readData();
        index=pickIndex();
        if(panel.isConnected)render();
        onSaved();
    };
    panel.addEventListener('change',event=>{
        if(!event.target.matches('[data-activation]'))return;
        index=Number(event.target.value);
        activationByItem.set(item,data.activations[index].id);
        render();
    });
    panel.addEventListener('click',async event=>{
        const button=event.target.closest('[data-command]');
        if(!button)return;
        button.disabled=true;
        let command=button.dataset.command;
        try{
            const previous=data;
            const stepIndex=Number(button.dataset.index);
            if(command==='recover'){await offerUniversalRecovery();return;}
            if(command==='add'){
                const selection=await foundry.applications.api.DialogV2.wait({
                    window:{title:'Cadastrar novo efeito'},
                    content:'<p>Escolha o tipo de cadastro.</p>',
                    buttons:[{action:'effect',label:'Efeito automatizado',default:true,callback:()=> 'effect'},
                        {action:'reaction',label:'Reação a ataque',callback:()=> 'reaction'},
                        {action:'cancel',label:'Cancelar',callback:()=>null}],rejectClose:false
                });
                if(!selection)return;
                if(selection==='reaction')command='new-reaction';
            }
            if(command==='new-reaction'){
                const draft=previous?structuredClone(previous):{schemaVersion:1,name:item.name,activations:[]};
                const target=draft.activations.length;
                draft.activations.push(newActivation('reacao',{label:'Reação a ataque',attackReaction:{
                    test:'Cortantes',filter:{},success:'cancel',failure:'continue'
                }}));
                openUniversalWindow(item,{kind:'settings',previous,draft,index:target,creating:true,canSave,onSaved:refresh});
                return;
            }
            if(command==='remove-reaction'){
                if(!previous?.activations[index]?.attackReaction||!await foundry.applications.api.DialogV2.confirm({
                    window:{title:'Excluir reação'},content:'<p>Excluir esta reação a ataque?</p>',rejectClose:false}))return;
                const draft=structuredClone(previous);
                draft.activations.splice(index,1);
                await saveUniversalDraft(item,previous,draft.activations.length?draft:null,canSave);
                refresh();
                return;
            }
            if(command==='reset-usage'){
                const activation=compileUniversalAbility(previous).activations.find(entry=>entry.id===previous.activations[index].id);
                if(await foundry.applications.api.DialogV2.confirm({window:{title:'Renovar usos da ativação'},
                    content:`<p>Recarregar ${escape(activation.label)}?</p>`,rejectClose:false})){
                    await resetUniversalUsage(item,activation);
                    ui.notifications.info('Usos renovados.');
                }
                return;
            }
            if(['duplicate','up','down','remove'].includes(command)){
                const next=changeUniversalEffect(previous,index,stepIndex,command);
                const message=next?.activations.length===previous.activations.length?'Excluir este efeito?':
                    'Excluir este efeito e sua ativação? É o último efeito dessa ativação.';
                if(command==='remove'&&!await foundry.applications.api.DialogV2.confirm({window:{title:'Excluir efeito'},
                    content:`<p>${message}</p>`,yes:{label:'Excluir'},no:{label:'Cancelar'},rejectClose:false}))return;
                await saveUniversalDraft(item,previous,next,canSave);
                refresh();
                return;
            }
            const draft=previous?structuredClone(previous):{schemaVersion:1,name:item.name,activations:[]};
            let target=index;
            const creating=command==='add';
            if(!previous||command==='activation'||(command==='add'&&(draft.activations[target]?.action==='passiva'||draft.activations[target]?.attackReaction))){
                target=draft.activations.length;
                const settings=!previous?initialSettings?.():undefined;
                const activation=newActivation('livre',settings);
                if(command!=='add'&&activation.action!=='passiva')activation.narrative=true;
                draft.activations.push(activation);
            }
            const row=draft.activations[target];
            if(creating)row.steps.push(newEffect(row.action));
            const kind=command==='json'?'json':['settings','activation'].includes(command)?'settings':'effect';
            openUniversalWindow(item,{kind,previous,draft,index:target,stepIndex:creating?row.steps.length-1:stepIndex,
                creating,canSave,onSaved:refresh});
        }catch(error){
            if(panel.isConnected)panel.querySelector('[data-list-error]').textContent=error.message;
        }finally{if(button.isConnected)button.disabled=false;}
    });
    render();
}
