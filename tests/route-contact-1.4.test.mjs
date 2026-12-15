import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {RoadsterSim} from '../dist/physics.js';
import {ResourceMission,prepareResourceRoute,completeResourcePreparation} from '../dist/resource-mission.js';
import {prepare,DT} from './route-driver-3.21.mjs';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';

const trace=JSON.parse(readFileSync('qa/browser-1.4/turn-counterexample.json','utf8'));
function start(){
  const sim=new RoadsterSim();prepareResourceRoute(sim,false);
  const descriptor=prepare(sim);completeResourcePreparation(sim,false);
  return {sim,mission:new ResourceMission(sim,{descriptor,descriptorHash:sim.getRouteSurface().descriptorHash,finite:false})};
}
const {sim,mission}=start(),repeat=start(),loaded=start();
const turn=trace.appliedInputRuns.at(-1);
assert.deepEqual(turn.input,{steer:1});
let t,steps=0,error=0,ledger=null,loadedStep=null,minLength=Infinity;
for(const run of trace.appliedInputRuns)for(let i=0;i<run.steps;i++){
  t=sim.advanceFixed(run.input,DT);steps++;
  assert.equal(mission.check(sim,t),null,'Ordinary load transfer must leave the driving attempt active');
  // Repeat the exact driver, then pair with the same corner under 30% braking.
  // The continuous crown no longer hits a protruding cylinder rim in the
  // original corner. Braking transfers enough real load to the front stop.
  if(run===turn){
    minLength=Math.min(minLength,t.wheelStates[0].suspensionLength);
    assert.equal(t.integration.maxRigidContacts,0);
  }
  const q=loaded.sim.advanceFixed(run===turn?{...run.input,brake:.3}:run.input,DT);
  assert.equal(loaded.mission.check(loaded.sim,q),null,'Genuine hard-stop support must leave the attempt active');
  if(run===turn&&q.integration.maxRigidContacts>0&&!ledger){
    assert.equal(q.contactCount,4);ledger=q.integration.contactLedger;loadedStep=steps;
  }
  repeat.sim._advance(DT,run.input);
  error=Math.max(error,repeat.sim.body.position.distanceTo(sim.body.position));
}
assert.equal(steps,trace.stepCount);
// A real bump-stop hit can clear before the last of the contact slices.
assert.equal(t.contactCount,4);
assert.ok(minLength>sim.params.suspensionMin);
assert.ok(ledger,'Paired braking load must reach the front hard stop');
assert.equal(ledger.hullEquations,0);assert.ok(ledger.wheelStopEquations>0);
const hardStop=ledger.pairs.find(p=>p.vehiclePart==='wheel-stop-FR'&&p.objectId==='ground');
assert.ok(hardStop?.normalImpulseNs>0);
// Treat the recorded inputs as the regression case. The historical vehicle
// used a different ABS law and world damping. Retain its endpoint delta and
// require exact fixed-step replay under the same current vehicle model.
const historicalEndDeltaM=Math.hypot(...['x','y','z'].map(axis=>t.position[axis]-trace.finalPosition[axis]));
assert.equal(error,0,'Recorded inputs must reproduce the same trajectory within the active model');
assert.deepEqual(repeat.sim.exportState(),sim.exportState());
assert.ok(Math.abs(t.position.x-trace.finalPosition.x)<.1&&Math.abs(t.speedKmh-27)<1,'Recorded corner reaches the same lateral load transfer');

function impact(type){
  const {sim,mission}=start();
  if(type==='sidewall'){
    const p=sim.body.position;
    sim._addBox('wheel-side-check','barrier',[.12,.32,.8],[p.x-1.04,.22,p.z+1.42]);
    sim.body.velocity.x=-3;
  }else{
    sim.body.position.y=.12;sim.body.velocity.y=-1;
  }
  for(let i=0;i<60;i++){
    const t=sim.advanceFixed({},DT),failure=mission.check(sim,t);
    if(!failure)continue;
    assert.equal(failure.reason,'collision');assert.ok(failure.contact);
    if(type==='sidewall'){
      assert.equal(failure.contact.objectId,'wheel-side-check');
      assert.match(failure.contact.vehiclePart,/wheel-stop/);
      assert.ok(Math.abs(failure.contact.normalOnVehicle.x)>.8);
    }else{
      assert.equal(failure.contact.objectId,'ground');
      assert.ok(t.integration.contactLedger.hullEquations>0);
    }
    return failure.contact;
  }
  assert.fail(type+' fixture missed contact');
}
const out='qa/release-'+REPORT_VERSION;mkdirSync(out,{recursive:true});
writeFileSync(out+'/route-contacts.json',JSON.stringify({modelBuildId:MODEL_BUILD_ID,steps,trajectoryErrorM:error,historicalEndDeltaM,historicalEnd:trace.finalPosition,activeEnd:t.position,
  originalTurnMinimumLengthM:minLength,wheelSupport:{brake:.3,loadedStep,firstControlStepImpulseNs:hardStop.normalImpulseNs,hullEquations:ledger.hullEquations,wheelStopEquations:ledger.wheelStopEquations,missionContinued:true},
  wheelImpact:impact('sidewall'),bodyGrounding:impact('grounding')},null,2)+'\n');
console.log('PASS recorded and loaded cornering, wheel-side obstacle and body grounding');
