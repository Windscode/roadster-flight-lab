// A bench experiment runs in an independent simulation. Nothing measured,
// fitted or imported by this lab can change a player's vehicle.
import {RoadsterSim,PHYSICS_HZ} from './physics.js';
import {MODEL_BUILD_ID} from './model-build.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {fitValve,predictValve,MAX_LAG} from './identification-fit.js';

const SCHEMA='roadster.valve-identification-1';
const PRE_ROLL=8;
const DT=1/PHYSICS_HZ;
export const STANDARD=Object.freeze({
  sensor:'force',specimen:'stock',excitation:'steps',noise:'lab',seed:2741,lag:2,massRatio:1
});
const choices={
  sensor:['force','velocity'],specimen:['stock','replacement','finite'],
  excitation:['steps','ramp'],noise:['none','lab','rough'],massRatio:[.9,1,1.1]
};
function settings(config){
  if(!config||Object.keys(config).length!==Object.keys(STANDARD).length||
    Object.entries(choices).some(([k,allowed])=>!allowed.includes(config[k]))||
    !Number.isInteger(config.lag)||config.lag<0||config.lag>MAX_LAG||
    !Number.isInteger(config.seed)||config.seed<1||config.seed>999999||
    config.sensor==='force'&&config.massRatio!==1)throw Error('invalid-settings');
  return {...config};
}

// Seeded normal measurement errors, one independent stream per run. The
// driver never sees noise or latency, so there is no closed-loop feedback.
function noiseGenerator(seed,sigma){
  let x=seed>>>0;
  const uniform=()=>{
    x^=x<<13;x^=x>>>17;x^=x<<5;
    return ((x>>>0)+.5)/4294967296;
  };
  return ()=>sigma*Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform());
}
function waveform(training,excitation){
  if(!training){
    // Unseen swept sine, a pause, and a pair of short rectangular pulses.
    return Array.from({length:288},(_,i)=>{
      if(i<12)return 0;
      const t=(i-12)*DT;
      if(i<204)return .31+.23*Math.sin(2*Math.PI*(.7*t+1.8*t*t));
      if(i>=216&&i<225)return .91;
      if(i>=238&&i<254)return .42;
      return 0;
    });
  }
  if(excitation==='ramp')return Array.from({length:384},(_,i)=>.53*Math.max(0,Math.min(1,(i-12)/235)));
  const steps=[[0,0],[14,.56],[39,.1],[53,.82],[77,0],[106,.26],[135,.55],
    [149,.04],[160,.43],[198,.17],[226,.73],[244,0],[276,.64],[284,.12],[301,.86],[320,.25],[348,0]];
  return steps.flatMap(([start,u],i)=>Array((steps[i+1]?.[0]??384)-start).fill(u));
}
function acquire(config,training){
  const {sensor,specimen,lag}=config;
  const velocity=sensor==='velocity';
  const seed=training?config.seed:(config.seed^0x96a5f03d)>>>0;
  const noiseSD=({none:0,lab:velocity ? .006 : 350,rough:velocity ? .35 : 10000})[config.noise];
  const noise=noiseGenerator(seed,noiseSD),commands=waveform(training,config.excitation);
  const source=specimen==='replacement'?{valveRiseTime:.082,valveFallTime:.038,liftNozzleMax:15750}:
    specimen==='finite'?{supplyMode:'finite',gasModel:'ideal50',tankLitres:200,initialPressureBar:100}:{};
  const sim=new RoadsterSim({airDensity:0,liftCantXDeg:0,liftCantZDeg:0,supplyMode:'bench',...source});
  sim.reset('free');sim.setAirStabilization(false);
  const b=sim.body;
  b.position.y=122;b.aabbNeedsUpdate=true;
  const rig={start:b.position.toArray(),massKg:b.mass,gravityMps2:-sim.world.gravity.y,
    durationS:commands.length*DT,preRollSteps:PRE_ROLL,pressureStartBar:sim.pressureBar(),
    firstLimitedStep:null,minAltitudeM:b.position.y,maxAltitudeM:b.position.y};
  const sensorBuffer=[];
  for(let i=-PRE_ROLL;i<commands.length;i++){
    const u=commands[i]??0;
    const t=sim.advanceFixed({frontJets:u,rearJets:u},DT);
    if(sim._fault||t.contactCount||t.integration.maxRigidContacts||
       Math.hypot(b.quaternion.x,b.quaternion.z)>1e-8||
       !t.electricalSupply.controlPowered||t.integration.completedSubsteps!==1)throw Error('invalid-flight');
    if(t.pressureLimited&&rig.firstLimitedStep===null)rig.firstLimitedStep=i;
    rig.minAltitudeM=Math.min(rig.minAltitudeM,b.position.y);
    rig.maxAltitudeM=Math.max(rig.maxAltitudeM,b.position.y);
    // The inertial channel neither reads nor stores direct force telemetry.
    sensorBuffer.push(velocity?b.velocity.y:t.achievedWrench[1]);
  }
  rig.pressureEndBar=sim.pressureBar();rig.endMassKg=b.mass;
  const offset=PRE_ROLL-lag;
  const initialMps=velocity?sensorBuffer[offset-1]+noise():null;
  const observed=commands.map((_,i)=>sensorBuffer[offset+i]+noise());
  const samples={channel:sensor,dtS:DT,commands,observed,initialMps,
    massKg:velocity?config.massRatio*rig.massKg:null,gravityMps2:velocity?rig.gravityMps2:null};
  const reference={gainN:4*sim.params.liftNozzleMax,openS:sim.params.valveRiseTime,closeS:sim.params.valveFallTime,delaySteps:lag};
  return {record:{samples,seed,noiseSD,rig},reference};
}

