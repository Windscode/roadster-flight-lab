import {L,f,$,all,controls,observers,supply} from './range-config.js';
import {releaseCue} from './range-pilot.js';
import {RANGE} from './range-program.js';
import {GEAR} from './range-ground.js';
import {hz} from './range-chart.js';
import {getLanguage} from './i18n.js';
import {inspect,LIMIT} from './range-files.js';

export const phaseLabel=k=>({
  ready:L('就绪','Ready'),load:L('支脚预载','Preload'),launch:L('起飞','Launch'),air:L('飞行','Airborne'),
  land:L('进近','Approach'),settle:L('接地','Settle'),drop:L('自由落体','Drop'),
  completed:L('完成','Complete'),failed:L('未通过','Failed'),cancelled:L('已终止','Stopped')
})[k]||'—';
const eventLabel=kind=>({
  preload:L('预载','Preload'),release:L('释放','Release'),arm:L('启动','Arm'),fault:L('故障','Fault'),
  lift:L('离地','Liftoff'),land:L('进近','Approach'),cut:L('关阀','Cut'),
  contact:L('初触','Contact'),impact:L('最重触地','Hardest hit'),end:L('结束','End')
})[kind]||kind;
export const signal=reason=>({
  landed:L('着陆成功','Landed'),supported:L('落震后稳定','Supported'),
  strike:L('部件触地','Body strike'),stroke:L('行程超限','Stroke limit'),
  grounded:L('未能离地','No liftoff'),unstable:L('预载不稳','Unstable on deck'),
  tilt:L('倾角超限','Tilt limit'),boundary:L('超出试飞区','Out of bounds'),allocation:L('分配未收敛','Allocation failure'),
  convergence:L('接触未收敛','Contact failure'),hard:L('重着陆','Hard landing'),early:L('提前触地','Early contact'),
  miss:L('偏离落点','Outside pad'),timeout:L('未及时停稳','Timeout'),
  'initial-contact':L('初态与甲板相交','Initial overlap'),cancelled:L('手动终止','Stopped')
})[reason]||'—';

function explain(r){
  const part=r.failure?.id??'';
  switch(r.reason){
    case 'landed':return L('四脚均在目标圈内，连续 0.6 秒保持稳定。','All four feet settled inside the pad for 0.6 s.');
    case 'supported':return L('四脚支承稳定。落震只评估压缩与耗散。','Stable on four feet. Passive drop checks travel and losses.');
    case 'grounded':return L('检查气压、配平和升力余量。','Check charge, trim and lift margin.');
    case 'stroke':return L(`${part} 超过 160 mm。此帧只用于判断越界，未模拟触底后的反弹。`,`${part} exceeded 160 mm. Terminal frame only. No hard-stop rebound model.`);
    case 'strike':return L(`${part} 与甲板接触。检查偏载、安装高度和滚转。`,`${part} hit the deck. Check ballast, mounting height and roll.`);
    case 'tilt':return L('超过 35° 试验边界。检查反馈延迟、偏载或喷口余量。','Past the 35° limit. Check feedback delay, ballast or jet authority.');
    case 'unstable':return L('启动前仍在运动。检查支承范围和重心投影。','Still moving before arm. Check support polygon and mass centre.');
    case 'miss':return L('停稳时最远的支脚在半径 2.55 m 的落点圈外。','The farthest foot ended outside the 2.55 m circle.');
    case 'early':return L('进入降落阶段前已触地，检查供气和喷口状态。','Contact before approach. Check available pressure and jets.');
    case 'hard':{
      const values=[];
      if(r.impact.verticalMps< -RANGE.normalMps)values.push(L('下沉 > 1.40 m/s','descent > 1.40 m/s'));
      if(r.impact.slipMps>RANGE.slideMps)values.push(L('侧滑 > 1.15 m/s','slip > 1.15 m/s'));
      if(r.impact.tiltDeg>RANGE.angleDeg)values.push(L('倾角 > 8°','tilt > 8°'));
      return values.join(' · ');
    }
    case 'boundary':return L('原点超出 X ±17 m、Z −16 至 58 m 或高度 24 m。','Origin exceeded X ±17 m, Z −16 to 58 m or 24 m height.');
    case 'initial-contact':return L('调整释放高度或初始角度。','Change release height or initial angles.');
    case 'timeout':return L('检查推力、载荷和着陆时机。','Check thrust, ballast and timing.');
    case 'cancelled':return L('记录有效，未评定着陆。','Log retained. No landing score.');
    default:return L('求解未收敛，无法判定表现。','Solver did not converge. No performance verdict.');
  }
}
export const row=(title,value)=>`<div class="row"><span>${title}</span><b>${value}</b></div>`;
const metric=(name,value,d,unit)=>row(name,f(value,d)+(Number.isFinite(value)?' '+unit:''));
const jetCount=design=>design.nozzles.filter(n=>n.kind==='lift').length;
const headline=({program:p,design})=>[
  controls()[p.control],L(`${jetCount(design)} 升力喷口`,`${jetCount(design)} lift jets`),
  p.sensors?observers()[p.sensors.source]:'',p.loss?.id?`${p.loss.id} × ${f(p.loss.scale)}`:''
].filter(Boolean).join(' · ');
const label=v=>({matched:L('重算吻合','Matched'),changed:L('重算有差异','Mismatch'),recomputed:L('跨版本重算','New build')})[v]||'';

