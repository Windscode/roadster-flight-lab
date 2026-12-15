import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {RoadsterSim} from '../dist/physics.js';
import {buildDesign,STOCK} from '../dist/design-study.js';
import {frontWheelSteer,rearWingPose} from '../dist/vehicle-models.js';
import {createRoadster,VEHICLE_GEOMETRY as spec} from '../dist/vehicle.js';
import {createLinkage,ROD_LENGTH,ROCKER_RADIUS} from '../dist/roadster-linkage.js';
import {readLift,createThrustStudy} from '../dist/roadster-thrust.js';
import {meshQuery,capsulePair,wheelGap,trayGap} from '../dist/roadster-proximity.js';
import {scanMotion,createClearanceProbe,STATIC_PAIRS,MOVING_PAIRS} from '../dist/roadster-clearance.js';

const vector=a=>new T.Vector3(...a);
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b);
const distance=(a,b)=>vector(a).distanceTo(vector(b));
const witness=r=>close(distance(r.a,r.b),Math.abs(r.gapM));
const checkRod=(r,p)=>{
  const out=new T.Vector3(),point=vector(p),axis=new T.Line3(vector(r.a),vector(r.b));
  axis.closestPointToPoint(point,true,out);
  close(point.distanceTo(out),r.radius);
};

// Synthetic cases distinguish a triangle query from a vertex test. The
// first rod pierces the face well away from any mesh edge. The next is
// parallel to the face, both endpoints outside its projection.
const shell={points:[0,0,0,2,0,0,0,2,0],faces:[0,1,2]};
const mesh=meshQuery(shell);
for(const [a,b,radius,want] of [
  [[.5,.5,-1],[.5,.5,1],.02,-.02],
  [[-1,.5,.2],[2,.5,.2],.03,.17],
  [[.25,.25,.1],[.25,.25,1],.01,.09],
  [[1.2,1.2,0],[1.2,1.2,0],.01,Math.sqrt(.08)-.01],
  [[-1,-1,-1],[-1,-1,1],.1,Math.SQRT2-.1]
]){
  const r=mesh({a,b,radius});
  close(r.gapM,want);witness(r);
}
const rod={a:[0,0,0],b:[0,1,0],radius:.016};
for(const [a,b,d] of [
  [[0,-1,0],[0,.5,0],0],[[.1,-1,0],[.1,.5,0],.1],
  [[-.4,.3,.01],[.3,.3,.01],.01],[[.2,1.3,0],[.8,1.3,0],Math.hypot(.2,.3)]
]){
  const other={a,b,radius:.013};
  for(const r of [capsulePair(rod,other),capsulePair(other,rod)]){
    close(r.gapM,d-.029);witness(r);
  }
}
const cylinder={halfWidth:.1,radius:.4};
for(const [sample,want] of [
  [[0,0,0],-.1],[[.03,0,.38],-.02],[[.19,0,.52],.15],[[.1,0,.4],0]
]){
  const r=wheelGap(sample,[0,0,0],0,cylinder);
  close(r.gapM,want);witness(r);
}
close(trayGap([.45,1.42],-.297).gapM,-.05);
close(trayGap([.6,1.42],-.297).gapM,.10);

// Cross-check the hierarchy against independent closest-point queries.
// The distance from a segment point to each convex triangle is convex in
// the segment parameter, so ternary search is useful as a slow oracle.
let seed=264;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)*2-1;
const randomPoint=()=>[random(),random(),random()];
const triangles=Array.from({length:29},()=>new T.Triangle(...[1,2,3].map(()=>vector(randomPoint()))));
const points=triangles.flatMap(t=>[...t.a.toArray(),...t.b.toArray(),...t.c.toArray()]);
const query=meshQuery({points,faces:Array.from({length:points.length/3},(_,i)=>i)});
for(let j=0;j<24;j++){
  const a=randomPoint(),b=randomPoint(),v=new T.Line3(vector(a),vector(b));
  const radius=.016,got=query({a,b,radius});
  const best=Math.min(...triangles.map(tri=>{
    const u=new T.Vector3(),q=new T.Vector3();
    const gap=t=>{v.at(t,u);tri.closestPointToPoint(u,q);return u.distanceTo(q);};
    let s=0,t=1;
    for(let i=0;i<60;i++){
      const l=(2*s+t)/3,r=(s+2*t)/3;
      if(gap(l)<gap(r))t=r;else s=l;
    }
    return gap((s+t)*.5)-radius;
  }));
  close(got.gapM,best,1e-8);witness(got);
}

