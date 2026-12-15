// End-to-end fixed-step drives. No pose writes after route preparation.
import assert from 'node:assert/strict';
import {ExperimentRecorder,compactExperiment,executeExperiment,normalizeRecordedInput,validateExperimentRecord} from '../dist/experiment-records.js';
import {RoadsterSim} from '../dist/physics.js';
import {createRouteSurfacePreset} from '../dist/route-surface.js';
import {completeResourcePreparation,comparableResourceRuns,resourceRunDifference} from '../dist/resource-mission.js';
import {RoadPilotTrial,prepareRoadPilot,pilotSettings} from '../dist/road-pilot-control.js';
function setup(condition='dry-day',sim=new RoadsterSim({},{world:'city'})){
  prepareRoadPilot(sim);
  const descriptor=createRouteSurfacePreset(condition),origin=descriptor.route.start;
  sim.reset('city');sim.setRoadSurface('dry');sim.setRouteSurface(descriptor,{phase:'preparation'});
  sim.body.position.set(origin.x,origin.y,origin.z);sim.body.quaternion.setFromEuler(0,origin.yaw,0);
  sim.body.previousPosition.copy(sim.body.position);sim.body.interpolatedPosition.copy(sim.body.position);
  sim.body.previousQuaternion.copy(sim.body.quaternion);sim.body.interpolatedQuaternion.copy(sim.body.quaternion);
  sim.body.aabbNeedsUpdate=true;
  for(let step=0;step<60;step++)sim.advanceFixed({brake:1},1/120);
  completeResourcePreparation(sim,true);
  return sim;
}

const near=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
function errorM({x,z}){
  // Independent check against the authored tangency points.
  if(z<=-142.5)return Math.abs(x+200);
  if(x>=-190)return Math.abs(z+132.5);
  return Math.abs(Math.hypot(x+190,z+142.5)-10);
}

function drive(road,options,sim){
  sim=setup(road,sim);
  const trial=new RoadPilotTrial(sim,options),initial=sim.exportState();
  const record=options.coastM===0&&road==='dry-day'?new ExperimentRecorder({getSim:()=>sim}):null;
  record?.start({kind:'road-pilot',name:'Weave'});
  let peak=0,sumSq=0,count=0,stopped=0,coast=0;
  while(!trial.reason){
    assert.ok(++count<=7801);
    const input=trial.nextInput();
    if(count===1)assert.deepEqual(sim.exportState(),initial);
    assert.deepEqual(Object.keys(input).sort(),['brake','steer','throttle']);
    assert.ok(Math.abs(input.steer)<=1&&input.brake>=0&&input.brake<=1&&input.throttle>=0&&input.throttle<=1);
    assert.equal(input.brake*input.throttle,0);
    const t=sim.advanceFixed(record?.beforeStep(input)??input,1/120);
    record?.afterStep(t,t.driverInput,1/120);
    trial.observe(sim,t);
    for(const channel of Object.keys(input))near(t.driverInput[channel],input[channel]);
    assert.equal(t.mode,'drive');
    assert.ok(!t.fault);
    const error=errorM(t.position);
    peak=Math.max(peak,error);sumSq+=error*error;
    const inside=Math.hypot(t.position.x+145,t.position.z+132.5)<5;
    stopped=inside&&t.contactCount===4&&Math.hypot(t.velocity.x,t.velocity.z)<.45?stopped+1:0;
    if(!input.throttle&&!input.brake)coast++;
  }
  const result=trial.result(sim),{tracking,work}=result;
  assert.equal(tracking.steps,count);
  near(result.elapsedS,count/120);
  near(peak,tracking.peakM);
  near(Math.sqrt(sumSq/count),tracking.rmsM);
  near(result.netEnergyJ,work.motorElectricalJ+work.fanJ+work.auxiliaryJ-work.recoveredJ,.02);
  assert.ok(Math.abs(result.balanceErrorJ)<.02);
  near(result.gasUsedKg,0);near(result.externalGasKg,0);
  assert.ok(tracking.coastS<=coast/120+1e-6);
  if(result.completed){
    assert.ok(stopped>=61);
    assert.equal(result.sectors.length,4);
    near(result.sectors.reduce((s,x)=>s+x.netWh,0),result.netEnergyJ/3600);
    near(result.sectors.reduce((s,x)=>s+x.elapsedS,0),result.elapsedS);
    near(tracking.stopM,Math.hypot(sim.body.position.x+145,sim.body.position.z+132.5));
    assert.ok(result.remainingKWh>=.005);
    assert.ok(tracking.bendXZ.length>20);
  }else assert.equal(tracking.stopM,null);
  assert.throws(()=>trial.nextInput());
  const archive=record?.finish(result.completed?'completed':'cancelled',result.reason);
  return {result,archive};
}