function card({record:r,verdict:v},i,selected,count){
  const s=r.summary;
  return `<div class="verdict" data-bad="${s.status!=='completed'}" data-i="${i}" data-active="${selected}">
    <div class="section-head"><span class="outcome">${count>1?(i?'B':'A')+'  /  ':''}${signal(s.reason)}</span>
      ${count>1?`<button data-record="${i}" aria-pressed="${selected}">${selected?L('画面中','On view'):L('切换','Show')}</button>`:''}
    </div>
    <small>${headline(r)}</small><p>${explain(s)}</p>
    ${v==='new'?'':`<p class="${v==='matched'?'good':'warn'}">${label(v)} · ${L('显示当前重算结果','Showing current recomputation')}</p>`}
    ${r.program.control==='drop'?metric(L('最大单脚载荷','Peak leg load'),s.peakNormalN/1000,2,'kN'):
      metric(L('中心偏差','Final offset'),s.targetOffsetM,3,'m')+metric(L('累计供气','Gas used'),s.airKg,2,'kg')}
    ${metric(L('压缩峰值','Peak stroke'),s.peakStrokeM*1000,1,'mm')}
    ${s.impact.count?metric(L('最大触地下沉','Worst descent'),-s.impact.verticalMps,3,'m/s'):''}
  </div>`;
}

function difference(tracks){
  const [x,y]=tracks.map(t=>t.record);
  const keys=[['control','策略','Strategy'],['mode','供气','Supply'],['duration','时长','Duration'],
    ['height','高度','Height'],['x','X','X'],['z','Z','Z'],['drop','初态','Initial state'],['wind','横风','Wind'],['loss','故障','Fault'],['sensors','观测','Sensing']];
  const delta=keys.filter(([k])=>JSON.stringify(x.program[k])!==JSON.stringify(y.program[k])).map(([,a,b])=>L(a,b));
  if(JSON.stringify(x.design)!==JSON.stringify(y.design))delta.unshift(L('机架或储气配置','Article or charge'));
  if(x.program.control==='manual'||y.program.control==='manual')delta.push(L('手飞输入','Pilot input'));
  let intro=delta.length?L('差异项','Changed inputs')+' · '+delta.join(' / '):L('输入配置相同','Same setup');
  const both=x.summary.reason==='landed'&&y.summary.reason==='landed'&&x.program.mode===y.program.mode;
  const savings=y.summary.airKg-x.summary.airKg;
  const comparison=both?row(L('供气量 B − A','Gas B − A'),(savings>=0?'+':'')+f(savings,2)+' kg'):'';
  return `<p>${intro}</p>${comparison}<p class="note">${L('按启动时刻对齐，短记录结束后不补点。','Aligned at arm or release. No extrapolation after either run.')}</p>`;
}

