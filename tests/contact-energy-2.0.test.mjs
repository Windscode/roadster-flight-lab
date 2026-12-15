// Separate the static-contact, chassis-work and battery invariants. Initial
// conditions may be assigned once. Each measured trajectory uses only forces.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {RoadsterSim} from '../dist/physics.js';
import {Vec3,Quaternion} from '../dist/vendor/cannon-es.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';

const report={modelBuildId:MODEL_BUILD_ID,ramps:[],limits:[],disturbances:[],work:[],power:[]};
const v=(...xyz)=>new Vec3(...xyz);
function advance(sim,input={},hz=120) {
  sim._advance(1/hz,input);
  assert.equal(sim._fault,null);
  assert.equal(sim._integration.maxRigidContacts,0,'A rigid obstacle must not hold or dissipate for the tyres');
}
function place(b,grade,yaw) {
  const ramp=new Quaternion(),heading=new Quaternion();
  ramp.setFromEuler(-Math.atan(grade),0,0);heading.setFromEuler(0,yaw,0);
  b.quaternion.copy(ramp.mult(heading));b.aabbNeedsUpdate=true;
  return ramp;
}
function settle(s) {
  for(let i=0;i<240;i++)advance(s,{brake:1});
  assert.equal(s._contactCount,4);
  return s;
}
function plane(params={},grade=0,yaw=0) {
  const s=new RoadsterSim({airDensity:0,...params}),b=s.body;
  for(const other of [...s.world.bodies])if(other!==b)s.world.removeBody(other);
  s.geometry=[];s.reset('free');s.setAirStabilization(false);
  const ramp=place(b,grade,yaw);
  s._addBox('plane','floor',[4000,1,4000],ramp.vmult(v(0,-.5,0)).toArray(),[-Math.atan(grade),0,0]);
  b.position.copy(ramp.vmult(v(0,.62,0)));
  return settle(s);
}

// The original counterexample was the real 14/85 city ramp. Locked wheel
// speeds and spare grip alone did not prevent 0.4–0.8 m per minute of creep.
for(const [hz,sign,roadSurface,brake,empty,seconds] of [
  [120,1,'dry',1,false,60],[120,1,'wet',1,false,60],
  [60,-1,'dry',0,true,10],[240,-1,'wet',0,true,10]
]){
  const s=new RoadsterSim({roadSurface}),b=s.body;
  s.reset('skyway');b.position.set(200,7.62,-127.5*sign);place(b,sign*14/85,0);
  settle(s);if(empty)s.prepareEnergy(0);
  const start=b.position.clone(),heat=s._resourceLedger.tireDissipationJ;
  let driftM=0,grip=0,peakSpin=0;
  for(let i=0;i<seconds*hz;i++){
    advance(s,{brake},hz);assert.equal(s._contactCount,4);
    driftM=Math.max(driftM,start.distanceTo(b.position));
    for(const w of s.wheelStates){
      assert.equal(w.contactObjectId,sign>0?'skyway-south-ramp':'skyway-north-ramp');
      grip=Math.max(grip,w.gripUse);peakSpin=Math.max(peakSpin,Math.abs(w.angularVelocityRadS));
    }
  }
  const tireJ=s._resourceLedger.tireDissipationJ-heat;
  assert.ok(driftM<1e-4&&grip<.30&&peakSpin<1e-4&&tireJ<.01);
  if(empty)assert.equal(s.telemetry().energyAccounting.remainingJ,0);
  const row={hz,sign,roadSurface,brake,empty,seconds,driftM,grip,peakSpin,tireJ};
  if(!empty){
    const direction=roadSurface==='dry'?1:-1;
    for(let i=0;i<hz;i++)advance(s,{throttle:direction},hz);
    row.departureM=direction*(b.position.z-start.z);
    assert.ok(row.departureM>1,'Power must release the parking reaction, uphill and downhill');
  }
  report.ramps.push(row);
}

