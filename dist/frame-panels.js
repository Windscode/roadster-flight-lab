import {AIRFRAME_LIMITS as limits,AIRFRAME_PARTS as parts} from './airframe-lab.js';
import {SENSOR_NOISE,OPTICAL_STRIDE} from './airframe-observer.js';
import {getLanguage} from './i18n.js';
import {partById,indicatedAngles} from './frame-project.js';
import {FRAME_HZ,programDifferences} from './frame-protocol.js';

export const L=(zh,en)=>getLanguage()==='zh'?zh:en;
export const f=(v,n=1)=>Number.isFinite(v)?v.toFixed(n):'—';
const v3=(v,n=2)=>[v.x,v.y,v.z].map(x=>f(x,n)).join('  ');
const names=()=>({
  core:L('中心舱','Core'),payload:L('载荷','Payload'),lift:L('升力喷口','Lift jets'),trim:L('姿控喷口','Trim jets')
});
const jetKind=n=>n.kind||'payload';
export const modeName=mode=>mode==='bench'?L('外接恒压','Bench'):L('有限储气','Finite tank');
const paths={
  core:'M12 2 22 8v8l-10 6-10-6V8L12 2ZM3 8l9 5 9-5m-9 5v8M7 5l10 6',
  payload:'M3 5h18v14H3zM8 5v14m8-14v14M8 10h8',
  lift:'M6 3h12v6H6zM8 9 5 16h14l-3-7M9 19v1m3-1v3m3-3v1',
  trim:'M3 6v12h6V6zM9 8l7-3v14l-7-3m10-7h1m-1 3h3m-3 3h1'
};
const icon=k=>`<span class="tree-symbol" data-kind="${k}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg></span>`;
export const button=(key,text,cls='',disabled=false)=>`<button type="button" data-act="${key}" class="${cls}" ${disabled?'disabled':''}>${text}</button>`;
const block=(text,extra='')=>`<section class="block" ${extra}>${text}</section>`;
const numberField=(key,label,value,min,max,step,{axis='',aria=label}={})=>{
  const n=Math.max(min,Math.min(max,Number(value.toFixed(5))));
  return `<div class="field" data-narrow="${!!axis}" data-axis-field="${axis}">
    <label for="${key}">${label}</label>
    <input type="range" min="${min}" max="${max}" value="${n}" step="${step}" data-range="${key}" aria-label="${aria}">
    <input type="number" id="${key}" data-field="${key}" min="${min}" max="${max}" step="any" value="${n}" aria-label="${aria}">
  </div>`;
};
const selectField=(key,value,options)=>`<select data-field="${key}" id="${key}">${options.map(([v,text])=>`<option value="${v}" ${v===value?'selected':''}>${text}</option>`).join('')}</select>`;
const optionField=(key,label,value,options)=>`<label class="full-field">${label}${selectField(key,value,options)}</label>`;
const output=rows=>`<dl class="data">${rows.map(([k,v,grade])=>`<dt>${k}</dt><dd data-grade="${grade??''}">${v}</dd>`).join('')}</dl>`;
const table=rows=>`<table>${rows.map((row,i)=>`<tr>${row.map((v,j)=>i&&j?`<td>${v}</td>`:`<th>${v}</th>`).join('')}</tr>`).join('')}</table>`;
const meter=(key,value,unit,caption,grade='',cls='')=>`<div class="dial"><span>${key}</span><strong data-grade="${grade}" class="${cls}">${value}${unit?`<em>${unit}</em>`:''}</strong><small>${caption}</small></div>`;
export function tree(d,a,id){
  const conflicts=new Set(a.overlaps.flat());
  function item(key,kind,name,hint){
    return `<button type="button" class="part-btn" data-item="${key}" aria-pressed="${key===id}" data-conflict="${conflicts.has(key)}">
        ${icon(kind)}<b>${name}</b><small>${hint}</small></button>`;
  }
  const title=names();
  let result=item('core','core',title.core,parts.core.massKg+' kg');
  for(const kind of ['payload','lift','trim']){
    const list=kind==='payload'?d.payloads:d.nozzles.filter(n=>n.kind===kind);
    result+=`<div class="tree-group">${title[kind]} <b>${String(list.length).padStart(2,'0')}</b><span></span></div>`;
    for(const p of list)result+=item(p.id,kind,p.id,kind==='payload'?Number(f(p.massKg,2))+' kg':f(parts[kind].thrustN/1000)+' kN');
  }
  return result;
}
export function staticStatus(t){
  if(t.status==='indeterminate')return [L('未能判定','Indeterminate'),'warn'];
  if(t.feasible)return [L('可配平','In trim'),'good'];
  return [L('无法配平','Out of trim'),'bad'];
}
export function meters(a){
  const [status,grade]=staticStatus(a.trim);
  return meter(L('初始全重','Wet mass'),f(a.massKg,0),'kg',L('含储气','Including gas'))+
    meter(L('重心  X / Y / Z','CG  X / Y / Z'),v3(a.centerOfMass,2),'',L('安装坐标 · m','Body frame · m'),'','v3')+
    meter(L('配平升重比','Trim T/W'),a.trim.certified?f(a.trim.supportRatio,2):'—','',status,grade)+
    meter(L('分配矩阵秩','Rank'),a.rank,'/ 6',L('健康列','Active jets'));
}
function setupCore(d,a){
  return block(`<h3>${L('中心舱和气罐','Centre pod and tank')}</h3>${output([
    [L('固定容积','Fixed volume'),parts.tank.litres+' L'],
    [L('罐内空气','Air charge'),`<span id="charge-mass">${f(a.gasKg,2)}</span> kg`],
    [L('电池 / 辅机','Battery / auxiliary'),parts.batteryWh+' Wh / '+parts.auxiliaryW+' W']
  ])}${optionField('gas-model',L('储气模型','Air model'),d.gasModel,[
    ['adiabatic',L('理想气体 · 绝热','Ideal · adiabatic')],['isothermal',L('理想气体 · 等温','Ideal · isothermal')],
    ['ideal50',L('理想气体 · 50 bar 截止','Ideal · 50 bar cutoff')],['heos',L('实气 HEOS · 50 bar 截止','HEOS · 50 bar cutoff')]
  ])}${numberField('charge',L('充气 bar','Fill bar'),d.initialPressureBar,limits.minPressureBar,limits.maxPressureBar,5)}
    <p class="quiet-text">${L('绝对压力。气罐位于中心舱内，气体质量随充气条件变化。','Absolute pressure. Tank size stays fixed as the gas mass changes.')}</p>`);
}
function setupMount(n,a,angle){
  const pos=['x','y','z'].map(axis=>{
    const r=limits.extent[axis];
    return numberField('mount-'+axis,axis.toUpperCase(),n.position[axis],-r,r,.01,{axis,aria:axis.toUpperCase()+' (m)'});
  }).join('');
  let body=block(`<h3>${L('安装位置','Mount position')} · m</h3>${pos}
      <div class="row-actions">${button('mirror-x',L('沿 X 镜像复制','Mirror X'))}${button('mirror-z',L('沿 Z 镜像复制','Mirror Z'))}</div>`);
  if(!n.kind){
    body+=block(`<h3>${L('载荷尺寸','Payload dimensions')}</h3>
      ${numberField('payload-kg',L('质量 kg','Mass kg'),n.massKg,limits.minPayloadKg,limits.maxPayloadKg,5)}
      <p class="quiet-text">${L('等效立方体边长','Cube edge')} <b id="edge">${f(Math.cbrt(n.massKg/parts.payload.densityKgM3),3)}</b> m · ${parts.payload.densityKgM3} kg/m³</p>`);
  }else{
    const {elevation,azimuth}=indicatedAngles(n.direction,angle);
    body+=block(`<h3>${L('受力方向','Thrust direction')}</h3>
      ${numberField('elevation',L('仰角 °','Elev. °'),elevation,-90,90,1)}
      ${numberField('azimuth',L('方位 °','Azim. °'),azimuth,-180,180,1)}
      <div class="row-actions direction">${['+X','−X','+Y','−Y','+Z','−Z'].map(text=>button('face-'+text,text)).join('')}</div>
      <p class="quiet-text">${L('仰角从水平向上为正，方位从 +Z 向 +X 为正。排气方向相反。','Elevation rises from horizontal. Azimuth turns from +Z toward +X. Exhaust points the opposite way.')}</p>`);
  }
  return body;
}

