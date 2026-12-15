import {setLanguage} from './i18n.js';
import {exportFile,exportJson,exportMotion} from './export-download.js';
import {airframePreset} from './airframe-lab.js';
import {sensorCsv} from './frame-sensing.js';
import {readDraft} from './frame-archive.js';
import {TEST_PLANS} from './range-program.js';
import {RangeRecording,rangePair,rangeCSV} from './range-record.js';
import {rangePlanFile,fromWorkshop,readFile,examplePair,calculate,archive,loadLibrary,bundle,inspect} from './range-files.js';
import {linkFor,fromLink} from './range-bridge.js';
import {rangeInputs} from './range-input.js';
import {createChart,at,bounds,signedStep,hz} from './range-chart.js';
import {createDiagram} from './range-diagram.js';
import {setup,readSetup,updateDetails,inspection,translate,$,all,L,f,mark} from './range-config.js';
import * as ui from './range-report.js';

const navigation=new URLSearchParams(location.search);
const modal=$('modal');
const chart=createChart(seek);
let chosen,preview,session=null,paused=false,idx=0,tracks=[],showTracks=false,page='plan',library=[];
let cursor=0,playing=false,carry=0,previous=0,painted=0,solve=null,storageOK=true;
let graphics=null,paper=null,ready=false,view='follow',quality='balanced',trail=true;
let dirty=0,renderId=0,toastTimer,gridReview=null;
const keys=rangeInputs({
  allowed:()=>!solve&&!modal.open&&!document.hidden,
  live:()=>!!session||showTracks,
  manual:()=>!!session?.trial.manual&&!paused,
  pause:toggle,
  changeView(){
    const choices=graphics?['follow','chase','gear','deck','diagram']:['diagram'];
    setView(choices[(choices.indexOf(view)+1)%choices.length]);
  }
});
const editing=()=>!session&&!showTracks;
const current=()=>session?{design:session.trial.design,program:session.trial.plan}:showTracks?tracks[idx].record:chosen;
const screen=()=>view==='diagram'?paper:graphics;
const sample=()=>{
  if(session)return session.last;
  if(!showTracks)return preview.last;
  const t=tracks[idx],frames=t.frames;
  return at(t,cursor)??(cursor<signedStep(frames[0])?frames[0]:frames.at(-1));
};
const isRunning=()=>!!session&&!paused||playing;
function message(text,error=false){
  clearTimeout(toastTimer);
  const e=$('toast');e.hidden=false;e.dataset.error=String(error);e.textContent=text;
  toastTimer=setTimeout(()=>{e.hidden=true;},error?7000:3800);
}
function fail(error){
  message(L('未完成操作。','Action incomplete. ')+' '+(error?.message??String(error)),true);
}
function dialog(title,body){
  $('content').innerHTML=`<div class="section-head"><h2>${title}</h2><button id="close">${L('关闭','Close')}</button></div>${body}`;
  $('close').onclick=()=>modal.close();
  modal.showModal();
}
function queue(){
  if(!renderId&&!document.hidden)renderId=requestAnimationFrame(tick);
}
function wake(){
  dirty=10;queue();
}
function mount(){
  const record=current(),rows=showTracks?tracks:[];
  $('to-studio').href=linkFor('frame-studio.html',record);
  paper?.mount(record,rows,idx);
  graphics?.mount(record,rows,idx);
  wake();
}
function setView(value){
  if(!graphics&&value!=='diagram')value='diagram';
  $('scene').hidden=value==='diagram';$('diagram').hidden=value!=='diagram';
  document.body.dataset.view=value;view=value;
  $('camera').value=value;
  $('sun').hidden=view==='diagram';
  if(value!=='diagram')graphics.view(value);
  screen()?.resize();wake();
}
function degrade(error){
  if(session&&!paused||playing)toggle();
  try{graphics?.dispose();}catch{}
  graphics=null;setView('diagram');
  $('camera').disabled=true;
  $('loading').hidden=true;
  if(error)console.warn('Flight range view',error.message);
  message(L('已切换正投影图。试飞、复算和导出仍可用。','Using the plot view. Flight, recomputation and export still work.'),true);
}
async function bootView(){
  paper=createDiagram($('diagram'),wake);
  paper.mount(current(),showTracks?tracks:[],idx);
  const canvas=$('scene');
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();degrade();});
  try{
    const ctx=canvas.getContext('webgl2',{antialias:true,alpha:false,depth:true,powerPreference:'high-performance'});
    if(ctx){
      const {createScene}=await import('./range-scene.js');
      graphics=createScene(canvas,ctx,{wake,quality,sun:$('sun').value});
      graphics.mount(current(),showTracks?tracks:[],idx);
      graphics.paths(trail);setView(view);
      graphics.draw(sample());
      $('loading').hidden=true;
    }else degrade();
  }catch(error){degrade(error);}
  new ResizeObserver(()=>{screen()?.resize();wake();}).observe($('stage'));
  new ResizeObserver(wake).observe($('chart'));
  ready=true;buttons();wake();
}

