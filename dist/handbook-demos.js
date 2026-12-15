import {brakeCurve,brakeSpec,tankCase,wingCase,trimCase} from './manual-bench.js';

const f=(v,n=1)=>Number.isFinite(v)?v.toFixed(n):'—';
const range=(key,title,min,max,step,initial,unit)=>`<label>${title}<output for="${key}"></output>
  <input id="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${initial}" data-unit="${unit}"></label>`;
const select=(key,title,options)=>`<label>${title}<select id="${key}">${
  Object.entries(options).map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label>`;
function grid(columns,rows){
  return `<table><thead><tr>${columns.map(v=>`<th>${v}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([name,...values])=>`<tr><th>${name}</th>${values.map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const colors=['#ff986a','#73e4d7'];
const legend=values=>`<div class="legend">${values.map((s,i)=>`<span style="--color:${colors[i]}">${s}</span>`).join('')}</div>`;
const maxAxis=v=>{
  const p=10**Math.floor(Math.log10(Math.max(v,.0001)/4));
  return Math.ceil(v/(4*p))*4*p;
};
function plot(lines,key,unit,xUnit,narrow){
  const width=narrow?344:680,left=42,right=width-18,top=20,base=188;
  const xMax=maxAxis(Math.max(...lines.flatMap(row=>row.map(p=>p.x)),.5));
  const yMax=maxAxis(Math.max(...lines.flatMap(row=>row.map(p=>p[key])),1));
  const x=t=>left+t/xMax*(right-left),y=v=>base-v/yMax*(base-top);
  const labels=[];
  for(let i=0;i<=4;i++){
    const a=xMax*i/4,b=yMax*i/4;
    labels.push(`<path class="line" d="M${left} ${y(b)}H${right} M${x(a)} ${top}V${base}"/>
      <text x="${left-9}" y="${y(b)+4}" text-anchor="end">${+b.toPrecision(4)}</text>
      <text x="${x(a)}" y="${base+19}" text-anchor="middle">${+a.toPrecision(4)}</text>`);
  }
  const paths=lines.map((row,i)=>{
    const ps=row.map(v=>[f(x(v.x),2),f(y(v[key]),2)]);
    return `<polyline points="${ps.join(' ')}" fill="none" stroke="${colors[i]}" stroke-width="2.7" ${
      i===0?'stroke-dasharray="6 3"':''} stroke-linejoin="round"/>
      <circle cx="${ps.at(-1)[0]}" cy="${ps.at(-1)[1]}" r="4" fill="${colors[i]}"/>`;
  });
  return `<svg viewBox="0 0 ${width} 232" aria-hidden="true" class="manual-plot">
    <text x="${left}" y="12">${unit}</text>${labels.join('')}${paths.join('')}
    <text x="${right}" y="228" text-anchor="end">${xUnit}</text></svg>`;
}
function airDemo(L,values,narrow){
  const rows=['ideal50','heos'].map(k=>tankCase(+values.pressure,+values.tank,k));
  const column=(name,key,n=2)=>[name,...rows.map(r=>f(r[key],n))];
  const labels=[L('理想空气','Ideal air'),'HEOS'];
  return legend(labels)+plot(rows.map(r=>r.points),'pressureBar',L('罐压 / bar','Tank pressure / bar'),L('已排气量 / kg','Discharged / kg'),narrow)+
    grid([L('标准车','Stock'),...labels],[
      column(L('起飞质量 / kg','Launch mass / kg'),'mass'),
      column(L('总气量 / kg','Initial gas / kg'),'full'),
      column(L('可排出 / kg','Usable / kg'),'released'),
      column(L('隔离保留 / kg','Residual / kg'),'left'),
      column(L('静悬估计 / s','Level hover / s'),'hoverS',3)
    ]);
}
function brakeDemo(L,reports,narrow){
  const rows=reports.map(brakeCurve),labels=[L('干地','Dry'),L('湿地','Wet')];
  const column=(name,read,n=2)=>[name,...rows.map(r=>f(read(r),n))];
  return legend(labels)+plot(rows.map(r=>r.curve),'speed',L('纵向速度 / km/h','Forward speed / km/h'),L('制动后时间 / s','From brake input / s'),narrow)+
    grid([L('平路','Flat road'),...labels],[
      column('μ',r=>r.mu,3),column(L('实际初速 / km/h','Entry / km/h'),r=>r.speed),
      column(L('恒定附着估算 / m','Estimate / m'),r=>r.idealM),
      column(L('仿真距离 / m','Simulated / m'),r=>r.stop?.distanceM),
      column(L('制动时间 / s','Time / s'),r=>r.stop?.timeSeconds),
      column(L('电池回收 / Wh','Recovered / Wh'),r=>r.stop?.recoveredWh),
      column(L('摩擦制动热 / Wh','Brake heat / Wh'),r=>r.stop?.frictionHeatWh)
    ])+(rows.some(r=>!r.stop)?`<p>${L('— 表示未在 10 s 窗口内确认停车。','— indicates no confirmed stop in 10 s.')}</p>`:'');
}

function wingDemo(L,values){
  const {pose,load,pitchNm}=wingCase(+values.speed,+values.open/100);
  const {applicationPoint:p,position,incidenceRad}=pose;
  // Side elevation, +Z to the right. Rendered in mm with a common scale.
  const x=z=>161+(z+2.065)*372,y=a=>156-(a-.325)*372;
  const angle=incidenceRad*180/Math.PI;
  const forceScale=100/Math.max(500,load.downforceN,load.dragN);
  const arrow=(n,rot,col)=>n>0?`<g transform="translate(${x(p.z)} ${y(p.y)}) rotate(${rot})">
    <path d="M0 0H${n}" stroke="${col}" stroke-width="3"/>
    <path transform="translate(${n} 0) scale(${Math.min(1,n/10)})" d="M0 0l-9 -5v10Z" fill="${col}"/></g>`:'';
  return legend([L('阻力','Drag'),L('下压力','Downforce')])+`<svg class="diagram" viewBox="0 0 344 215" aria-hidden="true">
    <path class="line" d="M35 44H316 M35 156H316 M161 31V180" stroke-dasharray="4 4"/>
    <text x="5" y="23">Y ↑</text><text x="304" y="23">Z →</text>
    <path fill="#25374a" d="M0 213V200 Q31 170 76 170 H216 Q295 171 344 125V213Z"/>
    <path fill="#41556c" d="M131 175L${x(position.z)-5} ${y(position.y)}h9L157 175Z"/>
    <g transform="translate(${x(position.z)} ${y(position.y)}) rotate(${angle})">
      <path d="M-46 -1 Q4 1 36 -4 Q51 -5 46 1 Q32 11 -46 0Z" fill="#dbe8f5"/>
      <circle r="3" fill="#142231" stroke="#dbe8f5"/></g>
    ${arrow(load.dragN*forceScale,load.forceBody.z<0?180:0,colors[0])}
    ${arrow(load.downforceN*forceScale,90,colors[1])}
    <circle cx="${x(p.z)}" cy="${y(p.y)}" r="3.5" fill="white"/>
    <text x="15" y="202">${L('侧视示意','Side view')}</text>
    <path d="M225 198h45" stroke="#c6d4e4"/><text x="277" y="202">${f(45/forceScale,0)} N</text>
    </svg>`+grid([L('翼面','Section'),L('无风 · 水平','Still air · level')],[
      [L('安装角','Incidence'),f(angle,2)+'°'],
      [L('作用点 Y / Z','Load point Y / Z'),f(p.y,3)+' / '+f(p.z,3)+' m'],
      [L('阻力','Drag'),f(load.dragN)+' N'],
      [L('下压力','Downforce'),f(load.downforceN)+' N'],
      [L('俯仰力矩','Pitch moment'),f(pitchNm)+' N·m'],
      [L('克服阻力的功率','Power against drag'),f(-load.relativePowerW/1000,2)+' kW']
    ]);
}
function trimDemo(L,values){
  const {trim,lift,balancedRatio,weightN,side}=trimCase(values.car,+values.capacity/100,+values.cant);
  const positions=lift.map(({id,forceN,maximumN,saturated,disabled})=>{
    const right=id.endsWith('R'),front=id.includes('-F');
    const x=right?227:117,y=front?59:158;
    const color=saturated||disabled?colors[0]:colors[1],frac=maximumN>0?forceN/maximumN:0;
    return `<g transform="translate(${x} ${y})">
      <circle fill="#102132" stroke="#41556c" stroke-width="5" r="23"/>
      <circle fill="none" stroke="${color}" stroke-width="5" r="23" pathLength="100" transform="rotate(-90)" stroke-dasharray="${100*frac} 100"/>
      <text text-anchor="middle" y="5">${id.slice(-2)}</text>
      <g transform="translate(${right?37:-37} 0)" text-anchor="${right?'start':'end'}">
        <text style="fill:${color}" y="-3">${f(forceN,0)} N</text>
        <text y="14">/ ${f(maximumN,0)}</text>
      </g></g>`;
  });
  return `<div class="status ${trim.staticFeasible?'good':'warn'}">${trim.staticFeasible?L('静态配平可行','Static trim feasible'):L('无法静态配平','Static trim infeasible')}</div>
    <svg class="diagram" viewBox="0 0 344 214" aria-hidden="true">
      <path d="M172 1l6 11h-12Z" fill="#c6d4e4"/>
      <path fill="#23364a" stroke="#52677d" d="M172 16Q222 16 229 42L225 91L230 146L225 187 Q190 204 119 187L114 146L119 91L115 42Q122 16 172 16Z"/>
      <path fill="#101927" d="M130 86Q172 54 214 86L204 119L210 148Q164 159 134 148L140 119Z"/>
      <path class="line" d="M68 108H276 M172 16V198" stroke-dasharray="6 4"/>
      ${positions.join('')}
    </svg>`+legend([L('受限 / 停用','At limit / off'),L('可增加','Headroom')])+
    grid([L('配平','Trim'),L('当前解','Allocation')],[
      [L('平衡推重比','Balanced T/W'),f(balancedRatio,3)],
      [L('起飞重量','Weight'),f(weightN,0)+' N'],
      [L('侧喷推力总量','Sum of side jets'),f(side)+' N'],
      [L('合力残差','Force residual'),f(trim.forceResidualN,2)+' N'],
      [L('合力矩残差','Moment residual'),f(trim.torqueResidualNm,2)+' N·m']
    ]);
}
function controls(id,L){
  switch(id){
    case 'brakes':return range('speed',L('目标初速','Initial speed'),20,160,10,100,' km/h')+
      range('soc',L('初始电量','Initial charge'),0,100,5,70,'%');
    case 'air':return range('pressure',L('初始压力','Fill pressure'),100,600,10,350,' bar')+
      range('tank',L('储罐容积','Tank volume'),200,1800,50,600,' L');
    case 'wing':return range('speed',L('行驶速度','Road speed'),-100,260,5,120,' km/h')+
      range('open',L('展开量','Deployment'),0,100,5,85,'%');
    case 'trim':return select('car',L('车辆','Configuration'),{compact:L('紧凑','Compact'),stock:L('标准','Stock'),sprint:L('短跳','Sprint')})+
      range('capacity',L('右前可用推力','Front right capacity'),0,100,5,50,'%')+
      range('cant',L('横向倾角','Lateral cant'),-10,10,1,6,'°');
  }
}

export function mountLab(demo,id,L){
  demo.innerHTML=`<div class="inputs">${controls(id,L)}</div><div class="results"></div>`;
  const results=demo.querySelector('.results');
  const inputs=[...demo.querySelectorAll('input,select')];
  let worker,timeout,draw=null,narrow=demo.clientWidth<530;
  const stop=()=>{clearTimeout(timeout);worker?.terminate();worker=null;};
  const paint=()=>{
    if(!draw)return;
    results.innerHTML=draw();
    demo.setAttribute('aria-busy','false');
  };
  const fail=error=>{
    stop();draw=null;
    results.textContent=L('计算中断。','Calculation interrupted. ')+(error?.message||error);
    demo.setAttribute('aria-busy','false');
  };
  function compare(values){
    try{
      const w=worker=new Worker(new URL('./experiment-worker.js',import.meta.url),{type:'module'});
      const pair=road=>w.postMessage(brakeSpec(+values.speed,+values.soc/100,road));
      const reports=[];
      w.onmessage=({data})=>{
        if(worker!==w)return;
        if(!data.ok)return fail(data.error);
        reports.push(data.report);
        if(reports.length===1){pair('wet');return;}
        stop();
        draw=()=>brakeDemo(L,reports,narrow);paint();
      };
      w.onerror=error=>{if(w===worker)fail(error);};
      pair('dry');
    }catch(error){fail(error);}
  }
  const update=()=>{
    stop();
    const values=Object.fromEntries(inputs.map(input=>[input.id,input.value]));
    for(const item of demo.querySelectorAll('input')){
      const label=item.value+item.dataset.unit;
      item.setAttribute('aria-valuetext',label);
      demo.querySelector(`output[for="${item.id}"]`).value=label;
    }
    if(id==='brakes'){
      draw=null;
      demo.setAttribute('aria-busy','true');
      results.innerHTML=`<div class="pending" role="status">${L('正在计算干湿地制动…','Running dry and wet tests…')}</div>`;
      timeout=setTimeout(()=>compare(values),165);
    }else{
      draw=()=>({wing:wingDemo,trim:trimDemo,air:airDemo})[id](L,values,narrow);
      try{paint();}catch(error){fail(error);}
    }
  };
  const observer=new ResizeObserver(()=>{
    const small=demo.clientWidth<530;
    if(small!==narrow){narrow=small;paint();}
  });
  observer.observe(demo);
  demo.oninput=update;update();
  return ()=>{observer.disconnect();stop();demo.oninput=null;};
}
