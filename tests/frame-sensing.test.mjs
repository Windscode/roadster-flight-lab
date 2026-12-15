import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import {DEFAULT_PARAMS,PHYSICS_HZ} from '../dist/physics.js';
import {AirframeSim,airframePreset} from '../dist/airframe-lab.js';
import {RigSensors,DelayedObserver,OPTICAL_STRIDE,estimateErrors} from '../dist/airframe-observer.js';
import {FrameProject} from '../dist/frame-project.js';
import {sensorDefaults,sensorCsv,replayMeasurements} from '../dist/frame-sensing.js';
import {designFile,RECIPE_SCHEMA,SENSOR_RECIPE_SCHEMA} from '../dist/frame-files.js';
import {FRAME_SCHEMA,SENSOR_FRAME_SCHEMA,FRAME_HZ,FrameTrial,runTrial,sensorStudy,frameCsv,validateRecipe,
  recomputeFrame,programDifferences,nominalValves,defaultProgram} from '../dist/frame-protocol.js';

const copy=structuredClone,dt=1/FRAME_HZ,g=DEFAULT_PARAMS.gravity;
const close=(a,b,tol=2e-12)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
const v=(x=0,y=0,z=0)=>({x,y,z});
const q=(a=0)=>({x:0,y:0,z:Math.sin(a/2),w:Math.cos(a/2)});
const pose=(step=0)=>({step,position:v(),velocity:v(),quaternion:q(),angularVelocity:v()});
const still=[0,0,0,0,g,0];
const noRig=({sensing,...t})=>t;
const exact={...sensorDefaults(),noise:'exact',delaySteps:0};
assert.equal(PHYSICS_HZ,FRAME_HZ);
assert.equal(FRAME_HZ/OPTICAL_STRIDE,20);

function contracts(){
  const project=new FrameProject(),initial=copy(project.current);
  assert.equal(designFile(initial).schema,RECIPE_SCHEMA);
  assert.equal(Object.hasOwn(initial.program,'sensors'),false);
  project.setField('sense-source','fusion');
  project.setField('sense-mount','load-2');
  project.setField('sense-delay','9');
  project.setField('sense-gap','on');
  project.setField('sense-length',.8);
  const file=designFile(project.current);
  assert.equal(file.schema,SENSOR_RECIPE_SCHEMA);
  assert.deepEqual(file.program.sensors,sensorStudy('feedback')[1].program.sensors);
  project.select('load-2');project.remove();
  assert.equal(project.current.program.sensors.mountId,'core');
  project.undo();
  assert.equal(project.current.program.sensors.mountId,'load-2');
  project.undo(true);
  assert.equal(project.current.program.sensors.mountId,'core');
  project.replace(file);
  const alternate=copy(file);
  alternate.design.payloads.find(n=>n.id==='load-2').position.x+=.1;
  assert.ok(programDifferences(file,alternate).includes('mountId'));
  const [x,y]=sensorStudy('current',project.current);
  assert.deepEqual(programDifferences(x,y),['source']);
  assert.deepEqual(file.program,y.program);
  project.setField('control','direct');
  assert.equal(project.current.program.sensors.source,'truth');
  assert.throws(()=>sensorStudy('current',project.current));
  project.setField('sense-source','off');
  assert.equal(designFile(project.current).schema,RECIPE_SCHEMA);
  for(const change of [{mountId:'uninstalled'},{noise:'toString'},{source:'oracle'},{extra:1},{armMode:'disabled'},
    {delaySteps:61},{delaySteps:1.5},{responseMs:0},{seed:0},{seed:NaN},{blackout:{startStep:0,durationSteps:0}},
    {blackout:{startStep:-1,durationSteps:120}}]){
    const r=copy(file);
    Object.assign(r.program.sensors,change);
    assert.throws(()=>validateRecipe(r),RangeError);
  }
  const invalid=copy(file);invalid.program.control='direct';
  assert.throws(()=>validateRecipe(invalid),/feedback/);
  const sim=new AirframeSim(initial.design);
  const {step,...feedback}=pose();
  for(const k of Object.keys(feedback)){
    const partial=copy(feedback);delete partial[k];
    assert.throws(()=>sim.advanceFixed({feedback:partial}),RangeError);
  }
  assert.throws(()=>sim.advanceFixed({feedback,valves:{}}),/mixed/);
  // A single observed state must lead to identical *commands* from
  // different underlying poses if the known mass and actuators agree.
  const other=new AirframeSim(initial.design,{initial:{position:v(1,1,1),quaternion:q(.1),
    velocity:v(.1,-1),angularVelocity:v(0,0,.5)}});
  const a=sim.advanceFixed({feedback}),b=other.advanceFixed({feedback});
  assert.deepEqual(a.desiredWrench,b.desiredWrench);
  assert.deepEqual(a.commandWrench,b.commandWrench);
  assert.notDeepEqual(a.position,b.position);
}

