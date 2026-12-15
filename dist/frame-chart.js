import {getLanguage} from './i18n.js';
import {FRAME_HZ} from './frame-protocol.js';
import {OPTICAL_STRIDE} from './airframe-observer.js';

const L=(zh,en)=>getLanguage()==='zh'?zh:en;
const cyan='#73e1eb',orange='#ff8952';
export const valueOf=(t,key)=>key==='altitude'?t.position.y:
  key==='consumption'?t.onboardGasConsumedKg+t.externalGasSuppliedKg:t[key];

// A pose packet is held, never interpolated backwards into the latency
// window. Keep the off-grid delivery instants in the optical height trace.
// Fix age is known at every 120 Hz tick, even between the saved poses.
function heldTrace(record){
  const rows=record.samples,delay=record.program.sensors.delaySteps;
  const curve=[[0,0]];
  let step=0,value=0;
  for(const {sensing:s} of rows){
    if(s.fixStep===step)continue;
    step=s.fixStep;
    const time=(step+delay)/FRAME_HZ;
    curve.push([time,value]);value=s.optical.position.y;curve.push([time,value]);
  }
  curve.push([record.summary.durationS,value]);
  return curve;
}
function ageTrace(record){
  const curve=[],fixes=record.sensorLog.optical;
  let index=0,at=0;
  for(let step=0;step<=record.summary.steps;step++){
    if(fixes[index]?.[1]===step)at=fixes[index++][0];
    curve.push([step/FRAME_HZ,(step-at)*1000/FRAME_HZ]);
  }
  return curve;
}

function traces(a,b,key){
  if(!key.startsWith('sense-')){
    const y=t=>valueOf(t,key);
    return [a&&{label:'A',rows:a.samples,colour:cyan,y,dash:'6 3',reference:true},
      {label:'B',rows:b.samples,colour:orange,y}].filter(Boolean);
  }
  const rows=b.samples;
  if(key==='sense-age')return [{label:L('时龄','Age'),rows,colour:cyan,curve:ageTrace(b),y:t=>1000*t.sensing.ageSteps/FRAME_HZ}];
  const field={'sense-position':'positionM','sense-angle':'angleDeg','sense-velocity':'velocityMps'}[key];
  const channel=id=>t=>field?t.sensing.errors[id][field]:t.sensing[id].position.y;
  return [
    !field&&{label:L('真值','True'),colour:'#fff',rows,y:t=>t.position.y,dash:'2 3'},
    {label:L('融合','Fused'),colour:cyan,rows,y:channel('fusion')},
    {label:L('光学','Held'),colour:orange,rows,y:channel('optical'),dash:'6 3',curve:!field&&heldTrace(b)}
  ].filter(Boolean);
}

// The shaded interval runs from the first missing arrival up to the
// first possible delivery after the outage. In-flight packets can arrive
// during an exposure blackout, so the two intervals differ.
function missingArrivals(record){
  const s=record.program.sensors,gap=s?.blackout;
  if(!gap)return null;
  const delivery=step=>(Math.max(1,Math.ceil(step/OPTICAL_STRIDE))*OPTICAL_STRIDE+s.delaySteps)/FRAME_HZ;
  const from=delivery(gap.startStep),to=Math.min(record.summary.durationS,delivery(gap.startStep+gap.durationSteps));
  return to>from?[from,to]:null;
}

export function plot(svg,a,b,key){
  const width=svg.clientWidth||520,height=svg.clientHeight||120;
  const sensor=key.startsWith('sense-'),series=traces(a,b,key);
  for(const s of series)if(!s.curve)s.curve=s.rows.map(t=>[t.simTime,s.y(t)]);
  const values=series.flatMap(s=>s.curve.map(p=>p[1]));
  const low=Math.min(...values),high=Math.max(...values);
  const scale=Math.max(1e-5,high-low);
  const duration=Math.max(sensor?0:a?.summary.durationS??0,b.summary.durationS,.001);
  const left=width<400?47:54,top=18;
  const w=width-left-12,h=Math.max(1,height-top-16);
  const X=s=>left+w*s/duration,Y=y=>top+h*(1-(y-low)/scale);
  const path=s=>`<polyline fill="none" stroke="${s.colour}" stroke-width="1.8" stroke-dasharray="${s.dash??'none'}"
    points="${s.curve.map(([t,y])=>X(t).toFixed(2)+','+Y(y).toFixed(2)).join(' ')}"/>`;
  const label=n=>scale<.001?n.toExponential(1):n.toFixed(scale<1?3:scale<100?2:0);
  const ticks=width<400?2:4;
  const grid=Array.from({length:ticks+1},(_,k)=>duration*k/ticks).map((s,i)=>`<path d="M${X(s)} ${top}v${h}" stroke="#2b3e50"/>
    <text x="${X(s)}" y="${height-3}" text-anchor="${i===ticks?'end':'middle'}">${s.toFixed(1)} s</text>`).join('');
  const gap=sensor&&missingArrivals(b);
  const shade=gap?`<rect data-gap x="${X(gap[0])}" y="${top}" width="${X(gap[1])-X(gap[0])}" height="${h}" fill="#d5965d" opacity=".18"/>`:'';
  svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
  svg.innerHTML=`${grid}${shade}<path stroke="#415267" d="M${left} ${top}h${w}M${left} ${top+h}h${w}"/>
    <text x="0" y="${top+4}">${label(low+scale)}</text><text x="0" y="${top+h}">${label(low)}</text>
    ${series.map(path).join('')}
    <line id="cursor" y1="${top-3}" y2="${top+h}" stroke="#ebf4ff" opacity=".8"/>
    <text x="${left}" y="11" id="trace-values">${series.map(s=>`<tspan fill="${s.colour}"></tspan>`).join('')}</text>`;
  const line=svg.querySelector('#cursor'),captions=svg.querySelectorAll('#trace-values tspan');
  return {seek:x=>Math.round(Math.min(1,Math.max(0,(x-left)/w))*duration*FRAME_HZ),
    render(current,reference){
      line.setAttribute('x1',X((current??reference).simTime));
      line.setAttribute('x2',line.getAttribute('x1'));
      let first=true;
      series.forEach((s,i)=>{
        const t=s.reference?reference:current;
        captions[i].textContent=t?(first?'':'   /   ')+s.label+' '+label(s.y(t)):'';
        if(t)first=false;
      });
    }};
}
