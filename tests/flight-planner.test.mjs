import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {approachBatch,approachCSV,approachPlan,selectApproach,planSettings,runApproach} from '../dist/flight-planner.js';
import {DESIGNS} from '../dist/design-study.js';
import {validateCityFlightResult,bestCityFlight,parseCityFlightArchive} from '../dist/city-flight-challenge.js';
import {CityFlightReview} from '../dist/city-flight-review.js';
import {executeExperiment} from '../dist/experiment-records.js';

const {sprint,stock,endurance}=DESIGNS;
const createSim=s=>new RoadsterSim(s.params,{world:s.worldType});
const close=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,a+' vs '+b);
for(const bad of [{surface:'water'},{speedMps:Infinity},{speedMps:0},{descentOffsetM:15},{descentOffsetM:NaN}]){
 assert.throws(()=>planSettings(bad),RangeError);
}
assert.throws(()=>runApproach(sprint,{},'force landing'),RangeError);
assert.throws(()=>approachPlan(sprint,{},'boost'),RangeError);
const trial=approachBatch(sprint,{},'compare');
const [hover,roll]=trial.cases;
assert.equal(hover.metrics.status,'failed');
assert.equal(hover.metrics.reason,'hard_or_tilted_landing');
assert.equal(roll.metrics.status,'completed');
assert.equal(roll.metrics.screened,true);
assert.ok(roll.metrics.touchdownMps>-.8&&roll.metrics.touchdownMps<-.1);
assert.ok(roll.metrics.touchForwardMps>4&&roll.metrics.rollOutM>1);
assert.ok(roll.metrics.gateCgM>11.8&&roll.metrics.gateCgM<12.4);
assert.ok(roll.metrics.usableKg>25);
assert.ok(roll.metrics.gasUsedKg<hover.metrics.gasUsedKg);
assert.equal(roll.record.liveExperiment.initialSnapshot.stateLabel,hover.record.liveExperiment.initialSnapshot.stateLabel);
const trim=roll.commandMarks.find(m=>m.name==='descent');
assert.ok(trim.zM>=283&&trim.zM<283.2);
const source=approachCSV(trial).trim().split('\n');
assert.equal(source.length,trial.cases.reduce((n,x)=>n+x.series.length,1));
assert.equal(source[0].split(',').length,25);
assert.ok(source.every(line=>line.split(',').length===source[0].split(',').length));
for(const c of trial.cases){
 const {record:r,metrics:m}=c;
 validateCityFlightResult(r);
 assert.deepEqual(parseCityFlightArchive(JSON.stringify(r)).records[0],JSON.parse(JSON.stringify(r)));
 assert.equal(r.attemptClass,'practice');
 assert.ok(!bestCityFlight([r],r.task,r.conditionsLabel));
 assert.ok(r.summary.externalSupplyKg===0);
 assert.ok(c.series.every((s,i)=>s.step===i*6||s.step===r.stepCount));
 assert.ok(c.series.every((s,i)=>i===0||c.series[i-1].usableKg>=s.usableKg));
 close(m.gasUsedKg+m.usableKg,m.initialUsableKg);
 close(m.gasUsedKg,r.summary.onboardDischargedKg);
 assert.equal(c.series.at(-1).step,r.stepCount);
 const replay=await executeExperiment(r.liveExperiment,{createSim,yieldEvery:0});
 assert.equal(replay.reproduction.status,'matched');
 const review=new CityFlightReview(r,{createSim,yieldEvery:0});
 await review.seekStep(0);
 assert.throws(()=>review.advance(13),RangeError);
 const physicalStart=review.sim.exportState();
 for(let i=0;i<24;i++)review.advance(6);
 const intermediate=review.sim.exportState();
 await review.seekStep(0);
 assert.deepEqual(review.sim.exportState(),physicalStart);
 await review.seekStep(144);
 assert.deepEqual(review.sim.exportState(),intermediate,'scrub and continuous playback use the same physical steps');
 for(let i=0;i<r.stepCount&&!review.state.complete;i++)review.advance(i%9+1);
 assert.equal(review.state.reproduction.status,'matched');
 assert.equal(review.state.displayedStep,r.stepCount);
}
const base=runApproach(stock);
assert.equal(base.metrics.status,'failed');
assert.equal(base.metrics.usableKg,0);
const depleted=runApproach({...sprint,initialPressureBar:350});
assert.equal(depleted.metrics.status,'completed');
assert.equal(depleted.metrics.screened,false,'task completion does not imply a gas reserve');
assert.notEqual(depleted.metrics.cutoffS,null);
assert.equal(selectApproach('roads',[roll]),null,'missing second surface cannot win');
const wet=runApproach(sprint,{surface:'wet'});
assert.equal(wet.metrics.screened,true);
assert.ok(wet.metrics.rollOutM>roll.metrics.rollOutM+.5);
assert.equal(selectApproach('roads',[roll,wet]).value,3);
const picked=selectApproach('pressure',[depleted,roll]);
assert.equal(picked.value,500);
console.log(JSON.stringify(trial.cases.map(x=>x.metrics)));
if(process.argv.includes('--sweep')){
 for(const mode of ['roads','pressure']){
  const batch=approachBatch(sprint,{},mode);
  assert.equal(batch.selection.value,mode==='roads'?-2:400);
  assert.equal(batch.cases.length,mode==='roads'?12:8);
  for(const c of batch.cases){
   const replay=await executeExperiment(c.record.liveExperiment,{createSim,yieldEvery:0});
   assert.equal(replay.reproduction.status,'matched');
  }
  console.log(JSON.stringify({mode,selection:batch.selection,reproduced:batch.cases.length}));
 }
 const [h,r]=approachBatch(endurance,{},'compare').cases;
 assert.ok(h.metrics.screened&&r.metrics.screened&&h.metrics.gasUsedKg>r.metrics.gasUsedKg);
 assert.ok(h.space.excessL>840);
}