function sensorKinematics(){
  const drop=new RigSensors(v(),exact,pose());
  assert.deepEqual(drop.sample({...pose(1),velocity:v(0,-g*dt)}).imu,[0,0,0,0,0,0]);
  assert.deepEqual(new RigSensors(v(),exact,pose()).sample(pose(1)).imu,still);
  // Independent planar kinematics for an accelerating turn. The sensor
  // reports midpoint-equivalent specific force over each entire tick.
  const radius=1.55,alpha=5;
  const rig=new RigSensors(v(radius),exact,pose());
  let worstForce=0,worstRate=0;
  for(let step=1;step<=120;step++){
    const t=step*dt,u=t-dt,a=.5*alpha*t*t,b=.5*alpha*u*u,m=(a+b)/2;
    const {imu,fix}=rig.sample({...pose(step),quaternion:q(a),angularVelocity:v(0,0,alpha*t)});
    const ax=-radius*alpha*(t*Math.sin(a)-u*Math.sin(b))/dt;
    const ay=radius*alpha*(t*Math.cos(a)-u*Math.cos(b))/dt+g;
    const x=ax*Math.cos(m)+ay*Math.sin(m),y=-ax*Math.sin(m)+ay*Math.cos(m);
    worstForce=Math.max(worstForce,Math.hypot(imu[3]-x,imu[4]-y,imu[5]));
    worstRate=Math.max(worstRate,Math.hypot(imu[0],imu[1],imu[2]-alpha*(t+u)/2));
    if(fix){close(fix[2],radius*Math.cos(a));close(fix[3],radius*Math.sin(a));}
  }
  assert.ok(worstForce<1e-10&&worstRate<1e-11);
  const minus=pose();minus.quaternion.w=-1;
  close(estimateErrors(minus,pose()).angleDeg,0);
  // At rest all ideal channels are unchanging. A sign reversal in the
  // gravity subtraction or reconstruction must fail one of these checks.
  const hover=new DelayedObserver(v(radius),exact);
  for(let step=1;step<=120;step++){
    const s=hover.advance({step,imu:still,fix:null});
    assert.deepEqual(s.fusion.position,v());assert.deepEqual(s.fusion.velocity,v());
  }
  return {radiusM:radius,alphaRadS2:alpha,maxForceErrorMps2:worstForce,maxRateErrorRadS:worstRate};
}

function samplingAndGains(){
  const rig=new RigSensors(v(),{...exact,delaySteps:9,blackout:{startStep:12,durationSteps:12}},pose());
  const arrived=[];
  for(let step=1;step<=36;step++){
    const {fix}=rig.sample(pose(step));if(fix)arrived.push(fix.slice(0,2));
  }
  assert.deepEqual(arrived,[[6,15],[24,33]]);
  assert.equal(rig.dropped,2);
  assert.deepEqual(rig.queue.map(f=>f.slice(0,2)),[[30,39],[36,45]]);
  const obs=new DelayedObserver(v(),exact);
  const issue=(step,fix=null)=>obs.advance({step,imu:still,fix});
  const fix=(s,y,angle=0)=>[s,s,0,y,0,0,0,Math.sin(angle/2),Math.cos(angle/2)];
  for(let i=1;i<6;i++)issue(i);
  assert.throws(()=>issue(6,fix(12,1)),/optical/);
  assert.throws(()=>issue(6,fix(6,1).fill(0,5)),/optical/);
  const T=.05,rho=Math.exp(-T*1000/exact.responseMs);
  const initial=issue(6,fix(6,1,.2));
  close(initial.fusion.position.y,1-rho*rho);
  close(initial.fusion.velocity.y,(1-rho)**2/T);
  close(initial.fusion.quaternion.z,Math.sin(.1*(1-rho)));
  close(initial.optical.velocity.y,1/T);
  close(initial.optical.angularVelocity.z,.2/T);
  assert.throws(()=>issue(7,fix(6,1)),/optical/);
  assert.throws(()=>issue(8),/IMU/);
  for(let i=7;i<24;i++)issue(i);
  const later=issue(24,fix(24,1.15,.5));
  close(later.optical.velocity.y,1);close(later.optical.angularVelocity.z,2);
  const spinning=new DelayedObserver(v(),exact);
  for(let step=1;step<=6;step++){
    const angle=step*dt*70;
    const s=spinning.advance({step,imu:[0,0,70,0,0,0],fix:step===6?fix(step,0,angle):null});
    if(step<6)assert.equal(s.spinRisk,0);
    else {assert.equal(s.spinRisk,1);assert.ok(s.optical.angularVelocity.z<0);close(s.fusion.angularVelocity.z,70);}
  }
}

