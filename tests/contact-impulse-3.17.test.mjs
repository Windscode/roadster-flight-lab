import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import * as CANNON from '../dist/vendor/cannon-es.js';
import {RoadsterSim} from '../dist/physics.js';
import {installCoulombContactFriction} from '../dist/contact-friction.js';
import {installContactLedger} from '../dist/contact-ledger.js';
import {ExperimentRecorder,prepareRecordedStateForCurrentModel,ExperimentPlayback,executeExperiment,replayEligibility,parseExperimentArchive,exportExperimentArchive,loadExperimentArchive,experimentCSV,EXPERIMENT_LIBRARY_KEY} from '../dist/experiment-records.js';
import {parseLandingArchive,loadLandingLibrary,LANDING_LIBRARY_KEY,reexecuteLandingTask} from '../dist/landing-challenge.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
// The before run uses Cannon's native friction projection on the current
// chassis. Reset just the normal/friction solve, then wrap it in the same
// read-only contact ledger. No archived 3.16 solver or snapshot is imported.
class NativeFriction extends RoadsterSim {
  constructor(...args){
    super(...args);
    const solver=this.world.solver;
    assert.equal(solver.constructor.name,'GSSolver');
    solver.solve=Object.getPrototypeOf(solver).solve;
    installContactLedger(this);
  }
}

const hash=b=>createHash('sha256').update(b).digest('hex'),checks=[],analytic=[],cases=[],trace=[];
const currentVariant=`after-${REPORT_VERSION}`;
const check=(name,pass,details={})=>{checks.push({name,passed:!!pass,...details});console.log((pass?'PASS ':'FAIL ')+name);};
const vec=v=>({x:v.x,y:v.y,z:v.z}),state=s=>({position:vec(s.body.position),velocity:vec(s.body.velocity),quaternion:{...s.body.quaternion},angularVelocity:vec(s.body.angularVelocity)});
const tilt=s=>Math.acos(Math.max(-1,Math.min(1,1-2*(s.body.quaternion.x**2+s.body.quaternion.z**2))))*180/Math.PI;
const distance=(a,b)=>Math.hypot(...['x','y','z'].map(k=>a[k]-b[k]));
function slider({fixed,hz,mass,diagonal=false}){
  const world=new CANNON.World({gravity:new CANNON.Vec3(0,-9.81,0)});world.solver.iterations=16;world.solver.tolerance=1e-7;
  world.defaultContactMaterial.friction=.35;world.defaultContactMaterial.restitution=0;
  const body=new CANNON.Body({mass,position:new CANNON.Vec3(0,.5,0),linearDamping:0,angularDamping:0,fixedRotation:true});
  body.addShape(new CANNON.Box(new CANNON.Vec3(.5,.5,.5)));world.addBody(body);
  const floor=new CANNON.Body({mass:0,position:new CANNON.Vec3(0,-.5,0)});floor.addShape(new CANNON.Box(new CANNON.Vec3(100,.5,100)));world.addBody(floor);
  const sim={world,body,wheelStates:[],simTime:0,_integration:{}};if(fixed)installCoulombContactFriction(sim);
  for(let i=0;i<hz*2;i++)world.step(1/hz);body.velocity.set(diagonal?10/Math.sqrt(2):0,0,diagonal?10/Math.sqrt(2):10);
  let excess=0;for(let i=0;i<hz;i++){sim._integration={};world.step(1/hz);excess=Math.max(excess,sim._integration.contactFriction?.maxBudgetExcessNs??0);}
  return{fixed,hz,mass,diagonal,expectedSpeedMps:10-.35*9.81,actualSpeedMps:Math.hypot(body.velocity.x,body.velocity.z),maximumCoulombBudgetExcessNs:excess};
}
for(const fixed of [false,true])for(const hz of [60,120,240])for(const mass of [100,2000])for(const diagonal of [false,true])analytic.push(slider({fixed,hz,mass,diagonal}));
check('Independent Coulomb slider matches v0-mu*g*t for mass, step and direction variants',analytic.filter(r=>r.fixed).every(r=>Math.abs(r.actualSpeedMps-r.expectedSpeedMps)<1e-5&&r.maximumCoulombBudgetExcessNs<1e-8),{baseline:analytic.filter(r=>!r.fixed),corrected:analytic.filter(r=>r.fixed)});
check('The unmodified solver demonstrably violates the same independent friction oracle',analytic.filter(r=>!r.fixed).every(r=>Math.abs(r.actualSpeedMps-r.expectedSpeedMps)>1));

