// Contrast finite same-deck flight at identical initial gas and mass.
// Run with node scripts/verify-short-hops.mjs.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {RoadsterSim} from '../dist/physics.js';
import {buildDesign,DESIGNS} from '../dist/design-study.js';
import {previewAirRoute} from '../dist/air-pilot.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {AIR_ROUTE_PROTOCOL} from '../dist/air-route.js';

const rows=[];
const settings={path:'hop',speedMps:8,marginM:1.2,landing:'guided'};
const windCases=[null,...Array.from({length:8},(_,i)=>({
  speedMps:20,directionDeg:45*i,gustMps:9,gustPeriodS:4
}))];
const valves=[[.045,.025],[.15,.12],[.2,.2]];
function run({payloadKg=0,wind=null,valveRiseTime=.045,valveFallTime=.025,valveLead=true,length=10,
    path='hop',gasModel='heos',design='sprint'}={}){
  const spec={...DESIGNS[design],payloadKg,valveRiseTime};
  const {params}=buildDesign(spec,'finite',gasModel);
  const s=new RoadsterSim({...params,valveFallTime});
  s.reset('city');if(wind)assert.ok(s.setWind(wind));
  const before=s.telemetry(),goal={x:-200,z:-345+length};
  const test={design,dryMass:params.dryMass,gasModel,payloadKg,wind,valveRiseTime,valveFallTime,
    valveLead,length,path,initialUsableKg:before.usableGasKg};
  try{
    const {report:r,plan}=previewAirRoute(s,goal,{...settings,path,valveLead});
    assert.equal(r.externalKg,0);
    if(r.completed){
      assert.ok(r.contacts===4&&r.errorM<=1.5&&r.touchdown.normalMps>=-1.4);
      if(path==='hop')assert.ok(r.airborneS>=1.6&&r.peakM>1.8);
    }
    return {...test,...r,curveErrorM:plan.curveErrorM,referenceS:plan.durationS};
  }catch(error){
    if(['goal-blocked','short-deck','short-blocked'].includes(error.message))
      return {...test,completed:false,reason:error.message};
    throw error;
  }
}
function summary(list){
  const ok=list.filter(r=>r.completed);
  const result={cases:list.length,arrived:ok.length,
    outcomes:Object.fromEntries(Object.entries(Object.groupBy(list,r=>r.reason)).map(([k,v])=>[k,v.length]))};
  for(const metric of ['errorM','peakTrackM','remainingKg','gasKg']){
    const sorted=ok.map(r=>r[metric]).sort((a,b)=>a-b),q=p=>sorted[Math.ceil(sorted.length*p)-1]??null;
    result[metric]={min:sorted[0]??null,median:q(.5),p95:q(.95),max:sorted.at(-1)??null};
  }
  return result;
}
for(const payloadKg of [0,100,250,400]){
  for(const [valveRiseTime,valveFallTime] of valves)for(const wind of windCases){
    for(const valveLead of [false,true])rows.push(run({payloadKg,wind,valveRiseTime,valveFallTime,valveLead}));
  }
  console.log(rows.length+' / 216 runs');
}
const pairs=[];
for(let i=0;i<rows.length;i+=2){
  const a=rows[i],b=rows[i+1];
  assert.equal(a.initialUsableKg,b.initialUsableKg);
  if(a.completed&&b.completed)pairs.push([a,b]);
}
const profile=Array.from({length:18},(_,i)=>run({length:i+7}));
const comparison=[];
for(const design of ['stock','sprint'])for(const gasModel of ['heos','adiabatic'])
  for(const path of ['corridor','hop'])comparison.push(run({design,gasModel,path}));
const a=rows.filter(r=>!r.valveLead),b=rows.filter(r=>r.valveLead);
const paired={cases:pairs.length,baseline:summary(pairs.map(p=>p[0])),lead:summary(pairs.map(p=>p[1])),
  lowerMiss:pairs.filter(([x,y])=>x.errorM>y.errorM).length};
const report={modelBuildId:MODEL_BUILD_ID,modelVersion:MODEL_VERSION,protocol:AIR_ROUTE_PROTOCOL,
  scope:'Finite 10 m hops. Same deck in a static city. Airborne time excludes wheel contact. Quantiles of successful flights only.',
  settings,baseline:summary(a),lead:summary(b),paired,rows,comparison,profile};
assert.ok(b[0].completed&&b[0].errorM<.04&&b[0].remainingKg>20);
mkdirSync('qa/release-2.0',{recursive:true});
writeFileSync('qa/release-2.0/short-hops.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(paired));
