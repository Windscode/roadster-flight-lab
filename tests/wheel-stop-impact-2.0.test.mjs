import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {RoadsterSim} from '../dist/physics.js';
import {Cylinder,Vec3} from '../dist/vendor/cannon-es.js';
import {worldBox,vehiclePenetrations,mechanicalEnergy,energyTotal} from './contact-geometry-oracle-3.16.mjs';
const V=(...a)=>new Vec3(...a),axes=['x','y','z'];
// Independently add locked-body and relative wheel momentum at each end
// of an integration slice. Forces, gravity and the constraint Jacobians
// determine the entire change in the two momenta during a passive impact.
function angular(body,J,wheels){
  const q=body.quaternion,omega=q.conjugate().vmult(body.angularVelocity);
  const L=omega.vmul(body.inertia);
  for(const w of wheels){
    L.x+=J*w.angularVelocityRadS*Math.cos(w.steer);
    L.z-=J*w.angularVelocityRadS*Math.sin(w.steer);
  }
  return q.vmult(L);
}
function trial({crown=true,hz=960,single=false,damping=5800,phase=0,yaw=0,seconds=3,speed=25,angle=0,drop=false,bank=0,omega0=0,load=0}) {
  const s=new RoadsterSim({regenForce:0,suspensionDamping:damping,payloadKg:load}),b=s.body;
  for(const body of [...s.world.bodies])if(body!==s.body&&body.userData?.id!=='ground')s.world.removeBody(body);
  s.geometry=s.geometry.filter(g=>g.id==='ground');s.reset('free');s.setAirStabilization(false);
  if(!drop)s._addBox('fixture-step','step',single?[.6,.1,.8]:[12,.1,60],single?[-.89,.05,.4]:[0,.05,30]);
  // Same current tyres, brakes, steering, mass and gyro model. Restoring a
  // standard cylinder also restores Cannon's unmodified box-convex dispatch.
  if(!crown)for(const i of s._wheelStopIndices){const shape=new Cylinder(.37,.37,.265,20);shape.material=s._wheelStopMaterial;shape.body=b;b.shapes[i]=shape;}
  b.position.set(0,.62,-12+phase);
  for(let i=0;i<180;i++)s.advanceFixed({brake:1});
  if(drop)b.position.y=2;
  if(yaw||angle||bank)b.quaternion.setFromEuler(angle,yaw,bank,'YXZ');
  if(omega0)b.angularVelocity.z=omega0;
  b.velocity.set(0,0,speed);
  s.wheelStates.forEach(w=>w.angularVelocityRadS=speed/s.params.wheelRadius);
  const boxes=s.geometry.map(worldBox),before=energyTotal(mechanicalEnergy(s,true));
  const slicesByHz={};
  const data={slicesByHz,crown,hz,single,damping,phase,yaw,drop,load,bank,omega0,angle,peakAngularError:0,peakLinearError:0,peakPenMm:0,wheelPenMm:0,maxWork:0,positiveWork:0,netWork:0,peakN:0,peakNs:0,rigidSlices:0,peakTilt:0,maxEnergyGain:0,peakY:0,duration:seconds};
  const solve=s.world.solver.solve,step=s.world.step,advance=s._advanceContactSlice;
  let p0,L0,vecF,vecT;
  s._advanceContactSlice=function(...args){
    p0=b.velocity.scale(b.mass);L0=angular(b,s.params.wheelInertia,s.wheelStates);
    return advance.apply(this,args);
  };
  s.world.solver.solve=function(dt,world){
    const ret=solve.call(this,dt,world);vecF=V();vecT=V();
    for(const eq of this.equations){
      if(eq.bi!==b&&eq.bj!==b)continue;
      const jac=eq.bi===b?eq.jacobianElementA:eq.jacobianElementB;
      const impulse=eq.multiplier*dt;
      vecF.vadd(jac.spatial.scale(impulse),vecF);
      vecT.vadd(jac.rotational.scale(impulse),vecT);
    }
    return ret;
  };
  s.world.step=function(dt){
    slicesByHz[1/dt]=(slicesByHz[1/dt]??0)+1;
    const extF=b.force.vadd(this.gravity.scale(b.mass)).scale(dt),extT=b.torque.scale(dt);
    step.call(this,dt);
    data.peakAngularError=Math.max(data.peakAngularError,angular(b,s.params.wheelInertia,s.wheelStates).vsub(L0).vsub(extT).vsub(vecT).length());
    data.peakLinearError=Math.max(data.peakLinearError,b.velocity.scale(b.mass).vsub(p0).vsub(extF).vsub(vecF).length());
    data.maxEnergyGain=Math.max(data.maxEnergyGain,energyTotal(mechanicalEnergy(s,true))/before-1);
    const tilt=Math.acos(Math.max(-1,Math.min(1,1-2*(b.quaternion.x**2+b.quaternion.z**2))))*180/Math.PI;
    data.peakTilt=Math.max(data.peakTilt,tilt);
    data.peakY=Math.max(data.peakY,b.position.y);
    if(this.contacts.length)data.rigidSlices++;
    for(const eq of this.contacts){
      const impulse=eq.multiplier*dt;data.peakN=Math.max(data.peakN,eq.multiplier);data.peakNs=Math.max(data.peakNs,impulse);
    }
    for(const pair of vehiclePenetrations(s,boxes,crown)){
      data.peakPenMm=Math.max(data.peakPenMm,1000*pair.penetrationM);
      if(pair.vehicleShape>=4)data.wheelPenMm=Math.max(data.wheelPenMm,1000*pair.penetrationM);
    }
  };
  for(let i=0;i<Math.round(hz*seconds);i++){
    s._advance(1/hz,{});
    const ledger=s._integration.contactLedger;
    if(ledger){
      const work=ledger.normalWorkJ+ledger.frictionWorkJ;
      data.maxWork=Math.max(data.maxWork,work);data.positiveWork+=Math.max(0,work);data.netWork+=work;
    }
    if(s._fault)break;
  }
  assert.equal(s._fault,null);
  const duration=Object.entries(slicesByHz).reduce((sum,[rate,count])=>sum+count/rate,0);
  assert.ok(Math.abs(duration-seconds)<1e-10);
  assert.ok(data.peakAngularError<1e-7&&data.peakLinearError<1e-7,'Impulse balance at every slice');
  assert.ok(data.maxEnergyGain<.005,'Passive mechanical energy screen');
  assert.ok(data.rigidSlices>0&&data.peakNs>0);
  return {...data,position:axes.map(k=>b.position[k]),velocity:axes.map(k=>b.velocity[k]),endTilt:Math.acos(Math.max(-1,Math.min(1,1-2*(b.quaternion.x**2+b.quaternion.z**2))))*180/Math.PI,energy:energyTotal(mechanicalEnergy(s,true)),before,fault:s._fault};
}