// Independently exceed the friction and the actuator limits. A speed lock
// could pass the preceding hold check but would fail both negative controls.
for(const yaw of [0,Math.PI/4,Math.PI/2])for(const grade of [.61,.8]){
  const s=plane({roadSurface:'wet'},grade,yaw),b=s.body,p0=b.position.clone();
  let grip=0;
  for(let i=0;i<180;i++){
    advance(s,{brake:1});assert.equal(s._contactCount,4);
    for(const w of s.wheelStates){
      assert.equal(w.surfaceMu,.65);
      grip=Math.max(grip,Math.hypot(w.longitudinalForceN,w.lateralForceN)/(w.normalLoadN*.65));
      assert.ok(w.serviceBrakeTorqueNm<=w.serviceBrakeDemandN*s.params.wheelRadius+1e-6);
    }
  }
  const driftM=p0.distanceTo(b.position),speedMps=b.velocity.length();
  assert.ok(grip<=1+1e-9);
  if(grade<.65){
    assert.ok(Math.abs(grip-grade/.65)<.001);
    assert.ok(driftM<1e-4&&speedMps<1e-5);
  }else assert.ok(b.position.z<p0.z-2&&speedMps>2);
  report.limits.push({grade,yaw,grip,driftM,speedMps});
}
{
  const s=plane({brakeForce:1000},.17),b=s.body,z=b.position.z;
  for(let i=0;i<180;i++){
    advance(s,{brake:1});
    const force=s.wheelStates.reduce((n,w)=>n+w.serviceBrakeTorqueNm/s.params.wheelRadius,0);
    assert.ok(force<=1000+1e-6);
  }
  assert.ok(b.position.z<z-2&&b.velocity.z<-2);
  report.limits.push({grade:.17,brakeForceN:1000,downhillM:z-b.position.z});
}

// With actual disturbances, allow the suspension to settle. The last three
// seconds should be in equilibrium, including during steering and fan use.
for(const [speedMps,directionDeg,fan] of [[0,0,false],[35,45,false],[50,0,true]]){
  // A 5 kPa seal avoids striking the rigid bump stops during spin-up.
  const s=plane({airDensity:1.225,roadSurface:'wet',suctionPressurePa:5000},.165),b=s.body;
  assert.ok(s.setWind({speedMps,directionDeg}));if(fan)s.setSuction(true);
  let mid;
  for(let i=0;i<720;i++){
    if(!speedMps)b.force.z+=1000;
    advance(s,{brake:1,steer:Math.sin(i/10)});
    assert.equal(s._contactCount,4);
    if(i===359)mid=b.position.clone();
  }
  const driftM=mid.distanceTo(b.position);
  assert.ok(driftM<1e-4&&b.velocity.length()<1e-4);
  if(fan)assert.ok(s._resourceLedger.fanJ>1000&&s._suctionForce>23000);
  report.disturbances.push({speedMps,directionDeg,fan,extraN:speedMps?0:1000,driftM});
}

// The control handover at the end of L must leave a parked car. Preserve
// actual approach dynamics and settle the suspension after the last jet.
{
  const s=new RoadsterSim({roadSurface:'wet'}),b=s.body;
  s.reset('skyway');b.position.set(200,7.62,-127.5);place(b,14/85,0);
  settle(s);const start=b.position.clone();
  s.setMode('hover');for(let i=0;i<960;i++)advance(s);
  assert.ok(b.position.y>start.y+3&&s._contactCount===0);
  s.startManeuver('land');
  for(let i=0;i<1200&&s._maneuver;i++)advance(s);
  assert.equal(s.telemetry().maneuverFeedback.lastRun.state,'completed');
  assert.equal(s.mode,'drive');
  for(let i=0;i<240;i++)advance(s);
  const parked=b.position.clone();
  for(let i=0;i<1200;i++){
    advance(s);assert.equal(s._contactCount,4);
    assert.ok(s.wheelStates.every(w=>w.contactObjectId==='skyway-south-ramp'));
  }
  const landingOffsetM=Math.abs(parked.z-start.z),driftM=parked.distanceTo(b.position);
  assert.ok(landingOffsetM<.04&&driftM<1e-4);
  report.landing={landingOffsetM,parkedS:10,driftM};
}

