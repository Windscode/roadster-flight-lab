import {CITY_FLIGHT_ROUTE as route} from './city-flight-challenge.js';
import {actionKeyLabel} from './semantic-input.js';
import {lessonGuidance} from './approach-coach.js';
import {getLanguage} from './i18n.js';

const l=(zh,en)=>getLanguage()==='en'?en:zh;
const f=(n,d=1)=>Number.isFinite(n)?(Math.abs(n)<.5*10**(-d)?0:n).toFixed(d):'—';
const phases=['drive','takeoff','gate','landing'];
const key=id=>actionKeyLabel(id).split(' / ')[0]||'—';

// Guidance is a pure observer. The scored gate uses the swept physical
// envelope. Offsets here are CG references, never a predicted pass/fail.
export function guidance(t,state) {
  const phase=state.phase,i=phases.indexOf(phase);
  const {position:p,velocity:v}=t;
  const [cx,cy,cz]=route.gate.center,[x,,z]=route.landing.center;
  const d=Math.hypot(x-p.x,z-p.z),horizontal=Math.hypot(v.x,v.z);
  const side=p.x-cx;
  const line=l('横偏','Offset')+' '+f(side)+' m';
  const supply=state.supplyMode==='bench'?l('外供','External'):
    l('可用气','Usable')+' '+f(t.usableGasKg??t.gasMass,1)+' kg';
  let title,metric,action;
  if(i===0){
    title=l('沿车道驶入黄色起飞区','Drive to the yellow strip');
    metric=f(Math.max(0,route.drive.checkpointZ-p.z))+' m';
    action=horizontal>12?l('放慢至约 30 km/h，避免冲出起飞区','Slow to ~30 km/h before takeoff'):
      l('先过起飞线，保持车轮接地','Keep the wheels down to the line');
  }else if(i===1){
    title=l('起飞区剩余','Strip remaining');
    metric=f(Math.max(0,route.takeoff.maxZ-p.z))+' m';
    action=t.mode==='hover'?l('保持向前，升至门心 12 m','Continue forward, aim for 12 m'):
      key('flight')+' · '+l('现在起飞，保持向前','Lift off now and keep moving');
  }else if(i===2){
    title=l('青色门 · 门心 12 m','Cyan gate · centre 12 m');
    metric=f(cz-p.z)+' m';
    action=l('重心高差 ','CG offset ')+f(p.y-cy)+' m · '+l('保持正向穿门','Fly straight through');
  }else{
    title=l('着陆点距离','Landing range');
    metric=f(d)+' m';
    if(state.stableSeconds>0)action=l('保持停稳 ','Stay still ')+f(state.stableSeconds,2)+' / 0.50 s';
    else if(t.maneuver?.name==='land'||t.contactCount>0)action=l('触地垂速上限 ','Descent limit ')+f(route.landing.maximumTouchdownVerticalMps)+' m/s';
    else if(d<route.landing.radiusM&&horizontal<1)action=key('land')+' · '+l('进入自动着陆','Engage auto landing');
    else if(p.z>z)action=l('已越过中心，减速返回','Past centre. Slow and return');
    else if(d<12)action=l('松开前进，在绿圈内减速','Release forward and slow inside the ring');
    else action=l('飞向绿圈，提前减速','Approach the green ring and slow down');
  }
  return {index:i,title,metric,action,secondary:line+' · '+l('前速 ','Forward ')+f(v.z)+' m/s',
    supply,heading:l('上城','UPPER CITY')+' / 0'+(i+1),clock:f(state.timeS)+' / '+route.timeoutS+' s'};
}

export function createFlightReadout(hud) {
  hud.innerHTML='<div class="cf-top"><span></span><time></time></div><div class="cf-track" aria-hidden="true"><i></i><i></i><i></i><i></i></div>'+
    '<div class="cf-line"><strong aria-live="polite"></strong><b></b></div><p></p><div class="cf-speed"></div><div class="cf-supply"></div>'+
    '<footer><button type="button"></button><button type="button" data-cf-action="retry" hidden></button><button type="button" data-cf-action="return-live" hidden></button><button type="button" data-cf-action="review" hidden></button></footer>';
  const get=selector=>hud.querySelector(selector);
  const stages=[...hud.querySelectorAll('.cf-track i')];
  const put=(selector,text)=>{
    const el=get(selector);
    if(el.textContent!==text)el.textContent=text;
  };
  return function paint({state,telemetry,headline,detail,gas,lesson,practice,fromPlanner}){
    const live=state.running;
    const base=live?guidance(telemetry,state):null;
    const data=live&&lesson?lessonGuidance(lesson,telemetry,state,base):base;
    hud.dataset.phase=state.phase;
    const r=state.result;
    put('.cf-top span',data?.heading??l('上城 / 结果','UPPER CITY / RESULT'));
    put('time',data?.clock??f(state.timeS,2)+' s');
    for(const [i,el] of stages.entries())el.classList.toggle('passed',live?i<=data.index:r?.status==='completed');
    put('strong',data?.title??headline);
    put('.cf-line b',data?.metric??'');
    put('p',data?.action??detail);
    const contact=r?.summary?.firstContact;
    const measures=contact?l('触地 ','Touchdown ')+f(contact.preContactVerticalMps,2)+' m/s'+
      (Number.isFinite(r?.summary?.landingErrorM)?' · '+l('偏差 ','Error ')+f(r.summary.landingErrorM,2)+' m':''):'';
    put('.cf-speed',data?.secondary??(lesson?'':measures));
    put('.cf-supply',data?.supply??gas);
    const review=get('[data-cf-action="review"]');
    review.hidden=live||!r;
    review.textContent=l('复盘','Review');
    const exit=get('[data-cf-action="return-live"]'),retry=get('[data-cf-action="retry"]');
    exit.hidden=!practice;
    exit.textContent=fromPlanner?l('回到推演','Back to planner'):l('返回现场','Return');
    retry.hidden=!practice||live||!r;
    retry.textContent=l('再试一次','Retry');
    hud.querySelector('button').hidden=practice&&!live;
    put('button',live?l('结束挑战','End task'):l('收起','Dismiss'));
  };
}
