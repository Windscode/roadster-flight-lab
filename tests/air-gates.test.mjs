import assert from 'node:assert/strict';
import {AIR_GATES} from '../dist/air-gates.js';
import {GatePass,apertureMargin,lateralAxis} from '../dist/air-passages.js';
import {routeSettings,planAirRoute,AIR_ROUTE_STATIONS} from '../dist/air-route.js';
import {studyRoute,gateCsv} from '../dist/air-study.js';
import {trialCar,TowerTrial,releaseDistance} from '../dist/tower-trial.js';
import {TOWER_COURSES} from '../dist/tower-courses.js';
import {RoadsterSim} from '../dist/physics.js';
import {parseExperimentArchive,executeExperiment} from '../dist/experiment-records.js';
import {cueTrial} from './tower-inputs.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,[a,b].join(' != '));
const sample=(g,d,h=0,v=0)=>({x:g.x,y:g.y+v,z:g.z,[g.normal]:g[g.normal]+d,[lateralAxis(g)]:g[lateralAxis(g)]+h});
for(const g of AIR_GATES){
  // Continuous segment intersection must not depend on centre sampling.
  // Include the adverse case where the whole crossing happens in one step.
  for(const sign of [-1,1]){
    const pass=new GatePass({gate:g,sign,y:g.y});
    const a=sample(g,-g.length*sign,0,1),b=sample(g,g.length*sign,4,1);
    pass.advance(a,b,22,.1);
    assert.equal(pass.reason,'passed');
    near(pass.entry.step,21.25);near(pass.center.step,21.5);near(pass.exit.step,21.75);
    near(pass.center.forwardMps,20*g.length);
    near(pass.center.offsetM,Math.sqrt(5));
    near(pass.minMarginM,g.width/2-3-2.8);
  }
  const pass=()=>new GatePass({gate:g,sign:1,y:g.y});
  const short=pass();short.advance(sample(g,0),sample(g,g.length),1,.1);
  assert.equal(short.entry,null);
  const backwards=pass();
  backwards.advance(sample(g,-g.length),sample(g,.1),1,.1);
  backwards.advance(sample(g,.1),sample(g,-.1),2,.1);
  assert.equal(backwards.reason,'gate-reversed');
  const low=pass();
  low.advance(sample(g,-g.length),sample(g,g.length,0,g.bottom-g.y),1,.1);
  // The trajectory may still be clear when clipped to the footprint.
  assert.equal(low.reason,(g.y-g.bottom)*.25<2.8?'gate-margin':'passed');
  const skim=pass(),offset=g.width/2-2.799;
  skim.advance(sample(g,-g.length,offset),sample(g,g.length,offset),2,.02);
  assert.equal(skim.reason,'gate-margin');
  assert.ok(apertureMargin(g,sample(g,0,offset))<0);
}
assert.equal(AIR_GATES.length,11);
for(const via of [null,'G01',['G00'],['G01','G01'],['G01','G02','G03','G04'],Array(1)])
  assert.throws(()=>routeSettings({via}),/gate-list/);
assert.throws(()=>routeSettings({via:['G04'],path:'hop'}),/gate-hop/);
assert.throws(()=>trialCar({code:'G13'}),/tower-course/);
assert.throws(()=>trialCar({wind:'toString'}),/trial-wind/);
near(releaseDistance(2,1.35,2.7),2/1.35);
near(releaseDistance(-3,1.35,2.7),-9/5.4-2.7/(2*1.35**2));
for(const {id,from,to,gate,sign} of TOWER_COURSES){
  const {sim,start,goal,world}=trialCar({code:gate.code,sign});
  assert.equal(sim.scenario,id);assert.deepEqual(start.ground,from);assert.deepEqual(goal.ground,to);
  const plan=planAirRoute(sim,to,{via:[gate.code],ceilingM:90},world);
  const pass=plan.segments.filter(s=>s.passage);
  assert.equal(pass.length,1);assert.equal(pass[0].passage.sign,sign);
  for(const s of plan.segments.slice(1))assert.equal(world.hit(s.a,s.b,plan.radiusM),null);
}
const current=new RoadsterSim();current.reset('city');
assert.throws(()=>planAirRoute(current,AIR_ROUTE_STATIONS[8],{via:['G01'],ceilingM:20}),/gate-ceiling/);
const multi=planAirRoute(current,AIR_ROUTE_STATIONS.find(s=>s.id==='forge'),{via:['G01','G02','G03'],ceilingM:63});
assert.deepEqual(multi.segments.filter(s=>s.passage).map(s=>s.passage.gate.code),['G01','G02','G03']);
near(multi.segments.find(s=>s.passage?.gate.code==='G03').passage.y,62.6);
const loop=planAirRoute(current,AIR_ROUTE_STATIONS.find(s=>s.id==='weave'),{via:['G01']});
assert.equal(loop.segments.filter(s=>s.passage).length,1);
console.log('PASS 22 surveyed approaches, segment sweeps, margin, altitude and turnback rules');

const {sim,course}=trialCar();
const snapshot=sim.exportState();
const article=studyRoute({snapshot,destination:course.to,settings:{via:[course.gate.code]}});
assert.deepEqual(sim.exportState(),snapshot);
const {flight,free,finite}=article.runs;
assert.ok(flight.report.completed&&free.report.completed);
assert.ok(flight.report.gates.length===1);
assert.equal(finite.report.reason,'low-lift');
assert.equal(finite.report.gates.length,0);
assert.ok(flight.events.find(e=>e.name==='gate-exit').marginM>4);
assert.ok(flight.report.gates[0].center.offsetM<.18);
assert.ok(gateCsv(article).includes('flight,G04,1,'));
console.log('PASS paired route and onboard counterfactual, real crossing data');

const {trial}=cueTrial({code:'G07',sign:-1,wind:'squall'},42);
assert.equal(trial.status,'completed');
assert.ok(trial.snapshot().precise);
const [record]=parseExperimentArchive(JSON.stringify(trial.record));
assert.deepEqual(record.events.filter(e=>e.type?.startsWith('tower_')).map(e=>e.type),
  ['tower_entry','tower_center','tower_exit','tower_touchdown','tower_result']);
const replay=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
assert.equal(replay.reproduction.status,'matched');
const early=new TowerTrial(trialCar());
assert.ok(!early.command('land'));
assert.ok(early.command('flight'));
for(let i=0;i<500;i++){
  const input=early.beforeStep({});
  early.afterStep(early.sim.advanceFixed(input,1/120),input);
}
assert.ok(early.command('land'));
while(early.active){
  const input=early.beforeStep({});
  early.afterStep(early.sim.advanceFixed(input,1/120),input);
}
assert.equal(early.reason,'gate-missed');
console.log('PASS player cues at 350 ms delay in gusts, exact replay, premature landing rejected');