// Independently reconstruct the kinetic energy using unlocked vehicle
// inertia and absolute rotor speed. Normal force and gravity are external
// work at midpoint velocity. No spring-potential or damper model is assumed.
function kinetic(s){
  const b=s.body,I=b.inertia,omega=b.quaternion.conjugate().vmult(b.angularVelocity);
  let twice=b.mass*b.velocity.lengthSquared()+I.x*omega.x**2+I.y*omega.y**2+I.z*omega.z**2;
  for(const w of s.wheelStates){
    const carrier=omega.x*Math.cos(w.steer)-omega.z*Math.sin(w.steer);
    twice+=s.params.wheelInertia*((w.angularVelocityRadS+carrier)**2-carrier**2);
  }
  return .5*twice;
}

// A wheel-locked car sliding uphill cannot keep gaining height from the
// static reaction. Recompute spring compression on the actual plane at
// each updated pose. The normal tyre telemetry is one force sample older.
report.uphill=[];
for(const [yaw,hz] of [[0,120],[Math.PI/4,120],[Math.PI/2,120],[Math.PI/2,60],[Math.PI/2,240]]){
  const grade=.61,s=plane({roadSurface:'wet'},grade,yaw),b=s.body;
  const normal=v(0,1,-grade);normal.normalize();
  s.prepareEnergy(0);
  const dz=.15/Math.hypot(1,grade);
  b.velocity.set(0,grade*dz,dz);
  const systemJ=()=>{
    let energy=kinetic(s)+b.mass*s.params.gravity*b.position.y;
    const local=b.quaternion.conjugate().vmult(normal);
    assert.ok(Math.abs(local.x)*s.params.wheelRadius<.1325,'The contact stays on the spherical crown');
    for(const w of s.wheelStates){
      const {x,z}=w.position;
      const length=(normal.dot(b.position)+local.x*x+local.y*.06+local.z*z-s.params.wheelRadius)/local.y;
      assert.ok(length>s.params.suspensionMin+.015&&length<s.params.suspensionRest);
      energy+=.5*s.params.springRate*(s.params.suspensionRest-length)**2;
    }
    return energy;
  };
  const initial=systemJ(),kineticJ=kinetic(s);
  let peakGainJ=0;
  for(let i=0;i<2*hz;i++){
    advance(s,{brake:1},hz);
    peakGainJ=Math.max(peakGainJ,systemJ()-initial);
  }
  const changeJ=systemJ()-initial;
  assert.ok(peakGainJ<.001&&changeJ<0&&b.velocity.length()<1e-4);
  assert.equal(s._resourceLedger.motorMechanicalJ,0);
  report.uphill.push({grade,yaw,hz,kineticJ,changeJ,peakGainJ});
}
function rolling(s,mps,kWh=50){
  s.prepareEnergy(kWh);s.body.velocity.z=mps;
  for(const w of s.wheelStates)w.angularVelocityRadS=mps/s.params.wheelRadius;
  return s;
}
for(const hz of [60,120,240])for(const [id,speed,input] of [
  ['turn',25,{steer:1}],['reverse',-25,{steer:1}],['drive',0,{throttle:1}],['stop',25,{brake:1}]
]){
  const s=rolling(plane({liftOffBraking:false}),speed),b=s.body,initialJ=kinetic(s);
  let normalJ=0,gravityJ=0,heatJ=0,initialSpeedBiasJ=0,steeringJ=0;
  const slice=s._advanceContactSlice;
  s._advanceContactSlice=function(...args){
    const pre=spinSample(s);
    slice.apply(this,args);
    const post=spinSample(s),change=post.omega.vsub(pre.omega),mid=post.omega.vadd(pre.omega).scale(.5);
    for(let i=0;i<4;i++){
      const p=pre.wheels[i],q=post.wheels[i],da=q.axis.vsub(p.axis);
      const before=p.W-p.axis.dot(pre.omega),after=q.W-q.axis.dot(post.omega);
      steeringJ-=s.params.wheelInertia*(.5*(before+after)*mid.dot(da)-.25*(after-before)*change.dot(da));
    }
  };
  const settleEnergy=s._settleEnergySlice;
  s._settleEnergySlice=function(){
    if(this._resourceSlice)for(const w of this.wheelStates){
      assert.ok(w.slipPowerW>=0);heatJ+=w.slipPowerW*this._resourceSlice.dt;
    }
    settleEnergy.call(this);
  };
  const step=s.world.step;
  s.world.step=function(dt){
    const vy=b.velocity.y;
    const patches=s.wheelStates.filter(w=>w.contact).map(w=>{
      const p=w.contactPointWorld,n=w.contactNormalWorld;
      const arm=v(p.x,p.y,p.z).vsub(b.position),normal=v(n.x,n.y,n.z);
      const forward=b.quaternion.vmult(v(Math.sin(w.steer),0,Math.cos(w.steer)));
      const right=normal.cross(forward);right.normalize();
      return {w,normal,right,arm};
    });
    step.call(this,dt);
    gravityJ+=b.mass*this.gravity.y*.5*(vy+b.velocity.y)*dt;
    for(const {w,normal,right,arm} of patches){
      const endVelocity=b.angularVelocity.cross(arm).vadd(b.velocity);
      normalJ+=w.normalLoadN*.5*(w.contactNormalSpeedMps+endVelocity.dot(normal))*dt;
      const meanLateral=.5*(w.lateralSpeedMps+endVelocity.dot(right));
      const heat=speed=>Math.max(0,-w.lateralForceN*speed);
      initialSpeedBiasJ+=(heat(w.lateralSpeedMps)-heat(meanLateral))*dt;
    }
  };
  for(let i=0;i<4*hz;i++){
    advance(s,input,hz);assert.equal(s._integration.completedSubsteps,s._integration.substeps);
  }
  const e=s.telemetry().energyAccounting,deltaKJ=kinetic(s)-initialJ;
  assert.ok(Math.abs(e.balanceErrorJ)<.02);
  assert.ok(Math.abs(heatJ-e.tireDissipationJ)<1e-6);
  const lossesJ=e.motorBrakingHeatJ+e.regenMechanicalJ+e.frictionBrakeJ+e.rollingLossJ+e.tireDissipationJ;
  const elasticJ=(s._driveAccounting.lateralElasticJ??[]).reduce((x,y)=>x+y,0);
  const residualJ=deltaKJ+elasticJ+lossesJ-e.motorMechanicalJ-normalJ-gravityJ;
  assert.ok(Math.abs(residualJ)<4,JSON.stringify({id,hz,residualJ}));
  if(id==='turn')assert.ok(initialSpeedBiasJ>1000,'The window must expose the original sampling error');
  // Keep the original absolute 4 J screen above including the unmodelled
  // steering motor. Also quantify the remaining integration error after
  // measuring steering work and any unfunded patch return separately.
  const excessJ=(s._driveAccounting.excessLateralReturnJ??0)+(s._driveAccounting.excessLongitudinalReturnJ??0);
  const integrationErrorJ=residualJ-steeringJ-excessJ;
  assert.ok(Math.abs(integrationErrorJ)<(hz===60?.03:.001),JSON.stringify({id,hz,integrationErrorJ}));
  report.work.push({id,hz,initialJ,deltaKJ,normalJ,gravityJ,lossesJ,heatJ,elasticJ,motorJ:e.motorMechanicalJ,
    initialSpeedBiasJ,residualJ,steeringJ,excessJ,integrationErrorJ});
}