function inertiaBlock(a){
  const matrix=table(a.inertia.map(row=>row.map(v=>f(v,1))));
  return `<details id="tensor"><summary>${L('主惯量与完整张量','Principal moments and tensor')}</summary>
    <p>${a.principalMoments.map(v=>f(v,1)).join(' / ')} kg·m²</p>
    <div class="matrix">${matrix}</div>
    <p class="quiet-text">${L('关于重心，安装系 XYZ。支架质量并入中心舱。','About the CG in body XYZ. Support mass is included in the pod.')}</p>
  </details>`;
}

export function staticDetails(a,id,d){
  const t=a.trim,[label,grade]=staticStatus(t);
  const margins=t.reserve;
  const axes=['X','Y','Z',L('俯仰','Pitch'),L('偏航','Yaw'),L('滚转','Roll')];
  const nozzle=d.nozzles.findIndex(n=>n.id===id);
  const force=nozzle<0||!t.feasible?[]:[[L('本喷口','Selected jet'),f(t.forcesN[nozzle],0)+' N']];
  const overlap=a.overlaps.length?`<details id="conflicts"><summary data-grade="warn">${L('外形可能重叠','Possible overlaps')} · ${a.overlaps.length}</summary>
    <p>${a.overlaps.map(([i,j])=>i+' / '+j).join('<br>')}</p>
    <p class="quiet-text">${L('使用三轴包围盒初筛。试验台不计算部件间接触。','Axis-aligned bounds only. There is no contact solve between parts.')}</p></details>`:'';
  const reserve=margins?table([
    ['',L('负向','−'),L('正向','+')],
    ...axes.map((axis,i)=>[axis+' · '+(i<3?'N':'Nm'),f(margins.negative[i],0),f(margins.positive[i],0)])
  ]):`<p>${t.feasible?L('部分方向最优值未获数值认证。','Not all optima could be verified.'):L('配平未确认，无法计算余量。','A verified trim is required.')}</p>`;
  return `<h3>${L('初始水平悬停','Initial level hover')}　<span data-grade="${grade}">${label}</span></h3>
    ${output([[L('重力','Weight'),f(a.weightN,0)+' N'],[L('配平升力上限','Trim lift limit'),t.certified?f(t.maxSupportN,0)+' N':'—'],...force,
       [L('合力残差','Force residual'),f(t.forceResidualN,2)+' N'],[L('力矩残差','Torque residual'),f(t.torqueResidualNm,2)+' Nm']])}
    ${overlap}
    <details id="reserve"><summary>${L('六轴余量','Control margins')}</summary>${reserve}
      <p class="quiet-text">${L('只改变一个轴，其余五轴保持。各最大值不能相加。','One axis varies while the other five hold. Maxima are independent.')}</p>
    </details>
    ${inertiaBlock(a)}`;
}
export function inspector(d,a,id,angle){
  const n=partById(d,id),kind=n?jetKind(n):'core';
  const weight=kind==='payload'?n.massKg:parts[kind].massKg;
  const rating=n?.kind?' · '+parts[kind].thrustN+' N':'';
  const head=`<div class="heading">${icon(kind)}<div><span class="tag">${names()[kind]} / <span id="part-mass">${weight}</span> kg${rating}</span>
    <h2>${n?n.id:L('核心总成','Core assembly')}</h2></div></div>`;
  return block(head)+
    (n?setupMount(n,a,angle):setupCore(d,a))+
    block(staticDetails(a,id,d),'id="trim"')+
    (n?block(`<div class="row-actions">${button('remove',L('移除此部件','Remove part'),'warning')}</div>`):'');
}

