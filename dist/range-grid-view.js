import {L,f,supply,controls} from './range-config.js';
import {signal} from './range-report.js';
import {coordinates,GRID_SIZES} from './range-grid.js';
import {RANGE} from './range-program.js';
import {GEAR} from './range-ground.js';

const labels=()=>({
  duration:L('航迹时长','Flight time'),charge:L('初始压力','Initial pressure'),
  x:L('目标 X','Target X'),z:L('目标 Z','Target Z'),height:L('高度','Height'),
  wind:L('横风','Crosswind'),pitch:L('初始俯仰','Pitch'),roll:L('初始滚转','Roll'),
  vx:L('横向速度','Speed X'),vz:L('前向速度','Speed Z'),yawRate:L('偏航角速度','Yaw rate'),
  scale:L('喷口剩余能力','Jet capacity'),lossStep:L('故障时刻','Fault onset'),
  delay:L('定位延迟','Fix delay'),response:L('融合响应','Fusion response')
});
const unit=a=>a.unit==='tick'?L('步','ticks'):a.unit;
const variable=a=>a.load?a.load+' '+L('质量','mass'):labels()[a.key];
const axisName=a=>variable(a)+' · '+unit(a);
const metricRows=drop=>({
  ...(drop?{}:{airKg:[L('耗气','Air used'),'kg',1],remainingBar:[L('余压','End pressure'),'bar',1]}),
  sinkMps:[L('最大下沉','Peak sink'),'m/s',2,drop?null:RANGE.normalMps],
  slipMps:[L('接地滑速','Foot slip'),'m/s',2,drop?null:RANGE.slideMps],
  touchTiltDeg:[L('接地倾角','Contact tilt'),'°',2,drop?null:RANGE.angleDeg],
  peakStrokeMm:[L('支脚行程','Stroke'),'mm',1,GEAR.maxStrokeM*1000],
  peakNormalN:[L('单脚峰值力','Peak load'),'N',0],
  ...(!drop?{footRadiusM:[L('最远脚距','Outer foot'),'m',2,RANGE.padM],
    rmsM:[L('跟踪均方根','Track RMS'),'m',2],limitedS:[L('受限时长','Limited'),'s',2]}:{}),
  contactS:[L('首触时刻','First contact'),'s',3],
  peakTiltDeg:[L('最大倾角','Peak tilt'),'°',2],
  usedWh:[L('用电','Energy'),'Wh',2]
});

