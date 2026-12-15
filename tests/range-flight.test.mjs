import assert from 'node:assert/strict';
import {airframePreset,AirframeSim} from '../dist/airframe-lab.js';
import {TEST_PLANS,RANGE,targetAt,flightPlan} from '../dist/range-program.js';
import {sensorDefaults,sensorCsv} from '../dist/frame-sensing.js';
import {surveyDeck} from '../dist/range-survey.js';
import {RoadsterSim} from '../dist/physics.js';
import {RangeTrial} from '../dist/range-flight.js';
import {RangeRecording,rangeCSV,calculateRange,rangePair,replayRangeMeasurements,validateRangeRecord} from '../dist/range-record.js';

const copy=x=>JSON.parse(JSON.stringify(x));
const close=(a,b,d=1e-7)=>assert.ok(Math.abs(a-b)<d,`${a} != ${b}±${d}`);
const balanced=airframePreset();
const make=(name,edits={},design=balanced)=>({design,program:{...TEST_PLANS[name],...edits}});
const solve=recipe=>calculateRange(recipe);
const agreement=track=>{
  const source=copy(track.record);
  const replay=calculateRange(null,source);
  assert.equal(replay.verdict,'matched');
  assert.deepEqual(copy(replay.frames),copy(track.frames));
  assert.equal(track.record.samples.at(-1).step,track.frames.length-1);
  assert.ok(JSON.stringify(source).length<12*1024*1024);
  return source;
};

const p=TEST_PLANS.traverse;
for(const time of [-5,0,p.duration,p.duration+1]){
  const {position:a,velocity:v,acceleration:b}=targetAt(p,time);
  close(a.y,1);close(a.z,time>0?p.z:0);
  for(const k of ['x','y','z']){close(v[k],0);close(b[k],0);}
}
for(let i=1;i<60;i++){
  const t=p.duration*i/60,h=.0001;
  const u=targetAt(p,t+h),m=targetAt(p,t),l=targetAt(p,t-h);
  for(const k of ['x','y','z']){
    close((u.position[k]-l.position[k])/(2*h),m.velocity[k]);
    close((u.velocity[k]-l.velocity[k])/(2*h),m.acceleration[k]);
  }
}

const world=new RoadsterSim().getWorldGeometry();
assert.ok(surveyDeck(world).clear);
assert.equal(surveyDeck(world.filter(o=>o.id!=='ground')).clear,false);
assert.deepEqual(surveyDeck([...world,{id:'intruder',type:'box',position:[23,11,0],quaternion:[0,.70710678,0,.70710678],size:[1,1,4]}]).conflicts,['intruder']);
const ordinary=new AirframeSim(balanced);
assert.throws(()=>ordinary.advanceFixed({tracking:{x:0,y:0,z:0}}));
const first=solve(make('hop'));
const r=first.record.summary;
assert.equal(r.reason,'landed');
close(first.frames[0].mass-ordinary.props.massKg,32);
close(first.frames[0].mass-r.massKg,r.onboardKg);
assert.equal(r.externalKg,0);
assert.ok(r.airKg>90&&r.airKg<92&&r.targetOffsetM<.01);
assert.equal(r.preload.legs.length,4);
for(const f of r.preload.legs)close(f,first.frames[0].mass*ordinary.params.gravity/4,.01);
assert.equal(r.events[1].step,120);
assert.equal(first.frames[119].air,0);
assert.ok(r.contact.touchTimeS<=r.contact.timeS&&r.contact.touchTimeS>r.contact.timeS-RANGE.dt);
assert.ok(r.contact.step<r.steps-70);
assert.ok(r.lift.step<r.cut.step&&r.cut.step<r.contact.step);
assert.equal(first.frames.at(-1).loaded,4);
const saved=agreement(first);
const table=rangeCSV(first).trim().split('\r\n').map(x=>x.split(','));
assert.equal(table.length,first.frames.length+1);
assert.ok(table.every(row=>row.length===table[0].length));
assert.ok(table[0].includes('FR_N')&&table[0].includes('command_lift-FR_N'));