// Cannon's locked-body angular velocity includes a collision impulse.
// Reconstruct the unlocked carrier increment by successive substitution
// in I dw = I dw_locked + sum(J a (a dot dw)). Wheel velocities do not
// receive that impulse. This avoids the production 2-by-2 matrix inverse.
function spinSample(s){
  const b=s.body,omega=b.quaternion.conjugate().vmult(b.angularVelocity);
  const wheels=s.wheelStates.map(w=>{
    const axis=v(Math.cos(w.steer),0,-Math.sin(w.steer));
    return {axis,W:w.angularVelocityRadS+axis.dot(omega),angle:w.rotation};
  });
  return {omega,wheels};
}
function unlockedRate(s,initial){
  const b=s.body,I=b.inertia,locked=b.quaternion.conjugate().vmult(b.angularVelocity);
  const jump=locked.vsub(initial.omega);
  if(jump.lengthSquared()===0)return locked;
  let increment=jump;
  for(let k=0;k<16;k++){
    const extra=v();
    for(const {axis} of initial.wheels)extra.vadd(axis.scale(s.params.wheelInertia*axis.dot(increment)),extra);
    increment=jump.vadd(v(extra.x/I.x,extra.y/I.y,extra.z/I.z));
  }
  return initial.omega.vadd(increment);
}

