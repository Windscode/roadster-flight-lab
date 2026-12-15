import {getLanguage,setLanguage} from './i18n.js';
import {exportFile,exportJson} from './export-download.js';
import {AIRFRAME_PARTS,AIRFRAME_LIMITS,airframePreset,analyzeAirframe} from './airframe-lab.js';
import {FRAME_HZ,SAMPLE_INTERVAL,FRAME_SCHEMA,SENSOR_FRAME_SCHEMA,sensorStudy,ARCHIVE_LIMIT,FrameTrial,frameCsv,defaultProgram,nominalValves,validateRecipe,sampleIndex} from './frame-protocol.js';
import {FrameProject,presetFor} from './frame-project.js';
import {fromLink,linkFor,fromWorkshop,benchPreview} from './range-bridge.js';
import {readDraft,saveDraft,readRecords,addRecord} from './frame-archive.js';
import {sensorCsv} from './frame-sensing.js';
import {RECIPE_SCHEMA,SENSOR_RECIPE_SCHEMA,recipeSchema,designFile,frameGLB,calculate} from './frame-files.js';
import {createViewport} from './frame-studio-scene.js';
import * as ui from './frame-panels.js';
import {L,f} from './frame-panels.js';

const $=id=>document.getElementById(id),all=sel=>[...document.querySelectorAll(sel)];
const setPressed=(node,on)=>node.setAttribute('aria-pressed',String(!!on));
const stage=$('stage'),panel=$('inspector'),setup=$('flight-fields');
const modes=all('[data-mode]'),pages=all('[data-page]'),flags={axes:false,center:true,snap:.05,follow:true,mass:false};
let fieldPlan=null;
let viewport,project,mode='build',analysis,preview,afterLoss,trial,paused=false,rate=1;
let rows=[],a=null,b=null,verified=null,playing=false,playStep=0,plot=null;
let busy=false,prevTick=0,accumulator=0,lastPaint=0,toastTimer,archiveAvailable=true,draftOK=true;
const warn=msg=>notify(msg,true);
function notify(msg,error=false){
  const node=$('alert');node.hidden=false;node.dataset.error=String(error);node.textContent=msg;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{node.hidden=true;},error?7000:4100);
}
function clearNotice(){
  clearTimeout(toastTimer);$('alert').hidden=true;
}
function status(){
  if(project){
    const active=mode==='review'&&b?b.result:project.current;
    $('to-range').href=linkFor('flight-range.html',fromWorkshop(active,'hop',fieldPlan));
  }
  const message=busy?L('正在计算…','Solving…'):
    !draftOK?L('当前草稿仅在此页保留，请导出','Session only. Export to keep your design.'):
    !archiveAvailable?L('记录仅保留到关闭页面，请导出','Local history unavailable. Export before closing.'):
    mode==='review'?L('最近 12 次试飞保存在此浏览器','Last 12 trials saved in this browser'):
    L('构型和试验条件已保存在此浏览器','Design and test settings saved in this browser');
  $('project-state').textContent=message;
  $('project-state').dataset.grade=draftOK&&archiveAvailable?'':'warn';
}
function failure(err){
  warn(err.message==='capacity'?L('此类部件已达上限。','Part limit reached.'):
    L('操作未完成，已保留现有设计。','Action incomplete. Existing design retained.')+' '+err.message);
}
function save(){
  try{saveDraft(project.current);draftOK=true;}catch{draftOK=false;}
  status();
  $('undo').disabled=!project.undoStack.length;
  $('redo').disabled=!project.redoStack.length;
}
function translate(){
  setLanguage(getLanguage(),{persist:false});
  for(const node of all('[data-en]')){
    node.dataset.zh??=node.textContent;
    node.textContent=L(node.dataset.zh,node.dataset.en);
  }
  document.title=L('机架试验台','Airframe studio')+' · Roadster Flight Lab';
  $('language').value=getLanguage();
  $('no-model').textContent=L('三维视图不可用。仍可在部件清单中装配、计算和对照。','3D view unavailable. Use the parts list to build, calculate and compare.');
}
function showPanel(id){
  document.body.dataset.panel=id;
  const names={
    build:[L('构型与部件','Parts'),L('当前部件','Inspector')],
    fly:[L('试验条件','Setup'),L('飞行与出力','Flight')],
    review:[L('试飞记录','Records'),L('试验结果','Results')]
  }[mode];
  all('[data-choose]').forEach((el,i)=>{
    el.textContent=names[i];setPressed(el,el.dataset.choose===id);
  });
}
function setView(name){
  viewport?.home(name);
  all('[data-view]').forEach(el=>setPressed(el,el.dataset.view===name));
}
function paintButtons(){
  $('next-actions').innerHTML=mode==='review'&&!b?
    ui.button('demo',L('运行偏载对照','Compare load placement'),'primary',busy):
    ui.actions(mode,trial,paused,busy);
  for(const el of modes)el.disabled=!!trial||busy;
  $('read').disabled=!!trial||busy;
  $('save').disabled=!!trial||busy;
  $('language').disabled=busy;
  if(setup.elements[0])setup.elements[0].disabled=!!trial||busy;
}
function maintainScroll(node,content){
  const before=node.scrollTop,open=[...node.querySelectorAll('details[open]')].map(n=>n.id);
  node.innerHTML=content;
  for(const id of open)if(id&&$(id))$(id).open=true;
  node.scrollTop=before;
}
function analyse(){
  const {design,program}=project.current;
  analysis=analyzeAirframe(design,{mode:program.mode});
}
function paintTree(){
  const {design,id}=project.current;
  maintainScroll($('tree'),ui.tree(design,analysis,id));
  $('layouts').value=presetFor(design);
  for(const btn of all('[data-add]')){
    btn.disabled=btn.dataset.add==='payload'?design.payloads.length>=AIRFRAME_LIMITS.maxPayloads:
      design.nozzles.length>=AIRFRAME_LIMITS.maxNozzles;
  }
}
function picked(id){
  if(mode!=='build')return;
  project.select(id);
  viewport?.select(id);
  for(const el of all('[data-item]'))setPressed(el,el.dataset.item===id);
  const {design,azimuth}=project.current;
  panel.innerHTML=ui.inspector(design,analysis,id,azimuth);panel.scrollTop=0;
  showPanel('details');
}
function paintEditor(fit=false,previewOnly=false){
  const {design,id,azimuth}=project.current;
  analyse();paintTree();
  $('meters').innerHTML=ui.meters(analysis);
  if(!previewOnly){
    maintainScroll(panel,ui.inspector(design,analysis,id,azimuth));
  }else{
    maintainScroll($('trim'),ui.staticDetails(analysis,id,design));
    const n=project.part;
    if(!n)$('charge-mass').textContent=f(analysis.gasKg,2);
    if(n&&!n.kind){
      $('edge').textContent=f(Math.cbrt(n.massKg/AIRFRAME_PARTS.payload.densityKgM3),3);
      $('part-mass').textContent=n.massKg;
    }
  }
  viewport?.assemble(design,{fit});viewport?.edit(true);viewport?.select(id);
  viewport?.show(null,analysis.centerOfMass);
}
const stageEvents={
  pick:picked,begin:()=>project.begin(),
  move:(id,position)=>{
    if(id!==project.current.id)return;
    project.update((state,part)=>{part.position=position;});
    paintEditor(false,true);
    for(const axis of ['x','y','z']){
      const key='mount-'+axis;
      $(key).value=position[axis];
      panel.querySelector('[data-range="'+key+'"]').value=position[axis];
    }
  },
  end:cancel=>{
    project.end(cancel);paintEditor();save();
  }
};
function phase(t,text,recording=false){
  $('phase').textContent='T + '+f(t,2)+' s';
  $('stage-state').textContent=text;
  $('capture-hud').dataset.recording=String(recording);
}
function paintFlight(t,ready=false){
  $('running').innerHTML=ui.liveMeters(t);
  const p=project.current.program;
  maintainScroll(panel,ui.flightPanel(t,p,afterLoss,ready));
  phase(t.simTime,ready?L('待试飞','Ready'):paused?L('已暂停','Paused'):ui.describeStatus(t.status),!paused&&!ready);
}
function prepareFlight({keepForm=false,fit=false}={}){
  const {design,program:p}=project.current;
  if(!keepForm)maintainScroll(setup,ui.programForm(design,p));
  preview=new FrameTrial(project.current);
  afterLoss=p.loss?analyzeAirframe(design,{mode:p.mode,fault:{id:p.loss.id,scale:p.loss.scale}}):null;
  viewport?.edit(false);viewport?.assemble(design,{fit});
  viewport?.show(preview.current,preview.current.centerOfMass);
  paintFlight(preview.current,true);paintButtons();
}
const sensorAxis=()=>$('metric').value.startsWith('sense-');
const maxStep=()=>Math.max(sensorAxis()?0:a?.result.summary.steps??0,b?.result.summary.steps??0);
function moveTo(step){
  if(!b)return;
  const r=b.result,ref=a?.result;
  playStep=Math.max(0,Math.min(step,maxStep()));
  const active=playStep<=r.summary.steps;
  const t=r.samples[sampleIndex(r,playStep)];
  const other=ref&&playStep<=ref.summary.steps?ref.samples[sampleIndex(ref,playStep)]:null;
  const now=active?t:other;
  $('seek').value=now.step;$('time-now').value=f(now.simTime,2)+' s';
  phase(now.simTime,active?ui.describeStatus(t.status):L('B 已结束','B ended'));
  viewport?.show(t,t.centerOfMass,r.samples,ref?.samples,other);
  plot?.render(active?t:null,other);
}
function redrawChart(){
  if(mode!=='review'||!b)return;
  const enabled=!!b.result.program.sensors;
  for(const el of all('#metric [data-sensing]'))el.hidden=el.disabled=!enabled;
  if(!$('metric').value||!enabled&&sensorAxis())$('metric').value='positionErrorM';
  $('seek').max=maxStep();
  plot=ui.plot($('chart'),a?.result,b.result,$('metric').value);
  moveTo(playStep);
}
function play(value){
  playing=!!value;
  $('scrub-play').textContent=playing?L('暂停','Pause'):L('播放','Play');
}
function paintReview(fit=false){
  play(false);
  $('history-note').textContent=L('点击记录作为 B，按 A 固定对照。','Pick a flight for B. Pin A to compare.');
  maintainScroll($('history'),ui.history(rows,a,b,busy));
  $('timeline').hidden=!b;$('rate').hidden=!b;$('capture-hud').hidden=!b;
  viewport?.edit(false);
  if(!b){
    viewport?.assemble(project.current.design,{fit});
    viewport?.show(null,analysis.centerOfMass);
    panel.innerHTML=`<section class="block"><h2>${L('从两次试飞开始','Compare two flights')}</h2>
      <p>${L('还没有试飞记录。用同一对载荷，比较对称与重心越界构型。两次均使用外接恒压气源悬停 6 秒。','No records yet. Try the same cargo blocks in two different positions. Both runs command a six-second hover on external air.')}</p></section>`;
  }else{
    viewport?.assemble(b.result.design,{fit});
    maintainScroll(panel,ui.comparison(a,b,verified));
    redrawChart();
  }
  paintButtons();status();
}
function workspace(next,{fit=false,tab}={}){
  if(trial||busy)return;
  viewport?.cancelDrag();
  mode=next;play(false);
  document.body.dataset.workspace=mode;
  for(const node of modes)setPressed(node,node.dataset.mode===mode);
  for(const node of pages)node.hidden=node.dataset.page!==mode;
  document.querySelector('[data-flag=follow]').hidden=mode==='build';
  $('capture-hud').hidden=$('rate').hidden=mode==='build';
  showPanel(tab||(mode==='build'||mode==='fly'?'list':'details'));
  panel.scrollTop=0;
  if(mode==='build')paintEditor(fit);
  if(mode!=='review')verified=null;
  if(mode==='fly')prepareFlight({fit});
  if(mode==='review')paintReview(fit);
  paintButtons();status();
}
function record(result){
  const entry={result,time:Date.now()};
  rows.unshift(entry);
  if(rows.length>ARCHIVE_LIMIT)rows.length=ARCHIVE_LIMIT;
  if(!a||!rows.includes(a))a=rows.includes(b)?b:null;
  b=entry;verified=null;playStep=result.summary.steps;
  if(result.program.sensors)$('metric').value='sense-position';
  if(archiveAvailable)addRecord(entry).catch(()=>{archiveAvailable=false;status();});
}
function begin(){
  if(mode!=='fly'||trial||busy)return;
  clearNotice();trial=new FrameTrial(project.current);paused=false;
  accumulator=0;prevTick=performance.now();lastPaint=0;
  paintButtons();showPanel('details');
}
function pause(on){
  if(!trial)return;
  paused=on;prevTick=performance.now();
  paintButtons();paintFlight(trial.current);
}
function complete(){
  if(!trial||!trial.current.step)return;
  record(trial.finish());trial=null;paused=false;workspace('review');
}