const measurementName=p=>p.control==='direct'?L('仅记录','Monitor'):
  ({truth:L('真值','Truth'),optical:L('光学保持','Held optical'),fusion:L('融合','Fusion')})[p.sensors?.source??'truth'];
const noiseName=k=>({exact:L('无噪','Off'),lab:L('常规','Lab'),rough:L('强','High')})[k];
const delayText=n=>Number(f(1000*n/FRAME_HZ,1))+' ms';
function sensorForm(d,p){
  const s=p.sensors,closed=p.control==='hold';
  const options=[['off',L('关闭','Off')],['truth',closed?L('记录 · 真值闭环','Log · true feedback'):L('仅记录','Monitor only')]];
  if(closed)options.push(['optical',L('闭环 · 光学保持','Held optical')],['fusion',L('闭环 · 惯性融合','Inertial fusion')]);
  const source=`<div class="sense-title">
    <label for="sense-source">${L('传感与估计','Sensing')}</label>
    ${button('sense-studies',L('传感示范','Studies'))}
  </div>${selectField('sense-source',s?.source??'off',options)}`;
  if(!s)return block(source,'data-instruments');
  const mounts=[['core',L('中心舱 · O','Pod origin · O')],...[...d.payloads,...d.nozzles].map(n=>[n.id,n.id])];
  const choices=(values,current,format)=>[...new Set([...values,current])].sort((a,b)=>a-b).map(x=>[x,format(x)]);
  const gap=s.blackout;
  const spec=SENSOR_NOISE[s.noise];
  return block(`${source}
    <details id="sensor-rig"><summary>${L('测点与采样','Setup')} · ${delayText(s.delaySteps)}${gap?L(' · 中断',' · Gap'):''}</summary>
    ${optionField('sense-mount',L('光学与 IMU 共用测点','Optical + IMU mount'),s.mountId,mounts)}
    <div class="sense-grid">
      ${optionField('sense-delay',L('光学延迟','Delay'),s.delaySteps,choices([0,6,9,12,18,24,36,60],s.delaySteps,delayText))}
      ${optionField('sense-noise',L('噪声','Noise'),s.noise,Object.keys(SENSOR_NOISE).map(k=>[k,noiseName(k)]))}
    </div>
    ${optionField('sense-gap',L('光学中断','Optical outage'),gap?'on':'off',[['off',L('无','None')],['on',L('设定时段','Timed gap')]])}
    ${gap?numberField('sense-start',L('起点 s','Start s'),gap.startStep/FRAME_HZ,0,30,1/FRAME_HZ)+
      numberField('sense-length',L('持续 s','Gap s'),gap.durationSteps/FRAME_HZ,1/FRAME_HZ,30,1/FRAME_HZ):''}
    <details id="sensor-options">
      <summary>${L('标定、种子与滤波','Offset, seed and filter')}</summary>
      ${optionField('sense-arm',L('力臂补偿','Lever correction'),s.armMode,
        [['body',L('随姿态转动','Rotate with frame')],['zero',L('仅扣初始偏移','Initial offset only')]])}
      <div class="sense-grid">
        <label class="full-field">${L('噪声种子','Seed')}<input type="number" id="sense-seed" data-field="sense-seed" min="1" max="999999" step="1" value="${s.seed}"></label>
        ${optionField('sense-response',L('时间常数','Filter τ'),s.responseMs,choices([50,100,250,600,1000,2000],s.responseMs,x=>x+' ms'))}
      </div>
      <p class="quiet-text">${L('τ 越小，越快跟随光学观测，噪声影响也越大。','Smaller τ tracks fixes faster and passes more noise.')}</p>
      <p class="quiet-text">${L('每轴噪声标准差','Noise per axis, 1σ')} · ${spec.positionM*1000} mm / ${spec.angleDeg}° · ${spec.forceMps2} m/s² / ${spec.rateDegS}°/s</p>
      <p>${L('IMU 固定偏置标准差','IMU bias, 1σ')} · ${spec.forceBiasMps2} m/s² / ${spec.rateBiasDegS}°/s</p>
    </details>
    </details>
    ${closed?button('sense-current',L('按当前条件对照闭环','Compare both loops'))+
      `<p class="quiet-text">${L('A 用光学保持，B 用融合。另存两次试飞，草稿不变。','A holds the optical pose. B uses fusion. Saves two flights and keeps your draft unchanged.')}</p>`:''}`,'data-instruments');
}