export function results(tracks,index,storageOK){
  const {program:p,design,summary:s}=tracks[index].record;
  const label=tracks.length===2?(index?'B':'A')+'  /  ':'';
  $('results').innerHTML=`<div class="section-head"><h2>${L('试飞结果','Flight results')}</h2>
    <span class="small">120 HZ</span></div>
    ${tracks.map((t,i)=>card(t,i,i===index,tracks.length)).join('')}
    ${tracks.length===2?difference(tracks):''}
    <h3>${label}${L('接地与能量','Contact & energy')}</h3>
    ${s.contact?metric(L('首次触地','First contact'),s.contact.touchTimeS,4,'s')+row(L('最重触地脚','Hardest hit'),s.impact.foot||'—')+
      metric(L('最大滑动速度','Peak touch slip'),s.impact.slipMps,3,'m/s')+metric(L('最远脚距','Farthest foot'),s.farthestFootM,3,'m'):''}
    ${metric(L('峰值单脚载荷','Peak leg load'),s.peakNormalN/1000,2,'kN')}
    ${metric(L('阻尼耗散','Damping loss'),s.totals.dampingJ,1,'J')}
    ${metric(L('滑动耗散','Sliding loss'),s.totals.slidingJ,1,'J')}
    ${metric(L('横风做功','Wind work'),s.totals.windWorkJ,1,'J')}
    ${metric(L('辅助用电','Auxiliaries'),s.usedWh,3,'Wh')}
    <h3>${label}${L('飞行记录','Flight log')}</h3>
    ${metric(L('最高原点高度','Peak origin Y'),s.peakY,3,'m')}
    ${metric(L('最大倾角','Max tilt'),s.peakTiltDeg,2,'°')}
    ${metric(L('跟踪均方根','RMS tracking'),s.trackingRmsM,3,'m')}
    ${metric(L('分配受限','Limited time'),s.limitedS,3,'s')}
    ${row(L('储气系统','Storage'),design.gasModel)}
    ${metric(L('初始绝压','Initial pressure'),design.initialPressureBar,1,'bar')}
    ${metric(L('结束绝压','Final pressure'),s.pressureBar,1,'bar')}
    ${metric(L('车载消耗','Onboard use'),s.onboardKg,2,'kg')}
    ${metric(L('外接供气','External gas'),s.externalKg,2,'kg')}
    ${metric(L('喷流冲量','Delivered impulse'),s.impulseNs/1000,2,'kN·s')}
    ${metric(L('结束质量','Final mass'),s.massKg,2,'kg')}
    ${s.sensors?metric(L('光学位置 RMS','Optical RMS'),s.sensors.optical.rms.positionM,4,'m')+
      metric(L('融合位置 RMS','Fused RMS'),s.sensors.fusion.rms.positionM,4,'m'):''}
    ${p.loss?row(L('故障是否触发','Fault triggered'),s.events.some(e=>e.kind==='fault')?L('是','Yes'):L('否','No')):''}
    <p class="note">${storageOK?L('本浏览器仅保留最近 8 组本地试验。需长期保留时请导出。','Only the last 8 local tests are kept. Export to keep permanently.'):
      L('本地存储不可用。关闭前请导出记录。','Storage unavailable. Export before closing.')}</p>`;
}