const sim=d=>new RoadsterSim(buildDesign({...STOCK,...d}).params,{world:'windlab'}).telemetry();
const car=createRoadster({inspection:true,quality:'ultra'});
car.setCutaway(true);car.setAssemblyView(true);
const scene=new T.Scene(),study=createThrustStudy(scene);
const summary={};
function scan(state){
  car.update(state,0);car.group.updateMatrixWorld(true);
  const ports=car.propulsion.jets.map(outlet=>readLift(outlet,car.chamber.roof.position.y));
  const generator=scanMotion({ports,spec}),initial=JSON.stringify(state);
  let progress=0,step;
  while(!(step=generator.next()).done){
    assert.ok(step.value.done>progress);progress=step.value.done;
  }
  assert.equal(progress,1);assert.equal(initial,JSON.stringify(state));
  const report=step.value;
  assert.equal(report.rows.length,4*(MOVING_PAIRS.length+STATIC_PAIRS.length));
  assert.equal(report.rows.length,52);
  assert.equal(report.lengths.length,18);assert.equal(report.steering.length,15);
  assert.equal(report.steering[0],-spec.maxSteer);assert.equal(report.steering.at(-1),spec.maxSteer);
  const probes=Object.fromEntries(ports.map(p=>[p.id,createClearanceProbe(p,spec)]));
  for(const row of report.rows){
    const {best:b,id,key}=row;
    assert.equal(b.id,id);assert.equal(b.key,key);witness(b);
    assert.ok(b.lengthM>=spec.suspensionMinimum&&b.lengthM<=spec.suspensionMaximum);
    assert.ok(Math.abs(b.steerRad)<=spec.maxSteer);
    close(b.lengthM*1000,Math.round(b.lengthM*1000));
    close(b.steerRad/.005,Math.round(b.steerRad/.005));
    if(row.fixed)assert.equal(row.grid,undefined);
    else{
      assert.equal(row.grid.length,id[0]==='F'?270:18);
      close(row.coarse,Math.min(row.reference,...row.grid));
      assert.ok(b.gapM<=row.coarse+1e-10);
    }
    if(b.gapM<=0&&!row.fixed){
      const {axis,step,bands}=row.slice;
      assert.ok(bands.some(bin=>bin.first[axis]<=b[axis]&&b[axis]<=bin.last[axis]));
      for(const {before,first,last,after} of bands){
        assert.ok(first.gapM<=0&&last.gapM<=0);
        if(before){assert.ok(before.gapM>0);close(first[axis]-before[axis],step);}
        if(after){assert.ok(after.gapM>0);close(after[axis]-last[axis],step);}
      }
    }else assert.equal(row.slice,undefined);
    const probe=probes[id],replay=probe.pose(b.lengthM,b.steerRad);
    // Creating another pose cannot mutate the retained sample closure.
    close(probe.pose(.287,0)(key).gapM,row.reference);
    close(replay(key).gapM,b.gapM);
    const wheelStates=car.wheels.map(w=>({id:w.id,suspensionLength:b.lengthM,rotation:0,
      steer:w.z>0?frontWheelSteer(b.steerRad,spec.wheelTrackHalf*w.side):0}));
    car.update({...state,wheelStates},0);car.group.updateMatrixWorld(true);
    const index=car.wheels.findIndex(w=>w.id===id);
    const wheel=car.wheels[index].assembly,links=car.suspensions[index];
    close(wheel.position.distanceTo(vector(b.centre)),0);
    close(wheel.rotation.y,b.wheelAngleRad);
    // Match the witness capsule centre lines to actual posed mesh ends,
    // including mirrored wheels and both pieces of each wishbone.
    for(const [axis,point] of [[b.source,b.a],[b.target,b.b]]){
      if(!axis)continue;
      checkRod(axis,point);
      if(axis.id==='rail')continue;
      const mesh=links.hardware[axis.index];
      assert.equal(mesh.userData.linkId,axis.id);
      close(new T.Vector3(0,-.5,0).applyMatrix4(mesh.matrixWorld).distanceTo(vector(axis.a)),0);
      close(new T.Vector3(0,.5,0).applyMatrix4(mesh.matrixWorld).distanceTo(vector(axis.b)),0);
    }
    if(key==='wheel'){
      const local=point=>vector(point).applyMatrix4(wheel.matrixWorld.clone().invert());
      const q=local(b.a),s=local(b.b);
      const d=p=>{
        const x=Math.abs(p.x)-spec.frontTyreWidth*.5,y=Math.hypot(p.y,p.z)-spec.tyreRadius;
        return x>0&&y>0?Math.hypot(x,y):Math.max(x,y);
      };
      close(d(q),b.gapM);close(d(s),0);
      assert.equal(study.update(car).wheel.includes(id),b.gapM<=0);
    }
    if(key==='tray'){
      close(b.a[1],car.chamber.roof.position.y);close(b.b[1],b.a[1]);
      assert.equal(study.update(car).tray.includes(id),b.gapM<=0);
    }
  }
  return report;
}

