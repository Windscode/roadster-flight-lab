// A single recipe drives both fixed-step playback and interactive flight.
// Rendering, UI and wall-clock time have no effect on command timing.
import {validateAirframe,AirframeSim,analyzeAirframe,airframePreset} from './airframe-lab.js';
import {FrameSensors,sensorDefaults,validateSensors,sensingDifferences,senseColumns} from './frame-sensing.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {MODEL_BUILD_ID} from './model-build.js';

export const FRAME_HZ=120,SAMPLE_INTERVAL=6,ARCHIVE_LIMIT=12;
export const FRAME_SCHEMA='roadster-frame-experiment-1',SENSOR_FRAME_SCHEMA='roadster-frame-experiment-2';
export const frameSchema=program=>Object.hasOwn(program,'sensors')?SENSOR_FRAME_SCHEMA:FRAME_SCHEMA;
export const FRAME_LIMITS=Object.freeze({maxDurationS:30,maxTravelM:60,maxAngularRate:150});
const finite=Number.isFinite;
const valid=(p,field)=>{if(!p)throw RangeError('Invalid flight input / '+field);};
const inRange=(n,lo,hi)=>finite(n)&&n>=lo&&n<=hi;
export function defaultProgram(){
  return {mode:'bench',durationS:6,control:'hold',target:{x:0,y:0,z:0,rollDeg:0},loss:null,valves:{}};
}
export function validateProgram(source,design){
  valid(source&&typeof source==='object','program');
  const {mode,durationS,control,target,loss,valves}=source;
  valid(mode==='bench'||mode==='finite','supply');
  valid(inRange(durationS,1,FRAME_LIMITS.maxDurationS)&&Number.isInteger(durationS*10),'duration');
  valid(control==='hold'||control==='direct','control');
  valid(target&&['x','y','z'].every(k=>inRange(target[k],-5,5))&&inRange(target.rollDeg,-45,45),'target');
  const ids=new Set(design.nozzles.map(n=>n.id));
  valid(loss===null||loss&&ids.has(loss.id)&&inRange(loss.scale,0,1)&&
    Number.isInteger(loss.atStep)&&loss.atStep>=0&&loss.atStep<Math.round(durationS*FRAME_HZ),'loss');
  valid(valves&&typeof valves==='object'&&!Array.isArray(valves)&&
    Object.entries(valves).every(([id,v])=>ids.has(id)&&inRange(v,0,1)),'valves');
  const {x,y,z,rollDeg}=target;
  const extras=Object.hasOwn(source,'sensors')?{sensors:validateSensors(source.sensors,design,control)}:{};
  return {mode,durationS,control,target:{x,y,z,rollDeg},...extras,
    loss:loss&&{id:loss.id,atStep:loss.atStep,scale:loss.scale},
    valves:Object.fromEntries(design.nozzles.filter(n=>Object.hasOwn(valves,n.id)).map(n=>[n.id,valves[n.id]]))};
}
export function validateRecipe(recipe){
  const design=validateAirframe(recipe.design);
  return {design,program:validateProgram(recipe.program,design)};
}
export function copyProgram(from,design){
  const program=structuredClone(from);
  const ids=new Set(design.nozzles.map(n=>n.id));
  if(!ids.has(program.loss?.id))program.loss=null;
  if(program.sensors&&!ids.has(program.sensors.mountId)&&!design.payloads.some(p=>p.id===program.sensors.mountId))
    program.sensors.mountId='core';
  for(const key of Object.keys(program.valves))if(!ids.has(key))delete program.valves[key];
  return validateProgram(program,design);
}