export function programForm(d,p){
  const modes=[['bench',L('外接恒压 · 无限气源','Bench · external')],['finite',L('有限储气 · 600 L','Finite · 600 L')]];
  const control=[['hold',L('位置与姿态闭环','Pose feedback')],['direct',L('阀门直通','Direct valves')]];
  const target=p.control==='hold'?
    block(`<h3>${L('目标位置','Target position')} · m</h3>
      ${['x','y','z'].map(axis=>numberField('ref-'+axis,axis.toUpperCase(),p.target[axis],-5,5,.1,{axis})).join('')}
      ${numberField('ref-rollDeg',L('滚转 °','Roll °'),p.target.rollDeg,-45,45,1)}
      <p class="quiet-text">${L('从世界原点起步。目标滚转绕机体 +Z 轴。','Starts at the origin. Roll is about the body +Z axis.')}</p>`):
    block(`<h3>${L('开阀指令','Valve demand')} · %</h3>
      <p>${L('关闭飞控，指令在整个试验中保持。','No feedback. Commands stay constant for this run.')}</p>
      ${button('feedforward',L('填入静态配平值','Use trim settings'))}
      ${d.nozzles.map(n=>numberField('valve-'+n.id,n.id,(Object.hasOwn(p.valves,n.id)?p.valves[n.id]:0)*100,0,100,1)).join('')}`,'data-kind="valve"');
  const loss=p.loss;
  const options=[['',L('无故障','No failure')],...d.nozzles.map(n=>[n.id,n.id])];
  return `<fieldset>${block(`${optionField('supply',L('供气','Air supply'),p.mode,modes)}
     ${optionField('control',L('控制方式','Control mode'),p.control,control)}
     ${numberField('duration',L('时长 s','Time s'),p.durationS,1,30,.1)}
     <p class="quiet-text">${d.initialPressureBar} bar · ${d.gasModel.toUpperCase()} · 100 Wh</p>`)}
    ${sensorForm(d,p)}
    ${target}
    ${block(`<h3>${L('故障注入','Inject fault')}</h3>
     ${optionField('failed',L('喷口','Nozzle'),loss?.id??'',options)}
     ${loss?numberField('loss-time',L('起始 s','Start s'),loss.atStep/FRAME_HZ,0,(Math.round(p.durationS*FRAME_HZ)-1)/FRAME_HZ,.1)+
       numberField('health',L('效能 %','Health %'),loss.scale*100,0,100,5):''}
     <p class="quiet-text">${L('效能为零表示完全失效。切换时刻对齐到最近物理步。','Zero health disables the jet. Timing snaps to the nearest step.')}</p>`)}
  </fieldset>`;
}

