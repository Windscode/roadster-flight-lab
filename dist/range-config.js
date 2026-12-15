import {getLanguage,setLanguage} from './i18n.js';
import {sensorDefaults} from './frame-sensing.js';
import {airframePreset,validateAirframe} from './airframe-lab.js';
import {gearWarnings} from './frame-gear-envelope.js';
import {flightPlan} from './range-program.js';

export const L=(zh,en)=>getLanguage()==='zh'?zh:en;
export const f=(v,d=2)=>Number.isFinite(v)?v.toFixed(d):'—';
export const $=id=>document.getElementById(id);
export const all=s=>Array.from(document.querySelectorAll(s));
export const mark=(e,v)=>e.setAttribute('aria-pressed',String(!!v));
export const num=(id,value)=>$(id).value=value;
export function translate(){
  setLanguage(getLanguage(),{persist:false});
  document.title=L('港区试飞场','Flight range')+' · Roadster Flight Lab';
  for(const node of all('[data-en]')){
    node.dataset.zh??=node.textContent;
    node.textContent=L(node.dataset.zh,node.dataset.en);
  }
  $('language').value=getLanguage();
}
export const supply=mode=>mode==='bench'?L('外接恒压','External'):L('有限储气','Finite tank');
export const controls=()=>({
  level:L('保持水平','Level'),vector:L('航迹倾转','Bank into turns'),
  manual:L('手动引导','Pilot assist'),drop:L('无推力落震','Passive drop')
});
export const observers=()=>({off:L('理想状态','Ideal state'),truth:L('只记录观测','Record only'),
  optical:L('光学定位','Optical only'),fusion:L('惯性融合','Fused IMU')});
const field=(id,title,v,min,max,unit='',step='any')=>`<label>${title}
  <span class="value"><input id="cfg-${id}" required type="number" inputmode="${min<0?'text':'decimal'}"
    min="${min}" max="${max}" step="${step}" value="${v}"><span>${unit}</span></span></label>`;
const select=(id,title,value,values,full=false)=>`<label class="${full?'full':''}">${title}
  <select id="cfg-${id}">${Object.entries(values).map(([key,name])=>`<option value="${key}"${key===value?' selected':''}>${name}</option>`).join('')}</select></label>`;
const group=(name,title,items)=>`<details id="section-${name}"><summary>${title}<small id="detail-${name}"></small></summary>
  <div class="fields">${items.join('')}</div></details>`;
const cfg=id=>$('cfg-'+id);
const n=id=>cfg(id).valueAsNumber;
const value=id=>cfg(id).value;

