// Isolate relaxation in the real contact solver before looking at complete
// 120 Hz drives. Only the reference probe below bypasses controllers.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {RoadsterSim,PHYSICS_HZ} from '../dist/physics.js';
import {CONTACT_REFINEMENT_HZ} from '../dist/contact-step-schedule.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {worldBox,vehiclePenetrations,mechanicalEnergy,energyTotal} from './contact-geometry-oracle-3.16.mjs';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';

const base=CONTACT_REFINEMENT_HZ;
const near=(a,b,tolerance,message)=>assert.ok(Math.abs(a-b)<tolerance,[message,a,b].join(' '));
const sum=(a,b)=>a+b;
const spread=v=>Math.max(...v)-Math.min(...v);

// Four equal corner springs. For a pure normal impact the regularizer's
// small-h limit is M x'' + 4 k tau (1+e) x' + 4 k x = 0 until the contact
// force reaches zero again. e is Cannon's parameter on linear velocity,
// not the emergent separation speed ratio. No wheel inertia in this probe.
function solution(mass,k,tau,e,speed){
  const half=2*k*tau*(1+e)/mass;
  const span=Math.sqrt(half**2-4*k/mass);
  assert.ok(span>0,'Overdamped fixture');
  const a=-half+span,b=-half-span;
  const t=Math.log(b/a)/(a-b);
  return {peakMm:1000*speed*(Math.exp(a*t)-Math.exp(b*t))/(a-b),
    releaseS:2*t,rebound:(b*Math.exp(2*b*t)-a*Math.exp(2*a*t))/(a-b)};
}

// A single central chassis box against a large stationary slab. Retain the
// stock locked mass/inertia and solver. No wheels, gravity, drag or controls.
// The same 10 pm overlap initializes all four points at every sample rate.
function block(hz,lateral,legacy){
  const s=new RoadsterSim(),b=s.body,w=s.world,m=w.defaultContactMaterial;
  for(const other of [...w.bodies])if(other!==b&&other.userData?.id!=='ground')w.removeBody(other);
  for(const key of ['shapes','shapeOffsets','shapeOrientations'])b[key].length=1;
  b.updateBoundingRadius();
  const speed=5,h=1/hz;
  b.position.set(0,b.shapes[0].halfExtents.y-1e-11,0);
  b.velocity.set(lateral,-speed,0);b.aabbNeedsUpdate=true;
  w.frictionGravity=w.gravity.clone();w.gravity.setZero();
  const solve=w.solver.solve;
  let normalNs=0,peakMm=0,first=null;
  w.solver.solve=function(dt,world){
    if(world.contacts.length){
      if(legacy){
        for(const c of world.contacts)c.setSpookParams(m.contactEquationStiffness,m.contactEquationRelaxation,dt);
        for(const c of world.frictionEquations)c.setSpookParams(m.frictionEquationStiffness,m.frictionEquationRelaxation,dt);
      }
      const [n]=world.contacts,[t]=world.frictionEquations;
      first??={normalS:n.b/n.a,tangentS:t.b/t.a,restitution:n.restitution};
      const time=legacy?h:Math.max(h,1/base);
      near(n.b/n.a,m.contactEquationRelaxation*time,1e-12,'normal time');
      near(t.b/t.a,m.frictionEquationRelaxation*time,1e-12,'tangent time');
      near(n.eps*dt/n.a,1/m.contactEquationStiffness,1e-16,'normal compliance');
      near(t.eps*dt/t.a,1/m.frictionEquationStiffness,1e-16,'tangent compliance');
    }
    const result=solve.call(this,dt,world);
    normalNs+=world.contacts.map(c=>c.multiplier*dt).reduce(sum,0);
    return result;
  };
  for(let i=0;i<hz*.5;i++){
    w.step(h);
    if(first&&!w.contacts.length)break;
    peakMm=Math.max(peakMm,1000*(b.shapes[0].halfExtents.y-b.position.y));
  }
  assert.ok(first&&normalNs>0&&!w.contacts.length);
  near(normalNs,b.mass*(speed+b.velocity.y),1e-6,'normal impulse');
  assert.ok(b.velocity.y>0&&b.velocity.y<speed);
  assert.ok(b.mass*Math.abs(lateral-b.velocity.x)<=m.friction*normalNs+1e-5);
  // The unrefined 120 Hz control row deliberately bypasses refinement. The
  // coarse fixed-iteration solver has a small order bias, reported below.
  if(!lateral&&hz>=base)near(b.angularVelocity.length(),0,1e-8,'symmetric contact');
  return {hz,first,peakMm,angularLeakRadS:b.angularVelocity.length(),rebound:b.velocity.y/speed,tangentMps:b.velocity.x,normalNs,
    limit:solution(b.mass,m.contactEquationStiffness,m.contactEquationRelaxation/base,first.restitution,speed)};
}