export function describeStatus(k){
  return ({
    tracking:L('跟踪中','Tracking'),holding:L('已稳住','Holding'),limited:L('出力受限','Limited'),
    direct:L('阀门直通','Direct valves'),'power-exhausted':L('电量耗尽','Battery empty'),
    'pressure-exhausted':L('供气截止','Supply cutoff'),duration:L('到达时长','Full duration'),
    'out-of-range':L('位移超限','Travel limit'),'rate-limit':L('角速度超限','Rate limit'),stopped:L('手动结束','Stopped')
  })[k]??'—';
}
export function liveMeters(t){
  return meter(L('位置误差','Position error'),f(t.positionErrorM,2),'m',L('相对目标','To target'))+
   meter(L('姿态误差','Angle error'),f(t.attitudeErrorDeg,1),'°',L('最小转角','Rotation angle'))+
   meter(L('罐压','Pressure'),f(t.pressureBar,1),'bar',modeName(t.mode))+
   meter(L('耗气','Air used'),f(t.onboardGasConsumedKg+t.externalGasSuppliedKg,1),'kg',
     t.mode==='bench'?L('外部供给','External'):L('罐内消耗','Onboard'));
}

function sensorReadout(t,p,ready){
  const s=p.sensors,o=t.sensing;
  if(!s||!o)return '';
  const title=`<h3>${L('传感','Sensing')} · ${measurementName(p)}</h3>`;
  const age=o.fixStep?delayText(o.ageSteps):L('等待首帧','Waiting');
  const stale=o.ageSteps>=s.delaySteps+OPTICAL_STRIDE;
  const exposure=s.blackout;
  if(ready)return block(title+output([
    [L('虚拟测点','Virtual mount'),o.mountId],
    [L('安装 XYZ · m','Mount XYZ · m'),v3(o.armM,2)],
    [L('光学延迟','Optical delay'),delayText(s.delaySteps)]
  ])+`<p class="quiet-text">${L('光学 20 Hz，惯性 120 Hz。光学保持沿用最近一帧，融合按曝光时刻校正。','20 Hz optical poses, 120 Hz IMU. Hold uses the last fix. Fusion corrects at exposure time.')}</p>
    ${s.armMode==='zero'?`<p class="warning-text">${L('仅扣初始偏移。离开原点的测点会把部分转动误判为平移。','Initial offset only. An off-centre sensor can mistake rotation for translation.')}</p>`:''}
    ${exposure&&exposure.startStep>=p.durationS*FRAME_HZ?`<p class="warning-text">${L('中断在试飞结束时或之后开始。','Outage starts at or after the end of this run.')}</p>`:''}`,'data-sensor-live');
  const errors=table([
    [L('相对真值','vs truth'),L('光学','Optical'),L('融合','Fusion')],
    [L('位置 m','Position m'),f(o.errors.optical.positionM,3),f(o.errors.fusion.positionM,3)],
    [L('姿态 °','Angle °'),f(o.errors.optical.angleDeg,2),f(o.errors.fusion.angleDeg,2)]
  ]);
  return block(title+output([[L('光学时龄','Fix age'),age,stale?'warn':'']])+errors+
    (stale?`<p class="warning-text">${L('光学缺帧，惯性仍在积分。','Missing fixes. IMU propagation continues.')}</p>`:''),'data-sensor-live');
}