for(const quality of ['balanced','high','ultra']){
  car.setQuality(quality);
  const stock=scan(sim({}));
  const first=stock.rows[0];
  assert.equal(first.key,'upper-aft/pushrod');
  assert.ok(first.best.gapM>.003&&first.best.gapM<.004);
  assert.ok(stock.rows.every(r=>r.best.gapM>0));
  const rod=stock.rows.find(r=>r.id==='FL'&&r.key==='pushrod');
  assert.ok(rod.best.gapM>.005&&rod.best.gapM<.008);
  const trial=scan(sim({liftArmZ:1.07}));
  const wheel=trial.rows.find(r=>r.id==='FR'&&r.key==='wheel');
  assert.equal(trial.rows.filter(r=>r.best.gapM<0).length,6);
  assert.ok(wheel.reference>.08&&wheel.best.gapM<-.008);
  assert.ok(wheel.grid.every((v,i)=>i%15!==0&&i%15!==14||v>0));
  assert.equal(wheel.slice.axis,'steerRad');
  assert.ok(wheel.slice.bands.every(r=>r.before&&r.after&&r.last.steerRad<0));
  const left=trial.rows.find(r=>r.id==='FL'&&r.key==='wheel');
  close(left.best.gapM,wheel.best.gapM,4e-5);
  close(left.best.steerRad,-wheel.best.steerRad,.006);
  summary[quality]={minimumM:first.best.gapM,trialWheelM:wheel.best.gapM,trialRefM:wheel.reference};
  if(quality==='ultra'){
    close(wheel.best.lengthM,.366);close(wheel.best.steerRad,-.34);
    assert.ok(wheel.coarse-wheel.best.gapM>.0001);
    // Straight-ahead and both full-lock poses are clear for the whole
    // 1 mm travel grid. A check of the extreme poses alone misses this.
    const port=readLift(car.propulsion.jets.find(o=>o.name==='lift-FR'),car.chamber.roof.position.y);
    // Independent minimum over the complete 197 x 171 discrete domain.
    // For each point the worst cylinder distance is attained at the wheel
    // centre nearest in Y. The other local coordinates do not depend on Y.
    let exhaustive=Infinity;
    for(let j=-98;j<=98;j++){
      const a=frontWheelSteer(j*.005,-spec.wheelTrackHalf),c=Math.cos(a),s=Math.sin(a);
      for(let i=0;i<port.samples.length;i+=3){
        const x=port.samples[i]+spec.wheelTrackHalf,z=port.samples[i+2]-spec.wheelbaseHalf;
        const lateral=Math.abs(c*x-s*z)-port.tyre.halfWidth;
        if(lateral>=exhaustive)continue;
        const y=spec.suspensionMountY-port.samples[i+1];
        const length=Math.max(.24,Math.min(.41,Math.round(y*1000)/1000));
        const radial=Math.hypot(length-y,s*x+c*z)-port.tyre.radius;
        // Inside the wheel the signed distance is the larger component.
        if(radial<=0&&lateral<=0)exhaustive=Math.min(exhaustive,Math.max(radial,lateral));
      }
    }
    close(wheel.best.gapM,exhaustive,1e-10);
    for(const steer of [-spec.maxSteer,0,spec.maxSteer]){
      for(let length=240;length<=410;length++){
        const gap=wheelGap(port.samples,[-spec.wheelTrackHalf,spec.suspensionMountY-length/1000,spec.wheelbaseHalf],
          frontWheelSteer(steer,-spec.wheelTrackHalf),port.tyre);
        assert.ok(gap.gapM>.004);
      }
    }
  }
}
const tilted=scan(sim({liftArmX:.65,liftArmZ:1.55,liftCantXDeg:-10,liftCantZDeg:10}));
assert.equal(tilted.rows.filter(r=>r.best.gapM<0).length,14);
assert.equal(tilted.rows[0].key,'wheel');assert.ok(tilted.rows[0].best.gapM<-.049);
const inboard=scan(sim({liftArmX:.4,liftArmZ:1.05,liftCantXDeg:-10,liftCantZDeg:10}));
assert.ok(inboard.rows.filter(r=>r.key==='tray').every(r=>r.best.gapM<-.18));

