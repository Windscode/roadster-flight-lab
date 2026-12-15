import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {RoadsterSim,DEFAULT_PARAMS} from '../dist/physics.js';
import {buildDesign,STOCK} from '../dist/design-study.js';
import {Vec3} from '../dist/vendor/cannon-es.js';
import {vehicleFigure} from './airflow-figure.mjs';
import {mechanicalEnergy} from './contact-geometry-oracle-3.16.mjs';
import {setupProjection,silhouette,measure,PLANES,centreSection} from './vehicle-projection.mjs';

const V=(...xyz)=>new Vec3(...xyz),toV=({x,y,z})=>V(x,y,z);
const sum=(a,b)=>a+b;
const params={...DEFAULT_PARAMS,...buildDesign(STOCK).params,wingMode:'fixed',liftOffBraking:false};
const {dragArea,airDensity:rho,wingAreaM2,wingDownforceCoefficient,wingDragCoefficient}=params;
const sim=deployment=>new RoadsterSim({...params,wingDeployment:deployment},{world:'windlab'});
const near=(value,expected,max,label)=>assert.ok(Math.abs(value-expected)<=max,
  [label,value,expected,max].join(' / '));

// The calibrated drag areas remain inputs. Projected mesh areas give
// the reference denominators, never the pressure distribution.
const K=[1.4,2.5,dragArea],planes=['side','top','front'];
function geometry(){
  // Two shared-edge triangles plus a reversed duplicate. This checks
  // area, centroid, cell phase and occlusion without relying on the car.
  const unit={left:-1,right:1,bottom:0,top:1,faces:[{
    x:[-1,1,1,-1],y:[0,0,1,1],index:[0,1,2,2,3,0,2,1,0]}]};
  for(const shift of [0,.5]){
    const test=measure(silhouette(unit,100,shift));
    near(test.areaM2,2,1e-12,'union rectangle');
    near(test.centroidM[0],0,.00501,'centroid x');
    near(test.centroidM[1],.5,.00501,'centroid y');
  }
  const m=setupProjection();
  const meshes=m.meshes.length;
  const triangles=m.meshes.map(o=>(o.geometry.index??o.geometry.attributes.position).count/3).reduce(sum);
  const rows=[];
  let bounds;
  for(const d of [0,.5,1]){
    m.pose(d);
    const {chordM,frontMinusRearM,chordAngleDeg,camberM}=centreSection(m.foil);
    near(chordM,.247,1e-6,'centre chord');
    near(chordAngleDeg,-.25*d*180/Math.PI,1e-4,'leading edge lowers toward +Z');
    assert.ok(camberM<0);
    const row={deployment:d,chordM,frontMinusRearM,chordAngleDeg,camberM};
    for(const [i,plane] of planes.entries()){
      const axis=PLANES[plane],view=m.view(axis);
      const {areaM2,centroidM,rmsM}=measure(silhouette(view,2000));
      const checkM2=[[500,0],[1000,0],[1000,.5]].map(([rate,shift])=>
        measure(silhouette(view,rate,shift)).areaM2);
      for(const a of checkM2)near(a,areaM2,.003,plane+' raster convergence');
      const part=meshes=>measure(silhouette(m.view(axis,meshes),2000)).areaM2;
      const CdA=K[i]+(plane==='side'?0:wingAreaM2*d*wingDragCoefficient);
      row[plane]={areaM2,checkM2,wingM2:part(m.wing),foilM2:part(m.foil),centroidM,rmsM,
        dragAreaM2:CdA,CdOnSilhouette:CdA/areaM2};
      if(!d&&plane==='side')bounds=[null,[view.bottom,view.top],[view.left,view.right]];
      if(!d&&plane==='front')bounds[0]=[view.left,view.right];
    }
    rows.push(row);
  }
  const [folded,,raised]=rows;
  const planform=1.64*(.247-.061/4); // symmetric cubic chord taper
  near(folded.top.foilM2,planform,.0003,'foil planform');
  near(folded.top.foilM2,wingAreaM2,.0003,'wing reference');
  assert.ok(raised.front.areaM2>folded.front.areaM2);
  const yaw=[];
  m.pose(0);
  for(const degrees of [15,30,45,60,75]){
    const r=degrees*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
    const view=m.view([c,0,-s,0,1,0]),areaM2=measure(silhouette(view,1000)).areaM2;
    const CdA=K[0]*s*s+K[2]*c*c;
    yaw.push({degrees,areaM2,dragAreaM2:CdA,CdOnSilhouette:CdA/areaM2});
  }
  m.dispose();
  return {meshes,triangles,boundsM:bounds,rows,yaw};
}

