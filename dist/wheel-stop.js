import {Cylinder,Vec3,AABB} from './vendor/cannon-es.js';
import {WHEEL_HALF_WIDTH_M} from './wheel-contact-envelope.js';
import {CONTACT_REFINEMENT_HZ} from './contact-step-schedule.js';

const axes=['x','y','z'],Y=new Vec3(0,1,0);
const clamp=(v,r)=>Math.max(-r,Math.min(r,v));
const EPS=1e-11;
function support(radius,width,cosine,sine){
  const c=Math.min(1,Math.abs(cosine));
  if(c*radius<=width)return radius;
  return c*width+Math.sqrt(radius*radius-width*width)*sine;
}

// Cross components avoid cancellation in sqrt(1-c*c) near axial contact.
function faceSupport(r,w,a,k){
  const sine=k==='x'?Math.hypot(a.y,a.z):k==='y'?Math.hypot(a.x,a.z):Math.hypot(a.x,a.y);
  return support(r,w,a[k],sine);
}

// Keep Cannon's cylinder dispatch and shape indices for serialization. The
// physical hard stop and the compliant tread share the same continuous ball
// |x| <= R clipped to |a dot x| <= w, a being the steered unit axle.
export class WheelStop extends Cylinder {
  constructor(radius,halfWidth=WHEEL_HALF_WIDTH_M){
    super(radius,radius,2*halfWidth,20);
    this.wheelCrownRadiusM=radius;
    this.wheelHalfWidthM=halfWidth;
  }
  calculateWorldAABB(position,quaternion,min,max){
    const axis=quaternion.vmult(Y);
    for(const k of axes){
      const r=faceSupport(this.wheelCrownRadiusM,this.wheelHalfWidthM,axis,k);
      min[k]=position[k]-r;max[k]=position[k]+r;
    }
  }
}

function clampPoint(p,h){
  return new Vec3(clamp(p.x,h.x),clamp(p.y,h.y),clamp(p.z,h.z));
}

// Closest point in an axis-aligned box intersected with the axle-width
// slab. When the unconstrained projection misses the slab, the minimizer
// has q = clamp(p + lambda a,h) on a cap. The remaining scalar equation is
// continuous piecewise linear with at most six breakpoints.
function clipToCap(p,h,a,w){
  const breaks=[];
  for(const k of axes)if(Math.abs(a[k])>EPS){
    for(const side of [-1,1]){
      const t=(side*h[k]-p[k])/a[k];
      if(t>0)breaks.push(t);
    }
  }
  breaks.sort((x,y)=>x-y);
  const point=t=>clampPoint(p.vadd(a.scale(t)),h);
  let t0=0,y0=p.vsub(point(0)).dot(a)-w;
  for(const t1 of breaks){
    const y1=p.vsub(point(t1)).dot(a)-w;
    if(y1<=EPS){
      const t=y1>=0?t1:t0+(t1-t0)*y0/(y0-y1);
      return {point:point(t),lambda:t};
    }
    t0=t1;y0=y1;
  }
  return null;
}

