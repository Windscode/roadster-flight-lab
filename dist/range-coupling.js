import {arrivals} from './range-arrival.js';
import {Vec3} from './vendor/cannon-es.js';
import {MomentumBody} from './vehicle-momentum.js';

const up=new Vec3(0,1,0);
const vertical=q=>q.conjugate().vmult(up);
const extension=(p,q,axis,c,feet,reach)=>{
  const y=p.y-q.vmult(c).y;
  return feet.map(({x,z})=>reach-(y+axis.x*x+axis.z*z)/axis.y);
};
const max=(a,b)=>Math.max(a.lengthSquared(),b.lengthSquared());

// Solve the velocity-dependent reactions together, including moments from
// the other three feet. Every iterate starts from a private trial body.
// Only the accepted external wrench reaches the actual 6-DOF integrator.
export function contactIteration(gear,law){
  const trial=new MomentumBody({mass:1,allowSleep:false,linearDamping:0,angularDamping:0});
  return function reactions(body,q0,c,h){
    const {position:p0,velocity:v0,angularVelocity:w0}=body;
    const a0=vertical(q0),feet=gear.feet;
    const d0=extension(p0,q0,a0,c,feet,gear.extensionM);
    // No contacts within the translational and rotational sweep of the
    // endpoints. A convex fixed step on the ground is the expensive case.
    const clearance=-Math.max(...d0)*a0.y;
    if(clearance>0){
      const inv=body.invInertia;
      const rate=body.torque.length()*Math.max(inv.x,inv.y,inv.z);
      const I=body.inertia;
      const omega=w0.length()*Math.max(I.x,I.y,I.z)/Math.min(I.x,I.y,I.z);
      const reach=1.53+c.length();
      if(clearance>h*(Math.abs(v0.y)+body.force.length()*h*body.invMass+reach*(omega+rate*h)))return null;
    }
    trial.mass=body.mass;trial.invMass=body.invMass;
    trial.inertia.copy(body.inertia);trial.invInertia.copy(body.invInertia);
    const localBasis=body.quaternion.conjugate().mult(q0);
    const F=new Vec3(),M=new Vec3();
    let residual=Infinity,relaxation=1,prevF,prevM;
    for(let iter=0;iter<64;iter++){
      trial.position.copy(p0);trial.quaternion.copy(body.quaternion);
      trial.velocity.copy(v0);trial.angularVelocity.copy(w0);
      trial.force.copy(body.force.vadd(F));trial.torque.copy(body.torque.vadd(M));
      trial.integrate(h,true,false);
      const q1=trial.quaternion.mult(localBasis);
      const a1=vertical(q1);
      if(a1.y<.75)return {failed:'tilt'};
      const d1=extension(trial.position,q1,a1,c,feet,gear.extensionM);
      const qm=q0.slerp(q1,.5);qm.normalize();
      const u=qm.vmult(up),velocity=v0.vadd(trial.velocity).scale(.5);
      const omega=w0.vadd(trial.angularVelocity).scale(.5);
      const f=new Vec3(),m=new Vec3(),pads=[];
      for(let i=0;i<feet.length;i++){
        if(d0[i]<=0&&d1[i]<=0)continue;
        const {id,x,z}=feet[i];
        // Signed extension crosses zero inside this step. Integrate the
        // spring using its exact potential difference on the positive part.
        const start=Math.max(0,d0[i]),end=Math.max(0,d1[i]);
        const fraction=d0[i]>=0&&d1[i]>=0?1:(end-start)/(d1[i]-d0[i]);
        const compressionM=(start+end)*.5;
        const point=new Vec3(x,compressionM-gear.extensionM,z);
        const arm=qm.vmult(point.vsub(c));
        const v=velocity.vadd(omega.cross(arm));
        const response=law(compressionM,v,u);
        const force=response.force.scale(fraction);
        f.vadd(force,f);m.vadd(arm.cross(force),m);
        const before=d0[i]<0?1-fraction:0;
        pads.push({i,id,arm,fraction,response,v,compressionM,end,before,impact:d0[i]<=0&&d1[i]>0});
      }
      const df=f.vsub(F),dm=m.vsub(M),norm=max(df,dm);
      if(norm<1e-10){
        if(pads.some(p=>p.impact))arrivals(pads,gear,body,trial,localBasis,c,h);
        return {pads,f,m,iterations:iter+1,error:Math.sqrt(norm)};
      }
      // Vector Aitken relaxation of wrench residuals. One metre is
      // the reference arm for the torque channels. Unlike repeatedly
      // halving a scalar, the secant estimate can recover after crossing
      // a contact or sliding transition.
      if(iter>0){
        const dF=df.vsub(prevF),dM=dm.vsub(prevM);
        const n=dF.lengthSquared()+dM.lengthSquared();
        if(n>1e-24){
          const factor=-(prevF.dot(dF)+prevM.dot(dM))/n;
          relaxation=Math.min(1,Math.max(.04,relaxation*factor));
        }
      }
      F.vadd(df.scale(relaxation),F);M.vadd(dm.scale(relaxation),M);
      prevF=df;prevM=dm;residual=norm;
    }
    return {failed:'convergence',error:Math.sqrt(residual)};
  };
}
