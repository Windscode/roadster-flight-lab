// Optional instrumentation for the airframe rig. Truth is used by the
// sensor simulator and scorer, never by the delayed observer.
import {PHYSICS_HZ as hz} from './physics.js';
import {RigSensors,DelayedObserver,SENSOR_NOISE,OPTICAL_STRIDE,estimateErrors,lostExposure} from './airframe-observer.js';

const requireValue=(ok,name)=>{if(!ok)throw RangeError('Invalid frame sensor '+name);};
const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const fields=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));

export function sensorDefaults(){
  return {source:'fusion',mountId:'core',armMode:'body',noise:'lab',delaySteps:18,seed:2718,responseMs:250,blackout:null};
}
export function sensorPoint(design,id){
  if(id==='core')return {x:0,y:0,z:0};
  const part=[...design.payloads,...design.nozzles].find(p=>p.id===id);
  requireValue(part,'mount');
  return {...part.position};
}
export function validateSensors(config,design,control){
  requireValue(fields(config,Object.keys(sensorDefaults())),'fields');
  const {source,mountId,armMode,noise,delaySteps,seed,responseMs,blackout}=config;
  requireValue(['truth','optical','fusion'].includes(source)&&(control==='hold'||source==='truth'),'feedback');
  sensorPoint(design,mountId);
  requireValue(armMode==='body'||armMode==='zero','arm correction');
  requireValue(typeof noise==='string'&&Object.hasOwn(SENSOR_NOISE,noise),'noise');
  requireValue(integer(delaySteps,0,hz/2)&&integer(seed,1,999999)&&integer(responseMs,50,2000),'settings');
  requireValue(blackout===null||fields(blackout,['startStep','durationSteps'])&&
    integer(blackout.startStep,0,30*hz)&&integer(blackout.durationSteps,1,30*hz),'blackout');
  return {source,mountId,armMode,noise,delaySteps,seed,responseMs,
    blackout:blackout&&{startStep:blackout.startStep,durationSteps:blackout.durationSteps}};
}
export function sensingDifferences(a,b){
  const x=a.program.sensors,y=b.program.sensors;
  if(!x||!y)return x===y?[]:['sensors'];
  const diff=['source','mountId','armMode','noise','delaySteps','seed','responseMs','blackout']
    .filter(k=>JSON.stringify(x[k])!==JSON.stringify(y[k]));
  if(x.mountId===y.mountId&&JSON.stringify(sensorPoint(a.design,x.mountId))!==JSON.stringify(sensorPoint(b.design,y.mountId)))
    diff.push('mountId');
  return diff;
}

const channels=['optical','fusion'];
const measures=['positionM','angleDeg','velocityMps','rateRadS'];
const measureObject=()=>Object.fromEntries(measures.map(k=>[k,0]));
const initialScores=()=>({squares:measureObject(),peak:measureObject()});
function score(scores,errors){
  for(const key of measures){
    scores.squares[key]+=errors[key]**2;
    scores.peak[key]=Math.max(scores.peak[key],errors[key]);
  }
}
function stats(scores,steps){
  return {rms:Object.fromEntries(measures.map(k=>[k,steps?Math.sqrt(scores.squares[k]/steps):0])),peak:{...scores.peak}};
}

export class FrameSensors{
  constructor(recipe,initial,initialOrigin){
    const settings=recipe.program.sensors;
    const arm=sensorPoint(recipe.design,settings.mountId);
    this.source=settings.source;this.mountId=settings.mountId;
    this.rig=new RigSensors(arm,settings,initial);
    this.observer=new DelayedObserver(arm,settings,initialOrigin);
    this.log={sampleHz:hz,opticalHz:hz/OPTICAL_STRIDE,armM:arm,imu:[],optical:[]};
    this.scores={optical:initialScores(),fusion:initialScores()};
    this.maxAgeSteps=0;
    this.annotate(initial,this.observer.read());
  }
  annotate(truth,reading){
    this.reading=reading;
    const errors={};
    for(const key of channels){
      errors[key]=estimateErrors(reading[key],truth);
      if(truth.step>0)score(this.scores[key],errors[key]);
    }
    this.maxAgeSteps=Math.max(this.maxAgeSteps,reading.ageSteps);
    truth.sensing={mountId:this.mountId,armM:{...this.log.armM},...structuredClone(reading),errors};
  }
  input(base){
    return this.source==='truth'?base:{feedback:this.reading[this.source]};
  }
  observe(truth){
    const packet=this.rig.sample(truth);
    this.log.imu.push(packet.imu);
    if(packet.fix)this.log.optical.push(packet.fix);
    this.annotate(truth,this.observer.advance(packet));
  }
  summary(){
    const {step,fixes,spinRisk}=this.observer;
    return {fixes,dropped:this.rig.dropped,inTransit:this.rig.queue.length,spinRisk,maxAgeSteps:this.maxAgeSteps,
      optical:stats(this.scores.optical,step),fusion:stats(this.scores.fusion,step)};
  }
}