function fixture(Sim,{single=false,height=0,speedKmh=0}={}){
  const s=new Sim({regenForce:0});for(const b of [...s.world.bodies])if(b!==s.body&&b.userData?.id!=='ground')s.world.removeBody(b);s.geometry=s.geometry.filter(g=>g.id==='ground');s.reset('free');s.setAirStabilization(false);
  if(height)s._addBox('fixture-step','step',single?[.6,height,.8]:[12,height,60],single?[-.89,height/2,.4]:[0,height/2,30]);
  s.body.position.set(0,.62,-12);for(let i=0;i<180;i++)s.advanceFixed({brake:1});s.body.velocity.set(0,0,speedKmh/3.6);s.wheelStates.forEach(w=>w.angularVelocityRadS=speedKmh/3.6/s.params.wheelRadius);return s;
}
function summary(){return{coulombPairs:0,contactControlSteps:0,normalEquations:0,wheelStopEquations:0,hullEquations:0,duplicatePointEquations:0,normalImpulseNs:0,normalWorkJ:0,frictionWorkJ:0,constraintKineticDeltaJ:0,maxAbsoluteWorkResidualJ:0,maxNormalForceN:0,maxCoulombBudgetExcessNs:0,pairs:{},firstContact:null};}
function account(sum,s,timeS){
  const l=s._integration?.contactLedger;if(!l)return;sum.coulombPairs+=s._integration.contactFriction?.pairs??0;sum.contactControlSteps++;sum.firstContact??={timeS,state:state(s),ledger:structuredClone(l)};
  for(const [a,b]of [['normalEquations','normalEquationCount'],['wheelStopEquations','wheelStopEquations'],['hullEquations','hullEquations'],['duplicatePointEquations','duplicatePointEquations'],['normalImpulseNs','normalImpulseNs'],['normalWorkJ','normalWorkJ'],['frictionWorkJ','frictionWorkJ'],['constraintKineticDeltaJ','constraintKineticDeltaJ']])sum[a]+=l[b];
  sum.maxAbsoluteWorkResidualJ=Math.max(sum.maxAbsoluteWorkResidualJ,Math.abs(l.workResidualJ));sum.maxNormalForceN=Math.max(sum.maxNormalForceN,l.peakNormalForceN);sum.maxCoulombBudgetExcessNs=Math.max(sum.maxCoulombBudgetExcessNs,s._integration.contactFriction?.maxBudgetExcessNs??0);
  for(const p of l.pairs){if(!sum.pairs[p.id])sum.pairs[p.id]={...p};else{for(const k of ['equations','normalImpulseNs','normalWorkJ'])sum.pairs[p.id][k]+=p[k];sum.pairs[p.id].peakNormalForceN=Math.max(sum.pairs[p.id].peakNormalForceN,p.peakNormalForceN);}}
}
function run(variant,Sim,{hz=120,single=false,height=.1,speedKmh=90,seconds=3,inputAt=()=>({}),kind='severe'}={}){
  const s=fixture(Sim,{single,height,speedKmh}),id=`${variant}-${kind}-${single?'single':'full'}-${hz}`,contacts=summary(),trajectoryHash=createHash('sha256');let peakTilt=0,peakRawDepth=0;
  const initial=s.exportState(),slicesByHz={};for(let i=0;i<hz*seconds;i++){
    const input=inputAt(i);s._advance(1/hz,input);
    const rate=1/s._integration.substepDtS;slicesByHz[rate]=(slicesByHz[rate]??0)+s._integration.completedSubsteps;
    peakTilt=Math.max(peakTilt,tilt(s));peakRawDepth=Math.max(peakRawDepth,0,...s.getContactDiagnostics().map(c=>c.penetrationM));account(contacts,s,(i+1)/hz);
    const actual=state(s);trajectoryHash.update(JSON.stringify(actual));trace.push(JSON.stringify({id,step:i+1,timeS:(i+1)/hz,controlDtS:1/hz,substepDtS:s._integration.substepDtS,substeps:s._integration.completedSubsteps,input,...actual,wheelContacts:s._contactCount,wheelSupports:s.wheelStates.map(w=>({id:w.id,objectId:w.contactObjectId,lengthM:w.suspensionLength,loadN:w.normalLoadN,normal:w.contactNormalWorld,point:w.contactPointWorld})),contactLedger:s._integration.contactLedger??null,friction:s._integration.contactFriction??null}));if(s._fault)break;
  }
  assert.equal(s._fault,null,id);
  assert.ok(Math.abs(s.simTime-initial.state.simTime-seconds)<1e-8,id+' incomplete trajectory');
  const row={id,variant,kind,hz,slicesByHz,single,heightM:height,speedKmh,seconds,initial,final:{...state(s),mode:s.mode,contacts:s._contactCount,fault:s._fault},peakTiltDeg:peakTilt,peakPostStepEquationDepthM:peakRawDepth,contacts,trajectorySha256:trajectoryHash.digest('hex')};cases.push(row);console.log(`${id}: tilt ${peakTilt.toFixed(3)} deg, peak normal ${(contacts.maxNormalForceN/1e6).toFixed(3)} MN, work residual ${contacts.maxAbsoluteWorkResidualJ.toExponential(2)} J`);return row;
}
const branchPairs=[['native-friction',NativeFriction],[currentVariant,RoadsterSim]];
for(const [variant,Sim]of branchPairs)for(const hz of [480,960,1920])for(const single of [false,true])run(variant,Sim,{hz,single});
for(const [variant,Sim]of branchPairs){
  for(const single of [false,true])run(variant,Sim,{single,height:.02,speedKmh:20,seconds:5,kind:'ordinary-seam'});
  run(variant,Sim,{height:0,speedKmh:100,seconds:8,inputAt:()=>({brake:1}),kind:'straight-brake'});
  run(variant,Sim,{height:0,speedKmh:20,seconds:4,inputAt:()=>({steer:.4,throttle:.1}),kind:'ordinary-steer'});
}
check('Contact work equals the actual solver kinetic jump at fixed pose',cases.every(r=>r.contacts.maxAbsoluteWorkResidualJ<1e-6),{scope:'Constraint work only. External forces, suspension and changing geometry are excluded and are not claimed to be globally energy closed.'});
const corrected=cases.filter(r=>r.variant===currentVariant);
check('Corrected real-car tangential impulses stay inside their own contact normal budget',
  corrected.some(r=>r.contacts.coulombPairs>0)&&corrected.every(r=>r.contacts.maxCoulombBudgetExcessNs<1e-8));
