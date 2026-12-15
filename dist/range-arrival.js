import {Vec3} from './vendor/cannon-es.js';
const up=new Vec3(0,1,0);
const clip=x=>Math.max(0,Math.min(1,x));

// Telemetry only. The accepted contact solution is left untouched. Rebuild
// motion up to the instant a previously free foot reaches the deck, without
// using its own reaction (or the reaction of a simultaneous touchdown).
// Other feet exert their converged mean wrench during their loaded fraction.
// Between changes of support use exactly the same momentum integrator.
export function arrivals(pads,gear,body,scratch,basis,center,h){
  const hits=pads.filter(p=>p.impact&&p.response.normalN>0).sort((a,b)=>a.before-b.before);
  for(const foot of hits){
    const prior=pads.filter(p=>p!==foot&&p.response.normalN>0&&(!p.impact||p.before<foot.before-1e-9));
    const start=p=>p.arrival?.fraction??p.before;
    const end=p=>p.impact?1:p.before+p.fraction;
    const {x,z}=gear.feet[foot.i];
    const offset=new Vec3(x,-gear.extensionM,z).vsub(center);
    function probe(t){
      scratch.position.copy(body.position);scratch.velocity.copy(body.velocity);
      scratch.quaternion.copy(body.quaternion);scratch.angularVelocity.copy(body.angularVelocity);
      const events=[...prior.flatMap(p=>[start(p),end(p)]).filter(s=>s>0&&s<t),t].sort((a,b)=>a-b);
      let last=0;
      for(const next of events){
        if(next===last)continue;
        scratch.force.copy(body.force);scratch.torque.copy(body.torque);
        for(const p of prior){
          if(start(p)>last||end(p)<=last)continue;
          const f=p.response.force;
          scratch.force.vadd(f,scratch.force);scratch.torque.vadd(p.arm.cross(f),scratch.torque);
        }
        scratch.integrate((next-last)*h,true,false);
        last=next;
      }
      const q=scratch.quaternion.mult(basis);
      const arm=q.vmult(offset),axis=q.vmult(up);
      const point=scratch.position.vadd(arm);
      const v=scratch.velocity.vadd(scratch.angularVelocity.cross(arm));
      // Incipient deck slip includes motion up the tilted strut. At this
      // instant its compression is zero and d' = -v_y/u_y.
      const rate=-v.y/axis.y;
      return {fraction:t,x:point.x,z:point.z,residualM:point.y,verticalMps:v.y,
        slipMps:Math.hypot(v.x+rate*axis.x,v.z+rate*axis.z),
        tiltDeg:Math.acos(Math.min(1,Math.max(-1,axis.y)))*180/Math.PI};
    }
    // The implicit solve supplies a crossing estimate. A bounded Newton
    // correction improves the free-flight time while keeping the event inside
    // this slice. Preserve the residual for grazing or unresolved crossings.
    let sample=probe(foot.before);
    for(let j=0;j<4&&Math.abs(sample.residualM)>1e-11&&sample.verticalMps< -1e-8;j++){
      const next=clip(sample.fraction-sample.residualM/(sample.verticalMps*h));
      if(next===sample.fraction)break;
      const alternative=probe(next);
      if(Math.abs(alternative.residualM)>=Math.abs(sample.residualM))break;
      sample=alternative;
    }
    foot.arrival=sample;
  }
}
