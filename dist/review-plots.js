import {HUES,METRICS,HZ,f,traceBounds} from './review-tape.js';

function context(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight,r=Math.min(2,devicePixelRatio||1);
  if(!w||!h)return null;
  const width=Math.round(w*r),height=Math.round(h*r);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const g=canvas.getContext('2d');
  g.setTransform(width/w,0,0,height/h,0,0);g.clearRect(0,0,w,h);
  g.font='11px Consolas, monospace';g.lineJoin='round';g.lineCap='round';
  return {g,w,h};
}

const left=52,right=18;
export function chartStep(canvas,clientX,lo,hi){
  const rect=canvas.getBoundingClientRect();
  const u=(clientX-rect.left-left)/Math.max(1,rect.width-left-right);
  return Math.round(lo+Math.max(0,Math.min(1,u))*(hi-lo));
}
export const chartCursor=(width,k,lo,hi)=>left+(width-left-right)*(k-lo)/Math.max(1,hi-lo);

// Retain extrema and their order for each pixel. Never bridge an unavailable
// reading (e.g. slip without wheel support), an angle wrap or a reset.
export function traceSegments(tape,key,start,end,width){
  const data=tape.c[key],out=[];
  const stride=Math.max(1,Math.ceil((end-start+1)/width));
  const wrapped=['roll','yaw','pitch'].includes(key);
  let begin=-1,low=-1,high=-1,last=-1,pen=false;
  const emit=()=>{
    if(begin===-1)return;
    out.push([begin,data[begin],!pen]);pen=true;
    if(last!==begin){
      const first=low<high?low:high,second=low<high?high:low;
      if(first>begin&&first<last)out.push([first,data[first],false]);
      if(second>begin&&second<last&&second!==first)out.push([second,data[second],false]);
      out.push([last,data[last],false]);
    }
    begin=-1;
  };
  for(let s=Math.max(0,start);s<=Math.min(tape.steps,end);s++){
    const y=data[s];
    if(!Number.isFinite(y)||tape.breaks[s]||wrapped&&s>0&&Math.abs(y-data[s-1])>180){
      emit();pen=false;
      if(!Number.isFinite(y))continue;
    }
    if(begin!==-1&&s-begin>=stride)emit();
    if(begin===-1)begin=low=high=s;
    if(data[low]>y)low=s;if(data[high]<y)high=s;last=s;
  }
  emit();return out;
}
export function chart(canvas,tapes,clock,key,range,summary){
  const work=context(canvas);if(!work)return;
  const {g,w,h}=work,[lo,hi]=range;
  let a=Math.min(...summary.tr.map(row=>row.min??Infinity)),b=Math.max(...summary.tr.map(row=>row.max??-Infinity));
  if(!Number.isFinite(a))return;
  const minSpan=2*10**(-METRICS[key].digits);
  if(b-a<minSpan){const center=(a+b)/2;a=center-minSpan/2;b=center+minSpan/2;}
  const y=value=>h-24-(h-34)*(value-a)/(b-a),x=k=>chartCursor(w,k,lo,hi);
  const cells=w>560?6:w>355?4:3,digits=hi-lo<5*HZ?2:1;
  const axis=val=>Math.abs(val)>9999?val.toExponential(1):val.toFixed(Math.min(METRICS[key].digits,b-a<.1?3:b-a<10?2:b-a<50?1:0));
  g.strokeStyle='#293b4c';g.lineWidth=1;g.fillStyle='#8fa6bc';
  g.textAlign='right';g.beginPath();
  for(let i=0;i<=2;i++){
    const v=a+(b-a)*i/2;
    g.fillText(axis(v),left-8,y(v)+4);
    g.moveTo(left,y(v));g.lineTo(w-right,y(v));
  }
  for(let i=0;i<=cells;i++){
    const k=lo+(hi-lo)*i/cells;
    g.textAlign=i===cells?'right':i===0?'left':'center';
    g.fillText((k/HZ).toFixed(digits)+(i===cells?' s':''),x(k),h-5);
    g.moveTo(x(k),9);g.lineTo(x(k),h-24);
  }
  g.stroke();
  if(lo<0&&hi>0){
    g.strokeStyle='#7792ac';g.setLineDash([3,4]);g.beginPath();g.moveTo(x(0),9);g.lineTo(x(0),h-24);g.stroke();
  }
  tapes.forEach((t,i)=>{
    const offset=clock.offsets[i],segs=traceSegments(t,key,lo+offset,hi+offset,w-left-right);
    g.strokeStyle=g.fillStyle=HUES[i];
    g.lineWidth=1.9;g.setLineDash(i?[6,3]:[]);g.beginPath();
    for(let n=0;n<segs.length;n++){
      const [s,v,move]=segs[n],px=x(s-offset),py=y(v);
      if(move){g.moveTo(px,py);if(!segs[n+1]||segs[n+1][2])g.fillRect(px-1,py-1,2,2);}
      else g.lineTo(px,py);
    }
    g.stroke();
  });
  g.setLineDash([]);
}

