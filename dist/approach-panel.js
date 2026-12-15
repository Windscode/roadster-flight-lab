import {DESIGNS,buildDesign,volumeSummary} from './design-study.js';
import {PLAN_DEFAULTS,PLAN_LIMITS,approachCSV} from './flight-planner.js';
import {drawApproach} from './approach-chart.js';
import {exportJson,exportFile} from './export-download.js';

const f=(v,n=2)=>Number.isFinite(v)?(Math.abs(v)<.5*10**(-n)?0:v).toFixed(n):'—';
const signed=v=>(v>0?'+':'')+f(v,1);

// A self-contained design view. The frozen result and its hardware are kept
// separate from the editable draft. Nothing runs in the live scene unless the
// pilot explicitly selects an exact isolated replay.
export function createApproachPanel({root,L,getDraft,quit,redesign,review,available}){
 const host=document.createElement('section');
 host.className='approach-panel';host.hidden=true;root.append(host);
 let batch=null,index=0,worker=null,move=null,busy=false;
 const $=key=>host.querySelector('#ap-'+key);
 const option=(key,zh,en)=>'<option value="'+key+'">'+L(zh,en)+'</option>';
 const field=(key,zh,en)=>`<label class="ap-range"><span>${L(zh,en)}</span>
   <output for="ap-${key}" id="ap-${key}-out"></output>
   <input id="ap-${key}" type="range" step="1" min="${PLAN_LIMITS[key][0]}" max="${PLAN_LIMITS[key][1]}" value="${PLAN_DEFAULTS[key]}"></label>`;
 host.innerHTML=`
 <header>
   <div><small>FORUM / 8 M &nbsp; · &nbsp; FLIGHT PLANNER</small><h2 id="ap-title">${L('上城航线推演','Terrace flight planner')}</h2></div>
   <div class="design-actions">
     <button id="ap-editor">${L('返回设计','Airframe design')}</button>
     <button id="ap-close" aria-label="${L('关闭推演','Close planner')}">×</button>
   </div>
 </header>
 <div class="ap-grid">
  <div class="ap-inputs">
   <h3>${L('试飞条件','Test conditions')}</h3>
   <label>${L('飞行器','Airframe')}<select id="ap-design">
     ${option('sprint','短航 · 35 kWh','Sprint · 35 kWh')}
     ${option('draft','当前设计 B','Design B')}
     ${option('stock','标准车 · 200 kWh','Stock · 200 kWh')}
     ${option('endurance','续航 · 1500 L','Range · 1,500 L')}
     ${option('agile','轻量 · 400 L','Agile · 400 L')}
     ${option('compact','紧凑 · 300 L','Compact · 300 L')}
     ${option('survey','勘测 · 250 kg 载荷','Survey · 250 kg payload')}
   </select></label>
   <div class="ap-spec" id="ap-spec"></div>
   <label>${L('试验方式','Experiment')}<select id="ap-mode">
     ${option('compare','两种进场方式 A / B','A/B arrival strategies')}
     ${option('roads','干湿双路面 · 下降时机','Descent point · dry and wet')}
     ${option('pressure','起始压力扫描','Charge pressure sweep')}
   </select></label>
   <p id="ap-protocol"></p>
   <label>${L('轮胎路面','Tyre surface')}<select id="ap-surface">
     ${option('dry','干地','Dry')}${option('wet','湿地','Wet')}
   </select></label>
   ${field('speedMps','滑跑目标','Ground speed target')}
   ${field('descentOffsetM','开始下降 · 相对门心','Start descent · relative to gate')}
   <div class="ap-buttons"><button id="ap-run" class="rig-primary"></button><button id="ap-stop">${L('取消','Cancel')}</button></div>
   <details><summary>${L('控制逻辑与限制','Control logic and limits')}</summary>
    <p>${L('上城平台高 8 m。静止制动 2 秒后开始计时，滑跑 22 m 后请求 4 m 相对高度。空中跟踪 15 m/s，按 v² / (2a) 估计制动距离，a 取 6 m/s² 和轴向喷口额定推力除以瞬时质量中的较小值。阀门、压力、阻力与接地最终决定实际运动。','From rest on the 8 m terrace, allow 2 s to settle. Drive 22 m and request 4 m above the start. Airspeed command along +Z is 15 m/s. Braking uses v² / (2a), with nominal deceleration capped at 6 m/s² or rated axial force divided by current mass. Valves, pressure, drag and contact decide the trajectory.')}</p>
    <p>${L('B 在指定位置开始持续请求下降，首次接地后切回驾驶并制动。负值表示门前。无风、无故障、默认轮胎控制。只改变充气量时罐体质量固定，未计算耐压强度或装配可行性。','B commands descent at the selected position, then switches to wheel braking at first contact. Negative offsets are before the gate. No wind or faults. Stock tyre controls. Changing charge pressure keeps tank mass fixed. Vessel strength and fit are outside this model.')}</p>
   </details>
  </div>
  <div class="ap-output">
   <div class="ap-titlebar"><h3>${L('侧视航迹','Side elevation')}</h3><small>120 Hz &nbsp; / &nbsp; HEOS · 50 bar</small></div>
   <div class="ap-plot" id="ap-chart"></div>
   <div id="ap-scrub" hidden>
    <input id="ap-sample" type="range" min="0" step="1" aria-label="${L('时序样本','Trace sample')}">
    <output id="ap-readout" for="ap-sample"></output>
   </div>
   <p id="ap-guide"></p><div id="ap-scores"></div>
   <div id="ap-detail" hidden></div>
   <p class="ap-screen">${L('额外筛选要求任务完成，停稳误差 ≤ 1.5 m，触地前垂速绝对值 ≤ 1 m/s，可供气 ≥ 10 kg。结论只适用于这些试点。轨迹每 0.05 秒采样并保留末步。统计使用全部物理步。','Additional screen requires task completion, final error ≤ 1.5 m, |vertical speed| before contact ≤ 1 m/s and usable air ≥ 10 kg. Results cover sampled points only. Curves sample every 0.05 s plus the terminal step. Metrics use all physics steps.')}</p>
  </div>
 </div>
 <footer>
  <p id="ap-status" role="status"></p>
  <div class="ap-export">
    <button id="ap-csv">${L('全组 CSV','Batch CSV')}</button>
    <button id="ap-json">${L('本次记录 JSON','Run JSON')}</button>
    <button id="ap-load">${L('带回设计 B','Load as B')}</button>
    <button id="ap-practice">${L('我来试飞','Fly it')} ↗</button>
    <button id="ap-watch" class="rig-primary">${L('三维复盘','3D replay')} ↗</button>
  </div>
 </footer>`;
 const current=()=>batch?.cases[index];
 const design=()=>({...($('design').value==='draft'?getDraft():DESIGNS[$('design').value])});
 const settings=()=>({speedMps:+$('speedMps').value,descentOffsetM:+$('descentOffsetM').value,surface:$('surface').value});
 const status=message=>{$('status').textContent=message;};
 function controls(){
   const running=!!worker;
   $('run').disabled=running||busy;
   $('run').textContent=running?L('计算中…','Running…'):L('开始推演 →','Run trials →');
   $('stop').disabled=!running||busy;
   $('surface').disabled=$('mode').value==='roads'||busy;
   for(const k of ['design','mode','speedMps','descentOffsetM','editor','close'])$(k).disabled=busy;
   for(const k of ['json','csv','load','watch','practice'])$(k).disabled=!batch||busy||running;
   if(!available())$('practice').disabled=$('watch').disabled=true;
 }
 function setup(){
   const s=settings(),d=design(),mode=$('mode').value;
   $('speedMps-out').textContent=s.speedMps+' m/s';
   $('descentOffsetM-out').textContent=signed(s.descentOffsetM)+' m';
   $('protocol').textContent=mode==='roads'?
     L('在门前和门后选多个位置开始下降。两种路面都达标后，按较耗气的一侧选出用气最少的时机。','Test descent points on both surfaces. Among pairs passing both, select the lowest worst-case gas use.'):mode==='pressure'?
     L('仅改变充气压力。比较 250–600 bar 及当前值，找出符合额外筛选的最低试点。','Only charge pressure varies. Find the lowest sampled pressure passing the screen in 250–600 bar plus the selected charge.'):
     L('A 先减速至近悬停再自动着陆。B 在前进中下降，接地后用轮胎制动。两次使用同一辆车和同一起点。','A slows nearly to hover before auto landing. B descends while moving and brakes on wheels. Same vehicle and start.');
   const space=volumeSummary(d);
   $('spec').classList.toggle('warning',space.excessL>0||space.conflicts.length>0);
   try{
    const {params}=buildDesign(d,'finite','heos');
    $('spec').textContent=f(params.dryMass,0)+' kg '+L('空车','dry')+' · '+d.tankLitres+' L · '+d.initialPressureBar+' bar\n'+
     L('有限干空气 · 50 bar 隔离','Finite dry air · isolated at 50 bar')+
     (space.excessL>0?'\n'+L('超过毛舱容上界 ','Gross volume exceeded by ')+f(space.excessL,0)+' L':'')+
     (space.conflicts.length?'\n'+L('载荷点进入预留区','Load in reserved space'):'');
   }catch(error){$('spec').textContent=error.message;}
 }
 function stop(){
   worker?.terminate();worker=null;controls();
 }
 function invalidate(){
   batch=null;index=0;stop();setup();status(L('独立试飞，不改变现场或排行榜。','Isolated trial. Live scene and rankings are unchanged.'));
   $('scores').replaceChildren();$('detail').hidden=$('scrub').hidden=true;
   move=drawApproach($('chart'),null,0,L);
   $('guide').textContent=L('从左向右飞行。穿过青色门后，在绿色范围内着陆并停稳。','Fly left to right. Cross the cyan gate, then land and stop inside the green zone.');
 }
 function trace(i){
   const row=current()?.series[i];if(!row)return;
   $('sample').value=i;move(row);
   $('readout').replaceChildren(...[f(row.timeS,3)+' s','Z '+f(row.zM,1)+' m','Y '+f(row.cgM)+' m',
     L('前速 ','Fwd ')+f(row.forwardMps)+' m/s',L('垂速 ','Climb ')+f(row.verticalMps)+' m/s',
     L('可用 ','Usable ')+f(row.usableKg,1)+' kg'].map(text=>{const span=document.createElement('span');span.textContent=text;return span;}));
 }
 function select(i,reset=true){
   index=i;
   const c=current(),m=c.metrics;
   move=drawApproach($('chart'),batch,i,L);
   $('scrub').hidden=false;
   $('sample').max=c.series.length-1;
   trace(Math.min(c.series.length-1,Math.round((c.record.summary.firstContact?.timeS??m.durationS)*20)));
   for(const btn of $('scores').querySelectorAll('button'))btn.setAttribute('aria-pressed',String(+btn.dataset.case===i));
   const reason={
    stable_platform_landing:L('已在平台停稳','Stable on platform'),
    landing_outside_platform_zone:L('在着陆区外接地','Outside landing zone'),
    hard_or_tilted_landing:L('触地过快或倾角超限','Hard or tilted touchdown'),
    missed_takeoff_strip:L('超出起飞区','Missed takeoff strip'),
    contact_before_gate:L('穿门前接地','Contact before gate'),
    gate_envelope_miss:L('包络超出门框','Gate envelope missed'),
    hull_collision:L('车身碰撞','Body contact'),
    task_timeout:L('任务超时','Task timed out')
   }[m.reason]??m.reason;
   const lock=m.cutoffS===null?'':L(' · 供气截止 ',' · Isolation ')+f(m.cutoffS,2)+' s';
   const touch=m.touchForwardMps===null?'':L(' · 接地前速 ',' · Wheel contact ')+f(m.touchForwardMps)+' m/s';
   $('detail').hidden=false;
   $('detail').textContent=reason+lock+touch+L(' · 净用电 ',' · Net ')+f(m.netWh,1)+' Wh'+
     L(' · 留罐 ',' · Trapped ')+f(m.isolatedKg,1)+' kg';
   status(L('当前第 ','Selected ')+(i+1)+' / '+batch.cases.length+L(' 次 · 记录可在上城挑战导入',' · Reopen JSON in the city challenge'));
   if(reset)$('scores').scrollTop=0;
   controls();
 }
 function show(){
   const mode=batch.mode,s=batch.selection;
   $('scores').dataset.mode=mode;
   const title=mode==='compare'?L('选择一行查看数据或重放。圆点表示完成，叉号表示失败。','Choose a run for details or replay. Circle = completed, cross = failed.'):
     !s?L('没有满足额外筛选的试点。','No point passed the additional screen.'):
     mode==='roads'?L('双路面用气最少的合格试点，下降偏移 ','Lowest worst-case gas use among passing road pairs at ')+signed(s.value)+' m · '+f(s.maxGasKg,1)+' kg':
     L('满足额外筛选的最低起始压力试点为 ','Lowest sampled charge passing the screen is ')+s.value+' bar';
   $('guide').textContent=title;
   const labels=[L('工况','Case'),L('任务','Task'),L('时间','Time')+' / s',L('触地垂速','Contact')+' / m/s',L('停稳差','Stop')+' / m',L('耗气','Used')+' / kg',L('可用','Left')+' / kg'];
   const heading='<tr>'+labels.map(a=>'<th>'+a+'</th>').join('')+'</tr>';
   const rows=batch.cases.map(({method,metrics:m,plan:p,design:d},i)=>{
    const name=mode==='compare'?(method==='rolling'?L('B 滑降','B Rolling'):L('A 悬停','A Hover')):
      mode==='roads'?(p.surface==='dry'?L('干 ','Dry '):L('湿 ','Wet '))+signed(p.descentOffsetM)+' m':d.initialPressureBar+' bar';
    const done=m.status==='completed';
    return '<tr data-run="'+i+'"><td><button data-case="'+i+'">'+name+'</button></td><td class="'+(done?'ap-done':'ap-failed')+'">'+
      (done?L('完成','Done'):L('失败','Failed'))+(m.screened?' ✓':'')+'</td>'+
      [f(m.durationS),f(m.touchdownMps),f(m.landingErrorM),f(m.gasUsedKg,1),f(m.usableKg,1)].map((n,j)=>'<td data-label="'+labels[j+2]+'">'+n+'</td>').join('')+'</tr>';
   });
   $('scores').innerHTML='<table><thead>'+heading+'</thead><tbody>'+rows.join('')+'</tbody></table>';
   select(s?.indices[0]??(mode==='compare'?1:0));
 }
 function run(){
   invalidate();
   const active=worker=new Worker(new URL('./flight-planner-worker.js',import.meta.url),{type:'module'});
   controls();
   status(L('建立独立城市场景，按 120 Hz 积分…','Preparing isolated city and running at 120 Hz…'));
   active.onmessage=({data})=>{
     if(worker!==active)return;
     if(data.done){status(L('已完成 ','Completed ')+data.done+' / '+data.total);return;}
     stop();
     if(data.error){status(data.error);return;}
     batch=data.batch;show();
     if(window.matchMedia?.('(max-width:850px)').matches)host.querySelector('.ap-output').scrollIntoView({block:'start'});
   };
   active.onerror=()=>{if(worker===active){stop();status(L('试飞工作线程未能执行。','Flight worker unavailable.'));}};
   active.postMessage({design:design(),settings:settings(),mode:$('mode').value});
 }
 $('chart').addEventListener('sample',e=>trace(e.detail));
 $('sample').oninput=e=>trace(+e.target.value);
 $('scores').onclick=e=>{
   const row=e.target.closest('[data-run]');if(row&&!busy)select(+row.dataset.run,false);
 };
 for(const k of ['design','mode','surface','speedMps','descentOffsetM'])$(k).oninput=invalidate;
 $('run').onclick=run;
 $('stop').onclick=()=>{stop();status(L('推演已取消，现场不变。','Cancelled. Live scene unchanged.'));};
 $('csv').onclick=()=>{if(batch)exportFile(()=>approachCSV(batch),'roadster-approach-'+batch.mode+'.csv','text/csv;charset=utf-8');};
 $('json').onclick=()=>{const c=current();if(c)exportJson(()=>c.record,'roadster-approach-'+c.method+'-'+(index+1)+'.json');};
 $('load').onclick=()=>{if(current())redesign(current().design);};
 $('editor').onclick=()=>redesign();
 $('close').onclick=()=>quit();
 const launch=async practice=>{
   if(!current()||busy||!available())return;
   const record=current().record;
   busy=true;controls();status(L('正在还原原始状态…','Restoring original state…'));
   try{await review(record,practice);}
   catch(error){status(error.message);}
   finally{busy=false;controls();}
 };
 $('watch').onclick=()=>launch(false);
 $('practice').onclick=()=>launch(true);
 return {
   open(source){
     host.hidden=false;
     if(source==='resume'&&batch){select(index,false);$('watch').focus({preventScroll:true});return;}
     $('design').value=source==='draft'?'draft':'sprint';
     $('mode').value='compare';
     $('surface').value='dry';
     for(const k of Object.keys(PLAN_LIMITS))$(k).value=PLAN_DEFAULTS[k];
     run();$('design').focus({preventScroll:true});
   },
   close(){stop();host.hidden=true;},
   get busy(){return busy;},get visible(){return !host.hidden;}
 };
}
