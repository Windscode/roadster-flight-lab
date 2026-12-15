import {createFlightReadout} from './flight-director.js';
import {exportJson,exportFile} from './export-download.js';
import {approachLesson,lessonNotes,lessonResult} from './approach-coach.js';
import {createTaskMarkers,createReferencePath} from './flight-cues.js';
import {getLanguage,onLanguageChange} from './i18n.js';
import {CITY_FLIGHT_ROUTE,CITY_FLIGHT_LIBRARY_KEY,CityFlightChallenge,makeCityFlightTask,cityFlightStartCheck,validateCityFlightResult,loadCityFlightLibrary,saveCityFlightLibrary,parseCityFlightArchive,bestCityFlight} from './city-flight-challenge.js';
import {PersistenceState} from './research-storage.js';
import {captureTaskSettings,restoreTaskSettings} from './task-setting-scope.js';
import {contentLabel,replayEligibility} from './experiment-records.js';
import {RoadsterSim} from './physics.js';
import {matchesRestoredSnapshot} from './experiment-restore.js';
import {CityFlightReview,createPracticeAttempt,createCityRunId,firstViolationReview,compareCityAttempts,alignedEventSeries,reviewTelemetry} from './city-flight-review.js';
import {CityBehaviorMonitor} from './city-behavior-monitor.js';
const L=(zh,en)=>getLanguage()==='en'?en:zh,copy=v=>JSON.parse(JSON.stringify(v)),fmt=(v,n=2)=>Number.isFinite(v)?(Math.abs(v)<.5*10**(-n)?0:v).toFixed(n):'—';
const bearing=v=>Number.isFinite(v)?fmt((Math.round(v*10)%3600+3600)%3600/10,1):'—';
const labels={title:['上城驾飞挑战','Upper City drive–flight challenge'],intro:['沿实际道路驾车到起点，轮胎驾驶 → 指定区起飞 → 正向穿门 → 在现有 8 m 台地落稳。全程由你操纵；导航和挑战不会传送或补气。','Drive along real roads to the start, drive on wheels, take off inside the strip, cross the gate forward and settle on the existing 8 m terrace. You remain the pilot; navigation and the task never teleport or refill.'],navigate:['导航到起点','Route to start'],start:['开始 / 重试','Start / retry'],cancel:['取消 / 结束计时并接管','Cancel / end timing and take over'],preview:['显示挑战区域与门','Show task zones and gate'],supply:['本次供气预览（开始时应用，不补气）','Attempt supply preview (applied at start; no refill)'],bench:['恒压外供气 · 单独成绩组','External constant pressure · separate class'],finite:['有限车载气源 · 单独成绩组','Finite onboard gas · separate class'],rules:['固定规则与操作','Frozen rules and controls'],records:['历史与本会话结果','Saved and session results'],export:['导出完整整库 JSON','Export complete library JSON'],one:['导出选中完整结果','Export selected complete result'],protected:['导出受保护旧原文','Export protected original'],import:['合并导入 JSON','Merge JSON archive'],events:['关键事件回看（现场不移动）','Event review (live vehicle unchanged)'],details:['专业指标与证据身份','Metrics and evidence identity'],hide:['隐藏结果提示','Hide result prompt']};
const reasons={recording_started:['已取消：开始独立现场记录','Cancelled: separate live recording started'],research_control:['已取消：研究控制接管','Cancelled: research control took over'],inspection_open:['已取消：打开车辆检视','Cancelled: vehicle inspection opened'],graphics_context_lost:['已取消：三维图形上下文中断','Cancelled: graphics context lost'],start_failed:['开始条件未满足；原设置已恢复','Start failed; prior settings restored'],drive_to_start:['请先沿道路驶到起点中心 2.5 m 内。','Drive within 2.5 m of the start.'],start_support:['起点须至少三轮接触上城台地。','At least three wheels must contact the Upper City terrace.'],stop_first:['先停车并落稳。','Stop and settle first.'],face_forward:['车头须朝 +Z（地图北向），偏差不超过 20°。','Face +Z (map north), within 20°.'],drive_mode_required:['切回 DRIVE 并保持接地水平。','Select DRIVE and remain level on the road.'],supply_mismatch:['所选供气与当前物理模式不一致。','Selected supply does not match the physical mode.'],city_required:['请先返回城市。','Return to the city first.'],platform_identity_changed:['当前平台碰撞几何与任务不同，拒绝开始。','Platform collision geometry differs; start refused.'],stable_platform_landing:['完成：无违规穿门并在平台落稳','Completed: gate passed and stable platform landing'],missed_takeoff_strip:['失败：驶离指定起飞区而未起飞','Failed: left the takeoff strip without taking off'],takeoff_before_drive_checkpoint:['失败：未完成地面驾驶就起飞','Failed: took off before the drive checkpoint'],left_drive_lane:['失败：地面阶段驶离指定车道','Failed: left the designated drive lane'],invalid_drive_checkpoint:['失败：驾驶检查点缺少连续轮胎行驶','Failed: drive checkpoint lacks wheel driving'],gate_envelope_outside:['失败：穿门时车辆包络超出门框','Failed: physical vehicle envelope missed the gate opening'],reverse_gate_crossing:['失败：反向穿门','Failed: reverse gate crossing'],gate_not_airborne:['失败：未完全离地穿门','Failed: gate crossed without full takeoff'],gate_forward_speed:['失败：未达到正向穿门速度','Failed: insufficient forward gate speed'],contact_before_gate:['失败：穿门前重新接地','Failed: contact before the gate'],landing_outside_platform_zone:['失败：落在指定平台区域外','Failed: landed outside the platform zone'],hard_or_tilted_landing:['失败：硬着陆或触地姿态超限','Failed: hard or tilted landing'],hull_collision:['失败：车体碰撞','Failed: hull collision'],outside_task_bounds:['失败：超出声明任务区域','Failed: outside the task bounds'],conditions_changed:['失败：途中修改了冻结条件','Failed: frozen conditions changed'],reset_attempt:['失败：中途复位；已保留复位前末态','Failed: reset attempted; pre-reset terminal retained'],physical_discontinuity:['失败：物理状态不连续','Failed: physical-state discontinuity'],fixed_step_discontinuity:['失败：物理时间或步号不连续','Failed: physical time/step discontinuity'],fixed_step_protocol:['失败：固定 120 Hz 接线异常','Failed: 120 Hz integration contract violated'],unacknowledged_fixed_step:['失败：上一步尚未确认积分','Failed: preceding fixed step not acknowledged'],non_finite_state:['失败：非有限状态，故障证据已保留','Failed: non-finite state; evidence retained'],solver_fault:['失败：求解器故障，触发态已保留','Failed: solver fault; trigger retained'],task_timeout:['失败：75 s 内未完成','Failed: not completed within 75 s'],pilot_takeover:['已取消，驾驶控制保留','Cancelled; pilot control retained'],pilot_cancel:['已取消，驾驶控制保留','Cancelled; pilot control retained'],context_change:['已取消：切换场景','Cancelled: context changed'],record_terminal_failure:['失败：末态记录不完整','Failed: terminal capture unavailable']};
const reasonText=reason=>reasons[reason]?.[getLanguage()==='en'?1:0]??reason;
const phaseText=phase=>({ready:['准备','Ready'],drive:['轮胎驾驶至黄色起飞区','Drive on wheels to the yellow strip'],takeoff:['在黄色区域开启辅助飞行','Enable flight assist inside the yellow strip'],gate:['完全离地，沿 +Z 穿过青色门','Fully airborne, cross cyan gate along +Z'],landing:['在绿色区域减速并落稳 · L 自动着陆','Slow down over green area and settle · L to land'],completed:['完成','Completed'],failed:['失败','Failed'],cancelled:['已取消','Cancelled'],timeout:['超时','Timeout']})[phase]?.[getLanguage()==='en'?1:0]??phase;

