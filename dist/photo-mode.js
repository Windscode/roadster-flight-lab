import {FILM,PHOTO_SHOTS,negative,lensFor,frameLens,photoOrbit,photoPose} from './photo-optics.js';

const fields=[
  ['lens','焦距','Focal length',18,100,1,1,' mm'],
  ['distance','距离','Distance',2.9,85,.1,1,' m'],
  ['ev','曝光','Exposure',-2,2,.1,1,' EV'],
  ['roll','倾斜','Roll',-25,25,.5,1,'°'],
  ['x','水平移轴','Shift X',-.36,.36,.005,100,'%'],
  ['y','垂直移轴','Shift Y',-.36,.36,.005,100,'%'],
];
const presets=[['前侧','Front'],['尾部','Rear'],['侧影','Profile'],['低机位','Low'],['俯瞰','Overhead'],['街景','Street']];
const icon=(path)=>`<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="${path}"/></svg>`;
const grid=icon('M2.5 3h19v18h-19zM9 3v18M15 3v18M2.5 9h19M2.5 15h19');
const close=icon('M5 5l14 14M5 19 19 5');
const expand=icon('M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6');
const save=icon('M12 2v13m-5-5 5 5 5-5M4 15v5h16v-5');

function layout(t){
  const name=t('摄影模式','Photo mode');
  return `<header>
    <button class="shot-icon" data-shot-exit aria-label="${t('退出摄影','Exit photo mode')}" title="Esc">${close}</button>
    <h2 id="shot-title">${name}</h2>
    <span class="shot-kind">RFL &nbsp; / &nbsp; 02</span>
    <span id="shot-dimensions"></span>
    <button class="shot-icon" data-shot-grid aria-pressed="false" aria-label="${t('三分线','Thirds grid')}" title="${t('三分线','Thirds grid')}">${grid}</button>
    <button class="shot-icon" data-shot-full aria-pressed="false" aria-label="${t('画面预览','Expand preview')}" title="${t('画面预览','Expand preview')}">${expand}</button>
    <button id="shot-save">${save}${t('导出 PNG','Save PNG')}</button>
  </header>
  <section class="shot-aim">
    <div class="shot-stage">
      <div class="shot-frame" tabindex="0" role="group" aria-label="${t('拖动或用方向键环绕，滚轮或双指缩放','Drag or use arrow keys to orbit. Zoom with the wheel or pinch.')}">
        <div class="shot-thirds" aria-hidden="true"></div>
      </div>
    </div>
    <footer>
      <output id="shot-angles"></output>
      <span id="shot-message" role="status"></span>
      <span class="shot-hint">${t('拖动环绕 · 滚轮或双指缩放','Drag to orbit · Scroll or pinch to zoom')}</span>
    </footer>
  </section>
  <div class="shot-tools">
    <div class="shot-bar"><b>${t('取景','Framing')}</b>
      <select id="shot-preset" aria-label="${t('机位预设','Camera preset')}">${PHOTO_SHOTS.map((k,i)=>`<option value="${k}">${t(...presets[i])}</option>`).join('')}</select>
      <select id="shot-format" aria-label="${t('画幅','Aspect ratio')}">${Object.keys(FILM).map(k=>`<option>${k}</option>`).join('')}</select>
      <button id="shot-reset">${t('重置','Reset')}</button>
    </div>
    <div class="shot-scales">${fields.map(([k,zh,en,min,max,step])=>`<label>
      <span>${t(zh,en)}</span><output data-scale="${k}"></output>
      <input type="range" id="shot-${k}" min="${min}" max="${max}" step="${step}" aria-label="${t(zh,en)}">
    </label>`).join('')}</div>
  </div>`;
}

