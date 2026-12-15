import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {availableParallelism} from 'node:os';
import {isMainThread,Worker,workerData,parentPort} from 'node:worker_threads';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {RoadsterSim} from '../dist/physics.js';
import {airframePreset} from '../dist/airframe-lab.js';
import {TEST_PLANS,RANGE} from '../dist/range-program.js';
import {surveyDeck} from '../dist/range-survey.js';
import {GEAR} from '../dist/range-ground.js';
import {sensorDefaults} from '../dist/frame-sensing.js';
import {RangeTrial} from '../dist/range-flight.js';

const jobs=[];
function add(group,frame,name,plan={},design={},slices=8){
  jobs.push({i:jobs.length,group,frame,name,plan,design,slices});
}
function grid(){
  for(const frame of ['balanced','hex','offset','overload']){
    for(const name of ['hop','traverse','return','drop']){
      for(const control of name==='drop'?['drop']:['level','vector'])add('nominal',frame,name,{control});
    }
  }
  for(const payload of [80,165,230,260,300,390,470])for(const wind of [-14,0,14]){
    const payloads=airframePreset().payloads;payloads[1].massKg=payload;
    add('ballast','balanced','hop',{wind,control:'vector'},{payloads});
  }
  for(const gasModel of ['ideal50','heos'])for(const initialPressureBar of [100,150,200,250,300,350,400,500,600]){
    for(const name of ['hop','traverse'])for(const control of ['level','vector'])
      add('supply','balanced',name,{mode:'finite',control},{gasModel,initialPressureBar});
  }
  for(const seed of [2718,42,1659])for(const delaySteps of [0,6,12,18,24,36,48,60]){
    for(const source of ['optical','fusion'])add('delay','balanced','hop',{
      control:'vector',sensors:{...sensorDefaults(),delaySteps,seed,source}});
  }
  for(const frame of ['balanced','hex'])for(const n of airframePreset(frame).nozzles){
    for(const scale of [0,.5])for(const step of [48,195,300]){
      add('loss',frame,'hop',{control:'vector',loss:{id:n.id,scale,step}});
    }
  }
  for(const slices of [4,8,16,32]){
    add('refine','balanced','drop',{}, {},slices);
    add('refine','offset','drop',{height:.18,drop:{pitch:-6,vx:1.2,vz:1.5}}, {},slices);
    add('refine','balanced','hop',{control:'vector'}, {},slices);
    add('refine','hex','traverse',{wind:-12}, {},slices);
  }
}
function trial(job){
  const {frame,name,plan,design,slices}=job;
  const q=new RangeTrial({...airframePreset(frame),...design},{...TEST_PLANS[name],...plan},{slices});
  q.start();
  const initial=q.t;
  let maxNormalError=0;
  while(q.active){
    const f=q.step();
    assert.ok(Number.isFinite(f.position.y+f.velocity.z+f.gear.normalN+f.gasKg+f.massKg));
    const length=Math.hypot(f.quaternion.x,f.quaternion.y,f.quaternion.z,f.quaternion.w);
    maxNormalError=Math.max(maxNormalError,Math.abs(length-1));
    assert.ok(f.gasKg>=0&&f.energyWh>=0&&f.gear.normalN>=0);
    assert.ok(f.gear.totals.slidingJ>=-1e-8&&f.gear.totals.dampingJ>=-1e-8);
    assert.ok(q.steps<=(RANGE.timeoutS+RANGE.preloadS)*120);
  }
  const r=q.result();
  assert.ok(maxNormalError<1e-8);
  assert.ok(Math.abs(initial.massKg-r.massKg-r.onboardKg)<1e-6);
  assert.ok(Math.abs(r.totals.windWorkJ-r.totals.dragWorkJ-r.totals.aeroLossJ)<1e-5);
  assert.ok(r.reason!=='convergence');
  if(r.reason==='landed'){
    assert.ok(r.impact.count>=4&&q.t.gear.loaded===4&&r.farthestFootM<=RANGE.padM);
    assert.ok(r.impact.verticalMps>=-RANGE.normalMps&&r.impact.slipMps<=RANGE.slideMps&&r.impact.tiltDeg<=RANGE.angleDeg);
  }
  return {...job,reason:r.reason,steps:r.steps,part:r.failure?.id??null,overlaps:q.setup.overlaps,
    initialKg:initial.massKg,airKg:r.airKg,pressureBar:r.pressureBar,usedWh:r.usedWh,peakTiltDeg:r.peakTiltDeg,
    peakY:r.peakY,targetOffsetM:r.targetOffsetM,trackingRmsM:r.trackingRmsM,peakStrokeM:r.peakStrokeM,
    peakNormalN:r.peakNormalN,limitedS:r.limitedS,impact:r.impact,firstMps:r.contact?.verticalMps??null,
    faultApplied:r.events.some(e=>e.kind==='fault'),maxIterations:q.field.maxIterations,solverResidual:q.field.maxError};
}
if(!isMainThread){
  for(const job of workerData)parentPort.postMessage(trial(job));
}else{
  grid();
  const deck=surveyDeck(new RoadsterSim().getWorldGeometry());assert.ok(deck.clear);
  const n=Math.min(6,Math.max(1,availableParallelism()-2)),rows=[];
  await Promise.all(Array.from({length:n},(_,i)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:jobs.filter(job=>job.i%n===i)});
    worker.on('message',r=>{rows.push(r);if(!(rows.length%25))console.log(rows.length+'/'+jobs.length);});
    worker.on('error',reject);worker.on('exit',code=>code?reject(Error('Worker exit '+code)):resolve());
  })));
  rows.sort((a,b)=>a.i-b.i);
  assert.deepEqual(rows.map(r=>r.i),jobs.map(j=>j.i));
  const results={};
  for(const r of rows){
    const bucket=results[r.group]??={};
    bucket[r.reason]=(bucket[r.reason]||0)+1;
  }
  console.log(results);
  const scope='Isolated, surveyed flat deck. 120 Hz controls. Vary one trailing load for ballast, vary storage and charge for supply. Observer seeds use the same noise policy. Fault scale multiplies one nozzle limit, steps after arm. Runs stopping before injection are marked. Refinement holds sampling fixed. Passing verifies numerical contracts, not mission success or real hardware.';
  mkdirSync('qa/release-2.0',{recursive:true});
  writeFileSync('qa/release-2.0/range-matrix.json',JSON.stringify({
    modelBuildId:MODEL_BUILD_ID,modelVersion:MODEL_VERSION,status:'passed',scope,deck,RANGE,GEAR,TEST_PLANS,results,rows
  },(_,v)=>typeof v==='number'?+v.toPrecision(11):v,2)+'\n');
}