const sim=new RoadsterSim({},{world:'city'});
const {result:base,archive}=drive('dry-day',{coastM:0},sim);
const coast=drive('dry-day',{coastM:40},sim).result;
const wet=drive('after-rain',{},sim).result;
for(const r of [base,coast,wet]){
  assert.equal(r.reason,'route-completed');
  assert.ok(r.tracking.rmsM<.10&&r.tracking.peakM<.4&&r.tracking.stopM<.22);
  assert.ok(r.elapsedS>27&&r.elapsedS<38);
  assert.ok(r.tracking.entryKmh>19&&r.tracking.entryKmh<22);
  assert.ok(r.work.recoveredJ>0&&r.work.frictionBrakeJ>0);
}
assert.ok(comparableResourceRuns(base,coast));
assert.equal(resourceRunDifference(wet,base),null);
const delta=resourceRunDifference(coast,base);
assert.ok(delta.netWh< -12&&delta.elapsedS>1.5&&delta.recoveredWh< -5);
assert.ok(coast.tracking.coastS>7&&base.tracking.coastS<.1);
const compact=compactExperiment(validateExperimentRecord(archive));
const replay=await executeExperiment(compact,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
assert.equal(replay.reproduction.status,'matched');

// Rerun the closed-loop controller with irregular render slices. Its decisions
// must match every original physics tick without feeding the archive back in.
{
  const s=setup(),trial=new RoadPilotTrial(s,{coastM:0});
  const expected=archive.inputRuns.flatMap(run=>Array(run.steps).fill(run.input));
  const frames=[1/240,1/30,1/144,.1,1/20,1/60];
  let i=0,tick=0;
  while(!trial.reason){
    assert.ok(i<archive.stepCount);
    s.step(frames[i++%frames.length],()=>trial.nextInput(),null,(t,applied)=>{
      assert.deepEqual(normalizeRecordedInput(applied),expected[tick++]);
      trial.observe(s,t);
    },()=>!!trial.reason);
  }
  const mixed=trial.result(s);
  assert.equal(tick,archive.stepCount);
  assert.deepEqual(mixed.tracking,base.tracking);
  assert.equal(mixed.netEnergyJ,base.netEnergyJ);
}

const dryFast=drive('dry-day',{cornerKmh:40},sim).result;
const wetFast=drive('after-rain',{cornerKmh:40},sim).result;
assert.ok(dryFast.completed&&dryFast.tracking.peakM>3&&dryFast.tracking.lanePeakM<=5);
assert.equal(wetFast.reason,'left-lane');
assert.ok(wetFast.tracking.lanePeakM>5&&wetFast.tracking.terminalKmh>20);
assert.equal(wetFast.sectors.length,3);
assert.equal(resourceRunDifference(wetFast,wet),null);
const cut=drive('dry-day',{lookaheadM:20},sim).result;
assert.equal(cut.reason,'left-lane');
assert.ok(cut.tracking.bendXZ.at(-1)[1]<0&&wetFast.tracking.bendXZ.at(-1)[1]>0);
const exhausted=drive('dry-day',{cruiseKmh:65},sim).result;
assert.equal(exhausted.reason,'battery-exhausted');
assert.ok(exhausted.tracking.terminalKmh>55);
near(exhausted.netEnergyJ/3600,120,.001);
const timeout=drive('dry-day',{cruiseKmh:15},sim).result;
assert.equal(timeout.reason,'time-budget-exceeded');
near(timeout.elapsedS,65+1/120);
sim.setParam('regenEnabled',false);
const noRegen=drive('dry-day',{coastM:0},sim).result;
assert.equal(noRegen.completed,true);near(noRegen.work.recoveredJ,0);
assert.ok(noRegen.netEnergyJ>base.netEnergyJ);
assert.equal(resourceRunDifference(noRegen,base),null);

// A new model, skipped observation, or re-prepared battery cannot silently
// turn a partial session into an eligible finish.
for(const [change,reason] of [
  [s=>s.setParam('tireMu',1.1),'conditions-changed'],
  [s=>s.advanceFixed({},1/120),'non-fixed-step'],
  [s=>s.prepareEnergy(.119),'reset-or-resource-reprepared']
]){
  setup('dry-day',sim);
  const trial=new RoadPilotTrial(sim);
  change(sim);const t=sim.advanceFixed(trial.nextInput(),1/120);
  assert.equal(trial.observe(sim,t),reason);
  assert.equal(trial.result(sim).completed,false);
}
for(const option of [{cruiseKmh:Infinity},{lookaheadM:0},{cornerKmh:NaN},{coastM:-1}])
  assert.throws(()=>pilotSettings(option),RangeError);

console.log(JSON.stringify({elapsedS:base.elapsedS,netWh:base.netEnergyJ/3600,rmsM:base.tracking.rmsM,
  coastDelta:delta,wetFast:wetFast.reason,replay:replay.reproduction.status}));
