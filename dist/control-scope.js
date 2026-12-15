// Display the actual sample clock. A response attached to a control
// decision is the net acceleration on its FIRST following 120 Hz step.
const traces={
  height:['重心高度','CG height','m',s=>s.heightM],
  speed:['升降速度','Climb rate','m/s',s=>s.verticalSpeedMps],
  tilt:['最大倾角','Max tilt','°',s=>Math.max(Math.abs(s.rollDeg),Math.abs(s.pitchDeg))],
  lateral:['水平偏移','Lateral error','m',s=>Math.hypot(s.x,s.z)],
  flow:['供气流量','Mass flow','kg/s',s=>s.massFlowKgS],
  sensor:['高度观测误差','Sensor error','m',d=>d.inputs.height-d.truth.heightM,true],
  raw:['原始指令','Raw command','m/s²',d=>d.raw,true],
  output:['限幅后指令','Bounded command','m/s²',d=>d.output,true],
  applied:['内环采用值','Applied command','m/s²',d=>d.actuatorRequest?.applied,true],
  response:['下一步净加速度','Next-step acceleration','m/s²',d=>d.physicalResponse?.netVerticalAccelerationMps2,true]
};
export const traceOptions=L=>Object.entries(traces).map(([id,[zh,en,unit]])=>[id,L(zh,en)+' · '+unit]);
const colors=['#b1bfd1','#f1a57f','#65edda'];
const f=(value,n=3)=>Number.isFinite(value)?value.toFixed(n):'—';