const regressions=corrected.filter(r=>r.kind!=='severe').map(r=>{
  const before=cases.find(b=>b.variant==='native-friction'&&b.kind===r.kind&&b.single===r.single);
  assert.deepEqual(r.initial,before.initial);
  return {kind:r.kind,single:r.single,beforeFinal:before.final,afterFinal:r.final,
    identicalAllStepTrajectory:before.trajectorySha256===r.trajectorySha256,peakTiltDeg:r.peakTiltDeg};
});
check('Without rigid strikes, changing the friction projection leaves every pose and speed identical',
  regressions.length===4&&regressions.every(r=>r.identicalAllStepTrajectory&&!r.afterFinal.fault&&r.peakTiltDeg<15));
const convergence=[];for(const [variant]of branchPairs)for(const single of [false,true]){
  const rates=[480,960,1920].map(hz=>cases.find(r=>r.variant===variant&&r.kind==='severe'&&r.hz===hz&&r.single===single));
  const deltas=rates.slice(1).map((r,i)=>({fromHz:rates[i].hz,toHz:r.hz,positionDeltaAt3sM:distance(rates[i].final.position,r.final.position),velocityDeltaAt3sMps:distance(rates[i].final.velocity,r.final.velocity),peakTiltDeltaDeg:Math.abs(rates[i].peakTiltDeg-r.peakTiltDeg)}));
  // Record measured differences. Do not assign a convergence verdict in
  // advance. A final 5 cm, 5 cm/s or 0.5 deg difference is readily observable
  // here. Falling below all three thresholds would still not prove convergence.
  const fine=deltas.at(-1);
  const unresolved=fine.positionDeltaAt3sM>.05||fine.velocityDeltaAt3sMps>.05||fine.peakTiltDeltaDeg>.5;
  convergence.push({variant,single,status:unresolved?'NOT_CONVERGED_FULL_TRAJECTORY':'WITHIN_SAMPLED_DIFFERENCES_ONLY',deltas});
}
const severe=cases.filter(r=>r.kind==='severe');
for(const row of severe.filter(r=>r.variant===currentVariant)){
  const other=severe.find(r=>r.variant==='native-friction'&&r.single===row.single&&r.hz===row.hz);
  assert.deepEqual(row.initial,other.initial);
}
check('Severe impacts retain complete 480/960/1920 Hz runs, measured final deltas and adverse outcomes',
  severe.length===12&&severe.every(r=>r.contacts.normalEquations>0&&r.contacts.normalImpulseNs>0)&&
  convergence.every(r=>r.deltas.every(d=>Object.values(d).every(Number.isFinite))),
  {claim:'Sampled outcome differences are recorded independently of friction and impulse-work checks.'});

