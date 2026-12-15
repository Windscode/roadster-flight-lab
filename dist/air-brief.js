import {getLanguage} from './i18n.js';
import {chartColors} from './air-chart.js';
import {AIR_FLIGHT_LIMIT_S} from './air-pilot.js';

export const L=(zh,en)=>getLanguage()==='en'?en:zh;
export const f=(v,n=2)=>Number.isFinite(v)?v.toFixed(n):'—';
export const caption=k=>L(...names[k]);
export const paint=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
const names={
  free:['不限门','Open'],hop:['短跳','Hop'],staged:['分段','Staged'],baseline:['无超前','No lead'],lead:['超前','Lead'],
  flight:['预演','Preview'],finite:['车载','Tank'],guided:['制导','Guided'],vertical:['垂降','Vertical'],
  live:['实飞','Live'],lift:['垂直起飞','Takeoff'],transit:['巡航','Cruise'],land:['进近','Approach'],
  stop:['停稳','Stopping']
};
const reasons={
  arrived:['四轮停稳','Landed'],
  'gate-ceiling':['限高过低，无法留出穿门余量。请提高限高。','Raise the ceiling to clear the selected gates.'],
  'gate-list':['最多选三座不同的塔门。','Choose up to three distinct gates.'],
  'gate-blocked':['穿门航段的留量不足，检查目标或减小留量。','The crossing segment is obstructed. Check targets or margin.'],
  'gate-hop':['同面短跳不经过塔门。','Deck hops do not take checkpoints.'],
  'gate-reversed':['穿门时折返','Reversed in gate'],
  'gate-margin':['越出穿门净空','Left passage'],
  'gate-missed':['未完整穿门','Gate missed'],
  'moving-traffic':['车流场景有移动障碍。回到无车流的城市起点再规划。','Select a city start without moving traffic.'],
  'requires-city':['请先进入城市。','Enter the city to plan.'],
  'unsupported-mode':['请关闭吸附并切回地面驾驶。','Switch off suction and return to drive mode.'],
  moving:['制动停稳，再打开地图。','Brake to a stop, then reopen the map.'],
  'short-deck':['短跳需在同一水平支撑面，距离大于 6 m 且不超过 24 m。','Hop on one flat deck over 6 to 24 m.'],
  'short-blocked':['短跳净空不足。可改用分段飞行。','Hop obstructed. Try a staged flight.'],
  'no-takeoff':['未能离地','Failed to lift'],
  'no-support':['起点需四轮接地，且下方为水平地面。','Rest all four wheels on a flat surface.'],
  'departure-blocked':['起点上方或四周净空不足。请驶至开阔处。','Departure obstructed. Drive into an open area.'],
  'goal-blocked':['目标缺少水平支撑或垂直净空。试试邻近屋面或站点。','No flat deck or clear descent. Try a nearby roof or a station.'],
  'out-of-bounds':['坐标范围为 ±605 m。','Enter coordinates within ±605 m.'],
  'same-site':['目标与起点至少相距 6 m。','Choose a target over 6 m away.'],
  ceiling:['起降所需高度超过限高。请调高限高。','Increase the altitude limit to clear the takeoff and landing columns.'],
  obstructed:['起降位置受阻。','Obstructed approach.'],
  'search-budget':['已到搜索上限。请尝试更近的目标。','Search limit reached. Try a shorter route.'],
  'no-corridor':['在当前网格和限高内未找到通路。','No corridor found on this grid under this ceiling.'],
  'low-lift':['平衡推力不足','Lift below weight'],
  'attitude':['倾角超过 8°','Tilt over 8°'],
  'hard-landing':['接地过重','Hard landing'],
  'landing-timeout':['未及时停稳','Landing timeout'],
  'missed-pad':['偏出着陆区','Missed pad'],
  'tracking-timeout':['未准时到达航点','Waypoint timeout'],
  'unplanned-contact':['途中接地','Early contact'],
  'obstacle-contact':['触碰障碍','Collision'],
  'battery-empty':['电量耗尽','Battery empty'],
  'ceiling-breach':['超过限高','Ceiling exceeded'],
  'proximity':['进入障碍保护区','Clearance lost'],
  'invalid-state':['请先结束当前任务、试验或重放。','Finish the active mission, experiment or replay first.'],
  'no-recorder':['记录器未就绪。','Recorder unavailable.'],
  timeout:[`超出 ${AIR_FLIGHT_LIMIT_S} 秒`,`Over ${AIR_FLIGHT_LIMIT_S} s`],
  'solver-fault':['求解器中断','Solver fault'],
  'manual-takeover':['驾驶员接管','Manual override'],
  'pilot-ended':['提前停止','Stopped early'],
  stale:['车辆已变化。请从当前状态重新预演。','The car has changed. Preview again from the current state.'],
  preparation:['试验路段有独立初态。请先返回原场景。','Return to the original scene from the road trial.'],
  paused:['暂停后才可预演。','Pause to preview.'],
  worker:['预演线程启动失败。请通过本地服务或在线版打开。','Worker unavailable. Use the local server or the published site.'],
  'not-ready':['选择目的地，预演耗气与着陆，再从此处起飞。','Pick a destination and preview consumption and landing before takeoff.']
};
export function message(k){return reasons[k]?L(...reasons[k]):L('任务已中断','Flight interrupted')+' · '+k;}
function add(node,kind,text){
  const el=node.ownerDocument.createElement(kind);node.append(el);
  if(text!==undefined)el.textContent=text;
  return el;
}
export function tableOfRuns(node,runs){
  node.replaceChildren();
  const rows=Object.entries(runs);
  if(!rows.length)return;
  const table=add(node,'table'),head=table.createTHead().insertRow(),body=table.createTBody();
  add(head,'th',L('固定步长 120 Hz','Fixed 120 Hz'));
  for(const [key] of rows){
    const el=add(head,'th',caption(key));el.scope='col';el.style.color=chartColors[key];
  }
  const lines=[
    [L('结果','Result'),r=>message(r.reason)],
    [L('时间 s','Time s'),r=>f(r.elapsedS)],
    [L('航程 m','Travel m'),r=>f(r.travelM,1)],
    ...(rows.some(([,run])=>run.report.gates)?[
      [L('完整穿门','Gates'),r=>r.gates?String(r.gates.length):'—'],
      [L('最小余隙 m','Min gap m'),r=>r.gates?.length?f(Math.min(...r.gates.map(g=>g.minMarginM)),3):'—'],
      [L('最大过门偏差 m','Max miss m'),r=>r.gates?.length?f(Math.max(...r.gates.map(g=>g.center.offsetM)),3):'—']
    ]:[]),
    [L('落点偏差 m','Pad error m'),r=>r.touchdown?f(r.touchdown.errorM,3):'—'],
    [L('接地速度 m/s','Touch m/s'),r=>f(r.touchdown?.normalMps,3)],
    [L('最大轨差 m','Max offset m'),r=>f(r.peakTrackM,3)],
    [L('最大倾角 °','Max tilt °'),r=>f(r.peakTiltDeg)],
    [L('限位冲量 N·s','Bump N·s'),r=>f(r.bumpImpulseNs,1)],
    [L('外供 kg','External kg'),r=>f(r.externalKg,1)],
    [L('车载消耗 kg','Onboard kg'),r=>f(r.gasKg,1)],
    [L('末压 bar','End bar'),r=>f(r.pressureBar,1)],
    [L('罐内余气 kg','Tank left kg'),r=>f(r.tankKg,1)],
    [L('可用余气 kg','Usable left kg'),r=>f(r.remainingKg,1)],
    [L('腾空时间 s','In air s'),r=>f(r.airborneS)],
    [L('净用电 Wh','Net Wh'),r=>f(r.electricityWh)]
  ];
  for(const [i,[label,value]] of lines.entries()){
    const row=body.insertRow();add(row,'th',label).scope='row';
    for(const [key,{report}] of rows){
      const cell=add(row,'td',value(report));
      if(!i)cell.style.color=report.completed?chartColors[key]:'#ffae8a';
    }
  }
}

