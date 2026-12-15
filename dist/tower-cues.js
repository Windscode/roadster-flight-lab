import {actionKeyLabel} from './semantic-input.js';
import {getLanguage} from './i18n.js';

export const L=(zh,en)=>getLanguage()==='en'?en:zh;
export const f=(v,n=1)=>Number.isFinite(v)?v.toFixed(n):'—';
const key=id=>actionKeyLabel(id).split(' / ')[0];
export function trialCue(s,course,input={}){
  const g=s.guidance,p=s.position;
  const cue=(action,zh,en)=>({action,instruction:L(zh,en),key:action?key(action):''});
  if(s.phase==='settle')return cue('brake','保持制动，等待停稳','Brake until settled');
  if(s.phase==='descent')return cue(null,'观察接地速度','Watch touchdown speed');
  // In strong wind a short lateral pulse is often sufficient. Cues use
  // forecast roll-out, with hysteresis from the velocity term.
  if(Math.abs(g.coastLateral)>.83&&p.y>course.from.y+2&&p.y>course.to.y+2.2){
    return g.coastLateral>0?cue('rollRight','向右点按修正','Tap right to correct'):
      cue('rollLeft','向左点按修正','Tap left to correct');
  }
  if(g.gateM>0){
    const diff=course.gate.y-g.coastY;
    // Keep a wider neutral band as lift falls away. A second cue based
    // on centimetres of residual drift provokes repeated reversals in a
    // slow pilot, even though the car is already inside the target.
    const offset=Math.max(.93,.16+Math.abs(s.vy)*.225);
    if(Math.abs(diff)>offset)return diff>0?cue('liftUp','升至门心高度','Climb to gate height'):
      cue('liftDown','降低到门心高度','Descend to gate height');
    if(Math.abs(input.lift)>.05)return cue(null,'松开升降，等待平飞','Release lift to level off');
  }
  if(g.coastRemaining>Math.max(.92,g.forwardMps*.19)){
    return cue('forward',s.pass.exit?'向前修正落点':'向前穿过塔门',s.pass.exit?'Move toward pad':'Fly through the gate');
  }
  if(g.coastRemaining< -Math.max(.92,-g.forwardMps*.19))return cue('reverse','后退修正落点','Back up toward pad');
  if(Math.abs(input.throttle)>.05||Math.abs(g.forwardMps)>.14)return cue(null,'松开前进，等待减速','Release thrust to slow down');
  if(s.wind!=='calm'||(input.lift<-.05&&p.y<course.gate.y-1))
    return cue('liftDown','按住下降，修正横漂','Hold descent, trim drift');
  if(Math.hypot(g.forwardMps,g.lateralMps)>.03)return cue(null,'等待水平速度归零','Wait for horizontal stop');
  return cue('land','启动垂降','Begin vertical landing');
}

// Screen-space instruments. Inbound is a cross section at gate centre.
// After crossing, switch to an overhead view of the landing pad. The dot
// shows the actual CG; the hollow symbol predicts stopping after release.
export function trialPlot(canvas,s,course){
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const {gate}=course,{guidance:g}=s,pad=!!s.pass.center;
  const R=pad?3:1.25,cyan='#8bf5de',gold='#ffbc77';
  const half=pad?Math.max(5,Math.ceil(Math.abs(g.remaining)/5)*5+1):
    Math.max(5,gate.width*.5-2.8,Math.ceil(Math.abs(g.heightErrorM)/5)*5+1);
  const scale=64/half;
  const ax= -g.lateral,ay=pad?g.remaining:-g.heightErrorM;
  const bx= -g.coastLateral,by=pad?g.coastRemaining:gate.y-g.coastY;
  ctx.save();ctx.setTransform(2,0,0,2,160,160);ctx.clearRect(-80,-80,160,160);
  const line=(x,y,a,b,color='#b8e6e74d',width=1)=>{
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
  };
  const circle=(x,y,r,color,fill=false)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
    if(fill){ctx.fillStyle=color;ctx.fill();}else{ctx.lineWidth=1.4;ctx.strokeStyle=color;ctx.stroke();}
  };
  circle(0,0,70,'#e3eef22e');
  line(-74,0,74,0);line(0,-74,0,74);
  for(const side of [-1,1]){
    for(let i=-4;i<=4;i++){
      line(i*14,0,i*14,side*2);
      line(0,i*14,side*2,i*14);
    }
  }
  circle(0,0,Math.max(R*scale,2),gold);
  if(pad)circle(0,0,Math.max(1.5*scale,1),gold+'75');
  else for(const side of [-1,1]){
    const x=side*(gate.width*.5-2.8)*scale;
    line(x,-29,x,29,cyan,1.6);
    line(x,-29,x-side*6,-29,cyan,1.6);
    line(x,29,x-side*6,29,cyan,1.6);
  }
  const clamp=n=>Math.max(-68,Math.min(68,n*scale));
  line(clamp(ax),clamp(ay),clamp(bx),clamp(by),cyan);
  circle(clamp(bx),clamp(by),6.3,cyan);
  circle(clamp(ax),clamp(ay),3.6,'#ffffff',true);
  ctx.font='600 11px Barlow, sans-serif';ctx.fillStyle='#bdd4e5';ctx.textAlign='right';
  ctx.fillText(f(half,0)+' m',76,73);ctx.restore();
}