// The online estimate at k must equal a solver with zero nominal latency
// that processed exactly the packets already delivered by k, in exposure
// order. This also checks the shortest and longest ring-buffer lifetimes.
function retrodiction(){
  let checked=0;
  for(const delay of [0,1,6,9,17,60]){
    const [recipe]=sensorStudy('feedback');
    const c=recipe.program.sensors;
    c.delaySteps=delay;c.blackout={startStep:12,durationSteps:12};
    const record=runTrial(recipe,88);
    const {sensorLog:{imu,optical,armM}}=record;
    const outputs=[];
    replayMeasurements(record,(k,s)=>{outputs[k]=s;});
    for(const end of [5,6+delay,23+delay,24+delay,88]){
      const instant=new DelayedObserver(armM,{...c,delaySteps:0});
      const available=optical.filter(f=>f[1]<=end);
      for(let step=1;step<=end;step++){
        const packet=available.find(f=>f[0]===step);
        const fix=packet?[step,step,...packet.slice(2)]:null;
        instant.advance({step,imu:imu[step-1],fix});
      }
      assert.deepEqual(outputs[end],instant.read());
      checked++;
    }
  }
  // The first optical fix arrives at step 15. Even though its noise is
  // different, the plant state must agree through step 15 inclusive.
  const [x]=sensorStudy('feedback'),y=copy(x);y.program.sensors.seed=19;
  const a=new FrameTrial(x),b=new FrameTrial(y);
  for(let i=1;i<=15;i++)assert.deepEqual(noRig(a.advance()),noRig(b.advance()));
  assert.notDeepEqual(a.current.sensing.optical,b.current.sensing.optical);
  assert.notDeepEqual(a.advance().desiredWrench,b.advance().desiredWrench);
  assert.notDeepEqual(a.current.position,b.current.position);
  return {matchedPrefixes:checked,firstFixStep:15,firstDifferentDemandStep:16};
}

function retainedDraws(){
  const recipe=sensorStudy('feedback')[1];
  recipe.program.sensors.source='truth';
  const continuous=copy(recipe);
  continuous.program.sensors.blackout=null;
  const off=runTrial(recipe),on=runTrial(continuous);
  const partial=on.sensorLog.optical.filter(([k])=>k<120||k>=216);
  assert.deepEqual(off.sensorLog.imu,on.sensorLog.imu);
  assert.deepEqual(off.sensorLog.optical,partial);
  for(const row of off.sensorLog.imu)assert.ok(row.every(x=>x===Math.fround(x)));
  for(const row of off.sensorLog.optical){
    assert.ok(row.slice(2,5).every(x=>x===Math.fround(x)));
    close(Math.hypot(...row.slice(5)),1);
  }
  // After a gap, a saved observer output from just before reacquisition
  // must agree with the same run stopped there, without future fixes.
  const cut=runTrial(recipe,222);
  assert.deepEqual(cut.samples,off.samples.slice(0,cut.samples.length));
  assert.equal(off.sensorLog.optical.find(([k])=>k>=216)[1],225);
}

function legacy(){
  for(const mode of ['bench','finite'])for(const control of ['hold','direct']){
    const recipe={design:airframePreset('hex'),program:{...defaultProgram(),durationS:2,mode,control}};
    recipe.program.loss={id:recipe.design.nozzles[0].id,atStep:87,scale:.5};
    if(control==='direct')recipe.program.valves=nominalValves(recipe);
    const plain=runTrial(recipe);
    assert.equal(plain.schema,FRAME_SCHEMA);
    assert.equal(Object.hasOwn(plain,'sensorLog'),false);
    assert.equal(frameCsv(plain).includes('sensing.'),false);
    assert.equal(recomputeFrame(plain).verdict.status,'matched');
    recipe.program.sensors={...sensorDefaults(),mountId:recipe.design.nozzles[0].id,source:'truth'};
    const monitor=runTrial(recipe);
    assert.equal(monitor.schema,SENSOR_FRAME_SCHEMA);
    assert.deepEqual(monitor.samples.map(noRig),plain.samples);
    assert.deepEqual(noRig(monitor.summary),plain.summary);
    assert.equal(recomputeFrame(monitor).verdict.status,'matched');
    assert.equal(sensorCsv(monitor).includes(','+control+',truth,body,'),true);
    if(mode==='finite')assert.ok(monitor.samples.at(-1).gasKg<monitor.samples[0].gasKg);
  }
}

