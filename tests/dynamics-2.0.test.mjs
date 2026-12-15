// Independent invariants and closed-loop flight trials. No renderer, no
// recorded-output fixtures and no body writes after an initial condition.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {RoadsterSim} from '../dist/physics.js';
import {Vec3,Quaternion} from '../dist/vendor/cannon-es.js';
import {integrateWheel,lateralTireForce} from '../dist/tire-dynamics.js';
import {dischargeStepMass,valveSlice} from '../dist/nozzle-supply.js';
import {solveStaticWrench,staticWrenchFeasible} from '../dist/trim-feasibility.js';
import {estimateLandingReserve} from '../dist/landing-reserve.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import {DT,flatDynamics} from './dynamics-fixtures-3.11.mjs';

const result={modelBuildId:MODEL_BUILD_ID,solverHz:1/DT};
const lab=(p={})=>new RoadsterSim(p,{world:'windlab'});
const flat=(height,params={})=>flatDynamics(RoadsterSim,{height,params});
const near=(x,y,tolerance,label)=>assert.ok(Math.abs(x-y)<=tolerance,label+' '+x+' vs '+y);
const tilt=b=>Math.acos(Math.min(1,Math.max(-1,b.quaternion.vmult(new Vec3(0,1,0)).y)))*180/Math.PI;
function advance(s,input={},dt=DT){
  s._advance(dt,input);
  assert.equal(s._fault,null);
}

// Reconstruct the system from absolute axial speeds and the unlocked body
// kinetic energy, independently of the locked-inertia form in telemetry.
function system(s){
  const b=s.body,I=b.inertia,J=s.params.wheelInertia,omega=b.quaternion.conjugate().vmult(b.angularVelocity);
  const momentum=new Vec3(I.x*omega.x,I.y*omega.y,I.z*omega.z);
  let rotationalJ=.5*omega.dot(momentum);
  const absolute=s.wheelStates.map(w=>{
    const axis=new Vec3(Math.cos(w.steer),0,-Math.sin(w.steer)),bodyRate=omega.dot(axis);
    const spin=bodyRate+w.angularVelocityRadS;
    rotationalJ+=.5*J*(spin**2-bodyRate**2);
    momentum.vadd(axis.scale(J*w.angularVelocityRadS),momentum);
    return spin;
  });
  return {rotationalJ,L:b.quaternion.vmult(momentum),absolute,
    mechanicalJ:rotationalJ+b.mass*(.5*b.velocity.lengthSquared()+s.params.gravity*b.position.y)};
}
result.freeFlight=[];
for(const [rate,speed,steer,jets]of [[[0,0,4],30,0,0],[[2,-3,4],30,0,0],[[0,0,0],30,1,0],[[2,-3,4],30,0,.3]]){
  const s=flat(120,{airDensity:0,liftOffBraking:false}),b=s.body;
  s.setMode('drive');b.angularVelocity.set(...rate);b.velocity.z=speed;
  s.wheelStates.forEach(w=>w.angularVelocityRadS=speed/s.params.wheelRadius);
  const initial=system(s),expected=initial.L.clone();
  let peakMomentumErrorNms=0,peakSpinErrorRadS=0,peakRotationErrorJ=0,peakMechanicalErrorJ=0;
  for(let k=0;k<60;k++){
    const q=b.quaternion.clone();
    advance(s,{steer,frontJets:jets});
    // In a vacuum only r × F from the measured nozzles can change L.
    for(const nozzle of s._nozzles){
      const moment=nozzle.position.cross(nozzle.direction.scale(nozzle.force));
      expected.vadd(q.vmult(moment).scale(DT),expected);
    }
    const now=system(s);
    peakMomentumErrorNms=Math.max(peakMomentumErrorNms,now.L.distanceTo(expected));
    peakSpinErrorRadS=Math.max(peakSpinErrorRadS,...now.absolute.map((a,i)=>Math.abs(a-initial.absolute[i])));
    peakRotationErrorJ=Math.max(peakRotationErrorJ,Math.abs(now.rotationalJ-initial.rotationalJ));
    peakMechanicalErrorJ=Math.max(peakMechanicalErrorJ,Math.abs(now.mechanicalJ-initial.mechanicalJ));
  }
  near(peakMomentumErrorNms,0,1e-7,'total angular impulse');
  near(peakSpinErrorRadS,0,1e-8,'free axial speed');
  near(s.telemetry().spinDynamics.rotationalJ,system(s).rotationalJ,1e-7,'rotation telemetry');
  // Prescribed steering and jet thrust can do real work.
  if(!steer&&!jets){
    near(peakRotationErrorJ,0,1e-6,'coupled rotational energy');
    near(peakMechanicalErrorJ,0,1e-5,'ballistic mechanical energy');
    near(b.position.y,120-.5*s.params.gravity*.5**2,1e-9,'ballistic height');
  }
  result.freeFlight.push({rate,speed,steer,jets,peakMomentumErrorNms,peakSpinErrorRadS,
    ...(!steer&&!jets?{peakRotationErrorJ,peakMechanicalErrorJ}:{})});
}

