import {motionPanel} from './review-motion-panel.js';
import {MODEL_BUILD_ID} from './model-build.js';
import {getLanguage} from './i18n.js';
import {reviewMarkup,icon,describeWindow,verdictLabel,anchorName,samples,pairs,bundles} from './review-view.js';
import {METRICS,EXPERIMENT_MARKS,HZ,at,difference,compareClocks,stepAt,windowMetrics,alignmentCSV,f} from './review-tape.js';
import {chart,chartCursor,chartStep,drawPlan} from './review-plots.js';
import {EXPERIMENT_LIMITS,replayEligibility} from './experiment-records.js';
import {exportJson,exportFile} from './export-download.js';

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const titleAt=(t)=>Number.isFinite(t)?f(t/HZ,3)+' s':'—';
const L=(zh,en)=>getLanguage()==='en'?en:zh;
const keyOf=id=>'sample-'+id;
const txt=(el,s)=>{if(el.textContent!==s)el.textContent=s;};
const labels=['A','B'];

export function openReplayStudio({root,records,selected,second,available,onClose}){
  root.innerHTML=reviewMarkup(L,available);
  const ui=Object.fromEntries([...root.querySelectorAll('[data-rv]')].map(e=>[e.dataset.rv,e]));
  const configureMotion=motionPanel(ui,L);
  const sources=new Map();
  for(const [i,r] of records.entries())sources.set('library-'+i,{record:r,name:r.name});
  for(const [id,sample] of Object.entries(samples))sources.set(keyOf(id),{example:id,name:L(...sample)});
  const picks=[ui.pick0,ui.pick1];
  const channels=[ui.key0,ui.key1,ui.key2];
  const selectors=[ui.plot0,ui.plot1,ui.plot2];
  const offsets=[ui.cursor0,ui.cursor1,ui.cursor2];
  const shell=root.querySelector('.rv-shell');
  const cleanups=[];
  let tapes=[],chosen=[],currentRecords=[],clock=null,k=0,range=[0,1],running=false,closed=false;
  let view=null,graphics=available,mode='both',dirty=true,frameId=null,t0=0,position=0;
  let worker=null,request=0,reading=false,importCount=0,stats=[];
  const shownKeys=()=>channels.map(el=>el.value);
  const options=()=>({focus:mode,view:ui.view.value,tracks:ui.tracks.checked,
    forces:ui.forces.checked,boxes:ui.boxes.checked,rig:ui.rig.value,sky:ui.sky.value,running});
  function choices(values){
    for(const [i,el] of picks.entries()){
      el.replaceChildren();
      if(i===1)el.add(new Option(L('无对照','No comparison'),''));
      for(const group of ['library','file','sample']){
        const items=[...sources].filter(([key])=>key.startsWith(group+'-'));
        if(!items.length)continue;
        const g=document.createElement('optgroup');
        g.label=group==='library'?L('现场记录','Record library'):group==='sample'?L('示例','Examples'):L('临时文件','Session file');
        for(const [key,s] of items.reverse()){
          const r=s.record;
          g.append(new Option(r?`${String(r.name||r.id).slice(0,110)} · ${f(r.stepCount/HZ,1)} s · ${String(r.startedAt||'').slice(5,16).replace('T',' ')}`:L('示例 · ','Example · ')+s.name,key));
        }
        el.append(g);
      }
      el.value=values[i]??'';
    }
  }
  function resetMessage(){
    ui.status.hidden=true;ui.recompute.hidden=ui.cancel.hidden=true;
    ui.message.textContent='';
  }
  function notice(message,{compute=false,cancel=false}={}){
    ui.message.textContent=message;
    ui.status.hidden=false;ui.recompute.hidden=!compute;ui.cancel.hidden=!cancel;
  }
  function displayProgress(value,title){
    ui.load.hidden=false;ui.progress.value=clamp(value,0,1);ui.loading.textContent=title;
  }
  function busy(value){
    reading=value;
    ui.load.hidden=!value;
    shell.classList.toggle('rv-busy',value);
    const off=value||!clock;
    ui.seek.disabled=ui.rate.disabled=ui.csv.disabled=ui.details.disabled=ui.jump.disabled=ui.align.disabled=off;
    ui.pin.disabled=off;
    for(const el of root.querySelectorAll('.rv-play button,.rv-scopes :is(button,select)'))el.disabled=off;
  }
  function stopWorker(){
    request++;worker?.terminate();worker=null;
  }
  function cancel(){
    stopWorker();busy(false);resetMessage();
    if(chosen.length){choices(chosen);refreshFlags();invalidate();}
    else notice(L('选择一条现场记录或载入示例。','Choose a recording or an example.'));
  }
  function fail(message){
    cancel();notice(message);
  }
  function spawn(input,onResult){
    worker?.terminate();
    const w=worker=new Worker(new URL('./review-worker.js',import.meta.url),{type:'module'});
    w.onerror=e=>{if(worker===w)fail(e.message);};
    w.onmessage=({data})=>{
      if(worker!==w||closed)return;
      if(data.type==='error'){fail(data.message);return;}
      if(data.type!=='progress'){w.terminate();worker=null;}
      try{onResult(data);}catch(error){fail(error.message);}
    };
    w.postMessage(input);
  }
  function selectPair(name){
    const values=pairs[name].map(keyOf);
    choices(values);load({preset:name});
    ui.example.value='';
  }
  function load({preset=null,allowRecompute=false}={}){
    pause();stopWorker();resetMessage();busy(true);
    const order=picks.map(e=>e.value).filter(Boolean);
    if(!order.length){fail(L('请选择记录。','Select a run.'));return;}
    const jobs=order.map(key=>sources.get(key));
    const eligibility=jobs.map(s=>s.record?replayEligibility(s.record):{exact:true});
    const invalid=eligibility.find(e=>!e.exact&&!e.recompute);
    if(invalid){fail(L(invalid.reason,'This source has no compatible continuation snapshot.'));return;}
    if(!allowRecompute&&eligibility.some(e=>!e.exact)){
      ui.load.hidden=true;
      notice(L('所选记录来自其他构建。仅能按现版求解，轨迹可能变化。','A source uses a different build. Recomputing may change its trajectory.'),{compute:true,cancel:true});
      return;
    }
    notice(L('正在用固定步输入复算。','Replaying the fixed-step inputs.'),{cancel:true});
    const result=[],references=[],token=request;
    function next(i){
      if(token!==request||closed)return;
      if(i===jobs.length){
        try{apply(result,references,order,preset);}catch(error){fail(error.message);}
        return;
      }
      const {record,example,name}=jobs[i];
      const label=labels[i]+'　'+String(name).slice(0,50);
      displayProgress(i/jobs.length,label);
      const old=chosen.indexOf(order[i]),same=order.indexOf(order[i]);
      if(same<i||old>=0&&(!!example||currentRecords[old]===record)){
        result.push(same<i?result[same]:tapes[old]);
        references.push(same<i?references[same]:currentRecords[old]);
        next(i+1);return;
      }
      try{
        spawn({record,example,recompute:!eligibility[i].exact},data=>{
          if(data.type==='progress'){displayProgress((i+data.value)/jobs.length,label);return;}
          if(data.type!=='result')throw Error('Invalid replay response');
          result.push({...data.tape,name:example?name:data.tape.name});
          references.push(record||data.example);
          next(i+1);
        });
      }catch(error){fail(error.message);}
    }
    next(0);
  }
  function readFile(file){
    if(!file)return;
    if(file.size>EXPERIMENT_LIMITS.importBytes){fail(L('单个文件不能超过 64 MiB。','File limit is 64 MiB.'));return;}
    pause();stopWorker();busy(true);displayProgress(0,file.name);
    notice(L('正在检查文件。记录不会写入本地档案。','Checking the file without modifying your library.'),{cancel:true});
    try{
      spawn({file},data=>{
        const imported=data.records;
        if(!imported?.length)throw Error(L('文件中没有现场记录。','No live records in this file.'));
        // Keep up to two imported archives so that independent exports can be paired.
        const prefix='file-'+(++importCount)+'-';
        for(const key of sources.keys()){
          if(key.startsWith('file-')&&+key.split('-')[1]<importCount-1&&!chosen.includes(key))sources.delete(key);
        }
        imported.forEach((record,i)=>sources.set(prefix+i,{record,name:record.name}));
        choices([prefix+0,imported.length>=2?prefix+1:chosen[0]?.startsWith('file-')?chosen[0]:'']);
        load();
      });
    }catch(error){fail(error.message);}
  }

  function refreshFlags(){
    for(const i of [0,1]){
      const flag=ui['flag'+i],t=tapes[i];
      flag.textContent=t?verdictLabel(L,t):'';
      flag.dataset.status=t?.verdict.status||'';
      flag.title=t?L('对照留存采样和终态','Checked against retained samples and terminal state'):'';
    }
  }
  function bundle(id){
    const template=bundles[id];if(!template)return;
    ui.bundle.value=id;
    channels.forEach((el,i)=>{el.value=template[i+2];});
    dirty=true;invalidate();
  }
  function focus(modeName){
    mode=modeName;
    for(const button of ui.focus.querySelectorAll('button')){
      button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
      button.disabled=tapes.length===1&&button.dataset.mode!=='A';
    }
    invalidate();
  }
  function align(id,initial=0,pins=null){
    if(!tapes.length)return;
    pause();
    clock=compareClocks(tapes,id,pins);
    range=[clock.first,clock.last];
    ui.align.replaceChildren();
    for(const key of [...Object.keys(EXPERIMENT_MARKS),'pins']){
      if(key==='pins'&&id!=='pins')continue;
      if(key!=='pins'&&!tapes.every(t=>t.events.some(e=>e.kind===key)))continue;
      ui.align.add(new Option(anchorName(L,key),key));
    }
    ui.align.value=id;
    ui.seek.min=clock.first;ui.seek.max=clock.last;
    ui.jump.replaceChildren(new Option(L('跳转至事件','Jump to event'),''));
    const all=tapes.flatMap((t,i)=>t.events.map(e=>({...e,i,k:e.step-clock.offsets[i]}))).sort((a,b)=>a.k-b.k);
    const bins=new Set();
    ui.ticks.replaceChildren();
    for(const e of all){
      const pct=100*(e.k-clock.first)/Math.max(1,clock.last-clock.first);
      const name=labels[e.i]+'　'+anchorName(L,e.kind)+'　'+titleAt(e.k);
      ui.jump.add(new Option(name,String(e.k)));
      const bin=e.i+':'+Math.round(pct*5);
      if(bins.has(bin))continue;
      bins.add(bin);
      const tick=document.createElement('i');tick.title=name;tick.style.left=pct+'%';
      tick.dataset.lane=e.i;
      ui.ticks.append(tick);
    }
    dirty=true;seek(initial);
  }
  function apply(result,references,order,preset){
    const initialLoad=!chosen.length;
    tapes=result;chosen=order;currentRecords=references;resetMessage();
    const enabled=tapes.length===2;
    ui.lineB.hidden=!enabled;
    for(const el of root.querySelectorAll('.rv-values>span:not(:first-child)'))el.hidden=!enabled;
    focus(enabled?'both':'A');refreshFlags();
    const air=tapes[0].events.some(e=>e.kind==='air'||e.kind==='touch');
    const strip=tapes.every(t=>t.strip);
    const gate=strip&&tapes.every(t=>t.events.some(e=>e.kind==='entry'));
    bundle(strip?'jump':preset==='wind'?'crosswind':air?'flight':tapes[0].events.some(e=>e.kind==='brake')?'road':'attitude');
    const initial=preset==='flip'?264:preset==='wind'?1120:preset==='brake'?300:
      Math.min(tapes[0].steps,tapes[0].events.find(e=>e.kind==='touch'||e.kind==='impact'||e.kind==='brake')?.step??Math.round(tapes[0].steps*.5));
    const anchor=gate?'entry':preset==='brake'?'brake':'start';
    align(anchor,gate?0:initial);
    busy(false);
    if(tapes.some(t=>!['matched','not_applicable'].includes(t.verdict.status))){
      notice(L('复算与来源未完全一致。这些曲线显示复算结果。请查看数据与导出。','The checks did not all match. Plots show the replay results. See Data & export.'));
    }else if(tapes.some(t=>t.recompute)){
      notice(L('按当前构建重算。原始记录保留在来源中。','Recomputed on the current build. Sources are preserved.'));
    }else if(tapes.some(t=>t.afterFinalCommands)){
      notice(L('末步之后仍有指令。轨迹止于最后积分步，命令后终态见数据与导出。','Commands followed the final tick. Plots stop before them. See Data & export for the terminal state.'));
    }else if(tapes.length===2&&tapes[0].world!==tapes[1].world){
      notice(L('场地不同。碰撞体按实色车所在场地显示。','Worlds differ. Boxes follow the solid car’s world.'));
    }
    if(view)view.load(tapes);
    if(initialLoad)ui.play.focus({preventScroll:true});
    updateView();invalidate();
  }
  function usePlan(){
    graphics=false;view?.dispose();view=null;
    ui.view.value='plan';ui.view.disabled=true;
    updateView();invalidate();
  }
  let loadingView=false;
  async function camera(){
    if(!graphics||view||loadingView||!tapes.length)return;
    loadingView=true;
    try{
      const {createReviewWorld}=await import('./review-world.js');
      if(closed||!graphics)return;
      view=createReviewWorld(ui.world,{redraw:invalidate,onLost:usePlan});view.load(tapes);
      invalidate();
    }catch(error){
      usePlan();
      notice(L('三维视景不可用，已改用平面图。','3D unavailable. Showing the plan. ')+error.message);
    }finally{loadingView=false;}
  }
  function updateView(){
    const harbor=ui.view.querySelector('[value=city]');
    if(harbor){
      harbor.disabled=tapes.some(t=>t.world!=='city');
      if(harbor.disabled&&ui.view.value==='city')ui.view.value='orbit';
    }
    const plan=ui.view.value==='plan'||!graphics,street=ui.view.value==='city';
    if(!street)view?.leaveStreet();
    ui.tracks.parentElement.hidden=street;
    ui.cityTools.hidden=!street;
    ui.photo.disabled=true;
    ui.scene.dataset.fixed=String(street&&ui.rig.value!=='orbit');
    ui.plan.hidden=!plan;ui.world.hidden=plan;
    ui.boxes.parentElement.hidden=ui.forces.parentElement.hidden=plan||street;
    ui.reset.hidden=plan;
    if(!plan)void camera();
    invalidate();
  }
  function plot(){
    stats=shownKeys().map((key,i)=>{
      const result=windowMetrics(tapes,clock,key,...range);
      chart(selectors[i],tapes,clock,key,range,result);
      return {key,unit:METRICS[key].unit,...result};
    });
    ui.zoomIn.disabled=range[1]-range[0]<=6;
    ui.all.disabled=ui.zoomOut.disabled=range[0]===clock.first&&range[1]===clock.last;
    dirty=false;
  }
  function paint(){
    if(!clock||closed||reading)return;
    if(dirty)plot();
    const steps=tapes.map((t,i)=>stepAt(t,clock,i,k));
    for(const [i,tape] of tapes.entries()){
      const label=labels[i],step=steps[i];
      txt(ui['s'+label],step==null?'—':String(step));
      for(const [slot,key,n] of [['v','speed',1],['y','y',2],['q','flow',2]])txt(ui[slot+label],f(at(tape,key,step),n));
    }
    const both=steps.length===2&&!steps.includes(null);
    ui.pin.disabled=false;
    const gap=both?Math.hypot(...['x','y','z'].map(key=>tapes[1].c[key][steps[1]]-tapes[0].c[key][steps[0]])):null;
    txt(ui.gap,both?L('重心间距 ','CG gap ')+f(gap,3)+' m':'');
    const config=options();
    let cityFrame=null;
    if(config.view==='plan')drawPlan(ui.plan,tapes,steps,config);
    else if(view){
      try{cityFrame=view.render(steps,config);}catch(error){
        if(config.view==='city'){
          ui.view.value='orbit';updateView();
          notice(L('实景不可用，已返回诊断视图。','Harbor unavailable. Using diagnostics. ')+error.message);
        }else{usePlan();notice(error.message);}
      }
    }
    ui.photo.disabled=!cityFrame?.complete||cityFrame.tooNear;
    if(cityFrame){
      const {index,tick,complete,tooNear}=cityFrame;
      ui.photo.title=tooNear?L('镜头离车辆过近','Too close to vehicle'):
        running?L('暂停后保存画面','Pause to capture'):
        complete?'PNG · '+labels[index]+' · '+tick:L('正在刷新反射','Updating reflections');
      ui.world.dataset.shot=JSON.stringify(cityFrame);
      ui.world.dataset.source=labels[index]+'-'+tick;
    }else{
      delete ui.world.dataset.shot;delete ui.world.dataset.source;
    }
    const note=config.focus==='B'&&steps[1]===null||config.focus==='A'&&steps[0]===null
      ?L('此时间无数据','Outside the run')
      :config.view==='city'?cityFrame?.tooNear?L('镜头过近，请更换机位','Too close · change camera'):
        cityFrame?.obstructed?L('已自动避障','Camera retracted'):
        config.rig==='pin'?L('固定位置 · 跟随车身摇摄','Tripod · tracking subject'):
        config.rig==='orbit'?L('拖动画面环绕 · 可定住机位','Drag to orbit · Tripod locks the camera'):
        L('光照仅影响画面','Lighting is visual only')
      :config.view==='plan'?'':config.forces?L('轮载 · 喷口推力　10 kN / m','Wheel load · Jet thrust　10 kN / m'):
        config.view==='orbit'?L('拖动旋转 · 滚轮或双指缩放','Drag to orbit · Scroll or pinch to zoom'):'';
    txt(ui.hint,config.view==='side'?L('基线 Y = 0 m　','Datum Y = 0 m　')+note:note);
    for(const [i,key] of shownKeys().entries()){
      const precision=METRICS[key].digits;
      const values=tapes.map((t,j)=>at(t,key,steps[j]));
      txt(ui['a'+i],f(values[0],precision));txt(ui['b'+i],f(values[1],precision));
      const d=difference(key,...values);
      txt(ui['d'+i],'Δ '+(d>0?'+':'')+f(d,precision));
      offsets[i].style.left=chartCursor(selectors[i].clientWidth,k,...range)+'px';
    }
    ui.seek.value=k;
    txt(ui.time,titleAt(k));txt(ui.timerange,`${f(clock.first/HZ,2)} … ${f(clock.last/HZ,2)} s`);
    ui.seek.setAttribute('aria-valuetext',titleAt(k));
    ui.back.disabled=ui.start.disabled=k===clock.first;
    ui.next.disabled=ui.end.disabled=k===clock.last;
    ui.play.disabled=clock.first===clock.last;
  }
  function invalidate(){
    if(frameId===null&&!closed)frameId=requestAnimationFrame(frame);
  }
  function frame(now){
    frameId=null;
    if(closed)return;
    if(running){
      position+=clamp(now-t0,0,150)*.001*(+ui.rate.value)*HZ;t0=now;
      seek(Math.floor(position),true);
      if(k>=clock.last)pause();
      else invalidate();
    }
    paint();
  }
  function pause(){
    running=false;
    if(ui.play.dataset.state==='paused')return;
    ui.play.dataset.state='paused';
    ui.play.innerHTML=icon('play');
    ui.play.setAttribute('aria-label',ui.play.title=L('播放','Play'));
  }
  function toggle(){
    if(!clock||reading)return;
    if(running){pause();return;}
    if(k===clock.last)seek(clock.first);
    running=true;position=k;t0=performance.now();
    ui.play.dataset.state='playing';
    ui.play.innerHTML=icon('pause');
    ui.play.setAttribute('aria-label',ui.play.title=L('暂停','Pause'));invalidate();
  }
  function seek(value,play=false){
    if(!clock||closed)return;
    if(!play)pause();
    k=clamp(Math.round(value),clock.first,clock.last);
    if(k<range[0]||k>range[1])zoom(1);
    if(!play)invalidate();
  }
  function zoom(factor){
    if(!clock)return;
    const width=clamp(factor===Infinity?clock.last-clock.first:Math.round((range[1]-range[0])*factor),6,Math.max(6,clock.last-clock.first));
    const start=Math.max(clock.first,Math.min(clock.last-width,k-Math.floor(width/2)));
    range=[start,Math.min(clock.last,start+width)];dirty=true;invalidate();
  }

  function report(){
    if(dirty)plot();
    return {schema:'roadster.replay-study',version:1,currentBuild:MODEL_BUILD_ID,physicsHz:HZ,
      scope:'Recomputed trajectories. Times use record ticks. Values outside the available samples are missing. Angular differences follow the shortest arc.',
      clock,range,statistics:stats,
      sources:tapes.map(({id,name,source,status,initialStateLabel,setup,scenario,world,steps,events,commands,afterFinalCommands,verdict})=>
        ({id,name,source,status,initialStateLabel,setup,scenario,world,steps,events,commands,afterFinalCommands,verdict}))};
  }
  async function download(kind){
    if(!clock||reading)return;
    pause();
    try{
      const name=`RFL_${clock.anchor}_${range[0]}_${range[1]}`;
      let result;
      if(kind==='csv'){
        const args=[tapes,clock,shownKeys(),...range];
        result=await exportFile(()=>'\uFEFF'+alignmentCSV(...args),name+'.csv','text/csv;charset=utf-8');
      }else{
        const value=kind==='analysis'?report():currentRecords[kind==='A'?0:1];
        result=await exportJson(()=>value,kind==='analysis'?name+'.json':`RFL_source_${kind}.json`);
      }
      if(result?.error&&!closed)notice(result.error);
    }catch(error){if(!closed)notice(error.message);}
  }
  function resized(){dirty=true;invalidate();}
  const observer=new ResizeObserver(resized);
  for(const el of [ui.scene,...selectors])observer.observe(el);
  function listen(el,name,fn){
    el.addEventListener(name,fn);cleanups.push(()=>el.removeEventListener(name,fn));
  }
  listen(document,'visibilitychange',()=>{if(document.hidden)pause();});
  listen(root,'keydown',e=>{
    if(ui.drawer.open||ui.sync.open||e.altKey||e.ctrlKey||e.metaKey||!clock||reading)return;
    if(e.target.matches('select,textarea')||e.target.matches('input:not([type=range])'))return;
    if(e.code==='Space'&&(!e.target.matches('button')||e.target===ui.play))toggle();
    else if(e.code==='ArrowRight'||e.code==='ArrowLeft')seek(k+(e.shiftKey?HZ:1)*(e.code==='ArrowRight'?1:-1));
    else if(e.code==='Home')seek(clock.first);
    else if(e.code==='End')seek(clock.last);
    else return;
    e.preventDefault();e.stopPropagation();
  });
  ui.example.onchange=()=>{if(pairs[ui.example.value])selectPair(ui.example.value);};
  picks.forEach(el=>el.onchange=()=>load());
  ui.import.onclick=()=>ui.file.click();
  ui.file.onchange=()=>{readFile(ui.file.files[0]);ui.file.value='';};
  ui.cancel.onclick=cancel;ui.recompute.onclick=()=>load({allowRecompute:true});
  ui.align.onchange=()=>align(ui.align.value);
  ui.pin.onclick=()=>{
    if(!clock)return;
    pause();ui.syncB.hidden=!tapes[1];ui.tickB.disabled=!tapes[1];
    tapes.forEach((t,i)=>{
      const label=labels[i],el=ui['tick'+label],events=ui['mark'+label],out=ui['when'+label];
      const read=()=>{out.value=el.validity.valid?titleAt(+el.value):'—';};
      const current=stepAt(t,clock,i,k)??clock.offsets[i];
      events.replaceChildren(new Option(L('自选步','Custom'),''));
      for(const e of t.events){
        const name=anchorName(L,e.kind)+' · '+titleAt(e.step);
        events.add(new Option(name,String(e.step)));
      }
      el.max=t.steps;el.value=current;
      events.value=t.events.some(e=>e.step===current)?String(current):'';
      events.onchange=()=>{if(events.value!=='')el.value=events.value;read();};
      el.oninput=()=>{events.value='';read();};read();
    });
    ui.sync.showModal();
  };
  ui.dismiss.onclick=()=>ui.sync.close();
  ui.origin.onsubmit=e=>{
    e.preventDefault();
    const pins=tapes.map((_,i)=>ui['tick'+labels[i]].valueAsNumber);
    align('pins',0,pins);ui.sync.close();
  };
  ui.jump.onchange=()=>{if(ui.jump.value!=='')seek(+ui.jump.value);ui.jump.value='';};
  ui.view.onchange=()=>{pause();updateView();};
  ui.rig.onchange=ui.sky.onchange=()=>{pause();updateView();};
  ui.reset.onclick=()=>{
    view?.reset();
    if(ui.view.value==='city')ui.rig.value='follow';else ui.view.value='orbit';
    updateView();
  };
  ui.photo.onclick=()=>{
    if(ui.photo.disabled||closed||reading||running||ui.view.value!=='city')return;
    paint(); // Read WebGL before the browser discards this framebuffer.
    if(ui.photo.disabled)return;
    const name='Roadster-Harbor-'+ui.world.dataset.source+'.png';
    ui.world.toBlob(blob=>{
      if(closed)return;
      if(blob)void exportFile(()=>blob,name,'image/png');
      else notice(L('未能保存画面。','Could not save the frame.'));
    },'image/png');
  };
  ui.open.onclick=()=>{
    const full=shell.classList.toggle('rv-larger');
    ui.open.setAttribute('aria-pressed',String(full));resized();
  };
  for(const el of [ui.tracks,ui.boxes,ui.forces])el.onchange=invalidate;
  for(const button of ui.focus.querySelectorAll('button'))button.onclick=()=>focus(button.dataset.mode);
  ui.bundle.onchange=()=>bundle(ui.bundle.value);
  channels.forEach(el=>el.onchange=()=>{ui.bundle.value='custom';dirty=true;invalidate();});
  ui.csv.onclick=()=>download('csv');
  ui.json.onclick=()=>download('analysis');
  ui.saveA.onclick=()=>download('A');ui.saveB.onclick=()=>download('B');
  ui.details.onclick=()=>{
    if(!clock)return;
    pause();
    ui.saveB.hidden=tapes.length<2;
    ui.report.innerHTML=describeWindow(L,report());
    configureMotion(tapes,clock,k,range,mode);
    ui.drawer.showModal();ui.drawer.scrollTop=0;
  };
  ui.report.onclick=e=>{
    const btn=e.target.closest('[data-seek]');
    if(btn){ui.drawer.close();seek(+btn.dataset.seek);}
  };
  ui.done.onclick=()=>ui.drawer.close();
  for(const canvas of selectors){
    const go=e=>seek(chartStep(canvas,e.clientX,...range));
    canvas.onpointerdown=e=>{if(!clock||reading||!e.isPrimary)return;canvas.setPointerCapture(e.pointerId);go(e);};
    canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))go(e);};
  }
  ui.zoomIn.onclick=()=>zoom(.5);ui.zoomOut.onclick=()=>zoom(2);ui.all.onclick=()=>zoom(Infinity);
  ui.seek.oninput=()=>seek(+ui.seek.value);
  ui.play.onclick=toggle;ui.start.onclick=()=>seek(clock.first);ui.end.onclick=()=>seek(clock.last);
  ui.back.onclick=()=>seek(k-1);ui.next.onclick=()=>seek(k+1);
  ui.close.onclick=()=>root.close();
  root.onclose=()=>{
    if(closed)return;
    closed=true;stopWorker();running=false;
    if(frameId!==null)cancelAnimationFrame(frameId);
    observer.disconnect();cleanups.splice(0).forEach(fn=>fn());
    view?.dispose();view=null;
    root.replaceChildren();root.onclose=null;
    onClose();
  };
  root.showModal();root.scrollTop=0;
  busy(false);resetMessage();
  const index=records.findIndex(r=>r.id===selected);
  if(index<0)selectPair('flip');
  else{
    const compare=second?records.findIndex(r=>r.id===second):-1;
    choices(['library-'+index,compare>=0&&compare!==index?'library-'+compare:'']);load();
  }
}
