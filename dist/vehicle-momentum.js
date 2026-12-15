import * as CANNON from './vendor/cannon-es.js';

const V=(x=0,y=0,z=0)=>new CANNON.Vec3(x,y,z);
const plain=v=>({x:v.x,y:v.y,z:v.z});

// I is the inertia with the wheels locked, sigma is each wheel's spin
// relative to its axle. In the body frame the complete angular momentum is
// I omega + sum(J sigma a), where a is the unit spin axis. The same cross
// term is essential in the energy. Counting both I and four absolute wheel
// energies without subtracting the locked contribution counts inertia twice.
export function spinState(body,wheels,J){
  const omega=body.quaternion.conjugate().vmult(body.angularVelocity),I=body.inertia;
  const locked=V(I.x*omega.x,I.y*omega.y,I.z*omega.z),momentum=locked.clone();
  let relativeWheelJ=0;
  for(const w of wheels){
    const h=J*w.angularVelocityRadS;
    momentum.x+=h*Math.cos(w.steer);momentum.z-=h*Math.sin(w.steer);
    relativeWheelJ+=.5*h*w.angularVelocityRadS;
  }
  const lockedBodyJ=.5*omega.dot(locked),couplingJ=omega.dot(momentum.vsub(locked));
  const rotationalJ=lockedBodyJ+relativeWheelJ+couplingJ,translationJ=.5*body.mass*body.velocity.lengthSquared();
  return {angularMomentumWorldNms:plain(body.quaternion.vmult(momentum)),lockedBodyJ,relativeWheelJ,couplingJ,rotationalJ,translationJ,kineticJ:translationJ+rotationalJ};
}

// A wheel's absolute axial speed is W = sigma + a·omega. Axle and tyre
// impulses change J W. Eliminating W gives a 2x2 x/z solve with effective
// inertia A = I - sum(J a a^T) and offset h = sum(J W a). This also accounts
// for steering the axle. No reaction torque is applied a second time.
export function wheelSpinStep(q,omega,wheels,J){
  const local=q.conjugate().vmult(omega);
  const start=wheels.map(w=>{
    const x=Math.cos(w.steer),z=-Math.sin(w.steer);
    return {x,z,spin:w.angularVelocityRadS,bodyRate:x*local.x+z*local.z,kick:0,shift:0};
  });
  return {start,wheels,J};
}

function coupledInertia(I,step){
  const begin={xx:I.x,xz:0,zz:I.z,hx:0,hz:0},end={...begin};
  let relativeX=0,relativeZ=0;
  if(step){
    const {start,wheels,J}=step;
    for(let i=0;i<wheels.length;i++){
      const s=start[i],w=wheels[i],x=Math.cos(w.steer),z=-Math.sin(w.steer);
      relativeX+=J*s.spin*s.x;relativeZ+=J*s.spin*s.z;
      begin.xx-=J*s.x*s.x;begin.xz-=J*s.x*s.z;begin.zz-=J*s.z*s.z;
      begin.hx+=J*(s.spin+s.bodyRate)*s.x;begin.hz+=J*(s.spin+s.bodyRate)*s.z;
      // The wheel subsolver advanced sigma at fixed chassis speed. Its
      // torque impulse is J times that provisional change, so W1 is known.
      end.xx-=J*x*x;end.xz-=J*x*z;end.zz-=J*z*z;
      end.hx+=J*(w.angularVelocityRadS+s.bodyRate)*x;
      end.hz+=J*(w.angularVelocityRadS+s.bodyRate)*z;
    }
  }
  function inverse({xx,xz,zz,hx,hz}){
    const det=xx*zz-xz*xz;
    if(!(xx>0&&det>0))throw new RangeError('Wheel inertia exceeds locked chassis inertia');
    return p=>V((zz*(p.x-hx)-xz*(p.z-hz))/det,p.y/I.y,(xx*(p.z-hz)-xz*(p.x-hx))/det);
  }
  const mid={};for(const key of ['xx','xz','zz','hx','hz'])mid[key]=.5*(begin[key]+end[key]);
  const initialRate=inverse(begin),endRate=inverse(end);
  function middleRate(p0){
    if(begin.xx===end.xx&&begin.xz===end.xz&&begin.zz===end.zz)return inverse(mid);
    // For changing wheel axes, the mean of the inverse endpoint maps
    // generally differs from the inverse of the mean inertia.
    // At p=(p0+p1)/2 this affine map returns (omega0+omega1)/2.
    const shift=initialRate(p0).vsub(endRate(p0)).scale(.5);
    return p=>endRate(p).vadd(shift);
  }
  return {relative:V(relativeX,0,relativeZ),initialRate,middleRate,endRate};
}

// Convert a provisional locked-body collision impulse to the corresponding
// carrier rate. Keep the absolute wheel spins fixed at the instant of the
// jump, exactly as integrate() does with the actual Cannon solution.
export function carrierAfterImpact(body,angularJump){
  const spin=coupledInertia(body.inertia,body._wheelStep);
  const rate=body.quaternion.conjugate().vmult(body.angularVelocity.vadd(angularJump));
  return spin.initialRate(rate.vmul(body.inertia).vadd(spin.relative));
}

function finishWheelSpins(step,omega,dt){
  const {start,wheels,J}=step;
  for(let i=0;i<wheels.length;i++){
    const w=wheels[i],correction=start[i].bodyRate-Math.cos(w.steer)*omega.x+Math.sin(w.steer)*omega.z;
    w.angularVelocityRadS+=correction;
    start[i].shift=.5*(correction+start[i].kick);
    w.rotation+=start[i].shift*dt;
    w.wheelEnergyJ=.5*J*w.angularVelocityRadS**2;
  }
}