const [a,b]=rangePair(make('traverse'),'attitude').map(solve);
for(const x of [a,b]){
  const s=x.record.summary;
  assert.equal(s.reason,'landed');
  close(x.frames[0].mass,s.massKg);
  assert.equal(s.onboardKg,0);assert.ok(s.externalKg>180);
  assert.ok(s.impact.verticalMps>=-RANGE.normalMps&&s.impact.count>=4);
}
assert.ok(a.record.summary.airKg-b.record.summary.airKg>18);
assert.ok(a.record.summary.targetOffsetM>.9&&b.record.summary.targetOffsetM<.02);
assert.ok(b.record.summary.impact.verticalMps<b.record.summary.contact.verticalMps-.2);
const tilted=make('hop',{control:'vector',sensors:sensorDefaults()});
const [optical,fusion]=rangePair(tilted,'observer').map(solve);
assert.equal(optical.record.summary.reason,'tilt');
assert.equal(fusion.record.summary.reason,'landed');
assert.ok(fusion.record.summary.targetOffsetM<.1);
const sensed=agreement(fusion);
let observations=0;
replayRangeMeasurements(sensed,(step,obs)=>{
  const f=fusion.frames[step];
  const e=Math.hypot(...['x','y','z'].map(k=>f.position[k]-obs.fusion.position[k]));
  close(e,f.positionEstimateErrorM,1e-11);observations++;
});
assert.equal(observations,sensed.summary.steps+1);
assert.ok(sensorCsv(sensed).includes('gyro.x'));
const invalid=copy(sensed);invalid.sensorLog.optical[0][1]++;
assert.throws(()=>validateRangeRecord(invalid),/optical/);
const [healthy,faulty]=rangePair(make('hop',{loss:{step:137,id:'lift-FL',scale:0}}),'failure').map(solve);
assert.equal(healthy.record.summary.reason,'landed');
assert.notEqual(faulty.record.summary.reason,'landed');
assert.equal(faulty.record.summary.events.find(e=>e.kind==='fault').step,257);
assert.equal(faulty.frames[258].nozzles.find(n=>n.id==='lift-FL').health,0);
const crosswind=solve(make('hop',{wind:12})).record.summary;
close(crosswind.totals.windWorkJ-crosswind.totals.dragWorkJ,crosswind.totals.aeroLossJ,2e-6);
assert.ok(crosswind.totals.windWorkJ>500);

const drop=solve(make('drop'));
assert.equal(drop.record.summary.reason,'supported');
assert.equal(drop.record.summary.airKg,0);
close(drop.record.summary.contact.verticalMps,-Math.sqrt(.7*ordinary.params.gravity),.001);
const failed=solve(make('drop',{height:.18,drop:{pitch:-6,vx:1.2,vz:1.5}},airframePreset('offset')));
assert.equal(failed.record.summary.failure.id,'load-2');
const tipping=solve(make('hop',{},airframePreset('overload')));
assert.ok(tipping.record.summary.commandS<0&&tipping.record.summary.reason==='strike');
assert.equal(tipping.record.summary.airKg,0);
const bad=solve(make('drop',{height:0,drop:{roll:15}}));
assert.equal(bad.record.summary.reason,'initial-contact');agreement(bad);
for(const [key,value] of [['wind',17],['duration',Infinity],['loss',{step:-1,id:'lift-FL',scale:.5}],['x',13],['control','eval']]){
  assert.throws(()=>flightPlan({...p,[key]:value},balanced),RangeError);
}

const pilot=new RangeRecording(make('survey'));
while(!pilot.done){
  const now=pilot.trial.time;
  pilot.tick({x:0,y:0,z:now>1.6&&now<4.5?1:0,land:now>6.1});
}
const manual=pilot.pack();
assert.equal(manual.summary.reason,'landed');
assert.ok(manual.inputs.length===4&&manual.summary.targetOffsetM<.25);
agreement({record:manual,frames:pilot.frames});
const stopped=new RangeRecording(make('survey'));
for(let i=0;i<235;i++)stopped.tick();
assert.throws(()=>stopped.pack());
stopped.end();agreement({record:stopped.pack(),frames:stopped.frames});
for(const edit of [
  x=>x.inputs[0].input.x=2,x=>x.inputs[0].input.z=1,x=>x.inputs[0].step++,
  x=>x.inputs.push(copy(x.inputs[0])),x=>x.sampleHz=60,x=>x.summary.steps=1e6,x=>x.samples.splice(1,4),
  x=>x.samples[0].velocity.x=NaN,x=>x.design.gasModel='any',x=>x.schema='other'
]){
  const bad=copy(saved);edit(bad);assert.throws(()=>validateRangeRecord(bad));
}
const altered=copy(saved);altered.samples[6].position.y+=.01;
const fresh=calculateRange(null,altered);
assert.equal(fresh.verdict,'changed');
close(fresh.record.samples[6].position.y,saved.samples[6].position.y);
altered.modelBuildId='0'.repeat(64);
assert.throws(()=>calculateRange(null,altered),/different build/);
assert.equal(calculateRange(null,altered,{allowRecompute:true}).verdict,'recomputed');

for(const [pressure,control,name] of [[150,'level','hop'],[250,'vector','traverse']]){
  const q=new RangeTrial({...balanced,initialPressureBar:pressure,gasModel:'ideal50'},
    {...TEST_PLANS[name],mode:'finite',control});
  q.start();while(q.active)q.step();
  assert.ok(['stroke','hard','early'].includes(q.reason));
  assert.ok(q.field.maxIterations<32&&q.field.maxError<=1e-5);
}
const fine=new RangeTrial(balanced,TEST_PLANS.hop,{slices:16});
fine.start();while(fine.active)fine.step();
assert.equal(fine.result().reason,r.reason);
close(fine.result().targetOffsetM,r.targetOffsetM,.002);
close(fine.result().contact.verticalMps,r.contact.verticalMps,.02);
console.log('PASS field · takeoff, four feet, valve lag, wind work, failure, tilt preview, optical/fused, manual replay and file checks');
