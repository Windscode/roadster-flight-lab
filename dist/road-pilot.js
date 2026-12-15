import {getLanguage,onLanguageChange} from './i18n.js';
import {RoadPilotTrial,PILOT_FIELDS,prepareRoadPilot,pilotSettings} from './road-pilot-control.js';
import {completeResourcePreparation,resourceRunDifference,resourceVerdict} from './resource-mission.js';

const L=(zh,en)=>getLanguage()==='en'?en:zh;
const f=(value,digits=2)=>Number.isFinite(value)?value.toFixed(digits):'—';
const fields={
  cruiseKmh:['巡航目标','Cruise target','km/h'],
  cornerKmh:['弯速目标','Corner target','km/h'],
  lookaheadM:['前视距离','Lookahead','m'],
  coastM:['提前松油','Early release','m']
};
const presets={
  normal:['基线','Baseline',{coastM:0}],
  coast:['早松油','Long coast',{coastM:40}],
  fast:['快弯','Fast corner',{cornerKmh:40}]
};
const phases={
  drive:['巡航','Cruise'],turn:['转弯','Corner'],coast:['滑行','Coast'],brake:['制动','Brake'],hold:['停稳','Settle']
};
const conditions={
  'dry-day':['干路 · 日间','Dry · day'],
  'after-rain':['局部潮湿 · 日间','Damp patches · day'],
  'after-rain-night':['局部潮湿 · 夜间','Damp patches · night']
};
function verdict(reason){
  const labels={
    'manual-takeover':['已交还驾驶','You have control'],
    'left-lane':['重心越出 5 m 半宽走廊','Outside the ±5 m corridor'],
    'missed-gate':['漏过计时线','Timing gate missed'],
    'lost-support':['路面支撑不足三轮','Fewer than three wheels on the road'],
    'non-fixed-step':['物理步不连续','Interrupted physics steps'],
    'input-changed':['其他控制输入介入','Another controller intervened'],
    'mode-changed':['已退出驾驶模式','Drive mode ended']
  };
  if(labels[reason])return L(...labels[reason]);
  const standard=resourceVerdict(reason,getLanguage()==='en');
  return standard===reason?L('自动驾驶已中断','Auto drive interrupted'):standard;
}
function advice(run){
  switch(run.reason){
    case 'left-lane':return run.tracking.bendXZ.at(-1)?.[1]<0?
      L('缩短前视，减少切弯。','Shorten the lookahead to reduce corner cutting.'):
      L('降低弯速，给轮胎留出横向余量。','Reduce corner speed to leave more lateral grip.');
    case 'time-budget-exceeded':return L('提高巡航目标或缩短滑行。','Raise cruise speed or shorten the coast.');
    case 'battery-exhausted':
    case 'finish-reserve-insufficient':return L('降低巡航目标，提早松油。','Lower cruise speed and release earlier.');
    default:return '';
  }
}

function resultData(trial,run,context){
  return {
    schema:'roadster-road-pilot-1',config:trial.config,condition:context.condition,scene:context.scene,
    reason:run.reason,completed:run.completed,recordId:run.recordId,elapsedS:run.elapsedS,
    netWh:run.netEnergyJ/3600,recoveredWh:run.work.recoveredJ/3600,remainingWh:run.remainingKWh*1000,
    balanceErrorJ:run.balanceErrorJ,gasUsedKg:run.gasUsedKg,sectors:run.sectors,
    tracking:run.tracking,resourceEvidence:run.resourceEvidence
  };
}