function buttons(){
  const live=!!session,plan=page==='plan',previewing=editing();
  document.body.dataset.state=solve?'solving':live?'live':showTracks?'review':'ready';
  $('plan-actions').hidden=!!solve||!plan;
  $('live-actions').hidden=!!solve||!live;
  $('other-actions').hidden=!!solve||live||plan;
  $('solver-actions').hidden=!solve;
  $('use').hidden=page!=='results';
  $('panels').inert=!!solve;
  for(const e of all('#pages button')){
    mark(e,e.dataset.page===page);
    e.disabled=live||!!solve||e.dataset.page==='results'&&!tracks.length;
  }
  $('import').disabled=live||!!solve;
  $('export').disabled=!!solve||live&&!paused;
  $('envelope').hidden=chosen?.program.control==='manual';
  $('reopen-grid').hidden=page!=='results'||!gridReview;
  for(const id of ['start','quick','compare','envelope'])$(id).disabled=!ready;
  const label=paused?L('继续','Resume'):L('暂停','Pause');
  $('live-pause').textContent=label;
  $('play').textContent=isRunning()?'Ⅱ':'▶';
  $('play').setAttribute('aria-label',isRunning()?L('暂停','Pause'):L('播放','Play'));
  $('play').disabled=previewing||!!solve;
  $('prev').disabled=previewing||live&&!paused||!!solve;
  $('next').disabled=previewing||live&&!paused||!!solve;
  if(live)$('prev').disabled=true;
  $('manual').hidden=!(session?.trial.manual&&!paused);
  $('steer-hint').hidden=$('manual').hidden;
  $('slots').hidden=!showTracks||tracks.length!==2;
  for(const e of all('[data-slot]')){mark(e,+e.dataset.slot===idx);e.disabled=!!solve;}
  $('full-controls').hidden=!document.body.classList.contains('expanded')||previewing;
  $('focus-play').textContent=live?label:isRunning()?L('暂停','Pause'):L('播放','Play');
  $('focus-end').hidden=!live;
  $('camera').disabled=!graphics;
}
function renderPanel(){
  for(const name of ['plan','results','history','live'])$(name).hidden=page!==name;
  if(page==='results')ui.results(tracks,idx,storageOK);
  if(page==='history')ui.library(library,storageOK,!!tracks.length);
  if(page==='live')ui.livePanel(session.trial,keys);
  document.body.dataset.page=page;
  buttons();
}
function bind(){
  if(showTracks)chart.bind(tracks);
  else if(session)chart.bind([session]);
  else chart.bind([],chosen.program);
  ui.events(showTracks?tracks[idx].record:null);
  if(session)$('events').innerHTML=`<small>${L('120 Hz 实时记录 · 结束后可逐步回放','120 Hz log · step through after finishing')}</small>`;
}
function openPage(next,resetScroll=true){
  page=next;playing=false;carry=0;keys.reset('page');
  if(page!=='history')showTracks=page==='results';
  if(editing())cursor=signedStep(preview.last);
  renderPanel();bind();mount();
  if(resetScroll)$('panels').scrollTop=0;
}
function display(frame){
  const previewing=editing(),track=showTracks?tracks[idx]:null;
  ui.readings(frame,current().program,{preview:previewing,paused:session&&paused,
    early:track&&cursor<signedStep(track.frames[0]),late:track&&cursor>signedStep(track.frames.at(-1)),step:cursor,index:idx,count:showTracks?tracks.length:1});
  if(session){
    ui.liveReadings(frame,session.trial);
    if(session.trial.manual)ui.pilotHint(frame,session.trial);
  }
  if(track){
    $('readout').textContent=`${f(cursor/hz,3)} s  /  ${f(bounds(tracks).end/hz,2)} s`;
    $('prev').disabled=!!solve||cursor<=bounds(tracks).start;
    $('next').disabled=!!solve||cursor>=bounds(tracks).end;
  }else $('readout').textContent=previewing?L('计划预览','Preview'):f(frame.time,3)+' s';
  chart.draw(cursor,!!session);
}

