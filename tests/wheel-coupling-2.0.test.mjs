// Compare a single normal / tyre predictor-corrector sweep to a separately
// solved fixed point. Then run the full, including asymmetric, trajectories.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {RoadsterSim} from '../dist/physics.js';
import {verifyWheelReversals} from './wheel-reversal-reference.mjs';
import {limitLateralReturn} from '../dist/tire-dynamics.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import {mechanicalEnergy,energyTotal} from './contact-geometry-oracle-3.16.mjs';

const sweep=process.argv.includes('--sweep');
const report={modelBuildId:MODEL_BUILD_ID,sweep};
report.wheelReversal=verifyWheelReversals(sweep);
const near=(a,b,tol,label)=>assert.ok(Math.abs(a-b)<=tol,[label,a,b,tol].join(' '));
const clip=(x,a,b)=>Math.max(a,Math.min(b,x));

// Independent local work check. The accepted force must be the closest
// feasible one, including impulse reversals and opposing grade acceleration.
for(const h of [1/60,1/120,1/960,1/3840])for(const mass of [310,850]){
  for(const E of [0,.01,10,350])for(const force of [-11000,-500,0,500,11000]){
    for(const speed of [-25,-.1,0,.1,25])for(const g of [-9,0,9]){
      const f=limitLateralReturn(force,E,mass,h,speed,g);
      const work=f=>f*h*(speed+(speed+h*(g+f/mass)))*.5;
      assert.ok(force*f>=0&&Math.abs(f)<=Math.abs(force));
      near(work(f),Math.min(work(force),E),1e-8,'passive shear interval');
    }
  }
}

function rig({speed,wet=false,spin=1,initialZ=0,damping=5800,load=0,single=false,yaw=0,wall=false,split=false,wallOffset=0,tcs=false},reference=false){
  const s=new RoadsterSim({airDensity:0,tractionAssist:tcs,liftOffBraking:false,absEnabled:!reference,
    roadSurface:split?'split':wet?'wet':'dry',suspensionDamping:damping,payloadKg:load}),b=s.body;
  for(const body of [...s.world.bodies])if(body!==b)s.world.removeBody(body);
  s.geometry=[];s.reset('free');s.setAirStabilization(false);
  s._addBox('plane','floor',[4000,1,4000],[0,-.5,0]);
  b.position.set(0,.62,initialZ);
  for(let i=0;i<240;i++)s._advance(1/120,{brake:1});
  s.prepareEnergy(50);b.velocity.z=speed;
  for(const w of s.wheelStates)w.angularVelocityRadS=spin*speed/s.params.wheelRadius;
  if(wall)s._addBox('wall','wall',[200,6,1],[0,3,12.5+wallOffset]);
  else s._addBox('step','curb',single?[.6,.1,.8]:[40,.1,80],single?[-.89,.05,12.4]:[0,.05,52]);
  if(yaw)b.quaternion.setFromEuler(0,yaw,0,'YXZ');
  return s;
}

// A wheel touches a tilted kerb face at the outer shoulder. Its gravity
// projection is partly carried by the other three supports. Test both
// directions of travel with no hard-stop or shell impulse in the result.
function shoulder(vx){
  const s=rig({speed:.45}),b=s.body,theta=.62,radius=s.params.wheelRadius,x=.89+.1325;
  const y=radius-Math.sqrt(radius**2-.1325**2)+.01;
  s._addBox('edge','curb',[.48,.08,1.5],[x+.04*Math.sin(theta),y-.04*Math.cos(theta),1.42],[0,0,theta]);
  const p=s.params;
  b.position.set(0,p.suspensionRest+radius-.06-b.mass*p.gravity/(4*p.springRate),0);
  b.quaternion.set(0,0,0,1);b.velocity.set(vx,0,.45);b.angularVelocity.setZero();
  s.advanceFixed({});
  const wheels=s.wheelStates,w=wheels[1],right=[Math.cos(theta),Math.sin(theta)];
  assert.ok(s._contactCount===4&&s._integration.maxRigidContacts===0&&w.contactObjectId==='edge');
  const grade=-s.params.gravity*right[1],u=w.lateralSpeedMps;
  const residual=wheels.reduce((sum,{contactNormalWorld:n,normalLoadN:f})=>sum+f*(n.x*right[0]+n.y*right[1])/b.mass,grade);
  near(w.contactNormalWorld.y,right[0],1e-9,'inclined face normal');
  near(u,vx*right[0],1e-9,'side slip');
  near(residual,grade/4,1e-9,'gravity remaining after the flat supports');
  // The uphill branch omits assistance when the projected weight
  // would not reverse the slip in one tick. Downhill keeps damping.
  const target=vx>0?0:-b.mass/4*(24*u+residual);
  near(w.lateralForceN,target,1e-7,'creep compensation');
  const excessJ=s._driveAccounting.excessLateralReturnJ??0;
  assert.ok(excessJ<1e-8);
  return {vx,grade,residual,forceN:w.lateralForceN,excessJ};
}
report.shoulder=[shoulder(.03),shoulder(-.03)];

