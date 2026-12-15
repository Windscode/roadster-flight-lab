import assert from 'node:assert/strict';
import {ExperimentRecorder} from '../dist/experiment-records.js';
import {RoadsterSim} from '../dist/physics.js';
import {buildTape,exampleRecord} from '../dist/review-solver.js';
import {streetFrame} from '../dist/review-street.js';
import {streetOffset} from '../dist/review-city.js';
import {HZ} from '../dist/review-tape.js';

const sim=new RoadsterSim();
sim.reset('traffic');
const recorder=new ExperimentRecorder({getSim:()=>sim});
recorder.start();
const snapshot=t=>({cars:sim.trafficTransforms(1),time:t.simTime,surface:t.roadSurface.preset});
const reference=[snapshot(sim.telemetry())];
for(let i=0;i<420;i++){
  if(i===220)sim.setRoadSurface('wet');
  if(i===305)sim.reset('free');
  if(i===370)sim.reset('traffic');
  const input={throttle:.43};
  recorder.beforeStep(input);
  const t=sim.advanceFixed(input,1/HZ);
  recorder.afterStep(t,t.driverInput);
  reference.push(snapshot(t));
}
const tape=buildTape(recorder.finish());
assert.equal(tape.verdict.status,'matched');
let cars=0;
const max={clock:0,offset:0,steer:0,spin:0,suspension:0,brake:0};
const near=(key,delta,limit)=>{
  max[key]=Math.max(max[key],Math.abs(delta));
  assert.ok(max[key]<limit,key+' '+delta);
};
for(let k=tape.steps;k>=0;k--){
  const r=reference[k],s=streetFrame(tape,k);
  near('clock',s.time-r.time,1e-11);assert.equal(s.surface,r.surface);
  if(!r.cars){assert.equal(s.traffic,null);continue;}
  assert.equal(s.traffic.length,18);
  for(const [i,c] of s.traffic.entries()){
    const v=r.cars[i];cars++;
    for(const key of ['id','kind','signal'])assert.equal(c[key],v[key]);
    for(const axis of ['x','y','z'])near('offset',c.position[axis]-v.position[axis],.00008);
    near('steer',c.steer-v.steer,.00005);
    near('spin',Math.sin((c.wheelAngle-v.wheelAngle)/2)*2,.00005);
    for(let j=0;j<4;j++)near('suspension',c.suspension[j]-v.suspension[j],.0000051);
    near('brake',c.brake-v.brake,.000123);
  }
}
assert.ok(cars>6000);
console.log('Service fleet across resets and surface changes',cars,max);
for(const kind of ['roll','pitch','wet']){
  const t=buildTape(exampleRecord(kind));
  let fan=0;
  const offsets=[];
  for(let i=0;i<=t.steps;i++){
    const v=streetOffset(t,i,1.7);
    assert.ok(v.length()>7&&v.y>0);
    if(i){
      fan+=36/HZ*t.c.fan[i]/100;
      assert.ok(v.distanceTo(offsets[i-1])<.6,'Camera spun with '+kind+' at '+i);
    }
    assert.ok(Math.abs(fan-streetFrame(t,i).fan)<1e-7);
    offsets.push(v);
  }
  for(let i=t.steps;i>=0;i--)assert.ok(streetOffset(t,i,1.7).equals(offsets[i]));
}
console.log('Deterministic camera and fan phase, including reversed and inverted flight');