async function assertHistoricalReadOnly({source,bytes,path,createSim}){
  assert.notEqual(source.identity.modelVersion,MODEL_VERSION);
  const before=JSON.stringify(source),eligibility=replayEligibility(source);
  const {reason}=eligibility;
  assert.match(reason,/没有此完整状态的迁移器/);
  assert.deepEqual(eligibility,{exact:false,recompute:false,migrationRequired:false,reason});
  const destination=createSim(source.initialSnapshot.physical),initial=destination.exportState();
  let imports=0,steps=0,writes=0;
  const load=destination.importState,step=destination.advanceFixed;
  Object.defineProperty(destination,'importState',{value:function(...args){imports++;return load.apply(this,args);}});
  Object.defineProperty(destination,'advanceFixed',{value:function(...args){steps++;return step.apply(this,args);}});
  for(const recompute of [false,true]){
    assert.throws(()=>new ExperimentPlayback(source,{sim:destination,recompute}),{message:reason});
    await assert.rejects(executeExperiment(source,{createSim:()=>destination,recompute,yieldEvery:0}),{message:reason});
  }
  assert.throws(()=>prepareRecordedStateForCurrentModel(source,destination,{recompute:true}),/没有此历史模型的显式状态迁移器/);
  assert.equal(imports,0);assert.equal(steps,0);assert.deepEqual(destination.exportState(),initial);
  const text=JSON.stringify({schema:'roadster.live-experiment-library',version:1,records:[source]});
  const storage={getItem:key=>key===EXPERIMENT_LIBRARY_KEY?text:null,setItem(){writes++;throw Error('Unexpected write');}};
  const loaded=loadExperimentArchive(storage);
  assert.equal(loaded.warning,null);assert.deepEqual(loaded.records,[source]);
  assert.deepEqual(parseExperimentArchive(JSON.stringify(exportExperimentArchive(loaded.records))),[source]);
  assert.deepEqual(parseExperimentArchive(bytes.toString('utf8')),[source]);
  assert.ok(experimentCSV(source).includes('model='+source.identity.modelVersion));
  assert.equal(writes,0);assert.equal(JSON.stringify(source),before);
  assert.deepEqual(gunzipSync(readFileSync(path)),bytes);
  return{sourceIdentity:source.identity,execution:'rejected-before-import-and-integration',reason,
    physicalImports:imports,physicalSteps:steps,historyViewAndExportRetained:true,sourceUnchanged:true};
}
async function assertCurrentSnapshotRejected({record,createSim,message}){
  assert.equal(record.identity.modelVersion,MODEL_VERSION);
  const allowed=replayEligibility(record);assert.ok(allowed.exact&&allowed.recompute);
  const destination=createSim(record.initialSnapshot.physical),before=destination.exportState();
  let steps=0;const advance=destination.advanceFixed;
  Object.defineProperty(destination,'advanceFixed',{value:function(...args){steps++;return advance.apply(this,args);}});
  assert.throws(()=>new ExperimentPlayback(record,{sim:destination}),{name:'Error',message});
  await assert.rejects(executeExperiment(record,{createSim:()=>destination,recompute:true,yieldEvery:0}),{name:'Error',message});
  assert.equal(steps,0);assert.deepEqual(destination.exportState(),before);
  return{modelVersion:MODEL_VERSION,reason:message,physicalSteps:steps,destinationUnchanged:true};
}