function compareCapture(fresh,saved){
  // Only reproducible simulator records are importable. Predictions, truth,
  // fitted values, labels and verdicts from a file are never trusted.
  function equal(a,b){
    if(typeof a==='number')return Number.isFinite(b)&&Math.abs(a-b)<1e-8;
    if(!a||typeof a!=='object')return a===b;
    if(!b||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b)||
       Object.keys(a).length!==Object.keys(b).length)return false;
    return Object.keys(a).every(key=>equal(a[key],b[key]));
  }
  if(!equal(fresh,saved))throw Error('capture-mismatch');
  return saved;
}

function fitTraining({samples,rig}){
  if(rig.firstLimitedStep!==null)return {error:'pressure'};
  if(Math.abs(rig.endMassKg-rig.massKg)>1e-6)return {error:'mass-change'};
  return fitValve(samples);
}

function run(config,saved){
  const first=acquire(config,true);
  const training=saved?compareCapture(first.record,saved.training):first.record;
  // Fit and choose the delay before even acquiring the held-out sequence.
  const estimate=fitTraining(training);
  const second=acquire(config,false);
  const validation=saved?compareCapture(second.record,saved.validation):second.record;
  const fit=estimate.error?null:estimate;
  const issues=fit?[...fit.warnings]:[estimate.error];
  const predictions=fit?{
    training:predictValve(training.samples,fit,{training:true}),
    validation:predictValve(validation.samples,fit)
  }:null;
  if(fit){
    if(config.massRatio!==1)issues.push('mass-bias');
    if(validation.rig.firstLimitedStep!==null)issues.push('pressure');
    const tolerance=Math.max(1e-7,validation.noiseSD*3,predictions.training.rmse*3);
    if(predictions.validation.rmse>tolerance)issues.push('validation');
  }
  return {schema:SCHEMA,modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,
    sourceBuildId:saved?.modelBuildId??MODEL_BUILD_ID,config,training,validation,fit,predictions,
    status:!fit?'rejected':issues.length?'review':'identified',issues,reference:first.reference};
}

export function runIdentification(config=STANDARD){
  return run(settings(config),null);
}
export function reproduceIdentification(report){
  if(report?.schema!==SCHEMA||typeof report.modelBuildId!=='string'||
    !/^[a-f0-9]{64}$/.test(report.modelBuildId))throw Error('invalid-archive');
  return run(settings(report.config),report);
}

// Equivalent thrust is for diagnostics only. One tick of velocity noise
// becomes two oppositely signed errors after this difference.
export function asThrust(series,initialMps,samples){
  if(samples.channel==='force')return series;
  return series.map((v,i)=>samples.massKg*((v-(i?series[i-1]:initialMps))/samples.dtS+samples.gravityMps2));
}

export function identificationCSV(report){
  const {modelBuildId,config:c,status,fit:f}=report;
  const lines=['modelBuildId,run,specimen,excitation,seed,noise,injectedDelaySteps,channel,unit,sensorSD,step,timeEndS,command,initialVelocityMps,measured,predicted,residual,observedForceN,predictedForceN,assumedMassKg,gravityMps2,actualMassStartKg,actualMassEndKg,firstPressureLimitedStep,status,issues,gainN,openS,closeS,delaySteps,gainSD_N,openSD_s,closeSD_s,rmse,peakError'];
  for(const role of ['training','validation']){
    const {samples:s,seed,noiseSD,rig}=report[role],p=report.predictions?.[role];
    const measured=asThrust(s.observed,s.initialMps,s),predicted=p&&asThrust(p.predicted,p.anchor,s);
    s.commands.forEach((u,i)=>lines.push([modelBuildId,role,c.specimen,c.excitation,seed,c.noise,c.lag,s.channel,
      s.channel==='force'?'N':'m/s',noiseSD,i,(i+1)*s.dtS,u,s.initialMps,s.observed[i],p?.predicted[i],
      p?.residual[i],measured[i],predicted?.[i],s.massKg,s.gravityMps2,rig.massKg,rig.endMassKg,
      rig.firstLimitedStep,status,report.issues.join('|'),f?.gainN,f?.openS,f?.closeS,f?.delaySteps,
      f?.sigma.gainN,f?.sigma.openS,f?.sigma.closeS,p?.rmse,p?.peak].join(',')));
  }
  return lines.join('\n')+'\n';
}
