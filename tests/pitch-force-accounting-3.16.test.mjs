import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {RoadsterSim} from '../dist/physics.js';

import {motionDiagnostics} from '../dist/simulation-safety.js';
import {contentLabel} from '../dist/experiment-records.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
const checks=[],cases=[],rows=[],dt=1/120,heldSteps=780,totalSteps=1500,names=['gravity','mainJets','sideJets','axialJets','aerodynamics','linearDamping','unexplained'],hash=x=>createHash('sha256').update(x).digest('hex');
const check=(name,passed,detail={})=>{checks.push({name,passed:!!passed,...detail});console.log(`${passed?'PASS':'FAIL'} ${name}`);};
const channels=()=>Object.fromEntries(names.map(k=>[k,{velocityContributionMps:0,displacementContributionM:0}]));
function fixture(Sim){const s=new Sim({supplyMode:'bench'});for(const b of [...s.world.bodies])if(b!==s.body&&b.userData?.id!=='ground')s.world.removeBody(b);s.geometry=s.geometry.filter(g=>g.id==='ground');s.reset('hover');s.body.position.set(0,120,-350);s.setStabilizationMode('level');return s;}
// Isolate the historical policy without importing a 2.0 snapshot into a
// different model. Only bypass the pilot objective projection, after the
// controller produced the same kind of rate request. This internal flag is
// scoped to allocation and restored before any integration or observation.
// The paired run is a current-model ablation, not a replay of a legacy solver.
class UnprojectedSim extends RoadsterSim {
  _thrusters(dt,desired,input){
    const active=this._stabilizationActive;
    assert.ok(!input.frontJets&&!input.rearJets);
    try {
      this._stabilizationActive=true;
      super._thrusters(dt,desired,input);
      const allocation=this._integration.allocation;
      assert.equal(allocation.active,false);
      assert.deepEqual(allocation.objectiveWrench,allocation.requestedWrench);
      assert.deepEqual(allocation.requestedWrench,desired);
    } finally {
      this._stabilizationActive=active;
    }
  }
}
function accumulate(channels,acceleration,h){
  for(const k of names){
    const channel=channels[k],dv=acceleration[k]*h;
    channel.displacementContributionM+=(channel.velocityContributionMps+.5*dv)*h;
    channel.velocityContributionMps+=dv;
  }
}
const initial=fixture(RoadsterSim).exportState();
for(const [variant,Sim]of [['before-unreachable-negative-Fy',UnprojectedSim],['after-minimum-lift-objective',RoadsterSim]]){
  const s=fixture(Sim);s.importState(initial);assert.deepEqual(s.exportState(),initial);const imported=s.exportState(),totals=channels(),segments=[];let time=0,segment=null,minimumHeight=120,firstFullTurn=null,hold=null,contactSlices=0,maxAccountingResidual=0,objectiveProjectionSlices=0,maximumActuatorFraction=0,actualSlices=0;
  const step=s.world.step.bind(s.world);s.world.step=sliceDt=>{
    const b=s.body,q={x:b.quaternion.x,y:b.quaternion.y,z:b.quaternion.z,w:b.quaternion.w},beforeVelocity=b.velocity.y,beforeHeight=b.position.y,m=b.mass,up=1-2*(q.x*q.x+q.z*q.z),forces={mainJets:0,sideJets:0,axialJets:0};let mainImpulseForce=0,mainPitchTorque=0,mainRollTorque=0;
    for(const n of s._nozzles){const group=n.kind==='lift'?'mainJets':n.kind==='roll'?'sideJets':'axialJets';forces[group]+=b.quaternion.vmult(n.direction).y*n.force;if(n.kind==='lift'){mainImpulseForce+=n.force;mainPitchTorque+=n.column[3]*n.force;mainRollTorque+=n.column[5]*n.force;}if(n.maxForce>0)maximumActuatorFraction=Math.max(maximumActuatorFraction,n.command/n.maxForce,n.force/n.maxForce);}
    // Direct world-Y reconstruction. The four paired angular-damping points
    // cancel in translation. The unpowered free arc has no tyre forces.
    assert.equal(b.linearDamping,0);
    const local=b.quaternion.conjugate().vmult(b.velocity),k=-.5*s.params.airDensity*b.velocity.length();
    const wing=s._wing.forceBody;
    const aerodynamicY=b.quaternion.vmult({x:k*1.4*local.x+wing.x,y:k*2.5*local.y+wing.y,z:k*s.params.dragArea*local.z+wing.z}).y;
    assert.ok(Math.abs(b.force.y-forces.mainJets-forces.sideJets-forces.axialJets-aerodynamicY)<1e-7);
    const acceleration={gravity:-s.params.gravity,mainJets:forces.mainJets/m,sideJets:forces.sideJets/m,axialJets:forces.axialJets/m,aerodynamics:aerodynamicY/m,linearDamping:beforeVelocity*(Math.pow(1-b.linearDamping,sliceDt)-1)/sliceDt};
    const allocation=s._integration?.allocation??null;objectiveProjectionSlices+=Number(allocation?.active);step(sliceDt);time+=sliceDt;actualSlices++;
    acceleration.unexplained=(b.velocity.y-beforeVelocity)/sliceDt-Object.values(acceleration).reduce((a,b)=>a+b,0);maxAccountingResidual=Math.max(maxAccountingResidual,Math.abs(acceleration.unexplained*sliceDt));
    minimumHeight=Math.min(minimumHeight,b.position.y);contactSlices+=Number(s._contactCount>0||s.getContactDiagnostics().length>0);
    accumulate(totals,acceleration,sliceDt);
    if(up<0){
      if(!segment){segment={startTimeS:time-sliceDt,initialHeightM:beforeHeight,initialVerticalMps:beforeVelocity,durationS:0,gasThroughputKg:0,mainJetImpulseNs:0,balancedMainJetImpulseNs:0,channels:channels()};segments.push(segment);}
      segment.durationS+=sliceDt;segment.gasThroughputKg+=s._massFlowKgS*sliceDt;segment.mainJetImpulseNs+=mainImpulseForce*sliceDt;segment.balancedMainJetImpulseNs+=Math.max(0,mainImpulseForce-Math.max(Math.abs(mainPitchTorque)/s.params.liftArmZ,Math.abs(mainRollTorque)/s.params.liftArmX))*sliceDt;
      accumulate(segment.channels,acceleration,sliceDt);
      segment.finalHeightM=b.position.y;segment.finalVerticalMps=b.velocity.y;segment.initialVelocityDisplacementM=segment.initialVerticalMps*segment.durationS;
    }else segment=null;
    rows.push(JSON.stringify({variant,integrationSample:actualSlices,timeS:time,dt:sliceDt,quaternionBefore:q,bodyUpDotBefore:up,positionAfter:{x:b.position.x,y:b.position.y,z:b.position.z},verticalVelocityBeforeMps:beforeVelocity,verticalVelocityAfterMps:b.velocity.y,massKg:m,accelerationContributionsMps2:acceleration,requestedWrench:[...s._desiredWrench],achievedWrench:[...s._achievedWrench],allocation,gasMassKg:s.gasMass,externalGasSuppliedKg:s._externalGasKg,nozzles:s._nozzles.map(n=>({id:n.id,commandN:n.command,actualN:n.force,maximumN:n.maxForce}))}));
  };
  for(let i=0;i<totalSteps;i++){s._advance(dt,i<heldSteps?{throttle:1,lift:1,pitch:1}:{});assert.equal(s._fault,null);const travel=motionDiagnostics(s);if(!firstFullTurn&&travel.pitchDeg>=360)firstFullTurn={timeS:(i+1)*dt,heightM:s.body.position.y};if(i===heldSteps-1)hold={attitudeTravel:travel,heightM:s.body.position.y,verticalMps:s.body.velocity.y};}
  const t=s.telemetry(),row={variant,initialSnapshotLabel:contentLabel(imported),initialSnapshot:imported,holdInput:{throttle:1,lift:1,pitch:1},heldSeconds:heldSteps*dt,releasedSeconds:(totalSteps-heldSteps)*dt,actualIntegrationSamples:actualSlices,contactSlices,objectiveProjectionSlices,maximumActuatorFraction,minimumHeightM:minimumHeight,firstFullTurn,hold,final:{heightM:t.position.y,verticalMps:t.velocity.y,pitchDeg:t.pitchDeg,rollDeg:t.rollDeg,externalGasSuppliedKg:t.externalGasSuppliedKg},totals,invertedSegments:segments,maximumPerSliceVelocityAccountingResidualMps:maxAccountingResidual,displacementAccountingResidualM:t.position.y-120-names.filter(k=>k!=='unexplained').reduce((sum,k)=>sum+totals[k].displacementContributionM,0)};cases.push(row);
  console.log(`${variant}: minimum ${minimumHeight.toFixed(3)} m; gas ${t.externalGasSuppliedKg.toFixed(3)} kg; inverted ${segments.map(s=>s.durationS.toFixed(3)).join(',')} s.`);
}
const [before,after]=cases;
check('The force-budget comparison uses an identical declared 120 m initial snapshot and the same W/E/1 timing',before.initialSnapshotLabel===after.initialSnapshotLabel&&before.contactSlices===0&&after.contactSlices===0&&before.actualIntegrationSamples===1500&&after.actualIntegrationSamples===1500);
check('Independent vertical force and midpoint displacement accounting closes against actual integration',cases.every(c=>c.maximumPerSliceVelocityAccountingResidualMps<1e-10&&Math.abs(c.displacementAccountingResidualM)<1e-8));
check('The original inverted descent is dominated by gravity rather than excessive down-facing main lift',before.invertedSegments.length>0&&before.invertedSegments.every(s=>Math.abs(s.channels.mainJets.velocityContributionMps)<.05*Math.abs(s.channels.gravity.velocityContributionMps)&&s.channels.axialJets.velocityContributionMps>0),{meaning:'This directly rejects a maximum-downward-lift explanation for the original WE1 loss of height.'});
check('The projected pilot allocation improves measured altitude with unchanged actuator bounds and an explicit gas cost',after.minimumHeightM>before.minimumHeightM&&after.final.externalGasSuppliedKg>before.final.externalGasSuppliedKg&&cases.every(c=>c.maximumActuatorFraction<=1+1e-9),{minimumHeightGainM:after.minimumHeightM-before.minimumHeightM,additionalExternalGasKg:after.final.externalGasSuppliedKg-before.final.externalGasSuppliedKg,additionalGasFraction:after.final.externalGasSuppliedKg/before.final.externalGasSuppliedKg-1});
check('The continuous turn and G return use the physical quaternion path and retain the requested 60 degree/s rate',cases.every(c=>c.firstFullTurn&&c.hold.attitudeTravel.pitchDeg>360&&Math.abs(c.final.pitchDeg)<1&&Math.abs(c.final.rollDeg)<1)&&initial.params.pitchRateDegS===60);
check('Original and projected wrench objectives and the unavailable force direction remain auditable',after.objectiveProjectionSlices>0&&rows.filter(line=>line.includes('"active":true')).every(line=>{const r=JSON.parse(line),a=r.allocation;return a.reason==='negative-body-lift-unavailable-preserve-attitude-torque'&&a.requestedWrench[1]<0&&a.objectiveWrench[1]===0&&a.requestedWrench.every((v,i)=>i===1||v===a.objectiveWrench[i])&&JSON.stringify(r.requestedWrench)===JSON.stringify(a.requestedWrench);}));
{
  const s=fixture(RoadsterSim);s.body.quaternion.setFromEuler(Math.PI,0,0);s.setPoseTarget({position:{x:0,y:120,z:-350},quaternion:{x:1,y:0,z:0,w:0}});const t=s.advanceFixed({});
  check('Research pose hold is excluded from the pilot-rate projection and retains its infeasible original request',t.stabilizationMode==='hold'&&!t.integration.allocation.active&&t.desiredWrench[1]<0&&t.integration.allocation.objectiveWrench[1]===t.desiredWrench[1]&&t.holdFeasible===false);
}
const bytes=gzipSync(Buffer.from(rows.join('\n')+'\n'),{level:9}),traceName=`pitch-force-accounting-${REPORT_VERSION}.ndjson.gz`;writeFileSync(new URL('../qa/'+traceName,import.meta.url),bytes);
const paths=['dist/physics.js','dist/physics-kernel-319.js','dist/vehicle-momentum.js','dist/trim-feasibility.js','dist/simulation-safety.js','tests/pitch-force-accounting-3.16.test.mjs'];
const report={schema:'roadster-pilot-pitch-force-accounting',version:2,createdAt:new Date().toISOString(),modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,status:checks.every(c=>c.passed)?'passed-with-declared-altitude-and-gas-tradeoff':'failed',checks,cases,sourceHashes:Object.fromEntries(paths.map(p=>[p,hash(readFileSync(new URL('../'+p,import.meta.url)))])),trace:{file:traceName,samples:rows.length,bytes:bytes.length,sha256:hash(bytes)},method:'At each actual integrator slice: rotate every delivered nozzle force into world coordinates, divide by actual body mass, independently reconstruct body drag, wing force and gravity, then compare with the real velocity increment. Integrate each contribution with midpoint velocity and exclude unexplained acceleration from predicted displacement. This is force accounting, not a counterfactual trajectory where other forces were removed.',limits:['Both full-turn comparisons deliberately start at 120 m and use bench external supply. No ground-start or finite-gas maneuver success is inferred.','The before run disables only the negative lift objective projection on the current solver, leaving the rest of the control law, actuators and integration unchanged. It is not a historical execution.','The original negative body-Y request remains desiredWrench and contributes to the reported allocation residual. Only the ordinary pilot-rate allocation objective changes its unreachable negative lift component to zero.','Required attitude torque can still entail down-facing main-jet thrust while inverted. There is no invented negative lift actuator, increased force limit or direct pose correction.','The candidate spends more total gas in this comparison. Improved attitude allocation and reduced inversion duration are a tradeoff, not a claim of universally faster or more economical flight.']};writeFileSync(new URL(`../qa/pitch-force-accounting-${REPORT_VERSION}.json`,import.meta.url),JSON.stringify(report,null,2)+'\n');assert.ok(checks.every(c=>c.passed),checks.filter(c=>!c.passed).map(c=>c.name).join('\n'));
