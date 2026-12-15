import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {executeExperiment} from '../dist/experiment-records.js';
import {STOCK,DESIGNS,SWEEP_KEYS,DESIGN_FIELDS,designBounds,sweepValues,trialProtocol,volumeSummary,sweepDesign,compareDesigns,designCSV,runDesignTrial} from '../dist/design-study.js';
import {chooseChannel} from '../dist/design-charts.js';

const env={initialRollDeg:-33,altitudeM:7,windMps:-18,gustMps:4,gasModel:'heos'};
for(const bad of [{altitudeM:1},{windMps:31},{initialRollDeg:90},{gustMps:-1},{gustMps:1.01}])assert.throws(()=>trialProtocol(bad));
for(const key of SWEEP_KEYS){
  const {step}=DESIGN_FIELDS[key],[min,max]=designBounds(key);
  const values=sweepValues(STOCK,key);
  assert.equal(values[0],min);assert.equal(values.at(-1),max);
  assert.ok(values.includes(STOCK[key]));
  assert.ok(values.length===7||values.length===8);
  assert.ok(values.every((n,i)=>(!i||n>values[i-1])&&Math.abs((n-min)/step-Math.round((n-min)/step))<1e-7));
}
assert.throws(()=>sweepValues(STOCK,'dryMass'));
const saved=structuredClone(DESIGNS.endurance),progress=[];
const test=sweepDesign(saved,'tankLitres',env,(n,total)=>progress.push([n,total]));
assert.deepEqual(saved,DESIGNS.endurance);
assert.deepEqual(progress,Array.from({length:8},(_,i)=>[i+1,8]));
const [small,candidate,bigger]=test.rows;
assert.equal(small.value,200);assert.equal(candidate.value,475);
assert.ok(small.touchS<candidate.touchS&&candidate.touchS<6);
assert.equal(bigger.touchS,null);assert.equal(bigger.space.status,'exceeds');
assert.equal(candidate.space.status,'uncertain');
assert.ok(volumeSummary(DESIGNS.endurance).excessL>800);
assert.equal(volumeSummary(DESIGNS.survey).conflicts.length,4);
for(const row of test.rows){
  assert.equal(row.status,'completed');
  assert.equal(row.params.liftNozzleMax,saved.liftNozzleMax);
  assert.equal(row.params.tankLitres,row.value);
  assert.ok(Math.abs(row.params.dryMass-small.params.dryMass-.30*(row.value-small.value))<1e-8);
}
const pair=compareDesigns(STOCK,{...saved,tankLitres:candidate.value},env);
const {cases,protocol}=pair.designStudy;
assert.equal(cases[1].metrics.touchS,candidate.touchS);
assert.equal(protocol.windMps,-18);assert.equal(protocol.gustMps,4);
assert.equal(chooseChannel(cases),'y');
assert.ok(designCSV(pair.designStudy).includes('initial_y_m,initial_roll_deg,wind_mps,gust_mps'));
for(const record of pair.records){
  assert.equal(record.initialSnapshot.physical.state._wind.directionDeg,270);
  assert.equal(record.initialSnapshot.physical.state._wind.gustPeriodS,2.5);
  const result=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
  assert.equal(result.reproduction.status,'matched');
}
const level=runDesignTrial(STOCK,{initialRollDeg:0,windMps:0,supplyMode:'bench'});
assert.ok(Math.abs(level.metrics.firstRecoveryS)<1e-9);
console.log('PASS constrained one-factor sweeps, mass, space, disturbances, matched A/B playback and inclusive 0.4 s recovery');
