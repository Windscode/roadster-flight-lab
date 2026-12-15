import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {RoadsterSim} from '../dist/physics.js';
import {AirPilot,AIR_FLIGHT_LIMIT_S} from '../dist/air-pilot.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {planAirRoute,AIR_ROUTE_STATIONS} from '../dist/air-route.js';
import {EXPERIMENT_LIMITS,ExperimentRecorder,compactExperiment,parseExperimentArchive,
  executeExperiment,validateExperimentRecord} from '../dist/experiment-records.js';

const sim=new RoadsterSim();
sim.reset('city');
let record;
const rec=new ExperimentRecorder({getSim:()=>sim,onFinish:r=>record=r});
rec.start();
for(let i=0;i<EXPERIMENT_LIMITS.events-3;i++)rec.event('switch',{i});
// This real command fills the penultimate slot. The record must still
// include its effect and exactly one terminal marker without recursion.
sim.setMode('hover');
assert.ok(!rec.active);
assert.equal(record.status,'limit');
assert.equal(record.events.length,EXPERIMENT_LIMITS.events);
assert.equal(record.events.at(-2).method,'setMode');
assert.equal(record.events.at(-1).type,'record_finish');
validateExperimentRecord(record);
console.log('PASS event capacity boundary preserves the triggering command and closes once');

sim.reset('city');
const wind={speedMps:20,gustMps:9,directionDeg:90,gustPeriodS:2};
assert.ok(sim.setWind(wind));
const plan=planAirRoute(sim,AIR_ROUTE_STATIONS.find(p=>p.id==='forge'),{
  via:['G01','G02','G03'],ceilingM:80,speedMps:3
});
assert.ok(plan.durationS>300&&plan.durationS<AIR_FLIGHT_LIMIT_S);
assert.ok(AIR_FLIGHT_LIMIT_S<EXPERIMENT_LIMITS.durationS);
rec.start({name:'Long flight',kind:'air-transit'});rec.event('air_plan',plan);
const pilot=new AirPilot(sim,plan);
while(!pilot.reason&&rec.active){
  const command=pilot.beforeStep(),input=rec.beforeStep(command),t=sim.advanceFixed(input,1/120);
  rec.afterStep(t,input);pilot.afterStep(t);
}
assert.equal(pilot.reason,'arrived');
assert.equal(pilot.gateLog.length,3);assert.ok(rec.active);
rec.event('air_result',pilot.report());rec.finish('completed',pilot.reason);
const text=JSON.stringify(record),bytes=Buffer.byteLength(text);
assert.ok(bytes>12*1024**2&&bytes<EXPERIMENT_LIMITS.importBytes);
const [full]=parseExperimentArchive(text);
const compact=compactExperiment(full);
assert.deepEqual(compact.inputRuns,full.inputRuns);
assert.deepEqual(compact.appliedInputRuns,full.appliedInputRuns);
assert.ok(compact.sampling.decimated);
const runs=[];
for(const copy of [full,compact]){
  const result=await executeExperiment(copy,{createSim:p=>new RoadsterSim(p.params,{world:p.worldType}),yieldEvery:0});
  assert.equal(result.reproduction.status,'matched');
  assert.equal(result.samples.length,record.samples.length);
  runs.push({bytes:Buffer.byteLength(JSON.stringify(copy)),samples:copy.samples.length,
    replaySamples:result.samples.length,verdict:result.reproduction.status});
}
const report={modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,status:'passed',
  settings:plan.settings,wind,raw:pilot.report(),runs};
mkdirSync('qa/release-2.0',{recursive:true});
writeFileSync('qa/release-2.0/long-flight.json',JSON.stringify(report,null,2)+'\n');
console.log('PASS full and compact recording replays',pilot.steps,'steps',runs);
