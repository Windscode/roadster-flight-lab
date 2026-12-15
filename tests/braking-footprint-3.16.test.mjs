import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import * as CANNON from '../dist/vendor/cannon-es.js';
import {RoadsterSim} from '../dist/physics.js';
import {circularWheelSupport as crownSupport} from '../dist/wheel-contact-envelope.js';
import {circularWheelSupport as oldSupport} from './fixtures/wheel-support-three-station-before-3.16.mjs';
import {contentLabel} from '../dist/experiment-records.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
const dt=1/120,checks=[],cases=[],trace=[],geometries=[],r=.37,w=.1325,hash=x=>createHash('sha256').update(x).digest('hex'),v=(x=0,y=0,z=0)=>new CANNON.Vec3(x,y,z);
const check=(name,pass,detail={})=>{checks.push({name,passed:!!pass,...detail});console.log(`${pass?'PASS':'FAIL'} ${name}`);};
// Hold the complete force solver and symmetric configuration fixed. The only
// change is the support query, selected before each run. The unmodified public
// path always uses the current crown, including its wheel-spin coupling.
assert.equal(hash(readFileSync(new URL('./fixtures/wheel-support-three-station-before-3.16.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n')),
  'cf4da2df7e85b2ccf8bbc7fdaf10b9463948a9b82246882a6ef6f8c638508cda');
function observeWheels(sim,variant) {
  const original=sim._wheels,metrics={slices:0,peakTorqueResidualNm:0,peakForceResidualN:0};
  sim._wheels=function(dt,input){
    const b=this.body,torque=b.torque.clone(),force=b.force.clone();
    if(variant==='three-station-before')original.call(this,dt,input,oldSupport);
    else original.call(this,dt,input);
    assert.equal(this.getRouteSurface(),null);
    metrics.slices++;
    for(const wheel of this.wheelStates){
      assert.ok(wheel.contact);
      const point=wheel.contactPointWorld,n=wheel.contactNormalWorld;
      assert.equal(this._surfaceAt(point,n.y),null);
      assert.equal(this._surfaceMu(point,n.y),this.params.tireMu);
      const normal=v(n.x,n.y,n.z),delta=v(point.x,point.y,point.z).vsub(b.position);
      const forward=b.quaternion.vmult(v(Math.sin(wheel.steer),0,Math.cos(wheel.steer)));
      forward.vsub(normal.scale(forward.dot(normal)),forward);forward.normalize();
      const right=normal.cross(forward);
      const f=normal.scale(wheel.normalLoadN).vadd(forward.scale(wheel.longitudinalForceN)).vadd(right.scale(wheel.lateralForceN));
      force.vadd(f,force);torque.vadd(delta.cross(f),torque);
      assert.ok(Math.hypot(wheel.longitudinalForceN,wheel.lateralForceN)<=this.params.tireMu*wheel.normalLoadN+1e-7);
    }
    metrics.peakTorqueResidualNm=Math.max(metrics.peakTorqueResidualNm,b.torque.vsub(torque).length());
    metrics.peakForceResidualN=Math.max(metrics.peakForceResidualN,b.force.vsub(force).length());
  };
  return metrics;
}
function brakeBudget(q,radius) {
  // Rolling resistance acts independently of the pedal. Verify its own limit
  // as well as the actual service + regenerative torque against the command.
  const commanded=q.serviceBrakeTorqueNm+q.regenBrakeTorqueNm;
  return Number.isFinite(q.angularVelocityRadS)&&q.gripUse<=1+1e-10&&
    q.rollingBrakeTorqueNm>=0&&q.rollingBrakeTorqueNm<=.011*q.normalLoadN*radius+1e-6&&
    commanded>=0&&commanded<=q.brakeDemandN*radius+1e-6&&
    Math.abs(q.brakeTorqueNm-q.rollingBrakeTorqueNm-commanded)<1e-6;
}
function flat(){const s=new RoadsterSim({supplyMode:'finite'});for(const b of [...s.world.bodies])if(b!==s.body&&b.userData?.id!=='ground')s.world.removeBody(b);s.body.position.set(0,.62,-350);for(let i=0;i<360;i++)s.step(dt);return s;}
for(const speed of [100,200,300])for(const sign of [-1,1]){
  const initialSim=flat();initialSim.body.velocity.z=speed/3.6;initialSim.wheelStates.forEach(q=>q.angularVelocityRadS=initialSim.body.velocity.z/initialSim.params.wheelRadius);initialSim.body.quaternion.setFromEuler(0,sign*1e-5,0);const initial=initialSim.exportState();
  for(const variant of ['three-station-before','continuous-crown-after']){
    const s=flat();s.importState(initial);
    assert.deepEqual(s.exportState(),initial);
    const metrics=observeWheels(s,variant);
    let maxYaw=0,maxRoll=0,stopped=false,minContacts=4,rigid=0,refined=0,maximumPatchStation=0,firstOuter=null,forceLimits=true,tick=0;
    for(;tick<1200;tick++){
      const t=s.step(dt,{brake:1}),fw=s.body.quaternion.vmult(v(0,0,1)),yaw=Math.atan2(fw.x,fw.z)*180/Math.PI;
      maxYaw=Math.max(maxYaw,Math.abs(yaw));maxRoll=Math.max(maxRoll,Math.abs(t.rollDeg));minContacts=Math.min(minContacts,t.contactCount);rigid+=t.rigidContactCount;refined+=Number(t.integration.substeps>1);
      forceLimits&&=Math.abs(t.wheelStates.reduce((a,q)=>a+q.brakeDemandN,0)-s.params.brakeForce)<1e-8&&t.wheelStates.every(q=>brakeBudget(q,s.params.wheelRadius));
      maximumPatchStation=Math.max(maximumPatchStation,...t.wheelStates.map(q=>Math.abs(q.contactGeometry?.stationM??0)));
      if(!firstOuter&&t.wheelStates.some(q=>Math.abs(q.contactGeometry?.stationM??0)>.1))firstOuter={timeS:(tick+1)*dt,yawDeg:yaw,rollDeg:t.rollDeg,stationsM:t.wheelStates.map(q=>q.contactGeometry?.stationM??null)};
      trace.push(JSON.stringify({variant,speedKmh:speed,yawSign:sign,step:tick+1,timeS:(tick+1)*dt,speedKmhAfter:t.speedKmh,position:t.position,quaternion:t.quaternion,velocity:t.velocity,yawDeg:yaw,rollDeg:t.rollDeg,contacts:t.contactCount,rigid:t.rigidContactCount,integration:t.integration,wheels:t.wheelStates.map(q=>({id:q.id,normalLoadN:q.normalLoadN,contactPoint:q.contactPointWorld,contactNormal:q.contactNormalWorld,contactGeometry:q.contactGeometry,brakeDemandN:q.brakeDemandN,brakeTorqueNm:q.brakeTorqueNm,regenTorqueNm:q.regenBrakeTorqueNm,rollingTorqueNm:q.rollingBrakeTorqueNm,serviceTorqueNm:q.serviceBrakeTorqueNm,gripUse:q.gripUse}))}));
      if(t.fault)break;if(t.speedKmh<.36){stopped=true;break;}
    }
    const row={variant,speedKmh:speed,yawSign:sign,initialSnapshot:initial,initialSnapshotLabel:contentLabel(initial),stopped,maxYawDeg:maxYaw,maxRollDeg:maxRoll,durationS:(tick+1)*dt,finalSpeedKmh:s.telemetry().speedKmh,minWheelContacts:minContacts,rigidContactSamples:rigid,refinedControlSteps:refined,maximumAbsolutePatchStationM:maximumPatchStation,firstOuter,forceLimits,metrics,fault:s.telemetry().fault};cases.push(row);console.log(`${variant} ${speed} km/h / ${sign}: stopped=${stopped}; max yaw ${maxYaw.toFixed(9)} deg; max roll ${maxRoll.toFixed(9)} deg; patch ${maximumPatchStation.toFixed(9)} m.`);
  }
}
const before=cases.filter(c=>c.variant==='three-station-before'),after=cases.filter(c=>c.variant==='continuous-crown-after');
check('The frozen support reproduces the defect from identical complete initial snapshots using the same production wheel solver',
  before.length===6&&before.every((c,i)=>c.initialSnapshotLabel===after[i].initialSnapshotLabel&&c.stopped&&c.maxYawDeg>.01&&c.firstOuter?.timeS<=.025+1e-12));
check('Every contact supplies its full reconstructed force and r cross F to the combined body plus wheel system',
  cases.every(c=>c.metrics.slices>0&&c.metrics.peakTorqueResidualNm<1e-7&&c.metrics.peakForceResidualN<1e-7));
check('The original six perturbed 100/200/300 km/h braking cases retain the unchanged stopping and 0.01 degree yaw limits',after.every(c=>c.stopped&&c.maxYawDeg<.01&&!c.fault));
check('Both branches keep four supporting tyres, zero rigid impacts and zero contact refinement, isolating the contact patch selection',cases.every(c=>c.minWheelContacts===4&&c.rigidContactSamples===0&&c.refinedControlSteps===0));
check('The original per-wheel force, brake budget, torque and grip limits remain satisfied with no suppression of the actual contact moment',cases.every(c=>c.forceLimits)&&after.every(c=>c.maximumAbsolutePatchStationM<.001)&&before.every(c=>c.maximumAbsolutePatchStationM===w));
function boxWorld(half,position=v()) {const world=new CANNON.World(),body=new CANNON.Body({mass:0,shape:new CANNON.Box(half)});body.position.copy(position);world.addBody(body);return world;}
const plane=boxWorld(v(100,.05,100),v(0,.05,0));
function query(world,{x=0,roll=0,support=crownSupport}={}){
  const q=new CANNON.Quaternion();q.setFromEuler(0,0,roll);const mount=v(x,.75,0),up=q.vmult(v(0,1,0)),forward=q.vmult(v(0,0,1)),right=up.cross(forward),result=new CANNON.RaycastResult();
  if(!support(world,{mount,up,forward,radius:r,halfWidth:w,minLength:-r,maxLength:1},result))return null;
  const length=result.distance-r,centre=mount.vsub(up.scale(length)),delta=result.hitPointWorld.vsub(centre),row={rollRad:roll,mountX:x,point:{...result.hitPointWorld},normal:{...result.hitNormalWorld},suspensionLengthM:length,localStationM:delta.dot(right),radiusResidualM:delta.length()-r,widthMarginM:w-Math.abs(delta.dot(right)),feature:result.wheelSupport?.feature,method:result.wheelSupport?.method};geometries.push(row);return row;
}
const epsilon=1e-6,near=[query(plane,{roll:-epsilon}),query(plane,{roll:0}),query(plane,{roll:epsilon})],oldNear=[query(plane,{roll:-epsilon,support:oldSupport}),query(plane,{roll:epsilon,support:oldSupport})];
check('At infinitesimal camber the continuous tread patch obeys the geometric radius bound instead of jumping the entire tyre half-width',Math.abs(near[2].localStationM-near[0].localStationM)<=2*r*Math.sin(epsilon)+1e-10&&oldNear.every(g=>Math.abs(Math.abs(g.localStationM)-w)<=Number.EPSILON),{crownStationsM:near.map(g=>g.localStationM),oldStationsM:oldNear.map(g=>g.localStationM),perturbationRad:epsilon});
const shoulderAngle=Math.asin(w/r),shoulder=[query(plane,{roll:shoulderAngle-epsilon}),query(plane,{roll:shoulderAngle+epsilon})];
check('The crown-to-shoulder transition stays continuous and its contact point lies on the declared rounded envelope and static face',Math.abs(shoulder[1].localStationM-shoulder[0].localStationM)<=2*r*epsilon+1e-10&&[...near,...shoulder].every(g=>Math.abs(g.point.y-.1)<1e-9&&Math.abs(g.radiusResidualM)<1e-9&&g.widthMarginM>=-1e-9&&Math.abs(g.normal.y-1)<1e-9));
const narrow=boxWorld(v(.2,.05,2),v(0,.05,0)),transition=[query(narrow,{x:.2-epsilon}),query(narrow,{x:.2+epsilon})],inside=query(narrow,{x:.2+w-epsilon}),outside=query(narrow,{x:.2+w+epsilon});
check('A finite face-to-edge contact is continuous while a point beyond the actual tyre width supplies no support',transition.every(Boolean)&&Math.abs(transition[1].suspensionLengthM-transition[0].suspensionLengthM)<1e-9&&Math.hypot(transition[1].normal.x-transition[0].normal.x,transition[1].normal.y-transition[0].normal.y)<2*epsilon/r&&inside!==null&&outside===null&&Math.abs(inside.radiusResidualM)<1e-9,{transition,inside,outside});
const bytes=gzipSync(Buffer.from(trace.join('\n')+'\n'),{level:9}),traceName=`braking-footprint-${REPORT_VERSION}.ndjson.gz`;writeFileSync(new URL('../qa/'+traceName,import.meta.url),bytes);
const sources=['dist/physics.js','dist/simulation-snapshot.js','dist/wheel-contact-envelope.js','dist/wheel-stop.js','dist/tire-dynamics.js','tests/fixtures/wheel-support-three-station-before-3.16.mjs','dist/physics-kernel-319.js','dist/resource-wheels.js','dist/vehicle-momentum.js','tests/braking-footprint-3.16.test.mjs'];
const report={schema:'roadster-continuous-tread-braking-regression',version:2,createdAt:new Date().toISOString(),modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,status:checks.every(c=>c.passed)?'passed':'failed',checks,cases,geometryChecks:geometries,sourceHashes:Object.fromEntries(sources.map(path=>[path,hash(readFileSync(new URL('../'+path,import.meta.url)))])),baselineProvenance:{source:'Three-station query from the pre-crown 3.16 candidate. Both branches use the identical current wheel and momentum solvers. The obsolete force-pass fixture is never executed.'},trace:{file:traceName,samples:trace.length,bytes:bytes.length,sha256:hash(bytes)},modelDefinition:{supportEnvelope:'radius-R sphere clipped to |local axle x|<=existing half tyre width',radiusM:r,halfWidthM:w,shoulderRadiusM:Math.sqrt(r*r-w*w),existingRigidStop:'same continuous clipped-sphere envelope in both branches',forceChanges:'none; existing force at the returned contact point retains its real lever arm',numericalEPSM:1e-8},limits:['This is an explicit rounded support-envelope approximation, not a measured tyre profile or an OEM tyre calibration. The loaded suspension and rigid limit share the same shape.','The initial three-flat-section minimum was a defective discontinuous support selection. Its failure is preserved here, not removed by changing brake/yaw acceptance limits.','Severe curb impacts have a separate contact-impulse test. A flat brake run cannot establish impact convergence.']};writeFileSync(new URL(`../qa/braking-footprint-${REPORT_VERSION}.json`,import.meta.url),JSON.stringify(report,null,2)+'\n');assert.ok(checks.every(c=>c.passed),checks.filter(c=>!c.passed).map(c=>c.name).join('\n'));