// These spins intentionally exceed maneuver commands. A fixed number of
// midpoint passes can conserve L but create energy when inertia is uneven.
result.angularStress=[];
for(const rate of [[20,-30,40],[85,135,0]]){
  const s=flat(120,{dryMass:1000,payloadKg:400,payloadArmX:.1,payloadArmZ:1.65,airDensity:0,liftOffBraking:false});
  s.setMode('drive');s.body.angularVelocity.set(...rate);
  s.wheelStates.forEach(w=>w.angularVelocityRadS=40/s.params.wheelRadius);
  const initial=system(s);
  let relativeRotationError=0,peakMomentumErrorNms=0;
  for(let k=0;k<120;k++){
    advance(s);const now=system(s);
    peakMomentumErrorNms=Math.max(peakMomentumErrorNms,now.L.distanceTo(initial.L));
    relativeRotationError=Math.max(relativeRotationError,Math.abs(now.rotationalJ/initial.rotationalJ-1));
  }
  near(relativeRotationError,0,1e-9,'extreme spin energy');
  near(peakMomentumErrorNms,0,1e-6,'extreme spin impulse');
  result.angularStress.push({rate,relativeRotationError,peakMomentumErrorNms});
}

// Independent vacuum work check. With the steering axis prescribed, the
// actuator can exchange energy even in zero atmosphere. Measure its discrete
// work separately from that of the motors and passive brakes. Overbars are
// endpoint means, da is the change of wheel axis in vehicle coordinates.
result.axleWork=[];
for(const hz of [60,120,240])for(const [speed,throttle,brake,steer,rate]of [
  [0,1,0,0,[0,0,0]],[30,0,1,0,[0,0,0]],[30,1,0,0,[0,0,0]],
  [30,-1,0,0,[0,0,0]],[30,1,0,1,[10,20,-10]]
]){
  const s=flat(120,{airDensity:0,liftOffBraking:false,tractionAssist:false}),b=s.body;
  s.setMode('drive');b.velocity.z=speed;b.angularVelocity.set(...rate);
  s.wheelStates.forEach(w=>w.angularVelocityRadS=speed/s.params.wheelRadius);
  const sample=()=>({...system(s),omega:b.quaternion.conjugate().vmult(b.angularVelocity),
    wheels:s.wheelStates.map(w=>({axis:new Vec3(Math.cos(w.steer),0,-Math.sin(w.steer)),spin:w.angularVelocityRadS}))});
  const initial=sample();
  let pre=initial,workJ=0,steeringJ=0,peakMeasuredW=0,peakShaftErrorJ=0,peakMomentumErrorNms=0;
  for(let k=0;k<.6*hz;k++){
    advance(s,{throttle,brake,steer},1/hz);
    const a=s._driveAccounting,post=sample(),J=s.params.wheelInertia;
    const mean=pre.omega.vadd(post.omega).scale(.5),change=post.omega.vsub(pre.omega);
    let shaft=0,steering=0;
    for(let i=0;i<4;i++){
      const p=pre.wheels[i],q=post.wheels[i],da=q.axis.vsub(p.axis),spin=(p.spin+q.spin)/2;
      shaft+=J*(post.absolute[i]-pre.absolute[i])*spin;
      steering-=J*(spin*mean.dot(da)-.25*(q.spin-p.spin)*change.dot(da));
      if(!brake)assert.equal(s.wheelStates[i].brakeTorqueNm,0,'No airborne rolling or brake load');
    }
    const booked=a.mechanicalWorkJ-a.motorBrakingWorkJ-a.brakeMechanicalWorkJ;
    const measured=post.rotationalJ-pre.rotationalJ-steering;
    peakShaftErrorJ=Math.max(peakShaftErrorJ,Math.abs(shaft-booked),Math.abs(measured-booked));
    peakMomentumErrorNms=Math.max(peakMomentumErrorNms,initial.L.distanceTo(post.L));
    peakMeasuredW=Math.max(peakMeasuredW,measured*hz);
    assert.ok(a.mechanicalPowerW<=s.params.motorPower+1e-6);
    workJ+=booked;steeringJ+=steering;pre=post;
  }
  const residualJ=pre.rotationalJ-initial.rotationalJ-workJ-steeringJ;
  near(peakMomentumErrorNms,0,1e-7,'internal axle impulse');
  near(peakShaftErrorJ,0,1e-7,'measured wheel and body work');
  near(residualJ,0,1e-5,'mechanical balance');
  assert.ok(Math.abs(workJ)>1e4&&peakMeasuredW<=s.params.motorPower+1e-5);
  if(steer)assert.ok(Math.abs(steeringJ)>10);
  else if(speed===30&&throttle===1)near(workJ,.6*s.params.motorPower,1e-6,'sustained nominal power');
  if(throttle<0)assert.ok(s._resourceLedger.motorBrakingHeatJ>1000,'Reverse torque must remove the initial spin first');
  result.axleWork.push({hz,speed,throttle,brake,steer,rate,workJ,steeringJ,residualJ,
    relativeError:Math.abs(residualJ/workJ),peakMeasuredW,peakShaftErrorJ,peakMomentumErrorNms});
}