export function library(rows,storageOK,compare){
  let html=`<h2>${L('最近试飞','Recent flights')}</h2><p>${storageOK?L(`本机保留最近 ${LIMIT} 组试飞。打开时按原始输入重算。`,`Last ${LIMIT} trials on this device. Each opens by re-simulation.`):L('本地历史不可用，请导出试验。','Local history unavailable. Export your flights.')}</p>`;
  if(storageOK&&!rows.length)html+=`<p>${L('尚无记录。完成一次试飞后，它会出现在这里。','No flights yet. Complete a trial to see it here.')}</p>`;
  for(const [i,entry] of rows.entries()){
    const {records,verified,sameBuild}=inspect(entry.item);
    const date=new Intl.DateTimeFormat(getLanguage()==='en'?'en-GB':'zh-CN',{
      month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'
    }).format(entry.time);
    html+=`<div class="record"><time>${date}</time>
      ${verified.map(({recipe:r},j)=>`<div class="row"><b>${records.length===2?(j?'B · ':'A · '):''}${controls()[r.program.control]}</b>
        <span>${signal(records[j].summary.reason)}</span></div>
        <small>${supply(r.program.mode)} · ${jetCount(r.design)} ↑ · ${r.design.initialPressureBar} bar · ${f(r.program.z,1)} m Z</small>`).join('')}
      <div class="line"><button data-open="${i}">${sameBuild?L('复算回放','Replay'):L('旧版复算','Recompute')}</button>
        ${compare?records.map((_,j)=>`<button data-pick="${i}" data-index="${j}">${L('与当前比','Compare')} ${records.length>1?j?'B':'A':''}</button>`).join(''):''}
      </div></div>`;
  }
  $('history').innerHTML=html;
}
export function events(record){
  if(!record){
    $('events').innerHTML=`<small>${L('鼠标拖动或单指旋转，滚轮或双指缩放。','Drag to orbit. Scroll or pinch to zoom.')}</small>`;
    return;
  }
  const s=record.summary,list=s.events.slice();
  const step=s.impact.step;
  if(step!=null&&step!==s.contact?.step){
    list.push({step,timeS:step/hz+record.samples[0].time,kind:'impact'});
    list.sort((a,b)=>a.step-b.step);
  }
  $('events').innerHTML=list.map(item=>`<button data-jump="${Math.round(item.timeS*hz)}">${eventLabel(item.kind)}
    <span class="value">${f(item.timeS,2)} s</span></button>`).join('');
}

export function livePanel(trial,keys){
  $('live').innerHTML=`<h2>${controls()[trial.plan.control]}</h2><p>${supply(trial.plan.mode)} · ${trial.design.initialPressureBar} bar · 120 Hz</p>
    <div class="big" id="live-aim"></div><p id="live-text"></p>
    ${trial.manual?`<h3>${L('引导操纵','Pilot assist')}</h3>
    ${row(L('前进 / 后退','Forward / back'),keys.label('forward')+' · '+keys.label('reverse'))}
    ${row(L('左移 / 右移','Left / right'),keys.label('left')+' · '+keys.label('right'))}
    ${row(L('升高 / 降低','Up / down'),keys.label('liftUp')+' · '+keys.label('liftDown'))}
    ${row(L('就地降落','Land here'),keys.label('land'))}
    <p>${L('操纵方向相对场地固定。松手制动，待水平速度接近零再请求降落。','Controls use fixed field axes. Release to brake, then land when nearly stopped.')}</p>`:''}
    ${row(L('暂停 / 继续','Pause / resume'),keys.label('pause'))}
    ${row(L('切换视角','Camera'),keys.label('camera'))}
    <h3>${L('实时数据','Live telemetry')}</h3><div id="live-numbers"></div>`;
}