export function flightPanel(t,program,afterLoss,ready){
  const grade=['power-exhausted','pressure-exhausted','limited'].includes(t.status)?'bad':'good';
  const fault=program.loss,health=fault?f(fault.scale*100,0)+'%':'';
  const trigger=fault&&(t.step>fault.atStep||fault.atStep===0);
  const live=`<h2>${ready?L('待试飞','Ready'):describeStatus(t.status)}</h2>
    <div class="flight-progress"><i style="width:${100*t.simTime/program.durationS}%"></i></div>
    ${output([
      [L('位置 · m','Position · m'),v3(t.position,2)],
      [L('竖直速度','Vertical speed'),f(t.velocity.y,2)+' m/s'],
      [L('合力残差','Force residual'),f(t.forceResidualN,1)+' N'],
      [L('力矩残差','Torque residual'),f(t.torqueResidualNm,1)+' Nm'],
      [L('瞬时流量','Flow rate'),f(t.massFlowKgS,2)+' kg/s'],
      [L('剩余电量','Battery'),f(t.energyWh,2)+' Wh']
    ])}`;
  const heads=t.nozzles.map(n=>{
    const use=n.forceN/Math.max(1,n.maxN);
    return `<div class="force-row" data-state="${n.health<1?'loss':use>.99?'max':'ok'}"><span>${n.id}</span>
    <i style="--load:${Math.min(1,Math.max(0,use))*100}%"></i><b>${f(n.forceN,0)} N</b></div>`;
  }).join('');
  const loss=fault?block(`<h3 data-grade="${trigger?'bad':'warn'}">${trigger?L('故障已触发','Fault active'):L('计划故障','Scheduled fault')}</h3>
    <p>${fault.id} · ${health} · T + ${f(fault.atStep/FRAME_HZ,3)} s</p>
    <p>${L('以初态评估故障后配平','Post-fault trim at start')}　<span data-grade="${staticStatus(afterLoss.trim)[1]}">${staticStatus(afterLoss.trim)[0]}</span></p>`):'';
  return block(live,`data-grade="${ready?'':grade}"`)+sensorReadout(t,program,ready)+loss+block(`<h3>${L('喷口实际出力','Delivered jet forces')}</h3>${heads}`);
}
export function actions(mode,trial,paused,busy=false){
  if(mode==='build')return button('next',L('设置试飞  →','Set up flight  →'),'primary');
  if(mode==='fly'){
    if(!trial)return button('start',L('开始试飞','Fly now'),'primary',busy)+button('solve',L('快速计算','Quick run'),'',busy)+
      `<small>${L('实时和快速计算均按 120 Hz 求解','Live and quick runs use the same 120 Hz solver')}</small>`;
    return button('pause',paused?L('继续','Resume'):L('暂停','Pause'),'primary')+
      button('end',L('结束并记录','Finish run'),'danger',!trial.current.step);
  }
  return button('edit-record',L('载入构型','Edit layout'),'primary',busy)+button('verify',L('重算核对','Verify'),'',busy);
}

// Comparison keeps the two measured durations, supplies and faults separate.
const dateString=t=>new Date(t).toLocaleTimeString(getLanguage()==='en'?'en-GB':'zh-CN',{hour12:false});
const configName=r=>{
  const {design:d,program:p}=r;
  return d.nozzles.filter(n=>n.kind==='lift').length+L(' 升力',' lift')+' · '+modeName(p.mode)+' · '+f(r.summary.durationS)+' s';
};
export function history(rows,a,b,busy){
  const cards=rows.map((row,i)=>{
    const r=row.result,active=a===row?'a':b===row?'b':'';
    const s=r.program.sensors;
    const condition=s?.armMode==='zero'?L('仅校零','Fixed lever'):s?.blackout?L('中断 ','Gap ')+f(s.blackout.durationSteps/FRAME_HZ)+'s':s?delayText(s.delaySteps):'';
    const mark=active?active.toUpperCase()+' / ':'';
    return `<div class="record-row" data-active="${active}"><button data-use="${i}">
        <b>${mark}${configName(r)}</b>
        ${s?'<small>'+measurementName(r.program)+' · '+condition+'</small>':''}
        <small>${dateString(row.time)} · ${describeStatus(r.reason)}</small>
        <small>${r.program.loss?L('故障 ','Loss ')+r.program.loss.id:L('终点误差 ','End error ')+f(r.summary.finalPositionErrorM,3)+' m'}</small>
      </button><button data-pin="${i}" aria-label="${L('设为对照 A','Use as A')}" aria-pressed="${row===a}">A</button></div>`;
  }).join('');
  return cards+`<h3>${L('成对试验','Paired trials')}</h3>`+
    button('demo',L('偏载与对称布置','Load placement'),'',busy)+
    button('loss-demo',L('单喷口失效与冗余','Single-jet loss'),'',busy)+
    button('trim-demo',L('直通阀门与闭环','Direct vs feedback'),'',busy)+
    button('sense-gallery',L('传感示范','Sensor studies'),'',busy);
}
function sensorComparison(p,r){
  if(!p?.program.sensors&&!r.program.sensors)return '';
  const pair=(label,fn)=>[label,...[p,r].map(x=>x?.program.sensors?fn(x.program.sensors,x.summary.sensing,x):'—')];
  const metric=(label,channel,k,n)=>pair(label,(_,s)=>f(s[channel].rms[k],n));
  const measured=table([
    ['','A','B'],
    pair(L('反馈','Feedback'),(_s,_m,x)=>measurementName(x.program)),
    metric(L('光学 · m','Optical · m'),'optical','positionM',3),
    metric(L('融合 · m','Fusion · m'),'fusion','positionM',3),
    metric(L('光学 · °','Optical · °'),'optical','angleDeg',2),
    metric(L('融合 · °','Fusion · °'),'fusion','angleDeg',2)
  ]);
  const settings=table([
    ['','A','B'],
    pair(L('测点','Mount'),s=>s.mountId),
    pair(L('力臂','Lever'),s=>s.armMode==='body'?L('随动','Rotated'):L('仅校零','Fixed')),
    pair(L('光学延迟','Delay'),s=>delayText(s.delaySteps)),
    pair(L('噪声','Noise'),s=>noiseName(s.noise)),
    pair(L('种子','Seed'),s=>s.seed),
    pair('τ',s=>s.responseMs+' ms'),
    pair(L('中断 s','Gap s'),s=>s.blackout?f(s.blackout.startStep/FRAME_HZ,2)+'–'+f((s.blackout.startStep+s.blackout.durationSteps)/FRAME_HZ,2):'—'),
    pair(L('收到 / 丢失','RX / lost'),(_,m)=>m.fixes+' / '+m.dropped),
    pair(L('在途','In transit'),(_,m)=>m.inTransit),
    pair(L('最大时龄','Max age'),(_,m)=>delayText(m.maxAgeSteps)),
    metric(L('光学 · m/s','Optical · m/s'),'optical','velocityMps',3),
    metric(L('融合 · m/s','Fusion · m/s'),'fusion','velocityMps',3)
  ]);
  const risk=[p,r].some(x=>x?.summary.sensing?.spinRisk);
  return block(`<h3>${L('对真值的观测误差 · RMS','Sensing RMS against truth')}</h3>${measured}
    ${r.program.sensors?`<p class="quiet-text">${L('B 观测曲线比较同一条轨迹。阴影为预计缺帧时段。','B traces share one trajectory. Shading marks missing arrivals.')}</p>`:''}
    ${risk?`<p class="warning-text">${L('两帧间累计转角达到 180°，光学角速度可能混叠。','Rotation reached 180° between fixes. Optical rate may alias.')}</p>`:''}
    <details id="sense-settings"><summary>${L('采样与速度误差','Sampling and velocity')}</summary>${settings}</details>`,'data-sensor-rms');
}

