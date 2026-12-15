// A chart's domain is independent of presentation size and pixel ratio.
// Include zero so that two curves cannot look far apart merely through zoom.
export function responseDomain(series,key){
  let count=0,lo=0,hi=0,maxT=1;
  for(const {report} of series){
    maxT=Math.max(maxT,report.input.duration);
    for(const row of report.rows){
      if(!Number.isFinite(row[key]))continue;
      count++;
      lo=Math.min(lo,row[key]);
      hi=Math.max(hi,row[key]);
    }
  }
  if(!count)hi=1;
  if(hi-lo<.01){hi+=.5;lo-=.5;}
  const pad=(hi-lo)*.08;
  return {lo:lo-pad,hi:hi+pad,maxT,count};
}

function prepare(canvas,labels,{bars=false}={}){
  const px=Math.min(2,Math.max(1,canvas.ownerDocument.defaultView?.devicePixelRatio||1));
  const rect=canvas.getBoundingClientRect();
  // A restored archive can finish loading while still off screen. The
  // resize observer draws again when the study becomes visible.
  const w=Math.round((rect.width||520)*px),h=Math.round((rect.height||210)*px);
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  const g=canvas.getContext('2d');
  g.clearRect(0,0,w,h);
  const fontSize=(w/px<360?11:12)*px;
  g.font=fontSize+'px Consolas, monospace';
  const L=(Math.max(...labels.map(s=>s.length))*fontSize*.61)+12*px,R=w-15*px,T=20*px,B=h-27*px;
  g.textAlign='right';
  for(let i=0;i<labels.length;i++){
    const y=T+(B-T)*i/(labels.length-1);
    g.strokeStyle='#33465a';g.lineWidth=px*.8;g.beginPath();
    g.moveTo(L,y);g.lineTo(R,y);g.stroke();
    g.fillStyle='#abbcce';g.fillText(labels[i],L-8*px,y+4*px);
  }
  if(!bars)g.textAlign='center';
  return {g,px,w,h,L,R,T,B};
}

const axisLabel=(v,digits)=>Math.abs(v)>=100000?v.toExponential(1):v.toFixed(digits);

export function plotResponse(canvas,series,key,colors,emptyLabel){
  const {lo,hi,count,maxT}=responseDomain(series,key);
  const digits=hi-lo<.1?3:hi-lo<5?2:hi-lo<20?1:0;
  const labels=Array.from({length:5},(_,i)=>axisLabel(hi-(hi-lo)*i/4,digits));
  const {g,px,w,h,L,R,T,B}=prepare(canvas,labels);
  for(let i=0;i<=4;i++){
    g.fillStyle='#abbcce';g.textAlign=i===0?'left':i===4?'right':'center';
    g.fillText((maxT*i/4).toFixed(1)+'s',L+(R-L)*i/4,h-7*px);
  }
  if(!count){
    g.fillStyle='#b6c1b4';g.textAlign='center';g.fillText(emptyLabel,(L+R)/2,(T+B)/2,R-L);
  }
  series.forEach(({report},j)=>{
    g.strokeStyle=colors[j%colors.length];g.lineWidth=2*px;g.lineJoin='round';g.beginPath();
    let connected=false;
    for(const row of report.rows){
      const v=row[key];
      if(!Number.isFinite(v)){connected=false;continue;}
      const x=L+(R-L)*row.time/maxT,y=B-(v-lo)/(hi-lo)*(B-T);
      if(connected)g.lineTo(x,y);else g.moveTo(x,y);
      connected=true;
    }
    g.stroke();
  });
  return {L,R,T,B,maxT,lo,hi,width:w};
}

export function plotSummary(canvas,values,colors,missingLabel){
  const valid=values.filter(Number.isFinite);
  const hi=Math.max(1,...valid)*1.15,lo=Math.min(0,...valid)*1.15;
  const labels=Array.from({length:4},(_,i)=>axisLabel(hi-(hi-lo)*i/3,1));
  const {g,px,h,L,R,T,B}=prepare(canvas,labels,{bars:true});
  const span=(R-L)/Math.max(1,values.length);
  const height=v=>v/(hi-lo)*(B-T),zero=B+height(lo);
  g.textAlign='center';
  values.forEach((v,i)=>{
    const x=L+(i+.5)*span;
    g.fillStyle=colors[i%colors.length];
    if(Number.isFinite(v)){
      const bh=height(v),y=Math.min(zero-bh,zero);
      g.fillRect(x-span*.27,y,span*.54,Math.max(px,Math.abs(bh)));
      if(span>=35*px)g.fillText(v.toFixed(2),x,y-6*px,span-2*px);
    }else if(span>=12*px){
      g.fillText(span>55*px?missingLabel:'—',x,zero-10*px);
    }
    g.fillStyle='#abbcce';
    if(i%Math.max(1,Math.ceil(18*px/span))===0)g.fillText(String(i+1),x,h-7*px);
  });
}