function isolation(){
  const rates=[base/8,base,base*2,base*4,base*8,base*16];
  const series=legacy=>rates.map(hz=>{
    const a=block(hz,0,legacy),slide=block(hz,10,legacy);
    return {...a,tangentMps:slide.tangentMps};
  });
  const prior=series(true),current=series(false),fine=current.at(-1);
  assert.deepEqual(current.slice(0,2),prior.slice(0,2),'Ordinary/coarse contact law retained');
  near(fine.peakMm,fine.limit.peakMm,.03,'fine contact depth');
  near(fine.rebound,fine.limit.rebound,.002,'fine separation speed ratio');
  for(const key of ['peakMm','rebound','tangentMps']){
    const range=data=>spread(data.slice(1).map(r=>r[key]));
    assert.ok(range(current)<.3*range(prior),key+' sensitivity at the hard-contact rate and above');
  }
  return {initialNormalMps:5,initialTangentMps:10,limit:fine.limit,
    rows:rates.map((hz,i)=>({hz,priorRebound:prior[i].rebound,rebound:current[i].rebound,
      priorPeakMm:prior[i].peakMm,peakMm:current[i].peakMm,
      priorTangentMps:prior[i].tangentMps,tangentMps:current[i].tangentMps,
      angularLeakRadS:current[i].angularLeakRadS}))};
}


function track(single){
  const s=new RoadsterSim({regenForce:0});
  for(const body of [...s.world.bodies])if(body!==s.body&&body.userData?.id!=='ground')s.world.removeBody(body);
  s.geometry=s.geometry.filter(g=>g.id==='ground');s.reset('free');s.setAirStabilization(false);
  s._addBox('fixture-step','step',single?[.6,.1,.8]:[12,.1,60],single?[-.89,.05,.4]:[0,.05,30]);
  return s;
}