// Box-frame witness. The cap test also covers a nearly axial side impact.
// q is the contact on the box, n points from the box into the wheel.
export function crownBoxContact(p,a,h,r,w){
  let q=clampPoint(p,h),d=p.vsub(q);
  if(d.lengthSquared()>=r*r)return null;
  const sign=d.dot(a)<0?-1:1,axis=sign<0?a.negate():a;
  let lambda=0;
  if(d.dot(axis)>w){
    const cap=clipToCap(p,h,axis,w);
    if(!cap)return null;
    q=cap.point;lambda=cap.lambda;d=p.vsub(q);
    if(d.lengthSquared()>=r*r)return null;
  }
  let n=d.vadd(axis.scale(lambda));
  if(n.normalize()<EPS){
    // Deep initial overlap inside the box. Use the nearest separating face.
    let best=Infinity;
    for(const k of axes){
      const depth=h[k]-Math.abs(p[k])+faceSupport(r,w,a,k);
      if(depth<best){best=depth;n.setZero();n[k]=p[k]<0?-1:1;}
    }
    q=p.vadd(n.scale(best-support(r,w,n.dot(a),n.cross(a).length())));
    return {q,n,depth:best};
  }
  let depth=support(r,w,n.dot(a),n.cross(a).length())-n.dot(d);
  const capGap=w+Math.abs(a.x)*h.x+Math.abs(a.y)*h.y+Math.abs(a.z)*h.z-Math.abs(p.dot(a));
  if(capGap<=0)return null;
  if(capGap<depth){
    const u=p.dot(a)<0?a.negate():a,v=clampPoint(p,h);
    for(const k of axes)if(Math.abs(u[k])>EPS)v[k]=Math.sign(u[k])*h[k];
    const diff=p.vsub(v);
    if(diff.lengthSquared()-diff.dot(u)**2<=r*r-w*w){
      q=v;n=u;depth=capGap;
    }
  }
  return depth>0?{q,n,depth}:null;
}

// Resolve the first normal along the centre and axle chord of the previous
// slice. This removes the arbitrary facet/step phase at entry. It is not CCD
// for an obstacle already passed completely between two samples.
function entryWitness(p,a,oldP,oldA,h,r,w){
  if(crownBoxContact(oldP,oldA,h,r,w))return null;
  const x=new Vec3(),axis=new Vec3();
  let lo=0,hi=1,entry=null;
  for(let i=0;i<18;i++){
    const t=(lo+hi)*.5;
    oldP.lerp(p,t,x);oldA.lerp(a,t,axis);axis.normalize();
    const contact=crownBoxContact(x,axis,h,r,w);
    if(!contact)lo=t;
    else {hi=t;entry={n:contact.n.clone(),q:contact.q,offset:contact.q.vsub(x)};}
  }
  return entry;
}

// A short linear extrapolation only selects a time resolution. It never
// applies a force, books a collision or changes a physical state. A missed
// crossing still goes through the ordinary unilateral solver on penetration.
export function refineWheelStop(sim,dt,schedule){
  if(schedule.reason!=='approaching-hard-contact'&&schedule.reason!=='already-refined'&&schedule.reason!=='small-contact-travel')return;
  const b=sim.body;
  if(!(b.shapes[sim._wheelStopIndices[0]] instanceof WheelStop))return;
  const sweep=(b.velocity.length()+2.3*b.angularVelocity.length())*dt;
  // Below two millimetres of predicted point travel keep the base rate.
  // 2.3 m covers the farthest point on any fully compressed wheel.
  if(sweep<.002)return;
  // A damper can take its entire load on an edge before the hard stop
  // reaches it. Screen the complete suspension travel for rapid closure,
  // using the same 2 mm resolution per base slice, not per display tick.
  const base=Math.max(schedule.count,Math.ceil(dt*CONTACT_REFINEMENT_HZ-1e-10));
  const travel=sim.params.suspensionRest+sim.params.suspensionDroop-sim.params.suspensionMin;
  const screen=sweep>=.002*base;
  const reach=sweep+(screen?travel:0);
  const pad=new Vec3(reach,reach,reach);b.updateAABB();
  const bounds=new AABB({lowerBound:b.aabb.lowerBound.vsub(pad),upperBound:b.aabb.upperBound.vadd(pad)});
  const walls=sim.world.broadphase.aabbQuery(sim.world,bounds,[]);
  let compression;
  for(const wall of walls){
    if(wall.mass!==0||!(wall.collisionFilterGroup&1))continue;
    for(const [j,box] of wall.shapes.entries()){
      if(!box.halfExtents)continue;
      const inv=wall.quaternion.mult(wall.shapeOrientations[j]).conjugate();
      const origin=wall.pointToWorldFrame(wall.shapeOffsets[j]);
      let up,next;
      if(screen&&!compression){
        const vertical=b.quaternion.vmult(Y);
        up=inv.vmult(vertical);
        next=inv.vmult(vertical.vadd(b.angularVelocity.cross(vertical).scale(dt)));
        next.normalize();
      }
      for(const i of sim._wheelStopIndices){
        const shape=b.shapes[i],r=shape.wheelCrownRadiusM,w=shape.wheelHalfWidthM;
        const arm=b.quaternion.vmult(b.shapeOffsets[i]),hub=b.position.vadd(arm);
        const axle=b.quaternion.vmult(b.shapeOrientations[i].vmult(Y));
        const p=inv.vmult(hub.vsub(origin)),a=inv.vmult(axle);
        const q=p.vadd(inv.vmult(b.angularVelocity.cross(arm).vadd(b.velocity)).scale(dt));
        const axis=a.vadd(inv.vmult(b.angularVelocity.cross(axle)).scale(dt));axis.normalize();
        if(!crownBoxContact(q,axis,box.halfExtents,r,w)||crownBoxContact(p,a,box.halfExtents,r,w)){
          if(next&&!compression){
            const end=q.vsub(next.scale(travel));
            const hit=crownBoxContact(end,axis,box.halfExtents,r,w);
            if(hit&&hit.n.dot(next)>.30&&hit.n.dot(p.vsub(up.scale(travel)).vsub(end))>.002*base)
              compression=wall;
          }
          continue;
        }
        // One factor per caller step. At 120 Hz, 8 base contact slices
        // become 32, exactly once even with several simultaneous wheels.
        // A slow side impact can still cross a thin offset within a caller
        // interval. Use the same entry rate on either side of the low-speed
        // shortcut in contactStepSchedule instead of refining 1 to 4 slices.
        schedule.count=4*base;
        schedule.reason='predicted-wheel-stop';schedule.objectId=wall.userData?.id??null;
        return;
      }
    }
  }
  if(compression){
    schedule.count=4*base;
    schedule.reason='fast-suspension-compression';
    schedule.objectId=compression.userData?.id??null;
  }
}