export function seriesFor(pair,channel){
  const records=[pair.baseline,pair.candidate],spec=traces[channel];
  const points=records.map(r=>(spec[4]?r.controllerIO:r.samples)
    .map(s=>[s.timeS,spec[3](s)]).filter(p=>Number.isFinite(p[1])));
  const reference=[];
  if(channel==='height'){
    // Each record retains exactly the target used for each integration.
    const longest=records[0].durationS>records[1].durationS?records[0]:records[1];
    for(const point of longest.samples)reference.push([point.timeS,point.targetHeightM]);
  }
  return {points:[reference,...points],duration:Math.max(...records.map(r=>r.durationS)),
    unit:spec[2],decisions:!!spec[4],markers:records.map(r=>r.summary.firstContact?.timeS)};
}
export function atTime(points,t){
  if(!points.length||t<points[0][0]||t>points.at(-1)[0]+1e-8)return null;
  let lo=0,hi=points.length-1;
  while(lo<hi){
    const k=Math.ceil((lo+hi)/2);
    if(points[k][0]<=t+1e-8)lo=k;
    else hi=k-1;
  }
  return points[lo];
}
function ticks(a,b){
  const span=Math.max(.001,b-a),q=10**Math.floor(Math.log10(span/4));
  const d=[1,2,2.5,5,10].find(m=>m*q>=span/4)*q;
  return {lo:Math.floor(a/d),hi:Math.max(Math.floor(a/d)+1,Math.ceil(b/d)),d};
}
export function createScope(root,L){
  const canvas=root.querySelector('canvas'),ctx=canvas.getContext('2d'),
    slider=root.querySelector('input'),outputs=[...root.querySelectorAll('output')];
  let source=null,time=0,left=0,width=0;
  function draw(){
    if(!source||!ctx)return;
    const {points,duration,unit,markers}=source;
    const sw=canvas.clientWidth,sh=canvas.clientHeight;
    if(sw<1||sh<1)return;
    const dpr=Math.min(devicePixelRatio||1,2);
    const pw=Math.round(sw*dpr),ph=Math.round(sh*dpr);
    if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,sw,sh);
    const values=points.flatMap(ps=>ps.map(p=>p[1]));
    const {lo,hi,d}=ticks(Math.min(0,...values),Math.max(0,...values));
    const top=24,bottom=sh-25;
    const tickLabel=n=>{
      if(n===0)return '0';
      if(Math.abs(n)>9999||Math.abs(n)<.001)return n.toExponential(1);
      return String(+n.toPrecision(5));
    };
    ctx.font='11px Consolas, monospace';
    left=Math.max(32,...[lo*d,hi*d,d].map(v=>ctx.measureText(tickLabel(v)).width+11));
    width=sw-left-14;
    const end=Math.max(duration,.05);
    const x=t=>left+width*t/end,y=v=>top+(hi-v/d)*(bottom-top)/(hi-lo);
    const line=(x1,y1,x2,y2,c,size=1)=>{
      ctx.strokeStyle=c;ctx.lineWidth=size;
      ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    };
    ctx.fillStyle='#65edda08';
    if(end>2)ctx.fillRect(x(2),top,x(Math.min(6,end))-x(2),bottom-top);
    ctx.fillStyle='#91a8bb';ctx.textAlign='right';
    for(let n=lo;n<=hi;n++){
      line(left,y(n*d),sw-14,y(n*d),n===0?'#456174':'#24374a');
      ctx.fillText(tickLabel(n*d),left-9,y(n*d)+4);
    }
    const dx=ticks(0,end*(width<340?1.6:.76)).d;
    ctx.textAlign='center';
    for(let n=0;n<=end+1e-8;n+=dx){
      line(x(n),top,x(n),bottom,'#5778903b');
      ctx.fillText(tickLabel(n)+'s',x(n),bottom+17);
    }
    ctx.textAlign='left';ctx.fillText(unit,0,13);
    if(end>2&&width>235){
      const label=L('2–6 s  抗扰统计','2–6 s  Disturbance');
      ctx.fillText(label,Math.min(x(2)+3,sw-ctx.measureText(label).width-4),13);
    }
    for(const [i,t] of markers.entries()){
      if(!Number.isFinite(t))continue;
      ctx.setLineDash([2,4]);
      line(x(t),top,x(t),bottom,colors[i+1]+'9f');
      ctx.setLineDash([]);
      ctx.fillStyle=colors[i+1];ctx.textAlign=i===0?'right':'left';
      ctx.fillText(i===0?'A':'B',x(t)+(i===0?-3:3),i===0?13:22);
    }
    for(const [i,ps] of points.entries()){
      if(!ps.length)continue;
      ctx.strokeStyle=colors[i];ctx.lineWidth=[1.2,1.9,2.15][i];ctx.lineJoin='round';
      ctx.setLineDash(i===0?[5,5]:i===1?[7,2]:[]);
      ctx.beginPath();
      for(const [j,p] of ps.entries()){
        if(j===0)ctx.moveTo(x(p[0]),y(p[1]));
        else{
          if(source.decisions)ctx.lineTo(x(p[0]),y(ps[j-1][1]));
          ctx.lineTo(x(p[0]),y(p[1]));
        }
      }
      ctx.stroke();ctx.setLineDash([]);
    }
    line(x(time),top,x(time),bottom,'#ecf6ff8f');
    outputs[0].textContent=f(time)+' s';
    for(const [i,ps] of points.entries()){
      const point=atTime(ps,time);
      const output=outputs[i+1];
      output.closest('span').hidden=i===0&&!ps.length;
      output.textContent=point?f(point[1])+' '+unit:'—';
      output.title=point?f(point[0])+' s':'';
      if(!point)continue;
      ctx.fillStyle=colors[i];ctx.strokeStyle='#0a1420';ctx.lineWidth=1.2;
      ctx.beginPath();ctx.arc(x(point[0]),y(point[1]),3.65,0,Math.PI*2);ctx.fill();ctx.stroke();
    }
  }
  function seek(value){
    if(!source)return;
    time=Math.min(source.duration,Math.max(0,Math.round(value*120)/120));
    slider.value=Math.round(time*120);
    slider.setAttribute('aria-valuetext',f(time)+' s');
    draw();
  }
  canvas.onpointermove=e=>{
    if(!source||width<=0||e.pointerType==='touch'&&!e.buttons)return;
    seek((e.offsetX-left)/width*source.duration);
  };
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove(e);
  };
  slider.oninput=()=>seek(+slider.value/120);
  const resize=new ResizeObserver(draw);
  resize.observe(canvas);
  return {
    update(pair,channel,reset=true){
      source=pair?seriesFor(pair,channel):null;
      if(!source)return;
      slider.max=Math.round(source.duration*120);
      seek(reset?Math.min(source.duration*.55,2.5):time);
    },dispose(){resize.disconnect();}
  };
}