function sensorResultNote(a,b,diffs){
  if(!a?.program.sensors||!b.program.sensors||diffs.length!==1||
    a.modelBuildId!==b.modelBuildId||JSON.stringify(a.design)!==JSON.stringify(b.design))return '';
  const name=r=>measurementName(r.program);
  if(diffs[0]==='source')return L(
    `A 用${name(a)}，B 用${name(b)}。轨迹随反馈改变，观测曲线只取 B。`,
    `A uses ${name(a).toLowerCase()}, B uses ${name(b).toLowerCase()}. Each loop flies its own path. Sensing plots use B.`);
  if(diffs[0]==='armMode'&&b.program.control==='hold'){
    const {x,y}=b.sensorLog.armM;
    const d=f(2*Math.hypot(x,y)*Math.abs(Math.sin(b.program.target.rollDeg*Math.PI/360)),3);
    return L(`若达到目标滚转角，仅扣初始偏移会引入 ${d} m 的几何测位误差。`,
      `At the target roll, subtracting only the initial offset introduces a ${d} m geometric error.`);
  }
  if(diffs[0]==='blackout'&&b.program.sensors.source==='truth'&&a.summary.steps===b.summary.steps)
    return L('两次飞行轨迹相同。观测只记录，不参与控制。可切换到时龄曲线检查缺帧。',
      'Both flights follow the same path. Sensing is passive. Use the age trace to locate missing fixes.');
  return '';
}