function flag(frame){
  const node=$('strike');
  const hit=frame.strike;
  const p=hit&&screen().project(hit.point);
  node.hidden=!p;
  if(!p)return;
  node.style.left=p.x+'px';node.style.top=p.y+'px';
  node.classList.toggle('flip',p.x>$('stage').clientWidth/2);
  node.firstElementChild.textContent=hit.id+'  ·  '+L('触地','Strike');
}
function tick(now){
  renderId=0;
  if(document.hidden)return;
  const dt=Math.max(0,Math.min(.075,(now-(previous||now))/1000));
  previous=now;
  if(session||showTracks)keys.poll();
  if(isRunning()){
    carry+=dt*hz*Number($('rate').value);
    const count=Math.floor(carry);carry-=count;
    if(session){
      for(let j=0;j<count&&session&&!session.done;j++)session.tick(keys.axes());
      if(session?.done)finish();
      else if(session)cursor=signedStep(session.last);
    }else if(showTracks){
      const {end}=bounds(tracks);
      cursor=Math.min(end,cursor+count);
      if(cursor===end){playing=false;buttons();wake();}
    }
  }
  if(isRunning()||dirty>0){
    const frame=sample();
    if(!isRunning()||now-painted>45){
      display(frame);painted=now;
    }
    if(ready){
      try{screen().draw(frame,isRunning());flag(frame);}
      catch(error){if(view==='diagram')throw error;degrade(error);}
    }
    dirty=Math.max(0,dirty-1);
  }
  if(isRunning()||dirty>0||session||showTracks&&keys.connected())queue();
}
function seek(k){
  if(!showTracks||solve)return;
  const {start,end}=bounds(tracks);
  playing=false;cursor=Math.min(end,Math.max(start,Math.round(k)));
  carry=0;buttons();wake();
}
function toggle(){
  if(solve)return;
  if(session){
    paused=!paused;
    if(paused)keys.reset('pause');
  }else if(showTracks){
    if(!playing&&cursor>=bounds(tracks).end)cursor=bounds(tracks).start;
    playing=!playing;
  }
  previous=0;carry=0;buttons();wake();
}
function step(direction){
  if(session){
    if(!paused||direction<0)return;
    session.tick();cursor=signedStep(session.last);
    if(session.done)finish();
    wake();return;
  }
  seek(cursor+direction);
}
function focus(change){
  document.body.classList.toggle('expanded',change);
  mark($('expand'),change);
  buttons();screen()?.resize();wake();
}
function setPlan(recipe,reset=false){
  const next=new RangeRecording(recipe);
  chosen={design:next.trial.design,program:next.trial.plan};
  preview=next;
  setup(chosen,reset);inspection(preview);
  openPage('plan',reset);
}
function checkPlan(which=''){
  const invalid=$('setup').querySelector(':invalid');
  if(invalid){
    const section=invalid.closest('details');
    if(section)section.open=true;
    invalid.reportValidity();return null;
  }
  try{return readSetup(chosen,which);}
  catch(e){fail(e);return null;}
}
function editPlan(){
  if(!editing())return;
  const recipe=checkPlan();
  if(!recipe)return;
  preview=new RangeRecording(recipe);chosen=recipe;
  inspection(preview);updateDetails(recipe);
  bind();mount();
}
function newMission(id){
  const {design,program}=chosen;
  const p={...TEST_PLANS[id]};
  if(id!=='drop'){
    if(program.loss)p.loss=program.loss;
    if(program.sensors)p.sensors=program.sensors;
    p.wind=program.wind;
  }
  setPlan({design,program:p});
}
function newArticle(id){
  const design=airframePreset(id),p=structuredClone(chosen.program);
  const ids=new Set(design.nozzles.map(n=>n.id));
  if(p.loss&&!ids.has(p.loss.id))p.loss=null;
  if(p.sensors&&p.sensors.mountId!=='core'&&![...design.nozzles,...design.payloads].some(n=>n.id===p.sensors.mountId))
    p.sensors.mountId='core';
  setPlan({design,program:p});
}
async function refresh(){
  try{library=await loadLibrary();storageOK=true;}
  catch{storageOK=false;}
  if(page==='history')ui.library(library,storageOK,!!tracks.length);
}
function showResults(rows,realtime=false,grid=null){
  gridReview=grid;
  tracks=rows;idx=0;
  const s=rows[0].record.summary;
  const focusStep=realtime||s.failure?s.steps:s.contact?.step??s.steps;
  cursor=signedStep(rows[0].frames[focusStep]);
  openPage('results');
  if(rows.every(t=>t.verdict==='new'))archive(rows).then(refresh).catch(()=>{
    storageOK=false;message(L('无法保存到本机。关闭前请导出。','History unavailable. Export to keep the record.'),true);
    if(page==='results')renderPanel();
  });
}
function selectTrack(i){
  if(solve||!tracks[i]||!showTracks)return;
  idx=i;
  const f=sample();cursor=signedStep(f);
  renderPanel();ui.events(tracks[i].record);mount();
}
function start(){
  if(solve||session||!ready)return;
  const recipe=checkPlan();
  if(!recipe)return;
  session=new RangeRecording(recipe);paused=false;session.trial.start();
  if(session.done){finish();return;}
  cursor=signedStep(session.last);previous=0;
  if(session.trial.manual&&graphics)setView('chase');
  if(session.trial.manual&&Number($('rate').value)>1)$('rate').value='1';
  $('start').blur();
  openPage('live');
  if(window.innerWidth<=800||window.innerHeight<=510){
    $('stage').scrollIntoView({block:'start'});
    if(session.trial.manual)focus(true);
  }
}
function finish(){
  if(!session)return;
  session.end();
  const track={record:session.pack(),frames:session.frames,verdict:'new'};
  session=null;paused=false;keys.reset('end');
  if(document.body.classList.contains('expanded'))focus(false);
  showResults([track],true);
}
async function run(job,grid=null){
  if(solve||session)return;
  const request=new AbortController();
  solve=request;playing=false;buttons();
  try{
    const rows=await calculate(job,request.signal);
    if(request.signal.aborted)return;
    if(grid){
      if(rows.length!==grid.points.length||rows.some((row,i)=>!grid.pointAgrees(grid.points[i],row.record.summary)))
        throw Error(L('单次复算结果与包线样本不符。','The rerun did not match its grid point.'));
    }
    showResults(rows,false,grid);
    if(window.innerWidth<=800||window.innerHeight<=510)$('stage').scrollIntoView({block:'start'});
    if(rows.some(t=>t.verdict==='changed'))message(L('导入记录与重算结果不同，画面采用重算值。','Checkpoints differ. Showing the new solution.'),true);
  }catch(error){if(error.name!=='AbortError')fail(error);}
  finally{solve=null;buttons();wake();}
}
async function envelope(recipe){
  if(!recipe||solve||session||modal.open)return;
  playing=false;keys.reset('envelope');buttons();
  try{
    const {openGrid,pointAgrees}=await import('./range-grid-panel.js');
    if(solve||session||modal.open)return;
    openGrid(recipe,{review:(recipes,points)=>run({recipes},{recipe,points,pointAgrees})});
  }catch(error){fail(error);}
}
function pair(){
  const which=$('pair').value;
  if(which==='layout')return run({recipes:examplePair('layout')});
  const recipe=checkPlan(which);
  if(!recipe)return;
  if(which==='failure'&&!recipe.program.loss){
    $('section-fault').open=true;$('cfg-jet').focus();
    message(L('先在喷口故障中选一个降级部件。','Select the affected nozzle first.'),true);return;
  }
  run({recipes:rangePair(recipe,which)});
}