export function articleId(design){
  for(const name of ['balanced','hex','offset','overload']){
    const template=airframePreset(name);
    if(JSON.stringify(template.payloads)===JSON.stringify(design.payloads)&&
       JSON.stringify(template.nozzles)===JSON.stringify(design.nozzles))return name;
  }
  return 'custom';
}
export function missionName(p){
  return p.control==='drop'?'drop':p.control==='manual'?'survey':
    p.x===0&&p.z===0?'return':Math.hypot(p.x,p.z)>6?'traverse':'hop';
}
export function setup({design,program:p},reset=false){
  const open=reset?[]:all('#setup details[open]').map(x=>x.id);
  const s=p.sensors||sensorDefaults(),fault=p.loss||{};
  const drop=p.control==='drop',manual=p.control==='manual',hands=manual||drop;
  const ids=Object.fromEntries([...design.nozzles].map(part=>[part.id,part.id]));
  const probes=Object.fromEntries([{id:'core'},...design.payloads,...design.nozzles].map(part=>[part.id,part.id]));
  const fields=[];
  if(!drop){
    if(!manual)fields.push(select('control',L('姿态策略','Attitude'),p.control,{
      level:controls().level,vector:L('提前倾转','Preview bank')
    }));
    fields.push(select('mode',L('供气模式','Supply'),p.mode,{finite:supply('finite'),bench:supply('bench')},manual));
    fields.push(field('x',L('落点 X · 左正','Target X · left +'),p.x,-12,12,'m'),
      field('z',L('落点 Z · 前正','Target Z · fwd +'),p.z,-10,48,'m'));
  }
  fields.push(field('height',drop?L('释放高度','Drop height'):manual?L('起飞高度','Takeoff rise'):L('最高抬升','Peak rise'),
    p.height,drop?0:.4,drop?2:12,'m'));
  if(!manual)fields.push(field('duration',drop?L('试验时限','Drop timeout'):L('计划时长','Planned time'),p.duration,2,30,'s'));
  if(drop){
    const d=p.drop;
    fields.push(field('pitch',L('初始俯仰 +X','Pitch +X'),d.pitch,-20,20,'°'),
      field('roll',L('初始滚转 +Z','Roll +Z'),d.roll,-20,20,'°'),
      field('vx',L('横向速度','Lateral speed'),d.vx,-8,8,'m/s'),
      field('vz',L('前向速度','Forward speed'),d.vz,-8,8,'m/s'),
      field('yaw',L('偏航角速度','Yaw rate'),d.yawRate,-1,1,'rad/s'));
  }else if(manual)fields.push(field('wind',L('横风 · 向左为正','Wind · left +'),p.wind,-16,16,'m/s'));
  const gas=[
    field('pressure',L('初始绝压','Initial absolute'),design.initialPressureBar,100,600,'bar'),
    select('gas',L('储气模型','Tank model'),design.gasModel,{
      adiabatic:L('理想气体 · 换热','Ideal + wall heat'),isothermal:L('理想气体 · 等温','Isothermal'),
      ideal50:L('理想绝热 · 50 bar','Ideal · 50 bar'),heos:L('真实气体 · HEOS','HEOS · 50 bar')
    })
  ];
  if(!manual&&!drop)gas.push(field('wind',L('横风 · 向左为正','Wind · left +'),p.wind,-16,16,'m/s'));
  gas.push('<p id="gas-note" class="note"></p>');
  const sections=[group('gas',drop?L('装载质量','Tank load'):manual?L('储气系统','Tank'):L('储气与横风','Tank & wind'),gas)];
  if(!drop){
    sections.push(group('sensor',L('测量与反馈','Measurement & feedback'),[
      select('observer',L('反馈来源','Feedback'),s.source&&p.sensors?s.source:'off',observers()),
      field('delay',L('定位延迟','Optical delay'),Number((s.delaySteps/120*1000).toFixed(5)),0,500,'ms'),
      select('mount',L('测点位置','Mount'),s.mountId,probes),
      select('arm',L('杆臂校正','Lever arm'),s.armMode,{body:L('已校准','Correct'),zero:L('忽略','Ignore')}),
      select('noise',L('噪声','Noise'),s.noise,{lab:L('实验室','Lab'),exact:L('无','None'),rough:L('强噪声','Rough')}),
      field('seed',L('随机种子','Seed'),s.seed,1,999999,'',1),
      field('response',L('融合响应','Fusion response'),s.responseMs,50,2000,'ms',1),
      field('gap',L('遮挡时长','Blackout'),(s.blackout?.durationSteps??0)/120,0,30,'s'),
      field('blackout',L('遮挡起点','Start from preload'),(s.blackout?.startStep??1*120)/120,0,30,'s'),
      '<p class="note">'+L('定位 20 Hz，惯导 120 Hz。时间取最近一步。遮挡从支脚预载起计，时长为零时关闭。',
        '20 Hz fixes and 120 Hz IMU. Times round to ticks. Blackout starts from preload. Set duration to zero to disable.')+'</p>'
    ]));
    sections.push(group('fault',L('喷口故障','Nozzle fault'),[
      select('jet',L('降级部件','Affected jet'),fault.id||'',{'':L('正常','None'),...ids},true),
      field('time',L('启动后','After arm'),(fault.step??48)/120,0,5039/120,'s'),
      field('scale',L('剩余能力','Remaining'),(fault.scale??0)*100,0,100,'%'),
      '<p class="note">'+L('0% 表示完全失效。阀门滞后和供气上限继续生效。','0% is a full loss. Valve lag and supply limits still apply.')+'</p>'
    ]));
  }
  $('setup').innerHTML=`<div class="fields">${fields.join('')}</div>`+sections.join('');
  for(const id of open)if($(id))$(id).open=true;
  const id=articleId(design);
  $('article').querySelector('[value="custom"]').hidden=id!=='custom';
  $('article').value=id;
  $('pair-actions').hidden=hands;
  $('quick').hidden=manual;
  updateDetails({design,program:p});
}

export function readSetup(previous,comparison=''){
  const drop=previous.program.control==='drop',manual=previous.program.control==='manual';
  const design=validateAirframe({...previous.design,initialPressureBar:n('pressure'),gasModel:value('gas')});
  const p={...previous.program,height:n('height')};
  if(!manual)p.duration=n('duration');
  if(drop){
    p.drop={pitch:n('pitch'),roll:n('roll'),vx:n('vx'),vz:n('vz'),yawRate:n('yaw')};
  }else{
    if(!manual)p.control=value('control');
    p.x=n('x');p.z=n('z');p.wind=n('wind');p.mode=value('mode');
    const seconds=n('gap'),start=n('blackout');
    const feedback=value('observer');
    delete p.sensors;
    if(feedback!=='off'||comparison==='observer'){
      p.sensors={source:feedback==='off'?'fusion':feedback,mountId:value('mount'),noise:value('noise'),
        armMode:value('arm'),delaySteps:Math.round(n('delay')*.12),seed:n('seed'),responseMs:n('response'),
        blackout:seconds>0?{startStep:Math.round(start*120),durationSteps:Math.max(1,Math.round(seconds*120))}:null};
    }
    const id=value('jet');
    p.loss=id?{id,step:Math.round(n('time')*120),scale:n('scale')/100}:null;
  }
  return {design,program:flightPlan(p,design)};
}

