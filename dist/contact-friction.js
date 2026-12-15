import {Body,Vec3,Mat3} from './vendor/cannon-es.js';
import {carrierAfterImpact} from './vehicle-momentum.js';
import {CONTACT_REFINEMENT_HZ} from './contact-step-schedule.js';

// At the ordinary impact rate, d steps of SPOOK relaxation correspond to
// tau = d / CONTACT_REFINEMENT_HZ seconds. Cannon's eps = 1 / (h k (tau +
// h / 4)). Keeping d fixed as h decreases removes both the normal damping
// and the low-slip friction coefficient. Preserve their time scale on
// finer slices. Keep the original solver relaxation floor on coarse steps.
function contactTimeScale(contact,friction,start,material,h){
  if(h>=1/CONTACT_REFINEMENT_HZ||contact.eps===0||(contact.bi.mass>0&&contact.bj.mass>0))return;
  const scale=1/(h*CONTACT_REFINEMENT_HZ);
  contact.setSpookParams(material.contactEquationStiffness,material.contactEquationRelaxation*scale,h);
  for(let i=start;i<friction.length;i++)
    friction[i].setSpookParams(material.frictionEquationStiffness,material.frictionEquationRelaxation*scale,h);
}

// The preview shares shapes and materials but owns the equation pools,
// multipliers and all mutable solve vectors. It never steps the world,
// emits a collision event or posts to the impulse/energy ledgers.
function staticPreview(sim,solve){
  const {world}=sim;
  const probe=Object.assign(Object.create(world),{bodies:[],frictionEquations:[]});
  const narrow=Object.assign(Object.create(world.narrowphase),{world:probe});
  const solver=Object.assign(Object.create(world.solver),{equations:[]});
  const first=[],second=[],contacts=[],old=[],friction=probe.frictionEquations,slipPool=[];
  const shadows=new WeakMap();
  function shadow(b){
    let copy=shadows.get(b);
    if(!copy){
      copy=Object.assign(Object.create(b),{
        velocity:new Vec3(),angularVelocity:new Vec3(),force:new Vec3(),vlambda:new Vec3(),wlambda:new Vec3(),
        invInertiaSolve:new Vec3(),invInertiaWorldSolve:new Mat3()
      });
      shadows.set(b,copy);
    }
    if(!probe.bodies.includes(copy)){
      copy.velocity.copy(b.velocity);copy.angularVelocity.copy(b.angularVelocity);
      copy.force.copy(b.force);copy.force.addScaledVector(b.mass,world.gravity,copy.force);
      probe.bodies.push(copy);
    }
    return copy;
  }
  return h=>{
    const b=sim.body,bp=world.broadphase;
    if(b.aabbNeedsUpdate)b.updateAABB();
    first.length=second.length=0;
    for(const g of bp.aabbQuery(world,b.aabb,[]))
      if(g.type===Body.STATIC&&bp.needBroadphaseCollision(b,g))bp.intersectionTest(b,g,first,second);
    if(!first.length)return;
    probe.dt=h;old.push(...contacts);slipPool.push(...friction);
    contacts.length=friction.length=probe.bodies.length=solver.equations.length=0;
    narrow.getContacts(first,second,probe,contacts,old,friction,slipPool);
    if(!contacts.length)return;
    for(const c of [...friction,...contacts]){
      c.bi=shadow(c.bi);c.bj=shadow(c.bj);
      solver.addEquation(c);
    }
    if(!solver.equations.length)return;
    solve.call(solver,h,probe,true);
    const {vlambda:dv,wlambda:dw}=shadow(b);
    if(!dv.isZero()||!dw.isZero())return {dv:dv.clone(),dw:dw.clone()};
  };
}

// One normal / tyre predictor-corrector sweep. Use gravity, suspension and
// already known loads. Moving pairs, tyres, jets and aero enter the final
// solve. Only loaded tyres need a forecast, and only near contact.
export function predictContactSlip(sim,contacts,dt){
  if(!contacts.length)return;
  const reason=sim._integration?.reason;
  // A small travel distance is no proof of separation. A slow car may
  // still be pressing against a wall. Only skip a broad-phase clearance.
  if(reason==='no-near-hard-contact'&&
      !contacts.some(c=>c.w.suspensionLength===sim.params.suspensionMin))return;
  const jump=sim.world.solver.previewStatic(dt);
  if(!jump)return;
  const {dv,dw}=jump,b=sim.body;
  const rate=carrierAfterImpact(b,dw),deltaW=b.quaternion.vmult(rate).vsub(b.angularVelocity);
  for(const c of contacts){
    const w=c.w,axis=b._wheelStep.start[sim.wheelStates.indexOf(w)];
    const delta=deltaW.cross(c.relative).vadd(dv);
    c.spinShift=axis.bodyRate-axis.x*rate.x-axis.z*rate.z;
    c.vlong+=delta.dot(c.forward);c.vlat+=delta.dot(c.right);
    w.longitudinalSpeedMps=c.vlong;w.lateralSpeedMps=c.vlat;
    w.slipAngle=Math.atan2(c.vlat,Math.abs(c.vlong)+.6);
  }
}

