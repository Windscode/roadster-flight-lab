import {f,L,$} from './range-config.js';
import {targetAt} from './range-program.js';
import {DEFAULT_PARAMS} from './physics.js';

const names=['A','B'],colors=['#68ebd6','#ff9a5f'];
export const hz=120;
export const signedStep=t=>Math.round(t.time*hz);
export function at(track,step){
  const frames=track.frames;
  return frames[step-signedStep(frames[0])];
}
export function bounds(tracks){
  return {start:Math.min(...tracks.map(t=>signedStep(t.frames[0]))),end:Math.max(...tracks.map(t=>signedStep(t.frames.at(-1))))};
}

const metrics=()=>({
  height:[L('原点高度','Origin height'),'m',t=>t.position.y],
  vertical:[L('垂直速度','Vertical speed'),'m/s',t=>t.velocity.y],
  error:[L('跟踪偏差','Tracking error'),'m',t=>t.error],
  tilt:[L('倾角','Tilt'),'°',t=>t.tilt],
  speed:[L('水平速度','Ground speed'),'m/s',t=>Math.hypot(t.velocity.x,t.velocity.z)],
  lateral:[L('横向 X','Lateral X'),'m',t=>t.position.x],
  forward:[L('纵向 Z','Travel Z'),'m',t=>t.position.z],
  estimation:[L('估计误差','Position estimate error'),'m',t=>t.positionEstimateErrorM],
  pressure:[L('绝对压力','Pressure'),'bar',t=>t.pressure],
  used:[L('累计供气','Gas used'),'kg',t=>t.air],
  flow:[L('质量流率','Mass flow'),'kg/s',t=>t.flow],
  residual:[L('合力残差','Force residual'),'kN',t=>t.residual/1000],
  torque:[L('力矩残差','Torque residual'),'kN·m',t=>t.torqueResidual/1000],
  mass:[L('总质量','Total mass'),'kg',t=>t.mass],
  load:[L('支脚合力','Total normal load'),'kN',t=>t.load/1000],
  stroke:[L('最大压缩','Max stroke'),'mm',t=>1000*Math.max(...t.legs.map(l=>l.compressionM))],
  clearance:[L('部件净空','Body clearance'),'m',t=>t.clearance],
  elastic:[L('弹簧储能','Spring energy'),'kJ',t=>t.elastic/1000],
  damping:[L('阻尼耗散','Damping loss'),'kJ',t=>t.damping/1000],
  sliding:[L('滑动耗散','Sliding loss'),'kJ',t=>t.sliding/1000],
  ...Object.fromEntries(['FR','FL','RR','RL'].flatMap((id,i)=>[
    ['leg'+i,[id+' '+L('载荷','load'),'kN',t=>t.legs[i].normalN/1000]],
    ['deflection'+i,[id+' '+L('压缩','travel'),'mm',t=>t.legs[i].compressionM*1000]]
  ]))
});

function heightPlan(p){
  const frames=[],drop=p.control==='drop',manual=p.control==='manual';
  const period=drop?Math.max(.1,Math.sqrt(2*p.height/DEFAULT_PARAMS.gravity)):manual?5:p.duration;
  const start=drop?0:-120;
  for(let step=start;step<=Math.ceil(period*hz);step++){
    const time=step/hz;
    const y=drop?Math.max(1,1+p.height-.5*DEFAULT_PARAMS.gravity*time*time):manual?1+p.height:targetAt(p,time).position.y;
    frames.push({time,position:{y}});
  }
  return {frames,label:drop?L('解析自由落体 · 水平姿态','Level free fall'):manual?L('初始抬升目标','Initial height request'):L('计划高度','Planned height')};
}

