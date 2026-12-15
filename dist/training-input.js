import {sharedInputs} from './semantic-input.js';

export function holdButton(button,id,group){
  let active=null;
  const down=token=>{
    if(active!==null||button.disabled)return;
    active=token;
    button.classList.add('held');
    sharedInputs.touch(id,true,token);
  };
  const up=token=>{
    if(active===null||token!==active)return;
    sharedInputs.touch(id,false,token);
    active=null;button.classList.remove('held');
  };
  button.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    e.preventDefault();button.setPointerCapture(e.pointerId);down(e.pointerId);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,e=>up(e.pointerId));
  button.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.repeat)down(group+'-'+id);});
  button.addEventListener('keyup',e=>{if(e.key==='Enter')up(group+'-'+id);});
  button.addEventListener('blur',()=>up(active));
  return ()=>up(active);
}