// The old 3.16 -> 3.17 adapter is not a 3.18 full-state migration contract.
// Keep the delivered history and prior 3.17 evidence intact; reject unavailable
// historical state import and task execution, while retaining read/export.
const currentWorld=snapshot=>new RoadsterSim(snapshot.params,{world:snapshot.worldType});
const oldLabPath='v1.4.0:qa/native-ui-3.16/final-81926/current-model-task.json';
const oldLabURL=new URL('./fixtures/landing-lab-3.16.json.gz',import.meta.url);
const oldLabBytes=gunzipSync(readFileSync(oldLabURL)),oldLab=JSON.parse(oldLabBytes);
assert.equal(hash(oldLabBytes),'ad465670001849c16cdd71cd2c2040d19d5380880a55bed472c0b9f0f994bf6e');
const oldLabArchive=parseLandingArchive(oldLabBytes.toString('utf8')),oldLabArchiveText=JSON.stringify(oldLabArchive);let taskHistoryWrites=0;
const taskStorage={getItem:key=>key===LANDING_LIBRARY_KEY?oldLabArchiveText:null,setItem(){taskHistoryWrites++;throw Error('History reads and exports must not save');}},loadedTask=loadLandingLibrary(taskStorage);
assert.equal(loadedTask.warning,null);assert.deepEqual(loadedTask.value.records,[oldLab]);assert.deepEqual(parseLandingArchive(JSON.stringify(loadedTask.value)),oldLabArchive);assert.equal(taskHistoryWrites,0);assert.equal(taskStorage.getItem(LANDING_LIBRARY_KEY),oldLabArchiveText);
const oldTaskDestination=currentWorld(oldLab.initialSnapshot.physical),oldTaskDestinationBefore=oldTaskDestination.exportState();
assert.throws(()=>prepareRecordedStateForCurrentModel(oldLab,oldTaskDestination,{recompute:true}),{name:'Error',message:'没有此历史模型的显式状态迁移器'});assert.deepEqual(oldTaskDestination.exportState(),oldTaskDestinationBefore);
// The task API builds its ordinary settled current fixture before checking the
// archived identity. Record those 240 preparation steps honestly; neither the
// historical state nor its task controller may be imported/started.
const taskCalls={advanceFixed:0,importState:0,setPoseTarget:0},taskMethods=Object.fromEntries(Object.keys(taskCalls).map(key=>[key,Object.getOwnPropertyDescriptor(RoadsterSim.prototype,key)]));
try{
  for(const key of Object.keys(taskCalls)){const original=RoadsterSim.prototype[key];Object.defineProperty(RoadsterSim.prototype,key,{configurable:true,...taskMethods[key],value:function(...args){taskCalls[key]++;return original.apply(this,args);}});}
  await assert.rejects(reexecuteLandingTask(oldLab,{yieldEvery:0}),{name:'Error',message:'Original task model/build is not installed; old results remain viewable/exportable. Create a new current-model task explicitly.'});
}finally{for(const key of Object.keys(taskCalls))if(taskMethods[key])Object.defineProperty(RoadsterSim.prototype,key,taskMethods[key]);else delete RoadsterSim.prototype[key];}
assert.deepEqual(gunzipSync(readFileSync(oldLabURL)),oldLabBytes);assert.deepEqual(oldLabArchive.records,[oldLab]);
const oldLabHistory={sourceIdentity:oldLab.identity,recordType:oldLab.schema,execution:'historical-task-refused-before-import-or-controller-start',historyViewAndExportRetained:true,originalFileBytesUnchanged:true,archiveValuesUnchanged:true,storageWrites:taskHistoryWrites,physicalImports:taskCalls.importState,fixtureSettlingSteps:taskCalls.advanceFixed,taskStartRequests:taskCalls.setPoseTarget,fullStatePreparation:'explicitly-refused-no-migrator',scope:'The task API prepares a new current-model fixture for 240 settling steps before refusing the unavailable historical identity. No historical state is imported and no task controller starts; this does not claim zero physical steps in fixture preparation.'};
check('Real delivered 3.16 laboratory task retains original bytes and export but refuses undeclared current-model migration',oldLabHistory.physicalImports===0&&oldLabHistory.fixtureSettlingSteps===240&&oldLabHistory.taskStartRequests===0,{sourceFile:oldLabPath,sourceSha256:hash(oldLabBytes),...oldLabHistory});

// Test geometry independently: both the recorded state and destination use the
// genuine current model. The destination adds a real collision fixture; no old
// snapshot version or geometry signature is rewritten to manufacture migration.
const lab=currentWorld(oldLab.initialSnapshot.physical),geometryRecorder=new ExperimentRecorder({getSim:()=>lab,getContext:()=> 'lab'});
geometryRecorder.start({name:`${REPORT_VERSION} current-model geometry rejection fixture`});
const geometryInput=geometryRecorder.beforeStep({}),geometryTelemetry=lab.advanceFixed(geometryInput);geometryRecorder.afterStep(geometryTelemetry,geometryInput);
const geometryRecord=geometryRecorder.finish(),mismatchedWorld=snapshot=>{const destination=currentWorld(snapshot);destination._addBox('current-geometry-mismatch','fixture',[1,1,1],[30,1,30]);return destination;};
const currentGeometryRejection=await assertCurrentSnapshotRejected({record:geometryRecord,createSim:mismatchedWorld,message:'快照不可恢复：场景几何或世界类型不匹配'});
check('A genuine current-model laboratory snapshot independently refuses a changed collision world before integration',currentGeometryRejection.physicalSteps===0&&currentGeometryRejection.destinationUnchanged,{...currentGeometryRejection,recordIdentity:geometryRecord.identity,sourceGeometrySignature:geometryRecord.initialSnapshot.physical.geometrySignature,destinationGeometrySignature:mismatchedWorld(geometryRecord.initialSnapshot.physical).exportState().geometrySignature});