async function exclusive(task){
  if(busy||trial)return;
  busy=true;play(false);paintButtons();status();
  for(const n of [panel,$('history'),$('tree'),$('append-part'),stage])n.inert=true;
  $('layouts').disabled=true;
  let next=null;
  try{next=await task();}
  catch(err){failure(err);}
  finally{
    busy=false;paintButtons();status();
    for(const n of [panel,$('history'),$('tree'),$('append-part'),stage])n.inert=false;
    $('layouts').disabled=false;
    if(next)workspace(next,{fit:true});
  }
}
function demonstration(key){
  return exclusive(async()=>{
    const layout=name=>({design:airframePreset(name),program:defaultProgram()});
    const [x,y]=key.startsWith('sense-')?sensorStudy(key.slice(6),project.current):
      [layout('balanced'),layout(key==='loss-demo'?'hex':key==='demo'?'overload':'balanced')];
    if(key==='loss-demo'){
      for(const recipe of [x,y]){
        recipe.program.loss={id:recipe.design.nozzles[0].id,atStep:2*FRAME_HZ,scale:0};
      }
    }else if(key==='trim-demo'){
      x.program.control='direct';
      x.program.valves=nominalValves(x);
    }
    const pair=await Promise.all([x,y].map(recipe=>calculate({recipe})));
    for(const {result} of pair)record(result);
    a=rows[1];$('metric').value=key==='sense-drift'?'sense-position':'positionErrorM';
    return 'review';
  });
}
function download(kind){
  $('exports').close();
  const recipe=mode==='review'&&b?b.result:project.current;
  if(kind==='design')exportJson(designFile(recipe),'roadster-frame.json');
  if(kind==='model'){
    const snapshot=validateRecipe(recipe);
    exportFile(()=>frameGLB(snapshot),'roadster-frame.glb','model/gltf-binary');
  }
  if(!b)return;
  const r=b.result;
  if(kind==='trial')exportJson(r,'flight-'+b.time+'.json');
  if(kind==='sensors'&&r.sensorLog)exportFile(()=>sensorCsv(r),'sensors-'+b.time+'.csv','text/csv;charset=utf-8');
  if(kind==='samples')exportFile(()=>frameCsv(r),'flight-'+b.time+'.csv','text/csv;charset=utf-8');
}
async function importFile(file){
  if(file.size>10*1024*1024)throw Error(L('文件超过 10 MB。','File exceeds 10 MB.'));
  const raw=JSON.parse(await file.text());
  if([FRAME_SCHEMA,SENSOR_FRAME_SCHEMA].includes(raw?.schema)){
    const {result,verdict}=await calculate({check:raw});
    if(verdict.status==='diverged')throw Error(L('重算不一致。','Reproduction diverged.')+' '+verdict.firstDifference);
    record(result);verified=verdict;return 'review';
  }
  const bare=raw?.schema==='roadster-airframe-1';
  if(!bare&&(![RECIPE_SCHEMA,SENSOR_RECIPE_SCHEMA].includes(raw?.schema)||!raw.program||recipeSchema(raw.program)!==raw.schema))
    throw Error(L('无法识别文件。','Unrecognised file.'));
  const proposal=bare?{design:raw,program:defaultProgram()}:raw;
  project.replace(proposal);save();
  notify(L('已载入构型，可撤销。','Design loaded. Undo is available.'));
  return 'build';
}
function modify(fn,{fit=false,select=true}={}){
  if(mode!=='build'||busy)return;
  const {loss:prior,sensors}=project.current.program;
  try{
    fn();clearNotice();save();paintEditor(fit);
    if(select)showPanel('details');
    const notes=[];
    if(prior&&!project.current.program.loss)
      notes.push(L('原故障喷口不在当前构型，已清除故障条件。','The missing nozzle was removed from the test protocol.'));
    if(sensors&&sensors.mountId!=='core'&&project.current.program.sensors?.mountId==='core')
      notes.push(L('测点已回到中心舱。','Sensor mount reset to the pod.'));
    if(notes.length)notify(notes.join(' '));
  }catch(err){failure(err);}
}
function command(key){
  if(busy)return;
  if(key==='next')return workspace('fly');
  if(key==='start')return begin();
  if(key==='pause')return pause(!paused);
  if(key==='end')return complete();
  if(key==='solve')return exclusive(async()=>{
    const {result}=await calculate({recipe:validateRecipe(project.current)});
    record(result);return 'review';
  });
  if(['sense-studies','sense-gallery'].includes(key)){
    clearNotice();play(false);$('sense-studies').showModal();return;
  }
  if(['demo','trim-demo','loss-demo','sense-current'].includes(key))return demonstration(key);
  if(key==='verify'&&b)return exclusive(async()=>{
    const source=b;
    const {result,verdict}=await calculate({check:source.result});
    if(verdict.status==='different-model'){record(result);a=source;}
    verified=verdict;
    if(verdict.status==='matched')notify(L('重算一致，已核对保存的样本和指标。','Verified retained samples and metrics.'));
    return 'review';
  });
  if(key==='edit-record'&&b){
    project.replace(b.result);save();workspace('build',{fit:true});return;
  }
  if(key==='remove')return modify(()=>project.remove(),{select:false});
  if(key.startsWith('mirror-')){
    const item=project.part;if(item)modify(()=>project.add(item.kind??'payload',key.at(-1)));return;
  }
  if(key.startsWith('face-'))return modify(()=>project.point(key.slice(5)));
  if(key==='feedforward'){
    if(!project.setTrim())return warn(L('没有可用的静态配平解。','No verified trim available.'));
    prepareFlight();save();notify(L('已填入健康初态的配平值。','Loaded nominal initial trim.'));
  }
}

