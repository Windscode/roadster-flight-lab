// Reference grid for a pilot following the visible action, plus independent
// perturbations to the takeoff and landing-request distances.
import {availableParallelism} from 'node:os';
import {isMainThread,Worker,workerData,parentPort} from 'node:worker_threads';
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {STRIP,JUMP_CONDITIONS} from '../dist/jump-course.js';
import {driveJump} from '../tests/jump-inputs.mjs';

function compute({id,i,key,...config}){
  const {run,stats}=driveJump(id,config),s=run.snapshot();
  assert.equal(s.externalKg,0);assert.ok(s.usedWh<321&&s.usedKg<176);
  assert.ok(!['recording','solver'].includes(s.reason));
  if(s.status==='completed'){
    assert.ok(s.minY>=STRIP.minM&&s.maxY<=STRIP.maxM&&Math.abs(s.errorM)<=STRIP.radiusM);
    assert.ok(s.touchdown.normalMps>=-STRIP.maxNormalMps);
  }
  return {i,id,key,config,reason:s.reason,timeS:s.timeS,precise:s.precise,changes:stats.events,
    launchM:s.launch?.distanceM,launchKmh:s.launch?.speedKmh,landRequestM:s.landing?.distanceM,
    entryY:s.entry?.y,exitY:s.exit?.y,minY:s.minY,maxY:s.maxY,touchdownM:s.touchdown?.distanceM,
    normalMps:s.touchdown?.normalMps,brakeM:s.brake?.distanceM,
    projectedStopM:s.brake?.predictedM,endM:s.distanceM,pressureBar:s.pressureBar,usedKg:s.usedKg,usedWh:s.usedWh};
}
if(!isMainThread){
  for(const job of workerData)parentPort.postMessage(compute(job));
}else{
  const jobs=[],add=data=>jobs.push({...data,i:jobs.length});
  const lags=[0,50,100,125,150,175,200,225,250,275,300,325,350,375,400,450,500];
  for(const [id,condition] of Object.entries(JUMP_CONDITIONS)){
    for(const hz of [30,60,120])for(const ms of lags)add({id,key:'delay',hz,delay:ms/1000});
    for(const reaction of [[.21,.11,.28,.21,.25],[.19,.4,.25,.31],[.25,.18,.28,.3,.11],[.11,.25,.34,.27,.15,.22]])
      add({id,key:'variable',hz:60,reaction});
    // The distance sweep deliberately leaves the accelerator released
    // after H, so a viable landing can still coast short of the stop box.
    for(const dx of [-9,-6,-3,0,3,6,9])for(const dz of [-8,-4,0,4,8]){
      add({id,key:'coast',takeoff:condition.takeoff+dx,landing:condition.land+dz,delay:0,hz:120});
    }
  }
  const n=Math.min(5,Math.max(1,availableParallelism()-1)),rows=[];
  await Promise.all(Array.from({length:n},(_,i)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:jobs.filter(job=>job.i%n===i)});
    worker.on('message',r=>{rows.push(r);if(rows.length%24===0)console.log(rows.length+'/'+jobs.length);});
    worker.on('error',reject);worker.on('exit',code=>code?reject(Error('Worker exit '+code)):resolve());
  })));
  rows.sort((a,b)=>a.i-b.i);
  assert.deepEqual(rows.map(r=>r.i),jobs.map(j=>j.i));
  const summaries=[];
  for(const id of ['dry','wet'])for(const key of ['delay','variable','coast']){
    const subset=rows.filter(r=>r.id===id&&r.key===key);
    const central=subset.filter(r=>r.config.delay>=.1&&r.config.delay<=.3);
    const outcomes={};for(const r of subset)outcomes[r.reason]=(outcomes[r.reason]||0)+1;
    const precise=subset.filter(r=>r.precise).length;
    const changes=Math.max(...subset.map(r=>r.changes));
    if(key==='delay'){
      assert.equal(central.length,27);
      assert.ok(central.every(r=>r.reason==='stopped'));
      assert.ok(changes<=10);
    }
    if(key==='coast')assert.ok(outcomes.stopped&&outcomes.low);
    summaries.push({id,key,n:subset.length,precise,changes,outcomes});
  }
  const scope='One finite Sprint on the 180 m straight. Delay in simulated seconds between observing the visible action and pressing/releasing it, first W at tick 0. Variable delays repeat in order. Distance sweeps keep the accelerator released from H to the stop, request L at the chosen distance and brake as soon as predicted stop reaches 180 m. No human performance inferred.';
  mkdirSync('qa/release-2.0',{recursive:true});
  writeFileSync('qa/release-2.0/jump-grid.json',JSON.stringify({
    modelBuildId:MODEL_BUILD_ID,modelVersion:MODEL_VERSION,status:'passed',scope,rules:STRIP,conditions:JUMP_CONDITIONS,summaries,rows
  },null,2)+'\n');
  console.log(summaries);
}
