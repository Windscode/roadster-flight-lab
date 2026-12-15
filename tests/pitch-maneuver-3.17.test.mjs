import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {RoadsterSim,DEFAULT_PARAMS} from '../dist/physics.js';
import {rollBaseline} from './paired-dynamics-2.0.mjs';
import {pitchManeuverProfile} from '../dist/pitch-maneuver.js';
import {quickRollManeuverProfile} from '../dist/vehicle-models.js';
import {solveStaticWrench} from '../dist/trim-feasibility.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
const dt=1/120,checks=[],runs=[],trace=[],hash=b=>createHash('sha256').update(b).digest('hex');
const check=(name,condition,details={})=>{checks.push({name,passed:!!condition,...details});console.log((condition?'PASS ':'FAIL ')+name);};
function flat(Sim=RoadsterSim,{height=.62,params={}}={}){
  const s=new Sim(params);for(const b of [...s.world.bodies])if(b!==s.body&&b.userData?.id!=='ground')s.world.removeBody(b);
  s.geometry=s.geometry.filter(g=>g.id==='ground');s.body.position.set(0,height,-100);
  if(height<1)for(let i=0;i<240;i++)s._advance(dt,{});else s.setMode('hover');return s;
}
function capture(s,id,step,input){
  const t=s.telemetry();trace.push(JSON.stringify({id,step,simTime:s.simTime,input,position:{...s.body.position},velocity:{...s.body.velocity},quaternion:{...s.body.quaternion},angularVelocity:{...s.body.angularVelocity},phase:s._maneuver?.phase??null,attitudeTravel:t.attitudeTravel,contactCount:s._contactCount,rigidContacts:s.getContactDiagnostics(),integration:s._integration,desired:s._desiredWrench,achieved:s._achievedWrench,nozzles:s._nozzles.map(n=>({id:n.id,commandN:n.command,forceN:n.force,maxN:n.maxForce})),externalGasKg:s._externalGasKg,onboardGasKg:s._gasConsumedKg}));
}
function accountWrench(s,phases){
  const phase=s._maneuver?.phase??'drive',a=phases[phase]??=( {samples:0,maximumRequestedPitchTorqueNm:0,maximumActualPitchTorqueNm:0,maximumPitchTorqueResidualNm:0,sumSquaredPitchTorqueResidual:0,maximumRequestedBodyLiftN:0,maximumActualBodyLiftN:0,maximumForceFraction:0,maximumCommandFraction:0});
  const desired=s._desiredWrench,actual=s._achievedWrench;a.samples++;a.maximumRequestedPitchTorqueNm=Math.max(a.maximumRequestedPitchTorqueNm,Math.abs(desired[3]));a.maximumActualPitchTorqueNm=Math.max(a.maximumActualPitchTorqueNm,Math.abs(actual[3]));a.maximumPitchTorqueResidualNm=Math.max(a.maximumPitchTorqueResidualNm,Math.abs(desired[3]-actual[3]));a.sumSquaredPitchTorqueResidual+=(desired[3]-actual[3])**2;a.maximumRequestedBodyLiftN=Math.max(a.maximumRequestedBodyLiftN,desired[1]);a.maximumActualBodyLiftN=Math.max(a.maximumActualBodyLiftN,actual[1]);a.maximumForceFraction=Math.max(a.maximumForceFraction,...s._nozzles.map(n=>n.maxForce?n.force/n.maxForce:0));a.maximumCommandFraction=Math.max(a.maximumCommandFraction,...s._nozzles.map(n=>n.maxForce?n.command/n.maxForce:0));
}
function controlled({name='pitch',Sim=RoadsterSim,speed=0,supply='bench',pressure=350,continuousW=false,g=false,id}={}){
  const s=flat(Sim,{params:{supplyMode:supply,initialPressureBar:pressure}});s.setAirStabilization(g);
  if(speed){s.body.velocity.z=speed;s.wheelStates.forEach(w=>w.angularVelocityRadS=speed/.37);}
  if(continuousW)for(let i=0;i<60;i++)s._advance(dt,{throttle:1});
  const initial=s.exportState(),start=s.simTime,initialTravel=s.telemetry().attitudeTravel,gas0=s._externalGasKg,onboard0=s._gasConsumedKg,ok=s.startManeuver(name),preflight=s._maneuver?.preflight??null;
  let peak=s.body.position.y,hull=0,rigid=0,airborne=false,firstFlight=null,firstLanding=null,firstLandingPreVy=null,maximumForceFraction=0,rotationMinimumCg=Infinity,peakPitchTravelDeg=0,peakOffAxisRollTravelDeg=0,peakOffAxisYawTravelDeg=0,minimumUpDot=1,previousQuaternion={...s.body.quaternion},inversionBracket=null;const orientationMilestones=[],allocationByReportedPhase={};
  for(let i=0;ok&&i<1200;i++){
    const input={throttle:continuousW?1:0},previousVy=s.body.velocity.y;s._advance(dt,input);
    const c=s.getContactDiagnostics(),travel=s.telemetry().attitudeTravel,upDot=1-2*(s.body.quaternion.x**2+s.body.quaternion.z**2);peak=Math.max(peak,s.body.position.y);maximumForceFraction=Math.max(maximumForceFraction,...s._nozzles.map(n=>n.maxForce>0?n.force/n.maxForce:0));peakPitchTravelDeg=Math.max(peakPitchTravelDeg,travel.pitchDeg-initialTravel.pitchDeg);peakOffAxisRollTravelDeg=Math.max(peakOffAxisRollTravelDeg,Math.abs(travel.rollDeg-initialTravel.rollDeg));peakOffAxisYawTravelDeg=Math.max(peakOffAxisYawTravelDeg,Math.abs(travel.yawDeg-initialTravel.yawDeg));minimumUpDot=Math.min(minimumUpDot,upDot);
    if(name==='pitch'&&orientationMilestones.length<4&&travel.pitchDeg-initialTravel.pitchDeg>=90*(orientationMilestones.length+1))orientationMilestones.push({quarterTurn:orientationMilestones.length+1,timeS:s.simTime-start,quaternion:{...s.body.quaternion},upDot,position:{...s.body.position},contactCount:s._contactCount,rigidEquations:c.length});
    if(name==='pitch'&&!inversionBracket&&previousQuaternion.w>=0&&s.body.quaternion.w<0&&previousQuaternion.x<-.999&&s.body.quaternion.x<-.999)inversionBracket={beforeTimeS:s.simTime-start-dt,afterTimeS:s.simTime-start,beforeQuaternion:previousQuaternion,afterQuaternion:{...s.body.quaternion},bodyPitchRateDegS:-s.body.quaternion.conjugate().vmult(s.body.angularVelocity).x*180/Math.PI,contactCount:s._contactCount,rigidEquations:c.length,meaning:'Adjacent actual solver poses bracket a scalar-quaternion sign crossing near a pure negative-X half-turn. No interpolated pose is presented as a measured solver state.'};previousQuaternion={...s.body.quaternion};
    if(s._maneuver?.phase==='rotate')rotationMinimumCg=Math.min(rotationMinimumCg,s.body.position.y);
    if(s._contactCount===0){airborne=true;firstFlight??=s.simTime-start;}
    if(airborne){hull+=c.filter(x=>x.vehicleShape<4).length;rigid+=c.length;if(s._contactCount>0&&!firstLanding){firstLanding=s.simTime-start;firstLandingPreVy=previousVy;}}
    accountWrench(s,allocationByReportedPhase);
    capture(s,id,i,input);if(!s._maneuver||s._fault)break;
  }
  const t=s.telemetry(),row={id,name,supply,pressure,speed,continuousW,g,accepted:ok,initial,preflight,elapsedS:s.simTime-start,peakCgM:peak,peakPitchTravelDeg,peakOffAxisRollTravelDeg,peakOffAxisYawTravelDeg,minimumUpDot,inversionBracket,orientationMilestones,rotationMinimumCgM:Number.isFinite(rotationMinimumCg)?rotationMinimumCg:null,hullContactsAfterTakeoff:hull,rigidContactsAfterTakeoff:rigid,firstFlightS:firstFlight,firstLandingS:firstLanding,firstLandingPreVyMps:firstLandingPreVy,maximumForceFraction,externalGasKg:s._externalGasKg-gas0,onboardGasKg:s._gasConsumedKg-onboard0,feedback:t.maneuverFeedback??null,final:{mode:s.mode,contacts:s._contactCount,wheelLoadsN:s.wheelStates.map(w=>w.normalLoadN),commandN:s._nozzles.reduce((a,n)=>a+n.command,0),suspensionPitchDeg:Math.atan2((s.wheelStates[0].suspensionLength+s.wheelStates[1].suspensionLength-s.wheelStates[2].suspensionLength-s.wheelStates[3].suspensionLength)/2,2.84)*180/Math.PI,pitchDeg:t.pitchDeg,rollDeg:t.rollDeg,position:{...s.body.position},velocity:{...s.body.velocity},angularVelocity:{...s.body.angularVelocity},fault:s._fault,status:s.status}};
  for(const a of Object.values(allocationByReportedPhase))a.rmsPitchTorqueResidualNm=Math.sqrt(a.sumSquaredPitchTorqueResidual/a.samples);row.allocationByReportedPhase=allocationByReportedPhase;row.allocationScope='Post-step reported phase; transition samples may carry the last command from the previous phase. Actual torque uses valve-delayed real force, not just allocated command. Zero body lift during rotation is a soft minimum-force objective, not a simultaneously feasible pure-torque wrench.';
  if(continuousW&&ok&&!s._maneuver){const before=s.body.velocity.z;for(let i=0;i<120;i++)s._advance(dt,{throttle:1});row.afterOneSecondW={mode:s.mode,contacts:s._contactCount,forwardVelocityMps:s.body.velocity.z,increasedForwardVelocity:s.body.velocity.z>before,forcedManeuver:s._maneuver?.name??null};}
  runs.push(row);return row;
}
const history=rollBaseline();
const oldX=history.summaries.find(r=>r.id==='3.13-bench-600-h0.62').metrics;
const afterX=controlled({name:'roll',id:'current-X'});
const repeatedX=controlled({name:'roll',id:'current-X-repeat'});
assert.deepEqual({...repeatedX,id:afterX.id},afterX);
const refinement=[60,120,240].map(hz=>{
  const sim=flat();assert.equal(sim.startManeuver('roll'),true);
  const profile=sim._maneuver.profile;let peakCgM=0,elapsedS=0;
  for(let i=0;i<5*hz&&sim._maneuver;i++){
    const t=sim.advanceFixed({},1/hz);assert.equal(t.fault,null);
    assert.equal(t.integration.contactLedger?.hullEquations??0,0);
    peakCgM=Math.max(peakCgM,t.heightWorld);elapsedS+=1/hz;
  }
  const t=sim.telemetry(),run=t.maneuverFeedback.lastRun;
  assert.equal(run.state,'completed');assert.ok(run.actualRollTravelDeg>355&&run.actualRollTravelDeg<365);
  assert.equal(profile.durationS,1.5);
  assert.equal(t.mode,'drive');assert.equal(t.contactCount,4);
  assert.ok(t.wheelStates.every(w=>w.normalLoadN>sim.body.mass*.0981));
  assert.ok(t.nozzles.every(n=>n.command===0));
  assert.ok(peakCgM<4.5&&elapsedS<4.5);
  return {hz,peakCgM,elapsedS,rollTravelDeg:run.actualRollTravelDeg};
});
check('X preserves the short-turn envelope, exact current-model repeat and four-wheel load transfer',
  afterX.final.mode==='drive'&&afterX.final.contacts===4&&afterX.hullContactsAfterTakeoff===0&&
  afterX.elapsedS<4.5&&Math.abs(afterX.peakCgM-refinement[1].peakCgM)<1e-8&&
  Math.abs(refinement[2].peakCgM-refinement[1].peakCgM)<Math.abs(refinement[1].peakCgM-refinement[0].peakCgM),
  {source:history.source,sha256:history.sha256,oldPeakCgM:oldX.maxHeightM,
    changeAt120HzM:afterX.peakCgM-oldX.maxHeightM,refinement,
    scope:'The archived 3.13 trajectory predates integrated valve forces and different launch/arrest timing. Compare exact peaks only for matching solvers at matching dt. Test the existing 4.5 m/4.5 s roll envelope at all three rates.'});
