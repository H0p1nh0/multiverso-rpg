export const originalPortraitFrame=Object.freeze({x:0.5,y:0.27,zoom:1});
const flag='portraitFrameV1';
const scope='multiverso-rpg';
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

export function normalizePortraitFrame(value){
    const number=(key,min,max)=>Number.isFinite(value?.[key])?clamp(value[key],min,max):originalPortraitFrame[key];
    return {x:number('x',0,1),y:number('y',0,1),zoom:number('zoom',1,3)};
}

export function movePortrait(frame,dx,dy,{width,height,imageWidth,imageHeight}){
    if(!(width>0&&height>0&&imageWidth>0&&imageHeight>0))return frame;
    const scale=frame.zoom*Math.max(width/imageWidth,height/imageHeight);
    const overflowX=imageWidth*scale-width;
    const overflowY=imageHeight*scale-height;
    return normalizePortraitFrame({...frame,
        x:overflowX>0.01?frame.x-dx/overflowX:frame.x,
        y:overflowY>0.01?frame.y-dy/overflowY:frame.y});
}

function readFrame(actor){
    const value=actor.getFlag(scope,flag);
    return value?.image===actor.img?normalizePortraitFrame(value):null;
}

export function showPortraitFrame(image,frame){
    if(!image||!frame)return;
    const point=`${frame.x*100}% ${frame.y*100}%`;
    image.style.objectPosition=point;
    image.style.transformOrigin=point;
    image.style.transform=`scale(${frame.zoom})`;
}

export function applyPortraitFrame(actor,image){
    showPortraitFrame(image,readFrame(actor));
}

const sameFrame=(left,right)=>left.x===right.x&&left.y===right.y&&left.zoom===right.zoom;

export async function openPortraitFrame(sheet,image){
    const actor=sheet.actor;
    if(!sheet.canEditStructure||!image)return;
    const source=actor.img;
    const before=readFrame(actor)??originalPortraitFrame;
    let draft={...before};
    const {width,height}=image.getBoundingClientRect();
    const ratio=width>0&&height>0?width/height:1;
    const result=await foundry.applications.api.DialogV2.wait({
        window:{title:'Ajustar retrato'},
        position:{width:420},
        content:`<div class="mv-portrait-adjust">
          <div class="mv-portrait-preview" tabindex="0" aria-label="Prévia do retrato. Use as setas para mover a imagem."
            style="--mv-portrait-ratio:${ratio}"><img draggable="false" alt=""></div>
          <label class="mv-portrait-zoom">Zoom <output>100%</output>
            <input type="range" min="1" max="3" step="0.01" value="${draft.zoom}" aria-label="Zoom do retrato">
          </label>
          <button type="button" data-mv-portrait-reset><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Restaurar enquadramento</button>
        </div>`,
        buttons:[{action:'cancel',label:'Cancelar',callback:()=>null},
            {action:'save',label:'Salvar enquadramento',default:true,callback:()=>draft}],
        rejectClose:false,
        render:(_event,dialog)=>{
            const preview=dialog.element.querySelector('.mv-portrait-preview');
            const sample=preview.querySelector('img');
            const slider=dialog.element.querySelector('input[type=range]');
            const output=dialog.element.querySelector('output');
            const draw=()=>{
                showPortraitFrame(sample,draft);
                slider.value=draft.zoom;
                output.value=`${Math.round(draft.zoom*100)}%`;
            };
            const translate=(dx,dy)=>{
                const {width,height}=preview.getBoundingClientRect();
                draft=movePortrait(draft,dx,dy,{width,height,imageWidth:sample.naturalWidth,imageHeight:sample.naturalHeight});
                draw();
            };
            let drag=null;
            preview.addEventListener('pointerdown',event=>{
                if(event.button!==0||drag)return;
                event.preventDefault();
                preview.focus();
                preview.setPointerCapture(event.pointerId);
                drag={id:event.pointerId,x:event.clientX,y:event.clientY};
            });
            preview.addEventListener('pointermove',event=>{
                if(drag?.id!==event.pointerId)return;
                translate(event.clientX-drag.x,event.clientY-drag.y);
                drag={id:event.pointerId,x:event.clientX,y:event.clientY};
            });
            preview.addEventListener('lostpointercapture',()=>{drag=null;});
            preview.addEventListener('keydown',event=>{
                const step={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}[event.key];
                if(!step)return;
                event.preventDefault();
                translate(...step);
            });
            slider.addEventListener('input',()=>{draft={...draft,zoom:slider.valueAsNumber};draw();});
            dialog.element.querySelector('[data-mv-portrait-reset]').addEventListener('click',()=>{
                draft={...originalPortraitFrame};
                draw();
            });
            sample.src=image.getAttribute('src');
            draw();
        }
    });
    if(!result||!sheet.canEditStructure||sameFrame(before,result))return;
    if(actor.img!==source)throw Error('O retrato mudou enquanto o ajuste estava aberto. Abra o ajuste novamente.');
    if(sameFrame(originalPortraitFrame,result))await actor.unsetFlag(scope,flag);
    else await actor.setFlag(scope,flag,{image:source,...result});
    showPortraitFrame(image,result);
}
