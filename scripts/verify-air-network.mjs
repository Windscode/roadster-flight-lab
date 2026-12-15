// Standalone design survey. Release CI runs the short deterministic
// counterpart in tests/air-transit.test.mjs, including recording playback.
import assert from 'node:assert/strict';
import {availableParallelism} from 'node:os';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {RoadsterSim} from '../dist/physics.js';
import {previewAirRoute} from '../dist/air-pilot.js';
import {AIR_ROUTE_STATIONS as sites,AIR_ROUTE_PROTOCOL} from '../dist/air-route.js';

const sources=['city','garden','harbor','skyway','sculpture','free','waterfront'];
const variants=[
  {},{valveRiseTime:.15,valveFallTime:.12},{dryMass:3300},{liftCantXDeg:8,liftCantZDeg:-6},
  {dryMass:1222,initialPressureBar:500,batteryKWh:35},{dryMass:4700}
];
function experiments(){
  const jobs=[];
  for(const source of sources)for(const {id} of sites)jobs.push({source,destination:id});
  for(const [index,params] of variants.entries())for(let i=0;i<12;i++){
    const wind={speedMps:20,gustMps:9,directionDeg:i*30,gustPeriodS:[2,4,8][i%3]};
    for(const landing of ['guided','vertical'])jobs.push({source:'city',destination:'roof',index,params,wind,landing});
  }
  return jobs.map((job,i)=>({...job,i}));
}
function run(job){
  const s=new RoadsterSim(job.params);
  s.reset(job.source);
  if(job.wind)assert.ok(s.setWind(job.wind));
  const target=sites.find(x=>x.id===job.destination);
  if(Math.hypot(target.x-s.body.position.x,target.z-s.body.position.z)<=6){
    assert.throws(()=>previewAirRoute(s,target),/same-site/);
    return {...job,reason:'same-site'};
  }
  const {plan,report}=previewAirRoute(s,target,{landing:job.landing});
  if(target.support)assert.equal(plan.goal.support,target.support);
  if(!job.wind)assert.ok(report.completed,'Route '+job.source+' to '+job.destination+' / '+report.reason);
  if(report.completed){
    assert.ok(report.errorM<=1.5&&report.contacts===4&&report.touchdown?.normalMps>=-1.4);
  }
  return {...job,...report,support:plan.goal.support,routeM:plan.distanceM,legs:plan.segments.length};
}
function describe(rows){
  const complete=rows.filter(r=>r.completed);
  const summary={trials:rows.length,arrived:complete.length,
    outcomes:Object.fromEntries(Object.entries(Object.groupBy(rows,r=>r.reason)).map(([k,v])=>[k,v.length]))};
  for(const field of ['elapsedS','errorM','peakTrackM','peakTiltDeg','externalKg','bumpImpulseNs']){
    const sorted=complete.map(r=>r[field]).sort((a,b)=>a-b);
    const q=p=>sorted[Math.max(0,Math.ceil(p*sorted.length)-1)]??null;
    summary[field]={median:q(.5),p95:q(.95),max:q(1)};
  }
  return summary;
}
if(!isMainThread){
  for(const job of workerData)parentPort.postMessage(run(job));
}else{
  const workers=Math.min(5,Math.max(1,availableParallelism()-1)),jobs=experiments(),rows=[];
  await Promise.all(Array.from({length:workers},(_,k)=>new Promise((resolve,reject)=>{
    const w=new Worker(fileURLToPath(import.meta.url),{workerData:jobs.filter(j=>j.i%workers===k)});
    w.on('error',reject);
    w.on('message',row=>{
      rows.push(row);
      if(rows.length%12===0)console.log(rows.length+'/'+jobs.length+' flights');
    });
    w.on('exit',code=>code===0?resolve():reject(Error('Flight worker '+code)));
  })));
  rows.sort((a,b)=>a.i-b.i);
  assert.deepEqual(rows.map(r=>r.i),jobs.map(r=>r.i));
  const calm=rows.filter(r=>!r.wind&&r.reason!=='same-site');
  assert.equal(calm.length,sources.length*(sites.length-1));
  const report={modelBuildId:MODEL_BUILD_ID,modelVersion:MODEL_VERSION,protocol:AIR_ROUTE_PROTOCOL,
    status:'passed',scope:'Numerical trials in a static city. No moving traffic. Quantiles use successful runs only.',
    calm:describe(calm),guided:describe(rows.filter(r=>r.landing==='guided')),
    vertical:describe(rows.filter(r=>r.landing==='vertical')),rows};
  mkdirSync('qa/release-2.0',{recursive:true});
  writeFileSync('qa/release-2.0/air-network.json',JSON.stringify(report,null,2)+'\n');
  for(const k of ['calm','guided','vertical'])console.log(k,JSON.stringify(report[k]));
}