const sweep=process.argv.includes('--sweep');
const series=sweep?[{},{phase:-.01},{phase:-.005},{phase:.005},{phase:.01},{damping:3500},{damping:9200},{yaw:-.005},{yaw:.005},{load:240}]:[{}];
const drops=sweep?[{},{bank:.2},{bank:-.2},{bank:.4,omega0:3},{bank:-.4,omega0:-3},{bank:1.3,omega0:3},{bank:-1.3,omega0:-3},{angle:.2,bank:-.8,omega0:2.5}]:[{bank:.4,omega0:3}];
const cases=[];
function paired(options){
  const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  const branch=crown=>{
    const [a,b]=[960,1920].map(hz=>trial({...options,crown,hz}));
    return {runs:[a,b],positionDeltaM:distance(a.position,b.position),speedVectorDeltaMps:distance(a.velocity,b.velocity),
      peakTiltDeltaDeg:Math.abs(a.peakTilt-b.peakTilt)};
  };
  const baseline=branch(false),candidate=branch(true);
  assert.equal(baseline.runs[0].before,candidate.runs[0].before);
  cases.push({options,baseline,candidate});
  // Every timing offset must satisfy the same 3 s gates. Asymmetric
  // overturns and banked drops are retained even when they fail these gates.
  if(!options.drop&&!options.yaw&&!options.damping&&!options.load){
    if(options.single)assert.ok(candidate.runs.every(r=>r.peakTilt>150),'Single-wheel curb still overturns the vehicle');
    else {
      assert.ok(candidate.runs.every(r=>r.peakTilt<60));
      assert.ok(candidate.positionDeltaM<.05&&candidate.speedVectorDeltaMps<.05&&candidate.peakTiltDeltaDeg<.5);
    }
  }
  console.log('PASS paired impacts',options,candidate.positionDeltaM,candidate.speedVectorDeltaMps,candidate.peakTiltDeltaDeg);
}
for(const single of [false,true])for(const run of series)paired({...run,single});
for(const run of drops)paired({...run,drop:true,speed:3,seconds:2});
const max=(key,variant,rows=cases)=>Math.max(...rows.flatMap(c=>c[variant].runs.map(r=>r[key])));
assert.ok(max('wheelPenMm','candidate')<3&&max('wheelPenMm','candidate')<max('wheelPenMm','baseline'));
assert.ok(max('peakPenMm','candidate')<max('peakPenMm','baseline'));
for(const {candidate,baseline} of cases.filter(c=>!c.options.drop&&!c.options.phase&&!c.options.damping&&!c.options.load&&!c.options.yaw)){
  assert.ok(candidate.positionDeltaM<baseline.positionDeltaM&&candidate.speedVectorDeltaMps<baseline.speedVectorDeltaMps);
}
const dir='qa/release-'+REPORT_VERSION;mkdirSync(dir,{recursive:true});
writeFileSync(dir+'/wheel-impacts'+(sweep?'-sweep':'')+'.json',JSON.stringify({
  modelBuildId:MODEL_BUILD_ID,sweep,cases,
  scope:'Same current actuator and body model, with the historical cylinder and its original narrow phase in the baseline. The active set gives an upper bound on crown penetration. Force in N is impulse per slice duration. Neither force nor rollover outcome predicts real structural damage.',
  units:{peakAngularError:'N m s',peakLinearError:'N s',peakN:'N',peakNs:'N s',netWork:'J',positiveWork:'J',peakTilt:'deg',phase:'m',yaw:'rad',bank:'rad',omega0:'rad/s',damping:'N s/m',load:'kg'}
},null,2)+'\n');
