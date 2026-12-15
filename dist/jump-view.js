import {stripLights} from './jump-lights.js';
import {getLanguage} from './i18n.js';
import {sharedInputs,actionKeyLabel} from './semantic-input.js';
import {holdButton} from './training-input.js';
import {courseLog} from './tower-log.js';
import {jumpCue,jumpProfile} from './jump-cues.js';
import {exportJson} from './export-download.js';

const L=(zh,en)=>getLanguage()==='en'?en:zh;
const print=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'—';
const label=id=>actionKeyLabel(id).split(' / ')[0];
const put=(element,value)=>{if(element.textContent!==value)element.textContent=value;};
const fail={
  hard:['接地过猛。提高起飞速度，或提早请求降落，给最后的缓降留气。','Hard contact. Launch faster or request landing earlier to leave air for the flare.'],
  early:['过早接地。穿完两道光门再落地。','Early contact. Stay above the road through both gates.'],
  uncontrolled:['未接管降落。进入第一道光门后按降落键。','No landing request. Use the landing key after gate one.'],
  low:['低于光门。起飞要早于第一道门，降落指令则要留到进门后。','Below the window. Launch well before gate one and request landing after entry.'],
  high:['超过光门上缘。保持起飞设定高度。','Above the window. Keep the launch height.'],
  long:['越过停车区。下一趟提早制动，留意预计停车点。','Overshoot. Brake earlier and watch the projected stop.'],
  outside:['离开赛道。保持在直道内。','Out of bounds. Stay on the strip.'],
  timeout:['时间到。接地后若速度过低，可再次加速。','Time up. Add power again after landing if the car slows too soon.'],
  solver:['求解器停止。保存记录以便检查。','Solver halted. Save the run for inspection.'],
  recording:['记录中断。请重新开始。','Recording interrupted. Restart the run.'],
  collision:['发生碰撞。请调整起飞和降落时机。','Impact. Adjust launch and landing timing.']
};
const words={
  forward:['加速','Drive'],flight:['起飞','Lift'],land:['降落','Land'],brake:['制动','Brake'],
  camera:['视角','Camera'],pause:['暂停','Pause'],reset:['重试','Retry'],
  accelerate:['按住加速','Hold to accelerate'],launch:['现在起飞','Lift now'],coast:['松开加速','Release drive'],
  descent:['松开加速，等待接地','Release and let it land'],roll:['滑行，准备制动','Coast to the brake cue'],
  resume:['补油接近停车区','Add power'],settle:['保持制动','Hold the brake'],stopping:['现在制动','Brake now'],
  dry:['晴天 · 干地','Day · Dry'],wet:['雨后 · 湿地','Night · Wet'],landNow:['现在降落','Land now']
};
const term=id=>L(...words[id]);
const buttons=['forward','flight','land','brake'];
const key=id=>term(id)+' · '+label(id);
const button=id=>`<button type="button" data-j="${id}"></button>`;
const stat=id=>`<div><span data-j="${id}Label"></span><strong data-j="${id}"></strong></div>`;
export function createJumpView({mount,scene,session,prepare,camera,pause,leave,command,replay}){
  const root=document.createElement('section');
  root.className='jump-run';root.hidden=true;root.dataset.noI18n='';
  root.innerHTML=`<nav>${button('camera')}${button('pause')}${button('reset')}${button('exit')}</nav>
    <div class="jump-card" data-j="card">
      <header>SPRINT &nbsp;/&nbsp; 180 M <span data-j="pb"></span></header>
      <h2 data-j="title"></h2>
      <div data-j="conditions">${button('dry')}${button('wet')}</div>
      <div class="jump-profile" data-j="profile"></div>
      <div class="jump-grid">${stat('one')}${stat('two')}${stat('three')}</div>
      <p data-j="intro"></p>
      <div class="jump-actions" data-j="actions">${button('retry')}${button('review')}${button('save')}</div>
      <small data-j="fine"></small>
    </div>
    <div class="jump-flight" data-j="info">
      <header><span data-j="road"></span><span data-j="time"></span></header>
      <div class="jump-order"><b data-j="cue"></b><kbd data-j="press"></kbd></div>
      <div class="jump-meter"><i data-j="meter"></i></div>
      <div class="jump-next"><span data-j="next"></span><span data-j="remain"></span></div>
    </div>
    <div class="jump-instruments" data-j="dash">
      <div class="jump-dial"><strong data-j="speed"></strong><span>km/h</span></div>
      <div><div class="jump-counters"><span data-j="dist"></span><span data-j="height"></span></div>
        <div class="jump-tape"><i data-j="tap"></i><b data-j="target"></b></div>
        <div class="jump-counters"><span data-j="tank"></span><span data-j="charge"></span></div>
      </div>
    </div>
    <div class="jump-drive" data-j="pads">
      ${buttons.map(id=>`<button type="button" data-j="${id}"><b></b><span></span></button>`).join('')}
    </div>`;
  mount.append(root);
  const ui=Object.fromEntries([...root.querySelectorAll('[data-j]')].map(e=>[e.dataset.j,e]));
  const log=courseLog('jump');
  const lift=['forward','brake'].map(id=>holdButton(ui[id],id,'jump'));
  let current=null,detach=null,last=null,pair=[],score=null,signature='';
  ui.camera.onclick=camera;ui.exit.onclick=leave;ui.pause.onclick=pause;
  ui.retry.onclick=ui.reset.onclick=()=>prepare({type:'jump',id:session().id});
  for(const id of ['dry','wet'])ui[id].onclick=()=>prepare({type:'jump',id});
  for(const id of ['flight','land'])ui[id].onclick=()=>command(id);
  ui.review.onclick=()=>replay(pair);
  ui.save.onclick=()=>{const q=session();if(q?.record)exportJson(q.record,'roadster-jump-'+q.id+'.json');};

  function card(q){
    const s=q.snapshot(),ready=s.status==='ready',done=s.status==='completed';
    const best=score.best;
    put(ui.pb,(best?'PB '+print(best.seconds,2)+' s':L('限时 32 s','32 s limit'))+(best?.precise?' ✧':''));
    put(ui.title,ready?L('空地接力','Jump & stop'):done?
      (s.precise?L('精准停车','On target'):L('完成接力','Run complete'))+' · '+print(s.timeS,2)+' s':L('未完成','Missed target'));
    ui.profile.innerHTML=jumpProfile(q);
    ui.conditions.hidden=!ready;
    for(const id of ['dry','wet']){
      const active=q.id===id;
      ui[id].setAttribute('aria-pressed',String(active));put(ui[id],term(id));
    }
    const stats=ready?[
      [L('加速至约','Launch near'),(q.id==='wet'?'89':'111')+' km/h'],
      [L('光门高度','Gate height'),'1.5–3.5 m'],[L('停车区','Stop zone'),'180 ± 7 m']]:
      [[L('接地速度','Touchdown'),print(s.touchdown?.normalMps,2)+' m/s'],
        [L('停车偏差','Stop error'),(s.errorM>0?'+':'')+print(s.errorM)+' m'],
        [L('余压','Air left'),print(s.pressureBar,0)+' bar']];
    ['one','two','three'].forEach((k,i)=>{put(ui[k+'Label'],stats[i][0]);put(ui[k],stats[i][1]);});
    const touch=matchMedia('(pointer:coarse)').matches;
    const keys=buttons.map(label);
    const help=touch?L('按住加速，在黄线处松手并点起飞。穿过第一道光门后点降落，接地后按提示补油或制动，停入方框。',
      'Hold Drive. At the yellow stripe, release and tap Lift. Tap Land after gate one. After touchdown use Drive or Brake to stop in the box.'):L(`按住 ${keys[0]} 加速。黄线附近按 ${keys[1]} 起飞并松开加速，穿过第一道光门后按 ${keys[2]} 降落。接地后按住 ${keys[3]} 停进方框。`,
      `Hold ${keys[0]}. At the yellow stripe press ${keys[1]} and release drive. Press ${keys[2]} after gate one. Use ${keys[3]} to stop in the box.`);
    const result=L(`${term(q.id)} · 用气 ${print(s.usedKg)} kg，净用电 ${print(s.usedWh,0)} Wh。${s.precise?'停在中心 1.5 m 内。':'停在中心 1.5 m 内可获精准标记。'}`,
      `${term(q.id)} · ${print(s.usedKg)} kg air, ${print(s.usedWh,0)} Wh net. ${s.precise?'Within 1.5 m of center.':'Stop within 1.5 m for a precision mark.'}`);
    const message=s.reason==='low'&&s.entry?.y>=1.5?
      L('提前跌出高度区间。再晚一点请求降落。','Dropped below the exit. Request landing later.'):
      s.reason==='low'&&s.energyWh<1?L('起飞前电量耗尽。黄线前留电给阀门。','Battery depleted. Leave power for the valves.'):L(...(fail[s.reason]??['','']));
    put(ui.intro,ready?help:done?result:message);
    ui.review.hidden=ui.save.hidden=!q.record;ui.retry.hidden=ready;
    ui.actions.hidden=ready;
    put(ui.retry,key('reset'));put(ui.review,pair.length>1?L('对照上趟','Compare'):L('复盘','Replay'));put(ui.save,L('保存','Save'));
    const tip=ready?L('500 bar · 可用电量 320 Wh · 双门测量重心高度','500 bar · 320 Wh available · gates track CG height'):
      L('起飞','Lift')+' '+print(s.launch?.distanceM)+' m  ·  '+L('降落请求','Land request')+' '+print(s.landing?.distanceM)+' m';
    put(ui.fine,tip+(score.saved?'':L(' · 仅本次',' · Session only')));
  }
  function instruments(q,paused){
    const {t,steps,condition}=q;
    const cue=jumpCue(q),a=paused?'pause':cue.action;
    const order=paused?L('已暂停','Paused'):term(cue.kind==='land'?'landNow':cue.kind==='brake'?'stopping':cue.kind);
    put(ui.road,'180 M  /  '+term(q.id));put(ui.time,print(steps/120,2)+' s');
    put(ui.cue,order);put(ui.press,a?matchMedia('(pointer:coarse)').matches?term(a):label(a):'');
    ui.press.hidden=!a||a==='pause'&&matchMedia('(pointer:coarse)').matches;
    const progress=Math.max(0,Math.min(1,1-((cue.seconds??.2)-.2)));
    ui.meter.style.transform='scaleX('+progress+')';
    const showStop=q.rollout||q.touchdown;
    const next=showStop?L('预计停车点','Projected stop'):cue.soon?key(cue.soon):L('接地余高','Road clearance');
    const right=showStop?print(q.predictedM)+' m':cue.soon?print(Math.max(0,cue.metersLeft))+' m':print(Math.max(0,t.position.y-.62))+' m';
    put(ui.next,next);put(ui.remain,right);
    put(ui.speed,print(t.speedKmh,0));put(ui.dist,print(q.distanceM,1)+' m');
    put(ui.height,'Y '+print(t.position.y,2)+' m');put(ui.tank,print(t.pressureBar,0)+' bar');
    put(ui.charge,print(t.energyKWh*1000,0)+' Wh');
    ui.tank.classList.toggle('danger',t.pressureBar<75);
    ui.charge.classList.toggle('danger',t.energyKWh<.03);
    ui.tap.style.left=Math.min(100,Math.max(0,q.distanceM/1.9))+'%';
    const target=q.launch?q.landing?180:condition.land:condition.takeoff;
    ui.target.style.left=target/1.9+'%';
    const name=a??'coast';
    if(root.dataset.cue!==name)root.dataset.cue=name;
    for(const id of buttons)ui[id].classList.toggle('next',id===a);
    for(const [id,k] of [['forward','throttle'],['brake','brake']])
      ui[id].classList.toggle('down',!paused&&q.pilotInput?.[k]>.1);
  }

  function update(paused){
    const q=session();
    if(current!==q){
      signature='';
      lift.forEach(fn=>fn());
      detach?.();detach=null;
      current=q;root.hidden=!q;
      if(!q)return;
      detach=stripLights(scene,q.condition);
      score=log.info(q);
    }
    if(!q)return;
    const ready=q.status==='ready',active=q.active;
    const id=[q.status,!!q.launch,!!q.landing,paused,getLanguage(),sharedInputs.profile.revision].join('/');
    if(signature!==id){
      signature=id;
      const finished=!active&&!ready;
      if(finished&&q.record&&last!==q.record){
        score=log.submit(q.snapshot());
        pair=[q.record,...(last?[last]:[])];last=q.record;
      }
      root.dataset.state=ready?'ready':active?'active':'finished';
      root.setAttribute('aria-label',L('空地接力','Jump & stop'));
      ui.card.hidden=active;
      ui.info.hidden=ui.dash.hidden=!active;
      ui.pause.hidden=ui.reset.hidden=!active;
      ui.pads.hidden=finished;
      for(const k of ['camera','reset'])put(ui[k],key(k));
      put(ui.pause,(paused?L('继续','Resume'):term('pause'))+' · '+label('pause'));
      put(ui.exit,L('退出','Exit')+' · Esc');
      for(const b of buttons){
        put(ui[b].querySelector('b'),label(b));put(ui[b].querySelector('span'),term(b));
        ui[b].disabled=active&&paused||finished||b==='brake'&&ready||
          (b==='flight'||b==='land')&&q.action!==b;
        if(ready)ui[b].classList.toggle('next',b==='forward');
      }
      if(!active)card(q);
      if(finished||active&&paused)lift.forEach(fn=>fn());
    }
    if(active)instruments(q,paused);
  }
  return {update};
}
