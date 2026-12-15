import {PHYSICS_HZ} from './physics.js';
import {MODEL_BUILD_ID} from './model-build.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {validateAirframe} from './airframe-lab.js';
import {RANGE,flightPlan} from './range-program.js';
import {RangeTrial,IDLE} from './range-flight.js';
import {sensorDefaults,validatePacketSchedule,replayMeasurements} from './frame-sensing.js';

export const RANGE_SCHEMA='roadster-flight-range-1';
export const MAX_STEPS=(RANGE.timeoutS+RANGE.preloadS)*PHYSICS_HZ;
export const FIELD_BYTES=12*1024*1024;
const sampleEvery=6;
const assert=(ok,why)=>{if(!ok)throw RangeError('Field record · '+why);};
const axes=['x','y','z'];
const finiteVector=v=>v&&axes.every(k=>Number.isFinite(v[k]));
const sameInput=(a,b)=>a&&a.x===b.x&&a.y===b.y&&a.z===b.z&&a.land===b.land;
function action(input){
  assert(finiteVector(input)&&axes.every(k=>Math.abs(input[k])<=1)&&typeof input.land==='boolean','controls');
  return {x:input.x,y:input.y,z:input.z,land:input.land};
}
function locationError(t,desired){
  return Math.hypot(...axes.map(k=>t.position[k]-desired.position[k]));
}

// At 120 Hz keep only values needed for play, plots and the downloadable
// table. Saved JSON carries 20 Hz checkpoints plus final and event ticks.
// Inputs and measurements remain at their original native rates.
function measure(q){
  const t=q.t,g=t.gear,s=t.sensing;
  return {
    step:q.steps,simTime:t.simTime,time:q.time,phase:q.phase,status:t.status,
    position:t.position,velocity:t.velocity,quaternion:t.quaternion,angularVelocity:t.angularVelocity,
    target:{...q.desired.position},tilt:g.tiltDeg,
    error:q.drop||q.time<0?null:locationError(t,q.desired),
    positionEstimateErrorM:s?s.errors[q.plan.sensors.source]?.positionM??0:null,
    air:t.externalGasSuppliedKg+t.onboardGasConsumedKg,flow:t.massFlowKgS,
    gasMass:t.gasKg,temperature:t.gasTemperatureK,pressure:t.pressureBar,energy:t.energyWh,
    powered:t.powered,mass:t.massKg,center:t.centerOfMassWorld,
    residual:t.forceResidualN,torqueResidual:t.torqueResidualNm,
    ...(g.failure?.point?{strike:g.failure}:{}),
    load:g.normalN,loaded:g.loaded,clearance:g.clearanceM,lowest:g.id,
    sliding:g.totals.slidingJ,damping:g.totals.dampingJ,elastic:g.elasticJ,
    legs:g.legs.map(({x,z,gapM,normalN,compressionM})=>({x,z,gapM,normalN,compressionM})),
    nozzles:t.nozzles.map(({id,forceN,health,commandN})=>({id,forceN,health,commandN}))
  };
}

export class RangeRecording{
  constructor({design,program},tuning){
    const trial=new RangeTrial(design,program,tuning);
    this.trial=trial;
    this.frames=[measure(trial)];this.inputs=[];
  }
  get done(){return ['completed','failed','cancelled'].includes(this.trial.status);}
  get last(){return this.frames.at(-1);}
  tick(value=IDLE){
    const q=this.trial;
    if(q.status==='ready')q.start();
    if(!q.active)return this.last;
    const input=q.manual?action(value):IDLE;
    if(!sameInput(this.inputs.at(-1)?.input,input))this.inputs.push({step:q.steps,input});
    q.step(input);
    this.frames.push(measure(q));
    return this.last;
  }
  end(){
    if(this.trial.active){
      this.trial.finish('cancelled','cancelled');
      this.frames[this.trial.steps]=measure(this.trial);
    }
  }
  pack(){
    const q=this.trial;
    assert(this.done&&q.field.slices===8,'unfinished or exploratory run');
    const marks=new Set(q.events.map(e=>e.step));
    return {schema:RANGE_SCHEMA,modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,
      sampleHz:PHYSICS_HZ/sampleEvery,controlHz:PHYSICS_HZ,
      design:q.design,program:q.plan,inputs:this.inputs,summary:q.result(),
      samples:this.frames.filter((t,i)=>i%sampleEvery===0||marks.has(i)||i===q.steps),
      sensorLog:q.sensors?.log??null};
  }
}

export function rangePair(recipe,which){
  const design=validateAirframe(recipe.design);
  const plan=flightPlan(recipe.program,design);
  assert(['level','vector'].includes(plan.control),'paired automatic flight');
  const a=structuredClone(plan),b=structuredClone(plan);
  if(which==='attitude'){
    a.control='level';b.control='vector';
  }else if(which==='observer'){
    const s=a.sensors??sensorDefaults();
    a.sensors={...s,source:'optical'};b.sensors={...s,source:'fusion'};
  }else if(which==='failure'){
    assert(b.loss,'failure required');a.loss=null;
  }else throw RangeError('field pair');
  return [a,b].map(program=>({design,program}));
}