result.valves=[];
for(const hz of [60,120,240,960]){
  const s=lab(),p=s.params;
  s.body.position.y=5;s.setMode('drive');
  for(let i=0;i<hz/2;i++)advance(s,{boost:true},1/hz);
  const end=p.axialNozzleMax*(1-Math.exp(-.5/p.valveRiseTime));
  const expectedNs=.5*p.axialNozzleMax-end*p.valveRiseTime;
  const actualNs=s._impulseNs;
  near(actualNs,expectedNs,1e-8,'valve opening integral');
  near(s._nozzles[8].valveEndN,end,1e-9,'valve end force');
  for(let i=0;i<hz/4;i++)advance(s,{},1/hz);
  const tailNs=end*p.valveFallTime*(1-Math.exp(-.25/p.valveFallTime));
  near(s._impulseNs-actualNs,tailNs,1e-8,'valve tail integral');
  result.valves.push({hz,actualNs,expectedNs,tailNs:s._impulseNs-actualNs});
}
assert.equal(dischargeStepMass(2100,Number.MIN_VALUE),2100);
assert.deepEqual(valveSlice(2500,1000,0,DT,lab().params),{meanN:0,endN:0});

{
  const s=lab({supplyMode:'finite',nozzleModel:'constant',gasModel:'isothermal',airDensity:0,exhaustVelocity:650});
  s.body.position.y=6;s.setMode('drive');
  const initial=s.body.mass;
  for(let i=0;i<72;i++)advance(s,{boost:true});
  const expectedMps=650*Math.log(initial/(s.params.dryMass+s.gasMass));
  near(s.body.velocity.z,expectedMps,1e-10,'constant exhaust velocity');
  result.constantExhaust={expectedMps,actualMps:s.body.velocity.z};
}
{
  const s=lab({supplyMode:'finite'}),p=s.params,m0=s.gasMass;
  s.body.position.y=6;s.setMode('drive');
  let deliveredKg=0,peakMassErrorKg=0,peakTemperatureErrorK=0;
  for(let i=0;i<80;i++){
    const before=s.gasMass,T=s.gasTemperature;
    advance(s,{boost:i<10});deliveredKg+=s._integration.gasThroughputKg;
    const blowdown=T*(s.gasMass/before)**(p.gasGamma-1);
    const endT=p.gasTemperatureK+(blowdown-p.gasTemperatureK)*Math.exp(-DT/p.tankThermalTime);
    peakMassErrorKg=Math.max(peakMassErrorKg,Math.abs(s.body.mass-p.dryMass-s.gasMass));
    peakTemperatureErrorK=Math.max(peakTemperatureErrorK,Math.abs(endT-s.gasTemperature));
    near(s.pressureBar()*1e5*p.tankLitres/1000,s.gasMass*287.05*s.gasTemperature,.00001,'ideal gas law');
  }
  near(deliveredKg+s.gasMass,m0,1e-9,'tank mass ledger');
  near(peakMassErrorKg,0,1e-9,'body mass at every terminal sample');
  near(peakTemperatureErrorK,0,1e-10,'adiabatic discharge and heat recovery');
  result.blowdown={deliveredKg,peakMassErrorKg,peakTemperatureErrorK};
}

// Independent time-domain integration of ideal level hover, against the
// fast production estimate that integrates in discharged mass.
result.hover=[];
for(const [initialPressureBar,tankLitres]of [[350,600],[100,600],[30,50],[600,1800],[700,3000]]){
  const s=lab({supplyMode:'finite',initialPressureBar,tankLitres}),p=s.params;
  let m=s.gasMass,T=s.gasTemperature,steps=0;
  const dt=1/4800;
  for(;steps<4800*120;steps++){
    const P=m*287.05*T/(tankLitres*.001)*1e-5,weight=(p.dryMass+m)*p.gravity;
    if(weight>4*p.liftNozzleMax*Math.min(1,Math.max(0,(P-p.ambientPressureBar)/(p.regulatorBar-p.ambientPressureBar))))break;
    const ratio=p.ambientPressureBar/Math.min(P,p.regulatorBar);
    const ve=p.nozzleVelocityEfficiency*Math.sqrt(2*p.gasGamma*287.05*T/(p.gasGamma-1)*(1-ratio**((p.gasGamma-1)/p.gasGamma)));
    const dm=weight*dt/ve;
    T*=((m-dm)/m)**(p.gasGamma-1);m-=dm;
    T+=(p.gasTemperatureK-T)*(-Math.expm1(-dt/p.tankThermalTime));
  }
  const referenceS=steps*dt,predictedS=s.telemetry().hoverSecondsEstimate;
  near(predictedS,referenceS,.005,'quasi-static support estimate');
  result.hover.push({initialPressureBar,tankLitres,predictedS,referenceS,errorS:predictedS-referenceS});
}

