import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {LANES} from '../dist/traffic-path.js';
import {Body,Vec3,Box} from '../dist/vendor/cannon-es.js';
import {ExperimentRecorder,ExperimentPlayback,executeExperiment} from '../dist/experiment-records.js';
import {matchesRestoredSnapshot} from '../dist/experiment-restore.js';

const sweep=process.argv.includes('--sweep'),dt=1/120;

// Check static clearance in the actual collider world, with a proxy larger
// than the shuttle. Sampling every 0.5 m is not a continuous sweep.
{
  const sim=new RoadsterSim(),b=new Body({mass:1000,collisionFilterGroup:6,collisionFilterMask:7});
  b.addShape(new Box(new Vec3(1.16,1.23,2.94)));
  sim.world.addBody(b);
  let samples=0;
  for(const lane of LANES){
    for(let u=0;u<lane.length;u+=sweep?.5:2){
      const p=lane.sample(u),q=lane.project(p.x,p.z);
      assert.ok(q.distance<1e-8&&Math.min(lane.forward(u,q.s),lane.forward(q.s,u))<1e-8);
      b.position.set(p.x+1.77*p.fx,lane.y+1.3,p.z+1.77*p.fz);
      b.quaternion.setFromEuler(0,Math.atan2(p.fx,p.fz),0);
      b.updateAABB();
      const others=sim.world.broadphase.aabbQuery(sim.world,b.aabb,[]).filter(m=>m!==b&&m!==sim.body);
      const contacts=[];
      sim.world.narrowphase.getContacts(others.map(()=>b),others,sim.world,contacts,[],[],[]);
      assert.equal(contacts.length,0,[lane.name,lane.direction,u].join(' '));
      samples++;
    }
  }
  console.log('PASS 4 signed lanes, projection and shuttle clearance at',samples,'poses');
}
const scene=()=>{
  const sim=new RoadsterSim();
  sim.reset('traffic');
  assert.equal(sim._traffic.cars.length,18);
  assert.equal(sim.body.position.x,-202.55);
  return sim;
};
{
  const sim=scene(),initial=sim.exportState();
  const count=sim.world.bodies.length;
  assert.equal(sim.trafficTransforms().filter(c=>c.kind==='shuttle').length,3);
  for(const mutate of [
    s=>s.traffic.cars.pop(),s=>s.traffic.cars[3].velocity[0]=NaN,
    s=>s.traffic.cars[2].id='invalid',s=>s.traffic.cars[5].quaternion=[1,1,1,1],
    s=>s.traffic.cars[2].steer=3,s=>s.traffic.cars[1].signal='unknown',s=>delete s.traffic
  ]){
    const altered=structuredClone(initial);mutate(altered);
    assert.throws(()=>sim.importState(altered));
    assert.ok(matchesRestoredSnapshot(sim,initial));
  }
  sim.reset('city');
  const empty=sim.exportState();
  assert.equal(sim.world.bodies.length,count-18);
  assert.ok(!Object.hasOwn(empty,'traffic')&&!sim._traffic);
  assert.equal(sim.body.collisionFilterMask,1);
  for(let i=0;i<3;i++){
    sim.importState(initial);
    assert.equal(sim.world.bodies.length,count);
    assert.ok(matchesRestoredSnapshot(sim,initial));
    sim.importState(empty);
    assert.ok(matchesRestoredSnapshot(sim,empty));
  }
  console.log('PASS atomic validation, plain-city interchange, body count and masks');
}
if(sweep){
  // Park in the median so that all 18 bodies can circulate freely.
  const sim=scene();sim.body.position.x=-200;
  const cars=sim._traffic.cars,travel=cars.map(()=>0);
  let crossTrack=0,nearest=Infinity;
  for(let step=0;step<240*120;step++){
    sim._advance(dt,{brake:1});
    assert.ok(!sim._fault);assert.equal(sim.world.contacts.length,0);
    for(const [i,car] of cars.entries()){
      crossTrack=Math.max(crossTrack,car.reading.distance);
      travel[i]+=car.reading.speed*dt;
      for(let k=0;k<i;k++)nearest=Math.min(nearest,car.body.position.distanceTo(cars[k].body.position));
    }
  }
  assert.ok(crossTrack<.35&&nearest>4.5&&!cars.some(c=>c.stopped));
  cars.forEach((car,i)=>assert.ok(travel[i]>2*car.lane.length));
  console.log('PASS 240 s free circulation',{rearAxleMaxErrorM:crossTrack,minCentreDistanceM:nearest,
    shortestM:Math.min(...travel),longestM:Math.max(...travel)});
}
for(const across of [false,true]){
  const sim=scene();
  sim.body.position.set(across?-200:-202.55,.605,across?-267:-265);
  if(across)sim.body.quaternion.setFromEuler(0,Math.PI/2,0);
  const leader=sim._traffic.cars[0];
  for(let k=0;k<120*(sweep?56:12);k++){
    sim._advance(dt,{brake:1});
    assert.ok(!sim._fault);assert.equal(sim.world.contacts.length,0);
  }
  assert.ok(Math.abs(leader.reading.speed)<.04&&leader.brake>.9);
  assert.ok(leader.body.position.z<-271.45&&!leader.stopped);
  if(!across)assert.ok(Math.abs(leader.body.position.z+271.6)<.12);
  console.log('PASS yield to '+(across?'crosswise':'parked')+' Roadster',leader.body.position.z);
}