export function createChart(seekTo){
  const canvas=$('plot'),g=canvas.getContext('2d'),seek=$('seek'),channel=$('channel');
  let lastPlan=null,start=0,end=0,source=[];
  let choices=metrics();
  seek.oninput=()=>seekTo(+seek.value);
  function selectMetric(tracks,preview){
    const previous=channel.value;
    choices=metrics();
    if(!tracks.some(t=>t.record?.program.sensors??t.trial?.plan.sensors))delete choices.estimation;
    const nozzles=new Set(tracks.flatMap(t=>(t.record?.design??t.trial?.design).nozzles.map(n=>n.id)));
    for(const id of nozzles)choices['jet-'+id]=[id,'N',t=>t.nozzles.find(n=>n.id===id)?.forceN];
    channel.replaceChildren(...Object.entries(choices).map(([k,[label,unit]])=>new Option(label+' · '+unit,k)));
    channel.value=!preview&&Object.hasOwn(choices,previous)?previous:'height';
    channel.disabled=preview;
  }
  function bind(tracks,program=null){
    lastPlan=program?heightPlan(program):null;
    source=lastPlan?[lastPlan]:tracks;
    selectMetric(tracks,!!lastPlan);
  }
  function axes(live){
    ({start,end}=bounds(source));
    if(live){
      const p=source[0].trial.plan;
      const t=p.control==='manual'?10:p.duration;
      end=Math.max(Math.ceil(t*hz),Math.ceil(end/(hz*2))*hz*2);
    }
    if(end===start)end=start+1;
    seek.min=String(start);seek.max=String(end);
    seek.disabled=live||!!lastPlan;
  }
  function draw(step,live=false){
    if(!source.length)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w<100||h<22)return;
    axes(live);seek.value=String(step);
    const d=Math.min(2,devicePixelRatio||1);
    if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
      canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
    }
    g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
    const [name,unit,measure]=choices[channel.value]||choices.height;
    const traces=source.map((t,i)=>({color:lastPlan?'#b5cddd':colors[i],name:lastPlan?.label??names[i],
      k:signedStep(t.frames[0]),values:t.frames.map(measure)}));
    let lo=Infinity,hi=-Infinity;
    for(const t of traces)for(const v of t.values)if(Number.isFinite(v)){lo=Math.min(v,lo);hi=Math.max(hi,v);}
    const empty=!Number.isFinite(lo);
    if(empty){lo=0;hi=1;}
    if(hi-lo<1e-6){hi+=.5;lo-=.5;}
    else if(lo>=0&&lo<(hi-lo)*2)lo=0;
    const span=hi-lo,top=18,bottom=h-18,left=45,right=w-8;
    const X=k=>left+(right-left)*(k-start)/(end-start);
    const Y=v=>bottom-(bottom-top)*(v-lo)/span;
    g.font='11px Consolas,monospace';g.textBaseline='middle';g.lineWidth=1;
    const decimals=span>20?0:span>2?1:span>.08?2:3;
    const divisions=h>110?4:2;
    for(let i=0;i<=divisions;i++){
      const value=lo+i*span/divisions,y=Y(value);
      g.strokeStyle='#2b3946';g.beginPath();g.moveTo(left,y);g.lineTo(right,y);g.stroke();
      g.textAlign='right';g.fillStyle='#8fa4b7';g.fillText(f(value,decimals),left-8,y,41);
    }
    const interval=[.1,.2,.5,1,2,5,10,20].find(t=>t*hz>=(end-start)*68/(right-left))||20;
    g.textAlign='center';
    for(let k=Math.ceil(start/(interval*hz))*interval*hz;k<=end;k+=interval*hz){
      const x=X(k);
      g.fillStyle='#91a6bc';g.fillText(f(k/hz,interval<1?1:0)+'s',Math.min(w-14,x),h-6);
      g.fillStyle=k===0?'#657889':'#24303b';g.fillRect(x,top,1,bottom-top);
    }
    for(const t of traces){
      g.setLineDash(lastPlan?[6,3]:[]);g.strokeStyle=t.color;g.lineWidth=1.7;
      g.beginPath();let down=false;
      for(let j=0;j<t.values.length;j++){
        const v=t.values[j];
        if(!Number.isFinite(v)){down=false;continue;}
        if(down)g.lineTo(X(j+t.k),Y(v));else g.moveTo(X(j+t.k),Y(v));
        down=true;
      }
      g.stroke();g.setLineDash([]);
    }
    if(!lastPlan){
      g.fillStyle='#ffffffab';g.fillRect(X(step),top-5,1,bottom-top+10);
      for(const t of traces){
        const v=t.values[step-t.k];if(!Number.isFinite(v))continue;
        g.beginPath();g.arc(X(step),Y(v),3.1,0,Math.PI*2);g.fillStyle=t.color;g.fill();
      }
    }
    g.textAlign='left';let x=left;
    for(const t of traces){
      const v=t.values[step-t.k];
      g.fillStyle=t.color;
      const label=t.name+(lastPlan?'  /  m':'  '+(empty?'—':f(v,Math.max(2,decimals)))+' '+unit);
      g.fillText(label,x,7);x+=g.measureText(label).width+22;
    }
    const selected=at(source[0],step);
    if(!lastPlan&&selected&&selected.time!==undefined&&w>=335){
      g.fillStyle='#c6d7e2';g.textAlign='right';g.fillText(f(step/hz,3)+' s',right,7);
    }
  }
  return {draw,bind};
}