function openItem(item){
  if(item.plan){
    setPlan(item.plan,true);
    if(item.workshop)workshopNote();
    return;
  }
  if(item.sameBuild){run({records:item.records});return;}
  dialog(L('记录来自不同构建','Different build'),`<p>${L('可以用当前模型重算配置和操纵。结果将标记为跨版本重算，原文件保留。','Run the recorded setup and inputs on the current model. Results are labelled as recomputed. The source remains intact.')}</p>
    <div class="buttons"><button class="primary" id="recompute">${L('按当前模型重算','Recompute')}</button></div>`);
  $('recompute').onclick=()=>{modal.close();run({records:item.records,allowRecompute:true});};
}
function workshopNote(){
  message(L('已读取工坊装配和测量、故障设置。试飞使用场地任务，工坊草稿保持不变。','Loaded workshop article, instrumentation and faults. The field mission is separate. Draft preserved.'));
}
function workshop(mission='hop'){
  try{
    const data=readDraft();
    if(!data)throw Error(L('尚无已保存的机架。请先在工坊装配，或导入项目文件。','No saved frame. Build one in the studio or import its project file.'));
    setPlan(fromWorkshop(data,mission),true);workshopNote();
  }catch(error){fail(error);}
}
function downloads(){
  if(isRunning())toggle();
  const opts=[
    ['plan',L('机架与试飞计划','Article and flight plan'),'JSON'],
    ['shape',L('当前帧三维模型','Current frame model'),'GLB']
  ];
  if(showTracks){
    opts.push(['log',tracks.length===2?L('两次试飞完整记录','Both flight records'):L('完整试飞记录','Flight record'),'JSON'],
      ['table',L('选中试飞 · 120 Hz 遥测','Selected · 120 Hz telemetry'),'CSV']);
    if(tracks[idx].frames.length>1)opts.push(['motion',L('选中试飞 · 全程机构动画','Selected · animated flight'),'GLB']);
    if(current().sensorLog)opts.push(['sensing',L('选中试飞 · 观测序列','Selected · sensor packets'),'CSV']);
  }
  dialog(L('导出','Export'),`<p>${L('静态模型在原点保留当前姿态与行程。动画保留场地位移和预载。两者都不含喷流。试飞记录保留配置、操纵和检查点。','The static GLB keeps attitude and travel at the origin. Animation includes field motion and preload. Both omit plumes. Records keep the setup, inputs and checkpoints.')}</p>`+
    opts.map(([id,name,format])=>`<button class="wide" data-save="${id}">${name} · ${format}</button>`).join(''));
}
async function save(kind){
  modal.close();
  const now=current(),which=showTracks?(idx?'b':'a'):'preview';
  const base='roadster-range-'+which+'-';
  if(kind==='plan')return exportJson(rangePlanFile(now),base+'plan.json');
  if(kind==='shape'){
    const frozen=structuredClone({design:now.design,frame:sample()});
    return exportFile(async()=>{
      const {rangeGLB}=await import('./range-export.js');
      return rangeGLB(frozen.design,frozen.frame);
    },base+'step-'+frozen.frame.step+'.glb','model/gltf-binary');
  }
  if(!showTracks)return;
  const t=tracks[idx];
  if(kind==='log')return exportJson(bundle(tracks),'roadster-range-record.json');
  if(kind==='motion')return exportMotion(async options=>{
    const {rangeMotionGLB}=await import('./range-export.js');
    return rangeMotionGLB(t,options);
  },base+'motion.glb');
  if(kind==='table')return exportFile(()=>rangeCSV(t),base+'telemetry.csv','text/csv;charset=utf-8');
  if(kind==='sensing')return exportFile(()=>sensorCsv(t.record),base+'sensors.csv','text/csv;charset=utf-8');
}
function install(){
  $('language').onchange=e=>{
    setLanguage(e.target.value);translate();ui.instruments();setup(chosen);inspection(preview);
    renderPanel();bind();wake();
  };
  $('help').onclick=()=>{
    if(isRunning())toggle();
    dialog(L('试飞指南','Field guide'),ui.help(keys,quality));
    $('content').querySelector('a').href=linkFor('frame-studio.html',current());
    $('quality').disabled=!graphics;
    $('quality').onchange=e=>{quality=e.target.value;graphics?.setQuality(quality);};
  };
  $('export').onclick=downloads;
  $('content').addEventListener('click',e=>{
    const id=e.target.closest('[data-save]')?.dataset.save;
    if(id)save(id).catch(fail);
  });
  $('import').onclick=()=>{$('file').value='';$('file').click();};
  $('file').onchange=async e=>{
    const file=e.target.files[0];
    if(file)try{openItem(await readFile(file));}
    catch{message(L('无法读取该文件。请检查格式、构型、输入步号与测量时钟。','Invalid file. Check format, assembly, input steps and measurement clock.'),true);}
  };
  for(const e of all('#pages button'))e.onclick=()=>{
    if(e.dataset.page==='history')refresh();
    openPage(e.dataset.page);
  };
  for(const e of all('[data-plan]'))e.onclick=()=>newMission(e.dataset.plan);
  $('draft').onclick=()=>workshop();
  $('article').onchange=e=>newArticle(e.target.value);
  $('setup').onchange=editPlan;
  $('setup').onsubmit=e=>{e.preventDefault();editPlan();};
  $('compare').onclick=pair;
  $('envelope').onclick=()=>envelope(checkPlan());
  $('reopen-grid').onclick=()=>envelope(gridReview?.recipe);
  $('start').onclick=start;
  $('quick').onclick=()=>{
    const recipe=checkPlan();
    if(recipe)run({recipes:[recipe]});
  };
  $('cancel').onclick=()=>solve?.abort();
  $('back').onclick=()=>openPage('plan');
  $('use').onclick=()=>setPlan(rangePlanFile(tracks[idx].record),true);
  $('live-pause').onclick=toggle;
  $('abort').onclick=finish;
  $('camera').onchange=e=>setView(e.target.value);
  $('sun').onchange=e=>graphics?.weather(e.target.value);
  $('guide').onclick=e=>{
    trail=!trail;mark(e.currentTarget,trail);graphics?.paths(trail);paper?.paths(trail);
  };
  $('expand').onclick=()=>focus(!document.body.classList.contains('expanded'));
  $('focus-play').onclick=toggle;
  $('focus-end').onclick=finish;
  $('land').onclick=keys.land;
  $('play').onclick=toggle;
  $('prev').onclick=()=>step(-1);
  $('next').onclick=()=>step(1);
  $('channel').onchange=wake;
  $('rate').onchange=()=>{previous=0;carry=0;wake();};
  for(const e of all('[data-slot]'))e.onclick=()=>selectTrack(+e.dataset.slot);
  $('results').onclick=e=>{
    const b=e.target.closest('[data-record]');if(b)selectTrack(+b.dataset.record);
  };
  $('events').onclick=e=>{
    const b=e.target.closest('[data-jump]');if(b)seek(+b.dataset.jump);
  };
  $('history').onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    try{
      if(b.dataset.open!=null)openItem(inspect(library[+b.dataset.open].item));
      if(b.dataset.pick!=null){
        const selected=inspect(library[+b.dataset.pick].item).records[+b.dataset.index];
        openItem(inspect(bundle([tracks[idx],{record:selected}])));
      }
    }catch(error){fail(error);}
  };
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!modal.open&&document.body.classList.contains('expanded'))focus(false);
  });
  const suspend=()=>{
    if(isRunning())toggle();
    keys.reset('blur');previous=0;
  };
  window.addEventListener('blur',suspend);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else wake();});
  window.addEventListener('gamepadconnected',wake);
  window.addEventListener('pagehide',event=>{
    if(event.persisted)return;
    solve?.abort();if(renderId)cancelAnimationFrame(renderId);
    graphics?.dispose();paper?.dispose();
  });
}