// Use the midpoint of the two body-frame momenta, not the momentum of
// a half-angle attitude. In torque-free motion with fixed wheel axes the
// rotational energy change is then omega_mid · (p1-p0) = 0, since p0 and
// p1 differ by a rotation around omega_mid. Only the fixed-point residual
// and arithmetic precision remain. An exact exponential preserves pure spin.
function midpointTurn(p0,rate,dt,splits,node=1){
  let omega=rate(p0),turn=new CANNON.Quaternion();
  const refine=splits?.[node];
  for(let i=0;!refine&&i<10;i++){
    const speed=omega.length();
    if(speed<1e-14)return new CANNON.Quaternion();
    turn.setFromAxisAngle(omega.scale(1/speed),dt*speed);
    const p1=turn.conjugate().vmult(p0),next=rate(p1.vadd(p0).scale(.5));
    const residual=next.vsub(omega).lengthSquared();
    if(residual<1e-24||!Number.isFinite(residual))return turn;
    omega=next;
  }
  // A large spin combined with highly unequal principal moments can break
  // fixed-point convergence in a single turn. Refine the angular drift only.
  // The same external impulse is used in all refinement trials.
  // Keep this binary refinement tree while the shaft solver iterates.
  // Reverting to a coarser rotation on the next trial can make the power
  // correction toggle between two different integrators near a threshold.
  if(node>=64)return turn; // Heap index 64 starts recursion depth six.
  if(splits)splits[node]=true;
  const first=midpointTurn(p0,rate,dt*.5,splits,node*2);
  const middle=first.conjugate().vmult(p0);
  const full=first.mult(midpointTurn(middle,rate,dt*.5,splits,node*2+1));
  full.normalize();return full;
}

/** Cannon solves the contact impulses. Advance both momenta from the
 * remaining external loads. The contact solve uses semi-implicit translation. */
export class MomentumBody extends CANNON.Body {
  integrate(dt,quatNormalize,quatNormalizeFast) {
    const wheels=this._wheelStep;this._wheelStep=null;
    if(this.type!==CANNON.Body.DYNAMIC || this.sleepState===CANNON.Body.SLEEPING) {
      super.integrate(dt,quatNormalize,quatNormalizeFast);return;
    }
    const q0=this.quaternion.clone(),omega0=q0.conjugate().vmult(this.angularVelocity),torque=this.torque.clone();
    const I=this.inertia;
    let spin=coupledInertia(I,wheels);
    const l0=q0.vmult(V(I.x*omega0.x,I.y*omega0.y,I.z*omega0.z).vadd(spin.relative));
    const impulse=V(torque.x*this.angularFactor.x,torque.y*this.angularFactor.y,torque.z*this.angularFactor.z).scale(dt);
    const lmid=l0.vadd(impulse.scale(.5)),l1=l0.vadd(impulse);
    // Cannon's unilateral constraints and the stiff spring contacts
    // require kick-drift. Averaging post-impact velocity with the velocity
    // before gravity is applied can lift a supported body off the floor
    // every other slice. Free arcs instead integrate constant acceleration
    // exactly, removing a 1/2 m g² dt² ballistic energy loss per step.
    const impact=this.world?.contacts.some(c=>c.bi===this||c.bj===this);
    const supported=wheels?.wheels.some(w=>w.contact)||impact;
    this.previousPosition.copy(this.position);this.previousQuaternion.copy(q0);
    const deltaV=this.force.vmul(this.linearFactor).scale(this.invMass*dt);
    if(wheels?.patches){
      // Cannon has already applied the collision impulse here. Using the
      // velocity before that jump would charge it again as tyre work.
      wheels.meanVelocity=this.velocity.vadd(deltaV.scale(.5));
      wheels.meanAngularVelocity=this.angularVelocity.clone();
    }
    const positionRate=this.velocity.vadd(deltaV.scale(supported?1:.5));
    this.position.vadd(positionRate.scale(dt),this.position);
    this.velocity.vadd(deltaV,this.velocity);
    if(impact&&wheels){
      // Cannon solved the collision with the locked chassis inertia.
      // Redistribute the impulse at fixed absolute wheel spins before
      // charging work to the subsequent continuous forces.
      const post=spin.initialRate(q0.conjugate().vmult(l0));
      for(const c of wheels.start)c.kick=c.bodyRate-(c.x*post.x+c.z*post.z);
      if(wheels.patches)wheels.meanAngularVelocity=q0.vmult(post);
    }
    const pmid=q0.conjugate().vmult(lmid),splits=wheels?.projectAxles?[]:null;
    let endRate;
    for(let k=0;;k++){
      const turn=midpointTurn(pmid,spin.middleRate(pmid),dt,splits);
      this.quaternion.copy(q0.mult(turn));this.quaternion.normalize();
      endRate=spin.endRate(this.quaternion.conjugate().vmult(l1));
      // A changed internal impulse requires another angular solve, never
      // another world step, collision, force application or battery debit.
      if(!wheels?.projectAxles||!wheels.projectAxles(wheels,endRate))break;
      if(k>=12)throw new RangeError('Wheel and carrier power solve did not converge');
      spin=coupledInertia(I,wheels);
    }
    this.angularVelocity.copy(this.quaternion.vmult(endRate));
    if(wheels?.patches)wheels.meanAngularVelocity=wheels.meanAngularVelocity.vadd(this.angularVelocity).scale(.5);
    if(wheels)finishWheelSpins(wheels,endRate,dt);
    this.aabbNeedsUpdate=true;this.updateInertiaWorld(true);
  }
}