// Cannon's generated slipForce is mu * reducedMass * |gravity| (newtons),
// while GSSolver clamps its lambda (newton seconds). Besides the missing dt,
// each contact point received the whole weight estimate. Use the actual normal
// impulse of that same contact and one circular two-tangent Coulomb budget.
// The wheel stops and moving vehicle pairs retain their hard contact law.
export function installCoulombContactFriction(sim){
  const world=sim.world,np=world.narrowphase,source=new WeakMap(),create=np.createFrictionEquationsFromContact;
  np.createFrictionEquationsFromContact=function(contact,out){
    if(sim._traffic&&contact.bi.mass>0&&contact.bj.mass>0){
      // Two moving vehicles use the perfectly inelastic rigid limit. No
      // depth bias or position correction: the normal complementarity solve
      // cancels approach velocity at a common instant with equal impulses.
      // These impulses are useful, but their time-step-dependent peaks are
      // not measured crash loads. Static contacts keep their own compliance.
      contact.a=0;contact.b=1;contact.eps=0;contact.restitution=0;
    }
    const start=out.length,result=create.call(this,contact,out);
    contactTimeScale(contact,out,start,this.currentContactMaterial,this.world.dt);
    if(out.length>=start+2){
      const denominator=(world.frictionGravity||world.gravity).length()/(contact.bi.invMass+contact.bj.invMass||1);
      const coefficient=denominator>0?out[start].maxForce/denominator:0;
      const pair={contact,coefficient,equations:[out[start],out[start+1]]};
      for(const c of pair.equations)source.set(c,pair);
    }
    return result;
  };
  const solver=world.solver,original=solver.solve;
  const solve=function(dt,w,preview=false){
    if(!w.frictionEquations.length)return original.call(this,dt,w);
    const originalEquations=this.equations,normal=originalEquations.filter(c=>!source.has(c)),pairs=[];
    for(const c of originalEquations){const pair=source.get(c);if(pair&&!pairs.includes(pair))pairs.push(pair);}
    if(!pairs.length)return original.call(this,dt,w);
    const equations=[...normal,...pairs.flatMap(p=>p.equations)],index=new Map(equations.map((c,i)=>[c,i]));
    for(const b of w.bodies)b.updateSolveMassProperties();
    const n=equations.length,lambda=new Float64Array(n),rhs=new Float64Array(n),inverse=new Float64Array(n);
    for(let i=0;i<n;i++){rhs[i]=equations[i].computeB(dt);inverse[i]=1/equations[i].computeC();}
    for(const b of w.bodies){b.vlambda.setZero();b.wlambda.setZero();}
    let iterations=0;
    const update=(i,min,max)=>{
      const c=equations[i],previous=lambda[i];
      const requested=previous+inverse[i]*(rhs[i]-c.computeGWlambda()-c.eps*previous);
      lambda[i]=Math.min(max,Math.max(min,requested));const change=lambda[i]-previous;c.addToWlambda(change);return Math.abs(change);
    };
    for(;iterations<this.iterations;iterations++){
      let change=0;
      for(let i=0;i<normal.length;i++)change+=update(i,equations[i].minForce,equations[i].maxForce);
      for(const p of pairs){
        const ni=index.get(p.contact),i=index.get(p.equations[0]),j=index.get(p.equations[1]);
        const limit=p.coefficient*Math.max(0,ni===undefined?0:lambda[ni]);
        change+=update(i,-limit,limit)+update(j,-limit,limit);
        const length=Math.hypot(lambda[i],lambda[j]);
        if(length>limit&&length>0)for(const k of [i,j]){const next=lambda[k]*limit/length,delta=next-lambda[k];lambda[k]=next;equations[k].addToWlambda(delta);change+=Math.abs(delta);}
      }
      if(change*change<this.tolerance*this.tolerance)break;
    }
    for(const b of w.bodies){b.vlambda.vmul(b.linearFactor,b.vlambda);b.velocity.vadd(b.vlambda,b.velocity);b.wlambda.vmul(b.angularFactor,b.wlambda);b.angularVelocity.vadd(b.wlambda,b.angularVelocity);}
    for(let i=0;i<n;i++)equations[i].multiplier=lambda[i]/dt;
    if(!preview&&sim._integration){
      const metrics=sim._integration.contactFriction??(sim._integration.contactFriction={policy:'same-contact-coulomb-impulse-circle',solverSlices:0,pairs:0,maxBudgetExcessNs:0,normalImpulseNs:0,tangentImpulseNs:0});
      metrics.solverSlices++;
      for(const p of pairs){const ni=index.get(p.contact),normalImpulse=Math.max(0,ni===undefined?0:lambda[ni]),tangent=Math.hypot(...p.equations.map(c=>lambda[index.get(c)]));metrics.pairs++;metrics.normalImpulseNs+=normalImpulse;metrics.tangentImpulseNs+=tangent;metrics.maxBudgetExcessNs=Math.max(metrics.maxBudgetExcessNs,tangent-p.coefficient*normalImpulse);}
    }
    return iterations;
  };
  solver.solve=solve;
  let preview;
  solver.previewStatic=h=>(preview??=staticPreview(sim,solve))(h);
}