// The visual crank must admit a true geometric solution over every
// reachable slider step, not just return a clamped angle at the extremes.
for(const side of [-1,1]){
  const linkage=createLinkage(side,spec.wheelbaseHalf);
  for(let mm=240;mm<=410;mm++)for(let i=-98;i<=98;i++){
    const x=side*spec.wheelTrackHalf,steer=frontWheelSteer(.005*i,x);
    const pose=linkage.solve(x,spec.suspensionMountY-mm/1000,spec.wheelbaseHalf,steer);
    assert.ok(Math.abs(pose.projection)<=1);
    close(distance(pose.eye,pose.pivot),ROCKER_RADIUS);
    close(distance(pose.eye,linkage.pushrod.a),ROD_LENGTH);
  }
}
// The aerodynamic point is attached to the real rotating foil. The rod
// tips land at the same local mounting pads through the entire stroke.
const base=sim({}),actuators=[];
car.group.traverse(o=>{if(o.name==='Wing actuator')actuators.push(o);});
assert.equal(actuators.length,2);
for(let i=0;i<=100;i++){
  const deployment=i/100,wing={deployment,...rearWingPose(deployment)};
  car.update({...base,wing},0);car.group.updateMatrixWorld(true);
  close(car.wing.rotation.x,wing.incidenceRad);
  const point=new T.Vector3(0,0,.05).applyMatrix4(car.wing.matrixWorld);
  close(point.distanceTo(new T.Vector3().copy(wing.applicationPoint)),0);
  for(const rod of actuators){
    const actual=new T.Vector3(0,.5,0).applyMatrix4(rod.matrixWorld);
    const mount=new T.Vector3(Math.sign(actual.x)*.506,-.005,.053).applyMatrix4(car.wing.matrixWorld);
    close(mount.distanceTo(actual),0);
  }
}
study.dispose();car.dispose();
console.log('PASS vehicle motion',JSON.stringify(summary));