const option=(key,label)=>`<option value="${key}">${label}</option>`;
const btn=(id,label,cls='')=>`<button type="button" data-g="${id}" class="${cls}">${label}</button>`;
const compact=v=>Number.isFinite(v)?String(+v.toFixed(6)):'—';
const alphabet=['A','B'];
const tags={pass:'●',fail:'×',review:'?'};
export function describeBase(base){
  const {design,program:p}=base;
  const extras=[];
  if(p.loss)extras.push(p.loss.id+' × '+f(p.loss.scale*100,1)+'% @ '+p.loss.step);
  if(p.sensors)extras.push(p.sensors.source+' · '+p.sensors.delaySteps+' '+L('步延迟','ticks delay'));
  return [controls()[p.control],p.control==='drop'?L('关阀','Valves shut'):supply(p.mode),
    design.nozzles.length+' '+L('喷口','jets'),compact(design.initialPressureBar)+' bar',
    'X '+compact(p.x)+' / Z '+compact(p.z)+' m',compact(p.height)+' m ↑',
    compact(p.duration)+' s',...extras].join('　·　');
}
export function gridView(base){
  const drop=base.program.control==='drop';
  const axes=coordinates(base);
  const variableOptions=axes.map(a=>option(a.key,axisName(a))).join('');
  const metrics=Object.entries(metricRows(drop)).map(([key,[label,u]])=>option(key,label+' · '+u)).join('');
  const control=(name,label)=>`<div class="rg-axis">
    <label><span>${label}</span><select data-g="${name}">${variableOptions}</select></label>
    <input type="number" required step="any" data-g="${name}Lo" aria-label="${label} ${L('下限','min')}">
    <i>–</i>
    <input type="number" required step="any" data-g="${name}Hi" aria-label="${label} ${L('上限','max')}">
  </div>`;
  return `<header class="rg-head">
    <div><h2 id="rg-heading">${L('试飞包线','Flight envelope')}</h2><span data-g="caption"></span></div>
    <nav>
      <input type="file" hidden accept=".json,application/json" data-g="file">
      ${btn('import',L('打开试验','Open grid'))}${btn('json','JSON')}${btn('csv','CSV')}
      ${btn('close',L('关闭','Close'))}
    </nav>
  </header>
  <p data-g="base" class="rg-base"></p>
  <form data-g="form" class="rg-form">
    <fieldset data-g="fields">
      ${control('x',L('横轴','X axis'))}${control('y',L('纵轴','Y axis'))}
      <div class="rg-precision">
        <select data-g="size" aria-label="${L('每轴采样点','Samples per axis')}">
          ${GRID_SIZES.map(k=>option(k,k+' × '+k)).join('')}
        </select>
        <label><input type="checkbox" data-g="refine">${L('加密复核','Refine')}</label>
      </div>
    </fieldset>
    <button data-g="go" class="primary" type="submit"></button>
    ${btn('stop',L('停止','Stop'))}
  </form>
  <div class="rg-status" data-g="status" role="status"></div>
  <div class="rg-body">
    <section class="rg-plot">
      <div class="rg-key">
        <select data-g="metric" aria-label="${L('格内数据','Cell values')}">${metrics}</select>
        <div data-g="counts"></div>
      </div>
      <progress data-g="progress"></progress>
      <div class="rg-y" data-g="yTitle"></div>
      <div class="rg-scroll"><div class="rg-map" data-g="map" role="group"></div></div>
      <div class="rg-x" data-g="xTitle"></div>
      <div class="rg-step">
        ${btn('edge',L('下一对临界点','Next boundary'))}
        <span data-g="edges"></span>
        ${btn('center',L('细看此处','Refine region'))}
      </div>
      <p class="rg-tip">${L('先选 A 或 B，再点格子。相邻点只改变一个参数。深浅表示数值大小，空白点尚未计算。','Select A or B, then a cell. Neighbors differ in one input. Brighter cells have higher values. Empty cells are pending.')}</p>
    </section>
    <section class="rg-inspect">
      <div class="rg-slots">${alphabet.map(k=>btn(k,k)).join('')}</div>
      <div data-g="outcomes"></div>
      <div data-g="metrics" class="rg-data"></div>
      <div class="rg-actions">
        ${btn('one',L('复盘所选','Replay selection'))}
        ${btn('pair',L('对照 A 与 B','Compare A & B'),'primary')}
      </div>
    </section>
  </div>
  <details class="rg-notes"><summary>${L('计算条件与读图方法','Conditions and reading the results')}</summary>
    <p>${L('横纵坐标等间隔取样，整数变量取整到最近值。每格从该装配初态独立运行，传感器沿用同一个种子。图上仅有离散点，不能据此断定格子之间都能通过。','Independent trials on evenly spaced axes. Integer inputs round to the nearest level. Each run starts from the specified assembly, with the same sensor seed. No result is inferred between samples.')}</p>
    <p>${L('控制与复盘 120 Hz，场地积分 960 Hz。加密复核用 1920 Hz 重新计算。结果类型改变或求解未收敛的点标为需复核。复盘与格内读数采用 960 Hz。临界点指通过与未通过直接相邻的两格。','Control and replay at 120 Hz, field integration at 960 Hz. Refine repeats the trial at 1920 Hz. Changes of outcome or solver failures are marked for review. Cells and replay use 960 Hz. Boundary pairs connect adjacent pass and fail points.')}</p>
    <p>${drop?L('落震只判定能否在规定时间内稳定支承。高度相对完全伸出的支脚，倾斜时初态可能穿入甲板。','Drops test stable support within the time limit. Height is relative to extended feet. Tilt may cause an initial overlap.'):
    L('着陆要求四脚稳定 0.6 s。下沉不超过 1.4 m/s，滑速不超过 1.15 m/s，接地倾角不超过 8°，最远支脚距目标不超过 2.55 m。失败点可能提前结束，耗气量不能直接用来排名。','Landing requires 0.6 s of stable support, sink ≤ 1.4 m/s, slip ≤ 1.15 m/s, touchdown tilt ≤ 8° and every foot within 2.55 m. Failed trials may stop early. Their gas totals are not comparable costs.')}</p>
    <p>${L('初始压力同时改变推力能力和起飞质量。载荷改变尺寸、重心及惯量。装配干涉仅作几何预警。细看此处仅收窄取样范围。结果适用于本模型，不作为实际飞行许可。','Initial pressure affects thrust capacity and mass. Payload changes alter size, center of mass and inertia. Assembly warnings are approximate. Refine region narrows the sampled intervals. These are model results only.')}</p>
    <p data-g="conditions"></p>
  </details>`;
}