// Air-to-road transfer, braking and rigid impacts. Observe actual internal
// impulses only. Reconstruct all stage speeds from absolute spin, the
// independently measured carrier endpoints and the wheel inertia.
report.shaftContact=[];
for(const [id,hz,speed,height,brake,curb] of [
  ['landing-drive',120,30,2,false,false],['landing-brake',120,30,2,true,false],
  ['curb-drive',60,85,0,false,true],['curb-drive',120,85,0,false,true],
  ['curb-drive',240,85,0,false,true],['curb-brake',120,25,0,true,true]
]){
  const s=rolling(plane({tractionAssist:false,liftOffBraking:false}),speed),b=s.body;
  if(height)b.position.y=height;
  if(curb)s._addBox('step','curb',[40,.1,80],[0,.05,52]);
  const advanceSlice=s._advanceContactSlice,integrate=b.integrate,J=s.params.wheelInertia;
  let before,carrier,solve;
  let peakErrorJ=0,peakExcessW=0,peakBrakeReturnJ=0,peakAngleError=0,peakChargeExcessW=0;
  let contactSlices=0,freeSlices=0,rigidSlices=0,driveJ=0,brakeJ=0,regenJ=0,treadJ=0;
  b.integrate=function(dt,...args){
    carrier=unlockedRate(s,before);solve=b._wheelStep;
    if(s.world.contacts.some(c=>c.bi===b||c.bj===b))rigidSlices++;
    integrate.call(this,dt,...args);
  };
  s._advanceContactSlice=function(dt,...args){
    before=spinSample(s);
    advanceSlice.call(this,dt,...args);
    const end=spinSample(s),a=s._driveAccounting;
    if(s._contactCount)contactSlices++;else freeSlices++;
    let wheelChangeJ=0,drive=0,passive=0,tread=0;
    for(let i=0;i<4;i++){
      const c=solve.axles[i],p=before.wheels[i],q=end.wheels[i];
      const meanCarrier=.5*(p.axis.dot(carrier)+q.axis.dot(end.omega));
      let W=p.W,angle=0,torqueImpulse=0;
      for(const r of c.rows??[]){
        const next=W+(r.drive-r.brake-r.tread)/J;
        const u=.5*(W+next)-meanCarrier;
        angle+=u*r.h;W=next;
        peakExcessW=Math.max(peakExcessW,r.drive*u/r.h-c.maxDrivePowerW);
        peakBrakeReturnJ=Math.max(peakBrakeReturnJ,-r.brake*u);
        drive+=r.drive*u;passive+=r.brake*u;tread+=r.tread*u;
        torqueImpulse+=r.drive;
      }
      if(c.rows){
        assert.ok(Math.abs(torqueImpulse-s.wheelStates[i].driveTorqueNm*dt)<1e-8);
        peakAngleError=Math.max(peakAngleError,Math.abs(q.angle-p.angle-angle));
      }
      assert.ok(Math.abs(W-q.W)<1e-8,'Internal and tyre impulses explain the actual spin change');
      wheelChangeJ+=J*(q.W-p.W)*(.5*(q.W+p.W)-meanCarrier);
    }
    peakChargeExcessW=Math.max(peakChargeExcessW,a.chargePowerW-a.chargePowerLimitW);
    const rolling=(solve.patches??[]).reduce((sum,c)=>sum+c.treadWorkJ,0);
    peakErrorJ=Math.max(peakErrorJ,Math.abs(wheelChangeJ-drive+passive+tread),Math.abs(rolling-tread),
      Math.abs(drive-a.mechanicalWorkJ+a.motorBrakingWorkJ),Math.abs(passive-a.brakeMechanicalWorkJ));
    driveJ+=drive;brakeJ+=passive;regenJ+=a.electricalRecoveredWorkJ;treadJ+=tread;
  };
  const seconds=curb?1.25:2.5;
  for(let k=0;k<seconds*hz;k++){
    s._advance(1/hz,brake?{brake:1}:{throttle:1});
    assert.equal(s._fault,null);
  }
  assert.ok(contactSlices>0&&(!height||freeSlices>0)&&(!curb||rigidSlices>0));
  assert.ok(peakErrorJ<1e-7&&peakExcessW<1e-5&&peakChargeExcessW<1e-5);
  assert.ok(peakBrakeReturnJ<1e-8&&peakAngleError<1e-9);
  assert.ok(brake?brakeJ>1000&&regenJ>100:driveJ>1e5);
  assert.ok(Math.abs(s.telemetry().energyAccounting.balanceErrorJ)<.02);
  report.shaftContact.push({id,hz,speed,height,seconds,contactSlices,freeSlices,rigidSlices,
    driveJ,brakeJ,regenJ,treadJ,peakErrorJ,peakExcessW,peakBrakeReturnJ,peakAngleError,peakChargeExcessW,
    excessLongitudinalJ:s._driveAccounting.excessLongitudinalReturnJ??0});
}