function renderResult(container,result,base){
  if(!result)return;
  const {tracking,condition}=result;
  container.replaceChildren();
  function add(parent,tag,label){
    const element=parent.ownerDocument.createElement(tag);
    if(label!==undefined)element.textContent=label;
    parent.append(element);return element;
  }
  const summary=run=>run.config.cruiseKmh+'/'+run.config.cornerKmh+' km/h · '+L('前视 ','Lookahead ')+run.config.lookaheadM+' m · '+L('早松油 ','Release ')+run.config.coastM+' m';
  add(container,'strong',verdict(result.reason)+' · '+result.sectors.length+'/4');
  add(container,'small',L(...conditions[condition])+' · '+summary(result));
  const wrap=add(container,'div');wrap.className='pilot-grid';
  const table=add(wrap,'table'),header=table.createTHead().insertRow();
  for(const col of [L('指标','Metric'),L('本次','This'),...(base?[L('上次','Prior'),'Δ']:[])])
    add(header,'th',col).scope='col';
  const body=table.createTBody();
  for(const [label,value] of [
    [L('耗时 s','Time s'),r=>r.elapsedS],
    [L('净用电 Wh','Net Wh'),r=>r.netWh],
    [L('回充 Wh','Regen Wh'),r=>r.recoveredWh],
    [L('跟踪 RMS m','Track RMS m'),r=>r.tracking.rmsM],
    [L('峰值偏差 m','Peak error m'),r=>r.tracking.peakM],
    [L('距圈心 m','Stop error m'),r=>r.tracking.stopM]
  ]){
    const row=body.insertRow(),n=value(result);
    add(row,'th',label).scope='row';add(row,'td',f(n));
    if(base){
      const previous=value(base),delta=n-previous;
      add(row,'td',f(previous));add(row,'td',(delta>=.005?'+':'')+f(Math.abs(delta)<.005?0:delta));
    }
  }
  if(tracking.bendXZ.length>1){
    const figure=add(wrap,'figure');
    // Local view of the 10 m strip, looking forward down the first leg.
    // SVG units are metres. West on screen is positive vehicle-world x.
    figure.innerHTML='<svg viewBox="-24 -7 31 31" aria-hidden="true"><path d="M0 24V0H-24" fill="none" stroke="#2d4659" stroke-width="10" stroke-linejoin="round"/><path d="M0 24V10A10 10 0 0 0 -10 0H-24" fill="none" stroke="#c1e4fc" stroke-dasharray="1 1" stroke-width=".5"/><polyline fill="none" stroke="#ff995e" stroke-width=".38"/><circle r=".78" fill="#ff995e"/></svg>';
    const points=tracking.bendXZ.map(([x,z])=>[-x,-z]);
    figure.querySelector('polyline').setAttribute('points',points.map(p=>p.join(',')).join(' '));
    const tip=figure.querySelector('circle'),[x,z]=points.at(-1);
    tip.setAttribute('cx',x);tip.setAttribute('cy',z);
    add(figure,'figcaption',L('虚线为参考，实线为重心轨迹','Dashed reference · solid centre of mass'));
  }
  const details=L('滑行 ','Coast ')+f(tracking.coastS,1)+' s · '+L('入弯 ','Entry ')+f(tracking.entryKmh,1)+' km/h';
  add(container,'small',details+' · '+L('距路线峰值 ','Peak from route ')+f(tracking.lanePeakM)+' m');
  if(base)add(container,'small',L('上次同初态完赛 · ','Prior matched finish · ')+L(...conditions[base.condition])+' · '+summary(base));
  else if(result.completed)add(container,'small',L('再跑一次，同物理初态的完赛可在本页比较。','Run again to compare finishes from the same initial state on this page.'));
  if(advice(result))add(container,'small',advice(result));
  if(result.resourceEvidence.scope==='last-measured-valid-state')
    add(container,'small',L('收支取最后有效采样。','Energy from the last valid sample.'));
  if(result.sessionOnly)add(container,'small',L('记录仅保留在本会话，请查看并导出。','Session-only record. Inspect it to export.'));
}