// Demonstrations are independent recipes. Never overwrite the player's
// draft to run a pair. Both members have exactly one changed input.
export function sensorStudy(kind,recipe=null){
  valid(['feedback','drift','arm','current'].includes(kind),'sensor study');
  const a=kind==='current'?validateRecipe(recipe):
    {design:airframePreset(),program:{...defaultProgram(),sensors:sensorDefaults()}};
  valid(a.program.control==='hold'&&a.program.sensors,'paired feedback');
  const s=a.program.sensors;
  if(kind==='feedback'){
    a.program.target={x:1,y:.8,z:-.5,rollDeg:10};
    Object.assign(s,{mountId:'load-2',delaySteps:9,blackout:{startStep:120,durationSteps:96}});
  }
  if(kind==='drift')Object.assign(s,{source:'truth',noise:'rough'});
  else if(kind==='arm'){
    a.program.target.rollDeg=10;
    Object.assign(s,{mountId:'load-2',armMode:'zero',noise:'exact',delaySteps:0});
  }else s.source='optical';
  const b=structuredClone(a);
  if(kind==='drift')b.program.sensors.blackout={startStep:240,durationSteps:480};
  else if(kind==='arm')b.program.sensors.armMode='body';
  else b.program.sensors.source='fusion';
  return [a,b];
}

// A trim demand is calibrated on a healthy, charged fixture. Failures,
// including one at t=0, are applied to actual capacity by the solver.
export function nominalValves({design,program}){
  const {trim,capacityN}=analyzeAirframe(design,{mode:program.mode});
  if(!trim.feasible)return null;
  return Object.fromEntries(design.nozzles.map(({id},i)=>[id,capacityN[i]>0?
    Math.max(0,Math.min(1,trim.forcesN[i]/capacityN[i])):0]));
}