// Integrate the spring force over the equivalent lateral deflection using
// composite Simpson quadrature, independently of the log-cosh primitive.
function shearPotential(w,i,p){
  if(!w.contact||!w.rollingContactWeight||!w.lateralDemandN||!w.lateralForceN)return 0;
  const capacity=w.normalLoadN*w.surfaceMu,u=Math.abs(w.longitudinalSpeedMps);
  const stiffness=(i<2?p.cornerStiffnessFront:p.cornerStiffnessRear)*(w.normalLoadN/5500)**.9;
  const tau=Math.max(.008,Math.min(.25,p.tireRelaxationLength/(u+.8)));
  const radius=tau*(u+.6),angle=Math.abs(w.relaxedSlip);
  const share=Math.abs(w.lateralForceN/w.lateralDemandN)*w.rollingContactWeight;
  const shape=Math.max(1,capacity);
  const count=2*Math.min(4096,Math.ceil(30+50*angle*stiffness/shape)),dx=angle/count;
  let sum=0;
  for(let k=0;k<=count;k++)sum+=(k===0||k===count?1:k%2?4:2)*Math.tanh(stiffness*k*dx/shape);
  return share*radius*capacity*sum*dx/3;
}
report.relaxation=[];
for(const [id,speed,periodS,roadSurface,hz] of [
  ['dry',5,.2,'dry',60],['dry',5,.2,'dry',120],['dry',5,.2,'dry',240],
  ['wet',5,.5,'wet',120],['release',5,.5,'wet',120],['impact',25,0,'dry',120]
]){
  const impact=id==='impact',flight=id==='release';
  const s=rolling(plane({steeringAssist:!impact,roadSurface,liftOffBraking:false}),speed),b=s.body;
  if(impact)s._addBox('wall','wall',[200,6,1],[0,3,12.5]);
  const integrate=b.integrate,advanceSlice=s._advanceContactSlice;
  let signedJ=0,returnedJ=0,unfundedJ=0,heatJ=0,expectedHeatJ=0,maxStorageJ=0,maxStateErrorJ=0;
  let expected=[0,0,0,0],storedJ=0,releasedJ=0,rollingWork=[],before,returnedLongJ=0;
  b.integrate=function(dt,...args){
    // Start AFTER Cannon applied any collision impulse. Use the original
    // point and moment arm, with the mean of pre/post force velocities.
    const v0=b.velocity.clone(),omega0=b.quaternion.vmult(unlockedRate(s,before)),o=b.position.clone(),q=b.quaternion.clone();
    const patches=b._wheelStep.patches??[];rollingWork=[];
    integrate.call(b,dt,...args);
    const linear=v0.vadd(b.velocity).scale(.5),angular=omega0.vadd(b.angularVelocity).scale(.5);
    expected=s.wheelStates.map((w,i)=>{
      if(!w.contact){releasedJ+=expected[i];expectedHeatJ+=expected[i];return 0;}
      const hit=w.contactPointWorld,n=w.contactNormalWorld,normal=v(n.x,n.y,n.z);
      const r=v(hit.x,hit.y,hit.z).vsub(o),velocity=angular.cross(r).vadd(linear);
      const right=normal.cross(q.vmult(v(Math.sin(w.steer),0,Math.cos(w.steer))));right.normalize();
      const forward=right.cross(normal);
      const lateral=-w.lateralForceN*velocity.dot(right)*dt;
      rollingWork.push({patch:patches.find(c=>c.w===w),chassisJ:w.longitudinalForceN*velocity.dot(forward)*dt});
      const available=expected[i]+lateral,ceiling=shearPotential(w,i,s.params);
      signedJ+=lateral;returnedJ+=Math.max(0,-lateral);unfundedJ+=Math.max(0,-available);
      const next=Math.min(ceiling,Math.max(0,available));
      expectedHeatJ+=Math.max(0,available-next);
      return next;
    });
  };
  s._advanceContactSlice=function(dt,...args){
    before=spinSample(s);
    advanceSlice.call(this,dt,...args);
    for(const {patch,chassisJ} of rollingWork){
      expectedHeatJ+=Math.max(0,patch.treadWorkJ-chassisJ);
      returnedLongJ+=Math.max(0,chassisJ-patch.treadWorkJ);
    }
    const elastic=this._driveAccounting.lateralElasticJ??[0,0,0,0];
    for(let i=0;i<4;i++){
      assert.ok(elastic[i]>=0);
      maxStateErrorJ=Math.max(maxStateErrorJ,Math.abs(elastic[i]-expected[i]));
      heatJ+=s.wheelStates[i].slipPowerW*dt;
    }
    storedJ=elastic.reduce((a,b)=>a+b);
    maxStorageJ=Math.max(maxStorageJ,storedJ);
  };
  const seconds=impact?1:flight?1.5:3;
  for(let k=0;k<seconds*hz;k++){
    const steer=periodS&&Math.floor(k/hz*2/periodS)%2?-1:1;
    const jets=flight&&k/hz>=.4?1:0;
    s._advance(1/hz,{steer,frontJets:jets,rearJets:jets});
    assert.equal(s._fault,null);
  }
  const excessJ=s._driveAccounting.excessLateralReturnJ??0;
  const excessLongJ=s._driveAccounting.excessLongitudinalReturnJ??0;
  assert.ok(Math.abs(returnedLongJ-excessLongJ)<1e-6);
  assert.ok(maxStateErrorJ<2e-5&&Math.abs(unfundedJ-excessJ)<2e-5);
  assert.ok(Math.abs(heatJ-expectedHeatJ)<2e-5&&Math.abs(heatJ-s._resourceLedger.tireDissipationJ)<1e-6);
  assert.ok(maxStorageJ>1&&signedJ>0);
  if(impact){
    // Frozen pre-coupling result for this exact one-second drive (2.0, after
    // the contact time-scale correction). Do not require spurious work.
    const reference={returnedJ:940.8312767045899,unfundedJ:527.3797567835511,grossAbsorbedJ:69477.49595201982,excessLongJ:.6004630566866654};
    report.wallBeforeCoupling=reference;
    assert.ok(unfundedJ<=reference.unfundedJ*.005,'Reduce the independently measured lateral deficit by at least 99.5%');
    // The old return includes a collision artefact. Check the gross
    // absorption independently so a dead or weakened tyre cannot pass.
    assert.ok(Math.abs(signedJ+returnedJ-reference.grossAbsorbedJ)<.01*reference.grossAbsorbedJ);
    assert.ok(returnedJ>unfundedJ&&storedJ>1,'Still returns accumulated shear work');
    assert.ok(returnedLongJ<1,'No large transfer to the longitudinal channel');
  }
  else assert.ok(excessJ<1e-6);
  if(flight)assert.ok(releasedJ>0&&storedJ===0&&s._contactCount===0);
  else if(!impact)assert.ok(returnedJ>400&&storedJ>1);
  report.relaxation.push({id,speed,periodS,roadSurface,hz,seconds,signedJ,returnedJ,excessJ,excessLongJ,storedJ,
    maxStorageJ,releasedJ,heatJ,heatErrorJ:heatJ-expectedHeatJ,maxStateErrorJ});
}