// Same 90 km/h, 10 cm impact as wheel-stop-impact-2.0. Here also measure
// whether the two approaching wheels enter the same solve. The event log
// timestamps locate solver slices, not the continuous time of impact.
function pass(hz,yawMrad,phaseMm,single=false){
  const s=track(single),b=s.body;
  b.position.set(0,.62,-12+phaseMm/1000);
  for(let i=0;i<180;i++)s.advanceFixed({brake:1});
  if(yawMrad)b.quaternion.setFromEuler(0,yawMrad/1000,0,'YXZ');
  b.velocity.set(0,0,25);
  for(const w of s.wheelStates)w.angularVelocityRadS=25/s.params.wheelRadius;
  const boxes=s.geometry.map(worldBox),start=s.simTime,tick=s._stepCount;
  const energy=()=>energyTotal(mechanicalEnergy(s,true)),initial=energy();
  const dt=1/hz,publicRate=hz===PHYSICS_HZ,slicesByHz={},first=[],J=[0,0,0,0];
  let peakTiltDeg=0,maxGainJ=0,peakWheelMm=0,peakHullMm=0,peakN=0,compressionTicks=0,restored;
  const step=s.world.step;
  s.world.step=function(h){
    step.call(this,h);
    slicesByHz[1/h]=(slicesByHz[1/h]??0)+1;
    const {x,z}=b.quaternion;
    peakTiltDeg=Math.max(peakTiltDeg,Math.acos(Math.max(-1,1-2*(x*x+z*z)))*180/Math.PI);
    maxGainJ=Math.max(maxGainJ,energy()-initial);
    for(const p of vehiclePenetrations(s,boxes,true)){
      if(p.vehicleShape>=4)peakWheelMm=Math.max(peakWheelMm,1000*p.penetrationM);
      else peakHullMm=Math.max(peakHullMm,1000*p.penetrationM);
    }
  };
  for(let i=0;i<3*hz;i++){
    if(publicRate)s.advanceFixed({});else s._advance(dt,{});
    assert.equal(s._fault,null);assert.equal(s._stepCount,tick+i+1);
    const {reason,completedSubsteps,substeps,substepDtS,contactLedger:l}=s._integration;
    assert.equal(completedSubsteps,substeps);
    assert.ok(substeps<=4*Math.max(1,Math.ceil(dt*base)));
    near(substeps*substepDtS,dt,1e-15,'caller dt');
    if(reason==='fast-suspension-compression')compressionTicks++;
    if(restored)restored.advanceFixed({});
    if(!l)continue;
    peakN=Math.max(peakN,l.peakNormalForceN);
    if(i<.7*hz){
      for(const p of l.pairs)if(p.vehicleShape>=4)J[p.vehicleShape-4]+=p.normalImpulseNs;
      for(const e of l.events)if(e.vehicleShape>=4&&e.impulseNs>0)first[e.vehicleShape-4]??=e.timeS;
    }
    if(publicRate&&!restored&&l.wheelStopEquations>0){
      restored=track(single);
      restored.importState(JSON.parse(JSON.stringify(s.exportState())));
    }
  }
  if(publicRate){
    assert.ok(restored);
    assert.deepEqual(restored.exportState(),s.exportState(),'same-build restart after wheel stop');
  }
  near(s.simTime-start,3,1e-9,'duration');
  assert.ok(maxGainJ<1e-6&&peakN>0&&J.reduce(sum,0)>0,'passive impact');
  if(!single)assert.ok(Number.isFinite(first[0])&&Number.isFinite(first[1]));
  return {hz,yawMrad,phaseMm,single,slicesByHz,compressionTicks,peakTiltDeg,peakWheelMm,peakHullMm,peakN,maxGainJ,
    positionM:b.position.toArray(),velocityMps:b.velocity.toArray(),
    firstFrontGapUs:single?null:(first[1]-first[0])*1e6,wheelImpulseNs:J};
}

const sweep=process.argv.includes('--sweep'),calibration=isolation(),runs=[];
for(const hz of sweep?[PHYSICS_HZ,base,2*base]:[PHYSICS_HZ]){
  for(const yawMrad of [0,.25,5])for(const phaseMm of [-10,-5,0,5,10]){
    const run=pass(hz,yawMrad,phaseMm);
    if(!yawMrad)assert.ok(run.peakTiltDeg<60&&run.compressionTicks>0&&run.peakWheelMm<3);
    runs.push(run);
  }
  const side=pass(hz,0,0,true);
  assert.ok(side.peakTiltDeg>150);runs.push(side);
}
// No requirement that a marginally oblique pair tips the same way at
// different sample phases. Preserve all five angles, impulse totals and time gaps.
const dir='qa/release-'+REPORT_VERSION;mkdirSync(dir,{recursive:true});
writeFileSync(dir+'/contact-time'+(sweep?'-sweep':'')+'.json',JSON.stringify({
  modelBuildId:MODEL_BUILD_ID,sweep,calibration,runs,
  scope:'5 m/s block probe without gravity, then 25 m/s passive drives over a 0.10 m step. Peak tilt over 3 s is unsigned. Wheel and shell penetrations are upper bounds. Wheel normal impulses are for the first 0.7 s in FR, FL, RR, RL order. Front gap is FL minus FR solver timestamps, not measured time of impact. The phase set samples the sensitivity of a deterministic calculation, not a probability distribution.'
},null,2)+'\n');
console.log('PASS contact time and phase sensitivity',runs.length,'runs');