// Independent virtual-work checks of the static load law. Give the
// solver ground speed, wind and orientation, then read its actual world
// force and moment. Drag is defined relative to the air, not the ground.
const xyz=v=>[v.x,v.y,v.z];
function loads(id,d,ground,w=[0,0,0],windXZ=[0,0],euler=[0,0,0]){
  const s=sim(d),b=s.body,q=b.quaternion;
  q.setFromEuler(...euler,'YXZ');
  const [wx,wz]=windXZ,wind=V(wx,0,wz);
  assert.ok(s.setWind({speedMps:wind.length(),directionDeg:Math.atan2(wx,wz)*180/Math.PI}));
  b.velocity.copy(q.vmult(V(...ground)));
  b.angularVelocity.copy(q.vmult(V(...w)));
  b.force.setZero();b.torque.setZero();s._aero(1/120);
  const air=b.velocity.vsub(wind),v=q.conjugate().vmult(air),omega=V(...w);
  const wing=s._wing,point=toV(wing.applicationPoint),fw=toV(wing.forceBody);
  const u=v.vadd(omega.cross(point)),U=Math.hypot(u.y,u.z);
  const L=.5*rho*wingAreaM2*d*wingDownforceCoefficient*Math.max(0,u.z)**2;
  const D=.5*rho*wingAreaM2*d*wingDragCoefficient*U**2;
  near(fw.x,0,1e-12,'wing span');
  near(fw.z*u.y-fw.y*u.z,L*U,1e-7,'wing lift');
  near(fw.dot(u),-D*U,1e-7,'wing power');
  near(wing.relativePowerW,-D*U,1e-7,'reported wing power');
  near(wing.dragN,D,1e-8,'wing drag');
  if(U<1e-10)near(fw.length(),0,1e-8,'no section flow');
  const force=V(...xyz(v).map((c,i)=>-.5*rho*v.length()*K[i]*c));
  const moment=point.cross(fw);
  let damping=0;
  for(const x of [-.9,.9])for(const z of [-1.7,1.7]){
    const r=V(x,0,z),speed=r.cross(omega).length(),factor=8*rho/1.225;
    // r × (omega × r) by the triple-product identity.
    const term=omega.scale(r.lengthSquared()).vsub(r.scale(omega.dot(r)));
    moment.vsub(term.scale(factor*speed),moment);damping-=factor*speed**3;
  }
  near(q.vmult(force.vadd(fw)).distanceTo(b.force),0,1e-8,'world force');
  near(q.vmult(moment).distanceTo(b.torque),0,1e-8,'world moment');
  const relative=b.force.dot(air)+b.torque.dot(b.angularVelocity);
  const groundW=b.force.dot(b.velocity)+b.torque.dot(b.angularVelocity);
  const residualW=relative-(force.dot(v)+damping-D*U);
  near(residualW,0,1e-7,'relative virtual work');
  near(groundW-relative,b.force.dot(wind),1e-7,'wind work');
  assert.ok(relative<=1e-8);
  return {id,d,airBodyMps:xyz(v),omegaRadS:w,forceWorldN:xyz(b.force),momentWorldNm:xyz(b.torque),
    liftN:L,dragN:D,bodyW:force.dot(v),dampingW:damping,wingW:-D*U,relativeW:relative,groundW,residualW};
}
function staticCases(){
  const forward=[0,0,30],none=[0,0,0],west=[-30,0];
  const cases=[
    loads('forward',0,forward),
    loads('deployed',1,forward),
    loads('reverse',1,[0,0,-30]),
    loads('pure-crosswind',1,none,none,west),
    loads('vertical',1,[0,30,0]),
    loads('oblique',.5,forward,none,west),
    loads('faster-tailwind',1,forward,none,[0,50]),
    loads('inverted',1,forward,none,[0,0],[0,0,Math.PI]),
    loads('rotating',1,none,[2,0,1]),
    loads('combined',.5,[6,-11,35],[-2.7,1.3,.7],[13,-9],[1.1,-.2,2.5]),
    loads('still',1,none)
  ];
  const by=id=>cases.find(c=>c.id===id);
  assert.ok(by('deployed').forceWorldN[1]<0&&by('inverted').forceWorldN[1]>0);
  assert.ok(by('faster-tailwind').groundW>0&&by('faster-tailwind').relativeW<0);
  assert.ok(!by('reverse').liftN&&!by('pure-crosswind').dragN);
  assert.ok(by('rotating').wingW<0&&!by('rotating').bodyW);
  return cases;
}
function actuator(){
  const s=sim(.2);
  s.prepareEnergy(.101*800/3.6e6);
  s.setWind({speedMps:50,directionDeg:180});
  s.setWing({mode:'active'});
  const rows=[];
  for(let i=1;i<=24;i++){
    const t=s.advanceFixed({});
    near(t.wing.deployment,.2+Math.min(i,12)*params.wingActuatorRate/120,1e-8,'unpowered wing holds');
    assert.ok(t.wing.command>t.wing.deployment&&t.wing.relativePowerW<0&&!t.fault);
    if(i===1||i===12||i===24)rows.push({step:i,command:t.wing.command,deployment:t.wing.deployment,
      powered:t.electricalSupply.controlPowered,wingW:t.wing.relativePowerW});
  }
  return rows;
}