// Mid-corner checkpoints retain the available shear work. An older
// checkpoint has no such information. Never assume it carried a credit.
{
  const rig=()=>rolling(plane({liftOffBraking:false}),10);
  const a=rig();
  for(let i=0;i<60;i++)advance(a,{steer:1});
  const q=JSON.parse(JSON.stringify(a.exportState()));
  const drive=q.state._driveAccounting;
  assert.ok(drive.lateralElasticJ.some(x=>x>0));
  const clone=rig();clone.importState(q);
  const copy=clone.telemetry();
  copy.driveAccounting.lateralElasticJ.fill(0);
  assert.deepEqual(clone._driveAccounting.lateralElasticJ,drive.lateralElasticJ);
  for(let i=0;i<90;i++)for(const sim of [a,clone])advance(sim,{steer:-1});
  assert.deepEqual(a._driveAccounting,clone._driveAccounting);
  assert.equal(a._tireDissipationJ,clone._tireDissipationJ);
  for(const extra of [{lateralElasticJ:[0,0,0]},{lateralElasticJ:[-1,2,3,4]},{excessLateralReturnJ:-1},
    {excessLongitudinalReturnJ:-1},{lateralElasticJ:[1e275,0,0,0]}]){
    const invalid=structuredClone(q);Object.assign(invalid.state._driveAccounting,extra);
    assert.throws(()=>clone.importState(invalid));
  }
  delete drive.lateralElasticJ;delete drive.excessLateralReturnJ;delete drive.excessLongitudinalReturnJ;
  clone.importState(q);
  assert.deepEqual(clone._driveAccounting,drive);
  for(let i=0;i<90;i++)advance(clone,{steer:-1});
  assert.deepEqual(clone.body.position,a.body.position);
  clone.reset();
  assert.equal(clone._driveAccounting.lateralElasticJ,undefined);
}