result.fault=[];
for(const supplyMode of ['bench','finite']){
  const s=lab({supplyMode,initialPressureBar:20});s.body.position.y=5;
  s.setNozzleFault({id:'lift-FR',scale:0});
  const t=s.telemetry(),a=t.controlAuthority;
  const forecast=estimateLandingReserve(t,s.params,s.getClearanceEstimate());
  assert.ok(a.verticalForceReserveUpperBoundN>0&&a.trimmedVerticalReserveN<0);
  near(forecast.hover.marginN,a.trimmedVerticalReserveN,1e-8,'landing support margin');
  assert.equal(t.hoverSecondsEstimate,0);assert.equal(t.usableHoverImpulseNs,0);
  assert.equal(a.levelTargetTrimFeasible,false);
  near(a.balancedLiftMaxN,a.trimmedVerticalMaxN,1e-8,'diagonal lift limits');
  result.fault.push({supplyMode,weightN:a.weightN,rawN:a.liftMaxN,balancedN:a.trimmedVerticalMaxN,
    rawMarginN:a.verticalForceReserveUpperBoundN,trimmedMarginN:a.trimmedVerticalReserveN});
}

// Cross-check the analytic maximum simultaneous wrench with numerical
// bisection of feasible intervals and reconstruction from physical columns.
{
  let seed=123456,cases=0,worst=0,peakResidual=0;
  const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2**32);
  for(const liftArmX of [.40,.65])for(const liftArmZ of [1.05,1.55]){
    const s=lab({liftArmX,liftArmZ}),jets=s._nozzles;
    near(jets[0].position.z,liftArmZ,0,'lift pitch arm');
    near(jets[4].position.z,1.42,0,'fixed yaw arm');
    const wrench=forces=>Array.from({length:6},(_,k)=>jets.reduce((v,j,i)=>v+j.column[k]*forces[i],0));
    for(let i=0;i<1200;i++){
      const caps=jets.map(()=>rng()<.1?0:rng()*30000);
      let w=wrench(caps.map(v=>v*rng()));
      if(i%3===0)w=w.map(()=>(rng()-.4)*20000);
      if(i%3===1){
        const b=s.body;b.quaternion.setFromEuler(rng()-.5,rng()*3,rng()-.5,'YXZ');
        const f=b.quaternion.conjugate().vmult(new Vec3(0,b.mass*s.params.gravity,0));
        w=[f.x,f.y,f.z,0,0,0];
      }
      const {maximumScale,maximumForcesN}=solveStaticWrench(jets,caps,w);
      let lo=0,hi=100;
      for(let j=0;j<42;j++){
        const mid=(lo+hi)/2;
        if(staticWrenchFeasible(jets,caps,w.map(v=>v*mid)))lo=mid;else hi=mid;
      }
      worst=Math.max(worst,Math.abs(lo-maximumScale));cases++;
      if(maximumScale>0){
        assert.ok(maximumForcesN.every((v,k)=>v>=0&&v<=caps[k]));
        const actual=wrench(maximumForcesN);
        peakResidual=Math.max(peakResidual,...actual.map((v,k)=>Math.abs(v-w[k]*maximumScale)));
      }
    }
    s.body.position.y=5;s.body.quaternion.setFromEuler(.11,.25,-.07,'YXZ');
    s.setMode('hover');s.setStabilizationMode('hold');
    const t=s.advanceFixed({});
    assert.equal(t.integration.allocation.solver,'exact-bounded-wrench');
    const command=wrench(t.nozzles.map(j=>j.command));
    command.forEach((v,k)=>near(v,t.desiredWrench[k],1e-8,'live six-axis command'));
  }
  near(worst,0,1e-7,'scale limit');near(peakResidual,0,1e-6,'force and torque reconstruction');
  result.allocation={cases,seed:123456,maximumScaleError:worst,peakAxisResidualSI:peakResidual};
}

result.wing=[];
for(const [vy,vz,wx]of [[-20,20,0],[0,20,-10],[1,50,0],[0,-30,0],[0,0,4]]){
  const s=lab({wingMode:'fixed',wingDeployment:1}),b=s.body;
  b.velocity.set(0,vy,vz);b.angularVelocity.set(wx,0,0);s._aero(DT);
  const {applicationPoint:r,forceBody:f,dragN}=s._wing;
  const local=b.angularVelocity.cross(new Vec3(r.x,r.y,r.z)).vadd(b.velocity);
  const powerW=local.dot(f);
  near(powerW,-dragN*Math.hypot(local.y,local.z),1e-7,'perpendicular lift and passive drag');
  result.wing.push({vy,vz,wx,powerW});
}
{
  const s=flat(15);s.setMode('drive');s.body.velocity.z=20;s.setWind({speedMps:20,directionDeg:0});
  for(let k=0;k<60;k++)advance(s);
  result.comovingAirspeedErrorMps=s.body.velocity.z-20;
  near(result.comovingAirspeedErrorMps,0,1e-10,'no world-frame damping');
}
result.sensor=[];
for(const delayMs of [0,12.5,50]){
  const s=lab();s.body.position.y=4;s.setMode('hover');s.setObservation({enabled:true,delayMs});
  for(let i=0;i<18;i++){
    const t=s.simTime;advance(s);
    const age=t-s._observation.simTime,expected=Math.min(t,DT*Math.ceil(delayMs*.001/DT-1e-8));
    near(age,expected,1e-9,'observation queue age');
  }
  result.sensor.push({delayMs,actualMs:(s.simTime-DT-s._observation.simTime)*1000});
}