function init(){
  translate();ui.instruments();install();
  const plan=navigation.get('mission');
  const name=Object.hasOwn(TEST_PLANS,plan)?plan:'hop';
  const id=['hex','offset','overload'].includes(navigation.get('frame'))?navigation.get('frame'):'balanced';
  setPlan({design:airframePreset(id),program:TEST_PLANS[name]});
  if(navigation.get('from')==='workshop')workshop(name);
  if(navigation.get('study')==='observer'){
    setPlan({design:chosen.design,program:{...TEST_PLANS.hop,control:'vector'}});
    $('pair').value='observer';
  }
  if(navigation.get('study')==='layout')$('pair').value='layout';
  try{
    const linked=fromLink(location.hash);
    if(linked){setPlan(linked,true);workshopNote();}
  }catch{message(L('机架链接无效。保留当前配置。','Invalid workshop link. Current setup preserved.'),true);}
  refresh();bootView().then(()=>{
    if(navigation.get('study')==='envelope'&&chosen.program.control!=='manual')envelope(chosen);
  });
}

// Serializable read-only diagnostics for layout and integration tests.
// No alternative solver, direct state setter or test-only flight path.
window.roadsterRange=Object.freeze({
  inspect:()=>({ready,page,paused,playing,cursor,solving:!!solve,stored:library.length,
    idx,step:sample()?.step,frame:sample()&&structuredClone(sample()),
    tracks:tracks.map(t=>({verdict:t.verdict,summary:structuredClone(t.record.summary),program:structuredClone(t.record.program)})),
    design:structuredClone(current().design),program:structuredClone(current().program),
    live:!!session,phase:session?.trial.phase,view:screen()?.inspect()??null})
});
init();