// Steering is a prescribed rack angle, not a torque source. Limit the rack
// itself if turning a wheel at the current body pose would make an obstacle
// overlap worse. A displacement caused by chassis motion is left to the
// ordinary contact solve. Re-evaluate each slice, without a sticky latch.
export function constrainSteering(sim,requested,frontWheelSteer){
  const integration=sim._integration,from=sim._steerCentre;
  if(integration?.steeringLimit)integration.steeringLimit.activeAtEnd=false;
  if(Math.abs(requested-from)<=1e-10)return requested;
  const b=sim.body,[first,second]=sim._wheelStopIndices;
  if(!(b.shapes[first] instanceof WheelStop))return requested;
  const hubs=[first,second].map(i=>b.pointToWorldFrame(b.shapeOffsets[i]));
  // A 2 micrometre clearance keeps a stopped, tangential rack from making
  // zero-impulse contact events as the at-rest chassis settles numerically.
  const clearance=.000002;
  const r=b.shapes[first].wheelCrownRadiusM+clearance,w=b.shapes[first].wheelHalfWidthM+clearance;
  const lo=new Vec3(),hi=new Vec3();
  for(const k of axes){
    lo[k]=Math.min(hubs[0][k],hubs[1][k])-r;
    hi[k]=Math.max(hubs[0][k],hubs[1][k])+r;
  }
  const bounds=new AABB({lowerBound:lo,upperBound:hi});
  const near=sim.world.broadphase.aabbQuery(sim.world,bounds,[]);
  let fraction=1,limiter;
  for(const wall of near){
    if(wall.mass!==0||!(wall.collisionFilterGroup&1))continue;
    for(const [j,box] of wall.shapes.entries()){
      const h=box.halfExtents;
      if(!h)continue;
      const inv=wall.quaternion.mult(wall.shapeOrientations[j]).conjugate();
      const origin=wall.pointToWorldFrame(wall.shapeOffsets[j]),frame=inv.mult(b.quaternion);
      for(const [k,hub] of hubs.entries()){
        const p=inv.vmult(hub.vsub(origin)),offset=b.shapeOffsets[sim._wheelStopIndices[k]];
        if(p.distanceSquared(clampPoint(p,h))>=r*r)continue;
        const depth=t=>{
          const angle=frontWheelSteer(from+(requested-from)*t,offset.x);
          const axis=frame.vmult(new Vec3(Math.cos(angle),0,-Math.sin(angle)));
          return crownBoxContact(p,axis,h,r,w)?.depth??0;
        };
        const initial=depth(0),attempt=depth(fraction);
        if(attempt<=initial+1e-10)continue;
        let low=0,high=fraction;
        for(let i=0;i<22;i++){
          const middle=(low+high)*.5;
          if(depth(middle)>initial)high=middle;else low=middle;
        }
        fraction=low;
        limiter={wheelId:sim.wheelStates[k].id,objectId:wall.userData?.id??null};
      }
    }
  }
  if(!limiter)return requested;
  const achieved=from+(requested-from)*fraction;
  if(integration){
    const slices=(integration.steeringLimit?.slices??0)+1;
    integration.steeringLimit={...limiter,slices,activeAtEnd:true,requestedCentreRad:requested,achievedCentreRad:achieved};
  }
  return achieved;
}