function replayAndFormats(){
  const recipe=sensorStudy('feedback')[1],trial=new FrameTrial(recipe);
  const states=[trial.current];
  while(trial.current.step<337)states.push(trial.advance());
  const record=JSON.parse(JSON.stringify(trial.finish()));
  const {summary,sensorLog,program,design}=record;
  assert.equal(record.reason,'stopped');
  assert.equal(record.samples.at(-1).step,337);
  assert.equal(summary.steps,337);assert.equal(sensorLog.imu.length,337);
  assert.equal(recomputeFrame(record).verdict.status,'matched');
  assert.equal(recomputeFrame({...record,modelBuildId:'other'}).verdict.status,'different-model');
  const tamper=copy(record);tamper.sensorLog.imu[0][0]+=1;
  const verdict=recomputeFrame(tamper).verdict;
  assert.equal(verdict.status,'diverged');assert.equal(verdict.firstDifference,'sensorLog.imu.0.0');
  const missing=copy(record);missing.sensorLog.optical.shift();
  assert.throws(()=>replayMeasurements(missing,()=>{}),/schedule/);
  assert.equal(recomputeFrame(missing).verdict.status,'diverged');
  const forged=copy(record);forged.sensorLog.imu[3]=[0,0,0,0,null,0];
  assert.throws(()=>replayMeasurements(forged,()=>{}),/IMU/);
  assert.throws(()=>recomputeFrame({...record,schema:FRAME_SCHEMA}),RangeError);
  assert.throws(()=>recomputeFrame({...record,sensorLog:null}),RangeError);
  // No saved motion, scores, truth, target history or state from the
  // controller is needed to reconstruct all observer outputs.
  let count=0;
  replayMeasurements({sensorLog,program,design,summary:{steps:337}},(k,s)=>{
    const {errors,armM,mountId,...observed}=states[k].sensing;
    assert.deepEqual(observed,s);count++;
  });
  assert.equal(count,338);
  for(const channel of ['fusion','optical']){
    const scores=summary.sensing[channel];
    for(const key of ['positionM','velocityMps','angleDeg','rateRadS']){
      const series=states.slice(1).map(t=>t.sensing.errors[channel][key]);
      const rms=Math.hypot(...series)/Math.sqrt(series.length);
      close(scores.rms[key],rms);
      close(scores.peak[key],Math.max(...series));
    }
  }
  const csv=text=>text.trim().split('\r\n').map(s=>s.split(','));
  const [poses,...saved]=csv(frameCsv(record)),[labels,...raw]=csv(sensorCsv(record));
  assert.equal(poses.includes('sensing.errors.fusion.angleDeg'),true);
  assert.ok(saved.every(row=>row.length===poses.length));
  assert.ok(raw.every(row=>row.length===labels.length));
  assert.equal(saved.length,record.samples.length);
  assert.equal(raw.length,337);
  const at=labels.indexOf('captureStep');
  for(let i=0;i<raw.length;i++){
    assert.equal(Number(raw[i][0]),i+1);
    assert.deepEqual(raw[i].slice(2,8).map(Number),sensorLog.imu[i]);
    const packet=sensorLog.optical.find(f=>f[1]===i+1);
    const columns=raw[i].slice(at,at+9);
    if(packet)assert.deepEqual(columns.map(Number),packet);
    else assert.ok(columns.every(x=>x===''));
  }
  return {steps:summary.steps,observerOutputs:count,matchedPackets:sensorLog.optical.length,
    csvRows:saved.length,firstDivergentScalar:verdict.firstDifference};
}