// A 17% crossfall, creeping uphill at 2 mm/s. A work bound restricted
// to the rolling branch caused an artificial force jump at 1.5 m/s.
function crossfall(speed){
  const s=new RoadsterSim({airDensity:0,liftOffBraking:false}),b=s.body,p=s.params;
  for(const body of [...s.world.bodies])if(body!==b)s.world.removeBody(body);
  s.geometry=[];s.reset('free');s.setAirStabilization(false);
  const theta=Math.atan(.17),C=Math.cos(theta),S=Math.sin(theta),vx=.002,h=1/120;
  const y=p.suspensionRest+p.wheelRadius-.06-b.mass*p.gravity*C/(4*p.springRate);
  s._addBox('plane','floor',[4000,1,4000],[.5*S,-.5*C,0],[0,0,theta]);
  b.position.set(-y*S,y*C,0);
  b.quaternion.setFromEuler(0,0,theta);b.velocity.set(vx*C,vx*S,speed);
  for(const w of s.wheelStates)w.angularVelocityRadS=speed/p.wheelRadius;
  const origin=b.position.clone();
  s.advanceFixed({},h);
  assert.ok(s._contactCount===4&&s._integration.maxRigidContacts===0);
  const target=(p.gravity*S-2*vx/h)*b.mass/4;
  let measuredJ=0;
  for(const w of s.wheelStates){
    near(w.lateralForceN,target,1e-7,'continuous creep and rolling work bound');
    // The local constraint is active on each patch. Whole-body roll can
    // still return work. Reconstruct it without using any solver ledger.
    const q=w.contactPointWorld,r=origin.clone();
    r.set(q.x-origin.x,q.y-origin.y,q.z-origin.z);
    const v=b.angularVelocity.cross(r).vadd(b.velocity);
    measuredJ+=Math.max(0,w.lateralForceN*h*.5*(vx+v.x*C+v.y*S));
  }
  const excessJ=s._driveAccounting.excessLateralReturnJ??0;
  near(excessJ,measuredJ,1e-8,'actual work includes roll');
  return {speed,forceN:s.wheelStates[0].lateralForceN,excessJ};
}
report.crossfall=[crossfall(1.5-1e-6),crossfall(1.5+1e-6)];

