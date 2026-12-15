import {holdButton} from './training-input.js';
import {AIR_GATES} from './air-gates.js';
import {actionKeyLabel,sharedInputs} from './semantic-input.js';
import {getLanguage} from './i18n.js';
import {exportJson} from './export-download.js';
import {createAirBeacons} from './air-beacons.js';
import {courseLog} from './tower-log.js';
import {trialPlot,trialCue,L,f} from './tower-cues.js';

const copy={
  camera:['机位','View'],pause:['暂停','Pause'],resume:['继续','Resume'],leave:['退出','Exit'],
  retry:['重试','Retry'],next:['下一门','Next gate'],save:['保存','Save'],replay:['复盘','Replay'],
  flight:['起飞','Take off'],land:['垂降','Land'],liftUp:['上升','Rise'],liftDown:['下降','Lower'],
  forward:['前进','Fwd'],reverse:['后退','Back'],rollLeft:['左移','Left'],rollRight:['右移','Right'],brake:['制动','Brake'],
  calm:['静风','Calm'],breeze:['侧风 9 ± 2 m/s','Crosswind 9 ± 2 m/s'],squall:['阵风 18 ± 7 m/s','Gusts 18 ± 7 m/s'],
  'gate-margin':['包围球越过通道边界','Enclosing sphere left the opening'],
  'gate-reversed':['未飞出便折返','Reversed before exit'],
  'gate-missed':['先穿过完整通道再着陆','Fly all the way through before landing'],
  hard:['接地过快或车身倾角过大','Excessive contact speed or bank'],
  outside:['飞出训练区域','Outside the training area'],
  pad:['落点超出 3 m 半径','Outside the 3 m landing circle'],
  landed:['已停稳','Settled'],collision:['接触障碍物','Struck an obstacle'],
  timeout:['超过 130 秒','Time limit of 130 seconds'],
  solver:['求解器停止','Solver stopped'],recording:['记录中断','Recording stopped']
};
const say=id=>copy[id]?L(...copy[id]):id;
const paint=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
const shortcut=id=>actionKeyLabel(id).split(' / ')[0];
const label=(k,id=k)=>say(k)+'  ·  '+shortcut(id);
const steps=['forward','reverse','rollLeft','rollRight','liftUp','liftDown','land','brake'];