// Service braking is mechanical even at zero SOC. Recovered energy may
// supply the controls. Opposing drive torque is a sink, never a credit.
for(const sign of [-1,1]){
  const service=[];
  for(const [id,kWh,regenEnabled,input] of [
    ['recover',50,true,{brake:.6}],['friction',50,false,{brake:.6}],
    ['empty',0,false,{brake:.6}],['last-joule',1/3.6e6,false,{throttle:sign}],
    ['opposing',50,true,{throttle:-sign}]
  ]){
    const s=rolling(plane({airDensity:1.225,regenEnabled}),sign*22,kWh);
    const starved=id==='empty'||id==='last-joule';
    if(starved)s.setSuction(true);
    const startWing=s.telemetry().wing.deployment;
    let peakChargeW=0,peakBalanceJ=0;
    for(let i=0;i<120;i++){
      advance(s,input);
      const t=s.telemetry(),e=t.energyAccounting;
      peakChargeW=Math.max(peakChargeW,e.chargePowerW);
      peakBalanceJ=Math.max(peakBalanceJ,Math.abs(e.balanceErrorJ));
      assert.ok(t.wing.relativePowerW<=1e-8);
      if(starved){
        assert.equal(t.wing.deployment,startWing);
        assert.equal(t.electricalSupply.controlPowered,false);
        assert.equal(e.fanJ+e.motorElectricalJ+e.recoveredJ,0);
      }
    }
    const e=s.telemetry().energyAccounting,speedMps=s.body.velocity.z;
    assert.ok(peakBalanceJ<.02&&peakChargeW<=s.params.chargePowerLimitW+1e-6);
    if(id==='empty')assert.ok(e.frictionBrakeJ>10000&&Math.abs(speedMps)<15);
    if(id==='last-joule')assert.ok(Math.abs(e.auxiliaryJ-1)<.001&&e.unservedAuxiliaryJ>795);
    if(id==='opposing')assert.ok(e.motorBrakingHeatJ>10000&&e.recoveredJ===0);
    if(id==='recover'||id==='friction')service.push({speedMps,e});
    report.power.push({id,sign,speedMps,peakBalanceJ,peakChargeW,recoveredJ:e.recoveredJ,
      frictionJ:e.frictionBrakeJ,motorBrakingJ:e.motorBrakingHeatJ});
  }
  const [recover,friction]=service;
  assert.ok(Math.abs(recover.speedMps-friction.speedMps)<1e-8);
  assert.ok(recover.e.recoveredJ>10000&&friction.e.recoveredJ===0);
  assert.ok(Math.abs(recover.e.regenMechanicalJ+recover.e.frictionBrakeJ-friction.e.frictionBrakeJ)<1e-5);
}
const dir='qa/release-'+REPORT_VERSION;
mkdirSync(dir,{recursive:true});
writeFileSync(dir+'/contact-energy.json',JSON.stringify(report,null,2)+'\n');
console.log('PASS physical parking loads and release, combined work, regenerative braking and actuator cutoff');