// Re-run a forecast just before the actual world solve, when all loads
// are now known. It must be a read-only query, and the two jumps must
// agree. This checks the cloned equation pools for both stop and hull.
function audit(opts,input){
  const s=rig(opts),b=s.body,w=s.world,step=w.step,solve=w.solver.solve;
  const state=()=>JSON.stringify([w.dt,w.time,w.stepnumber,w.contacts.length,w.frictionEquations.length,
    w.solver.equations.length,b.position,b.quaternion,b.velocity,b.angularVelocity,b.force,b.torque,
    b.vlambda,b.wlambda,s._integration,s._driveAccounting,s._resourceLedger]);
  let expected,restart,jumps=0,peakV=0,peakW=0;
  w.step=function(h){
    const before=state();
    expected=w.solver.previewStatic(h);
    assert.equal(state(),before);
    if(expected)jumps++;
    return step.call(this,h);
  };
  w.solver.solve=function(h,world){
    const v=b.velocity.clone(),omega=b.angularVelocity.clone();
    const result=solve.call(this,h,world);
    const dv=b.velocity.vsub(v),dw=b.angularVelocity.vsub(omega);
    peakV=Math.max(peakV,expected?dv.vsub(expected.dv).length():dv.length());
    peakW=Math.max(peakW,expected?dw.vsub(expected.dw).length():dw.length());
    return result;
  };
  for(let i=0;i<120;i++){
    s.advanceFixed(input);
    if(restart)restart.advanceFixed(input);
    else if(jumps){
      restart=rig(opts);
      restart.importState(JSON.parse(JSON.stringify(s.exportState())));
    }
    assert.equal(s._fault,null);
  }
  assert.ok(jumps>0&&peakV<1e-10&&peakW<1e-10);
  assert.deepEqual(restart.exportState(),s.exportState(),'resume after impact without preview history');
  return {opts,input,jumps,peakV,peakW};
}
report.preview=[
  audit({speed:85},{throttle:1}),
  audit({wall:true,speed:33,yaw:-.035},{brake:.98}),
  audit({wall:true,speed:.65,initialZ:9.7},{throttle:.03})
];

// A counterexample outside the symmetric reference and the matrix gate.
// Braking on split friction after an oblique strike, one side can reverse
// its rolling direction during rapid yaw. Keep the actual deficit visible
// even on later slices with no collision. Do not require a nonzero defect.
function reversal(hz){
  const opts={speed:61.78677955130115,yaw:.11295553454197943,spin:-1,wall:true,split:true,tcs:true,
    wallOffset:.003105206699110568,load:240,damping:11603.675533551723};
  const input={brake:.3022271839901805};
  const s=rig(opts),advance=s._advanceContactSlice;
  const energy=()=>energyTotal(mechanicalEnergy(s,true));
  const initial=energy();
  let freeJ=0,peakYawRadS=0,jumps=0,peakGrip=0;
  s._advanceContactSlice=function(...args){
    const start=this._driveAccounting.excessLongitudinalReturnJ??0;
    advance.apply(this,args);
    if(this.world.contacts.length)jumps++;
    else freeJ+=(this._driveAccounting.excessLongitudinalReturnJ??0)-start;
    peakYawRadS=Math.max(peakYawRadS,Math.abs(this.body.angularVelocity.y));
    for(const w of this.wheelStates)if(w.contact)
      peakGrip=Math.max(peakGrip,Math.hypot(w.longitudinalForceN,w.lateralForceN)/(w.surfaceMu*w.normalLoadN));
    assert.ok(energy()<=initial+1e-6);
  };
  for(let i=0;i<1.25*hz;i++)s._advance(1/hz,input);
  const excessJ=s._driveAccounting.excessLongitudinalReturnJ??0;
  assert.ok(!s._fault&&peakGrip<=1+1e-12&&jumps>0&&freeJ>=0&&freeJ<=excessJ+1e-8);
  return {opts,input,hz,freeJ,excessJ,peakYawRadS,peakGrip};
}
report.reversal=(sweep?[60,120,240]:[120]).map(reversal);
// Same initial conditions, step sizes and complete work ledger before
// the wheel reversal correction. Require at least one order of magnitude
// improvement in this case, independent of the aggregate matrix below.
report.reversalBeforeJ={60:15.56951077382353,120:2.4841086107795602,240:.3562559400558853};
for(const r of report.reversal)
  assert.ok(r.excessJ<.1*report.reversalBeforeJ[r.hz],r.hz+' Hz post-impact reversal');