// Only active inputs count for protocol matching. A nozzle name is part of
// the command for direct valves or failure, even if other components change.
export function programDifferences(a,b){
  const x=a.program,y=b.program;
  const diff=['mode','control','durationS','loss'].filter(k=>JSON.stringify(x[k])!==JSON.stringify(y[k]));
  if(x.control===y.control){
    if(x.control==='hold'&&JSON.stringify(x.target)!==JSON.stringify(y.target))diff.push('target');
    if(x.control==='direct'){
      const active=p=>JSON.stringify(Object.entries(p.valves).filter(([,v])=>v>0).sort(([i],[j])=>i<j?-1:i>j?1:0));
      if(active(x)!==active(y))diff.push('valves');
    }
  }
  for(const k of ['initialPressureBar','gasModel'])if(a.design[k]!==b.design[k])diff.push(k);
  return diff.concat(sensingDifferences(a,b));
}
const length=o=>Math.hypot(o.x,o.y,o.z);
function observe(t){
  // Keep samples detached from mutable input, actuator and target objects.
  return structuredClone(t);
}
export class FrameTrial{
  constructor(recipe){
    this.recipe=validateRecipe(recipe);
    const {design,program:p}=this.recipe;
    this.sim=new AirframeSim(design,{mode:p.mode});
    this.totalSteps=Math.round(p.durationS*FRAME_HZ);
    this.input=p.control==='direct'?{valves:{...p.valves}}:{};
    if(p.control==='hold'){
      const {x,y,z,rollDeg}=p.target,a=rollDeg*Math.PI/360;
      this.sim.setTarget({position:{x,y,z},quaternion:{x:0,y:0,z:Math.sin(a),w:Math.cos(a)}});
    }
    if(p.loss?.atStep===0)this.sim.setFault({id:p.loss.id,scale:p.loss.scale});
    this.current=this.sim.telemetry(this.input);
    if(p.sensors)this.sensors=new FrameSensors(this.recipe,this.current);
    this.samples=[observe(this.current)];
    this.reason=null;
    this.summary={peakPositionErrorM:0,peakAttitudeErrorDeg:0,peakRateRadS:0,firstLimitedStep:null,
      firstPowerLossStep:null,firstPressureLossStep:null,positionRmsM:0,attitudeRmsDeg:0};
    this.p2=0;this.a2=0;
  }
  advance(){
    if(this.reason)return this.current;
    const {loss}=this.recipe.program,step=this.current.step;
    if(step>0&&loss?.atStep===step)this.sim.setFault({id:loss.id,scale:loss.scale});
    // The observation at step k is available for k -> k+1. It cannot
    // change the pulse that produced it.
    const input=this.sensors?this.sensors.input(this.input):this.input;
    const t=this.current=this.sim.advanceFixed(input);
    const r=this.summary,w=length(t.angularVelocity);
    const distance=length(t.position);
    if(t.step!==step+1||![distance,w,t.positionErrorM,t.attitudeErrorDeg,t.gasKg,t.energyWh,t.pressureBar].every(finite))
      throw Error('Invalid solver state at step '+(step+1));
    this.sensors?.observe(t);
    r.peakPositionErrorM=Math.max(r.peakPositionErrorM,t.positionErrorM);
    r.peakAttitudeErrorDeg=Math.max(r.peakAttitudeErrorDeg,t.attitudeErrorDeg);
    r.peakRateRadS=Math.max(r.peakRateRadS,w);
    if(t.status==='limited')r.firstLimitedStep??=t.step;
    if(!t.powered)r.firstPowerLossStep??=t.step;
    if(t.pressureFactor<=0)r.firstPressureLossStep??=t.step;
    this.p2+=t.positionErrorM**2;this.a2+=t.attitudeErrorDeg**2;
    r.positionRmsM=Math.sqrt(this.p2/t.step);
    r.attitudeRmsDeg=Math.sqrt(this.a2/t.step);
    // Stop *observing* outside the test region. Never move the craft back
    // into it or clip its angular velocity to continue the demonstration.
    if(distance>FRAME_LIMITS.maxTravelM)this.reason='out-of-range';
    else if(w>FRAME_LIMITS.maxAngularRate)this.reason='rate-limit';
    else if(t.step>=this.totalSteps)this.reason='duration';
    if(t.step%SAMPLE_INTERVAL===0||this.reason)this.samples.push(observe(t));
    return t;
  }
  finish(){
    if(!this.reason)this.reason='stopped';
    const t=this.current;
    if(this.samples.at(-1).step!==t.step)this.samples.push(observe(t));
    const extras=this.sensors?{sensorLog:this.sensors.log}:{};
    if(this.sensors)this.summary.sensing=this.sensors.summary();
    return {schema:frameSchema(this.recipe.program),modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,
      ...structuredClone(this.recipe),fixedHz:FRAME_HZ,sampleIntervalSteps:SAMPLE_INTERVAL,reason:this.reason,
      summary:{...this.summary,steps:t.step,durationS:t.simTime,finalPositionErrorM:t.positionErrorM,
        finalAttitudeErrorDeg:t.attitudeErrorDeg,onboardKg:t.onboardGasConsumedKg,externalKg:t.externalGasSuppliedKg,
        electricityWh:this.samples[0].energyWh-t.energyWh},samples:this.samples,...extras};
  }
}
export function runTrial(recipe,steps=Infinity){
  const trial=new FrameTrial(recipe);
  while(!trial.reason&&trial.current.step<steps)trial.advance();
  return trial.finish();
}