export function validateRangeRecord(record){
  assert(record?.schema===RANGE_SCHEMA&&typeof record.modelBuildId==='string'&&/^[a-f0-9]{64}$/.test(record.modelBuildId),'schema or build');
  assert(record.controlHz===PHYSICS_HZ&&record.sampleHz===PHYSICS_HZ/sampleEvery,'clock');
  const {summary,inputs,samples,sensorLog}=record;
  const design=validateAirframe(record.design);
  const program=flightPlan(record.program,design);
  const n=summary?.steps;
  assert(Number.isInteger(n)&&n>=0&&n<=MAX_STEPS&&['completed','failed','cancelled'].includes(summary.status),'duration');
  assert(Array.isArray(inputs)&&inputs.length<=n&&(n===0||inputs[0]?.step===0),'input journal');
  let last=-1;
  const clean=inputs.map(item=>{
    const step=item?.step;
    assert(Number.isInteger(step)&&step>last&&step<n,'step order');last=step;
    const input=action(item.input);
    assert(program.control==='manual'||sameInput(input,IDLE),'unexpected driver');
    return {step,input};
  });
  assert(Array.isArray(samples)&&samples.length<=n+1&&samples[0]?.step===0&&samples.at(-1)?.step===n,'checkpoints');
  last=-1;
  for(const entry of samples){
    const k=entry?.step;
    assert(Number.isInteger(k)&&k>last&&k-last<=sampleEvery&&finiteVector(entry.position)&&finiteVector(entry.velocity),'sample');
    last=k;
  }
  if(program.sensors){
    validatePacketSchedule(measurementRecord({program,sensorLog,design,summary}));
    assert(Array.isArray(sensorLog?.imu)&&sensorLog.imu.length===n&&Array.isArray(sensorLog.optical)&&sensorLog.optical.length<=n,'sensor clock');
    for(const [values,size] of [[sensorLog.imu,6],[sensorLog.optical,9]])for(const row of values)
      assert(Array.isArray(row)&&row.length===size&&row.every(Number.isFinite),'measurement');
  }else assert(sensorLog==null,'unexpected measurements');
  return {recipe:{design,program},inputs:clean,steps:n,sameBuild:record.modelBuildId===MODEL_BUILD_ID};
}

// Instrumentation uses the same held-pose observer as the frame bench.
// Initial O is surveyed on the deck. Replay never reads state samples.
function measurementRecord(record){
  return {...record,program:{...record.program,control:'hold'}};
}
export function replayRangeMeasurements(record,onSample){
  const {recipe:{program}}=validateRangeRecord(record);
  assert(program.sensors,'no instrumentation');
  replayMeasurements(measurementRecord(record),onSample,{x:0,y:1,z:0});
}

function agrees(a,b,depth=0){
  if(depth>10||typeof a!==typeof b)return false;
  if(a===b)return true;
  if(typeof a==='number')return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-7+1e-8*Math.abs(a);
  if(!a||!b||typeof a!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&agrees(a[k],b[k],depth+1));
}

// Always re-simulate from a validated configuration. Imported samples
// never animate a mesh, alter a controller or terminate a successful run.
export function calculateRange(recipe,source=null,{allowRecompute=false}={}){
  let schedule=[{step:0,input:IDLE}],cancel=null,match=false;
  if(source){
    const checked=validateRangeRecord(source);
    assert(checked.sameBuild||allowRecompute,'different build');
    recipe=checked.recipe;schedule=checked.inputs;match=checked.sameBuild;
    if(source.summary.status==='cancelled')cancel=checked.steps;
  }
  const session=new RangeRecording(recipe);
  let index=0;
  while(!session.done){
    const step=session.trial.steps;
    if(step===cancel){
      if(!step)session.trial.start();
      session.end();break;
    }
    if(schedule[index+1]?.step===step)index++;
    session.tick(schedule[index]?.input??IDLE);
    if(session.trial.steps>MAX_STEPS)throw RangeError('field duration');
  }
  const record=session.pack();
  let verdict='new';
  if(source){
    verdict=!match?'recomputed':record.modelVersion===source.modelVersion&&agrees(record.design,source.design)&&agrees(record.program,source.program)&&
      agrees(record.inputs,source.inputs)&&agrees(record.summary,source.summary)&&
      agrees(record.samples,source.samples)&&agrees(record.sensorLog,source.sensorLog)?'matched':'changed';
  }
  return {record,frames:session.frames,verdict};
}

export function rangeCSV(track){
  const {record,frames}=track;
  const rows=[['step','time_from_release_s','phase','x_m','y_m','z_m','vx_m_s','vy_m_s','vz_m_s',
    'qx','qy','qz','qw','wx_rad_s','wy_rad_s','wz_rad_s','target_x_m','target_y_m','target_z_m','tilt_deg',
    'tracking_m','position_estimate_error_m','mass_kg','pressure_bar','gas_mass_kg','tank_K','supplied_kg','flow_kg_s',
    'energy_Wh','residual_N','torque_residual_Nm','ground_N','clearance_m','elastic_J','damper_J','sliding_J',
    ...['FR','FL','RR','RL'].flatMap(k=>[k+'_m',k+'_N']),
    ...record.design.nozzles.flatMap(n=>['command_'+n.id+'_N','actual_'+n.id+'_N'])].join(',')];
  const xyz=v=>[v.x,v.y,v.z];
  for(const t of frames)rows.push([t.step,t.time,t.phase,...xyz(t.position),...xyz(t.velocity),...xyz(t.quaternion),t.quaternion.w,
    ...xyz(t.angularVelocity),...xyz(t.target),t.tilt,t.error,t.positionEstimateErrorM,t.mass,t.pressure,t.gasMass,t.temperature,
    t.air,t.flow,t.energy,t.residual,t.torqueResidual,t.load,t.clearance,t.elastic,t.damping,t.sliding,
    ...t.legs.flatMap(l=>[l.compressionM,l.normalN]),...t.nozzles.flatMap(n=>[n.commandN,n.forceN])].join(','));
  return rows.join('\r\n')+'\r\n';
}