// A passivity improvement can still make a wheel speed less accurate.
// Hold the *same* pre-fix state at 34/60 s across all integration rates.
if(sweep){
  const file='tests/fixtures/wheel-reversal-60-34.json',bytes=readFileSync(file);
  const sha256=createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha256,'b48c7cfad6c4a019d00117850f146e63f74fa712680f6d0b86084a346ab8a37c');
  const {opts,input}=report.reversal[0];
  const samples=[1,2,4,8,16,32,64,128,256,512].map(subdivisions=>{
    const s=rig(opts);
    s.importState(JSON.parse(bytes));
    const startJ=s._driveAccounting.excessLongitudinalReturnJ??0;
    for(let i=0;i<subdivisions;i++)s._advance(1/(60*subdivisions),input);
    const rearRightRadS=s.wheelStates.find(w=>w.id==='RR').angularVelocityRadS;
    const excessJ=(s._driveAccounting.excessLongitudinalReturnJ??0)-startJ;
    assert.ok(!s._fault&&Number.isFinite(rearRightRadS)&&Number.isFinite(excessJ));
    return {subdivisions,rearRightRadS,excessJ};
  });
  const prior={rearRightRadS:1.4592418509712934,referenceRadS:2.5078688459952057,excessJ:10.7837476008913};
  const reference=samples.at(-1).rearRightRadS;
  const errorRadS=Math.abs(samples[0].rearRightRadS-reference);
  assert.ok(Math.abs(reference-samples.at(-2).rearRightRadS)<.01);
  assert.ok(samples[0].excessJ<prior.excessJ*.1&&errorRadS<2.2);
  report.yawSensitivity={file,sha256,startTick:34,hz:60,prior,samples,errorRadS,
    priorErrorRadS:Math.abs(prior.rearRightRadS-prior.referenceRadS)};
}

const profiles={
  drive:{throttle:1},coast:{},single:{},yaw:{},brake:{brake:1},mixed:{throttle:.5,steer:.75}
};
function run(name,speed,hz){
  const input=profiles[name],s=rig({speed,single:name==='single',yaw:name==='yaw'?.005:0}),b=s.body;
  const energy=()=>energyTotal(mechanicalEnergy(s,true)),initial=energy();
  let peakGainJ=0,peakGrip=0,peakTiltDeg=0,normalNs=0;
  const integrate=b.integrate;
  b.integrate=function(h,...args){
    for(const c of this.world.contacts){
      const shape=c.bi===b?c.si:c.bj===b?c.sj:null;
      if(b.shapes.indexOf(shape)>=4)normalNs+=c.multiplier*h;
    }
    integrate.call(this,h,...args);
    const {x,z}=b.quaternion;
    peakTiltDeg=Math.max(peakTiltDeg,Math.acos(Math.max(-1,1-2*(x*x+z*z)))*180/Math.PI);
    for(const w of s.wheelStates)if(w.contact){
      const use=Math.hypot(w.longitudinalForceN,w.lateralForceN)/(w.surfaceMu*w.normalLoadN);
      peakGrip=Math.max(peakGrip,use);
    }
    if(!input.throttle)peakGainJ=Math.max(peakGainJ,energy()-initial);
  };
  if(!input.throttle){
    // The frozen fixture includes the mechanical screen at every slice.
    // Also check the current run after posting shear work at that slice.
    const advance=s._advanceContactSlice;
    s._advanceContactSlice=function(...args){
      advance.apply(this,args);
      const stored=this._driveAccounting.lateralElasticJ?.reduce((a,b)=>a+b)??0;
      assert.ok(energy()+stored<=initial+1e-6,'passive energy with retained shear');
    };
  }
  for(let i=0;i<1.25*hz;i++){
    s._advance(1/hz,input);
    assert.equal(s._fault,null);
  }
  const a=s._driveAccounting,excessLongJ=a.excessLongitudinalReturnJ??0,excessLatJ=a.excessLateralReturnJ??0;
  assert.ok(peakGainJ<1e-6&&peakGrip<=1+1e-12);
  assert.ok(Math.abs(s.telemetry().energyAccounting.balanceErrorJ)<.02);
  return {name,speed,hz,excessLongJ,excessLatJ,normalNs,peakTiltDeg,peakGrip,peakGainJ};
}

// Symmetric first front-axle strike. The two wheel impulses add to N, and
// the only angular channel is pitch X. The locked normal mobility K is
// different from the pitch response A^-1 after the four spins are freed.
// Eliminate all tyre forces as scalar functions of N and search N directly.
// No production tyre, constraint or carrier response functions in this solve.
function root(lo,hi,residual){
  assert.ok(residual(lo)<=0&&residual(hi)>=0);
  for(let i=0;i<55;i++){
    const x=.5*(lo+hi);
    if(residual(x)>0)hi=x;else lo=x;
  }
  return .5*(lo+hi);
}

