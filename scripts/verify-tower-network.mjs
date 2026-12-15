import assert from 'node:assert/strict';
import {availableParallelism} from 'node:os';
import {isMainThread,Worker,workerData,parentPort} from 'node:worker_threads';
import {mkdirSync,writeFileSync} from 'node:fs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {previewAirRoute} from '../dist/air-pilot.js';
import {TOWER_COURSES} from '../dist/tower-courses.js';
import {TRIAL_RULES,trialCar} from '../dist/tower-trial.js';
import {cueTrial,buttonTrial} from '../tests/tower-inputs.mjs';

const variants={
  cruise:{automatic:true},
  early:{wind:'calm',descent:'L',stopMps:.25},steady:{wind:'calm',descent:'L',stopMps:.03},
  breeze:{wind:'breeze'},gust:{wind:'squall'},pulses:{wind:'squall',pulse:true},
  cue20:{wind:'calm',lag:20},cue42:{wind:'calm',lag:42},
  gust20:{wind:'squall',lag:20},gust42:{wind:'squall',lag:42}
};
function run({i,id,key}){
  const item=variants[key],{gate,sign,to}=TOWER_COURSES.find(c=>c.id===id);
  const options={code:gate.code,sign,wind:item.wind};
  let report,pass;
  if(item.automatic){
    const {sim}=trialCar(options);
    const result=previewAirRoute(sim,to,{via:[gate.code],ceilingM:90});
    const r=result.report;
    assert.equal(r.reason,'arrived');
    assert.equal(r.gates.length,1);
    pass=r.gates[0];
    report={completed:r.completed,reason:r.reason,timeS:r.elapsedS,touchdown:r.touchdown,externalKg:r.externalKg};
  }else{
    const {trial,commands}=item.lag?cueTrial(options,item.lag):{trial:buttonTrial(options,item)};
    const r=trial.snapshot();pass=r.pass;
    assert.ok(r.status==='completed'||r.reason==='pad','Unexpected failure '+id+' '+key+' '+r.reason);
    report={completed:r.status==='completed',reason:r.reason,precise:r.precise,timeS:r.timeS,
      touchdown:r.touchdown,externalKg:r.externalKg,commands};
  }
  assert.ok(pass.minMarginM>0);
  assert.equal(pass.sign,sign);assert.equal(pass.code,gate.code);assert.equal(pass.reason,'passed');
  assert.ok(pass.entry.step<pass.center.step&&pass.center.step<pass.exit.step);
  return {i,id,key,...report,gateErrorM:pass.center.offsetM,gateSpeedMps:pass.center.forwardMps,
    minimumMarginM:pass.minMarginM};
}
function group(list){
  const summary={trials:list.length,landed:list.filter(r=>r.completed).length,
    precise:list[0].key==='cruise'?null:list.filter(r=>r.precise).length};
  for(const field of ['timeS','gateErrorM','minimumMarginM','touchErrorM','externalKg']){
    const data=list.map(r=>field==='touchErrorM'?r.touchdown.errorM:r[field]).sort((a,b)=>a-b);
    assert.ok(data.every(Number.isFinite));
    summary[field]={min:data[0],median:(data[10]+data[11])/2,max:data.at(-1)};
  }
  return summary;
}
if(!isMainThread){
  for(const job of workerData)parentPort.postMessage(run(job));
}else{
  const jobs=Object.keys(variants).flatMap(key=>TOWER_COURSES.map(({id})=>({key,id}))).map((j,i)=>({...j,i}));
  const n=Math.min(5,Math.max(1,availableParallelism()-1)),rows=[];
  await Promise.all(Array.from({length:n},(_,i)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),
      {workerData:jobs.filter(j=>j.i%n===i)});
    worker.on('message',r=>{rows.push(r);if(rows.length%22===0)console.log(rows.length+'/'+jobs.length);});
    worker.on('error',reject);
    worker.on('exit',code=>code?reject(Error('Worker exit '+code)):resolve());
  })));
  rows.sort((a,b)=>a.i-b.i);assert.deepEqual(rows.map(row=>row.i),jobs.map(job=>job.i));
  const summary={};
  for(const key of Object.keys(variants))summary[key]=group(rows.filter(r=>r.key===key));
  assert.equal(summary.cruise.landed,22);
  assert.ok(summary.early.landed<summary.steady.landed);
  assert.ok(summary.gust.landed<summary.pulses.landed);
  assert.ok(summary.gust42.landed>=20);
  const report={modelBuildId:MODEL_BUILD_ID,modelVersion:MODEL_VERSION,status:'passed',rules:TRIAL_RULES,
    scope:'22 directed openings per variant. Simulated button responses, not human subjects. All touchdowns included, even misses. Autopilot uses its own arrival conditions.',
    variants,summary,rows};
  mkdirSync('qa/release-2.0',{recursive:true});
  writeFileSync('qa/release-2.0/tower-network.json',JSON.stringify(report,null,2)+'\n');
  console.table(Object.entries(summary).map(([key,v])=>({key,landed:v.landed,precise:v.precise,
    maxTouchM:v.touchErrorM.max,maxGateErrorM:v.gateErrorM.max})));
}