export function liveReadings(t,trial){
  const {plan}=trial;
  const speed=Math.hypot(t.velocity.x,t.velocity.z);
  const aim=Math.hypot(t.position.x-plan.x,t.position.z-plan.z);
  const hero=trial.drop?Math.max(...t.legs.map(l=>l.compressionM))*1000:aim;
  $('live-aim').innerHTML=f(hero,trial.drop?1:2)+' <small>'+(trial.drop?L('mm 压缩','mm stroke'):L('m 距目标','m to target'))+'</small>';
  $('live-text').textContent=trial.drop?L('气阀关闭，观察回弹与停稳。','Valves closed. Watch rebound and settling.'):
    t.status==='limited'?L('喷口分配受限，跟踪可能滞后。','Thrust limited. Expect tracking error.'):
    t.status==='pressure-exhausted'?L('供气中断。','Pressure exhausted.'):L('四脚落在半径 2.55 m 内并稳定 0.6 s。','Land all feet within 2.55 m and hold for 0.6 s.');
  $('live-numbers').innerHTML=metric(L('水平速度','Ground speed'),speed,2,'m/s')+
    metric(L('部件净空','Body clearance'),t.clearance,3,'m')+metric(L('合力残差','Force residual'),t.residual/1000,2,'kN')+
    metric(L('支脚总载荷','Total load'),t.load/1000,2,'kN')+metric(L('当前绝压','Pressure'),t.pressure,1,'bar')+
    metric(L('累计供气','Gas used'),t.air,2,'kg');
}

