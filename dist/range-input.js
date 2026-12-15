import {SemanticInput,restoreProfile,inputKeyName} from './semantic-input.js';

const analog=new Set(['forward','reverse','left','right','liftUp','liftDown']);
const fieldActions=new Set([...analog,'pause','camera','land']);

// Same bindings and calibrated axes as the Roadster. Only controls
// accepted by this view reach the 120 Hz input journal.
export function rangeInputs({live,manual,allowed,pause,changeView}){
  const keys=new Set();
  let pad=null,request=false;
  function emit(action,detail){
    if(!fieldActions.has(action.id))return;
    if(detail.phase==='up'){keys.delete(action.code);return;}
    if(!allowed())return;
    if(analog.has(action.id)){
      if(manual())keys.add(action.code);
      return;
    }
    if(detail.repeat)return;
    if(action.id==='pause')pause();
    if(action.id==='camera')changeView();
    if(action.id==='land'&&manual())request=true;
  }
  let profile;
  try{
    const raw=localStorage.getItem('roadster-actions-3.21');
    if(raw)profile=restoreProfile(JSON.parse(raw));
  }catch{}
  const input=new SemanticInput({profile,emit});
  const editable=node=>node?.matches?.('input,select,textarea,summary,[contenteditable=true]');
  const reset=reason=>{request=false;keys.clear();input.release(reason);};
  window.addEventListener('keydown',event=>{
    if(event.ctrlKey||event.altKey||event.metaKey||event.isComposing||!allowed()||editable(event.target))return;
    if(event.code==='Space'&&event.target?.matches('button,a'))return;
    const id=input.actionForCode(event.code)?.id;
    if(!fieldActions.has(id)||analog.has(id)&&!manual()||id==='land'&&!manual())return;
    if(id==='pause'&&!live())return;
    if(!event.repeat)input.keyDown(event.code);
    event.preventDefault();
  });
  window.addEventListener('keyup',event=>input.keyUp(event.code));
  document.addEventListener('focusin',e=>{if(editable(e.target))reset('form');});
  for(const button of document.querySelectorAll('[data-stick]')){
    const id=button.dataset.stick;
    button.onpointerdown=e=>{
      if(!manual()||!allowed()||e.button!==0)return;
      e.preventDefault();button.setPointerCapture(e.pointerId);
      input.touch(id,true,e.pointerId);
    };
    button.onlostpointercapture=button.onpointercancel=button.onpointerup=e=>input.touch(id,false,e.pointerId);
    button.oncontextmenu=e=>e.preventDefault();
  }
  function poll(){
    try{pad=Array.from(navigator.getGamepads?.()||[]).find(p=>p?.connected)??null;}
    catch{pad=null;}
    const active=allowed()&&document.hasFocus()&&!editable(document.activeElement);
    input.poll(pad,{enabled:active&&live(),continuousEnabled:active&&manual()});
  }
  function axes(){
    const value=input.axes(keys,pad);
    const land=request;request=false;
    return {x:value.steer,y:value.lift,z:value.throttle,land};
  }
  function label(id){return input.profile.keys[id].map(inputKeyName).join('/');}
  return {axes,poll,reset,label,connected:()=>!!pad?.connected,land(){if(manual())request=true;}};
}