result.patchWork=[];
for(const [speed,spin]of [[10,0],[10,10/.37],[0,100],[.5,0],[-10,0]]){
  const w={angularVelocityRadS:spin,rotation:0},radius=.37,inertia=1.8,effectiveMass=550;
  let v=speed,heatJ=0;
  const energy=()=>.5*(effectiveMass*v*v+inertia*w.angularVelocityRadS**2);
  const initial=energy();
  for(let i=0;i<120;i++){
    const t=integrateWheel(w,{dt:DT,vlong:v,normalLoadN:5500,mu:1.25,lateralForceN:0,driveTorqueNm:0,brakeTorqueNm:0,radius,inertia,effectiveMass});
    v+=t.longitudinalForceN*DT/effectiveMass;heatJ+=t.tireEnergyJ;
  }
  const residualJ=initial-energy()-heatJ;
  near(residualJ,0,1e-6,'isolated patch work');
  result.patchWork.push({speed,spin,heatJ,residualJ});
}
{
  const c={vlat:0,normalLoadN:5500,mu:1.25,cornerStiffness:82000,relaxedSlip:0,effectiveMass:550,gravityLateral:1};
  near(lateralTireForce({...c,vlong:10}).forceN,0,1e-8,'rolling tyre needs slip');
  near(lateralTireForce({...c,vlong:0}).forceN,-550,1e-8,'parking support');
}

// The preliminary 1 s of light throttle also runs through the real tyres.
// Report the measured speed at pedal application instead of assuming 90 km/h.
result.stopping=[];
for(const roadSurface of ['dry','wet'])for(const absEnabled of [true,false]){
  const s=flat(.62,{roadSurface,absEnabled}),b=s.body;
  b.velocity.z=25;s.wheelStates.forEach(w=>w.angularVelocityRadS=25/s.params.wheelRadius);
  for(let k=0;k<120;k++)advance(s,{throttle:.02});
  let pathM=0,peakSlip=0,timeS=0,maxGrip=0;
  const startSpeedMps=b.velocity.length(),previous=b.position.clone();
  for(let k=0;k<840&&b.velocity.length()>=.1;k++){
    advance(s,{brake:1});pathM+=b.position.distanceTo(previous);previous.copy(b.position);timeS+=DT;
    assert.equal(s._contactCount,4);
    for(const w of s.wheelStates){
      if(b.velocity.length()>7)peakSlip=Math.max(peakSlip,Math.abs(w.slipRatio));
      maxGrip=Math.max(maxGrip,w.gripUse);
    }
  }
  assert.ok(b.velocity.length()<.1&&maxGrip<=1+1e-9);
  if(absEnabled)assert.ok(peakSlip<.25&&pathM<(roadSurface==='dry'?28:51));
  else assert.ok(pathM>result.stopping.at(-1).pathM);
  result.stopping.push({roadSurface,absEnabled,startSpeedMps,pathM,timeS,maxGrip,peakSlipAbove7Mps:peakSlip});
}