// Independent velocity jumps around the constraint solver. Integrator,
// gravity, tyre forces and drag act outside this measurement.
function observeSolver(sim){
  const solver=sim.world.solver,solve=solver.solve;
  const result={momentumResidualNs:0,kineticDeltaJ:0,externalWorkJ:0,solves:0,mixed:0};
  const kinetic=b=>{
    const w=b.quaternion.conjugate().vmult(b.angularVelocity),i=b.inertia;
    return .5*(b.mass*b.velocity.lengthSquared()+i.x*w.x**2+i.y*w.y**2+i.z*w.z**2);
  };
  solver.solve=function(dt,world){
    if(!world.contacts.length)return solve.call(this,dt,world);
    const pair=new Set(world.contacts.flatMap(c=>[c.bi,c.bj]).filter(b=>b.mass));
    if(!pair.has(sim.body)||pair.size<2)return solve.call(this,dt,world);
    assert.equal(pair.size,2);
    const sum=()=>[...pair].reduce((p,b)=>p.vadd(b.velocity.scale(b.mass)),new Vec3());
    const before=sum(),e0=[...pair].reduce((k,b)=>k+kinetic(b),0);
    const saved=new Map([...pair].map(b=>[b,[b.velocity.clone(),b.angularVelocity.clone()]]));
    const value=solve.call(this,dt,world);
    // A wheel stop or the lower body of the other vehicle can strike the
    // road in the same slice. Account for those external impulses explicitly.
    let externalWorkJ=0,mixed=false;
    for(const c of [...world.contacts,...world.frictionEquations]){
      if(c.bi.mass&&c.bj.mass)continue;
      const b=c.bi.mass?c.bi:c.bj;
      if(!pair.has(b))continue;
      const jac=b===c.bi?c.jacobianElementA:c.jacobianElementB;
      const [v,w]=saved.get(b),impulse=dt*c.multiplier;
      before.vadd(jac.spatial.scale(impulse),before);
      externalWorkJ+=impulse*.5*(jac.spatial.dot(v.vadd(b.velocity))+jac.rotational.dot(w.vadd(b.angularVelocity)));
      mixed=true;
    }
    result.mixed+=Number(mixed);
    result.momentumResidualNs=Math.max(result.momentumResidualNs,sum().distanceTo(before));
    result.externalWorkJ+=externalWorkJ;
    result.kineticDeltaJ+=[...pair].reduce((k,b)=>k+kinetic(b),0)-e0;
    result.solves++;
    return value;
  };
  return result;
}
async function encounter(speed,shift=0,rear=false,record=false){
  const sim=scene(),meter=observeSolver(sim);
  sim.body.position.set(rear?-202.55:-197.45,.605,(rear?-327:-270)-shift);
  sim.body.previousPosition.copy(sim.body.position);sim.body.velocity.set(0,0,speed);
  const recorder=record?new ExperimentRecorder({getSim:()=>sim}):null;
  recorder?.start({name:rear?'rear':'approach'});
  let first=null,copy=null,penetrationM=0,maxSlices=1,impulseNs=0,pairWorkJ=0,closingMps=0;
  for(let k=0;k<6*120;k++){
    const input={brake:record&&k>150?1:0};
    recorder?.beforeStep(input);
    sim._advance(dt,input);
    if(record)recorder.afterStep(sim.telemetry(),sim._lastInput,dt);
    if(copy)copy._advance(dt,input);
    assert.ok(!sim._fault);
    const {contactLedger:ledger,substeps}=sim._integration;
    for(const pair of ledger?.dynamicPairs??[]){
      if(first===null){
        first=k;
        if(record){
          copy=new RoadsterSim();copy.importState(sim.exportState());
          // Tiny differences in world inertia act on the next impulse and
          // grow into distinct trajectories. Check before the first retry.
          assert.deepEqual(copy.body.invInertiaWorld.elements,sim.body.invInertiaWorld.elements);
          assert.deepEqual(copy._traffic.cars[0].body.invInertiaWorld.elements,
            sim._traffic.cars[0].body.invInertiaWorld.elements);
        }
      }
      assert.equal(pair.objectId,rear?'service-0-0':'service-1-0');
      assert.ok(Math.abs(ledger.workResidualJ)<1e-5);
      maxSlices=Math.max(maxSlices,substeps);
      penetrationM=Math.max(penetrationM,pair.maxPenetrationM);
      closingMps=Math.max(closingMps,pair.closingMps);
      impulseNs+=pair.normalImpulseNs;
      pairWorkJ+=pair.normalWorkJ+pair.frictionWorkJ;
    }
    if(first!==null&&k>=first+(record?156:5))break;
  }
  assert.ok(meter.solves>0&&meter.momentumResidualNs<1e-7);
  assert.ok(Math.abs(pairWorkJ+meter.externalWorkJ-meter.kineticDeltaJ)<1e-5&&pairWorkJ<0);
  assert.ok(impulseNs>5000&&penetrationM<.014&&maxSlices>=8);
  if(record){
    assert.ok(matchesRestoredSnapshot(copy,sim.exportState()));
    assert.equal(sim.telemetry().traffic.stopped,1);
    assert.ok(sim.trafficTransforms().some(c=>c.signal==='hazard'));
    const saved=recorder.finish(),run=rec=>executeExperiment(rec,{createSim:()=>new RoadsterSim()});
    const replay=await run(saved);
    assert.equal(replay.reproduction.status,'matched');
    if(rear){
      const altered=structuredClone(saved);
      // The player is byte-identical. Only a remote vehicle changed.
      altered.finalSnapshot.physical.traffic.cars[17].position[0]+=.001;
      await assert.rejects(run(altered),/标签/);
      // Separately perturb an otherwise valid playback endpoint. This checks
      // the numeric verdict even when stored-file integrity checks pass.
      const target=new RoadsterSim(),player=new ExperimentPlayback(saved,{sim:target});
      while(!player.finished)player.afterStep(target.advanceFixed(player.nextInput()));
      target._traffic.cars[17].body.position.x+=.001;
      const changed=player.reproduction();
      assert.equal(changed.status,'diverged');
      assert.equal(changed.firstDivergence.channel,'traffic.cars.17.position.0');
    }
    console.log('PASS collision, continuation and replay',{rear,speed,first,closingMps,penetrationM,
      maxSlices,impulseNs,pairWorkJ,...meter});
  }
  return {impulseNs,penetrationM,closingMps,maxSlices};
}
await encounter(25,0,true,true);
await encounter(21,0,false,true);
await encounter(58,0,false,true);
if(sweep)for(const speed of [10,21,58,92]){
  const rows=[];
  for(const shift of [0,.015,.034,.049,.061])rows.push(await encounter(speed,shift));
  const impulses=rows.map(r=>r.impulseNs);
  const spread=1-Math.min(...impulses)/Math.max(...impulses);
  console.log('PASS five starting phases',{speed,spread,maxPenetrationM:Math.max(...rows.map(r=>r.penetrationM))});
  assert.ok(spread<.025);
}