export function createTowerView({mount,scene,getTrial,prepare,leave,pause,fly,camera,replay}){
  const doc=mount.ownerDocument,beacons=createAirBeacons(scene);
  const scores=courseLog();
  const root=doc.createElement('section');
  root.hidden=true;root.className='tower-run';root.dataset.noI18n='';
  const btn=id=>`<button type="button" data-tower="${id}"></button>`;
  root.innerHTML=`
    <nav>${btn('camera')}${btn('pause')}${btn('retry')}${btn('leave')}</nav>
    <article class="tower-brief">
      <header><span>VESPER &nbsp; / &nbsp; PRECISION</span><b data-tower="progress"></b></header>
      <h2 data-tower="title"></h2>
      <div class="tower-options">
        <select data-tower="gate"></select>${btn('flip')}
        <select data-tower="wind"></select>
      </div>
      <div class="tower-info" data-tower="info"></div>
      <p data-tower="help"></p>
      <div class="tower-actions">${btn('flight')}${btn('next')}${btn('replay')}${btn('save')}</div>
      <footer data-tower="foot"></footer>
    </article>
    <section class="tower-instruments">
      <div class="tower-cue">
        <header><span data-tower="name"></span><b data-tower="clock"></b></header>
        <h3><span data-tower="prompt" aria-live="polite"></span><kbd></kbd></h3>
        <div class="tower-progress"><i></i></div>
        <div class="tower-line" data-tower="vertical"></div>
        <div class="tower-line" data-tower="horizontal"></div>
      </div>
      <div class="tower-radar">
        <strong data-tower="focus"></strong>
        <canvas width="320" height="320"></canvas>
        <small data-tower="symbols"></small>
      </div>
      <div class="tower-hands">${steps.map(btn).join('')}</div>
    </section>`;
  mount.append(root);
  const $=k=>root.querySelector('[data-tower="'+k+'"]'),ui=Object.fromEntries(
    ['brief','instruments','cue','options','radar','hands'].map(k=>[k,root.querySelector('.tower-'+k)])
  );
  const bar=root.querySelector('.tower-progress i'),cap=root.querySelector('kbd'),canvas=root.querySelector('canvas');
  const release=steps.filter(k=>k!=='land').map(k=>holdButton($(k),k,'tower'));
  const reset=changes=>{
    const s=getTrial();if(!s)return;
    prepare({code:s.course.gate.code,sign:s.course.sign,wind:s.wind,...changes});
  };
  $('gate').onchange=()=>reset({code:$('gate').value});
  $('wind').onchange=()=>reset({wind:$('wind').value});
  $('flip').onclick=()=>reset({sign:-getTrial().course.sign});
  $('retry').onclick=()=>reset({});
  $('next').onclick=()=>reset({code:AIR_GATES[(getTrial().course.gate.index+1)%AIR_GATES.length].code});
  $('flight').onclick=()=>fly('flight');
  $('land').onclick=()=>fly('land');
  $('camera').onclick=camera;$('leave').onclick=leave;$('pause').onclick=pause;
  $('replay').onclick=replay;
  $('save').onclick=()=>{
    const q=getTrial();
    if(q?.record)exportJson(q.record,'roadster-'+q.course.id+'-'+q.wind+'.json');
  };
  function localize(q){
    const options=(item,choices,selected,aria)=>{
      item.replaceChildren();
      item.setAttribute('aria-label',aria);
      for(const [value,text] of choices){
        const el=doc.createElement('option');el.value=value;el.textContent=text;item.append(el);
      }
      item.value=selected;
    };
    options($('gate'),AIR_GATES.map(g=>[g.code,g.code+' · '+L(g.zh,g.en)]),q.course.gate.code,L('选择塔门','Gate'));
    options($('wind'),['calm','breeze','squall'].map(k=>[k,say(k)]),q.wind,L('选择横风','Wind'));
    paint($('flip'),(q.course.sign>0?'+':'−')+q.course.gate.normal.toUpperCase()+'  ⇄');
    $('flip').setAttribute('aria-label',L('交换起点和终点','Swap start and finish'));
    for(const id of ['camera','flight',...steps])paint($(id),label(id));
    paint($('retry'),label('retry','reset'));
    paint($('leave'),say('leave')+'  ·  Esc');
    paint($('next'),say('next'));paint($('save'),say('save'));paint($('replay'),say('replay'));
    paint($('symbols'),L('● 位置   ○ 松键预估','● Now   ○ On release'));
    root.setAttribute('aria-label',L('穿楼试飞','Tower trial'));
  }
  function brief(q,s,info){
    const ready=s.status==='ready',done=s.status==='completed',course=q.course;
    const {gate:g}=course;
    const best=info.best?f(info.best.seconds,2)+' s':'—';
    ui.options.hidden=!ready;
    $('flight').hidden=!ready;$('replay').hidden=$('save').hidden=!q.record;$('next').hidden=ready;
    paint($('progress'),info.completed+' / 22');
    const result=done?(s.precise?L('精确着陆','Precision landing'):L('成功着陆','Landed')):L('本次中断','Run ended');
    paint($('title'),ready?L('手飞穿楼','Tower trial'):g.code+' · '+result);
    const goal=L('门心 Y','Gate Y'),landing=L('落区 Y','Pad Y');
    const items=ready?[[goal,f(g.y)+' m'],[L('航程','Run'),f(course.runM,0)+' m'],[landing,f(course.to.y)+' m']]:
      [[L('用时','Time'),f(s.timeS,2)+' s'],[L('穿门偏差','Gate error'),f(s.pass.center?.offsetM,2)+' m'],
       [L('接地偏差','Touch error'),f(s.touchdown?.errorM,2)+' m'],[L('最小余隙','Min gap'),f(s.pass.minMarginM,2)+' m'],
       [L('接地速度','Contact'),f(s.touchdown?.normalMps,2)+' m/s'],[L('外供','Air'),f(s.externalKg,0)+' kg']];
    $('info').replaceChildren();
    for(const [title,value] of items){
      const d=doc.createElement('div'),b=doc.createElement('b');
      d.textContent=title;b.textContent=value;d.append(b);$('info').append(d);
    }
    const keys=ids=>ids.map(shortcut).join('/');
    const guide=L(
      `${keys(['liftUp','liftDown'])} 升降，${keys(['forward','reverse'])} 前后，${keys(['rollLeft','rollRight'])} 横移。穿过门心后，在半径 3 m 的落区内停稳。`,
      `${keys(['liftUp','liftDown'])} altitude, ${keys(['forward','reverse'])} forward/back, ${keys(['rollLeft','rollRight'])} sideways. Fly through and settle within 3 m of the pad centre.`);
    const detail=done?(s.precise?L('门心偏差 ≤ 1.25 m，接地偏差 ≤ 1.5 m。','Gate error ≤ 1.25 m and touchdown error ≤ 1.5 m.'):
      L('挑战精确着陆，穿门偏差控制在 1.25 m 内，接地偏差在 1.5 m 内。','For precision, cross within 1.25 m and land within 1.5 m.')):
      say(s.reason)+(s.reason==='pad'?L('。先减小水平速度，有风时按住下降并横移修正。','. Slow down first. In wind, hold descent and correct sideways.'):'');
    paint($('help'),ready?guide:detail);
    const badge=info.faster?L('新纪录','New best'):L('个人最佳','Best');
    const status=info.saved?badge+' '+best+(info.best?.precise?'  ✧':''):L('仅本次会话','Session only');
    paint($('foot'),(ready?L('独立练习车 · 稳姿外供','Practice car · G · external air'):
      L('记录可导入「记录与重放」','Import JSON in Record & replay'))+'  ·  '+status);
  }
  let current=null,last='',stamp=-1,info;
  function update(paused){
    const q=getTrial();
    if(!q){
      if(current){beacons.clear();for(const off of release)off();}
      current=null;root.hidden=true;last='';return;
    }
    const key=[q.status,paused,getLanguage(),sharedInputs.profile.revision].join('/');
    const changed=current!==q||key!==last;
    if(!changed&&q.steps-stamp<5)return;
    stamp=q.steps;
    const s=q.snapshot(),{gate:g}=q.course;
    if(current!==q){
      current=q;
      beacons.attach({trial:q.course,segments:[],goal:q.goal});
      info=scores.info(s);
    }
    if(changed){
      root.hidden=false;root.dataset.stage=q.status;
      const active=q.active;
      $('pause').hidden=!active;
      paint($('pause'),label(paused?'resume':'pause','pause'));
      $('retry').hidden=q.status==='ready';
      for(const off of release)off();
      ui.brief.hidden=active;ui.instruments.hidden=!active;
      localize(q);
      if(!active){
        if(q.status==='completed'&&!last.startsWith('completed/'))info=scores.submit(s);
        brief(q,s,info);
      }
      const tone='#'+g.tint.toString(16).padStart(6,'0');
      root.style.setProperty('--mark',tone);
      root.dataset.paused=String(active&&paused);
      for(const id of steps)$(id).disabled=paused;
      paint($('name'),g.code+'  /  '+L(g.zh,g.en)+'  ·  '+L('外供','EXT'));
      last=key;
    }
    if(!q.active)return;
    const cue=paused?{action:'pause',instruction:say('resume'),key:shortcut('pause')}:trialCue(s,q.course,q.pilotInput);
    const d=s.guidance,pad=!!s.pass.center;
    paint($('prompt'),cue.instruction);paint(cap,cue.key||'···');
    paint($('clock'),f(s.timeS,1)+' s');
    const height=pad?q.course.to.y:g.y;
    paint($('vertical'),'Y '+f(s.position.y)+' / '+f(height)+' m    '+(s.vy<0?'↓ ':'↑ ')+f(Math.abs(s.vy))+' m/s');
    paint($('horizontal'),(pad?L('距落点 ','Pad '):L('距门心 ','Gate '))+f(pad?d.padM:d.gateM)+' m    '+
      L('水平 ','XZ ')+f(Math.hypot(d.forwardMps,d.lateralMps),2)+' m/s');
    bar.style.width=Math.min(100,Math.max(0,d.travelled/q.course.runM*100))+'%';
    paint($('focus'),pad?L('落区俯视','PAD  /  PLAN'):L('门心正视','GATE  /  FRONT'));
    trialPlot(canvas,s,q.course);
    root.dataset.cue=cue.action??'release';
    for(const id of steps)$(id).classList.toggle('suggest',cue.action===id);
    $('land').disabled=paused||q.landing;
  }
  return {update};
}

// A survey lens shows the selected opening while the car waits on its
// actual start pad. Prefer a slightly off-axis view, then shorten the
// sight line if another physical building would occlude that approach.
export function towerSurvey(trial){
  const {course:{gate:g,from,sign},world}=trial;
  const k=g.normal,side=k==='z'?'x':'z';
  const aim={x:g.x,y:g.y,z:g.z};
  for(const d of [29,16,7,0])for(const offset of [9,-7,0]){
    const eye={...from,y:g.y+Math.min(11,(g.top-g.bottom)*.22),
      [k]:from[k]-sign*d,[side]:from[side]+offset*sign};
    if(!world.hit(eye,aim,.75))return {eye,aim};
  }
  return {eye:{...from,y:g.y},aim};
}
export function showSurvey(camera,trial,w,h){
  const {eye,aim}=trial.survey??=towerSurvey(trial);
  camera.position.set(eye.x,eye.y,eye.z);
  camera.up.set(0,1,0);camera.lookAt(aim.x,aim.y,aim.z);
  const portrait=w/h<.88;
  camera.fov=portrait?69:52;camera.zoom=1;
  camera.setViewOffset(w,h,portrait?0:-Math.min(215,w*.19),portrait?h*.222:0,w,h);
}