// Actual mode changes and constrained landings. Do not classify a fall as
// successful merely because four wheels have eventually come to rest.
const refit={liftArmX:.65,liftArmZ:1.55,payloadKg:120,payloadArmX:.45,payloadArmZ:.4};
result.transfer=[];
for(const action of ['roll','pitch']){
  const low=flat(.62,refit);low.prepareEnergy(80/3.6e6);
  const t=low.telemetry();
  near(t.hoverSecondsEstimate,.1,1e-8,'80 J control horizon');
  assert.equal(low.startManeuver(action),false);assert.match(low.status,/辅助供电/);
  assert.equal(low._impulseNs,0);
  for(const command of ['hold','raw','cancel','G']){
    const s=flat(8,refit);assert.equal(s.startManeuver(action),true);
    for(let k=0;k<240&&(s._maneuver?.phase!=='rotate'||s._maneuver.time<=.1);k++)advance(s);
    assert.equal(s._maneuver?.phase,'rotate');
    const before=s.body.position.clone(),v=s.body.velocity.clone(),q=s.body.quaternion.clone();
    if(command==='hold')s.setStabilizationMode('hold');
    if(command==='cancel')s.startManeuver('cancel');
    if(command==='G')s.setStabilizationMode('level');
    assert.deepEqual(s.body.position,before);assert.deepEqual(s.body.velocity,v);assert.deepEqual(s.body.quaternion,q);
    const t=s.advanceFixed(command==='raw'?{frontJets:.5}:{});
    const owner=t.controlOwnership.owner;
    assert.equal(owner,({hold:'explicit-pose-hold',raw:'raw-valves',cancel:'flight-assist',G:'explicit-'+action})[command]);
    if(command==='G')for(let k=0;k<1200&&s._maneuver;k++)advance(s);
    const {state}=s.telemetry().maneuverFeedback.lastRun;
    assert.equal(state,command==='G'?'completed':command==='cancel'?'cancelled':'interrupted');
    result.transfer.push({action,command,owner,state});
  }
}
result.landings=[];
for(const scene of ['clear','transient-side','beam','no-power','fast-descent']){
  const s=flat(scene==='no-power'?8:scene==='fast-descent'?1:4);
  if(scene==='beam'){
    s._addBox('beam','platform',[.7,1.4,6],[0,.7,-240]);
    s.setAirStabilization(true);
  }
  if(scene==='transient-side'){
    s._addBox('side','platform',[.2,.18,.4],[1.15,3.99,-240]);s.body.velocity.x=4;
  }
  if(scene==='no-power')s.prepareEnergy(0);
  if(scene==='fast-descent')s.body.velocity.y=-6;
  s.startManeuver('land');
  let firstHullS=null,incomingMps=null;
  for(let k=0;k<1200&&s._maneuver;k++){
    const speed=-s.body.velocity.y;
    advance(s);
    if(firstHullS===null&&s.world.contacts.some(c=>{
      const shape=c.bi===s.body?c.si:c.bj===s.body?c.sj:null;
      return shape&&shape.material!==s._wheelStopMaterial;
    }))firstHullS=s.simTime;
    if(incomingMps===null&&s._contactCount)incomingMps=speed;
  }
  const f=s.telemetry().maneuverFeedback.lastRun;
  assert.equal(f.state,scene==='clear'?'completed':scene==='beam'?'aborted-obstructed':'aborted-landed');
  if(scene==='clear')assert.ok(incomingMps>0&&incomingMps<.65);
  if(scene==='no-power')assert.equal(f.reason,'landing-supply-lost');
  if(scene==='fast-descent')assert.equal(f.reason,'hard-touchdown');
  if(scene==='transient-side')assert.ok(firstHullS!==null&&s._contactCount===4);
  if(scene==='beam'){
    near(s.simTime-firstHullS,.5,DT,'sustained hull blockage');
    for(let k=0;k<60;k++)advance(s);
    assert.equal(s.mode,'drive');assert.equal(s._contactCount,0);
    assert.ok(s._nozzles.every(n=>n.command===0&&n.force<.001));
  }
  result.landings.push({scene,state:f.state,reason:f.reason,elapsedS:f.elapsedS,firstHullS,incomingMps});
}

