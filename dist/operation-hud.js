import {getLanguage,t as tr} from './i18n.js';
import {estimateLandingReserve,controlLimitFeedback} from './landing-reserve.js';
import {pilotIntentMessage} from './pilot-input-intent.js';
import {actionKeyLabel} from './semantic-input.js';
const f=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'—';
function actionReason(reason,en){
  const labels={
    'wheel-supported-landing':['四轮承载已确认，驾驶者接管','Four-wheel support confirmed; pilot has control'],
    'returned-to-start-height':['已回到起始空中高度','Returned to the starting flight height'],
    'unplanned-touchdown':['未能返回原高度，已转入着陆','Could not regain the original altitude. Landing instead.'],
    'landing-supply-lost':['着陆期间失去供电或升力气源','Electrical or lift supply lost during landing.'],
    'hard-touchdown':['接地法向速度超过 1.4 m/s','Normal touchdown speed exceeded 1.4 m/s.'],
    'sustained-hull-contact':['车身受阻超过半秒，自动喷气已退出，请接管','Chassis blocked for 0.5 s. Automatic thrust stopped. Take control.'],
    'pilot-or-controller-cancel':['驾驶者或控制器取消动作','Cancelled by the pilot or controller'],
    'control-or-mode-handoff':['切换控制方式，动作已中断','Control mode changed; maneuver interrupted'],
  };
  if(labels[reason])return labels[reason][en?1:0];
  const collision=/^(起跳 \/ 旋转|着陆|回稳)中车身碰撞（.*）；/.exec(reason||'');
  if(en&&collision){const phase={'起跳 / 旋转':'launch / rotation','着陆':'landing','回稳':'recovery'}[collision[1]];return 'Body collision during '+phase+'; full maneuver aborted, attempting recovery with available actuators';}
  return tr(reason||'');
}
export function createOperationHud({mount,getSim,getContext,getOwner=()=>'',getLastAction=()=>null,onTogglePaused=()=>{},exportInputs=()=>{}}){
  const doc=mount.ownerDocument,node=doc.createElement('aside');node.className='operation-hud';node.setAttribute('data-no-i18n','');
  node.innerHTML='<div class="operation-header"><button type="button" data-operation="disclosure" aria-expanded="false"><strong data-operation="identity"></strong></button><button type="button" id="operation-pause" data-operation="pause" data-requires-graphics></button></div><p data-operation="control-source" role="status"></p><p data-operation="control-target"></p><p data-operation="limits"></p><p data-operation="intent" role="status"></p><p class="operation-action" data-operation="action" role="status" hidden></p><p class="operation-attitude" data-operation="attitude"></p><p class="operation-pitch" data-operation="pitch-envelope" role="status" hidden></p><details class="operation-detail"><summary data-operation="summary"></summary><p data-operation="motion-scope"></p><p data-operation="authority"></p><p data-operation="reserve"></p><p data-operation="scope"></p><button type="button" data-operation="export"></button></details>';
  mount.append(node);const $=name=>node.querySelector('[data-operation="'+name+'"]');$('export').addEventListener('click',exportInputs);$('pause').addEventListener('click',onTogglePaused);
  const disclosure=$('disclosure');
  disclosure.addEventListener('click',()=>{
    const open=disclosure.getAttribute('aria-expanded')!=='true';
    disclosure.setAttribute('aria-expanded',String(open));
    node.classList.toggle('expanded',open);
  });
  let cached=null,sampled=-Infinity,lastContext=null;
  const limitNames={ 'pressure-derating':['压力降额','Pressure derating'],'attitude-support-limit':['当前姿态无法静态承重','No static support at this attitude'],'force-or-torque-saturation':['合力 / 力矩受限','Force / torque saturation'],'valve-rise':['阀门正在建立推力','Valve thrust building'],'tcs-torque-limit':['TCS 限矩','TCS torque limit'],'combined-tire-grip':['转向与驱动共用附着','Shared cornering / drive grip'],'motor-power-limit':['电机功率受限','Motor power limit'],'lift-off-regeneration':['松油门再生制动','Lift-off regeneration']};
  return{node,update(t,{paused=false}={}){
    const en=getLanguage()==='en',L=(zh,enText)=>en?enText:zh,K=(id,zh,enText)=>actionKeyLabel(id)+' '+L(zh,enText),context=getContext(),sim=getSim();
    $('pause').textContent=paused?L('继续','Resume'):L('暂停','Pause');$('pause').setAttribute('aria-label',paused?L('继续仿真','Resume simulation'):L('暂停仿真以观察','Pause simulation to inspect'));node.dataset.paused=String(paused);
    const now=performance.now();if(now-sampled>500||lastContext!==context||!cached){const clearance=sim.getClearanceEstimate({maxDistance:120,includeQuickRoll:false,directions:['down']});cached=estimateLandingReserve(t,sim.params,clearance);sampled=now;lastContext=context;}
    const gas=t.supplyMode==='bench'?L('恒压外供气','External constant pressure'):L('有限储气','Finite tank');
    const wind=t.wind&&(t.wind.speedMps||t.wind.gustMps)?L('有风','Wind'):L('无风','No wind'),fault=t.nozzleFault?L('故障 ','Fault ')+t.nozzleFault.id+' '+Math.round(t.nozzleFault.scale*100)+'%':L('无故障','No fault');
    const owner=getOwner()||t.pilotIntent?.controller||t.mode;
    const owners={'ground-drive':['驾驶者','Pilot'],'g-level':['G 回正','G level'],'g-pitch-override':['驾驶者俯仰 / G 待命','Pilot pitch / G armed'],'pilot-attitude-rate':['手动姿态','Pilot attitude'],'pose-hold':['研究保持','Research hold'],'maneuver':['自动动作','Maneuver'],'raw-wrench':['原始推力','Raw thrust']};
    for(const id of ['g-level','g-pitch-override'])owners[id]=owners[id].map(label=>label.replace('G',actionKeyLabel('level')));
    $('identity').textContent=(context==='lab'?L('实验室','Lab'):L('城市','City'))+' · '+gas+' · '+(owners[owner]?.[en?1:0]||owner)+(paused?' · '+L('暂停','Paused'):'');
    disclosure.title=L('展开或收起控制与姿态详情','Show or hide control and attitude details');
    const ownership=t.controlOwnership;
    if(ownership){
      const sourceLabels={driver:L('驾驶者 · 自动喷气关闭','Pilot · automatic jets off'),
        'flight-assist':actionKeyLabel('flight')+' / '+K('liftUp','辅助飞行 · ','flight assist · ')+K('flight','返回驾驶','returns to DRIVE'),
        'g-level-height':K('level','回平与保高 · 水平速度阻尼','level + height · horizontal velocity damping'),
        'explicit-roll':K('autoRoll','快速滚转与着陆','quick roll + landing'),'explicit-pitch':K('autoPitch','受控后翻与着陆','controlled pitch + landing'),
        'explicit-land':K('land','请求着陆','requested landing'),'explicit-pose-hold':L('研究姿态与位置保持','Research pose + position hold'),
        'raw-valves':L('手动阀门','Manual valves'),'manual-wrench':L('直接推力输入','Direct thrust input')};
      $('control-source').textContent=L('喷气控制：','Jet control: ')+(sourceLabels[ownership.owner]||ownership.owner)
        +(ownership.valveResidualOnly?L(' · 阀门关闭中的余推力',' · residual thrust while valves close'):'');
      const target=ownership.positionTarget,policies={
        'velocity-damping-no-xz-hold':L('不锁定 X/Z；松键减速，不返回旧地点','No X/Z lock; release brakes velocity without returning to an old point'),
        'pilot-or-release-braking':L('手动移动 / 松键制动，目标跟随当前位置','Manual translation / release braking; reference follows current position'),
        'coast-and-surface-land':L('回平落地 · 轮胎逐步接管','Level landing · progressive wheel handover'),
        'explicit-world-target':L('研究指定世界坐标','Explicit world coordinates'),
        'captured-after-braking':L('松键制动后采样的当前位置','Current position captured after release braking'),none:''};
      if(ownership.positionPolicy==='captured-after-braking'&&target){
        const vertical=t.verticalControl;
        const height=vertical?.pilotActive||vertical?.braking?L('竖直速度指令 ','Vertical speed command ')+f(vertical.targetMps,1)+' m/s':L('保持高度 ','Hold height ')+f(ownership.heightTarget,2)+' m';
        $('control-target').textContent=L('保持 X/Z ','Hold X/Z ')+f(target.x,1)+' / '+f(target.z,1)+' m · '+height;
      }else $('control-target').textContent=target?L('目标 X/Y/Z：','Target X/Y/Z: ')+[target.x,target.y,target.z].map(v=>f(v,1)).join(' / ')+' m · '+(policies[ownership.positionPolicy]||''):
        (policies[ownership.positionPolicy]||'')+(Number.isFinite(ownership.heightTarget)?' · '+L('世界高度 ','World height ')+f(ownership.heightTarget,2)+' m':'');
      $('control-target').hidden=!$('control-target').textContent;
      $('control-source').title=L('命令 / 实际推力 ','Command / actual thrust ')+f(ownership.commandForceN,0)+' / '+f(ownership.actualForceN,0)+' N';
      node.dataset.controlOwner=ownership.owner;
    }else{$('control-source').textContent='';$('control-target').hidden=true;}
    const feedback=controlLimitFeedback(t),reasons=feedback.reasons.slice(0,2).map(k=>limitNames[k]?.[en?1:0]||k);
    $('limits').textContent=wind+' · '+fault+(reasons.length?' · '+reasons.join(' / '):'');
    node.dataset.caution=String(Boolean(t.nozzleFault||t.wind?.speedMps||t.wind?.gustMps||reasons.length));
    $('limits').title=L('请求 / 实现 ','Requested / achieved ')+f(feedback.requested,0)+' / '+f(feedback.achieved,0)+' '+feedback.unit;
    const intent=pilotIntentMessage(t.pilotIntent,getLanguage());$('intent').textContent=intent;$('intent').hidden=!intent;
    const receipt=getLastAction(),feedbackRun=t.maneuverFeedback?.lastRun,physicsAction=t.maneuverFeedback?.lastAction;
    const rejected=receipt?.accepted===false&&receipt.simTime>=Math.max(physicsAction?.simTimeS??-Infinity,feedbackRun?.startedAtSimTimeS??-Infinity);
    const action=rejected?receipt:feedbackRun??physicsAction??receipt;
    const actionNames={pitch:K('autoPitch','受控后空翻','controlled backflip'),KeyU:K('autoPitch','受控后空翻','controlled backflip'),roll:K('autoRoll','快速滚转','quick roll'),land:K('land','自动着陆','auto land'),KeyX:K('autoRoll','快速滚转','quick roll'),KeyG:K('level','回平','level')};
    const actionStates={accepted:L('已接收','Accepted'),rejected:L('未执行','Not executed'),running:L('进行中','Running'),completed:L('已完成','Completed'),cancelled:L('已取消','Cancelled'),interrupted:L('已中断','Interrupted'),aborted:L('已中止','Aborted'),'aborted-landed':L('未完成 · 已着地','Not completed · landed'),'aborted-recovered':L('未完成 · 已回稳','Not completed · recovered'),'aborted-obstructed':L('受阻中止','Obstructed')};
    $('action').hidden=!action;
    if(action){const hasRun=action===feedbackRun,aborting=hasRun&&action.state==='running'&&t.maneuver?.abortReason;
      const state=aborting?L('动作中止 · 尝试回稳','Maneuver aborted · attempting recovery'):actionStates[action.state]??action.state??'';
      const reason=actionReason(aborting||action.reason,en),showReason=!hasRun||aborting||['rejected','aborted','aborted-landed','aborted-recovered','aborted-obstructed','interrupted','cancelled'].includes(action.state);
      $('action').textContent=(actionNames[action.name]||action.name)+' · '+state+(hasRun?' · '+f(action.elapsedS,2)+' s / '+f(action.name==='pitch'?action.actualPitchTravelDeg:action.actualRollTravelDeg,1)+'°':'')+(showReason&&reason?' · '+reason:'');
      $('action').title=reason;$('action').dataset.state=aborting?'aborting':action.state||'';
    }
    const pitch=t.manualPitchEnvelope;$('pitch-envelope').hidden=!pitch?.active;
    if(pitch?.active){$('pitch-envelope').textContent=L('手动俯仰 ','Manual pitch ')+f(pitch.requestedRateDegS,0)+'°/s · '+L('一周约 ','one turn ~')+f(pitch.nominalFullTurnS,1)+' s'+(pitch.lowClearanceWarning?' · '+L('净空不足风险；倒置不能持续承重','Low-clearance risk; inversion cannot sustain weight'):'')+' · '+K('autoPitch','独立受控后翻','separate controlled backflip');$('pitch-envelope').title=L('时间不含回平。这里没有把重力下落量级当作最低安全高度。','Time excludes levelling. A gravity-only drop estimate is not a minimum safe height.');}
    const travel=t.attitudeTravel;const recovery=t.levelRecovery;
    const recoveryNames={inactive:L('G 关闭','G off'),armed:L('G 待命','G armed'),surface:L('地面接触','Surface contact'),recovering:L('G 回平中','G recovering'),limited:L('G 力矩 / 支撑受限','G torque / support limited'),'pilot-pitch':L('手动俯仰，G 待命','Pilot pitch; G armed'),settled:L('G 已回平','G level settled'),level:L('G 已回平','G level settled')};
    for(const id of Object.keys(recoveryNames))recoveryNames[id]=recoveryNames[id].replace('G',actionKeyLabel('level'));
    $('attitude').textContent=L('姿态 P / R ','Pose P / R ')+f(t.pitchDeg,0)+'° / '+f(t.rollDeg,0)+'°'+(travel?'\n'+L('累计俯仰 / 滚转 ','Pitch / roll travel ')+f(travel.pitchDeg,0)+'° / '+f(travel.rollDeg,0)+'°':'')+(recovery?' · '+(recoveryNames[recovery.status]??recovery.status):'');
    $('motion-scope').textContent=L('累计值从最近复位开始，逐物理步积分实际四元数的机体轴转角；不使用欧拉角展开。复合旋转的单轴累计达到 360°，仍不等于干净完成一次完整后翻。','Travel integrates actual body-axis quaternion increments since reset, not unwrapped Euler angles. A 360° component during compound motion alone does not prove a clean backflip.');
    const authority=t.controlAuthority;
    $('authority').textContent=authority?L('当前姿态竖直推力上界 / 重力：','Current-pose vertical thrust bound / weight: ')+f(authority.verticalForceUpperBoundN,0)+' / '+f(authority.weightN,0)+' N · '+L('饱和喷口 ','Saturated nozzles ')+(authority.saturatedNozzles?.join(', ')||'—')+(recovery?'\n'+L('回平倾斜误差 ','Level tilt error ')+f(recovery.tiltErrorDeg,1)+'°':''):'';
    const hover=cached.hover.feasible?L('可静态悬停','Static hover feasible'):L('悬停承重不足','Insufficient static support');
    const arrest=!cached.arrest.available?L('止降未估计','Arrest not estimated'):cached.arrest.possible?L('止降估计可行','Arrest estimated feasible'):L('当前净空不足以止降','Insufficient arrest clearance');
    const reserve=cached.status==='grounded'?L('轮胎承载','On wheels'):cached.status==='insufficient-support'||cached.status==='insufficient'?L('着陆储备不足','Landing reserve insufficient'):cached.status==='unavailable'?L('着陆储备不可得','Landing reserve unavailable'):L('着陆余量估计','Landing reserve estimate');
    $('summary').textContent=reserve+(t.supplyMode==='finite'&&cached.landing.status==='soft-contact-estimate'?' · '+L('可用 ','usable ')+f(cached.landing.usableGasRemainingKg,1)+' kg':'');
    node.dataset.reserveStatus=cached.status;node.dataset.reserve=JSON.stringify(cached);
    $('reserve').textContent=hover+' · '+arrest+(cached.arrest.heightRequiredM!==null&&cached.arrest.heightRequiredM!==undefined?' ('+f(cached.arrest.heightRequiredM,2)+' m)':'')+'\n'+(t.supplyMode==='bench'?L('外供气不显示有限续航。','No finite endurance for external supply.'):cached.landing.available?L('预计耗气 / 总余气：','Estimated use / total remaining: ')+f(cached.landing.gasRequiredKg)+' / '+f(cached.landing.gasRemainingKg)+' kg':L('无法可靠估计当前着陆耗气。','Current landing gas use cannot be estimated reliably.'));
    if(cached.landing.trappedGasKg>0)$('reserve').textContent+='\n'+L('可供气 / 截止留存：','Usable / isolated: ')+f(cached.landing.usableGasRemainingKg)+' / '+f(cached.landing.trappedGasKg)+' kg';
    if(cached.limitations.includes('horizontal-motion-outside-estimate'))$('reserve').textContent+='\n'+L('水平速度降至 3 m/s 以内再估算。','Reduce horizontal speed to 3 m/s or less.');
    if(cached.limitations.includes('attitude-outside-estimate'))$('reserve').textContent+='\n'+L('倾角降至 10° 以内再估算。','Reduce tilt to 10° or less.');
    if(cached.limitations.includes('rotation-outside-estimate'))$('reserve').textContent+='\n'+L('角速度降至 0.35 rad/s 以内再估算。','Reduce angular speed to 0.35 rad/s or less.');
    if(cached.electrical&&cached.landing.available)$('reserve').textContent+='\n'+L('预计耗电 / 余电：','Estimated use / remaining electricity: ')+f(cached.landing.electricalUsedJ/3600,2)+' / '+f(cached.landing.electricalRemainingJ/3600,2)+' Wh'+(cached.landing.controlPowerLost?' · '+L('着地前控制供电不足','Control power insufficient before contact'):'');
    if(cached.limitations.includes('wheel-drive-outside-estimate'))$('reserve').textContent+='\n'+L('请松开驱动油门后再估计垂直着陆。','Release drive throttle before estimating a vertical landing.');
    $('scope').textContent=L('仿真内估计：近水平、低横速、采样下表面。按 800 W 辅助功耗扣电；风扇开启或未停稳时按额定功率预留。驱动油门、横风、侧向障碍与未来指令不在此垂直预测内。15% 配平余量；不是实车安全保证。','Simulation advisory: near level, low horizontal speed and sampled lower surface. Includes 800 W auxiliaries and the full fan rating while enabled or spinning. Drive throttle, wind, lateral obstacles and future commands are outside this vertical forecast. 15% trim reserve; not a real-car safety guarantee.');
    $('export').textContent=L('导出最近输入时序','Export recent input timeline');
    return cached;
  },invalidate(){sampled=-Infinity;},snapshot:()=>cached};
}