export function installWheelStops(sim){
  const np=sim.world.narrowphase,standard=np.boxConvex;
  np.boxConvex=function(box,wheel,boxPos,hub,boxQ,wheelQ,ground,car,refA,refB,justTest){
    if(!(wheel instanceof WheelStop)||car!==sim.body)return standard.apply(this,arguments);
    const inv=boxQ.conjugate(),p=inv.vmult(hub.vsub(boxPos)),a=inv.vmult(wheelQ.vmult(Y));
    const h=box.halfExtents,r=wheel.wheelCrownRadiusM,w=wheel.wheelHalfWidthM;
    const contact=crownBoxContact(p,a,h,r,w);
    if(!contact)return;
    if(justTest)return true;
    const i=car.shapes.indexOf(wheel),spin=car._wheelStep?.start[sim._wheelStopIndices.indexOf(i)];
    const oldHub=car.previousQuaternion.vmult(car.shapeOffsets[i]).vadd(car.previousPosition);
    let oldInv=inv,oldBox=boxPos;
    if(ground.mass>0){
      const index=ground.shapes.indexOf(box);
      if(index>=0){
        oldInv=ground.previousQuaternion.mult(ground.shapeOrientations[index]).conjugate();
        oldBox=ground.previousQuaternion.vmult(ground.shapeOffsets[index]).vadd(ground.previousPosition);
      }
    }
    const oldP=oldInv.vmult(oldHub.vsub(oldBox));
    const oldA=spin?oldInv.vmult(car.previousQuaternion.vmult(new Vec3(-spin.x,0,-spin.z))):a;
    const entry=sim.simTime>0&&oldP.distanceTo(p)<2*r?entryWitness(p,a,oldP,oldA,h,r,w):null;
    const c=this.createContactEquation(ground,car,box,wheel,box,wheel);
    const n=entry?.n??contact.n;
    const offset=entry?.offset??contact.q.vsub(p).vsub(n.scale(contact.depth));
    const q=entry?.q??contact.q;
    boxQ.vmult(n,c.ni);
    c.ri.copy(boxQ.vmult(q).vadd(boxPos).vsub(ground.position));
    c.rj.copy(boxQ.vmult(offset).vadd(hub).vsub(car.position));
    // The suspension carries the compliant load. At the mechanical limit a
    // unilateral normal impulse cancels closing velocity, including external
    // forces for this slice. No penetration-dependent kick or pose projection.
    c.a=0;c.b=1;c.eps=0;c.restitution=0;
    this.result.push(c);
    this.createFrictionEquationsFromContact(c,this.frictionResult);
  };
}
