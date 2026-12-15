// The time cursor works on actual samples. Never extend a shorter response
// by holding its terminal value, or subtract samples taken at different times.
const EPSILON=1e-8;
export function closestObservation(rows,t){
  if(!rows.length||!Number.isFinite(t)||t<rows[0].time-EPSILON||t>rows.at(-1).time+EPSILON)return null;
  let lo=0,hi=rows.length-1;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(rows[mid].time<t)lo=mid+1;
    else hi=mid;
  }
  if(lo>0&&t-rows[lo-1].time<=rows[lo].time-t)lo--;
  return rows[lo]??null;
}

export function observationsAt(series,t,key){
  const points=series.map(({report})=>{
    const row=closestObservation(report.rows,t);
    return {time:row?.time??null,value:Number.isFinite(row?.[key])?row[key]:null,delta:null};
  });
  const base=points[0];
  if(base?.value!=null)for(const point of points.slice(1)){
    if(point.value!=null&&Math.abs(point.time-base.time)<EPSILON)point.delta=point.value-base.value;
  }
  return points;
}

export function createStudyCursor({$,getRange,getSeries,units,colors}){
  const canvas=$('response-chart'),bar=$('study-scrub'),marks=$('sample-marks'),readout=$('chart-readout');
  function seek(t){
    const range=getRange(),series=getSeries();
    if(!range||!series.length)return;
    const {L,R,T,B,maxT,lo,hi}=range;
    const key=$('chart-channel').value;
    const time=Math.min(maxT,Math.max(0,t));
    bar.value=String(time);
    const data=observationsAt(series,time,key);
    const x=v=>(L+(R-L)*v/maxT)*100/canvas.width+'%';
    const tick=canvas.ownerDocument.createElement('span');
    tick.className='study-tick';tick.style.left=x(time);tick.style.top=T*100/canvas.height+'%';
    tick.style.height=(B-T)*100/canvas.height+'%';
    marks.replaceChildren(tick);
    const items=[];
    const label=canvas.ownerDocument.createElement('strong');
    label.textContent='t = '+time.toFixed(3)+' s';
    bar.setAttribute('aria-valuetext',label.textContent);
    items.push(label);
    data.forEach((p,i)=>{
      const chip=canvas.ownerDocument.createElement('span');
      const color=colors[i%colors.length],unit=units[key]?.[1]??'';
      chip.style.borderColor=color;
      let text=(i+1)+' · ';
      if(p.value===null)text+='—';
      else{
        text+=p.value.toFixed(3)+' '+unit+' @ '+p.time.toFixed(3)+' s';
        if(p.delta!==null)text+='   Δ₁ '+(p.delta>=0?'+':'')+p.delta.toFixed(3)+' '+unit;
        const dot=canvas.ownerDocument.createElement('i');
        dot.style.background=color;dot.style.left=x(p.time);
        dot.style.top=(B-(p.value-lo)/(hi-lo)*(B-T))*100/canvas.height+'%';
        marks.append(dot);
      }
      chip.textContent=text;items.push(chip);
    });
    readout.replaceChildren(...items);
  }
  function trace(event){
    const range=getRange();if(!range)return;
    const rect=canvas.getBoundingClientRect();if(!rect.width)return;
    const x=(event.clientX-rect.left)*canvas.width/rect.width;
    seek((x-range.L)*range.maxT/(range.R-range.L));
  }
  canvas.addEventListener('pointermove',trace);canvas.addEventListener('pointerdown',trace);
  bar.oninput=()=>seek(bar.valueAsNumber);
  return {seek,reset(){
    marks.replaceChildren();bar.value='0';
    bar.disabled=!getRange();
    bar.max=String(getRange()?.maxT??1);
  }};
}