export function instruments(){
  const values=[[L('原点高','Origin Y'),'m'],[L('垂速','Vertical'),'m/s'],[L('离目标','Target'),'m'],
    [L('供气量','Gas'),'kg'],[L('气压','Pressure'),'bar']];
  $('hud').innerHTML=values.map(([label,unit],i)=>`<div><small>${label}</small><b id="v-${i}"></b><i>${unit}</i></div>`).join('');
  $('feet').innerHTML=`<div class="foot-heading"><b>${L('压缩 / 载荷','Travel / load')}</b><span>mm · kN</span></div>`+
    [1,0,3,2].map(i=>`<div class="foot" id="leg-${i}"><span>${GEAR.feet[i].id}</span><b></b></div>`).join('');
}
export function readings(t,plan,{preview,paused,early,late,step,index,count}){
  $('phase').textContent=(count>1?(index?'B · ':'A · '):'')+(early?L('尚未释放','Not released'):late?L('已结束','Ended'):paused?L('暂停','Paused'):phaseLabel(t.phase));
  $('clock').textContent=preview?'120 Hz':f(t.time,2)+' s';
  $('signal').dataset.alert=String(t.phase==='failed'||t.status==='limited');
  const p=t.position;
  const numbers=[p.y,t.velocity.y,Math.hypot(plan.x-p.x,plan.z-p.z),t.air,t.pressure];
  numbers.forEach((v,i)=>$('v-'+i).textContent=f(Math.abs(v)<.00001?0:v,i>=3?1:2));
  for(const [i,l] of t.legs.entries()){
    const el=$('leg-'+i);
    el.lastElementChild.textContent=f(l.compressionM*1000,0)+'/'+f(l.normalN/1000,1);
    el.classList.toggle('over',l.compressionM>GEAR.maxStrokeM);
    el.classList.toggle('loaded',l.normalN>5);
    el.style.setProperty('--load',Math.min(100,l.compressionM/GEAR.maxStrokeM*100)+'%');
  }
  if(!preview)for(const e of all('[data-jump]'))e.setAttribute('aria-pressed',String(step===+e.dataset.jump));
}
export function pilotHint(t,trial){
  const cue=releaseCue(trial);
  const hint=$('steer-hint');
  let label=trial.landing?L('降落中','Landing'):L('自动离地中','Lifting off');
  let line='';
  if(cue){
    const {dx:a,dz:b,speed:v,ready,projected,brake,moving}=cue;
    const x=Math.abs(a)>.04?(a>0?'← ':'→ ')+f(Math.abs(a),1):'';
    const z=Math.abs(b)>.04?(b>0?'↑ ':'↓ ')+f(Math.abs(b),1):'';
    const dir=x||z?[x,z].filter(Boolean).join('   ')+' m':'◎';
    line=dir+'  ·  '+f(v,1)+' m/s';
    if(ready)label=L('可请求降落','Request landing');
    else if(brake)label=L('松开方向键制动','Release to brake');
    else if(!moving&&v>.27)label=L('制动中','Braking');
    else label=moving?L('接近落点','Approach'):L('向目标移动','Move to target');
    if(moving&&projected)line+='  ·  '+L('预计差 ','est. ')+f(projected.offsetM,1)+' m';
  }
  hint.dataset.cue=cue?.ready?'land':cue?.brake?'release':'move';
  hint.innerHTML='<b>'+label+'</b>'+(line?'<small>'+line+'</small>':'');
  $('land').disabled=!trial.lift||!!trial.landing;
}
export function help(keys,quality){
  return `<p>${L('从 3 米短跳开始，观察喷口如何完成起飞、平移和降落。切到支脚近景，用 0.1 倍速查看每只脚的接地顺序。',
  'Start with the 3 m hop. Watch the jets lift, translate and land. Switch to Strut and 0.1× to inspect contact order.')}</p>
    <h3>${L('试验条件','Conditions')}</h3>
    <p>${L('机架装上 4 × 8 kg 支脚，原点 O 距未压缩脚底 1 m。启动前有 1 秒预载。沿 X 左正、Y 上正、Z 前正。落震关闭推力与气动力。',
      'Four 8 kg legs. Mounting origin O is 1 m above extended feet. One second of preload before arm. +X left, +Y up, +Z forward. Drops disable thrust and air forces.')}</p>
    <p>${L('四脚必须停在半径 2.55 m 的圈内。任一触地下沉超过 1.4 m/s、滑动超过 1.15 m/s 或倾角超过 8° 记重着陆。超过 160 mm 行程、部件触地或倾角超过 35° 则终止。',
      'Settle all feet in a 2.55 m radius. At any touch, descent over 1.4 m/s, slip over 1.15 m/s or tilt over 8° is hard. Stop at 160 mm overtravel, body strike or over 35° tilt.')}</p>
    <h3>${L('对照与复算','Comparisons')}</h3>
    <p>${L('平飞与倾转对照共用航迹。光学与融合对照共用噪声种子和定位延迟。四与六喷口示例使用独立标准机架，在 0.4 秒关闭一个前升力喷口，保留当前配置。',
      'Compare attitude laws on the same path or estimators with the same noise seed and delay. The R4/R6 demo uses standard frames and loses a front lift jet at 0.4 s. Current settings are kept.')}</p>
    <h3>${L('手飞','Pilot assist')}</h3>
    <p>${keys.label('forward')} · ${keys.label('reverse')} ${L('前后','forward/back')}　${keys.label('left')} · ${keys.label('right')} ${L('左右','left/right')}　
    ${keys.label('liftUp')} · ${keys.label('liftDown')} ${L('升降','up/down')}　${keys.label('land')} ${L('就地降落','land here')}　
    ${keys.label('pause')} ${L('暂停','pause')}　${keys.label('camera')} ${L('视角','camera')}</p>
    <p>${L('沿场地固定轴移动。松键后仍需制动距离。长按方向不会自动飞往目标。手飞在启动 42 秒后结束。',
      'Move on fixed field axes. Allow braking distance. Holding a direction does not engage automatic targeting. Manual runs stop after 42 s.')}</p>
    <div class="section-head"><a class="link" href="./frame-studio.html" target="_blank" rel="noopener">${L('装配机架','Build an airframe')} ↗</a>
      <label>${L('画质','Quality')}<select id="quality">${[['balanced',L('均衡','Balanced')],['high',L('高','High')],['ultra',L('极高','Ultra')]].map(([k,v])=>`<option value="${k}" ${k===quality?'selected':''}>${v}</option>`).join('')}</select></label>
    </div>`;
}
