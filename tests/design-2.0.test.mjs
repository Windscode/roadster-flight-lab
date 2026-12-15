import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {RoadsterSim,DEFAULT_PARAMS} from '../dist/physics.js';
import {DESIGNS,STOCK,buildDesign,assessDesign,compareDesigns,runDesignTrial,designCSV} from '../dist/design-study.js';
import {tankReference} from '../dist/air-reference.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import {validateExperimentRecord,executeExperiment} from '../dist/experiment-records.js';
import {captureTaskSettings,restoreTaskSettings} from '../dist/task-setting-scope.js';

const {stock,agile,survey,compact}=DESIGNS;
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,JSON.stringify({a,b}));
assert.deepEqual(buildDesign(stock).mass,{chassis:810,battery:800,tank:180,lift:160,payload:0});
assert.equal(buildDesign(stock).params.dryMass,DEFAULT_PARAMS.dryMass);
const gas=tankReference(stock);
near(gas.ideal.initialKg,assessDesign(stock).gasKg);
near(gas.reference.initialKg,216.4494,1e-4);
near(gas.reference.releasedKg,136.4961,1e-4);
assert.ok(gas.massBias>.15&&gas.massBias<.16);
for(const cfg of [{initialPressureBar:80},{gasTemperatureK:290},{regulatorBar:45},{initialPressureBar:601}])assert.throws(()=>tankReference({...stock,...cfg}));
let previous=0;
for(let p=100;p<=600;p+=.25){
 const {reference:r}=tankReference({...stock,initialPressureBar:p});
 assert.ok(r.initialKg>previous&&r.releasedKg>0&&r.endK<293.15&&r.endK>140);
 previous=r.initialKg;
}
const withLoad={...STOCK,payloadKg:200,payloadArmX:.3,payloadArmZ:.6};
const inward=assessDesign(withLoad);
const outward=assessDesign({...withLoad,payloadArmX:.6,payloadArmZ:1.4});
near(inward.kg,outward.kg);
near(outward.inertia.x-inward.inertia.x,200*(1.4**2-.6**2));
near(outward.inertia.z-inward.inertia.z,200*(.6**2-.3**2));
near(outward.inertia.y-inward.inertia.y,200*(.6**2-.3**2+1.4**2-.6**2));
near(inward.balancedRatio,outward.balancedRatio);
assert.equal(assessDesign(compact,0).trim.staticFeasible,false);
assert.equal(assessDesign(compact,0).hoverS,0);
assert.equal(assessDesign(compact,1).trim.staticFeasible,true);
assert.ok(assessDesign(stock,.5).balancedRatio<assessDesign(stock,1).balancedRatio);
for(const invalid of [{liftArmX:.73},{payloadKg:NaN},{batteryKWh:-2},{valveRiseTime:Infinity}]){
  assert.throws(()=>buildDesign({...stock,...invalid}));
}
const sim=new RoadsterSim({},{world:'windlab'}),stockJets=sim.telemetry().nozzles;
sim.configureAssembly(buildDesign(agile).params);
const jet=sim.telemetry().nozzles;
assert.deepEqual(stockJets.slice(4).map(n=>n.position),jet.slice(4).map(n=>n.position));
for(const n of sim._nozzles.slice(0,4)){
  near(Math.abs(n.position.x),agile.liftArmX);
  near(Math.abs(n.position.z),agile.liftArmZ);
  const rCrossF=n.position.cross(n.direction);
  near(n.column[3],rCrossF.x);near(n.column[4],rCrossF.y);near(n.column[5],rCrossF.z);
}
sim.setMode('hover');
for(let i=0;i<90;i++)sim.advanceFixed({lift:1});
const snap=sim.exportState();
assert.throws(()=>sim.setParam('liftArmZ',1.4));
sim.setParam('liftArmZ',agile.liftArmZ);
for(const bad of [{batteryKWh:0},{liftArmZ:1.6},{payloadKg:-1},{unrecognized:23},{supplyMode:'magic'}]){
  assert.throws(()=>sim.configureAssembly(bad));assert.deepEqual(sim.exportState(),snap);
}
const target=new RoadsterSim({},{world:'windlab'}),initial=target.exportState();
for(const change of [
 s=>s.params.payloadArmX=-.23,
 s=>s.params.liftArmZ=1.42,
 s=>s.body.inertia.values[0]++,
 s=>s.state._nozzles[1].column[5]*=-1,
 s=>s.state._nozzles[3].position.values[0]=-.99,
 s=>s.state._nozzles[3].valveEndN=1e7,
 s=>s.state._maneuver={name:'land',hullContactS:500},
]){
 const copy=structuredClone(snap);change(copy);assert.throws(()=>target.importState(copy));assert.deepEqual(target.exportState(),initial);
}
target.importState(snap);
for(let j=0;j<100;j++){
 const a=target.advanceFixed({roll:.1}),b=sim.advanceFixed({roll:.1});
 assert.deepEqual(a.position,b.position);assert.deepEqual(a.quaternion,b.quaternion);
}
const settings=captureTaskSettings(target);
target.setWind({speedMps:6,directionDeg:10});
assert.equal(restoreTaskSettings(target,settings).physicalStateUnchanged,true);
const archive=compareDesigns(stock,agile);
assert.deepEqual(archive.designStudy.conditions,{supplyMode:'finite',faultScale:1,gasModel:'adiabatic'});
const [a,b]=archive.designStudy.cases;
assert.ok(b.metrics.firstRecoveryS<a.metrics.firstRecoveryS);
assert.ok(b.metrics.lossS<a.metrics.lossS);
assert.equal(a.rows.length,121);
assert.equal(designCSV(archive.designStudy).trim().split('\n').length,243);
for(const trial of [a,b]){
 assert.ok(trial.rows.every(r=>Object.values(r).every(Number.isFinite)));
 assert.ok(trial.rows.every((r,i,arr)=>!i||r.gas>=arr[i-1].gas));
 near(trial.rows.at(0).roll,25);near(trial.rows.at(-1).t,6);
}
const recomputed=[];
for(const record of archive.records){
 validateExperimentRecord(record);
 const result=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
 assert.equal(result.status,'completed');assert.equal(result.completedSteps,720);
 assert.deepEqual(result.summary,record.summary);
 assert.equal(result.reproduction.status,'matched');
 recomputed.push(result.reproduction.status);
}
const partial=runDesignTrial(compact,{faultScale:0});
assert.ok(partial.metrics.touchS>0&&partial.metrics.touchS<3);
assert.equal(partial.metrics.firstRecoveryS,null);
const external=runDesignTrial(survey,{supplyMode:'bench'});
assert.equal(external.metrics.lossS,null);assert.equal(external.metrics.touchS,null);
near(external.rows[0].bar,external.rows.at(-1).bar);assert.ok(external.metrics.gasKg>0);
const evidence={modelBuildId:MODEL_BUILD_ID,status:'passed',protocol:archive.designStudy.protocol,
 gas,finite:archive.designStudy.cases.map(c=>c.metrics),partial:partial.metrics,external:external.metrics,recomputed};
mkdirSync('qa/release-'+REPORT_VERSION,{recursive:true});
writeFileSync('qa/release-'+REPORT_VERSION+'/design.json',JSON.stringify(evidence,null,2)+'\n');
console.log('PASS mirrored point loads and jet arms, atomic state checks, task restore, finite and external trials, CSV and exact replay',recomputed);