// H takes off from the plane under the centre of mass. Exercise actual city
// deck geometry, both signs of its 14/85 grade, and a cross-slope heading.
result.surfaceFlights=[];
for(const [scene,settle,grade=0,yaw=0,hoverHeight=4] of [
  ['free',0],['skyway',0],['harbor',0],['skyway',240],['harbor',240,0,0,6],
  ['skyway',240,1],['skyway',240,-1],['skyway',240,1,Math.PI/2]
]){
  const s=new RoadsterSim({hoverHeight});s.reset(scene);
  const b=s.body,z0=-127.5*grade;
  const object=grade>0?'skyway-south-ramp':grade<0?'skyway-north-ramp':
    scene==='skyway'?'skyway-deck':scene==='harbor'?'upper-city-terrace':'ground';
  const floor=z=>grade?7+(z-z0)*grade*14/85:scene==='skyway'?14:scene==='harbor'?8:0;
  if(grade){
    b.position.set(200,7.62,z0);
    const slope=new Quaternion(),heading=new Quaternion();
    slope.setFromEuler(-Math.atan(grade*14/85),0,0);
    heading.setFromEuler(0,yaw,0);
    b.quaternion.copy(slope.mult(heading));b.aabbNeedsUpdate=true;
  }
  for(let i=0;i<settle;i++)advance(s,{brake:1});
  assert.equal(s._contactCount,settle?4:0);
  const origin=b.position.clone(),expectedY=floor(origin.z)+hoverHeight;
  const initial=s.exportState(),launchY=origin.y;
  s.setMode('hover');
  assert.deepEqual(s.exportState().body,initial.body);
  assert.equal(s.gasMass,initial.state.gasMass);
  near(s._heightTarget,expectedY,1e-8,'H reference above authored surface');
  near(s._stableHeight,expectedY,1e-8,'G reference above authored surface');
  let maxDriftM=0,peakLateralForceN=0;
  const step=()=>{
    advance(s);
    maxDriftM=Math.max(maxDriftM,Math.hypot(b.position.x-origin.x,b.position.z-origin.z));
    assert.equal(s._integration.contactLedger?.hullEquations??0,0);
    assert.ok(s._nozzles.every(n=>n.command>=0&&n.command<=n.maxForce+1e-7&&n.force>=0&&n.force<=n.maxForce+1e-7));
  };
  for(let k=0;k<960;k++)step();
  assert.equal(s._contactCount,0);
  near(b.position.y,expectedY,.012,'H achieved height');
  near(b.velocity.y,0,.005,'H achieved vertical speed');
  const attainedY=b.position.y;
  s.startManeuver('land');
  for(let k=0;k<1200&&s._maneuver;k++){
    step();
    peakLateralForceN=Math.max(peakLateralForceN,Math.hypot(s._achievedWrench[0],s._achievedWrench[2]));
  }
  const feedback=s.telemetry().maneuverFeedback.lastRun;
  assert.equal(feedback.state,'completed');assert.equal(s.mode,'drive');
  assert.ok(s.wheelStates.every(w=>w.contact&&w.contactObjectId===object&&w.normalLoadN>0));
  if(grade)assert.ok(peakLateralForceN>1000,'Actual axial or side jets counter slope tilt');
  assert.ok(maxDriftM<.06,JSON.stringify({scene,grade,yaw,maxDriftM}));
  near(b.position.y-floor(b.position.z),.6,.035,'L height above local support');
  result.surfaceFlights.push({scene,object,settle,grade,yaw,launchY,expectedY,attainedY,landedY:b.position.y,maxDriftM,peakLateralForceN});
}
// Fly across the deck edge, then jog and restore in the air. The launch
// reference stays on the 14 m deck even with ground 18 m below the car.
{
  const s=new RoadsterSim();s.reset('skyway');
  s.body.quaternion.setFromEuler(0,Math.PI/2,0);s.body.aabbNeedsUpdate=true;
  const noDatum=s.exportState();
  assert.equal(Object.hasOwn(noDatum.state,'_launchDatumM'),false);
  s.setMode('hover');
  const fly=(count,input={})=>{
    for(let i=0;i<count;i++)advance(s,input);
    const t=s.telemetry();
    near(t.launchDatumM,14,1e-9,'Fixed launch datum');return t;
  };
  const start=fly(900);
  near(start.altitude,4,.015,'Height over launch surface');
  fly(240,{throttle:.7});
  const crossing=fly(600);
  assert.ok(crossing.position.x>208&&crossing.altitude>17.9);
  near(crossing.position.y,18,.015,'No passive descent over the edge');
  assert.ok(fly(50,{lift:1}).velocity.y>1);
  fly(90);
  assert.ok(fly(50,{lift:-1}).velocity.y< -1);
  const jogged=fly(240),snapshot=s.exportState();
  near(snapshot.state._launchDatumM,14,1e-9,'Persisted launch datum');
  const restored=new RoadsterSim();restored.importState(snapshot);
  const unchanged=restored.exportState();
  for(const invalid of [Infinity,NaN,301,-301,'14']){
    const bad=structuredClone(snapshot);bad.state._launchDatumM=invalid;
    assert.throws(()=>restored.importState(bad));
    assert.deepEqual(restored.exportState(),unchanged);
  }
  for(const sim of [s,restored]){
    sim.setMode('manual');sim.setMode('hover');
    near(sim.telemetry().launchDatumM,14,1e-9,'Airborne mode changes retain datum');
    sim.setParam('hoverHeight',5);
    near(sim.telemetry().targetAltitude,19,1e-9,'Preset remains relative to the launch deck');
    for(let i=0;i<900;i++)advance(sim);
    near(sim.body.position.y,19,.012,'Settled preset after restore');
  }
  assert.deepEqual(restored.exportState(),s.exportState());
  result.launchDatum={deckY:start.launchDatumM,deckClearanceM:start.altitude,overGroundClearanceM:crossing.altitude,
    afterJogY:jogged.position.y,relativePresetM:5,worldTargetY:s.telemetry().targetAltitude,settledY:s.body.position.y,exactContinuation:true};
  restored.importState(noDatum);
  assert.equal(restored.telemetry().launchDatumM,0);
  assert.equal(Object.hasOwn(restored.exportState().state,'_launchDatumM'),false);
  restored.importState(snapshot);restored.reset('free');
  assert.equal(restored.telemetry().launchDatumM,0);
  assert.equal(Object.hasOwn(restored.exportState().state,'_launchDatumM'),false);
  s.startManeuver('land');
  for(let i=0;i<2600&&s._maneuver;i++)advance(s);
  assert.equal(s.telemetry().maneuverFeedback.lastRun.state,'completed');
  assert.equal(s.mode,'drive');assert.equal(s.telemetry().launchDatumM,0);
  s.setMode('hover');near(s.telemetry().targetAltitude,5,1e-8,'Fresh launch from road');
}
for(const clearance of [1.05,3.5]){
  const s=new RoadsterSim();s.reset('skyway');s.body.position.y=14+clearance;
  advance(s);assert.equal(s._contactCount,0);
  const airborneY=s.body.position.y;
  s.setMode('hover');
  near(s._heightTarget,airborneY,1e-12,'Airborne H retains current height, even near a deck');
  for(let k=0;k<480;k++)advance(s);
  near(s.body.position.y,airborneY,.015,'Airborne H settles');
}
{
  const s=flat(4);s.body.velocity.z=7;
  const startZ=s.body.position.z;
  s.startManeuver('land');
  for(let k=0;k<1200&&s._maneuver;k++)advance(s);
  assert.equal(s.telemetry().maneuverFeedback.lastRun.state,'completed');
  assert.ok(s.body.position.z>startZ+10&&s.body.velocity.z>5,'L preserves coasting momentum');
}

