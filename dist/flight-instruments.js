import {getLanguage} from './i18n.js';
import {actionKeyLabel} from './semantic-input.js';

const number=(v,n=1)=>Number.isFinite(v)?(Math.abs(v)<.5*10**-n?0:v).toFixed(n):'—';
function write($,id,value){
  const el=$(id);
  if(el.textContent!==value)el.textContent=value;
}
export function updateMotionReadouts($,{speedKmh,worldHeightM,climbMps,decimals=0}){
  write($,'hud-speed',number(speedKmh,decimals));
  write($,'hud-height',number(worldHeightM));
  write($,'hud-vertical',(climbMps>=.05?'+':'')+number(climbMps));
}

// Screen-facing values are projections of a single telemetry sample. Sampling
// the collision envelope and estimating a vertical landing are separate jobs.
export function updateFlightInstruments(data, clearance, $, instruments=null) {
  const en=getLanguage()==='en';
  const L=(zh,english)=>en?english:zh;
  const put=(id,value)=>write($,id,value);
  const state=data.holdActive?'POSE HOLD':data.stabilizationActive?'AIR STABILIZE':data.mode==='hover'?'FLIGHT ASSIST':data.mode==='manual'?'DIRECT THRUST':data.forwardSpeedKmh<-.5?'REVERSE':'DRIVE';
  updateMotionReadouts($,instruments??{
    speedKmh:Math.hypot(data.velocity.x,data.velocity.z)*3.6,worldHeightM:data.heightWorld,climbMps:data.verticalSpeed
  });
  put('hud-mode',state);
  put('hud-height-label',L('重心高度','World CG'));
  put('hud-vertical-label',L('垂直速度','Climb'));
  const ground=clearance.distances.down?.distanceM,top=clearance.distances.up?.distanceM;
  const side=Object.entries(clearance.distances).filter(([k])=>!['up','down'].includes(k)).map(([,v])=>v.distanceM).filter(Number.isFinite);
  const gap=v=>Number.isFinite(v)?number(v,2)+' m':'—';
  const close=side.length>0&&Math.min(...side)<2;
  const alert=(Number.isFinite(top)&&top<1.5)||(close&&Math.min(...side)<.75);
  const field=$('hud-clearance');
  put('hud-clearance',L('净空估计','Gap est.')+'   ↑ '+gap(top)+'   ↓ '+gap(ground)+(close?'   ↔ '+gap(Math.min(...side)):''));
  field.dataset.alert=String(alert);
  field.title=L('上方与轮下均为物理包络采样，— 表示 8 m 内未采到。可能漏过细小障碍。车壳下方 ','Sampled above and below the whole car. — means no hit within 8 m. Small obstacles may be missed. Hull below ')+gap(clearance.hullDistances?.down?.distanceM);
  // Keep the complete sample accessible for capture and diagnostics.
  const serialized=JSON.stringify(clearance);
  if(field.dataset.estimate!==serialized)field.dataset.estimate=serialized;
  const ext=data.supplyMode==='bench',soc=data.energyAccounting?.soc;
  const bar=(id,v)=>{
    const el=$(id);
    el.style.transform='scaleX('+(Number.isFinite(v)?Math.max(0,Math.min(1,v)):0)+')';
    el.parentElement.parentElement.dataset.low=String(v<.15);
  };
  const air=data.usableGasFraction??data.gasFraction;
  put('hud-air-label',ext?L('外供气','Supply'):data.trappedGasKg>0?L('可供气','Usable'):L('储气','Tank'));
  put('hud-gas',ext?'∞':number(air*100,0)+'%');
  bar('hud-air-fill',ext?1:air);
  const budget=data.energyAccounting?.initialEnergyJ,remaining=data.energyAccounting?.remainingJ;
  const limited=Number.isFinite(budget)&&budget<3.6e6;
  put('hud-power-label',limited?L('余电 Wh','Left Wh'):L('电量','Battery'));
  put('hud-soc',limited?number(remaining/3600,1):number(soc*100,0)+'%');
  bar('hud-soc-fill',limited?remaining/Math.max(1,budget):soc);
  const estimate=$('hud-endurance');
  estimate.hidden=ext;
  if(!ext)put('hud-endurance',L('当前静悬估算 ','Static hover est. ')+number(data.hoverSecondsEstimate)+' s');
  put('touch-mode',data.mode==='hover'?L('驾驶','Drive'):L('飞行','Fly'));
  $('hud-map').title=L('导航与挑战','Navigation and challenges')+' · M';
  $('hud-map').setAttribute('aria-label',$('hud-map').title);
  put('touch-land',L('着陆','Land'));
  put('hud-land-hint',data.mode==='hover'?actionKeyLabel('land')+' '+L('自动着陆','auto land'):'');
}
