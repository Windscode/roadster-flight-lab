import assert from 'node:assert/strict';
import {STRIP,measureStrip,stopPrediction} from '../dist/jump-course.js';
import {JumpRun,prepareJump} from '../dist/jump-run.js';
import {jumpCue,jumpProfile} from '../dist/jump-cues.js';
import {driveJump} from './jump-inputs.mjs';
import {buildTape} from '../dist/review-solver.js';
import {compareClocks,stepAt} from '../dist/review-tape.js';
import {parseExperimentArchive} from '../dist/experiment-records.js';
import {courseLog} from '../dist/tower-log.js';

const point=(m,y=2.2,x=0)=>({x,y,z:m+STRIP.startZ});
assert.throws(()=>prepareJump('rain'),/jump-surface/);
const run=new JumpRun(prepareJump());
assert.equal(run.active,false);
assert.equal(run.t.supplyMode,'finite');
assert.ok(Math.abs(run.t.energyKWh-.32)<1e-12);
assert.equal(run.action,'forward');
assert.equal(run.command('flight'),false);
assert.equal(run.command('land'),false);
assert.equal(run.sim.params.gasModel,'heos');
assert.equal(run.sim.params.tankLitres,600);
assert.equal(run.sim.params.initialPressureBar,500);
assert.equal(run.sim.params.dryMass,1222);
assert.equal(run.distanceM,0);
assert.equal(stopPrediction({...run.t,velocity:{z:10}},10),4);
assert.ok(jumpProfile(run).includes('stroke-dasharray'));
const before=run.sim.exportState();
assert.equal(jumpCue(run).kind,'ready');
assert.deepEqual(run.sim.exportState(),before);

const light=measureStrip(point(70,1),point(74,3),41);
assert.equal(light.entry.step,40.25);assert.equal(light.min,1.5);assert.equal(light.reason,null);
assert.equal(measureStrip(point(78),point(79,1.49),50).reason,'low');
assert.equal(measureStrip(point(86),point(87,3.51),51).reason,'high');
assert.equal(measureStrip(point(80),point(80,2,2.51),101).reason,'outside');
assert.equal(measureStrip(point(88),point(90),120).exit.step,119.5);
assert.equal(measureStrip(point(90),point(92),1),null);

const log=courseLog('jump'),tapes=[];
for(const id of ['dry','wet']){
  const {run:q,stats}=driveJump(id,{delay:.2});
  const s=q.snapshot();
  assert.equal(s.status,'completed',JSON.stringify(s));
  assert.equal(s.precise,true);
  assert.ok(s.entry.y>1.5&&s.exit.y>1.5);
  assert.ok(s.departure.step<s.entry.step&&s.entry.step<s.landing.step&&s.landing.step<s.exit.step);
  assert.ok(s.exit.step<s.touchdown.step&&s.touchdown.step<s.rollout.step&&s.rollout.step<s.brake.step);
  assert.ok(s.touchdown.normalMps>-.5&&s.touchdown.normalMps<0);
  assert.ok(s.usedWh>0&&s.usedWh<320&&s.usedKg>120&&s.usedKg<175);
  assert.ok(s.pressureBar>50);assert.equal(s.externalKg,0);
  assert.ok(stats.events<10,'No rapid cue switching');
  assert.equal(q.command('land'),false);
  assert.equal(log.info(q).best,null);
  assert.equal(log.submit(s).faster,true);
  assert.equal(log.submit({...s,timeS:s.timeS+2}).best.seconds,s.timeS);
  const [record]=parseExperimentArchive(JSON.stringify(q.record));
  assert.equal(record.stepCount,q.steps);
  assert.deepEqual(record.events.filter(e=>e.kind==='command').map(e=>e.method),
    ['setStabilizationMode','setMode','startManeuver']);
  assert.equal(record.events.find(e=>e.type==='jump_result').detail.status,'completed');
  // Imported timing events are evidence, never a source of playback state.
  record.events.find(e=>e.type==='jump_entry').detail.step=42;
  const tape=buildTape(record);
  assert.equal(tape.verdict.status,'matched');assert.equal(tape.strip,id);
  for(const kind of ['entry','exit']){
    assert.equal(tape.events.find(e=>e.kind===kind).step,Math.ceil(s[kind].step));
  }
  assert.ok(tape.events.some(e=>e.kind==='stop'));
  tapes.push(tape);
  console.log('180 m',id,s.timeS,s.errorM,s.touchdown.normalMps,s.usedWh,s.usedKg);
}
const aligned=compareClocks(tapes,'entry');
assert.notEqual(aligned.offsets[0],aligned.offsets[1]);
for(const [i,tape] of tapes.entries()){
  const k=stepAt(tape,aligned,i,0);
  assert.ok(tape.c.z[k-1]<STRIP.entryM+STRIP.startZ&&tape.c.z[k]>=STRIP.entryM+STRIP.startZ);
}

for(const [arm,land,brake,reason] of [[32,85,180,'hard'],[52,85,180,'low'],[44,82,198,'long']]){
  const {run:q}=driveJump('dry',{delay:0,takeoff:arm,landing:land,brake,hz:120});
  assert.equal(q.status,'failed');
  assert.equal(q.reason,reason);
  assert.equal(q.record.reason,reason);
  if(reason==='hard'){
    assert.ok(q.touchdown.normalMps< -1.4);
    assert.ok(q.t.pressureBar<=50.1);
    assert.equal(buildTape(q.record).verdict.status,'matched');
  }
}
console.log('PASS finite drive–air–brake, independent gates and failure replays');