export function comparison(a,b,verdict){
  const r=b.result,p=a?.result;
  const A=p?.summary,B=r.summary;
  const diffs=a?programDifferences(p,r):[];
  const fields={sensors:L('传感记录','sensing'),source:L('反馈','feedback'),mountId:L('测点','mount'),armMode:L('力臂补偿','lever correction'),
    noise:L('噪声','noise'),delaySteps:L('延迟','delay'),seed:L('种子','seed'),responseMs:L('时间常数','filter τ'),
    blackout:L('光学中断','optical gap'),gasModel:L('气体模型','air model'),initialPressureBar:L('充气压力','fill pressure'),mode:L('供气','supply'),durationS:L('时长','duration'),loss:L('故障','fault'),
    target:L('目标','target'),control:L('控制方式','control'),valves:L('阀门','valves')};
  const description=!a?L('在记录旁按 A 选定对照，再选另一条记录作为 B。','Pin a reference with A, then choose another record as B.'):
    diffs.length?L('试验条件不同 · ','Different test inputs · ')+diffs.map(k=>fields[k]).join(' / '):
    L('控制、供气、故障和计划时长均相同。','Same commands, air model, supply, fault and scheduled duration.');
  const note=sensorResultNote(p,r,diffs);
  const head=`<h2>${p?.program.sensors||r.program.sensors?L('对目标的跟踪','Tracking vs target'):L('试验结果','Flight results')}</h2><p data-grade="${diffs.length?'warn':''}">${description}</p>${note?'<p data-study-note>'+note+'</p>':''}`;
  const row=(name,key,n=2)=>[name,A?f(A[key],n):'—',f(B[key],n)];
  const values=table([
    ['',`<span class="a-key">A</span>`,`<span class="b-key">B</span>`],
    [L('结束原因','Stop'),p?describeStatus(p.reason):'—',describeStatus(r.reason)],
    row(L('实测 s','Elapsed s'),'durationS'),
    row(L('位置 RMS · m','Position RMS · m'),'positionRmsM',3),
    row(L('姿态 RMS · °','Attitude RMS · °'),'attitudeRmsDeg',3),
    row(L('峰值姿差 °','Peak angle °'),'peakAttitudeErrorDeg'),
    row(L('终点误差 m','End error m'),'finalPositionErrorM',3),
    row(L('罐内耗气 kg','Onboard kg'),'onboardKg'),
    row(L('外部耗气 kg','External kg'),'externalKg'),
    row(L('用电 Wh','Battery Wh'),'electricityWh',3)
  ]);
  const differentBuild=a&&p.modelBuildId!==r.modelBuildId;
  const label=differentBuild?`<p class="warning-text">${L('两次试验的构建不同。','Recordings use different builds.')}</p>`:'';
  const pair=(label,info)=>[label,p?info(p):'—',info(r)];
  const tests=table([
    ['','A','B'],
    pair(L('控制','Control'),s=>s.program.control==='hold'?L('闭环','Feedback'):L('直通','Direct')),
    pair(L('供气','Supply'),s=>modeName(s.program.mode)),
    pair(L('气体','Air'),s=>s.design.gasModel.toUpperCase()),
    pair(L('压力 bar','Fill bar'),s=>s.design.initialPressureBar),
    pair(L('计划 s','Plan s'),s=>f(s.program.durationS)),
    pair(L('故障','Fault'),s=>s.program.loss?.id??'—'),
    pair(L('发生 s','Start s'),s=>s.program.loss?f(s.program.loss.atStep/FRAME_HZ,3):'—'),
    pair(L('效能','Health'),s=>s.program.loss?f(s.program.loss.scale*100)+'%':'—')
  ]);
  const inputs=table([
    ['','A','B'],
    [L('全重 kg','Wet kg'),p?f(p.samples[0].massKg):'—',f(r.samples[0].massKg)],
    ...['x','y','z'].map(k=>['CG '+k.toUpperCase()+' / m',p?f(p.samples[0].centerOfMass[k],3):'—',f(r.samples[0].centerOfMass[k],3)]),
    [L('喷口数','Jets'),p?p.design.nozzles.length:'—',r.design.nozzles.length]
  ]);
  const result={matched:L('同构建重算一致','Same-build replay matched'),diverged:L('重算结果不同','Replay diverged'),
    'different-model':L('跨构建重新计算','Recomputed with a different build')};
  const receipt=verdict?`<p data-grade="${verdict.status==='matched'?'good':'warn'}">${result[verdict.status]}${verdict.firstDifference?' · '+verdict.firstDifference.replace(/[^A-Za-z0-9_.-]/g,''):''}</p>`:'';
  return block(head+label)+block(values,'data-comparison')+sensorComparison(p,r)+
    block(`<h3>${L('试验条件','Test inputs')}</h3>${tests}`,'data-conditions')+
    block(`<h3>${L('初始构型','Initial layout')}</h3>${inputs}`)+
    block(`<h3>${L('记录 B','Recording B')}</h3>${receipt}
      <p>${r.summary.steps} ${L('步','steps')} · ${r.samples.length} ${L('样本','samples')} · ${r.modelVersion}</p>
      <p>${L('统计按 120 Hz 计算，位姿曲线和回放取 20 Hz 留样及终点。','Statistics at 120 Hz. Pose traces and playback at 20 Hz plus the endpoint.')}${r.program.sensors?L('时龄逐步绘制。',' Age is plotted at every tick.'):''}</p>`);
}
export {plot,valueOf} from './frame-chart.js';