const moving=[];
for(const g of [false,true])for(const speed of [0,10])moving.push(controlled({speed,g,continuousW:true,id:`pitch-W-${speed}-G${g}`}));
moving.push(controlled({speed:18,id:'pitch-18mps'}));
check('Controlled pitch completes a real revolution, lands and restores driving with W held',moving.every(r=>r.accepted&&r.final.mode==='drive'&&r.final.contacts===4&&!r.final.fault&&r.hullContactsAfterTakeoff===0&&r.rigidContactsAfterTakeoff===0&&r.final.wheelLoadsN.every(load=>load>r.initial.body.mass*.0981)&&r.final.commandN===0&&Math.abs(r.final.pitchDeg-r.final.suspensionPitchDeg)<.25&&Math.abs(r.final.rollDeg)<1&&r.feedback.lastRun.state==='completed'&&r.peakPitchTravelDeg>=360&&r.peakOffAxisRollTravelDeg<1&&r.peakOffAxisYawTravelDeg<1&&r.inversionBracket?.bodyPitchRateDegS>0&&r.inversionBracket.contactCount===0&&r.inversionBracket.rigidEquations===0&&r.orientationMilestones.length===4&&r.orientationMilestones.every(m=>m.contactCount===0&&m.rigidEquations===0)&&r.elapsedS<5.5&&r.peakCgM<7&&r.maximumForceFraction<=1+1e-12&&Math.abs(r.firstLandingPreVyMps)<1.4&&(!r.continuousW||r.afterOneSecondW.increasedForwardVelocity&&r.afterOneSecondW.mode==='drive')),{angleCriterion:'Actual quaternion path must cross all four quarter-turns, bracket the pure-X inverted crossing between consecutive physical poses, stay within 1 degree off-axis roll/yaw, finish with four loaded wheels, closed nozzle commands and pitch consistent with actual front/rear suspension lengths, then restore DRIVE. A held W legitimately produces suspension load-transfer pitch beyond the old arbitrary 1-degree world-level bound. Net final travel differs from 360 when W had pitched the initial chassis (about 1.45 degrees); both path and net travel are reported without alteration.',sampling:'At 300 deg/s and 120 Hz, exact 180 degrees need not coincide with a sample. The former up-dot < -0.9999 sample test and its failure are retained; actual quaternion sign crossing is required instead of silently treating a near-inverted sample as an exact measured 180-degree pose.'});
const lowSupply=controlled({supply:'finite',pressure:100,id:'pitch-finite-100'}),finite=controlled({supply:'finite',pressure:350,id:'pitch-finite-350'});
check('Default finite 100/350 bar supplies refuse U for impulse deficit without drawing any gas',[lowSupply,finite].every(r=>!r.accepted&&r.externalGasKg===0&&r.onboardGasKg===0&&r.final.status.includes('预算')),{cases:[lowSupply,finite].map(r=>({id:r.id,accepted:r.accepted,status:r.final.status,onboardGasKg:r.onboardGasKg,preflight:r.preflight}))});