// Keep active controls attached throughout Tab, focus transfer, and range
// changes. Replacing an ancestor on blur discards the next click in Chromium.
function refreshInputs(container,markup){
  const template=document.createElement('template');
  template.innerHTML=markup;
  for(const item of template.content.querySelectorAll('input')){
    const current=item.id?$(item.id):container.querySelector('[data-range="'+item.dataset.range+'"]');
    if(!current)continue;
    current.max=item.max;current.min=item.min;current.value=item.value;
  }
}
function fieldChange(field,previewOnly=false){
  if(busy||trial)return;
  const key=field.dataset.field??field.dataset.range;
  if(!key)return;
  const value=field.tagName==='SELECT'?field.value:field.valueAsNumber;
  const invalid=!field.checkValidity()||value===''&&key!=='failed'||typeof value==='number'&&!Number.isFinite(value);
  try{
    if(invalid)throw RangeError(L('请输入范围内的数值。','Enter a value within range.'));
    project.begin();project.setField(key,value);
    if(field.dataset.range)$(key).value=value;
    if(!previewOnly){project.end();clearNotice();save();}
    const numeric=field.tagName==='INPUT';
    if(mode==='build')paintEditor(false,numeric);
    else prepareFlight({keepForm:numeric});
    if(!numeric&&mode==='fly'){
      if(key==='sense-source'&&value!=='off')$('sensor-rig').open=true;
      $(key)?.focus({preventScroll:true});
    }
    if(numeric&&!previewOnly){
      const {design,id,azimuth,program}=project.current;
      if(mode==='build')refreshInputs(panel,ui.inspector(design,analysis,id,azimuth));
      else refreshInputs(setup,ui.programForm(design,program));
    }
  }catch(error){
    project.end(true);failure(error);
    if(mode==='build')paintEditor();else prepareFlight();
  }
}
for(const target of [panel,setup]){
  target.addEventListener('input',e=>{if(e.target.dataset.range)fieldChange(e.target,true);});
  target.addEventListener('change',e=>fieldChange(e.target));
}
setup.onsubmit=e=>e.preventDefault();
document.addEventListener('click',e=>{
  const node=e.target.closest('button');
  if(!node||node.disabled||busy)return;
  const d=node.dataset;
  try{
    if(d.mode)workspace(d.mode);
    else if(d.view)setView(d.view);
    else if(d.choose)showPanel(d.choose);
    else if(d.item)picked(d.item);
    else if(d.add)modify(()=>project.add(d.add),{fit:true});
    else if(d.flag){
      flags[d.flag]=!flags[d.flag];setPressed(node,flags[d.flag]);viewport?.flags(flags);
    }else if(d.study){
      $('sense-studies').close();demonstration('sense-'+d.study);
    }else if(d.act)command(d.act);
    else if(d.exportFrame)download(d.exportFrame);
    else if(d.pin!==undefined||d.use!==undefined){
      const row=rows[Number(d.pin??d.use)];
      if(d.pin!==undefined){
        if(a===row)a=null;
        else if(row===b){
          if(rows.length<2){notify(L('完成另一条试飞记录后即可对照。','Complete another flight to compare.'));return;}
          b=a??rows.find(x=>x!==row);a=row;
        }else a=row;
      }else if(row!==b){
        if(row===a)a=b;
        b=row;
      }
      verified=null;playStep=b.result.summary.steps;
      paintReview(true);showPanel('details');
    }
  }catch(error){failure(error);}
});
$('layouts').onchange=e=>modify(()=>project.preset(e.target.value),{fit:true});
$('undo').onclick=()=>modify(()=>project.undo(),{fit:true});
$('redo').onclick=()=>modify(()=>project.undo(true),{fit:true});
$('fit').onclick=()=>viewport?.frameCraft();
$('read').onclick=()=>$('open-file').click();
$('open-file').onchange=e=>{
  const file=e.target.files?.[0];e.target.value='';
  if(file)exclusive(()=>importFile(file));
};
$('save').onclick=()=>{
  for(const button of all('[data-export-frame]')){
    const kind=button.dataset.exportFrame;
    button.disabled=['trial','samples','sensors'].includes(kind)&&!b;
    if(kind==='sensors')button.hidden=!b?.result.sensorLog;
  }
  $('exports').showModal();
};
$('how').onclick=()=>{pause(true);play(false);$('guide').showModal();};
$('snap').onchange=e=>{flags.snap=Number(e.target.value);viewport?.flags(flags);};
$('rate').onclick=()=>{
  const choices=[1,2,4,.25,.5];rate=choices[(choices.indexOf(rate)+1)%choices.length];
  $('rate').textContent=rate+'×';
};
$('language').onchange=e=>{
  setLanguage(e.target.value);translate();
  if(!trial)workspace(mode,{tab:document.body.dataset.panel});
  else{
    showPanel(document.body.dataset.panel);
    setup.innerHTML=ui.programForm(project.current.design,project.current.program);
    paintButtons();paintFlight(trial.current);
  }
};
$('scrub-play').onclick=()=>{
  if(!b)return;
  if(playStep>=maxStep())moveTo(0);
  play(!playing);
};
$('seek').oninput=e=>{play(false);moveTo(e.target.valueAsNumber);};
$('seek').onkeydown=e=>{
  // One native tick would snap straight back to the same saved pose.
  const dir=['ArrowLeft','ArrowDown'].includes(e.key)?-1:['ArrowRight','ArrowUp'].includes(e.key)?1:0;
  if(!dir||!b)return;
  e.preventDefault();play(false);
  const i=e.target.valueAsNumber/SAMPLE_INTERVAL;
  moveTo((dir<0?Math.ceil(i)-1:Math.floor(i)+1)*SAMPLE_INTERVAL);
};
$('metric').onchange=redrawChart;
const chart=$('chart');
function seekChart(e){
  if(!plot||!b)return;
  play(false);moveTo(plot.seek(e.clientX-chart.getBoundingClientRect().left));
}
chart.onpointerdown=e=>{chart.setPointerCapture(e.pointerId);seekChart(e);};
chart.onpointermove=e=>{if(chart.hasPointerCapture(e.pointerId))seekChart(e);};
new ResizeObserver(redrawChart).observe(chart);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){pause(true);play(false);}
  prevTick=performance.now();
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&viewport?.cancelDrag()){e.preventDefault();return;}
  if(e.repeat||e.target.closest('input,select,dialog')||document.querySelector('dialog[open]')||busy)return;
  if((e.ctrlKey||e.metaKey)&&['KeyZ','KeyY'].includes(e.code)&&mode==='build'){
    e.preventDefault();modify(()=>project.undo(e.shiftKey||e.code==='KeyY'),{fit:true});
  }else if(e.code==='Space'&&trial){
    e.preventDefault();pause(!paused);
  }else if(e.code==='Space'&&mode==='review'&&b&&!e.target.closest('button')){
    e.preventDefault();$('scrub-play').click();
  }
});