const sourcePath='v1.4.0:qa/city-drive-native-3.16/native-experiment.json';
const sourceURL=new URL('./fixtures/native-city-3.16.json.gz',import.meta.url);
const sourceBytes=gunzipSync(readFileSync(sourceURL)),source=JSON.parse(sourceBytes);
assert.equal(hash(sourceBytes),'23e2f26043f33ffdd8ef9515b1b780d8184eda66903c2f52cf4ae6e7454480b2');
assert.equal(source.stepCount,22848);
const s=new RoadsterSim(source.initialSnapshot.physical.params);
const oldCityHistory=await assertHistoricalReadOnly({source,bytes:sourceBytes,path:sourceURL,createSim:currentWorld}),oldCityRejected=oldCityHistory.execution==='rejected-before-import-and-integration',oldCityReason=oldCityHistory.reason;
// Current city has intentionally added/moved solid architecture. Establish a
// fresh, declared current-world initial condition; never rewrite an old hash.
s.reset('free');s.body.position.set(-200,.62,-345);s.body.quaternion.set(0,0,0,1);s.body.aabbNeedsUpdate=true;for(let i=0;i<124;i++)s.advanceFixed({});
const recorder=new ExperimentRecorder({getSim:()=>s,getContext:()=> 'city'});recorder.start({name:`${REPORT_VERSION} continuous city contact provenance`,kind:'manual',lineage:{sourceId:source.id,sourceIdentity:source.identity,sourceSha256:hash(sourceBytes),meaning:'New current-world experiment using the prior effective input program as a route reference. No claim of the old physical world or exact replay.'}});
const cityContacts=summary(),cityTrace=[],startPosition=vec(s.body.position),cityGeometry=s.exportState().geometrySignature;let step=0,pathLength=0,previous=vec(s.body.position),firstHull=null,peakSpeed=0,peakTilt=0;
for(const run of source.inputRuns)for(let i=0;i<run.steps;i++){
  const input=structuredClone(run.input);recorder.beforeStep(input);const t=s.advanceFixed(input);recorder.afterStep(t,input);step++;pathLength+=distance(previous,s.body.position);previous=vec(s.body.position);peakSpeed=Math.max(peakSpeed,s.body.velocity.length());peakTilt=Math.max(peakTilt,tilt(s));account(cityContacts,s,step/120);
  if(s._integration.contactLedger?.hullEquations)firstHull??={step,timeS:step/120,state:state(s),ledger:structuredClone(s._integration.contactLedger)};
  cityTrace.push(JSON.stringify({step,timeS:step/120,input,...state(s),wheelContacts:s._contactCount,contactLedger:s._integration.contactLedger??null}));if(s._fault)break;
}
const currentCityRecord=recorder.finish(s._fault?'failed':'completed',s._fault??'All 22848 prior driver-input steps integrated in the declared current city');
const city={sourceFile:sourcePath,sourceSha256:hash(sourceBytes),sourceIdentity:source.identity,sourceGeometrySignature:source.initialSnapshot.physical.geometrySignature,currentGeometrySignature:cityGeometry,oldCityMigrationRejected:oldCityRejected,oldCityMigrationReason:oldCityReason,execution:'new-current-world-experiment-with-prior-driver-input-program',initialization:'Current city and source parameter values, reset free, declared position (-200,0.62,-345), upright and at rest, 124 settling steps. No mid-route resets or position changes.',steps:step,durationS:step/120,pathLengthM:pathLength,initialPosition:startPosition,final:{...state(s),mode:s.mode,contacts:s._contactCount,fault:s._fault},peakSpeedMps:peakSpeed,peakTiltDeg:peakTilt,contacts:cityContacts,firstHull,recordFile:`city-contact-provenance-${REPORT_VERSION}.record.json.gz`,traceFile:`city-contact-provenance-${REPORT_VERSION}.ndjson.gz`,scope:'Numerical current-model experiment using the production recorder/solver. The reference input was originally captured with native browser keys in 3.16; this execution is not a new native-browser or GPU observation.'};
function classified(contacts){
  const pairs=Object.values(contacts.pairs);
  return contacts.normalEquations>0&&
    contacts.normalEquations===contacts.wheelStopEquations+contacts.hullEquations&&
    pairs.every(p=>p.vehiclePart!=='unresolved'&&p.equations>0&&p.normalImpulseNs>=0)&&
    pairs.reduce((sum,p)=>sum+p.equations,0)===contacts.normalEquations&&
    Math.abs(pairs.reduce((sum,p)=>sum+p.normalImpulseNs,0)-contacts.normalImpulseNs)<1e-6&&
    contacts.maxAbsoluteWorkResidualJ<1e-6&&contacts.maxCoulombBudgetExcessNs<1e-8;
}
// This open-loop 3.16 input sequence meets different streets and brake
// dynamics in 2.0. Keep the stalled outcome and original distance verdict.
// The long-drive gate below uses the current road, with no resuming or
// teleporting an obstructed vehicle.
city.originalDistanceThresholdM=900;
city.referenceDistanceReached=pathLength>city.originalDistanceThresholdM;
city.inputOutcome=city.referenceDistanceReached?'distance-reached':'distance-not-reached';
// A change in wheel stopping can keep this low-speed run off the wall.
// Do not turn a historical driver's steering into a requirement to crash.
assert.deepEqual(currentCityRecord.inputRuns,source.inputRuns);
const curbHits=Object.values(cityContacts.pairs).filter(p=>
  p.vehiclePart.startsWith('wheel-stop-')&&p.objectId.endsWith('-pavement')&&p.normalImpulseNs>0);