// Mirror-mounted boundaries and diagonal mass distribution. Dry mass includes
// the payload. The zero-load stock design is retained as a named reference.
const designs=[{}];
for(const liftArmX of [.40,.65])for(const liftArmZ of [1.05,1.55]){
  const geometry={liftArmX,liftArmZ};
  designs.push(geometry,{...geometry,payloadKg:400,payloadArmX:.10,payloadArmZ:.10,dryMass:2350});
  for(const dryMass of [1000,2350,3500])designs.push({...geometry,payloadKg:400,payloadArmX:.75,payloadArmZ:1.65,dryMass});
}
result.designs=designs;result.flights=[];
function flight(index,action,supplyMode,airborne,{gravity=9.81,speed=0}={}){
  const s=flat(airborne?14:.62,{...designs[index],supplyMode,gravity}),b=s.body;
  const initialS=s.simTime,gas=s.gasMass,initialY=b.position.y;
  b.velocity.z=speed;s.wheelStates.forEach(w=>w.angularVelocityRadS=speed/s.params.wheelRadius);
  const row={index,action,supplyMode,airborne,gravity,speed};
  result.flights.push(row);
  if(action==='G'){
    b.quaternion.setFromEuler(.2,0,-.35,'YXZ');b.angularVelocity.set(.15,.05,.3);
    s.setStabilizationMode('level');
    for(let k=0;k<720;k++)advance(s);
    row.terminalTiltDeg=tilt(b);row.heightLossM=initialY-b.position.y;
    if(supplyMode==='bench'){
      near(row.terminalTiltDeg,0,.01,'G attitude recovery');
      near(row.heightLossM,0,.05,'G height recovery');
    }else assert.ok(s.gasMass<gas&&s._externalGasKg===0);
    return;
  }
  row.accepted=s.startManeuver(action);
  if(!row.accepted){
    assert.equal(s._maneuver,null);assert.equal(s._impulseNs,0);assert.equal(s.gasMass,gas);
    assert.match(s.status,/力矩|预算|冲量|推力/);
    row.reason=s.status;return;
  }
  const plan=s._maneuver.preflight;
  near(plan.leverArmM,action==='roll'?s.params.liftArmX:s.params.liftArmZ,1e-12,'fitted lever');
  if(index!==0)assert.equal(plan.headroom.envelope.active,false);
  row.braking=plan.braking;row.peakHeightM=initialY;
  for(let k=0;k<1560&&s._maneuver;k++){
    const incoming=-b.velocity.y,landing=s._maneuver.phase==='land';
    advance(s,speed?{throttle:1}:{});
    row.peakHeightM=Math.max(row.peakHeightM,b.position.y);
    if(landing&&s._contactCount&&row.incomingMps===undefined)row.incomingMps=incoming;
    assert.ok(s._nozzles.every(n=>n.force>=0&&n.force<=n.maxForce+1e-6));
  }
  const f=s.telemetry().maneuverFeedback.lastRun;
  row.state=f.state;row.elapsedS=s.simTime-initialS;row.terminalHeightM=b.position.y;
  row.travelDeg=action==='roll'?f.actualRollTravelDeg:f.actualPitchTravelDeg;
  row.horizontalTravelM=Math.hypot(b.position.x,b.position.z+240);
  assert.equal(row.state,'completed',JSON.stringify({...row,reason:f.reason}));
  near(row.travelDeg,360,4,'actual angular travel');
  if(airborne){
    assert.equal(s.mode,'hover');
    near(b.position.y,initialY,.11,'air start returns to initial height');
  }else{
    assert.equal(s.mode,'drive');assert.equal(s._contactCount,4);
    assert.ok(row.incomingMps>=0&&row.incomingMps<=1.4);
    assert.ok(s._nozzles.every(n=>n.command===0));
  }
}
for(const supplyMode of ['bench','finite'])for(const index of designs.keys()){
  flight(index,'G',supplyMode,true);
  for(const action of ['roll','pitch'])for(const airborne of [false,true])flight(index,action,supplyMode,airborne);
}
// Explicitly exercise the high-gravity and long-lever low-inertia cases
// that used to strike the road before the controller had braking clearance.
for(const action of ['roll','pitch']){
  flight(0,action,'bench',false,{gravity:12,speed:10});
  flight(designs.findIndex(d=>d.liftArmX===.65&&d.liftArmZ===1.55&&d.payloadArmX===.1),action,'bench',false,{speed:10});
}
for(const action of ['roll','pitch']){
  assert.ok(result.flights.some(r=>r.action===action&&r.index!==0&&r.accepted));
  assert.ok(result.flights.some(r=>r.action===action&&r.accepted===false));
}
const dir='qa/release-'+REPORT_VERSION;
mkdirSync(dir,{recursive:true});
writeFileSync(dir+'/dynamics.json',JSON.stringify(result,null,2)+'\n');
console.log('PASS coupled momentum, valve impulse, tank, trim, power, tyre work, braking, landing, handovers and assembly flights');