export function axisOptions(plan){
  const all=coordinates(plan.base);
  return [plan.horizontal,plan.vertical].map(a=>all.find(v=>v.key===a.key));
}

export function drawBoard(ui,plan,choose){
  const [x,y]=axisOptions(plan),n=plan.size;
  ui.xTitle.textContent=axisName(x)+' →';
  ui.yTitle.textContent='↑ '+axisName(y);
  ui.map.setAttribute('aria-label',axisName(x)+' × '+axisName(y));
  ui.map.style.setProperty('--n',String(n));
  ui.map.style.setProperty('--level',(Math.max(...plan.vertical.samples.map(v=>compact(v).length))+.3)+'ch');
  const body=[];
  for(let j=n-1;j>=0;j--){
    body.push(`<span>${compact(plan.vertical.samples[j])}</span>`);
    for(let i=0;i<n;i++){
      body.push(`<button type="button" class="rg-cell" data-index="${j*n+i}" aria-disabled="true"></button>`);
    }
  }
  body.push('<i></i>',...plan.horizontal.samples.map(v=>`<span>${compact(v)}</span>`));
  ui.map.innerHTML=body.join('');
  const tiles=Array.from(ui.map.querySelectorAll('button')).sort((a,b)=>a.dataset.index-b.dataset.index);
  for(const [i,el] of tiles.entries()){
    el.onclick=()=>{if(el.getAttribute('aria-disabled')==='false')choose(i);};
    el.onkeydown=e=>{
      const step={ArrowUp:n,ArrowDown:-n,ArrowLeft:-1,ArrowRight:1}[e.key];
      if(!step)return;
      e.preventDefault();tiles[i+step]?.focus();
    };
  }
  return tiles;
}

export function colorBoard(ui,plan,tiles,rows,selected,stats){
  const key=ui.metric.value;
  const [label,u,d]=metricRows(plan.base.program.control==='drop')[key];
  const list=rows.filter(Boolean).map(r=>r.result[key]).filter(Number.isFinite);
  const lo=Math.min(...list),hi=Math.max(...list);
  const digits=Math.max(1,...list.map(v=>f(v,d).length),...plan.horizontal.samples.map(v=>compact(v).length));
  ui.map.style.setProperty('--width','calc('+(digits*1.05)+'ch + 13px)');
  const [x,y]=axisOptions(plan);
  for(const [i,r] of rows.entries()){
    const el=tiles[i];
    if(!r)continue;
    const active=selected.indexOf(i);
    const v=r.result[key];
    const amount=Number.isFinite(v)?hi===lo?.5:(v-lo)/(hi-lo):0;
    const title=[variable(x)+' '+compact(r.a)+' '+unit(x),variable(y)+' '+compact(r.b)+' '+unit(y),
      signal(r.result.reason),label+' '+f(v,d)+' '+u].join(' · ');
    el.setAttribute('aria-disabled','false');
    el.dataset.outcome=r.status;el.style.setProperty('--weight',String(.13+.31*amount));
    el.setAttribute('aria-label',title);el.title=title;
    el.dataset.pick=active<0?'':alphabet[active];
    el.innerHTML=`<small>${active<0?tags[r.status]:alphabet[active]}</small><b>${f(v,d)}</b>`;
  }
  ui.counts.innerHTML=`<span data-outcome="pass">● ${L('通过','Pass')} ${stats.pass}</span>
    <span data-outcome="fail">× ${L('未通过','Fail')} ${stats.fail}</span>
    <span data-outcome="review">? ${L('需复核','Review')} ${stats.review}</span>`;
  ui.progress.max=stats.total;ui.progress.value=stats.solved;
  ui.edges.textContent=stats.boundaries.length+' '+L('对','pairs');
  ui.edge.disabled=!stats.boundaries.length;
}