export function createRoadPilot({mount,hudMount,getSim,getPaused,getContext,getSessionMode,getRecording,
    getScene,onPrepare,onStart,onFinish,onInspect,onOpen,onPark,recordEvent,notify}){
  const doc=mount.ownerDocument,panel=doc.createElement('details'),hud=doc.createElement('aside');
  panel.className='road-pilot';panel.dataset.noI18n='';
  const condition=mount.querySelector('[data-route=condition]');
  panel.innerHTML='<summary data-pilot="title"></summary><div class="pilot-body">'+
    '<p data-pilot="intro"></p><div data-pilot="presets"></div><div data-pilot="controls"></div>'+
    '<small data-pilot="tip"></small><div class="pilot-actions"><button data-pilot="run"></button>'+
    '<button data-pilot="takeover" hidden></button><button data-pilot="inspect" hidden></button></div>'+
    '<small data-pilot="notice" role="status"></small><section data-pilot="result" hidden></section></div>';
  mount.querySelector('.route-setup').after(panel);
  hud.className='road-pilot-hud';hud.dataset.noI18n='';hud.hidden=true;
  hud.innerHTML='<div><b data-pilot="label"></b><button data-pilot="action"></button></div><span data-pilot="live"></span><small data-pilot="detail"></small><button data-pilot="record" hidden></button>';
  hudMount.prepend(hud);
  const $=key=>panel.querySelector('[data-pilot="'+key+'"]');
  const h=key=>hud.querySelector('[data-pilot="'+key+'"]');
  const text=(el,value)=>{if(el.textContent!==value)el.textContent=value;};
  let active=null,busy=false,parked=false,last=null,previous=null;
  const finishes=[];
  const controls=Object.entries(PILOT_FIELDS).map(([key,spec])=>{
    const label=doc.createElement('label'),title=doc.createElement('span');
    const output=doc.createElement('output'),input=doc.createElement('input');
    input.type='range';input.dataset.pilot=key;
    for(const attr of ['min','max','step','value'])input[attr]=spec[attr];
    label.append(title,output,input);$('controls').append(label);
    input.oninput=refreshSettings;
    return {key,title,output,input};
  });
  const buttons=Object.entries(presets).map(([name,[zh,en,config]])=>{
    const button=doc.createElement('button');button.dataset.pilotPreset=name;
    button.onclick=()=>{
      const preset=pilotSettings(config);
      for(const {key,input} of controls)input.value=preset[key];
      refreshSettings();
    };
    $('presets').append(button);return {button,zh,en,config:pilotSettings(config)};
  });
  const settings=()=>pilotSettings(Object.fromEntries(controls.map(({key,input})=>[key,Number(input.value)])));
  function refreshSettings(){
    const config=settings();
    for(const {key,input,title,output} of controls){
      const [zh,en,unit]=fields[key];
      text(title,L(zh,en));text(output,input.value+' '+unit);
      input.setAttribute('aria-label',title.textContent);
      input.setAttribute('aria-valuetext',output.textContent);
    }
    for(const {button,zh,en,config:preset} of buttons){
      text(button,L(zh,en));button.setAttribute('aria-pressed',String(controls.every(({key})=>config[key]===preset[key])));
    }
    const limit=config.cornerKmh>config.cruiseKmh?L('弯速受巡航目标限制。','Cruise caps the corner target. '):'';
    const tip=config.cornerKmh>=38?L('试试在干路和雨后各跑一次，观察快弯是否越界。','Try dry and damp roads. Does the car stay in the lane?'):
      L('前视过短易摆动，过长易切弯。试试只改松油距离。','Short lookahead can weave. Long lookahead can cut corners. Try changing only early release.');
    text($('tip'),limit+tip);
    text($('run'),L('复位并自动驾驶','Reset & drive')+' · '+L(...conditions[condition.value]));
  }
  function isOwner(){
    const record=getRecording();
    return record?.recording&&record.id===active?.recordId;
  }
  function blocked(){
    if(getSessionMode()!=='live')return L('请先返回现场。','Return to the live scene first.');
    if(!getPaused())return L('请先暂停。','Pause to start.');
    const record=getRecording();
    if(record?.recording||record?.replaying||mount.dataset.stage==='running')
      return L('请先结束当前任务、记录或回放。','End the current mission, recording or replay first.');
    return '';
  }
  async function start(){
    if(active||busy||blocked())return;
    const config=settings(),preset=condition.value;
    busy=true;parked=false;update();
    try{
      const {descriptor}=await onPrepare(preset,{prepareSim:prepareRoadPilot});
      const sim=getSim(),{weatherPreset,visualRain}=getScene();
      if(getContext()!=='city'||!getPaused()||getSessionMode()!=='live'||getRecording()?.recording||
        descriptor.presetId!==(preset==='dry-day'?'dry-day':'after-rain')||
        weatherPreset!==(preset==='after-rain-night'?'wet-night':'clear-day')||visualRain)
        throw Error(L('现场或路况不匹配，请重新准备。','Scene or grip mismatch. Prepare again.'));
      completeResourcePreparation(sim,true);
      const trial=new RoadPilotTrial(sim,config),scene={weatherPreset,visualRain};
      const record=onStart(descriptor,config);
      if(!record?.recording||!record.id)throw Error(L('记录器未就绪。','Recorder unavailable.'));
      trial.mission.recordId=record.id;
      active={trial,sim,recordId:record.id,condition:preset,scene};
      hudMount.scrollTop=0;h('record').hidden=false;
    }catch(error){notify(error.message,6500);}
    finally{busy=false;update();}
  }
  function parkHint(){
    if(last.reason==='simulation-fault')return L('已暂停，复位前请查看故障记录。','Paused. Check the fault report before resetting.');
    if(last.tracking.terminalKmh===null)return L('已暂停，恢复前请检查车况。','Paused. Check the car before resuming.');
    return last.tracking.terminalKmh>1?
      L('已暂停，车辆仍在移动。恢复驾驶先制动。','Paused in motion. Brake first when you resume.'):
      L('已暂停。继续后由你驾驶。','Paused. Resume for manual control.');
  }
  function finish(reason,park=false){
    if(!active)return;
    const own=isOwner(),context=active,{trial,sim}=active;
    active=null;parked=park;h('record').hidden=true;
    const run=trial.result(sim,reason);
    last=resultData(trial,run,context);
    const match=finishes.find(previous=>resourceRunDifference(run,previous.run));
    previous=match?.summary??null;
    if(run.completed){
      finishes.unshift({run,summary:last});
      finishes.length=Math.min(4,finishes.length);
    }
    if(own){
      recordEvent('road_pilot_result',last);
      onFinish(run.reason);
    }
    last.sessionOnly=!!getRecording()?.persistence?.sessionOnly;
    renderResult($('result'),last,previous);
    const message=verdict(last.reason)+(park?' · '+parkHint():'');
    notify(message,park&&doc.defaultView.innerWidth>700?5200:2400);
    if(park)onPark();
    update();
  }
  function cancel(reason='manual-takeover'){
    if(active)finish(reason);
    else if(parked){parked=false;hud.hidden=true;}
  }
  const axes=['steer','throttle','brake','lift','roll','pitch','boost','frontJets','rearJets'];
  function beforeStep(input,dt){
    if(!active)return input;
    if(!isOwner())finish('recording-ended-externally');
    else if(axes.some(key=>input[key]))finish('manual-takeover');
    else if(getContext()!=='city'||getSim()!==active.sim||active.sim.mode!=='drive'||getSessionMode()!=='live')finish('mode-changed');
    else if(!Number.isFinite(dt)||Math.abs(dt-1/120)>1e-8)finish('non-fixed-step');
    return active?{...input,...active.trial.nextInput()}:input;
  }
  function afterStep(t,applied){
    if(!active)return;
    const {trial,sim}=active,reason=trial.observe(sim,t);
    const input=trial.command?.input;
    if(t.fault)finish('simulation-fault',true);
    else if(!isOwner())finish('recording-ended-externally');
    else if(!input||axes.some(key=>(applied[key]||0)!==(input[key]||0)))finish('input-changed');
    else if(reason)finish(reason,true);
  }
  let lastCondition=null,lastLocked=null;
  function update(){
    if(active&&!isOwner())return finish('recording-ended-externally');
    if(parked&&(!getPaused()||getContext()!=='city'||getSessionMode()!=='live'))parked=false;
    if(lastCondition!==condition.value){lastCondition=condition.value;refreshSettings();}
    const locked=busy||!!active;
    if(mount.hasAttribute('data-pilot-running')!==locked){
      mount.toggleAttribute('data-pilot-running',locked);
      mount.querySelector('.route-setup').inert=locked;
    }
    if(panel.open){
      const hint=locked?'':blocked();
      text($('notice'),hint);
      $('run').hidden=!!active;$('run').disabled=locked||!!hint;
      $('takeover').hidden=!active;
      $('inspect').hidden=!last||locked;$('inspect').disabled=!!getRecording()?.recording;
      $('result').hidden=!last||locked;
      if(lastLocked!==locked){
        lastLocked=locked;
        for(const {input} of controls)input.disabled=locked;
        for(const {button} of buttons)button.disabled=locked;
      }
    }
    hud.hidden=!active&&!parked;
    if(active){
      const {trial}=active,{t,command,mission}=trial;
      const phase=command?.phase??'drive';
      text(h('label'),getPaused()?L('自动驾驶 · 暂停','Auto · paused'):L('自动 · ','Auto · ')+L(...phases[phase]));
      text(h('action'),L('接管','Take over'));
      text(h('record'),f(t.simTime-mission.startedAt,1)+' s · '+L('停止并查看记录','Stop & inspect'));
      text(h('live'),f(mission.timing.progress.distanceM,0)+' m · '+L('目标 ','Target ')+f(command?.targetKmh,0)+' km/h · '+f(t.energyKWh*1000,1)+' Wh');
      text(h('detail'),L('横偏 ','Offset ')+f(command?.errorM)+' m · '+L('操纵即接管','Drive to override'));
    }else if(parked){
      text(h('label'),verdict(last.reason));text(h('action'),L('对照','Results'));
      text(h('live'),f(last.elapsedS)+' s · '+f(last.netWh)+' Wh · '+last.sectors.length+'/4');
      text(h('detail'),parkHint());
    }
  }
  function translate(){
    text($('title'),L('自动驾驶实验 · 纯追踪','Auto drive · Pure pursuit'));
    text($('intro'),L('只沿用上方路况。固定 120 Wh、65 秒、松油滑行，制动按车辆设置回收。操纵即接管，单独计分。','Uses the road preset above. Fixed 120 Wh, 65 s and coasting. Brake regen follows vehicle settings. Drive to override. Separate from manual scores.'));
    text($('takeover'),L('结束并交还驾驶','End & take over'));
    text($('inspect'),L('记录与重放','Record & replay'));
    refreshSettings();renderResult($('result'),last,previous);update();
  }
  $('run').onclick=start;
  $('takeover').onclick=()=>cancel();
  $('inspect').onclick=()=>onInspect(last?.recordId);
  h('record').onclick=()=>{
    if(!active)return;
    finish('pilot-ended',true);
    onInspect(last.recordId);
  };
  h('action').onclick=()=>{
    if(active)return cancel();
    onOpen();panel.open=true;update();
    $('result').scrollIntoView({block:'center'});
    $('inspect').focus({preventScroll:true});
  };
  panel.ontoggle=update;
  condition.addEventListener('change',refreshSettings);
  const unsubscribe=onLanguageChange(translate);
  translate();
  return {beforeStep,afterStep,update,cancel,needsFixedStep:()=>!!active,
    getState:()=>structuredClone({
      active:!!active,parked,recordId:active?.recordId??last?.recordId??null,
      config:active?.trial.config??settings(),condition:active?.condition??condition.value,
      phase:active?.trial.command?.phase??null,steps:active?.trial.steps??0,
      lastResult:last,baseline:previous
    }),
    dispose(){cancel('dispose');unsubscribe();condition.removeEventListener('change',refreshSettings);hud.remove();panel.remove();}
  };
}