// The driving camera is borrowed for the render passes, then restored as
// a whole, including any asymmetric frustum used by the menu or cockpit.
export function createPhotoMode({camera,quality,getLanguage,begin,end,resize,exportImage,geometryNear}){
  const dialog=document.createElement('dialog');
  dialog.id='photo-mode';
  dialog.setAttribute('aria-labelledby','shot-title');
  dialog.setAttribute('data-no-i18n','');
  document.body.appendChild(dialog);
  const el=sel=>dialog.querySelector(sel);
  const t=(zh,en)=>getLanguage()==='en'?en:zh;
  let state=null,pointers=new Map(),shotId=0;
  let model,film,frame,stage,message,saveButton,dimensions,angles;
  function info(msg,warning=false){
    message.textContent=msg;
    message.dataset.warning=warning?'true':'false';
  }
  // Allow the planar pass and six cubemap faces to catch up. An idle view
  // uses the browser's last presented buffer without a continuous GPU loop.
  function redraw(){
    if(!state)return;
    state.remaining=10;state.png=null;state.revision++;
  }
  function scales(){
    redraw();
    for(const [k,,,,,,unit,suffix] of fields){
      const slider=el('#shot-'+k);
      const digits=k==='lens'?0:1;
      slider.value=model[k];
      const value=(model[k]*unit).toFixed(digits)+suffix;
      el('[data-scale='+k+']').textContent=value;
      slider.setAttribute('aria-valuetext',value);
    }
  }
  function arrange(){
    if(!state)return;
    const box=stage.getBoundingClientRect(),w=Math.max(1,Math.min(box.width,box.height*film.aspect)),h=w/film.aspect;
    const left=box.left+(box.width-w)*.5,top=box.top+(box.height-h)*.5;
    for(const [key,value] of Object.entries({left,top,width:w,height:h})){
      document.body.style.setProperty('--shot-'+key,value+'px');
    }
  }
  function reset(){
    model=lensFor(el('#shot-preset').value,film.aspect);
    scales();
  }
  function setFilm(){
    const next=negative(el('#shot-format').value,quality());
    if(model){model=frameLens(model,film.aspect,next.aspect);scales();}
    film=next;
    dimensions.textContent=`${film.width} × ${film.height}`;
    arrange();
    resize();
  }
  function pinchDistance(){
    const [a,b]=pointers.values();
    return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
  }
  function bind(){
    el('[data-shot-exit]').onclick=()=>leave();
    el('[data-shot-grid]').onclick=e=>e.currentTarget.setAttribute('aria-pressed',dialog.classList.toggle('with-grid'));
    el('[data-shot-full]').onclick=e=>{
      e.currentTarget.setAttribute('aria-pressed',dialog.classList.toggle('wide-shot'));arrange();
    };
    saveButton.onclick=()=>{
      if(saveButton.disabled||state.blocked)return;
      saveButton.disabled=true;
      state.requested=true;
      info(state.remaining>0?t('正在刷新反射…','Updating reflections…'):t('正在导出…','Saving…'));
      if(state.png)finishFrame();
    };
    el('#shot-preset').onchange=reset;
    el('#shot-format').onchange=setFilm;
    el('#shot-reset').onclick=reset;
    for(const [k] of fields)el('#shot-'+k).oninput=e=>{
      model[k]=e.target.valueAsNumber;scales();
    };
    frame.onpointerdown=e=>{
      if(e.button!==0||pointers.size>=2)return;
      frame.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    };
    frame.onpointermove=e=>{
      const old=pointers.get(e.pointerId);
      if(!old)return;
      const pinch=pointers.size===2,initial=pinch&&pinchDistance();
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(pinch){
        model=photoOrbit(model,0,0,initial/pinchDistance());scales();
      }else{
        const step=170/Math.max(330,frame.offsetWidth);
        model=photoOrbit(model,(old.x-e.clientX)*step,(e.clientY-old.y)*step);redraw();
      }
    };
    frame.onlostpointercapture=frame.onpointerup=frame.onpointercancel=e=>pointers.delete(e.pointerId);
    frame.addEventListener('wheel',event=>{
      event.preventDefault();
      const factor=event.deltaMode===0?.0015:.035;
      model=photoOrbit(model,0,0,Math.exp(event.deltaY*factor));scales();
    },{passive:false});
    frame.ondblclick=reset;
  }
  function enter({preset='front',format=innerWidth<innerHeight?'4:5':'16:9'}={}){
    if(state)return;
    const live=begin();
    if(!live)return;
    state={live,camera:camera.clone(false),interrupted:false,requested:false,blocked:false,revision:0,obstruction:false};
    model=null;
    dialog.className='';
    dialog.innerHTML=layout(t);
    frame=el('.shot-frame');stage=el('.shot-stage');message=el('#shot-message');
    dimensions=el('#shot-dimensions');angles=el('#shot-angles');saveButton=el('#shot-save');
    if(PHOTO_SHOTS.includes(preset))el('#shot-preset').value=preset;
    if(Object.hasOwn(FILM,format))el('#shot-format').value=format;
    bind();
    document.body.classList.add('photographing');
    dialog.showModal();
    frame.focus({preventScroll:true});
    setFilm();reset();
  }
  function leave(aborted=false){
    if(!state)return;
    const old=state;
    state=null;pointers.clear();
    el('[data-export-status="handed-off"] [data-export="close"]')?.click();
    dialog.close();
    document.body.classList.remove('photographing');
    for(const key of ['left','top','width','height'])document.body.style.removeProperty('--shot-'+key);
    camera.copy(old.camera,false);
    if(!aborted)resize();
    end(old.live,aborted||old.interrupted);
  }
  const interrupt=()=>{if(state){state.interrupted=true;pointers.clear();}};
  window.addEventListener('blur',interrupt);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt();});
  dialog.oncancel=e=>{e.preventDefault();leave();};
  window.addEventListener('keydown',e=>{
    if(!state){
      if(e.code==='PhotoMode'&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
        enter();
        if(state){e.preventDefault();e.stopImmediatePropagation();}
      }
      return;
    }
    e.stopImmediatePropagation();
    if(e.code==='Escape'||e.code==='PhotoMode'){e.preventDefault();if(!e.repeat)leave();return;}
    if(e.ctrlKey||e.metaKey||e.altKey||e.target?.matches('input,select'))return;
    const step=e.shiftKey?1:4;
    const orbit={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,step],ArrowDown:[0,-step],Equal:[0,0,.93],Minus:[0,0,1/.93]};
    if(Object.hasOwn(orbit,e.code)){
      e.preventDefault();
      model=photoOrbit(model,...orbit[e.code]);scales();
    }else if(e.code==='Enter'&&e.target===frame){e.preventDefault();if(!e.repeat)saveButton.click();}
  },true);

  function pose(data){
    const view=photoPose({position:data.position,headingDeg:data.headingDeg,model,aspect:film.aspect,near:camera.near,geometryNear});
    const {target,position,distanceM,fov,roll}=view;
    camera.position.set(position.x,position.y,position.z);camera.up.set(0,1,0);
    camera.lookAt(target.x,target.y,target.z);
    camera.rotateZ(roll);camera.fov=fov;camera.zoom=1;
    const {width:w,height:h}=film;
    camera.setViewOffset(w,h,model.x*w,model.y*h,w,h);
    const readout=`${Math.round(model.yaw)}°  /  ${model.pitch.toFixed(1)}°  ·  ${distanceM.toFixed(1)} m`;
    if(angles.textContent!==readout)angles.textContent=readout;
    const blocked=distanceM<1.1;
    if(state.obstruction!==view.obstructed||state.blocked!==blocked){
      state.obstruction=view.obstructed;state.blocked=blocked;
      if(!state.saving&&!state.requested)saveButton.disabled=blocked;
      if(!state.saving&&!state.requested)info(warning(),view.obstructed);
    }
    return state.live.exposure*Math.pow(2,model.ev);
  }
  function warning(){
    return state.blocked?t('镜头受阻，请旋转机位','Obstructed · orbit away'):
      state.obstruction?t('已自动避障','Camera retracted'):'';
  }
  // The WebGL default framebuffer is transient. Request the PNG synchronously
  // with the compositor and never sample the surrounding HTML / framing guides.
  function finishFrame(canvas){
    if(!state)return;
    if(state.remaining>0)state.remaining--;
    // A click just after an orbit or format change must wait for the same
    // settling frames as a photo saved after the preview has gone idle.
    if(!state.requested||state.remaining>0&&!state.png)return;
    info(t('正在导出…','Saving…'));
    const current=state,revision=current.revision;
    current.requested=false;current.saving=true;
    const name='Roadster-'+new Date().toISOString().replace(/[-:.]/g,'').slice(0,15)+'-'+(++shotId)+'.png';
    const done=ok=>{
      if(state!==current)return;
      current.saving=false;saveButton.disabled=current.blocked;
      if(!ok)info(t('未能导出，请调整画幅重试','Save failed · try a different format'),true);
      else info(t('已交给浏览器','Sent to browser'));
      setTimeout(()=>{if(state===current&&!current.saving&&!current.requested)info(warning(),current.obstruction);},2400);
    };
    const deliver=async blob=>{
      if(!blob){done(false);return;}
      if(state===current&&current.revision===revision)current.png=blob;
      try{
        const result=await exportImage(blob,name,'image/png');
        done(result?.status==='handed-off');
      }catch{done(false);}
    };
    if(current.png){void deliver(current.png);return;}
    if(current.blocked||canvas.width!==film.width||canvas.height!==film.height){done(false);return;}
    current.remaining=0;
    try{canvas.toBlob(deliver,'image/png');}catch{done(false);}
  }
  return {enter,abort:()=>leave(true),pose,arrange,redraw,finishFrame,
    get idle(){return state?.remaining===0&&!state.requested;},
    get open(){return !!state;},get film(){return state&&film;},get sceneTime(){return state?.live.time;}};
}