export function readings(ui,plan,rows,selected,slot){
  const pair=selected.map(i=>rows[i]),axis=axisOptions(plan);
  const drop=plan.base.program.control==='drop';
  const chosen=pair[slot];
  for(const [i,r] of pair.entries()){
    const b=ui[alphabet[i]];
    b.setAttribute('aria-pressed',String(i===slot));
    b.innerHTML=`<b>${alphabet[i]}</b><span>${r?compact(r.a)+' / '+compact(r.b):L('选点','Pick cell')}</span>
    <small data-outcome="${r?.status||''}">${r?tags[r.status]+' '+signal(r.result.reason):'—'}</small>`;
    b.title=r?axis.map((a,j)=>variable(a)+' '+compact(j?r.b:r.a)+' '+unit(a)).join(' · '):'';
  }
  const metrics=metricRows(drop);
  const tagsFor=(r,s)=>r?`<span${s?' class="rg-excess"':''}>${r}</span>`:'<span>—</span>';
  const reading=(label,u,d,max,a,b)=>{
    const delta=Number.isFinite(a)&&Number.isFinite(b)?b-a:null;
    const cell=value=>tagsFor(f(value,d),max!=null&&value>max);
    const amount=delta===null?'—':Math.abs(delta)>1e-10&&+delta.toFixed(d)===0?
      (delta<0?'−':'+')+'&lt;'+f(10**-d,d):(delta>1e-10?'+':'')+f(Math.abs(delta)<1e-10?0:delta,d);
    return `<div><span>${label} <small>${u}</small></span>${cell(a)}${cell(b)}<span>${amount}</span></div>`;
  };
  const active=ui.metric.value;
  const fields=[active,...Object.keys(metrics).filter(k=>k!==active)];
  const diff=fields.map(key=>{
    const [name,u,d,ceiling]=metrics[key];
    return reading(name,u,d,ceiling,...pair.map(t=>t?.result[key]));
  });
  ui.metrics.innerHTML=`<div><span>${L('指标','Measure')}</span><b>A</b><b>B</b><b>B − A</b></div>
    ${diff.slice(0,1).join('')}${reading(L('初始质量','Start mass'),'kg',1,null,...pair.map(t=>t?.massKg))}
    ${diff.slice(1).join('')}`;
  const notes=[];
  if(chosen){
    const [name,u,d]=metrics[active];
    const {fine,result:r}=chosen;
    if(fine){
      notes.push(`1920 Hz · ${signal(fine.reason)} · ${name} ${f(fine[active],d)} ${u}`);
    }
    if(r.reason==='hard'){
      const excess=[];
      if(r.sinkMps>RANGE.normalMps)excess.push(L('下沉','sink'));
      if(r.slipMps>RANGE.slideMps)excess.push(L('滑速','slip'));
      if(r.touchTiltDeg>RANGE.angleDeg)excess.push(L('倾角','tilt'));
      notes.push(L('超限 ','Over limit ')+excess.join(' / '));
    }
    if(chosen.warnings)notes.push(L('装配预警 ','Assembly warnings ')+chosen.warnings);
    if(!drop&&!chosen.trimFeasible)notes.push(L('初态无法悬停配平','No initial hover trim'));
    if(!fine&&!notes.length)notes.push('960 Hz · '+signal(r.reason));
  }
  ui.outcomes.textContent=chosen?alphabet[slot]+'　'+notes.join(' · '):L('点选任一已计算的格子。','Select any solved cell.');
}