function reference(opts){
  const s=rig(opts,true),b=s.body,{hz,drive=0,brake=0}=opts,start=s.simTime;
  const solve=s.world.solver.solve,advance=s._advanceContactSlice;
  let sigmas,found;
  s._advanceContactSlice=function(h,...args){
    if(!found)sigmas=s.wheelStates.map(w=>w.angularVelocityRadS);
    return advance.call(this,h,...args);
  };
  s.world.solver.solve=function(h,world){
    const list=world.contacts.filter(c=>c.bi===b||c.bj===b);
    if(found||!list.length)return solve.call(this,h,world);
    assert.equal(list.length,2);
    const ids=list.map(c=>b.shapes.indexOf(c.bi===b?c.si:c.sj));
    assert.deepEqual(ids.sort(),s._wheelStopIndices.slice(0,2));
    const c=list[0],n=c.ni.scale(c.bi===b?-1:1),r=c.bi===b?c.ri:c.rj;
    const m=b.mass,I=b.inertia.x,J=s.params.wheelInertia,R=s.params.wheelRadius,A=I-4*J;
    const arm=r.cross(n).x,K=1/m+arm**2/I,closing=n.dot(b.velocity)+arm*b.angularVelocity.x;
    const F=b.force.clone(),T=b.torque.clone(),patches=b._wheelStep.patches;
    assert.ok(closing<0&&Math.abs(n.x)<1e-10&&h<=1/960);
    const data=patches.map(p=>{
      const {w,relative,forward}=p,i=s.wheelStates.indexOf(w);
      // Strip actual tangential forces out of the measured external wrench.
      // Keep normal spring loads, gravity and the allocated motor budgets.
      const f=forward.scale(w.longitudinalForceN).vadd(p.right.scale(w.lateralForceN));
      F.vsub(f,F);T.vsub(relative.cross(f),T);
      const a=relative.cross(forward).x,u=forward.dot(b.velocity)+a*b.angularVelocity.x;
      const d=forward.dot(n)/m+a*arm/I,du=forward.dot(n)/m+a*arm/A;
      const cap=w.surfaceMu*w.normalLoadN;
      assert.ok(Math.abs(w.lateralForceN)<1e-5&&w.absPressure===1&&w.tcsFactor===1);
      function tyre(N){
        const sigma=sigmas[i]-arm*N/A,v0=u+du*N;
        const a=.5*h/J,v=Math.abs(sigma)+a*cap*R;
        const limit=(Math.sqrt(v*v+4*a*w.allocatedDrivePowerW)-v)/(2*a);
        const torque=clip(w.requestedDriveTorqueNm,-limit,limit);
        const drag=(w.brakeDemandN+.011*w.normalLoadN)*R;
        return root(-cap,cap,f=>{
          const free=sigma+h*(torque-f*R)/J;
          const tread=R*Math.sign(free)*Math.max(0,Math.abs(free)-h*drag/J);
          const patch=v0+h*(f*patches.length/m+world.gravity.dot(forward));
          const slip=(tread-patch)/Math.max(.75,Math.abs(tread),Math.abs(patch));
          return f-cap*Math.tanh(15*slip)*(1-.22*clip((Math.abs(slip)-.16)/.74,0,1));
        });
      }
      return {i,u,d,du,cap,tyre,patch:p,applied:w.longitudinalForceN};
    });
    const free=closing+h*(n.dot(F)/m+arm*T.x/I);
    const first=-free/K,sum=fn=>data.reduce((a,p)=>a+p.d*fn(p),0);
    const coupled=root(0,2*first+50,N=>free+N*K+h*sum(p=>p.tyre(N)));
    const check=-(free+h*sum(p=>p.applied))/K;
    const result=solve.call(this,h,world);
    const applied=list.reduce((a,c)=>a+h*c.multiplier,0);
    near(applied,check,1e-6,'actual normal impulse');
    const work=applied*(closing+.5*applied*(1/m+arm**2/A));
    assert.ok(work<0&&Math.abs(applied-coupled)<1e-5*coupled);
    let peakForceRatio=0,front;
    for(const {i,u,du,cap,tyre,patch,applied:force} of data){
      near(patch.vlong,u+du*first,1e-9,'post-impact road speed');
      near(patch.spinShift,-arm*first/A,1e-9,'carrier correction');
      near(force,tyre(first),cap*(2**-18+1e-9),'local 18-iteration tyre root');
      const goal=tyre(coupled);
      peakForceRatio=Math.max(peakForceRatio,Math.abs(force-goal)/cap);
      if(!i)front={capacityN:cap,beforeMps:u,postMps:u+du*applied,preSlipForceN:tyre(0),actualN:force,coupledN:goal};
    }
    assert.ok(peakForceRatio<.002);
    found={...opts,firstImpactS:s.simTime-start,sliceS:h,appliedNs:applied,coupledNs:coupled,
      normalWorkJ:work,peakForceRatio,front};
    return result;
  };
  for(let k=0;k<2*hz&&!found;k++)s._advance(1/hz,{throttle:drive,brake});
  assert.ok(found&&s._fault===null);
  return found;
}