// Real tyres on an unbroken dry slab. Before the measured interval we
// settle at rest and give the body and wheels one matching initial speed.
// No force is prescribed after release, including in the cruise PI loop.
const kinetic=s=>{
  const e=mechanicalEnergy(s,true);
  return e.translationJ+e.rotationJ+e.wheelsJ+e.couplingJ;
};
function road(deployment,cruise=false,hz=120){
  const s=sim(deployment),b=s.body,dt=1/hz;
  for(const body of [...s.world.bodies])if(body!==b)s.world.removeBody(body);
  s.geometry=[];s.reset('free');s.setAirStabilization(false);
  s._addBox('audit-floor','floor',[1000,1,1000],[0,-.5,0]);
  b.position.set(0,.62,0);
  for(let i=0;i<240;i++)s.advanceFixed({brake:1});
  s.prepareEnergy(120);b.velocity.z=30;
  for(const w of s.wheelStates)w.angularVelocityRadS=30/s.params.wheelRadius;
  const z=b.position.z,K=kinetic(s),M=b.mass;
  const aero=s._aero,advance=s.world.step;
  let F,T,aeroZ=0,tyresZ=0,aeroWork=0,normalWork=0,gravityWork=0,extra=0,peakError=0,elapsed=0,dynamicImpulse=0;
  s._aero=function(h){
    const f=b.force.clone(),t=b.torque.clone();
    aero.call(this,h);
    F=b.force.vsub(f);T=b.torque.vsub(t);
  };
  s.world.step=function(h){
    const v=b.velocity.clone(),w=b.angularVelocity.clone(),p=b.position.clone();
    advance.call(this,h);
    assert.equal(this.contacts.length,0);
    assert.equal(s._contactCount,4);assert.equal(b.mass,M);
    const u=v.vadd(b.velocity).scale(.5),spin=w.vadd(b.angularVelocity).scale(.5);
    elapsed+=h;
    aeroZ+=h*F.z;dynamicImpulse+=.5*rho*h*v.z**2;
    aeroWork+=h*(F.dot(u)+T.dot(spin));
    gravityWork+=h*M*this.gravity.dot(u);
    for(const wheel of s.wheelStates){
      const arm=toV(wheel.contactPointWorld).vsub(p);
      near(wheel.contactNormalWorld.y,1,1e-12,'flat slab');
      tyresZ+=h*wheel.longitudinalForceN;
      normalWork+=h*wheel.normalLoadN*(u.y+spin.cross(arm).y);
    }
  };
  let integral=.02;
  for(let i=0;i<hz*10;i++){
    const error=30-b.velocity.z;
    integral+=dt*.08*error;
    const throttle=cruise?Math.max(0,Math.min(.25,integral+.18*error)):0;
    s.advanceFixed({throttle},dt);
    if(cruise)peakError=Math.max(peakError,Math.abs(30-b.velocity.z));
    extra+=s._driveAccounting.excessLongitudinalReturnJ??0;
  }
  const t=s.telemetry(),e=t.energyAccounting,distance=b.position.z-z;
  const deltaK=kinetic(s)-K;
  const work=e.motorMechanicalJ-e.rollingLossJ-e.tireDissipationJ+extra+aeroWork+gravityWork+normalWork;
  const impulseErrorNs=(b.velocity.z-30)*M-tyresZ-aeroZ;
  const energyErrorJ=deltaK-work;
  assert.ok(!t.fault&&!t.onboardGasConsumedKg&&!t.externalGasSuppliedKg&&!e.fanJ);
  assert.ok(!e.brakeHeatJ&&!e.recoveredJ&&!e.motorBrakingHeatJ);
  near(elapsed,10,1e-10,'time interval');
  near(impulseErrorNs,0,1e-6,'Z impulse');
  near(energyErrorJ,0,1e-5,'kinetic work');
  near(extra,0,1e-7,'longitudinal work return');
  near(e.netJ,e.motorMechanicalJ+e.motorLossJ+8000,1e-5,'battery loads');
  near(e.balanceErrorJ,0,.001,'battery residual');
  const equivalentCdA=-aeroZ/dynamicImpulse;
  near(equivalentCdA,dragArea+wingAreaM2*deployment*wingDragCoefficient,.001,'inferred drag area');
  if(cruise)assert.ok(peakError<.05);else assert.ok(!e.motorMechanicalJ&&deltaK<0);
  return {deployment,cruise,hz,massKg:M,distanceM:distance,endMps:b.velocity.z,
    equivalentCdA,peakCruiseErrorMps:cruise?peakError:null,
    aeroZNs:aeroZ,tyresZNs:tyresZ,impulseErrorNs,aeroWorkJ:aeroWork,normalWorkJ:normalWork,
    gravityWorkJ:gravityWork,deltaKJ:deltaK,energyErrorJ,
    netJ:e.netJ,whPerKm:cruise?e.netJ/3.6/distance:null,motorJ:e.motorMechanicalJ,
    rollingJ:e.rollingLossJ,tireJ:e.tireDissipationJ,motorLossJ:e.motorLossJ,auxiliaryJ:e.auxiliaryJ};
}
function rolling(){
  const results=[];
  for(const cruise of [false,true])for(const deployment of [0,1]){
    const runs=[60,120,240].map(hz=>road(deployment,cruise,hz)),nominal=runs[1];
    const span=key=>Math.max(...runs.map(r=>r[key]))-Math.min(...runs.map(r=>r[key]));
    assert.ok(span('endMps')<.0005&&span('distanceM')<.03&&span('aeroWorkJ')<20);
    if(cruise)assert.ok(span('whPerKm')<.02);
    results.push({...nominal,endSpanMps:span('endMps'),distanceSpanM:span('distanceM'),
      workSpanJ:span('aeroWorkJ'),whPerKmSpan:cruise?span('whPerKm'):null,
      maxImpulseErrorNs:Math.max(...runs.map(r=>Math.abs(r.impulseErrorNs))),
      maxEnergyErrorJ:Math.max(...runs.map(r=>Math.abs(r.energyErrorJ)))});
  }
  assert.ok(results[0].endMps>results[1].endMps&&results[2].whPerKm<results[3].whPerKm);
  return results;
}