function tick(now){
  requestAnimationFrame(tick);
  if(document.hidden)return;
  const seconds=Math.min(.1,Math.max(0,(now-prevTick)/1000));prevTick=now;
  if(trial&&!paused){
    try{
      accumulator+=seconds*FRAME_HZ*rate;
      while(accumulator>=1&&!trial.reason){trial.advance();accumulator--;}
      const t=trial.current;
      const stop=$('next-actions').querySelector('[data-act=end]');
      if(t.step&&stop?.disabled)stop.disabled=false;
      viewport?.show(t,t.centerOfMass,trial.samples);
      if(now-lastPaint>=70){paintFlight(t);lastPaint=now;}
      if(trial.reason)complete();
    }catch(error){
      trial=null;paused=false;workspace('fly');failure(error);
    }
  }else if(playing&&b){
    moveTo(playStep+seconds*rate*FRAME_HZ);
    if(playStep>=maxStep())play(false);
  }
  viewport?.render();
}
function describe(){
  return {mode,ready:true,paused,playing,rate,busy,selected:project.current.id,
    recipe:validateRecipe(project.current),analysis,afterLoss,view:viewport?.inspect()??null,
    status:trial?.current??(mode==='fly'?preview?.current:null),
    a:a?.result.summary,b:b?.result.summary,records:rows.length,verified};
}
async function init(){
  translate();
  let initial;
  try{initial=readDraft();}catch{draftOK=false;}
  project=new FrameProject(initial);
  try{
    viewport=createViewport(stage,stageEvents);
    if(!viewport.webgl){
      flags.mass=true;
      const button=stage.querySelector('[data-flag=mass]');
      setPressed(button,true);button.disabled=true;
      notify(L('已切换到质量图。装配、试飞和回放仍可使用。','Using the mass diagram. Build, flight and playback are available.'));
    }
  }
  catch(err){
    $('no-model').hidden=false;
    stage.querySelector('.stage-bar').hidden=true;
    stage.classList.add('headless');
    console.warn(err.message);
  }
  $('model').addEventListener('webglcontextlost',e=>{
    e.preventDefault();pause(true);play(false);
    warn(L('图形上下文已丢失，计算已暂停。','Graphics context lost. Trial paused.'));
  });
  $('model').addEventListener('webglcontextrestored',()=>{
    viewport?.dispose();viewport=createViewport(stage,stageEvents);viewport.flags(flags);
    if(trial){
      viewport.assemble(project.current.design,{fit:true});viewport.edit(false);
      viewport.show(trial.current,trial.current.centerOfMass,trial.samples);
    }else workspace(mode,{fit:true});
  });
  analyse();
  const params=new URLSearchParams(location.search);
  const preset=params.get('layout');
  try{fieldPlan=fromLink(location.hash);}catch{warn(L('试飞场链接无效，已保留原草稿。','Invalid range link. Existing draft retained.'));}
  if(fieldPlan||['balanced','offset','overload','hex'].includes(preset)){
    if(fieldPlan)project.replace(benchPreview(fieldPlan));else project.preset(preset);
    if((initial||fieldPlan)&&project.undoStack.length){
      draftOK=false;
      $('undo').disabled=false;
      notify(L('预览构型。首次修改会保存，可撤销回原草稿。','Preview. Edits save locally. Undo restores your previous draft.'));
    }
  }
  if(draftOK&&!initial)save();
  workspace('build',{fit:true});
  requestAnimationFrame(tick);
  try{
    const archive=await readRecords();
    rows=[...rows,...archive].slice(0,ARCHIVE_LIMIT);
    b??=rows[0];a??=rows[1];if(b)playStep=b.result.summary.steps;
    if(mode==='review')paintReview(true);
  }catch{archiveAvailable=false;}
  status();
  window.frameLab={getState:describe};
}
init().catch(error=>{failure(error);console.error(error);});
