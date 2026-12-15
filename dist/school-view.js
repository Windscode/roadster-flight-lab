import {actionKeyLabel,sharedInputs} from './semantic-input.js';
import {getLanguage} from './i18n.js';
import {exportJson} from './export-download.js';

const local=(zh,en)=>getLanguage()==='en'?en:zh;
const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
const actions={
  forward:['加速','Accelerate'],brake:['制动','Brake'],flight:['辅助飞行','Flight assist'],
  liftUp:['升高','Climb'],land:['自动着陆','Auto land']
};
function instruction(s){
  switch(s.phase){
    case 'drive':return [
      local('加速到 25 km/h','Reach 25 km/h'),
      local('按住加速。达到目标后松开。练习车松油后滑行。','Hold the accelerator. Release at speed. This car will coast.')];
    case 'brake':return [
      local('刹停，保持制动','Brake to a full stop'),
      local('按住制动直到四轮稳定，看到起飞提示后松开。','Hold the brake until all four wheels settle. Release when cleared for takeoff.')];
    case 'hover':return s.action ? [
      local('升到 4 m','Take off to 4 m'),
      local('轻按一次辅助飞行。喷口会自动增推并保持高度。','Tap flight assist once. The jets will lift the car and hold altitude.')] : [
      local('等待悬停稳定','Let the car settle'),
      local('观察垂直速度。接近零时，车辆会在 4 m 附近悬停。','Watch the climb rate approach zero as the car settles near 4 m.')];
    case 'climb':return s.canRelease ? [
      local('松开升高','Release climb'),
      local('给车留出减速距离，等待它在 6 m 以上重新悬停。','Let the car slow down and settle above 6 m.')] : [
      local('升到 6 m 以上','Climb above 6 m'),
      local('按住升高，看到松开提示就放手。练习上限 20 m。','Hold climb briefly, then release at the cue. The lesson ceiling is 20 m.')];
    case 'land':return s.action ? [
      local('返回地面','Return to the ground'),
      local('轻按一次自动着陆，观察下沉速度和轮胎接地情况。','Tap auto land once. Watch the descent rate and wheel contact.')] : [
      s.wheels?local('等待四轮停稳','Let the wheels settle'):local('正在自动降落','Descending'),
      local('接地后会切回驾驶模式。四轮稳定 0.6 秒即可完成。','Drive mode returns at touchdown. Hold stable ground contact for 0.6 s.')];
  }
}
function brief(s){
  if(s.status==='completed')return local('五项训练完成','Five steps complete');
  const cause={
    timeout:['训练达到 180 秒，请重试。','Time limit of 180 s reached. Try again.'],
    runout:['已越过练习区，请提前制动。','Outside the training area. Brake sooner.'],
    ceiling:['超过 20 m，请提前松开升高。','Above 20 m. Release climb sooner.'],
    solver:['求解器停止，请检查记录。','Solver stopped. Check the recording.'],
    recording:['记录中断，请重试。','Recording interrupted. Try again.']
  };
  return local(...(cause[s.reason]??['训练结束','Lesson ended']));
}
export function createSchoolView({mount,getSession,pause,retry,leave,replay}){
  const panel=document.createElement('section');
  panel.className='school';
  panel.setAttribute('data-no-i18n','');
  panel.hidden=true;
  panel.innerHTML=`
    <div class="school-nav">
      <button type="button" id="school-pause"></button>
      <button type="button" id="school-retry"></button>
      <button type="button" id="school-leave"></button>
    </div>
    <article>
      <header><span></span><strong></strong></header>
      <div class="school-steps" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
      <h2 aria-live="polite"></h2><p></p>
      <div class="school-data"><b></b><b></b><b></b><b></b></div>
      <button type="button" id="school-input"><span></span><kbd></kbd></button>
      <div class="school-export"><button type="button" id="school-replay"></button><button type="button" id="school-save"></button></div>
      <small></small>
    </article>`;
  mount.append(panel);
  const $=selector=>panel.querySelector(selector);
  const nav=$('#school-pause'),pad=$('#school-input'),save=$('#school-save');
  const bars=[...panel.querySelectorAll('i')],data=[...panel.querySelectorAll('.school-data b')];
  nav.onclick=pause;
  $('#school-retry').onclick=retry;
  $('#school-leave').onclick=leave;
  $('#school-replay').onclick=replay;
  save.onclick=()=>{
    const record=getSession()?.record;
    if(record)void exportJson(()=>record,'roadster-first-flight-'+record.id+'.json');
  };
  let pressed=null,pressedAction=null;
  function down(token){
    const action=getSession()?.action;
    if(!action||pressed!==null||pad.disabled)return;
    pressed=token;pressedAction=action;
    sharedInputs.touch(action,true,token);
    pad.classList.add('pressed');
  }
  function up(token){
    if(token!==pressed||pressed===null)return;
    sharedInputs.touch(pressedAction,false,token);
    pressed=null;
    pad.classList.remove('pressed');
  }
  pad.addEventListener('pointerdown',e=>{
    if(e.button!==0||pressed!==null)return;
    e.preventDefault();pad.setPointerCapture(e.pointerId);down(e.pointerId);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])pad.addEventListener(type,e=>up(e.pointerId));
  pad.addEventListener('keydown',e=>{if(e.code==='Enter'&&!e.repeat)down('school-key');});
  pad.addEventListener('keyup',e=>{if(e.code==='Enter')up('school-key');});
  pad.addEventListener('blur',()=>up('school-key'));
  function update(paused){
    const session=getSession();
    panel.hidden=!session;
    if(!session){up(pressed);return;}
    const s=session.snapshot(),done=!session.active;
    panel.dataset.state=done?'finished':paused?'paused':'running';
    if(done||paused||!s.action)up(pressed);
    panel.setAttribute('aria-label',local('首次飞行','First flight'));
    text($('header span'),local('首次飞行','FIRST FLIGHT'));
    text($('header strong'),done?s.events.length+' / 5':'0'+(s.index+1)+'   /   05');
    bars.forEach((b,i)=>{b.className=i<s.events.length?'past':!done&&i===s.index?'now':'';});
    text(nav,local(paused?'继续':'暂停',paused?'Resume':'Pause')+'  ·  '+actionKeyLabel('pause'));
    text($('#school-retry'),local('重试','Retry')+'  ·  '+actionKeyLabel('reset'));
    text($('#school-leave'),local('返回菜单','Menu')+'  ·  ESC');
    nav.hidden=done;
    save.hidden=!done||!session.record;
    $('#school-replay').hidden=save.hidden;
    text($('#school-replay'),local('逐步复盘','Replay'));
    text(save,local('保存记录','Save run')+'  ↗');
    const [title,description]=done?[brief(s),local('打开复盘查看离地和接地时刻。保存 JSON 后可随时重算。','Inspect liftoff and touchdown in Replay. Save the JSON to rerun it later.')]:
      paused?[local('训练已暂停','Training paused'),local('选择继续，回到当前步骤。','Resume to continue this step.')]:instruction(s);
    text($('h2'),title);text($('p'),description);
    const metrics=done?[
      [local('最高车速','Top speed'),s.peakSpeedKmh.toFixed(1)+' km/h'],
      [local('最高高度','Peak height'),s.peakHeightM.toFixed(1)+' m'],
      [local('触地前垂速','Pre-contact'),s.contactVyMps===null?'—':s.contactVyMps.toFixed(2)+' m/s'],
      [local('外供气量','External air'),s.airKg.toFixed(1)+' kg']
    ]:[
      [local('车速','Speed'),Math.abs(s.speedKmh).toFixed(1)+' km/h'],
      [local('高度','Height'),s.heightM.toFixed(1)+' m'],
      [local('垂速','Climb rate'),s.vyMps.toFixed(1)+' m/s'],
      [local('承重轮','Loaded'),s.wheels+' / 4']
    ];
    metrics.forEach(([label,value],i)=>{text(data[i],value);if(data[i].dataset.label!==label)data[i].dataset.label=label;});
    pad.hidden=done;
    pad.disabled=paused||!s.action;
    const name=actions[s.action];
    const verb=s.canRelease?local('松开','Release'):['land','flight'].includes(s.action)?local('轻按','Tap'):local('按住','Hold');
    text($('button#school-input span'),paused?local('已暂停','Paused'):name?verb+'  '+local(...name):local('观察响应','Watch the response'));
    text($('kbd'),!paused&&name?actionKeyLabel(s.action):'···');
    pad.dataset.release=String(s.canRelease);
    text($('small'),done?local('训练用时','Elapsed')+' '+s.timeS.toFixed(1)+' s   ·   '+local('电池净耗','Net draw')+' '+s.batteryWh.toFixed(1)+' Wh':
      local('独立练习车   /   外部供气   /   每次开放一项操纵','Training car   /   External air   /   One input per step'));
  }
  return {update};
}