check('Every archived input is applied, with classified contacts at both street curbs and the original distance verdict',
  step===source.stepCount&&currentCityRecord.stepCount===step&&!s._fault&&currentCityRecord.status==='completed'&&
  cityContacts.wheelStopEquations>0&&new Set(curbHits.map(p=>p.objectId)).size>=2&&
  Boolean(firstHull)===(cityContacts.hullEquations>0)&&classified(cityContacts),
  {steps:step,pathLengthM:pathLength,inputOutcome:city.inputOutcome,wheelStopEquations:cityContacts.wheelStopEquations,
    hullEquations:cityContacts.hullEquations,curbs:curbHits.map(p=>p.objectId)});

// Cover successive wheel and body strikes explicitly in the production city.
// Start at rest facing the pavement beside the market, approach at 4 m/s,
// then brake on the first recorded body contact. No reset after settling.
function curbAndPost(){
  const sim=new RoadsterSim(source.initialSnapshot.physical.params),b=sim.body,contacts=summary();
  sim.reset('free');b.position.set(-200,.62,-254);
  b.quaternion.setFromEuler(0,-Math.PI/2,0,'YXZ');b.aabbNeedsUpdate=true;
  for(let i=0;i<124;i++)sim.advanceFixed({});
  const initial=state(sim);
  let firstWheelStep=null,firstHullStep=null,steps=0;
  for(let k=1;k<=720;k++){
    const input=firstHullStep?{brake:1}:{throttle:Math.max(0,Math.min(.45,(4-b.velocity.length())*.45+.05))};
    sim.advanceFixed(input);
    assert.equal(sim._fault,null);
    steps=k;account(contacts,sim,k/120);
    const ledger=sim._integration.contactLedger;
    if(ledger?.wheelStopEquations)firstWheelStep??=k;
    if(ledger?.hullEquations)firstHullStep??=k;
    if(firstHullStep&&k-firstHullStep>=42)break;
  }
  return {initial,final:state(sim),steps,firstWheelStep,firstHullStep,contacts};
}
const post=curbAndPost(),pairsAtPost=Object.values(post.contacts.pairs);
check('A continuous market approach registers a loaded wheel on the curb before a nose strike at the upper walkway post',
  post.firstWheelStep>0&&post.firstHullStep>post.firstWheelStep&&classified(post.contacts)&&
  pairsAtPost.some(p=>p.objectId==='street-market-front--1-2-pavement'&&p.vehiclePart.startsWith('wheel-stop-')&&p.normalImpulseNs>0)&&
  pairsAtPost.some(p=>p.objectId==='plan-weave-upper-post--1--254'&&p.vehiclePart==='front-nose'&&p.normalImpulseNs>0),
  {wheel:post.firstWheelStep,nose:post.firstHullStep,wheelStopEquations:post.contacts.wheelStopEquations,hullEquations:post.contacts.hullEquations});