// A passive, single-axis free spin. With no steering or axle torque,
// pitch excludes the four free wheel inertias from the locked inertia.
// Starting the wheels at rest in world coordinates removes orbital gyro
// coupling in all cases. Only this isolated fixture disables gravity.
function spin(axis,hz){
  const s=sim(0),b=s.body;
  s.setAirStabilization(false);s.world.gravity.setZero();
  for(const body of [...s.world.bodies])if(body!==b)s.world.removeBody(body);
  s.geometry=[];b.position.set(0,80,0);
  const rate=Math.PI;
  b.angularVelocity[axis]=rate;
  if(axis==='x')for(const w of s.wheelStates)w.angularVelocityRadS=-rate;
  const I=b.inertia[axis]-(axis==='x'?4*s.params.wheelInertia:0);
  const arm={x:1.7,y:Math.hypot(.9,1.7),z:.9}[axis];
  const C=4*8*(rho/1.225)*arm**3;
  const expected=rate/(1+C*rate/I);
  const start=kinetic(s);
  let powerError=0;
  const aero=s._aero;
  s._aero=function(dt){
    const before=b.torque.clone();aero.call(this,dt);
    powerError=Math.max(powerError,Math.abs(b.torque.vsub(before).dot(b.angularVelocity)+C*Math.abs(b.angularVelocity[axis])**3));
  };
  for(let i=0;i<hz;i++)s.advanceFixed({},1/hz);
  assert.ok(!s._fault&&s.telemetry().onboardGasConsumedKg===0&&kinetic(s)<start);
  near(b.velocity.length(),0,1e-12,'pure spin net impulse');
  near(powerError,0,1e-7,'pure spin power');
  near(b.angularVelocity.length(),expected,.0011,'angular decay');
  near(s.wheelStates[0].angularVelocityRadS,axis==='x'?-b.angularVelocity.x:0,1e-9,'free wheels');
  return {hz,I,C,expected,end:b.angularVelocity[axis],deltaKJ:kinetic(s)-start,powerErrorW:powerError};
}