function summarizeSupply(result){
 const s=result?.summary;
 if(!s||!Number.isFinite(s.gasThroughputKg))return '';
 const quantity=fmt(s.gasThroughputKg,1)+' kg';
 if(result.supplyMode==='bench')return L('外供气量 ','External flow ')+quantity;
 const head=L('累计放气 ','Discharged ')+quantity;
 return s.gasAboveIsolationKg==null?head:head+L(' · 截止前可用 ',' · Usable to isolation ')+fmt(s.gasAboveIsolationKg,1)+' kg';
}

export function createCityFlightUI({mount,hudMount,scene,getSim,getContext=()=> 'city',onNavigate=()=>{},onBeforeStart=()=>{},onStart=()=>{},onFinish=()=>{},notify=()=>{},storage,getSceneConfiguration=()=>null,onReview=async request=>request.review.seekStep(request.step),onPractice=()=>{},onReturn=()=>{},getSessionMode=()=> 'live'}={}){
 if(!mount||!getSim)throw Error('City task UI needs mount and getSim');
 const doc=mount.ownerDocument,loaded=loadCityFlightLibrary(storage),persistence=new PersistenceState(loaded.warning??'',loaded.protectedRaw),markers=createTaskMarkers(scene);
 let preparedPractice=null,review=null,reviewState=null,reviewRecord=null,reviewBusy=false,reviewRequest=0,reviewEventIndex=0,compareResult=null,postWatch=null;
 let library=loaded.value,diskRaw=loaded.raw,runner=null,selectedId=library.records.at(-1)?.id??null,message='',showResult=true,disposed=false,taskReturnSettings=null,scopedSim=null,exitContract=null;
 const panel=doc.createElement('section');panel.className='rc-section city-flight-panel';panel.setAttribute('data-no-i18n','');panel.innerHTML='<h3 data-cf-label="title"></h3><p class="field-help" data-cf-label="intro"></p><p data-cf="persistence" role="alert" hidden></p><div class="city-flight-actions"><button type="button" data-cf-action="navigate" data-cf-label="navigate"></button><button type="button" data-cf-action="start" data-cf-label="start"></button><button type="button" data-cf-action="cancel" data-cf-label="cancel"></button></div><label class="rc-field"><span data-cf-label="supply"></span><select data-cf="supply"><option value="bench" data-cf-label="bench"></option><option value="finite" data-cf-label="finite"></option></select></label><label><input type="checkbox" data-cf="preview"> <span data-cf-label="preview"></span></label><p data-cf="state" role="status"></p><p class="field-help" data-cf="eligibility"></p><details><summary data-cf-label="rules"></summary><p class="field-help" data-cf="rules"></p></details><label class="rc-field"><span data-cf-label="records"></span><select data-cf="records"></select></label><p data-cf="verdict"></p><div class="cf-learning"><div class="city-flight-actions"><button type="button" data-cf-action="initial-practice">独立练习起点</button><button type="button" data-cf-action="review">回看关键事件前 3 秒</button><button type="button" data-cf-action="practice">同初态练习一次</button><button type="button" data-cf-action="return-live" hidden>返回原现场</button></div><p class="field-help" data-cf="learning-note"></p><div data-cf="first-violation"></div><label class="rc-field"><span data-cf="compare-label">和哪次尝试比较</span><select data-cf="compare-record"></select></label><button type="button" data-cf-action="compare">按事件对齐比较</button><div data-cf="comparison"></div></div><div class="city-flight-actions"><button type="button" data-cf-action="export" data-cf-label="export"></button><button type="button" data-cf-action="one" data-cf-label="one"></button><button type="button" data-cf-action="protected" data-cf-label="protected" hidden></button><label class="secondary-button"><span data-cf-label="import"></span><input type="file" accept="application/json,.json" data-cf="import"></label></div><details><summary data-cf-label="details"></summary><pre data-cf="metrics"></pre><label class="rc-field"><span data-cf-label="events"></span><select data-cf="events"></select></label><pre data-cf="event"></pre></details>';
 mount.append(panel);const $=key=>panel.querySelector('[data-cf="'+key+'"]');$('supply').value=getSim().params.supplyMode;
 const hud=doc.createElement('aside');hud.className='city-flight-status';hud.setAttribute('data-no-i18n','');const drawHud=createFlightReadout(hud);hud.hidden=true;(hudMount??doc.getElementById('app')??mount).append(hud);hud.querySelector('button').onclick=()=>{if(runner&&!runner.finished)cancel('pilot_cancel');else{showResult=false;paintStatus();}};
 const deck=doc.createElement('aside');deck.className='city-review-deck';deck.setAttribute('data-no-i18n','');deck.hidden=true;deck.innerHTML='<header><strong data-review="title"></strong><span data-review="time"></span></header><p data-review="scope" class="field-help"></p><div class="city-flight-actions"><button data-cf-action="review-prev">上一事件</button><button data-cf-action="review-next">下一事件</button><button data-cf-action="review-before">前 3 秒</button><button data-cf-action="review-exact">事件时刻</button></div><div class="city-flight-actions review-player"><button data-cf-action="play-review"></button><select data-review="speed" aria-label="Replay rate"><option value="0.25">¼ ×</option><option value="0.5">½ ×</option><option value="1" selected>1 ×</option></select><span data-review="verdict"></span></div><select data-review="events" aria-label="关键事件"></select><input data-review="step" type="range" min="0" step="1" aria-label="精确复盘物理步"><canvas data-review="plot" width="640" height="150"></canvas><div data-review="state"></div><details><summary data-review="detail-label">控制目标与喷口</summary><div data-review="controls"></div></details><div class="city-flight-actions"><button data-cf-action="practice">同初态练习一次</button><button data-cf-action="return-live">返回原现场</button></div>';(doc.getElementById('app')??hudMount??mount).append(deck);const $r=key=>deck.querySelector('[data-review="'+key+'"]');
 const prep=doc.createElement('aside');prep.className='city-practice-ready';prep.setAttribute('data-no-i18n','');prep.hidden=true;prep.innerHTML='<strong></strong><p></p><p class="cf-lesson" hidden></p><label><span data-cf-rate-label></span> <select data-cf-rate><option value="0.25">¼ ×</option><option value="0.5">½ ×</option><option value="1" selected>1 ×</option></select></label><div class="city-flight-actions"><button type="button" data-cf-action="start"></button><button type="button" data-cf-action="return-live"></button></div>';(doc.getElementById('app')??hudMount??mount).append(prep);
 const rates=prep.querySelector('[data-cf-rate]');
 let lesson=null,reference=null,guide=null,priorUI=null;
 function restoreGuide(){
   guide?.dispose();guide=null;
   if(priorUI){
     $('preview').checked=priorUI.preview;$('supply').value=priorUI.supply;
     runner=priorUI.runner;showResult=priorUI.showResult;
     priorUI=null;
   }
   lesson=null;reference=null;
 }
 function showGuide(source){
   guide?.dispose();guide=null;
   lesson=reference&&source?.id===reference.id?approachLesson(reference):null;
   if(lesson)guide=createReferencePath(scene,lesson.samples);
 }
 function paintReady(){
   prep.hidden=!preparedPractice;
   if(!preparedPractice)return;
   prep.querySelector('strong').textContent=L('练习已准备 · 暂停','Practice ready · paused');
   prep.querySelector('p').textContent=preparedPractice.record
     ?L('所选记录的完整初态与规则。练习独立计时，不计正式成绩。','Original state and rules. Practice is timed separately and excluded from scores.')
     :L('上城任务 · 恒压外供气 · 不计正式成绩。原现场车辆与资源保持。','Upper City task · external supply · practice only. Live resources preserved.');
   const note=prep.querySelector('.cf-lesson');
   note.hidden=!lesson;note.textContent=lessonNotes(lesson);
   prep.querySelector('[data-cf-rate-label]').textContent=L('练习速率','Practice speed');
   prep.querySelector('[data-cf-action="start"]').textContent=L('开始这次练习','Start this practice');
   prep.querySelector('[data-cf-action="return-live"]').textContent=fromPlanner?L('返回航线推演','Back to planner'):L('返回原现场','Return to live scene');
 }
 function selected(){return library.records.find(r=>r.id===selectedId)??null;}
 function download(value,name,raw=false){return raw?exportFile(value,name,'application/json',{doc}):exportJson(()=>value,name,{doc});}
 function save(ids=[]){try{saveCityFlightLibrary(storage,library,{protectedRaw:loaded.protectedRaw,expectedRaw:diskRaw});diskRaw=storage.getItem(CITY_FLIGHT_LIBRARY_KEY);persistence.saved();}catch(error){persistence.failed(error,ids);}paintStatus();}
 function restoreSettings(reason){if(!taskReturnSettings)return;const settings=taskReturnSettings,sim=scopedSim;taskReturnSettings=null;scopedSim=null;try{exitContract=restoreTaskSettings(sim,settings,{reason});}catch(error){exitContract={reason,restored:false,physicalStateUnchanged:null,error:String(error.message),authority:'pilot'};message=L('任务末态已保留，但设置恢复失败：','Task terminal retained, but settings restoration failed: ')+error.message;notify(message,'warning');}return exitContract;}
 function accept(result){
  const restored=restoreSettings(result.reason);if(restored)result.exitContract=copy(restored);
  validateCityFlightResult(result);if(result.status==='completed'){const terminalSim=getSim(),monitor=new CityBehaviorMonitor({onEvent:event=>{(result.postRunObservations??=[]).push({...event,runId:result.runId??result.id,scope:'after-record-terminal',terminalStep:result.stepCount});save([result.id]);renderLearning();}});monitor.markReportedLanding(terminalSim.telemetry());postWatch={sim:terminalSim,until:terminalSim.simTime+8,monitor};}library={...library,records:[...library.records,result]};selectedId=result.id;showResult=true;save([result.id]);message=reasonText(result.reason);render();notify(message,result.status==='completed'?'info':'warning');onFinish(result);
 }
 function start(){
  if(preparedPractice)return startPreparedPractice();
  if(getSessionMode()!=='live')throw Error(L('请先返回原现场，或创建下一次同初态练习。','Return to the live scene or prepare another same-start practice.'));
  if(runner&&!runner.finished)throw Error(L('请先结束当前挑战。','Finish the current attempt first.'));
  if(getContext()!=='city')throw Error(reasonText('city_required'));
  const sim=getSim(),task=makeCityFlightTask({supplyMode:$('supply').value});
  // Refusing an invalid initial state must not cancel an existing controller
  // or pass through the task-exit helper, which deliberately hands off to pilot.
  // Supply mismatch alone is expected: the selector is still only a preview.
  const initialCheck=cityFlightStartCheck(sim,{task}),initialIssues=initialCheck.issues.filter(reason=>reason!=='supply_mismatch');
  if(initialIssues.length)throw Error(initialIssues.map(reasonText).join(' '));
  onBeforeStart();taskReturnSettings=captureTaskSettings(sim);scopedSim=sim;exitContract=null;
  try{sim.setSupplyMode(task.supplyMode);const check=cityFlightStartCheck(sim,{task});if(!check.ok)throw Error(check.issues.map(reasonText).join(' '));runner=new CityFlightChallenge(sim,{task,onFinish:accept,getSceneConfiguration});runner.start();$('preview').checked=true;showResult=true;message='';onStart();paintStatus();return runner;}catch(error){if(runner&&!runner.finished&&runner.started)runner.cancel('start_failed');else restoreSettings('start_failed');throw error;}
 }
 function cancel(reason='pilot_takeover'){if(runner&&!runner.finished)return runner.cancel(reason);return null;}
 function showEvent(index){const r=selected(),event=r?.events[index];if(!event){$('event').textContent='';return;}$('event').textContent=fmt(event.timeS,3)+' s · '+eventName(event.type)+' · '+L('事件按120 Hz判定；三维复盘使用原记录输入重积分，历史样本不作为刚体状态。','Events use 120 Hz decisions; 3D review executes the original inputs. Stored samples are never rigid-body state.');}

 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function eventName(type){return({start:['开始','Start'],drive_checkpoint:['驾驶检查点','Drive checkpoint'],takeoff:['起飞','Takeoff'],gate_crossing:['门平面穿越','Gate-plane crossing'],gate_passed:['穿门通过','Gate passed'],touchdown:['首次触地','First touchdown'],stable_landing:['落稳','Settled'],violation:['首次违规','First violation'],finish:['结束','Finish'],behavior_notice:['行为提示','Behavior notice'],forbidden_command:['条件改动','Condition change']})[type]?.[getLanguage()==='en'?1:0]??type;}
 const createReviewSim=snapshot=>new RoadsterSim({...snapshot.params},{world:snapshot.worldType});
 async function preparePractice(source=selected()){
  if(runner&&!runner.finished)throw Error(L('请先结束当前挑战。','Finish the current attempt first.'));
  stopReview();reviewRequest++;review?.cancel();reviewBusy=false;let prepared;
  if(source)prepared=createPracticeAttempt(source,{createSim:createReviewSim});
  else{
   const original=getSim(),sim=new RoadsterSim({...original.params,supplyMode:'bench'},{world:'city'});
   sim.reset('harbor');for(let i=0;i<240;i++)sim.advanceFixed({brake:1},1/120);
   const wind=original.getWind?.();if(wind)sim.setWind(copy(wind));if(original._nozzleFault)sim.setNozzleFault(copy(original._nozzleFault));if(original._observationConfig)sim.setObservation(copy(original._observationConfig));
   const initialSnapshot=sim.exportState();prepared={sim,runId:createCityRunId(),parentRunId:null,record:null,task:makeCityFlightTask({supplyMode:'bench'}),attemptClass:'practice',paused:true,initialPreparation:true,initialStateLabel:contentLabel(initialSnapshot),initialSnapshot,sceneConfiguration:null};
  }
  const before=priorUI??{preview:$('preview').checked,supply:$('supply').value,runner,showResult};
  await onPractice(prepared);
  priorUI=before;showGuide(source);
  if(!rates.dataset.chosen)rates.value=lesson?'0.5':'1';
  preparedPractice=prepared;postWatch=null;reviewState=null;reviewRecord=null;deck.hidden=true;
  message=source?L('已按这次记录的完整初态准备练习：风、气量、参数和规则保持。新尝试单独计数。','Practice prepared from the complete recorded initial state: wind, gas, parameters and rules retained. A separate attempt will be recorded.'):L('独立练习起点已准备：现有上城任务、恒压外供气；不计正式成绩。','Independent practice start prepared: existing Upper City task, external supply, excluded from formal scores.');
  $('supply').value=prepared.task?.supplyMode??source.task.supplyMode;$('preview').checked=true;render();return prepared;
 }
 function startPreparedPractice(){
  if(runner&&!runner.finished)throw Error(L('请先结束当前挑战。','Finish the current attempt first.'));
  const prepared=preparedPractice,sim=getSim();if(sim!==prepared.sim)throw Error('Practice host did not activate its isolated simulator');
  if(!matchesRestoredSnapshot(sim,prepared.initialSnapshot))throw Error(L('准备后的初态已改变，请重新创建同初态练习。','Prepared initial state changed; prepare the same-start practice again.'));
  const task=prepared.task??prepared.record.task;taskReturnSettings=captureTaskSettings(sim);scopedSim=sim;exitContract=null;
  runner=new CityFlightChallenge(sim,{task,onFinish:accept,getSceneConfiguration,attemptClass:'practice',runId:prepared.runId,parentRunId:prepared.parentRunId});
  try{runner.start();preparedPractice=null;showResult=true;message='';onStart({attemptClass:'practice',runId:runner.runId,practiceRate:Number(rates.value)});render();return runner;}catch(error){restoreSettings('start_failed');throw error;}
 }
 let playing=false,carry=0,lastCursor=-Infinity,fromPlanner=false;
 function stopReview(){playing=false;carry=0;}
 function playReview(){
  if(reviewBusy||!reviewState?.exact||reviewState.complete||deck.hidden)return;
  playing=true;carry=0;lastCursor=-Infinity;renderReview();
 }
 function advanceReview(dt,sim){
  if(!playing||deck.hidden||reviewBusy||!review?.sim||sim!==review.sim)return 0;
  if(doc.hidden){stopReview();renderReview();return 0;}
  carry+=Math.min(.08,Math.max(0,dt))*120*Number($r('speed').value);
  const count=Math.floor(carry);
  if(!count)return 0;
  carry-=count;
  try{
   const start=reviewState.displayedStep;
   reviewState=review.advance(count);
   const step=reviewState.displayedStep;
   if(reviewState.complete)stopReview();
   if(!playing||step-lastCursor>=6){
    lastCursor=step;
    reviewEventIndex=Math.max(0,reviewRecord.events.findLastIndex(e=>e.step<=step));
    renderReview();
   }
   return (step-start)/120;
  }catch(error){
   stopReview();renderReview();
   $r('verdict').textContent=error.message;
   return 0;
  }
 }
 async function reviewPlan(source,practice=false){
  fromPlanner=true;reference=source;
  try{
   if(practice)return await preparePractice(source);
   const state=await reviewAt(0,source,0);
   if(!state?.exact)throw Error(L('当前模型无法还原这次试飞。','Unable to restore this run on the current model.'));
   playReview();
  }catch(error){fromPlanner=false;reference=null;throw error;}
 }
 async function reviewAt(step,source=reviewRecord??selected(),eventIndex=null){
  stopReview();
  if(!source)return;if(runner&&!runner.finished)throw Error(L('请先结束当前挑战。','Finish the current attempt first.'));
  if(!review||reviewRecord?.id!==source.id){review?.cancel();reviewRecord=source;review=new CityFlightReview(source,{createSim:createReviewSim});}
  const request=++reviewRequest,requestedReview=review;
  if(Number.isInteger(eventIndex))reviewEventIndex=Math.max(0,Math.min(source.events.length-1,eventIndex));
  else reviewEventIndex=Math.max(0,source.events.findLastIndex(event=>event.step<=step));
  reviewBusy=true;deck.hidden=false;renderReview();renderLearning();
  try{
   const event=source.events[reviewEventIndex]??source.events.at(-1);
   const returned=requestedReview.eligibility.exact?await onReview({record:source,event,step,review:requestedReview}):await requestedReview.seekStep(step);
   if(request!==reviewRequest)return null;reviewState=returned?.mode?returned:requestedReview.state;
   if(!reviewState||reviewState.cancelled)return null;preparedPractice=null;renderReview();return reviewState;
  }catch(error){if(request===reviewRequest){reviewState=null;deck.hidden=true;}throw error;}
  finally{if(request===reviewRequest){reviewBusy=false;renderReview();renderLearning();paintStatus();}}
 }
 async function learningAction(action,source=selected()){
  try{
   const r=source;
   if(action==='play-review'&&r){
    if(playing){stopReview();renderReview();return;}
    if(reviewState?.complete)await reviewAt(0,r,0);
    playReview();return;
   }
   if(action==='initial-practice'){await preparePractice(null);return;}
   if(action==='practice'){if(!r)throw Error(L('先完成一次练习或选择记录。','Finish a practice or select a record first.'));await preparePractice(r);return;}
   if(action==='return-live'){stopReview();const isolated=getSessionMode()!=='live';cancel('pilot_cancel');reviewRequest++;review?.cancel();reviewBusy=false;await onReturn({fromPlanner});
    restoreGuide();fromPlanner=false;delete rates.dataset.chosen;
    preparedPractice=null;reviewRecord=null;reviewState=null;deck.hidden=true;postWatch=null;message=isolated?L('已返回复盘前的原现场，并保持暂停。','Returned to the original scene, paused.'):L('只读样本卡已关闭，原现场状态未改变。','Read-only sample card closed; the live scene state is unchanged.');render();return;}
   if(action==='compare'){const source=library.records.find(record=>record.id===$('compare-record').value);compareResult=compareCityAttempts(source,selected());renderLearning();return;}
   if(!r)throw Error(L('先完成一次尝试，失败和取消也可查看。','Complete an attempt first; failed and cancelled attempts can also be reviewed.'));
   let index=reviewEventIndex;if(!Number.isInteger(index)||index<0)index=r.events.length-1;
   if(action==='review'){const violation=r.events.findIndex(e=>e.type==='violation');index=violation>=0?violation:r.events.findIndex(e=>e.type==='stable_landing');if(index<0)index=r.events.length-1;if(r.id===selectedId)$('events').value=String(index);await reviewAt(Math.max(0,(r.events[index]?.step??r.stepCount)-360),r,index);}
   else if(action==='review-prev'||action==='review-next'){index=Math.max(0,Math.min(r.events.length-1,index+(action==='review-next'?1:-1)));await reviewAt(r.events[index].step,r,index);}
   else if(action==='review-before'||action==='review-exact')await reviewAt(Math.max(0,(r.events[index]?.step??r.stepCount)-(action==='review-before'?360:0)),r,index);
  }catch(error){message=error.message;notify(message,'warning');paintStatus();}
 }
 function renderLearning(){
  const r=selected(),active=!!runner&&!runner.finished,eligible=r?replayEligibility(r.liveExperiment):null;
  for(const [key,zh,en]of [['initial-practice','独立练习起点','Independent practice start'],['review','回看关键事件前 3 秒','Review 3 s before key event'],['practice','同初态练习一次','Practice the same initial state'],['return-live','返回原现场','Return to live scene'],['compare','按事件对齐比较','Compare by physical events']]){for(const button of panel.querySelectorAll('[data-cf-action="'+key+'"]'))button.textContent=L(zh,en);}
  panel.querySelector('[data-cf-action="review"]').disabled=active||reviewBusy||!r;panel.querySelector('[data-cf-action="practice"]').disabled=active||reviewBusy||!eligible?.exact;panel.querySelector('[data-cf-action="initial-practice"]').disabled=active||reviewBusy;panel.querySelector('[data-cf-action="return-live"]').hidden=getSessionMode()==='live'&&!reviewRecord;
  $('learning-note').textContent=L('练习在独立车辆中进行，准备时暂停；不会消耗原现场气量，也不进入正式排名。旧模型只读，不能用新版冒充原条件。','Practice uses a separate vehicle, paused for preparation. It preserves live resources and is excluded from formal rankings. Unavailable old models remain read-only.');
  const analysis=firstViolationReview(r);$('first-violation').replaceChildren();
  if(analysis?.first){const title=doc.createElement('strong');title.textContent=L('第一条违规 · ','First breach · ')+fmt(analysis.first.timeS,3)+' s';$('first-violation').append(title);if(analysis.measurements.length){const table=doc.createElement('table');table.innerHTML='<thead><tr><th>'+L('观测量','Measurement')+'</th><th>'+L('实际','Actual')+'</th><th>'+L('冻结判据','Frozen criterion')+'</th></tr></thead><tbody>'+analysis.measurements.map(m=>'<tr'+(m.violated?' class="cf-breach"':'')+'><th>'+esc(getLanguage()==='en'?m.labelEn:m.label)+'</th><td>'+fmt(m.actual,3)+' '+esc(m.unit)+'</td><td>'+esc(m.operator)+' '+fmt(m.threshold,3)+' '+esc(m.unit)+'</td></tr>').join('')+'</tbody>';$('first-violation').append(table);}const seq=doc.createElement('p');seq.className='cf-sequence';seq.textContent=L('之前发生：','Preceding events: ')+analysis.precedingEvents.map(e=>fmt(e.timeS,2)+' s '+eventName(e.type)).join(' → ')+L('。先后顺序不等于已证明原因。',' . Sequence alone does not establish cause.');$('first-violation').append(seq);}
  if(r?.postRunObservations?.length){const note=doc.createElement('p');note.textContent=L('落稳后的行为提示：','Post-settle observation: ')+r.postRunObservations.map(e=>e.type).join(' / ');$('first-violation').append(note);}
  $('compare-label').textContent=L('与哪次尝试比较','Compare with which attempt');const old=$('compare-record').value;$('compare-record').replaceChildren();for(const record of library.records.filter(x=>x.id!==r?.id).reverse()){const option=doc.createElement('option');option.value=record.id;option.textContent=(record.attemptClass==='practice'?L('练习','Practice'):L('正式','Official'))+' · '+reasonText(record.reason)+' · '+fmt(record.durationS,2)+' s';$('compare-record').append(option);}const preferred=r?.parentRunId??old;if([...$('compare-record').options].some(o=>o.value===preferred))$('compare-record').value=preferred;panel.querySelector('[data-cf-action="compare"]').disabled=!r||!$('compare-record').options.length;
  $('comparison').replaceChildren();if(compareResult){const c=compareResult,heading=doc.createElement('p');heading.textContent=L('前次 → 本次；按起飞、穿门与触地事件对齐。人手输入不同，不能称为严格控制器 A/B。','Earlier → current; aligned at takeoff, gate and touchdown. Different human inputs are not strict controller A/B.')+' '+(c.sameInitialState&&c.sameConditions&&c.sameModel?L('完整初态、规则与模型一致。','Full initial state, rules and model match.'):L('初态、条件或模型有差异，仅作描述比较。','Initial state, conditions or model differ; descriptive comparison only.'));$('comparison').append(heading);const table=doc.createElement('table');table.innerHTML='<thead><tr><th>'+L('事件 / 量','Event / measure')+'</th><th>'+L('前次','Earlier')+'</th><th>'+L('本次','Current')+'</th><th>Δ</th></tr></thead><tbody>'+c.events.map(e=>'<tr><th>'+esc(eventName(e.type))+'</th><td>'+fmt(e.a?.timeS,2)+'</td><td>'+fmt(e.b?.timeS,2)+'</td><td>'+fmt(e.deltaTimeS,2)+' s</td></tr>').join('')+c.metrics.map(m=>'<tr><th>'+esc(getLanguage()==='en'?m.labelEn:m.label)+'</th><td>'+fmt(m.a,3)+'</td><td>'+fmt(m.b,3)+'</td><td>'+fmt(m.delta,3)+' '+esc(m.unit)+'</td></tr>').join('')+'</tbody>';$('comparison').append(table);const canvas=doc.createElement('canvas');canvas.width=640;canvas.height=170;canvas.style.width='100%';canvas.setAttribute('aria-label',L('以起飞事件为零点的高度对照','Height comparison aligned to takeoff'));$('comparison').append(canvas);const a=library.records.find(x=>x.id===c.a),b=library.records.find(x=>x.id===c.b);drawLines(canvas,[{label:L('前次','Earlier'),rows:alignedEventSeries(a)},{label:L('本次','Current'),rows:alignedEventSeries(b)}],null,true);}
 }
 function drawLines(canvas,series,cursor,aligned=false){
  let g;try{g=canvas.getContext('2d');}catch{}if(!g)return;const w=canvas.width,h=canvas.height,left=46,right=w-12,top=21,bottom=h-27;
  const points=series.flatMap(s=>s.rows).filter(s=>Number.isFinite(s.heightM)),times=points.map(s=>aligned?s.relativeTimeS:s.timeS);g.fillStyle='#0b1821';g.fillRect(0,0,w,h);g.font='13px sans-serif';if(!points.length)return;
  const minT=Math.min(0,...times),maxT=Math.max(1,...times),minY=Math.min(...points.map(s=>s.heightM))-.3,maxY=Math.max(...points.map(s=>s.heightM))+.3,x=t=>left+(right-left)*(t-minT)/(maxT-minT),y=v=>bottom-(bottom-top)*(v-minY)/(maxY-minY);
  g.strokeStyle='#2a424a';g.fillStyle='#9ab5c0';g.lineWidth=1;for(let i=0;i<3;i++){const value=minY+(maxY-minY)*i/2;g.beginPath();g.moveTo(left,y(value));g.lineTo(right,y(value));g.stroke();g.fillText(value.toFixed(1),3,y(value)+4);}g.fillText(L('世界高度 / m','World height / m'),left,14);
  series.forEach((s,index)=>{g.strokeStyle=['#a4e4ce','#e9bc80'][index%2];g.lineWidth=2;g.beginPath();let begun=false;for(const row of s.rows){if(!Number.isFinite(row.heightM)){begun=false;continue;}const time=aligned?row.relativeTimeS:row.timeS;if(begun)g.lineTo(x(time),y(row.heightM));else g.moveTo(x(time),y(row.heightM));begun=true;}g.stroke();g.fillStyle=g.strokeStyle;g.fillText(s.label,left+210+index*130,14);});
  if(Number.isFinite(cursor)){g.strokeStyle='#fff';g.beginPath();g.moveTo(x(cursor),top);g.lineTo(x(cursor),bottom);g.stroke();}g.fillStyle='#9ab5c0';g.fillText(minT.toFixed(1)+' s',left,h-5);g.fillText(maxT.toFixed(1)+' s',right-55,h-5);if(aligned)g.fillText(L('0 = 起飞事件；仅连接已存样本','0 = takeoff; lines join stored samples'),left+80,h-5);
 }
 function renderReview(){
  if(!reviewRecord)return;const r=reviewRecord,state=reviewState,s=state?.sample,exact=state?.exact;
  $r('title').textContent=review?.eligibility.exact?L('隔离复盘 · 暂停','Isolated review · paused'):L('历史样本 · 只读','Historical samples · read only');$r('time').textContent=reviewBusy?L('定位中…','Seeking…'):s?fmt(s.timeS,3)+' s · '+(state.displayedStep??s.step)+' / '+r.stepCount:'';
  $r('scope').textContent=reviewBusy?L('按原始120 Hz输入定位，现场车辆保持不变。','Seeking with the original 120 Hz inputs; the live vehicle is unchanged.'):exact?L('同一模型 / 完整初态 / 原输入。曲线白线与三维物理步同步；连线不代表额外样本。','Same model, full initial state, original inputs. The white curve cursor matches the 3D physics step; connected lines are not extra samples.'):L('原模型不可用：只读保留样本，无三维重算、无插值。','Original model unavailable: retained samples only, no 3D recomputation or interpolation.');
  if(!reviewBusy){
    const supply=exact&&s&&r.supplyMode==='finite'&&Number.isFinite(s.usableGasKg)
      ?L('此刻可用 ','Usable now ')+fmt(s.usableGasKg,1)+' kg · '+fmt(s.pressureBar,1)+' bar'
      :L('全程记录 · ','Run total · ')+summarizeSupply(r);
    $r('scope').textContent+=' '+supply;
  }
  const events=$r('events'),locale=getLanguage();
  if(events.dataset.run!==r.id||events.dataset.locale!==locale){
    events.replaceChildren();
    r.events.forEach((event,i)=>{
      const option=doc.createElement('option');option.value=String(i);
      option.textContent=fmt(event.timeS,3)+' s · '+eventName(event.type);
      events.append(option);
    });
    events.dataset.run=r.id;events.dataset.locale=locale;
  }
  events.value=String(reviewEventIndex);events.disabled=reviewBusy;
  $r('step').max=String(r.stepCount);$r('step').value=String(state?.requestedStep??0);$r('step').disabled=reviewBusy;
  for(const [action,zh,en]of [['review-prev','上一事件','Previous event'],['review-next','下一事件','Next event'],['review-before','前 3 秒','3 s before'],['review-exact','事件时刻','At event'],['practice','同初态练习一次','Practice same start'],['return-live','返回原现场','Return to live scene']]){const button=deck.querySelector('[data-cf-action="'+action+'"]');button.textContent=L(zh,en);button.disabled=reviewBusy||action==='practice'&&!review?.eligibility.exact;}
  deck.dataset.playing=String(playing);
  const player=deck.querySelector('[data-cf-action="play-review"]');
  player.textContent=playing?L('暂停复盘','Pause'):state?.complete?L('重新播放','Play again'):L('连续播放','Play');
  player.disabled=reviewBusy||!exact;
  $r('speed').disabled=reviewBusy||!exact;
  $r('verdict').textContent=!exact?'':state?.complete?
    state.reproduction?.status==='matched'?L('复现一致','Matched'):L('复现有差异','Review mismatch'):
    L('原始输入 · 120 Hz','Recorded input · 120 Hz');
  $r('step').setAttribute('aria-label',L('复盘物理步','Review step'));
  $r('events').setAttribute('aria-label',L('关键事件','Key events'));
  if(playing)$r('title').textContent=L('三维复盘','3D replay');
  if(fromPlanner)deck.querySelector('[data-cf-action="return-live"]').textContent=L('返回航线推演','Back to planner');
  $r('detail-label').textContent=L('控制目标与喷口（同一时刻）','Control targets and nozzles (same instant)');
  if(s){const heading=s.headingDeg,velocityHeading=s.velocityHeadingDeg??(Math.hypot(s.velocity?.x??0,s.velocity?.z??0)>.05?((Math.atan2(s.velocity.x,s.velocity.z)*180/Math.PI)+360)%360:null);$r('state').innerHTML='<p class="cf-motion">'+L('车头 / 速度方向 ','Nose / velocity heading ')+bearing(heading)+'° / '+bearing(velocityHeading)+'° · '+L('垂速 ','Vertical speed ')+fmt(s.verticalSpeedMps??s.velocity?.y,2)+' m/s</p><p>'+L('速度 ','Speed ')+fmt(s.speedMps,2)+' m/s · P/R '+fmt(s.pitchDeg,1)+'° / '+fmt(s.rollDeg,1)+'° · '+L('接触轮 ','Contact wheels ')+(s.contactCount??'—')+'</p><p>'+L('轮载 ','Wheel load ')+(s.wheels??[]).map(w=>esc(w.id)+' '+(w.contact?fmt(w.normalLoadN,0)+' N':L('离地','air'))).join(' · ')+'</p>';
   const target=s.positionTarget;$r('controls').innerHTML='<p>'+L('来源 ','Source ')+esc(s.owner??L('历史未保存','not retained'))+' · '+esc(s.positionPolicy??'')+'</p><p>'+L('目标 XYZ ','Target XYZ ')+(target?[target.x,target.y,target.z].map(v=>fmt(v,2)).join(' / '):'—')+' · '+L('高度目标 ','Height target ')+fmt(s.heightTarget,2)+'</p><p>'+L('新命令 / 实际总推力 ','New command / actual thrust ')+fmt(s.commandForceN,1)+' / '+fmt(s.actualForceN,1)+' N'+(s.valveResidualOnly?L('（阀门余流）',' (closing-valve residual)'):'')+'</p><table><thead><tr><th>'+L('喷口','Nozzle')+'</th><th>'+L('命令 N','Command N')+'</th><th>'+L('实际 N','Actual N')+'</th></tr></thead><tbody>'+(s.nozzles??[]).map(n=>'<tr><th>'+esc(n.id)+'</th><td>'+fmt(n.commandN,1)+'</td><td>'+fmt(n.actualN,1)+'</td></tr>').join('')+'</tbody></table>';
  }else{$r('state').textContent='';$r('controls').textContent='';}drawLines($r('plot'),[{label:L('本次轨迹','This attempt'),rows:r.liveExperiment.samples}],s?.timeS??null);
 }
 function render(){
  for(const element of panel.querySelectorAll('[data-cf-label]'))element.textContent=labels[element.dataset.cfLabel]?.[getLanguage()==='en'?1:0]??element.dataset.cfLabel;
  $('rules').textContent=L('起点：(400, 8 m 路面, 230)，朝 +Z；先驾驶至少18 m并越过z252，再在z252–266区内用H/E起飞。青色门位于z280，世界高度9.3–14.7 m、宽11 m，必须正向、完全离地且全车包络在门内。绿色着陆区中心(400,8,305)，半径4.5 m。首次接地垂速≤1.4 m/s、倾角≤8°；至少三轮接触实际台地、水平≤0.4 m/s、垂直≤0.35 m/s、角速度≤0.15 rad/s并保持0.5 s。75 s超时；途中车体碰撞、复位、补气、改风/故障/物理参数判失败。L为既有自动着陆；导航与挑战本身不代驾。有限供气使用当前余气，外供气成绩单独统计。风、喷口故障和其他模型参数继承当前城市并在开始时冻结；供气选择只是预览。结束、取消或失败先保存末态，再恢复开始前的设置；不恢复体态、不补气。','Start: (400, road Y=8 m, 230), facing +Z. Drive at least 18 m past z252, then use H/E to take off inside z252–266. The cyan gate at z280 spans world Y9.3–14.7 m and is 11 m wide: cross forward, fully airborne, with the whole physical envelope inside. Land at (400,8,305), radius 4.5 m. First contact: descent <=1.4 m/s, tilt <=8°. At least three wheels on the real terrace, horizontal <=0.4 m/s, vertical <=0.35 m/s and angular rate <=0.15 rad/s for 0.5 s. Timeout 75 s. Hull collision, reset, refill or altered wind/fault/model settings fail. L uses the existing landing aid; navigation and the task do not drive for you. Finite mode uses current gas; external supply has a separate record class. Wind, nozzle faults and other model settings are inherited from the city and frozen at start. Supply selection is a preview. Completion, cancellation or failure saves the terminal first, then restores pre-task settings without restoring pose or refilling.');
  const oldEvent=$('events').value;$('records').replaceChildren();for(const record of [...library.records].reverse()){const option=doc.createElement('option');option.value=record.id;option.textContent=(record.supplyMode==='bench'?'BENCH':'FINITE')+' · '+phaseText(record.status)+' · '+fmt(record.durationS)+' s · '+record.id;$('records').append(option);}if(selectedId)$('records').value=selectedId;
  const r=selected();if(r){const best=bestCityFlight(library.records,r.task,r.conditionsLabel);$('verdict').textContent=reasonText(r.reason)+(best?' · '+L('同条件个人最好 ','Same-conditions personal best ')+fmt(best.durationS)+' s':'');$('verdict').textContent+=' · '+summarizeSupply(r);$('metrics').textContent=JSON.stringify({identity:r.identity,taskId:r.taskId,conditionsLabel:r.conditionsLabel,collisionIdentity:r.collisionIdentity,supplyMode:r.supplyMode,status:r.status,reason:r.reason,summary:r.summary,liveExperimentId:r.liveExperimentId,sampling:r.sampling,exitContract:r.exitContract??null},null,2);$('events').replaceChildren();r.events.forEach((event,i)=>{const option=doc.createElement('option');option.value=i;option.textContent=fmt(event.timeS,3)+' s · '+event.type;$('events').append(option);});$('events').value=oldEvent!==''&&Number(oldEvent)<r.events.length?oldEvent:String(r.events.length-1);showEvent(Number($('events').value));}else{$('verdict').textContent=L('尚无结果；失败和取消也保留完整记录。','No results yet. Failed and cancelled attempts also retain complete records.');$('metrics').textContent='';$('events').replaceChildren();$('event').textContent='';}
  renderLearning();paintStatus();
 }
 function paintStatus(){
  if(disposed)return;paintReady();const state=runner?.getState(),active=state?.running,city=getContext()==='city',sim=getSim();const persisted=persistence.snapshot();$('persistence').hidden=!persisted.sessionOnly;$('persistence').textContent=persisted.sessionOnly?L('仅本会话 / 未保存：','Session only / unsaved: ')+persisted.message+L(' 当前完整结果与整库仍可导出；旧档未清空。',' Complete results and library remain exportable; old data was not cleared.'):'';
  panel.querySelector('[data-cf-action="protected"]').hidden=loaded.protectedRaw===null;$('supply').disabled=!!active;panel.querySelector('[data-cf-action="start"]').disabled=!!active||getSessionMode()!=='live'&&!preparedPractice;panel.querySelector('[data-cf-action="start"]').textContent=preparedPractice?L('开始这次练习','Start this practice'):labels.start[getLanguage()==='en'?1:0];panel.querySelector('[data-cf-action="cancel"]').disabled=!active;
  $('state').textContent=active?phaseText(state.phase)+' · '+fmt(state.timeS,1)+' s · '+(state.supplyMode==='bench'?'BENCH':'FINITE')+' · '+L('控制：驾驶者','Control: pilot'):message||L('导航到起点后停车，预览规则再开始。','Route to the start, stop, review the rules, then start.');
  if(preparedPractice){$('eligibility').textContent=L('独立练习已准备并暂停。原现场未改变；按“开始这次练习”继续。','Independent practice is prepared and paused. The original scene is unchanged; choose Start this practice.');}else if(!active&&city){const check=cityFlightStartCheck(sim,{task:makeCityFlightTask({supplyMode:$('supply').value})}),issues=check.issues.filter(reason=>reason!=='supply_mismatch');$('eligibility').textContent=!issues.length?L('起点条件满足；开始会应用所选供气，体态与当前剩气保持。','Start conditions met; selected supply will be applied without moving or refilling.') : issues.map(reasonText).join(' ');}else $('eligibility').textContent=city?'':reasonText('city_required');
  markers.update(city&&($('preview').checked||active||!deck.hidden),state);
  hud.hidden=!city||!deck.hidden||!!preparedPractice||(!active&&(!showResult||!runner?.result));
  if(guide)guide.mesh.visible=!!preparedPractice||!!active;
  if(!hud.hidden){
    const result=runner.result;
    let detail='';
    if(!active&&result){
      const breach=firstViolationReview(result);
      if(breach?.first){
        const measurements=breach.measurements.filter(m=>m.violated);
        detail=L('首个违规发生在 ','First breach at ')+fmt(breach.first.timeS,3)+' s';
        for(const m of measurements.slice(0,2))detail+='\n'+(getLanguage()==='en'?m.labelEn:m.label)+' '+fmt(m.actual,2)+' '+m.unit+' · '+m.operator+' '+fmt(m.threshold,2)+' '+m.unit;
      }else detail=L('可在城市地图中复盘或导出记录。','Review or export this run from the city map.');
      if(persisted.sessionOnly)detail+='\n'+L('仅本次会话有效，请导出保存。','Session only. Export to retain this run.');
      if(exitContract?.restored===false)detail+='\n'+L('原设置未能恢复，请查看详情。','Settings could not be restored. See details.');
      if(result.attemptClass==='practice')detail+='\n'+L('练习成绩不计入排名。','Practice is excluded from scores.');
    }
    const delta=lessonResult(lesson,result);
    if(delta&&!active)detail=delta+(persisted.sessionOnly?'\n'+L('仅保存在当前会话','Session only'):'');
    drawHud({state,lesson,practice:getSessionMode()==='practice',fromPlanner,telemetry:active?sim.telemetry():null,headline:reasonText(result?.reason??''),detail,gas:summarizeSupply(result)});
  }
  panel.dataset.cityFlight=JSON.stringify({running:!!active,phase:state?.phase??'ready',recordCount:library.records.length,selectedId,persistence:persisted,taskId:state?.taskId??null});
 }
 panel.addEventListener('click',event=>{const button=event.target.closest('[data-cf-action]');if(!button)return;event.stopPropagation();try{const action=button.dataset.cfAction;if(['initial-practice','review','practice','return-live','compare','review-prev','review-next','review-before','review-exact'].includes(action)){void learningAction(action);return;}if(action==='navigate'){$('preview').checked=true;onNavigate('city-challenge-start');message=L('已规划到真实车行起点；返回驾驶后沿路线前往。','Route planned to the real start; return to driving and follow it.');}else if(action==='start')start();else if(action==='cancel')cancel('pilot_cancel');else if(action==='export')download({...library,records:library.records.slice(),persistence:persistence.snapshot(),protectedRaw:loaded.protectedRaw},'roadster-city-flight-library.json');else if(action==='one'&&selected())download(selected(),selectedId+'.json');else if(action==='protected'&&loaded.protectedRaw!==null)download(loaded.protectedRaw,'roadster-city-flight-protected-raw.json',true);}catch(error){message=error.message;notify(message,'warning');}paintStatus();});
 panel.addEventListener('change',event=>{try{if(event.target===$('supply')){if(runner&&!runner.finished)throw Error('Attempt running');if(getContext()!=='city')throw Error(reasonText('city_required'));message=L('供气选择仅为本次任务预览；开始时应用，结束后恢复原设置。','Supply is a preview for this attempt; applied at start and prior settings restored on exit.');}else if(event.target===$('records')){selectedId=event.target.value;compareResult=null;render();}else if(event.target===$('events'))showEvent(Number(event.target.value));}catch(error){message=error.message;}paintStatus();});
 $('import').addEventListener('change',async event=>{try{const file=event.target.files?.[0];if(!file)return;if(file.size>12*1024*1024)throw Error('Import exceeds 12 MiB');const incoming=parseCityFlightArchive(await file.text()),merged=new Map(library.records.map(r=>[r.id,r]));for(const record of incoming.records){const old=merged.get(record.id);if(old&&contentLabel(old)!==contentLabel(record))throw Error('Record ID conflict; existing record unchanged');merged.set(record.id,record);}library={...library,records:[...merged.values()]};selectedId=incoming.records.at(-1)?.id??selectedId;save(incoming.records.map(r=>r.id));message=L('归档已合并；保存状态独立显示。','Archive merged; storage state is shown separately.');render();}catch(error){message=error.message;paintStatus();}finally{event.target.value='';}});
 prep.addEventListener('click',event=>{const button=event.target.closest('[data-cf-action]');if(!button)return;event.stopPropagation();if(button.dataset.cfAction==='start'){try{start();}catch(error){message=error.message;notify(message,'warning');paintStatus();}}else void learningAction(button.dataset.cfAction);});
 hud.querySelector('[data-cf-action="return-live"]').onclick=()=>learningAction('return-live');
 hud.querySelector('[data-cf-action="retry"]').onclick=()=>learningAction('practice',reference??runner?.result);
 rates.onchange=()=>{rates.dataset.chosen='1';};
 hud.querySelector('[data-cf-action="review"]').onclick=()=>learningAction('review',runner?.result??selected());deck.addEventListener('click',event=>{const button=event.target.closest('[data-cf-action]');if(button){event.stopPropagation();void learningAction(button.dataset.cfAction,reviewRecord??selected());}});
 const seekFromDeck=(step,index=reviewEventIndex)=>reviewAt(step,reviewRecord,index).catch(error=>{message=error.message;notify(message,'warning');paintStatus();});
 $r('step').addEventListener('input',stopReview);
 $r('events').addEventListener('change',()=>{const index=Number($r('events').value);void seekFromDeck(reviewRecord.events[index]?.step??0,index);});$r('step').addEventListener('change',()=>{void seekFromDeck(Number($r('step').value));});
 const offLanguage=onLanguageChange(()=>{render();if(reviewRecord)renderReview();});render();
 return{panel,hud,deck,prep,start,cancel,prepareInitialPractice:()=>preparePractice(null),preparePractice,reviewAt,reviewPlan,advanceReview,isPlaying:()=>playing,getReview:()=>reviewState,beforeStep(input={}){if(runner&&!runner.finished){if(runner.sim!==getSim()||getContext()!=='city'){cancel('context_change');return input;}return runner.beforeStep(input);}return input;},afterStep(t,input,dt){if(runner&&!runner.finished)runner.afterStep(t,input,dt);if(postWatch){if(postWatch.sim!==getSim()||t.simTime>postWatch.until)postWatch=null;else postWatch.monitor.update(t);}},update:paintStatus,needsFixedStep:()=>!!runner&&!runner.finished||!!postWatch,onContextChange(){if(runner&&!runner.finished)cancel('context_change');paintStatus();},getState:()=>({sessionMode:getSessionMode(),practicePrepared:!!preparedPractice,review:reviewState?{mode:reviewState.mode,step:reviewState.displayedStep,busy:reviewBusy,sourceId:reviewRecord?.id,playing,complete:!!reviewState.complete,reproduction:reviewState.reproduction?.status??null}:null,running:!!runner&&!runner.finished,recordCount:library.records.length,selectedId,persistence:persistence.snapshot(),live:runner?.getState()??null,exitContract:copy(exitContract)}),getRecords:()=>copy(library.records),dispose(){if(disposed)return;cancel('pilot_cancel');disposed=true;offLanguage();review?.cancel();guide?.dispose();markers.dispose();panel.remove();hud.remove();deck.remove();prep.remove();}};
}