// An independent long-distance experiment follows the actual 2.0 cross-city deck
// for >900 m before requesting a right turn into the descending guardrail.
// This is an intentional contact fixture, not a successful route challenge.
function crossCity(){
  const sim=new RoadsterSim(),b=sim.body,p=b.position,dt=1/120,contacts=summary();
  const clamp=(v,min=-1,max=1)=>Math.max(min,Math.min(max,v));
  p.set(-515,35/11+.62,-225);
  b.quaternion.setFromEuler(-Math.atan(1/11),Math.PI/2,0,'YXZ');
  b.aabbNeedsUpdate=true;
  for(let i=0;i<240;i++)sim._advance(dt,{brake:1});
  const initial=state(sim),trace=createHash('sha256');
  let length=0,turnM=null,steps=0;
  for(;steps<90*120&&!contacts.hullEquations;steps++){
    const speed=b.velocity.length(),target=Math.atan2(10,-225-p.z);
    const difference=target-sim._angles().heading;
    const error=Math.atan2(Math.sin(difference),Math.cos(difference));
    if(p.x>406)turnM??=length;
    const input={steer:turnM===null?clamp(error*1.2):1,
      throttle:clamp((14-speed)*.28+.025,0,.5),brake:clamp((speed-14)*.25,0,.5)};
    const before=p.clone();sim._advance(dt,input);
    assert.equal(sim._fault,null);
    length+=p.distanceTo(before);account(contacts,sim,(steps+1)*dt);
    trace.update(JSON.stringify({input,...state(sim)}));
  }
  return {initial,final:state(sim),steps,length,turnM,contacts,trajectorySha256:trace.digest('hex')};
}
const longRoute=crossCity();
check('A continuous current-world drive reaches the 900 m gate, then records the first commanded barrier strike',
  longRoute.turnM>900&&longRoute.length>longRoute.turnM&&longRoute.final.position.x-longRoute.initial.position.x>900&&
  longRoute.contacts.hullEquations>0&&classified(longRoute.contacts)&&
  Object.values(longRoute.contacts.pairs).some(p=>p.vehiclePart==='front-nose'&&p.objectId==='cross-city-barrier-2-1'&&p.normalImpulseNs>0),
  {distanceM:longRoute.length,turnM:longRoute.turnM,physicalSteps:longRoute.steps});
check('Original city history stays read-only and the referenced input route is explicitly a new current-model experiment',oldCityRejected&&oldCityHistory.physicalImports===0&&oldCityHistory.physicalSteps===0&&currentCityRecord.identity.modelVersion===MODEL_VERSION&&source.identity.modelVersion!==MODEL_VERSION&&gunzipSync(readFileSync(sourceURL)).equals(sourceBytes),{...oldCityHistory,routeExecutionIdentity:currentCityRecord.identity,sourceGeometrySignature:source.initialSnapshot.physical.geometrySignature,currentGeometrySignature:cityGeometry,geometryScope:'Unavailable historical-model refusal and current-world collision geometry are independent contracts; geometry refusal is tested above with a genuine current-model state.'});

mkdirSync(new URL('../qa/',import.meta.url),{recursive:true});
const compressed=(name,data)=>{const bytes=gzipSync(Buffer.from(data),{level:9});writeFileSync(new URL('../qa/'+name,import.meta.url),bytes);return{file:name,bytes:bytes.length,sha256:hash(bytes)};};
const traceArtifact=compressed(`contact-impulse-${REPORT_VERSION}.ndjson.gz`,trace.join('\n')+'\n'),cityTraceArtifact=compressed(city.traceFile,cityTrace.join('\n')+'\n'),cityRecordArtifact=compressed(city.recordFile,JSON.stringify(currentCityRecord));
const sources=['dist/physics.js','dist/physics-kernel-319.js','dist/vehicle-momentum.js','dist/tire-dynamics.js','dist/resource-wheels.js','dist/contact-friction.js','dist/contact-ledger.js','dist/wheel-contact-envelope.js','dist/wheel-stop.js','dist/contact-step-schedule.js','dist/experiment-records.js'];
const report={schema:'roadster-contact-pair-impulse-work',version:2,createdAt:new Date().toISOString(),modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,status:checks.every(c=>c.passed)?'friction-and-ordinary-regressions-passed':'failed',severeTrajectoryUnresolved:convergence.some(r=>r.status==='NOT_CONVERGED_FULL_TRAJECTORY'),checks,analytic,cases,regressions,convergence,city,post,longRoute,sourceHashes:Object.fromEntries(sources.map(p=>[p,hash(readFileSync(new URL('../'+p,import.meta.url)))])),artifacts:{trace:{...traceArtifact,samples:trace.length},cityTrace:{...cityTraceArtifact,samples:cityTrace.length},cityRecord:cityRecordArtifact},limits:['Normal force is a discrete impulse divided by the actual slice duration. Its peak is resolution-dependent and cannot be treated as a structural load rating.','Hard stops and compliant support use the same clipped sphere. Severe asymmetric post-impact trajectories remain sensitive to the integration interval.','Exact duplicate contact-point accounting does not prove every near-coincident manifold point is physically appropriate.','Impulse-work closure isolates the constraint solve; it is not a complete deformable tyre or damage energy model.']};
writeFileSync(new URL(`../qa/contact-impulse-${REPORT_VERSION}.json`,import.meta.url),JSON.stringify(report,null,2)+'\n');
assert.ok(checks.every(c=>c.passed),checks.filter(c=>!c.passed).map(c=>c.name).join('\n'));
