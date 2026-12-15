import {roadsterSilhouette} from './roadster-silhouette.js';
import {liftAxis} from './assembly.js';
import {createApproachPanel} from './approach-panel.js';
import {PROTOCOL,DISTURBANCE_LIMITS,trialProtocol,SWEEP_KEYS,volumeSummary} from './design-study.js';
import {chooseChannel,bindTrace,showSweep} from './design-charts.js';
import {getLanguage} from './i18n.js';
import {exportJson,exportFile} from './export-download.js';
import {AIR_MODELS} from './tank-state.js';
import {DESIGNS,STOCK,DESIGN_FIELDS,designBounds,validateDesign,buildDesign,assessDesign,designCSV} from './design-study.js';

const FIELD_NAMES={
  liftArmX:['升力横臂','Lift half-span'],liftArmZ:['升力纵臂','Lift half-length'],
  liftCantXDeg:['横向推力倾角','Lateral cant'],liftCantZDeg:['纵向推力倾角','Fore / aft cant'],
  liftNozzleMax:['单喷口上限','Thrust per jet'],tankLitres:['储气容积','Tank capacity'],
  initialPressureBar:['起始压力','Initial pressure'],batteryKWh:['电池容量','Battery capacity'],
  payloadKg:['附加载荷','Payload mass'],payloadArmX:['载荷横臂','Payload half-span'],
  payloadArmZ:['载荷纵臂','Payload half-length'],attitudeResponse:['姿态响应','Attitude response'],
  valveRiseTime:['阀门开启时间常数','Valve time constant']
};
const KEY='rfl.assembly.v1';
const format=(v,n=2)=>v===null?'—':Number.isFinite(v)?v.toFixed(n):'∞';
const mix=(x,a,b)=>Math.max(a,Math.min(x,b));
function plan(d){
  const x=d.liftArmX*100,z=d.liftArmZ*100,px=d.payloadArmX*100,pz=d.payloadArmZ*100;
  const direction=liftAxis(d);
  const arrow=(a,b)=>{
    const {x:u,z:v}=direction,r=Math.hypot(u,v);
    if(!r)return '';
    const angle=Math.atan2(b*v,a*u)*180/Math.PI,len=17+105*r;
    return `<g transform="rotate(${angle})" data-cant="true" fill="#ffebc1" pointer-events="none"><path d="M0 -1.7 H${len-8}V-5L${len} 0l-8 5V1.7H0Z" stroke="#fff1d4" stroke-width=".5"/></g>`;
  };
  const corners=[[-1,-1],[1,-1],[-1,1],[1,1]];
  return `<svg viewBox="-160 -258 320 516" aria-hidden="true">
   <defs><pattern id="rig-grid" width="25" height="25" x="0" y="0" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" stroke="#9fdfff" stroke-width=".55" opacity=".17" fill="none"/></pattern></defs>
   <rect x="-160" y="-258" width="320" height="516" fill="url(#rig-grid)"/>
   ${roadsterSilhouette()}
   <path d="M0-235V235M-128 0H128" stroke="#7195ab" opacity=".7" stroke-dasharray="9 4 2 4"/>
   <g fill="none" stroke="#ff8355"><rect x="${-x}" y="${-z}" width="${2*x}" height="${2*z}" stroke-dasharray="5 4"/><path d="M${-x} -238 H${x} M${-x} -242v8 M${x} -242v8M120 ${-z}v${2*z}M116 ${-z}h8M116 ${z}h8"/></g>
   <g fill="#ffc09e" font-size="12" font-family="monospace" text-anchor="middle"><text y="-244">${format(x/50)} m</text><text transform="translate(137 0) rotate(90)">${format(z/50)} m</text></g>
   ${corners.map(([a,b])=>`<g transform="translate(${px*a} ${pz*b})" data-mount="payload" opacity="${d.payloadKg?1:.24}"><rect x="-10" y="-10" width="20" height="20" fill="#153f48" stroke="#55e3de" stroke-width="1.6" rx="3"/><path d="M-6 0H6M0-6V6" stroke="#55e3de"/></g>`).join('')}
   ${corners.map(([a,b])=>`<g transform="translate(${x*a} ${z*b})" data-mount="lift"><circle r="14" fill="#321e19" stroke="#ff723a" stroke-width="2"/><circle r="7" stroke="#ffad71" fill="#ff6a2e" stroke-width="2"/>${arrow(a,b)}</g>`).join('')}
   <g stroke="white" fill="#0d1821"><circle r="7"/><path d="M0-12V12M-12 0H12"/></g>
   <text x="-127" y="-210" fill="#a7c6d8" font-family="monospace" font-size="13">+Z ↑</text>
  </svg>`;
}
function chart(cases,key){
  const all=cases.flatMap(c=>c.rows.map(r=>r[key]));
  const low=Math.min(...all,0),high=Math.max(...all,.01),x=t=>44+t*48,y=v=>103-88*(v-low)/(high-low);
  return `<svg viewBox="0 0 340 126" aria-hidden="true" class="design-graph">
    ${[0,.5,1].map(f=>`<path d="M44 ${15+88*f}h288" stroke="#375063" stroke-width=".65"/><text x="39" y="${18+88*f}" text-anchor="end">${format(high-f*(high-low),1)}</text>`).join('')}
    ${[0,2,4,6].map(t=>`<text x="${x(t)}" y="120" text-anchor="middle">${t}s</text>`).join('')}
    ${cases.map(({rows},i)=>`<polyline fill="none" stroke-linejoin="round" points="${rows.map(row=>format(x(row.t))+','+format(y(row[key]))).join(' ')}" stroke="${i?'#ff773e':'#7ae1e0'}" stroke-width="1.8" stroke-dasharray="${i?'0':'5 3'}"/>`).join('')}</svg>`;
}
export function createDesignPanel({root,apply,available,onClose,reviewPlan}){
  let sweep=null, draft={...DESIGNS.agile},base={...STOCK},archive=null,worker=null,drag=null,loaded=false;
  const en=getLanguage()==='en', l=(zh,eng)=>en?eng:zh;
  const el=key=>root.querySelector('#rig-'+key);
  const atmosphere={
    altitudeM:['初始高度','Altitude','m'],initialRollDeg:['初始滚转','Roll','°'],
    windMps:['侧风速度','Crosswind','m/s'],gustMps:['阵风幅值','Gust','m/s']
  };
  function updateConditions(){
    const {altitudeM,initialRollDeg,windMps,gustMps}=conditions();
    for(const key of Object.keys(atmosphere)){
      el('display-'+key).textContent=el(key).value+' '+atmosphere[key][2];
    }
    el('weather-line').textContent=l('初态','Start')+' · '+altitudeM+' m / '+initialRollDeg+'° / '+windMps+' m/s'+(gustMps?' + '+gustMps:'');
  }
  function showSpace(params){
    const space=volumeSummary(params),above=space.status==='exceeds',conflict=space.conflicts.length;
    const gross=format(space.minimumGrossL,0)+'–'+format(space.maximumGrossL,0)+' L';
    const line=above?l('超出舱容上界 ','Exceeds upper estimate by ')+format(space.excessL,0)+' L':
      l('标称储气占上界 ','Tank / upper estimate ')+format(space.fillRatio*100,0)+'%';
    const note=above?l('仅作动力学假设','Hypothetical dynamics only'):l('未计壳厚和管路','Shell and plumbing excluded');
    const panel=el('space');
    panel.classList.toggle('unsafe',above||!!conflict);
    panel.innerHTML='<b>'+line+'</b><span>'+l('单座毛容积 ','Single-seat gross ')+gross+' · '+note+'</span>'+
      (conflict?'<span>'+conflict+l(' 个载荷点进入预留区',' loads inside reserved zones')+'</span>':'');
  }
  const presetLabels=[l('标准','Stock'),l('短航','Sprint'),l('轻量','Agile'),l('续航','Range'),l('勘测','Survey'),l('紧凑','Compact')];
  function field(key){
    const f=DESIGN_FIELDS[key],[lo,hi]=designBounds(key);
    return `<label><span>${FIELD_NAMES[key][Number(en)]}</span><output id="rig-value-${key}"></output>
      <input data-key="${key}" type="range" min="${lo}" max="${hi}" step="${f.step}" id="rig-${key}"></label>`;
  }
  function section(n,title,fields){
    return `<h3><small>${n}</small> ${title}</h3>${fields.map(field).join('')}`;
  }
  root.innerHTML=`<div class="design-frame">
    <header><div><small>ROADSTER &nbsp; / &nbsp; FLIGHT LAB</small><h2 id="rig-title">${l('飞行器设计','Airframe design')}</h2></div>
    <div class="design-actions"><button id="rig-save">${l('保存方案','Save')}</button><button id="rig-export">${l('导出方案','Export')}</button>
    <label class="design-import">${l('导入','Import')}<input id="rig-import" type="file" accept=".json,application/json"></label>
    <button id="rig-close" aria-label="${l('关闭','Close')}">×</button></div></header>
    <div class="design-grid">
      <section class="rig-editor">
        <div class="rig-presets">${Object.keys(DESIGNS).map((id,i)=>`<button data-design="${id}">${presetLabels[i]}</button>`).join('')}</div>
        ${section('01',l('主喷口','Lift jets'),['liftArmX','liftArmZ','liftNozzleMax','liftCantXDeg','liftCantZDeg'])}
        <div class="rig-orientation">
          <button id="rig-cant"></button><b id="rig-projection"></b>
          <p>${l('正角沿对应轴向外倾。白箭头显示主推力水平分量，喷流方向相反。','Positive angles tilt outwards. Arrows show horizontal thrust. Exhaust points the opposite way.')}</p>
        </div>
        ${section('02',l('载荷与能源','Mass & energy'),['payloadKg','payloadArmX','payloadArmZ','tankLitres','initialPressureBar','batteryKWh'])}
        ${section('03',l('执行器与控制','Actuators & control'),['valveRiseTime','attitudeResponse'])}
      </section>
      <section class="rig-drawing">
        <div class="rig-kicker"><span>RFL / B</span><span>${l('俯视 · 25 cm 网格','PLAN · 25 cm GRID')}</span></div>
        <div id="rig-plan"></div>
        <div class="rig-legend"><span>● ${l('主喷口','Lift')}</span><span>■ ${l('载荷','Payload')}</span><span>⊕ ${l('重心','CG')}</span></div>
        <p>${l('拖动安装点，四角镜像联动。侧推喷口固定在轮轴。','Drag a mount to move all four corners. Side jets stay on the axles.')}</p>
        <div id="rig-summary"></div>
        <details><summary>${l('质量与模型假设','Mass & assumptions')}</summary><p id="rig-breakdown"></p><p>${l('固定底车 810 kg，电池按 250 Wh/kg，罐体按 0.30 kg/L，主喷口按 2 kg/kN。硬件按底车回转半径估算，四份等载荷单独计算惯量。重心固定在对称中心。工程假设，未校核安装干涉或容器强度。','810 kg chassis, 250 Wh/kg battery, 0.30 kg/L tank and 2 kg/kN lift units. Hardware uses stock radii of gyration plus four equal point loads. Symmetry fixes the CG. Packaging and structural limits have not been assessed.')}</p></details>
        <details class="gas-check">
          <summary id="rig-gas-note"></summary><div id="rig-gas-table"></div>
        </details>
        <button id="rig-planner">${l('上城航线推演 →','Terrace trials →')}</button>
        <button id="rig-inspect">${l('保存并检视设备舱 ↗','Save and inspect bays ↗')}</button>
        <a class="rig-frame" href="./frame-studio.html" target="_blank" rel="noopener">${l('自由摆放部件 · 机架试验台 ↗','Free placement · Airframe studio ↗')}</a>
      </section>
      <section class="rig-results">
        <div class="rig-kicker"><span>TEST / 01</span><span>120 Hz</span></div>
        <h3>${l('侧风回正试验','Crosswind recovery')}</h3>
        <details class="rig-weather">
          <summary id="rig-weather-line"></summary>
          <p>${l('两套构型从相同初态回平定点，持续 6 s。正风速沿 +X。正弦阵风周期 2.5 s，合风不反向。','Six seconds of position hold. Positive wind is +X. A 2.5 s sinusoidal gust is clipped at zero speed. Both trials share the same conditions.')}</p>
          ${Object.entries(DISTURBANCE_LIMITS).map(([key,[min,max]])=>`<label>${atmosphere[key][Number(en)]} <output id="rig-display-${key}"></output>
            <input data-environment="${key}" type="range" id="rig-${key}" min="${min}" max="${max}" step="1" value="${PROTOCOL[key]}"></label>`).join('')}
          <button id="rig-calm">${l('无风','Still air')}</button>
          <button id="rig-reset-weather">${l('恢复默认工况','Restore conditions')}</button>
        </details>
        <div class="rig-conditions"><select id="rig-supply" aria-label="${l('气源','Supply')}"><option value="finite">${l('有限储气','Onboard gas')}</option><option value="bench">${l('外部恒压','External supply')}</option></select>
        <select id="rig-fault" aria-label="${l('右前故障','Front right fault')}"><option value="1">${l('喷口完好','Healthy jets')}</option><option value="0.5">${l('右前减半','FR at 50%')}</option><option value="0">${l('右前失效','FR failed')}</option></select></div>
        <select id="rig-gas-model" aria-label="${l('气源热力学','Storage model')}">
          <option value="adiabatic">${l('理想空气 · 绝热放气与罐壁换热','Ideal air · Wall heat transfer')}</option>
          <option value="isothermal">${l('理想空气 · 等温对照','Ideal air · Isothermal comparison')}</option>
          <option value="ideal50">${l('绝热理想空气 · 50 bar 截止','Insulated ideal air · Isolate at 50 bar')}</option>
          <option value="heos">${l('干空气 HEOS · 50 bar 截止','Dry air HEOS · Isolate at 50 bar')}</option>
        </select>
        <div id="rig-trim"></div><div id="rig-space"></div>
        <div class="rig-ab"><span id="rig-base"></span><button id="rig-pin">${l('以 B 为基准','Pin B as A')}</button><button id="rig-reset">A ↺</button></div>
        <button id="rig-run" class="rig-primary"></button>
        <details class="rig-scan">
          <summary>${l('单参数扫描','Parameter sweep')}</summary>
          <p>${l('只改变 B 的一个选项，重算每个工况的质量、惯量和供气。点选某一行把该数值用于 B。','Vary one input of B. Recompute mass, inertia and supply at each setting. Pick a row to use that value for B.')}</p>
          <div class="rig-conditions"><select id="rig-factor" aria-label="${l('扫描参数','Sweep parameter')}">
            ${SWEEP_KEYS.map(k=>`<option value="${k}">${FIELD_NAMES[k][Number(en)]} / ${DESIGN_FIELDS[k].unit}</option>`).join('')}
          </select><button id="rig-scan">${l('运行扫描','Run sweep')}</button></div>
          <div id="rig-scan-result" hidden></div>
        </details>
        <div id="rig-output" hidden><select id="rig-channel" aria-label="${l('曲线','Plot')}"><option value="roll">${l('滚转','Roll')} / °</option><option value="y">${l('高度','Height')} / m</option><option value="gas">${l('总用气','Gas throughput')} / kg</option><option value="bar">${l('罐压','Tank pressure')} / bar</option><option value="drift">${l('水平漂移','Drift')} / m</option><option value="force">${l('推力','Thrust')} / N</option></select>
        <div id="rig-chart"></div><div id="rig-table"></div><div class="design-actions"><button id="rig-archive">${l('重放记录 JSON','Replay JSON')}</button><button id="rig-csv">${l('曲线 CSV','Curves CSV')}</button></div></div>
      </section>
    </div>
    <footer><p id="rig-status" role="status"></p><button id="rig-lab">${l('装配 B 并进入风场','Build B in lab')}</button><button id="rig-apply" class="rig-primary">${l('装配 B 并进入城市','Build B & drive')}</button></footer>
  </div>`;
  const message=text=>{el('status').textContent=text;};
  const conditions=()=>({...Object.fromEntries(Object.keys(atmosphere).map(k=>[k,Number(el(k).value)])),faultScale:Number(el('fault').value),supplyMode:el('supply').value,gasModel:el('gas-model').value});
  const runLabel=l('开始 A / B 试验','Run A / B test');
  function cancel(){
    worker?.terminate();worker=null;el('run').textContent=runLabel;el('scan').textContent=l('运行扫描','Run sweep');
  }
  function enable(valid){
    for(const key of ['pin','export','save','run','inspect','scan','planner'])el(key).disabled=!valid;
    el('apply').disabled=el('lab').disabled=!valid||!available();
  }
  function showGasComparison({ideal,reference,massBias,pressureBar,stopBar,engine}){
    const sign=massBias>0?'+':'';
    el('gas-note').textContent=l('初始储气 · 理想模型偏差 ','Charge · ideal model bias ')+sign+format(massBias*100,1)+'%';
    const row=(title,key)=>'<tr><td>'+title+'</td><td>'+format(ideal[key],2)+'</td><td>'+format(reference[key],2)+'</td></tr>';
    el('gas-table').innerHTML='<p>'+format(pressureBar,0)+' → '+format(stopBar,0)+' bar · 20 °C · '+engine+'</p>'+
      '<table><thead><tr><th></th><th>'+l('理想','Ideal')+'</th><th>'+l('干空气物性','Dry air EOS')+'</th></tr></thead><tbody>'+
      row(l('起始气量 / kg','Initial / kg'),'initialKg')+
      row(l('降压放出 / kg','Released / kg'),'releasedKg')+
      row(l('剩余气量 / kg','Remaining / kg'),'residualKg')+
      row(l('末温 / K','End / K'),'endK')+'</tbody></table>'+
      '<p>'+l('两列都按刚性绝热罐计算至 50 bar。选择对应的截止模型后，飞行和试验都保留隔离余气。默认理想罐会回热并继续降压供气。喷管仍为简化模型。','Both columns refer to an insulated rigid tank down to 50 bar. Both isolated models stop flow at that pressure in flight and tests. The default ideal tank receives heat and continues below it. Nozzle expansion remains approximate.')+'</p>';
  }
  function refresh(){
    cancel();archive=null;sweep=null;el('scan-result').hidden=true;el('output').hidden=true;updateConditions();
    for(const [key,f] of Object.entries(DESIGN_FIELDS)){
      const v=draft[key]*(f.scale||1);
      el(key).value=draft[key];
      el('value-'+key).textContent=format(v,v%1===0?0:2)+' '+f.unit;
      el(key).disabled=key.startsWith('payloadArm')&&draft.payloadKg===0;
    }
    for(const btn of root.querySelectorAll('[data-design]')){
      btn.setAttribute('aria-pressed',Object.keys(STOCK).every(k=>draft[k]===DESIGNS[btn.dataset.design][k]));
    }
    el('plan').innerHTML=plan(draft);
    el('cant').textContent=draft.liftCantXDeg||draft.liftCantZDeg?l('恢复竖直','Set vertical'):l('试用斜置','Try cant');
    el('projection').textContent=l('垂直分量 ','Vertical ')+format(liftAxis(draft).y*100,2)+'%';
    try{
      const out=assessDesign(draft,conditions().faultScale,conditions().supplyMode,conditions().gasModel),{trim,mass}=out;
      const tile=(label,v,unit)=>`<div><small>${label}</small><b>${v} <em>${unit}</em></b></div>`;
      el('summary').innerHTML=tile(l('全重','Wet mass'),format(out.kg,0),'kg')+tile(l('储气','Gas'),format(out.gasKg,1),'kg')+
        tile(l('滚转惯量','Roll inertia'),format(out.inertia.z,0),'kg·m²')+tile(l('俯仰惯量','Pitch inertia'),format(out.inertia.x,0),'kg·m²');
      el('breakdown').textContent=l('底车 / 电池 / 罐体 / 主喷口 / 载荷','Chassis / battery / tank / jets / payload')+' · '+Object.values(mass).map(n=>format(n,1)).join(' / ')+' kg';
      showGasComparison(out.gasCheck);showSpace(out.params);
      const reserve=trim.reserve?.bidirectionalTorqueNm.z;
      el('trim').innerHTML=`<strong class="${trim.staticFeasible?'':'unsafe'}">${trim.staticFeasible?l('水平静态配平可行','Level trim feasible'):l('无法水平配平','Level trim infeasible')}</strong>
        <span>${l('平衡推重比','Balanced T/W')} <b>${format(out.balancedRatio)}</b></span>
        <span>${l('双向滚转余量','Roll reserve')} <b>${format(reserve==null?null:reserve/1000,1)} kN·m</b></span>
        <span>${l('双向偏航余量','Yaw reserve')} <b>${format(trim.reserve?trim.reserve.bidirectionalTorqueNm.y/1000:null,1)} kN·m</b></span>
        <span>${l('静态供气估时','Gas-only hover')} <b>${format(out.hoverS,1)} s</b></span>`;
      el('base').textContent='A · '+format(buildDesign(base).params.dryMass,0)+' kg '+l('干重','dry');
      enable(true);
      message(available()?l('装配将重置所选场景车辆并使用所选气源。侧风和故障仅用于对照试验。','Build resets the selected scene’s vehicle with the selected supply. Wind and faults apply only to the test.'):l('当前仅可数值试验，实车装配需要三维视景。','Numerical tests available. Driving requires graphics.'));
    }catch(e){
      el('gas-note').textContent='';el('gas-table').textContent='';
      el('summary').textContent='';el('trim').textContent='';el('breakdown').textContent='';el('space').textContent='';
      enable(false);
      message(l('干重超出 1000–3500 kg 试验范围，请调整选件。','Adjust options to keep dry mass within 1000–3500 kg.'));
    }
  }
  function plot(){
    const cases=archive.designStudy.cases;
    el('chart').innerHTML=chart(cases,el('channel').value);
    bindTrace(el('chart'),cases,el('channel').value,el('channel').selectedOptions[0].textContent);
    const rows=[['firstRecoveryS',l('首次回正','First recovery'),'s'],['lossS',l('失去配平','Trim lost'),'s'],['touchS',l('首次触地','Touchdown'),'s'],['endYM',l('末高度','End height'),'m'],['gasKg',l('累计用气','Gas used'),'kg']];
    el('table').innerHTML=`<table><thead><tr><th>${l('指标','Metric')}</th><th>A</th><th>B</th></tr></thead><tbody>
    ${rows.map(([key,label,unit])=>`<tr><td>${label} / ${unit}</td>${cases.map(c=>`<td>${format(c.metrics[key])}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p>${l('回正指触地前滚转连续 0.4 s 在 ±2° 内。破折号表示未发生。将 JSON 导入「记录与重放」可逐步复算。','Recovery requires roll within ±2° for 0.4 s before contact. A dash means no event. Import JSON in Records & Replay to rerun.')}</p>`;
  }
  function run(scanning=false){
    if(worker){cancel();message(l('试验已停止。','Test stopped.'));return;}
    const fail=()=>{cancel();message(l('试验未完成，请检查构型再试。','Test failed. Check the design and retry.'));};
    try{
      const job=new Worker(new URL('./design-worker.js',import.meta.url),{type:'module'});
      worker=job;
      job.onmessage=({data})=>{
        if(worker!==job)return;
        if(data.error)return fail();
        if(data.total){
          el('scan').textContent=l('停止 ','Stop ')+data.done+'/'+data.total;
          return;
        }
        cancel();
        if(data.sweep){
          sweep=data.sweep;
          const panel=el('scan-result');
          showSweep(panel,sweep,l,v=>{
            draft[sweep.key]=v;refresh();
            message(l('已应用到 B，可运行对照试验。','Applied to B. Run a comparison to verify.'));
          },()=>exportJson(()=>sweep,'roadster-sweep-'+sweep.key+'.json'));
          message(l('完成单参数扫描。已标出可能存在的空间冲突。','Sweep finished. Potential fit issues marked.'));
          panel.scrollIntoView({block:'nearest'});
          return;
        }
        archive=data.archive;el('output').hidden=false;
        el('channel').value=chooseChannel(archive.designStudy.cases);plot();
        message(archive.records.every(r=>r.status==='completed')?l('两组试验完成。可导出重放记录或曲线。','Both runs complete. Save replay records or curves.'):l('存在求解故障，结果不完整。','Solver fault. Partial results.'));
        el('output').scrollIntoView({block:'nearest'});
      };
      job.onerror=()=>{if(worker===job)fail();};
      const key=scanning?el('factor').value:null;
      job.postMessage({a:base,b:draft,conditions:conditions(),key});
      el(scanning?'scan':'run').textContent=l('停止试验','Stop test');
      message(scanning?l('按相同工况逐项求解…','Integrating the same scenario at each setting…'):l('正在求解两组初态…','Running both designs…'));
    }catch{fail();}
  }
  for(const key of Object.keys(atmosphere))el(key).oninput=refresh;
  el('calm').onclick=()=>{el('windMps').value=0;el('gustMps').value=0;refresh();};
  el('reset-weather').onclick=()=>{for(const key in atmosphere)el(key).value=PROTOCOL[key];refresh();};
  el('cant').onclick=()=>{
    const vertical=!(draft.liftCantXDeg||draft.liftCantZDeg);
    draft.liftCantXDeg=vertical?8:0;draft.liftCantZDeg=vertical?-6:0;
    refresh();
  };
  el('scan').onclick=()=>run(true);
  el('factor').onchange=()=>{cancel();sweep=null;el('scan-result').hidden=true;};
  root.querySelectorAll('[data-key]').forEach(input=>input.oninput=()=>{
    draft[input.dataset.key]=Number(input.value);refresh();
  });
  root.querySelectorAll('[data-design]').forEach(b=>b.onclick=()=>{draft={...DESIGNS[b.dataset.design]};refresh();});
  el('gas-model').onchange=el('supply').onchange=el('fault').onchange=refresh;
  el('pin').onclick=()=>{base={...draft};refresh();message(l('已锁定 A。修改 B 后运行对照。','A locked. Adjust B and start the test.'));};
  el('reset').onclick=()=>{base={...STOCK};refresh();};
  el('reset').title=l('恢复标准基准','Restore stock reference');
  el('run').onclick=()=>run(false);el('channel').onchange=plot;
  el('archive').onclick=()=>exportJson(()=>archive,'roadster-design-runs.json');
  el('csv').onclick=()=>exportFile(()=>designCSV(archive.designStudy),'roadster-design.csv','text/csv;charset=utf-8');
  const packageDesign=()=>({schema:'roadster.assembly',version:1,base,draft,conditions:conditions()});
  function restore(data){
    if(data?.schema!=='roadster.assembly'||data.version!==1||!['finite','bench'].includes(data.conditions?.supplyMode)||![0,.5,1].includes(data.conditions.faultScale))throw Error('Invalid rig');
    const a=validateDesign(data.base),b=validateDesign(data.draft);
    // Reject imports that a range input would silently round to another value.
    for(const input of [a,b])for(const [key,field] of Object.entries(DESIGN_FIELDS)){
      const n=(input[key]-designBounds(key)[0])/field.step;
      if(Math.abs(n-Math.round(n))>1e-7)throw Error('Off-grid assembly value');
    }
    const gasModel=data.conditions.gasModel??'adiabatic';
    if(!AIR_MODELS.includes(gasModel))throw Error('Invalid tank model');
    buildDesign(a);buildDesign(b);const env=trialProtocol(data.conditions);el('gas-model').value=gasModel;
    for(const key of Object.keys(atmosphere))el(key).value=env[key];
    base=a;draft=b;el('supply').value=data.conditions.supplyMode;el('fault').value=data.conditions.faultScale;
  }
  el('inspect').onclick=()=>{
    try{buildDesign(draft);localStorage.setItem(KEY,JSON.stringify(packageDesign()));}
    catch{message(l('保存失败，无法打开三维检视。','Could not save the preview.'));return;}
    window.open('./vehicle-inspection.html?layout=draft','_blank','noopener');
  };
  el('save').onclick=()=>{
    try{buildDesign(draft);localStorage.setItem(KEY,JSON.stringify(packageDesign()));message(l('已将两套构型和试验条件保存在此浏览器。','Both designs and test conditions saved in this browser.'));}
    catch{message(l('保存失败，请检查参数或导出文件。','Could not save. Check the design or export a file.'));}
  };
  el('export').onclick=()=>exportJson(packageDesign,'roadster-assembly.json');
  el('import').onchange=async event=>{
    const f=event.target.files[0];if(!f)return;
    try{if(f.size>32000)throw Error();restore(JSON.parse(await f.text()));refresh();}
    catch{message(l('不是有效的装配方案，原方案未变。','Invalid design. Existing draft kept.'));}
    finally{event.target.value='';}
  };
  const canvas=el('plan');
  canvas.onpointerdown=e=>{
    const item=e.target.closest('[data-mount]');if(!item)return;
    drag=item.dataset.mount;
    if(drag==='payload'&&!draft.payloadKg){drag=null;return;}
    canvas.setPointerCapture(e.pointerId);e.preventDefault();
  };
  canvas.onpointermove=e=>{
    if(!drag||!canvas.hasPointerCapture(e.pointerId))return;
    const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(canvas.firstElementChild.getScreenCTM().inverse());
    for(const [axis,value] of [['X',pt.x],['Z',pt.y]]){
      const key=drag+'Arm'+axis;
      draft[key]=mix(Math.round(Math.abs(value))/100,...designBounds(key));
    }
    refresh();
  };
  canvas.onlostpointercapture=()=>drag=null;
  el('close').onclick=()=>root.close();
  function assemble(context){
    if(!available())return;
    const {params}=buildDesign(draft,conditions().supplyMode,conditions().gasModel);
    if(apply(params,context)!==false)root.close('applied');
  }
  el('apply').onclick=()=>assemble('city');
  el('lab').onclick=()=>assemble('lab');
  const frame=root.querySelector('.design-frame');
  function showDesign(next){
    planner.close();frame.hidden=false;
    root.setAttribute('aria-labelledby','rig-title');
    if(next){
      draft={...next};el('gas-model').value='heos';el('supply').value='finite';refresh();
      message(l('已把试飞构型带回 B。供气设为有限干空气，现场尚未改变。','Trial loaded as B with finite dry air. Live vehicle unchanged.'));
    }
    el('planner').focus({preventScroll:true});
  }
  function showPlanner(source){
    cancel();frame.hidden=true;
    root.setAttribute('aria-labelledby','ap-title');
    planner.open(source);
  }
  const planner=createApproachPanel({
    root,L:l,getDraft:()=>draft,available,redesign:showDesign,quit:()=>root.close(),
    review:async (record,practice)=>{await reviewPlan(record,practice);root.close('review');}
  });
  el('planner').onclick=()=>showPlanner('draft');
  root.oncancel=event=>{if(planner.busy)event.preventDefault();};
  root.onclose=()=>{
    cancel();planner.close();frame.hidden=false;root.setAttribute('aria-labelledby','rig-title');
    onClose(['applied','review'].includes(root.returnValue));
  };
  return {open(entry){
    if(!loaded){try{const raw=localStorage.getItem(KEY);if(raw)restore(JSON.parse(raw));}catch{}loaded=true;}
    root.returnValue='';root.showModal();
    if(!archive)refresh();else enable(true);
    if(entry==='planner'||entry==='planner-resume')showPlanner(entry==='planner'?'default':'resume');
  }};
}