// X increases to the driver's left when facing +Z. Both plans keep that
// orientation. Draw paths with their real scales, even on narrow screens.
export function drawPlan(canvas,tapes,steps,{focus,tracks}){
  const work=context(canvas);if(!work||!tapes.length)return;
  const {g,w,h}=work;
  const bounds=traceBounds(tapes);
  const [cx,,cz]=bounds.center;
  const scale=Math.max(.001,Math.min((w-66)/bounds.size[0],(h-54)/bounds.size[2]));
  const x=v=>w*.5-(v-cx)*scale,z=v=>h*.5-(v-cz)*scale;
  const spacing=[.5,1,2,5,10,20,50,100,200,500,1000].find(s=>s*scale>=28)??2000;
  g.lineWidth=1;g.strokeStyle='#293f52';g.beginPath();
  for(let i=Math.floor((cx-w/2/scale)/spacing);i*spacing<=cx+w/2/scale;i++){
    g.moveTo(x(i*spacing),0);g.lineTo(x(i*spacing),h);
  }
  for(let j=Math.floor((cz-h/2/scale)/spacing);j*spacing<=cz+h/2/scale;j++){
    g.moveTo(0,z(j*spacing));g.lineTo(w,z(j*spacing));
  }
  g.stroke();g.fillStyle='#b8cbda';g.font='12px Consolas, monospace';
  g.fillText('+Z ↑',15,22);g.fillText('← +X',15,39);
  g.fillText(`${spacing} m`,16,h-16);
  g.fillRect(16,h-10,scale*spacing,1);
  for(const [i,t] of tapes.entries()){
    if(focus!=='both'&&focus!==(i===1?'B':'A'))continue;
    const c=t.c,k=steps[i];
    g.fillStyle=g.strokeStyle=HUES[i];
    if(tracks){
      g.lineWidth=2;g.setLineDash(i?[5,4]:[]);
      let pen=false;
      g.beginPath();
      for(let s=0;s<=t.steps;s++){
        const px=x(c.x[s]),py=z(c.z[s]);
        if(!pen||t.breaks[s])g.moveTo(px,py);else g.lineTo(px,py);
        pen=true;
      }
      g.stroke();g.setLineDash([]);
    }
    if(k===null)continue;
    const px=x(c.x[k]),py=z(c.z[k]);
    g.save();g.translate(px,py);g.rotate(-c.yaw[k]*Math.PI/180);
    const r=i?8:10;
    g.globalAlpha=.9;g.lineWidth=1.5;g.strokeStyle='#08121a';
    g.beginPath();g.moveTo(0,-r*1.65);g.lineTo(-r,r);g.lineTo(0,r*.52);g.lineTo(r,r);g.closePath();
    g.fill();g.stroke();g.restore();g.textAlign=i?'right':'left';g.fillText(i?'B':'A',px+(i?-17:17),py+4);
    g.textAlign='left';g.fillText(`${i?'B':'A'}   Y  ${f(c.y[k])} m`,w-138,22+i*20);
  }
}