function manual(height,g=true,{retain=false,hold=6.5}={}){
  const s=flat(RoadsterSim,{height});s.setAirStabilization(g);for(let i=0;i<60;i++)s._advance(dt,{throttle:1});
  const id=`manual-W-then-E1-${height}-G${g}-${hold}`,initial=s.exportState(),start=s.simTime,startPitch=s.telemetry().attitudeTravel.pitchDeg;
  let hull=0,rigid=0,contact=0,first360=null,minHeight=Infinity,received=0,maxPitch=0,firstContact=null;
  for(let i=0;i<Math.round((hold+6)*120);i++){
    const input=i<Math.round(hold*120)?{throttle:1,lift:1,pitch:1}:{throttle:1};s._advance(dt,input);
    const t=s.telemetry(),c=s.getContactDiagnostics(),travel=t.attitudeTravel.pitchDeg-startPitch;received+=Number(i<hold*120&&s._lastInput.throttle===1&&s._lastInput.lift===1&&s._lastInput.pitch===1);minHeight=Math.min(minHeight,s.body.position.y);maxPitch=Math.max(maxPitch,travel);
    if(travel>=360&&first360===null)first360={timeS:s.simTime-start,heightM:s.body.position.y};
    if((c.length||s._contactCount)&&firstContact===null)firstContact={timeS:s.simTime-start,heightM:s.body.position.y};
    hull+=c.filter(c=>c.vehicleShape<4).length;rigid+=c.length;contact+=Number(c.length||s._contactCount);
    if(retain)capture(s,id,i,input);if(s._fault)break;
  }
  const t=s.telemetry();return{id,initialHeightM:height,g,holdS:hold,preparation:'0.5 s W continuously, then add E+1; release E+1 but retain W for 6 s',initial,receivedCombinationSteps:received,minimumCgM:minHeight,maxPitchTravelDeg:maxPitch,first360,firstContact,hullEquations:hull,rigidEquations:rigid,contactControlSteps:contact,final:{pitchDeg:t.pitchDeg,rollDeg:t.rollDeg,mode:s.mode,fault:s._fault},successNoContact:!!first360&&contact===0&&!s._fault&&Math.abs(t.pitchDeg)<1&&Math.abs(t.rollDeg)<1};
}
const manualCases=[manual(.62,true,{retain:true}),manual(.62,false,{retain:true}),manual(60,true,{retain:true}),manual(120,true,{retain:true})];
let lo=60,hi=120;for(let i=0;i<8;i++){const mid=(lo+hi)/2,row=manual(mid);manualCases.push(row);if(row.successNoContact)hi=mid;else lo=mid;}
check('Ground W then E+1 is still an explicitly recorded failed manual trajectory',manualCases.slice(0,2).every(r=>r.receivedCombinationSteps===780&&!r.successNoContact&&r.contactControlSteps>0));
check('Declared manual height boundary is bracketed by complete same-condition trajectories',manualCases.find(r=>r.initialHeightM===120).successNoContact&&!manualCases.find(r=>r.initialHeightM===60).successNoContact&&hi-lo<.25,{failedAtOrBelowM:lo,passedAtOrAboveM:hi,scope:'This fixed initial state, 350 bar bench, default 60 deg/s, 0.5 s W preparation, 6.5 s WE1 and 6 s G recovery with W retained; not a universal minimum.'});
const s=flat();s.startManeuver('pitch');for(let i=0;i<144;i++)s._advance(dt,{});const snapshot=s.exportState(),restored=flat();restored.importState(snapshot);for(let i=0;i<200;i++){s._advance(dt,{});restored._advance(dt,{});}check('Mid-pitch full-state continuation replays exactly',JSON.stringify(s.exportState())===JSON.stringify(restored.exportState()));
const invalid=structuredClone(snapshot);invalid.state._maneuver.profile.rateRadS=100;let rejected=false;try{flat().importState(invalid);}catch{rejected=true;}check('Invalid pitch trajectory snapshot is rejected before integration',rejected);
const authority=flat(),p=pitchManeuverProfile(),x=quickRollManeuverProfile(),m=authority.body.mass;
const comparison={massKg:m,pitch:{inertiaKgM2:authority.body.inertia.x,leverM:1.42,independentTorqueUpperNm:56800,referenceAccelerationRadS2:p.accelerationRadS2,referenceTorqueNm:authority.body.inertia.x*p.accelerationRadS2,referenceRateDegS:p.rateRadS*180/Math.PI,rotationS:p.durationS},roll:{inertiaKgM2:authority.body.inertia.z,leverM:.59,independentTorqueUpperNm:26020,referenceAccelerationRadS2:x.accelerationRadS2,referenceTorqueNm:authority.body.inertia.z*x.accelerationRadS2,referenceRateDegS:x.rateRadS*180/Math.PI,rotationS:x.durationS}};
comparison.pitch.momentCompatibleLiftN=comparison.pitch.referenceTorqueNm/1.42;
comparison.pitch.staticCertificate=solveStaticWrench(authority._nozzles,authority._nozzles.map(n=>n.kind==='lift'?20000:n.kind==='roll'?5500:11000),[0,comparison.pitch.momentCompatibleLiftN,0,-comparison.pitch.referenceTorqueNm,0,0]);
check('Pitch reference torque and its required companion lift are jointly reachable',comparison.pitch.staticCertificate.staticFeasible,{scope:'Static certificate only; complete dynamic tests above include valves, gas and landing.'});
check('No nozzle capacity, mass, inertia law, manual rate or original X profile was increased',DEFAULT_PARAMS.liftNozzleMax===20000&&DEFAULT_PARAMS.sideNozzleMax===5500&&DEFAULT_PARAMS.axialNozzleMax===11000&&DEFAULT_PARAMS.dryMass===1950&&DEFAULT_PARAMS.pitchRateDegS===60&&quickRollManeuverProfile().durationS===1.5);
const bytes=gzipSync(Buffer.from(trace.join('\n')+'\n'),{level:9});mkdirSync(new URL('../qa/',import.meta.url),{recursive:true});writeFileSync(new URL(`../qa/pitch-maneuver-${REPORT_VERSION}.ndjson.gz`,import.meta.url),bytes);
const sourceFiles=['dist/physics.js','tests/paired-dynamics-2.0.mjs','dist/physics-kernel-319.js','dist/vehicle-momentum.js','dist/nozzle-supply.js','dist/pitch-maneuver.js','dist/contact-friction.js','dist/contact-ledger.js','dist/simulation-safety.js','dist/simulation-snapshot.js'];
const report={schema:'roadster-pitch-maneuver-evidence',version:1,createdAt:new Date().toISOString(),modelBuildId:MODEL_BUILD_ID,checks,comparison,runs,manualCases,manualBoundary:{failedAtOrBelowM:lo,passedAtOrAboveM:hi,bracketWidthM:hi-lo},sourceHashes:Object.fromEntries(sourceFiles.map(p=>[p,hash(readFileSync(new URL('../'+p,import.meta.url)))])),trace:{file:`pitch-maneuver-${REPORT_VERSION}.ndjson.gz`,samples:trace.length,bytes:bytes.length,sha256:hash(bytes)},limits:['Numerical continuous inputs are not browser trusted-key evidence.','U controlled pitch and manual E+1 retain different semantics. Manual ground cases remain failed.','Height bracket applies only to the declared continuous-input fixture and external supply.','Headroom preflight samples rays, not a continuous obstacle swept-volume certificate.']};
writeFileSync(new URL(`../qa/pitch-maneuver-${REPORT_VERSION}.json`,import.meta.url),JSON.stringify(report,null,2)+'\n');
assert.ok(checks.every(c=>c.passed),checks.filter(c=>!c.passed).map(c=>c.name).join('\n'));