// Instrumented records retain every delivered input, including off-grid
// arrivals. The regular 20 Hz pose samples alone cannot drive this replay.
export function validatePacketSchedule(record){
  const {sensorLog:log,program,design,summary}=record;
  const config=validateSensors(program.sensors,design,program.control);
  const arm=sensorPoint(design,config.mountId);
  requireValue(log?.sampleHz===hz&&log.opticalHz===hz/OPTICAL_STRIDE&&
    ['x','y','z'].every(k=>log.armM?.[k]===arm[k]),'clock or mounting point');
  requireValue(Array.isArray(log.imu)&&log.imu.length===summary.steps&&Array.isArray(log.optical),'log length');
  let count=0;
  for(let step=OPTICAL_STRIDE;step+config.delaySteps<=summary.steps;step+=OPTICAL_STRIDE){
    if(lostExposure(step,config.blackout))continue;
    const fix=log.optical[count++];
    requireValue(fix?.[0]===step&&fix[1]===step+config.delaySteps,'optical schedule');
  }
  requireValue(log.optical.length===count,'unexpected optical packet');
  return {arm,config};
}
export function replayMeasurements(record,onSample,initialOrigin){
  const {sensorLog:log,summary}=record;
  const {arm,config}=validatePacketSchedule(record);
  const observer=new DelayedObserver(arm,config,initialOrigin);
  let next=0;
  onSample(0,observer.read());
  for(let step=1;step<=summary.steps;step++){
    const fix=log.optical[next]?.[1]===step?log.optical[next++]:null;
    onSample(step,observer.advance({step,imu:log.imu[step-1],fix}));
  }
}

const axes=['x','y','z'];
const signalColumns=[
  ...axes.map(k=>'position.'+k),...axes.map(k=>'velocity.'+k),...axes.map(k=>'angularVelocity.'+k),
  ...[...axes,'w'].map(k=>'quaternion.'+k)
];
export const senseColumns=['fixStep','ageSteps','fixes','spinRisk',...channels.flatMap(k=>[
  ...signalColumns.map(field=>k+'.'+field),...measures.map(field=>'errors.'+k+'.'+field)
])].map(k=>'sensing.'+k);

export function sensorCsv(record){
  const {sensorLog:log,program:{sensors:s}}=record;
  const arm=axes.map(k=>log.armM[k]);
  const lines=[['step','timeEndS',...axes.map(k=>'gyro.'+k+'_rad_s'),...axes.map(k=>'specificForce.'+k+'_m_s2'),
    'captureStep','arrivalStep',...axes.map(k=>'marker.'+k+'_m'),...[...axes,'w'].map(k=>'q.'+k),
    ...axes.map(k=>'arm.'+k+'_m'),'delaySteps','responseMs','seed','noise','control','source','armMode','gapStartStep','gapDurationSteps'].join(',')];
  let next=0;
  for(const [i,row] of log.imu.entries()){
    const fix=log.optical[next]?.[1]===i+1?log.optical[next++]:Array(9).fill('');
    lines.push([i+1,(i+1)/hz,...row,...fix,...arm,s.delaySteps,s.responseMs,s.seed,s.noise,record.program.control,s.source,s.armMode,
      s.blackout?.startStep??'',s.blackout?.durationSteps??''].join(','));
  }
  return lines.join('\r\n')+'\r\n';
}
