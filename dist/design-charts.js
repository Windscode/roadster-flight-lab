// Both curves share a t=0 origin and fixed sample rate. Display only the
// nearest saved timestamp. Never compare endpoints from different times.
import {DESIGN_FIELDS} from './design-study.js';

const fmt=(value,decimals=2)=>Number.isFinite(value)?(Math.abs(value)<.5*10**(-decimals)?0:value).toFixed(decimals):'—';
export function chooseChannel(cases){
  const [a,b]=cases.map(c=>c.rows);
  const difference=key=>a.reduce((largest,r,i)=>Math.max(largest,
    b[i]&&Math.abs(r.t-b[i].t)<1e-8?Math.abs(r[key]-b[i][key]):0),0);
  if(difference('roll')>1.5)return 'roll';
  if(difference('y')>.4)return 'y';
  if(difference('bar')>5)return 'bar';
  if(difference('drift')>.1)return 'drift';
  if(difference('gas')>1)return 'gas';
  return 'roll';
}

export function bindTrace(container,cases,key,description){
  const svg=container.querySelector('svg'),doc=container.ownerDocument;
  const output=doc.createElement('div');
  output.className='rig-readout';
  container.append(output);
  svg.removeAttribute('aria-hidden');
  svg.setAttribute('aria-label',description);
  svg.setAttribute('role','slider');
  svg.setAttribute('tabindex','0');
  const cursor=doc.createElementNS('http://www.w3.org/2000/svg','line');
  for(const [attr,v] of Object.entries({y1:13,y2:104,stroke:'#c8e5f8','stroke-opacity':.6}))cursor.setAttribute(attr,v);
  svg.append(cursor);
  const [a,b]=cases.map(c=>c.rows),axis=a.length>=b.length?a:b;
  const last=axis.length-1;
  svg.setAttribute('aria-valuemin',0);svg.setAttribute('aria-valuemax',last);
  let index=0;
  function update(i){
    index=Math.max(0,Math.min(last,i));
    const time=axis[index].t;
    const at=rows=>rows[index]&&Math.abs(rows[index].t-time)<1e-8?rows[index][key]:null;
    const x=44+time*48,left=at(a),right=at(b);
    cursor.setAttribute('x1',x);cursor.setAttribute('x2',x);
    const delta=left==null||right==null?null:right-left;
    output.innerHTML='<span>'+fmt(time)+' s</span><span>A '+fmt(left)+'</span><span>B '+fmt(right)+'</span><span>Δ '+fmt(delta)+'</span>';
    svg.setAttribute('aria-valuenow',index);
    svg.setAttribute('aria-valuetext',Array.from(output.children,n=>n.textContent).join(', '));
  }
  svg.onpointerdown=svg.onpointermove=e=>{
    const transform=svg.getScreenCTM();if(!transform)return;
    const {x}=new DOMPoint(e.clientX,e.clientY).matrixTransform(transform.inverse());
    const seconds=(x-44)/48;
    update(axis.reduce((best,r,i)=>Math.abs(r.t-seconds)<Math.abs(axis[best].t-seconds)?i:best,0));
  };
  svg.onkeydown=e=>{
    const positions={Home:0,End:last,ArrowLeft:index-1,ArrowRight:index+1};
    if(Object.hasOwn(positions,e.key)){e.preventDefault();update(positions[e.key]);}
  };
  update(Math.max(0,Math.min(a.length,b.length)-1));
}

export function showSweep(container,sweep,l,adopt,download){
  const {rows,key,design}=sweep;
  const f=DESIGN_FIELDS[key];
  const scale=Math.max(1,...rows.map(r=>r.maxDriftM||0));
  const heading=[f.unit,l('回正 s','Level s'),l('触地 s','Touch s'),l('漂移 m','Drift m')];
  const lines=rows.map((row,i)=>{
    const value=String(Number((row.value*(f.scale||1)).toFixed(3)));
    const current=design[key]===row.value,ok=row.status==='completed';
    const flag=ok&&(row.space.excessL>0||row.space.conflicts.length>0);
    const name='<button data-adopt="'+i+'" '+(!ok?'disabled':'')+'>'+value+(current?' •':'')+(flag?' *':'')+'</button>';
    const metrics=ok?'<td>'+fmt(row.firstRecoveryS)+'</td><td>'+fmt(row.touchS)+'</td><td style="--w:'+fmt(row.maxDriftM/scale*100)+'%">'+fmt(row.maxDriftM)+'</td>':
      '<td colspan="3">'+(row.status==='outside-mass-range'?l('干重超界','Mass limit'):l('求解中断','Incomplete'))+'</td>';
    return '<tr><td>'+name+'</td>'+metrics+'</tr>';
  });
  container.innerHTML='<table><thead><tr><th>'+heading.join('</th><th>')+'</th></tr></thead><tbody>'+lines.join('')+'</tbody></table>'+
    '<p>'+l('• 当前 B　* 超出舱容上界或载荷占用预留区。漂移为最大水平偏移，— 表示本次未发生。','• Current B. * Excess volume or payload conflict. Drift is maximum offset. Dashes mean no event.')+'</p>'+
    '<button data-download>'+l('导出扫描 JSON','Export sweep JSON')+'</button>';
  for(const button of container.querySelectorAll('[data-adopt]'))button.onclick=()=>adopt(rows[+button.dataset.adopt].value);
  container.querySelector('[data-download]').onclick=download;
  container.hidden=false;
}