report.reference=[];
for(const opts of [{speed:85,drive:1},{speed:85},{speed:25},{speed:25,drive:1},{speed:55,brake:1},
  {speed:35,drive:1,wet:true},{speed:65,spin:-1,initialZ:9.8},{speed:75,spin:1.6,initialZ:9.8},
  {speed:15},{speed:40,load:240},{speed:52,damping:3500}]){
  for(const hz of sweep?[60,120,240]:[120]){
    const row=reference({...opts,hz});
    if(opts.speed===85&&opts.drive)assert.ok(row.front.preSlipForceN>0&&row.front.actualN<0);
    report.reference.push(row);
  }
}

// Unreleased project snapshot, kept as numbers and source hashes rather
// than a second copy of the old solver. JSON normalization ignores EOL.
const file='tests/fixtures/wheel-coupling-2.0.json';
const before=JSON.parse(readFileSync(file,'utf8'));
const digest=createHash('sha256').update(JSON.stringify(before)).digest('hex');
assert.equal(digest,'d3da8e783a58497f50e4aa2c99c948c355d248709b3c11e82390680e6786f632');
assert.deepEqual(profiles,before.inputs.profiles);
const prior=[],current=[];
for(const row of before.rows){
  const [name,speed,hz]=row;
  if(!sweep&&(hz!==120||![25,55,85].includes(speed)))continue;
  const x=run(name,speed,hz);
  assert.deepEqual(Object.keys(x),before.columns);
  assert.equal(x.normalNs>0,row[5]>0,'retain low-speed braking before the step');
  assert.ok(x.excessLongJ<.25&&x.excessLatJ<.25,'scope is this matrix only');
  prior.push(row);current.push(Object.values(x));
}
function summary(rows){
  const mean=k=>rows.reduce((s,r)=>s+r[k],0)/rows.length;
  const max=k=>Math.max(...rows.map(r=>r[k]));
  return {runs:rows.length,stops:rows.filter(r=>r[5]>0).length,meanLongJ:mean(3),meanLatJ:mean(4),
    maxLongJ:max(3),maxLatJ:max(4),peakGrip:max(7),maxPassiveGainJ:max(8)};
}
const baseline=summary(prior),candidate=summary(current);
assert.equal(current.length,sweep?162:18);
assert.ok(candidate.meanLongJ<.01*baseline.meanLongJ&&candidate.meanLatJ<.01*baseline.meanLatJ);
const tiltChanges=current.filter((r,i)=>(r[6]>=150)!==(prior[i][6]>=150)).map(r=>r.slice(0,3));
report.matrix={file,canonicalSHA256:digest,baseline,candidate,tiltChanges,columns:before.columns,rows:current};
report.scope='Reference solves the first symmetric stop and implicit tyre law together at fixed spring loads with TCS and ABS disabled. Matrix runs use ABS and no TCS for 1.25 s. Tilt changes mark sides of a 150 degree peak threshold during that window. Neither the final posture nor subsequent motion is inferred.';
const dir='qa/release-'+REPORT_VERSION;mkdirSync(dir,{recursive:true});
writeFileSync(dir+'/wheel-coupling'+(sweep?'-sweep':'')+'.json',JSON.stringify(report)+'\n');
console.log('PASS wheel impact coupling',candidate,tiltChanges);