export function plotLanding(canvas,runs){
  const rows=Object.entries(runs).filter(([,r])=>r.report.touchdown);
  canvas.hidden=!rows.length;
  if(canvas.hidden)return;
  const {width,height}=canvas.getBoundingClientRect();
  if(Math.min(width,height)<10)return;
  const d=Math.min(2,devicePixelRatio||1);
  canvas.width=Math.round(width*d);canvas.height=Math.round(height*d);
  const g=canvas.getContext('2d');g.scale(d,d);
  g.fillStyle='#0c1e2a';g.fillRect(0,0,width,height);
  const cx=width*.5,cy=height*.5;
  const max=Math.max(...rows.map(([,r])=>r.report.touchdown.errorM));
  const range=[.02,.05,.1,.25,.5,1.5].find(r=>max<=r*.90)??Math.max(1.5,max*1.1);
  const outer=Math.min(range,1.5);
  const scale=Math.min(width,height)*.43/range;
  const ring=(x,y,r,style,fill=false)=>{
    g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.strokeStyle=g.fillStyle=style;
    fill?g.fill():g.stroke();
  };
  ring(cx,cy,scale*outer,'#163541',true);
  for(const r of [outer/3,outer*2/3,outer])ring(cx,cy,scale*r,r===outer?'#7c9ea9':'#2f5968');
  g.fillStyle='#587d91';g.fillRect(cx,cy-range*scale,1,2*range*scale);g.fillRect(cx-range*scale,cy,2*range*scale,1);
  g.font='12px system-ui,sans-serif';g.fillStyle='#c1dae6';
  g.fillText(L('接地','Touch'),10,18);
  g.fillText(outer<1.5?L('放大 · ','Zoom · ')+'r '+Math.round(1000*outer)+' mm':'r 1.5 m',10,height-10);
  g.textAlign='right';
  rows.forEach(([key,run],i)=>{
    const {ground}=run.plan.goal,p=run.report.touchdown.position;
    const x=cx-(p.x-ground.x)*scale,y=cy-(p.z-ground.z)*scale;
    ring(x,y,key==='live'?7:4,chartColors[key],key!=='live');
    g.fillStyle=chartColors[key];g.fillText(caption(key),width-9,18+i*17);
  });
}