export function updateDetails({design,program:p}){
  const {control:c}=p;
  const drop=c==='drop',manual=c==='manual';
  const type=missionName(p);
  for(const button of all('[data-plan]'))mark(button,button.dataset.plan===type);
  const x=p.x,z=p.z,distance=Math.hypot(x,z);
  $('aim').textContent=drop?L('关阀释放，观察四脚受力、回弹与部件净空。高度相对未压缩支脚。','Valves shut. Inspect loading, rebound and clearance. Height is measured above the fully extended stance.'):
    manual?L('自动离地。松开方向键将制动并悬停。四脚落在青色圆内并保持稳定。','Lift off automatically. Release direction to brake and hold. Settle all feet inside the cyan circle.'):
    L(`${f(distance,1)} m 航程，四脚需在青色圆内停稳 0.6 秒。${c==='vector'?'提前倾转，在触地前回正。':'尽量保持水平，用姿控喷口平移。'}`,
      `${f(distance,1)} m course. Settle all feet inside the cyan circle for 0.6 s. ${c==='vector'?'Bank ahead, level before contact.':'Translate on trim jets and stay level.'}`);
  $('gas-note').textContent=drop?L('气体计入起始质量。落震不计风和气动阻力。','Stored gas contributes to mass. Wind and drag are off for the drop.'):
    p.mode==='bench'?L('外接气源维持储气状态，单独累计供气量。横风沿世界 X 轴。','External supply holds the tank state fixed. Supplied gas is metered. Crosswind follows world X.'):
    L('600 L 储气罐。供气会改变压力、质量和惯量，横风沿世界 X 轴。','A 600 L tank. Discharge alters pressure, mass and inertia. Wind follows world X.');
  $('detail-gas').textContent=`${design.initialPressureBar} bar`+(drop?'':`  ·  ${p.wind} m/s`);
  if(!drop){
    $('detail-sensor').textContent=p.sensors?
      observers()[p.sensors.source]+' · '+f(p.sensors.delaySteps/.12,1)+' ms':observers().off;
    $('detail-fault').textContent=p.loss?`${p.loss.id} · ${f(p.loss.step/120)} s`:L('正常','Healthy');
  }
}

export function inspection(session){
  const {setup:s,plan:p,design}=session.trial;
  const bad=s.overlaps.length>0;
  const enabled=p.control!=='drop';
  const ok=s.trim.feasible;
  const c=s.centerOfMass;
  const inside=Math.abs(c.x)<.66&&Math.abs(c.z)<.92;
  const values=[
    [L('总质量','Mass'),f(s.massKg,1)+' <small>kg</small>'],
    [L('控制秩','Wrench rank'),s.rank+' <small>/ 6</small>'],
    [L('静态悬停','Static trim'),ok?L('可配平','Feasible'):L('不足','Limited'),ok?'good':'warn']
  ];
  $('specs').innerHTML=values.map(([name,v,style])=>`<div><small>${name}</small><strong class="${style||''}">${v}</strong></div>`).join('');
  const messages=[];
  const conflicts=gearWarnings(design);
  if(conflicts.length)messages.push(L('支脚行程包络可能与部件或安装杆重叠','Possible overlap with a moving leg, including the mounting rail')+
    ' · '+conflicts.map(v=>v.foot+' × '+v.id).join(', '));
  if(bad)messages.push(L('部件包围盒可能相交','Possible envelope overlap')+' · '+s.overlaps.map(a=>a.join(' × ')).join(', '));
  if(!inside)messages.push(L('重心投影超出支脚范围，静置时也可能倾倒。','The mass centre is outside the feet. The article may tip at rest.'));
  if(enabled&&!ok)messages.push(L('当前气压与构型无法静态悬停。','Static hover is infeasible at this pressure.'));
  if(session.done)messages.push(L('初始姿态已触地或部件穿过甲板。增加释放高度或检查装配。','The initial pose intersects the deck. Raise the release height or check the assembly.'));
  if(p.loss&&!session.trial.manual&&p.loss.step>=p.duration*120)messages.push(L('故障时刻晚于计划降落，可能不会触发。','The scheduled loss may be after touchdown.'));
  if(p.control==='manual'&&p.mode==='finite')messages.push(L('手飞也会耗尽储气。请注意气压并尽早降落。','Manual flight can drain a finite tank. Check pressure and land early.'));
  $('warning').textContent=messages.join(' ');$('warning').hidden=!messages.length;
}