// An imported experiment is always solved again. The original file is never
// silently relabelled, and no stored telemetry is used to drive animation.
export function recomputeFrame(archive){
  valid(archive?.program&&archive.schema===frameSchema(archive.program),'schema');
  valid(archive.fixedHz===FRAME_HZ&&archive.sampleIntervalSteps===SAMPLE_INTERVAL,'rates');
  valid(typeof archive.modelBuildId==='string'&&typeof archive.modelVersion==='string','build');
  const {steps}=archive.summary??{};
  valid(Number.isInteger(steps)&&steps>0&&steps<=FRAME_LIMITS.maxDurationS*FRAME_HZ,'steps');
  valid(Array.isArray(archive.samples)&&archive.samples.length===1+Math.ceil(steps/SAMPLE_INTERVAL),'samples');
  const recipe=validateRecipe(archive);
  if(recipe.program.sensors){
    valid(Array.isArray(archive.sensorLog?.imu)&&archive.sensorLog.imu.length===steps&&Array.isArray(archive.sensorLog.optical)&&
      archive.sensorLog.optical.length<=Math.floor(steps/SAMPLE_INTERVAL)&&archive.summary.sensing,'sensor log');
  }else valid(!Object.hasOwn(archive,'sensorLog'),'unexpected sensor log');
  valid(steps<=Math.round(recipe.program.durationS*FRAME_HZ),'duration');
  const result=runTrial(recipe,archive.reason==='stopped'?steps:Infinity);
  const verdict=compareFrame(archive,result);
  return {result,verdict};
}
export function compareFrame(a,b){
  if(a.modelBuildId!==b.modelBuildId||a.modelVersion!==b.modelVersion)return {status:'different-model'};
  let count=0,maxAbs=0,difference=null;
  const visit=(x,y,path)=>{
    if(difference)return;
    if(finite(x)&&finite(y)){
      count++;
      const delta=Math.abs(x-y);
      maxAbs=Math.max(maxAbs,delta);
      if(delta>1e-8+1e-10*Math.max(Math.abs(x),Math.abs(y)))difference=path;
    }else if(x&&y&&typeof x==='object'&&typeof y==='object'&&Array.isArray(x)===Array.isArray(y)){
      for(const k of new Set([...Object.keys(x),...Object.keys(y)])){
        if(!Object.hasOwn(x,k)||!Object.hasOwn(y,k)){difference=path+'.'+k;return;}
        visit(x[k],y[k],path+'.'+k);
      }
    }else if(x!==y)difference=path;
  };
  for(const k of ['reason','summary','samples','sensorLog'])visit(a[k],b[k],k);
  return {status:difference?'diverged':'matched',scalars:count,maxAbsoluteError:maxAbs,firstDifference:difference};
}
export function sampleIndex(record,step){
  const rows=record.samples;
  if(step>=rows.at(-1).step)return rows.length-1;
  const i=Math.max(0,Math.floor(step/SAMPLE_INTERVAL));
  return step-rows[i].step<rows[i+1].step-step?i:i+1;
}

const csvColumns=['step','simTime','position.x','position.y','position.z','velocity.x','velocity.y','velocity.z',
  'quaternion.x','quaternion.y','quaternion.z','quaternion.w','angularVelocity.x','angularVelocity.y','angularVelocity.z',
  'centerOfMass.x','centerOfMass.y','centerOfMass.z','positionErrorM','attitudeErrorDeg','massKg','gasKg',
  'onboardGasConsumedKg','externalGasSuppliedKg','pressureBar','gasTemperatureK','massFlowKgS','energyWh',
  'pressureFactor','deliveredImpulseNs','spinExhaustRatio','forceResidualN','torqueResidualNm','status'];
export function frameCsv(record){
  const columns=record.program.sensors?csvColumns.concat(senseColumns):csvColumns;
  const fields=columns.map(c=>c.split('.'));
  const wrenches=['desiredWrench','commandWrench','achievedWrench'];
  const axes=['Fx_N','Fy_N','Fz_N','Tx_Nm','Ty_Nm','Tz_Nm'];
  const keys=['forceN','commandN','maxN','nextMaxN','valveEndN','health'];
  const lines=[[...columns,...wrenches.flatMap(k=>axes.map(a=>k+'.'+a)),
    ...record.design.nozzles.flatMap(n=>keys.map(k=>'jet.'+n.id+'.'+k))].join(',')];
  for(const t of record.samples){
    lines.push([...fields.map(path=>path.reduce((val,k)=>val?.[k],t)),
      ...wrenches.flatMap(w=>axes.map((_,i)=>t[w]?.[i])),
      ...t.nozzles.flatMap(n=>keys.map(k=>n[k]))].join(','));
  }
  return lines.join('\r\n')+'\r\n';
}