// Comparison, not calibration. Redistribute each translational K over
// equal positive samples at the corners of a symmetric cuboid. Its half
// dimensions are K-weighted RMS offsets from the folded orthographic masks.
// Under this particular law even placing the entire K budget at maximum
// box arms gives a useful upper bound on the pure-spin coefficient.
function damping({rows:[{side,front,top}],boundsM}){
  const rms=(a,i,b,j)=>Math.sqrt((a.dragAreaM2*a.rmsM[i]**2+b.dragAreaM2*b.rmsM[j]**2)/(a.dragAreaM2+b.dragAreaM2));
  const sitesM=[rms(top,1,front,0),rms(side,1,front,1),rms(side,0,top,0)];
  const box=boundsM.map(([a,b])=>Math.max(Math.abs(a),Math.abs(b)));
  const axes=['x','y','z'].map((axis,i)=>{
    const a=(i+1)%3,b=(i+2)%3;
    const coefficient=r=>.5*rho*Math.hypot(r[a],r[b])*(K[a]*r[b]**2+K[b]*r[a]**2);
    const runs=[60,120,240].map(hz=>spin(axis,hz)),{I,C,expected}=runs[1];
    const errors=runs.map(r=>Math.abs(expected-r.end));
    assert.ok(errors[2]<.51*errors[1]&&errors[1]<.51*errors[0]);
    return {axis,inertiaKgM2:I,empiricalC:C,distributedC:coefficient(sitesM),
      boxLimitC:coefficient(box),expectedRadS:expected,endRadS:runs.map(r=>r.end),
      deltaK120J:runs[1].deltaKJ,maxPowerErrorW:Math.max(...runs.map(r=>r.powerErrorW))};
  });
  return {sitesM,axes};
}

