import {asThrust} from './identification.js';

const num=(v,precision=2)=>Number.isFinite(v)?v.toFixed(precision):'—';
const path=(x,y,values)=>values.map((v,i)=>(i?'L':'M')+num(x(i))+' '+num(y(v))).join('');

// All data points stay in the chart, including noisy and rejected trials.
// The sensor trace is solid, the fitted trace dashed, and the command
// occupies a separate lane. Cursor and keyboard select identical samples.
export function inspectionPlot(node,readout,l){
  let display=null,at=0,dragging=false;
  const resize=new ResizeObserver(()=>{if(display&&node.clientWidth)draw();});
  resize.observe(node);
  function draw(){
    const d=display,w=Math.max(245,node.clientWidth),h=Math.max(230,node.clientHeight);
    const {s,measured,predicted,error,unit,scale}=d;
    const left=w<420?43:60,right=w-10,n=measured.length,dx=(right-left)/n;
    const x=i=>left+(i+1)*dx;
    const commandY=u=>46-u*29,top=75,bottom=error?h-103:h-31;
    const high=Math.max(...measured,...predicted,0)*scale;
    const low=Math.min(...measured,...predicted,0)*scale;
    const span=Math.max(.05,high-low),y=q=>bottom-(bottom-top)*(q*scale-low)/span;
    const peak=Math.max(.001,...(error?.map(x=>Math.abs(x)*scale)??[]));
    const residualY=q=>h-53-q*scale/peak*24;
    const label=(x,y,value,anchor='end')=>`<text x="${x}" y="${y}" text-anchor="${anchor}">${value}</text>`;
    const rule=y=>`<path class="id-gridline" d="M${left} ${y}H${right}"/>`;
    const intervals=w<420?4:8;
    let chart=label(left-7,22,'100%')+label(left-7,49,'0%')+rule(17)+rule(46);
    for(let i=0;i<=intervals;i++){
      const x=left+(right-left)*i/intervals;
      chart+=`<path class="id-gridline" d="M${x} 17V${h-24}"/>`;
      chart+=label(x,h-7,num(n*s.dtS*i/intervals,1)+'s',i===intervals?'end':i?'middle':'start');
    }
    chart+=`<path class="id-command" d="M${left} ${commandY(s.commands[0])}${s.commands.map((u,i)=>'V'+num(commandY(u))+'H'+num(x(i))).join('')}"/>`;
    chart+=label(left-7,63,unit);
    for(let i=0;i<=2;i++){
      const v=low+span*i/2,yy=y(v/scale);
      chart+=rule(yy)+label(left-7,yy+4,num(v,Math.abs(v)>=100?0:1));
    }
    chart+=`<path class="id-observed" d="${path(x,y,measured)}"/>`;
    if(predicted.length)chart+=`<path class="id-model" d="${path(x,y,predicted)}"/>`;
    if(error){
      chart+=rule(h-53)+label(left-7,h-50,'Δ')+label(left-7,h-75,num(peak,peak<.1?3:1));
      chart+=`<path class="id-error" d="${path(x,residualY,error)}"/>`;
    }
    node.innerHTML=`<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${chart}
      <path class="id-pointer" d="M0 8V${h-24}"/><circle r="4" class="id-sample"/>
      ${predicted.length?'<rect width="7" height="7" class="id-estimate"/>':''}</svg>`;
    d.axes={x,y,left,dx};
    mark(at);
  }
  function mark(index){
    if(!display?.axes)return;
    const {s,scale,measured,predicted,error,unit,axes:{x,y}}=display;
    at=Math.max(0,Math.min(index,measured.length-1));
    node.querySelector('.id-pointer').setAttribute('transform','translate('+x(at)+' 0)');
    const pt=node.querySelector('.id-sample');pt.setAttribute('cx',x(at));pt.setAttribute('cy',y(measured[at]));
    const square=node.querySelector('.id-estimate');
    if(square){square.setAttribute('x',x(at)-3.5);square.setAttribute('y',y(predicted[at])-3.5);}
    const fmt=v=>num(v*scale,3)+' '+unit;
    const text=[['t',num((at+1)*s.dtS,3)+' s'],[l('指令','Input'),num(s.commands[at]*100,1)+'%'],
      [l('实测','Measured'),fmt(measured[at])],[l('预测','Predicted'),error?fmt(predicted[at]):'—'],
      [l('残差','Residual'),error?fmt(error[at]):'—']];
    readout.innerHTML=text.map(([k,v])=>`<span>${k}<b>${v}</b></span>`).join('');
    node.setAttribute('aria-valuenow',at+1);
    node.setAttribute('aria-valuetext',text.flat().join(' '));
  }
  function pick(e){
    if(!display?.axes)return;
    const {left,dx}=display.axes;
    mark(Math.round((e.clientX-node.getBoundingClientRect().left-left)/dx)-1);
  }
  node.onpointerdown=e=>{
    if(!e.isPrimary)return;
    dragging=true;node.setPointerCapture(e.pointerId);node.focus({preventScroll:true});pick(e);
  };
  node.onpointermove=e=>{if(e.isPrimary&&(dragging||e.pointerType==='mouse'))pick(e);};
  node.onlostpointercapture=()=>dragging=false;
  node.onkeydown=e=>{
    const positions={ArrowLeft:at-1,ArrowDown:at-1,ArrowRight:at+1,ArrowUp:at+1,
      Home:0,End:Infinity,PageUp:at+12,PageDown:at-12};
    if(Object.hasOwn(positions,e.key)){e.preventDefault();mark(positions[e.key]);}
  };
  return {
    show(report,role,thrust){
      const s=report[role].samples,p=report.predictions?.[role];
      const measured=thrust?asThrust(s.observed,s.initialMps,s):s.observed;
      const predicted=!p?[]:thrust?asThrust(p.predicted,p.anchor,s):p.predicted;
      const error=p?measured.map((v,i)=>v-predicted[i]):null;
      const force=thrust||s.channel==='force';
      if(display?.s!==s)at=Math.round(.34*s.commands.length);
      display={s,measured,predicted,error,scale:force ? .001 : 1,unit:force?'kN':'m/s'};
      node.setAttribute('aria-valuemax',s.observed.length);
      draw();
    },
    destroy(){display=null;resize.disconnect();}
  };
}