function studies(){
  const experiments={};
  for(const [kind,field] of Object.entries({feedback:'source',arm:'armMode',drift:'blackout'})){
    const recipes=sensorStudy(kind);
    const [a,b]=recipes.map(r=>runTrial(r));
    assert.deepEqual(programDifferences(a,b),[field]);
    assert.deepEqual(a.design,b.design);
    const {program}=a;
    const config=copy(program);config.sensors[field]=b.program.sensors[field];
    assert.deepEqual(config,b.program);
    for(const r of [a,b]){
      assert.equal(r.reason,'duration');assert.equal(r.summary.steps,720);
      const s=r.summary.sensing;
      assert.equal(s.fixes+s.dropped+s.inTransit,120);
      assert.equal(s.spinRisk,0);
    }
    if(kind==='feedback'){
      assert.ok(a.summary.positionRmsM>2&&b.summary.positionRmsM<.5);
      assert.equal(b.summary.sensing.fixes,102);
      assert.equal(b.summary.sensing.dropped,16);
      assert.equal(b.summary.sensing.inTransit,2);
      assert.equal(b.summary.sensing.maxAgeSteps,110);
      assert.ok(a.summary.externalKg>b.summary.externalKg);
    }else if(kind==='arm'){
      const expected=2*1.55*Math.sin(5*Math.PI/180);
      close(a.summary.finalPositionErrorM,expected,5e-5);
      assert.ok(b.summary.finalPositionErrorM<1e-5);
    }else{
      assert.deepEqual(a.samples.map(noRig),b.samples.map(noRig));
      assert.deepEqual(a.sensorLog.imu,b.sensorLog.imu);
      assert.deepEqual(a.sensorLog.optical.filter(f=>f[0]<240),b.sensorLog.optical);
      assert.ok(b.summary.sensing.fusion.rms.positionM>1);
      assert.ok(a.summary.sensing.fusion.rms.positionM<.1&&b.summary.sensing.optical.rms.positionM<.1);
      assert.equal(b.summary.sensing.dropped,80);
      assert.equal(b.summary.sensing.inTransit,1);
      assert.equal(b.summary.sensing.maxAgeSteps,486);
    }
    const measures=({summary:t,program:p})=>({[field]:p.sensors[field],
      trackingRmsM:t.positionRmsM,finalErrorM:t.finalPositionErrorM,externalKg:t.externalKg,
      heldRmsM:t.sensing.optical.rms.positionM,fusedRmsM:t.sensing.fusion.rms.positionM,
      fusedPeakM:t.sensing.fusion.peak.positionM,maxAgeSteps:t.sensing.maxAgeSteps,
      received:t.sensing.fixes,dropped:t.sensing.dropped,inTransit:t.sensing.inTransit});
    experiments[kind]={aProgram:program,a:measures(a),b:measures(b)};
  }
  return experiments;
}

function sweep(){
  const seeds=Array.from({length:24},(_,i)=>2718+i*7919);
  const range=raw=>{
    const x=raw.slice().sort((a,b)=>a-b);
    return {min:x[0],median:(x[11]+x[12])/2,max:x[23]};
  };
  const optical=[],fusion=[],lostHeld=[],lostFused=[];
  let feedbackWins=0,heldWins=0;
  for(const seed of seeds){
    const feedback=sensorStudy('feedback'),drift=sensorStudy('drift')[1];
    const [a,b,d]=[...feedback,drift].map(r=>{
      r.program.sensors.seed=seed;
      const result=runTrial(r);assert.equal(result.reason,'duration');
      return result.summary;
    });
    optical.push(a.positionRmsM);fusion.push(b.positionRmsM);
    lostHeld.push(d.sensing.optical.rms.positionM);lostFused.push(d.sensing.fusion.rms.positionM);
    if(b.positionRmsM<a.positionRmsM)feedbackWins++;
    if(d.sensing.optical.rms.positionM<d.sensing.fusion.rms.positionM)heldWins++;
  }
  return {seeds,feedbackTrackingRmsM:{optical:range(optical),fusion:range(fusion),fusionLower:feedbackWins},
    driftObservationRmsM:{optical:range(lostHeld),fusion:range(lostFused),opticalLower:heldWins}};
}

contracts();samplingAndGains();retainedDraws();legacy();
const report={modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,layout:'balanced',hz:FRAME_HZ,
  kinematics:sensorKinematics(),causality:retrodiction(),replay:replayAndFormats(),studies:studies()};
if(process.argv.includes('--sweep'))report.sweep=sweep();
const out='qa/release-'+REPORT_VERSION;
mkdirSync(out,{recursive:true});
writeFileSync(out+'/frame-sensing.json',JSON.stringify(report,null,2)+'\n');
console.log('PASS sensor kinematics, delivered-only feedback, saved packet replay, legacy and paired studies',report.sweep??'');