// Sensitivity only. Swap the body air loads, keeping the real wing,
// actuator, auxiliaries and full contact solver. No production override.
// Same full-width fixture as wheel-stop-impact-2.0, first phase only.
function impact(hz,sites){
  const s=new RoadsterSim({regenForce:0}),b=s.body;
  for(const body of [...s.world.bodies])if(body!==b&&body.userData?.id!=='ground')s.world.removeBody(body);
  s.geometry=s.geometry.filter(g=>g.id==='ground');s.reset('free');s.setAirStabilization(false);
  s._addBox('fixture-step','step',[12,.1,60],[0,.05,30]);
  if(sites){
    const aero=s._aero;
    s._aero=function(dt){
      const f=b.force.clone(),t=b.torque.clone();
      aero.call(this,dt);
      b.force.copy(f);b.torque.copy(t);
      b.applyLocalForce(toV(this._wing.forceBody),toV(this._wing.applicationPoint));
      const q=b.quaternion.conjugate(),v=q.vmult(b.velocity),w=q.vmult(b.angularVelocity);
      for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
        const r=V(x*sites[0],y*sites[1],z*sites[2]),u=v.vadd(w.cross(r));
        const force=V(...xyz(u).map((c,i)=>-.5*rho*u.length()*K[i]*c/8));
        b.applyLocalForce(force,r);
      }
    };
  }
  b.position.set(0,.62,-12);
  for(let i=0;i<180;i++)s.advanceFixed({brake:1});
  b.velocity.set(0,0,25);
  for(const w of s.wheelStates)w.angularVelocityRadS=25/s.params.wheelRadius;
  let maxTilt=0,hullNs=0;
  const step=s.world.step;
  s.world.step=function(dt){
    step.call(this,dt);
    const q=b.quaternion;
    maxTilt=Math.max(maxTilt,Math.acos(Math.max(-1,1-2*(q.x*q.x+q.z*q.z)))*180/Math.PI);
  };
  for(let i=0;i<3*hz;i++){
    s._advance(1/hz,{});
    for(const p of s._integration.contactLedger?.pairs??[])
      if(p.vehicleShape>=0&&p.vehicleShape<4)hullNs+=p.normalImpulseNs;
  }
  assert.equal(s._fault,null);
  return {hz,hullNs,maxTiltDeg:maxTilt,zM:b.position.z,zMps:b.velocity.z,p:b.position.clone(),v:b.velocity.clone()};
}
function impactCheck(sitesM){
  return [null,sitesM].map(sites=>{
    const [a,b]=[960,1920].map(hz=>impact(hz,sites));
    const deltaM=a.p.distanceTo(b.p),deltaMps=a.v.distanceTo(b.v);
    if(!sites)assert.ok(deltaM<.05&&deltaMps<.05);
    return {law:sites?'distributed-probe':'empirical',deltaM,deltaMps,
      runs:[a,b].map(({hz,hullNs,maxTiltDeg,zM,zMps})=>({hz,hullNs,maxTiltDeg,zM,zMps}))};
  });
}

const projection=geometry(),rotation=damping(projection);
const report={
  schema:'roadster.aerodynamics.audit',version:1,modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,
  scope:'Stock ultra authored meshes and simulated motion. No CFD, experimental pressure data or road certification.',
  reference:{rhoKgM3:rho,CdAm2:K,wingAreaM2,wingDownforceCoefficient,wingDragCoefficient,
    frames:'body X left, Y up, Z forward. Front XY, side ZY, top ZX. Bounds and K in XYZ order.',
    mesh:'stock, settled 2 s, glass opaque. Primary 0.5 mm, checkM2 at 2 and 1 mm, then 1 mm shifted half a cell. Yaw at 1 mm.',
    spin:'pure spin from pi rad/s, 1 s, gravity off, 60/120/240 Hz. C in N m per (rad/s)^2.',
    road:'dry coasting or PI cruise 10 s from 30 m/s, lift-off braking off. 120 Hz with spans over 60/120/240 Hz.',
    sensitivity:'Full-width 0.1 m step at 25 m/s over 3 s, external 960 and 1920 Hz. Distributed law is a test-only sensitivity probe.'},
  projection,staticLoads:staticCases(),actuator:actuator(),rotation,road:rolling(),impact:impactCheck(rotation.sitesM)
};
const dir='qa/release-'+REPORT_VERSION;
mkdirSync(dir,{recursive:true});
const compact=(_,v)=>typeof v==='number'?Number(v.toPrecision(9)):v;
writeFileSync(dir+'/aerodynamics.json',JSON.stringify(report,compact,2)+'\n');
if(process.argv.includes('--figure')){
  mkdirSync('dist/assets',{recursive:true});
  writeFileSync('dist/assets/aerodynamics.svg',vehicleFigure(projection,'zh-CN'));
  writeFileSync('dist/assets/aerodynamics.en.svg',vehicleFigure(projection,'en'));
}
console.log('PASS stock mesh silhouettes, force, moment, free spin, coasting and cruise');
