// Reduced longitudinal brush/sliding law coupled to an independent rotating
// wheel. The implicit local contact solve prevents the stiff low-speed tire
// from creating energy. This is an engineering approximation, not OEM data.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const CREEP_RATE_PER_S=24;
// Bound the gravity cancellation when moving uphill, including the
// transition between the two-axis parking and lateral-only creep laws.
const creepAdjustment=(power,speed2,dt)=>speed2&&dt?clamp(-power/speed2-CREEP_RATE_PER_S,0,1/dt-CREEP_RATE_PER_S):0;
export function regularizedSlip(omega,v,radius,regularization=.75){return(omega*radius-v)/Math.max(regularization,Math.abs(v),Math.abs(omega*radius));}
export function longitudinalTireForce(slip,capacity){
  const a=Math.abs(slip),slide=1-.22*clamp((a-.16)/.74,0,1);
  return capacity*Math.tanh(slip*15)*slide;
}
// Static creep and a rolling tyre describe the same contact. Blend their force
// laws across 1.5–4.5 m/s rather than changing branches at exactly 3 m/s. The
// smoothstep has zero derivative at both ends; the combined-slip solver below
// still bounds the delivered vector by mu * Fz. This is a low-order contact
// approximation, not a second source of grip or a velocity constraint.
export function lateralTireForce({dt=0,vlong,vlat,normalLoadN,mu,cornerStiffness,relaxedSlip,effectiveMass,gravityLateral=0}){
  const capacity=Math.max(0,normalLoadN*mu),u=clamp((Math.abs(vlong)-1.5)/3,0,1),rollingWeight=u*u*(3-2*u);
  // Resolve the tangential gravity load in the parking approximation
  // only. A rolling tyre must develop side force from measured slip.
  const rate=CREEP_RATE_PER_S+creepAdjustment(vlat*gravityLateral,vlat*vlat,dt);
  const creep=-effectiveMass*(rate*vlat+gravityLateral);
  const rolling=-Math.tanh(cornerStiffness*relaxedSlip/Math.max(1,capacity))*capacity;
  return {forceN:creep+(rolling-creep)*rollingWeight,rollingWeight};
}
// In the rolling small-angle model, tau*U*z is a shear displacement
// for the relaxed slip angle z. Its force integral is proportional to
// log(cosh(C*z/P)). Scale by the delivered rolling share. This is a
// recoverable energy ceiling, not an extra force or a source of work.
export function lateralElasticLimit({corner,capacity,relaxation,vlong,relaxedSlip,rollingWeight,demand,delivered}){
  if(!(corner>0&&capacity>0&&rollingWeight>0&&demand&&delivered))return 0;
  const shape=Math.max(1,capacity),x=Math.abs(corner*relaxedSlip/shape);
  const logCosh=x<1e-4?.5*x*x:x+Math.log1p(Math.exp(-2*x))-Math.LN2;
  const length=relaxation*(Math.abs(vlong)+.6);
  const share=rollingWeight*Math.min(1,Math.abs(delivered/demand));
  return share*length*capacity*shape*logCosh/corner;
}
// The local wheel model advances a patch with mass m at constant force.
// A lateral impulse j may give back at most the shear energy already held:
// j * (v + h*a/2 + j/(2m)) <= E. Project the requested lateral force onto
// this interval before sharing grip with the longitudinal solve. The full
// chassis velocity may differ. Measure its actual work independently.
export function limitLateralReturn(force,stored,mass,dt,speed,acceleration){
  const requested=force*dt,free=speed+.5*dt*acceleration;
  if(requested*(free+.5*requested/mass)<=stored)return force;
  const sign=Math.sign(force),v=sign*free,q=Math.sqrt(v*v+2*stored/mass);
  const limit=v>=0?(stored>0?2*stored/(q+v):0):mass*(q-v);
  return sign*limit/dt;
}

// A changing load, compound slip or contact loss can change that ceiling.
// The stored energy cannot exceed the work actually available. A sudden
// motion reversal can still return more work than the lag model holds.
// Preserve this as a separate defect, never as negative heat.
export function lateralWork(previous,absorbed,ceiling){
  const available=previous+absorbed;
  return {stored:clamp(available,0,ceiling),heat:Math.max(0,available-ceiling),excess:Math.max(0,-available)};
}

// Static load cancellation with a damped approach to rest. Against an
// opposing slope the fixed creep gain alone could add energy to a locked
// tyre sliding uphill. Remove the driving component along centre motion,
// up to the impulse needed to stop in this slice. Leave the local angular
// part damped: trying to stop four independent rotating patches in one
// step overconstrains a diagonally parked car. No body state is assigned.
export function parkingReaction({mass,dt,patchLong,patchLat,centreLong,centreLat,freeLong,freeLat}){
  const speed2=centreLong**2+centreLat**2;
  const power=centreLong*freeLong+centreLat*freeLat;
  const extra=creepAdjustment(power,speed2,dt);
  return {
    holdLongN:-mass*(CREEP_RATE_PER_S*patchLong+freeLong+extra*centreLong),
    forceN:-mass*(CREEP_RATE_PER_S*patchLat+freeLat+extra*centreLat),rollingWeight:0
  };
}

export function integrateWheel(w,{dt,spinShift=0,vlong,normalLoadN,mu,lateralForceN,driveTorqueNm,brakeTorqueNm,regenTorqueNm=0,rollingTorqueNm=0,radius,inertia,effectiveMass,gravityLong=0,holdLongN=null,absEnabled=true,tcsEnabled=true,maxDrivePowerW=Infinity,regenMechanicalPowerW=Infinity,regenMechanicalEnergyJ=Infinity,rows=null}){
  const n=Math.max(1,Math.ceil(dt*600)),h=dt/n,capacity=Math.max(0,normalLoadN*mu);
  let speed=vlong,impulse=0,latImpulse=0,brakeEnergy=0,regenBrakeEnergy=0,rollingBrakeEnergy=0,tireEnergy=0,driveWork=0,motorBrakingWork=0,actualDrive=0,actualBrake=0,actualRegenBrake=0,actualRollingBrake=0,postTcsRequest=0;
  w.angularVelocityRadS??=0;w.absPressure??=1;w.tcsFactor??=1;
  // Work in the predicted post-impact bearing frame. Only torque impulses
  // change absolute spin. Return rows and angle in the initial frame so
  // MomentumBody can apply the actual jump once the coupled solve finishes.
  const startingOmega=w.angularVelocityRadS;
  let omega=startingOmega+spinShift;
  let treadWorkJ=0;
  w.absActive=false;w.tcsActive=false;w.drivePowerLimited=false;
  w.requestedDriveTorqueNm=driveTorqueNm;w.allocatedDrivePowerW=Number.isFinite(maxDrivePowerW)?Math.max(0,maxDrivePowerW):null;
  // Near rest, the longitudinal and transverse reactions share the same
  // first-order creep decay and the same contact circle. Each wheel still
  // has to supply the torque required for that solution. Using the entire
  // requested vector avoids favouring either axis on a diagonal slope.
  const canHold=holdLongN!==null&&driveTorqueNm===0&&brakeTorqueNm>0;
  const hold=canHold?holdLongN:0;
  const staticScale=canHold?Math.min(1,capacity/Math.max(1e-12,Math.hypot(hold,lateralForceN))):0;
  for(let i=0;i<n;i++){
    const slip=regularizedSlip(omega,speed,radius),direction=Math.sign(speed)||Math.sign(omega)||Math.sign(driveTorqueNm)||1;
    const brakingSlip=-slip*direction,drivingSlip=slip*(Math.sign(driveTorqueNm)||direction);
    if(absEnabled&&brakeTorqueNm>1&&Math.abs(speed)>1.2){
      // Model-aware ABS. Use the known contact capacity and the same
      // combined-slip circle as the torque solve. For constant braking slip
      // k, omega=(1-k)v/r. The balance torque therefore includes both
      // the tyre moment and the wheel's angular deceleration. Measured slip
      // error requests a 25 ms correction; pressure releases faster than it
      // builds. This ideal-grip controller can only reduce the pedal request.
      const target=.14,peak=longitudinalTireForce(target,capacity);
      const limited=peak*Math.min(1,capacity/Math.max(1e-12,Math.hypot(peak,lateralForceN)));
      const decel=limited/effectiveMass-direction*gravityLong;
      const balance=limited*radius+inertia*(1-target)*decel/radius-rollingTorqueNm;
      const correction=inertia*Math.abs(speed)*(target-brakingSlip)/(radius*.025);
      const requested=clamp((balance+correction)/brakeTorqueNm,0,1);
      const response=requested<w.absPressure?.005:.012;
      w.absPressure+=(requested-w.absPressure)*(-Math.expm1(-h/response));
    }else w.absPressure=1;
    if(tcsEnabled&&Math.abs(driveTorqueNm)>1&&Math.abs(omega*radius)>1){
      const rate=drivingSlip>.13?-35*(drivingSlip-.13):5*(.13-drivingSlip);
      w.tcsFactor=clamp(w.tcsFactor+rate*h,.025,1);
    }else w.tcsFactor=1;
    let drive=driveTorqueNm*w.tcsFactor;
    postTcsRequest+=drive*h;
    // Bound *actual midpoint work*, including spin acceleration during this
    // substep. A beginning-of-step P/omega cap alone exceeds the power limit
    // as the wheel accelerates. The friction circle bounds |contact torque|;
    // passive brakes cannot increase |omega|. Thus this analytic upper bound
    // is conservative for every force considered by the implicit contact solve:
    // |T| (|omega0| + h (|T| + mu Fz r)/(2 I)) <= allocated power.
    // Every wheel receives a share of ONE vehicle budget before this solve;
    // unused power is not silently reassigned while solving another wheel.
    if(Number.isFinite(maxDrivePowerW)){
      const power=Math.max(0,maxDrivePowerW),a=h/(2*inertia),b=Math.abs(omega)+a*capacity*radius;
      const limit=power>0?2*power/(b+Math.sqrt(b*b+4*a*power)):0;
      if(Math.abs(drive)>limit){drive=Math.sign(drive)*limit;w.drivePowerLimited=true;}
    }
    const brake=brakeTorqueNm*w.absPressure+rollingTorqueNm;
    const omega0=omega;
    const dir=Math.sign(omega0),toRest=inertia*Math.abs(omega0);
    const contact=force=>{
      // During this trial the drive and tread torques are constant. Resolve
      // rolling resistance and the brakes as a Coulomb load. After stopping
      // the wheel can hold, or restart in the other direction. One signed
      // brake impulse at the end can do positive work across that reversal.
      const torque=drive-force*radius,decelerating=brake-dir*torque;
      const stop=dir!==0&&brake>0&&h*decelerating>toRest?toRest/decelerating:h;
      const free=omega0+h*torque/inertia;
      const omega=stop<h?(h-stop)*(torque-clamp(torque,-brake,brake))/inertia:
        Math.sign(free)*Math.max(0,Math.abs(free)-h*brake/inertia);
      const v=speed+h*(force/effectiveMass+gravityLong);
      const raw=longitudinalTireForce(regularizedSlip(omega,v,radius),capacity);
      const scale=Math.min(1,capacity/Math.max(1e-12,Math.hypot(raw,lateralForceN)));
      // Higher trial force slows the tread and accelerates the patch.
      // Mean slip decreases, so F * meanSlip >= 0 defines an interval
      // containing zero. If the endpoint law asks for a force outside
      // that interval, bracket towards zero. No extra root solve.
      const mean=stop<h?(.5/h)*(omega0*stop+omega*(h-stop)):.5*(omega0+omega);
      const meanSlip=radius*mean-(speed+v)*.5;
      return{omega,v,force:raw*meanSlip<0?0:raw*scale,lateral:lateralForceN*scale,meanSlip,stop};
    };
    const exactRest=omega0===0&&speed===0&&drive===0&&gravityLong===0;
    const brakeCanHold=canHold&&contact(hold*staticScale).omega===0;
    let lo=-capacity,hi=capacity;
    if(capacity&&!exactRest&&!brakeCanHold)for(let k=0;k<18;k++){
      const mid=(lo+hi)*.5,requested=contact(mid).force;
      if(mid===requested){lo=hi=mid;break;}
      if(mid>requested)hi=mid;else lo=mid;
    }
    // Zero is exact at rest; bisection brackets otherwise introduce a tiny
    // force when both angular and translational initial velocities are zero.
    let fx=brakeCanHold?hold*staticScale:capacity&&!exactRest?(lo+hi)*.5:0;
    let next=contact(fx);
    if(!brakeCanHold&&fx*next.meanSlip<0){
      // The final bracket straddles zero work. Keep its admissible end.
      fx=fx>0?lo:hi;next=contact(fx);
    }
    const {stop}=next,split=stop>0&&stop<h;
    omega=next.omega;
    tireEnergy+=Math.max(0,fx*next.meanSlip)*h;
    // Split the work quadrature at standstill. Both parts share the same
    // drive and contact force. Brake torque can change sign there.
    for(let part=0;part<(split?2:1);part++){
      const span=split?(part?h-stop:stop):h;
      const midOmega=.5*(split?(part?omega:omega0):omega0+omega);
      const appliedBrake=split?(part?clamp(drive-fx*radius,-brake,brake):dir*brake):
        clamp(inertia*omega0/h+drive-fx*radius,-brake,brake);
      w.rotation+=(midOmega-spinShift)*span;
      const passiveWork=Math.max(0,appliedBrake*midOmega)*span;
      // Attribute the actual passive impulse after ABS and wheel stopping, not
      // the unapplied command. These fractions do not change the force solve.
      let regenFraction=brake>0?clamp(regenTorqueNm,0,brakeTorqueNm)*w.absPressure/brake:0;
      // Cap the negative motor work after ABS, stopping and the implicit contact
      // solve. No tyre slip work, requested torque or chassis-energy estimate is
      // credited. Unaccepted motor torque is an equal friction-brake top-up.
      const rollingFraction=brake>0?rollingTorqueNm/brake:0;
      if(rows)rows.push({mid:midOmega-spinShift,h:span,request:drive*span,drive:drive*span,brake:appliedBrake*span,
        provisionalBrake:appliedBrake*span,tread:fx*radius*span,regenFraction,rollingFraction});
      const proposed=passiveWork*regenFraction;
      const accepted=Math.min(proposed,Math.max(0,regenMechanicalPowerW)*span,
        Math.max(0,regenMechanicalEnergyJ-regenBrakeEnergy));
      regenFraction=passiveWork>0?accepted/passiveWork:0;
      brakeEnergy+=passiveWork;regenBrakeEnergy+=passiveWork*regenFraction;rollingBrakeEnergy+=passiveWork*rollingFraction;
      actualRegenBrake+=Math.abs(appliedBrake)*regenFraction*span;
      actualRollingBrake+=Math.abs(appliedBrake)*rollingFraction*span;
      // Signed rolling-surface work. The vehicle solve uses it with the
      // actual chassis patch motion after integrating all external forces.
      treadWorkJ+=fx*radius*midOmega*span;
      // Opposing axle torque removes wheel work even when it is not routed to
      // the regenerative-brake channel. Keep that sink explicit; it cannot be
      // counted as battery recovery without a generator/charge allocation.
      driveWork+=Math.max(0,drive*midOmega)*span;
      motorBrakingWork+=Math.max(0,-drive*midOmega)*span;
      actualDrive+=drive*span;actualBrake+=Math.abs(appliedBrake)*span;
    }
    // The root solve has finite tolerance. Enforce the remaining lateral
    // budget against the force actually integrated, so that tolerance cannot
    // create a friction-circle overshoot at the contact patch.
    const fy=brakeCanHold?lateralForceN*staticScale:next.lateral;
    const lateral=Math.sign(fy)*Math.min(Math.abs(fy),Math.sqrt(Math.max(0,capacity*capacity-fx*fx)));
    impulse+=fx*h;latImpulse+=lateral*h;speed=next.v;
    w.absActive||=w.absPressure<.98;w.tcsActive||=w.tcsFactor<.98;
  }
  w.angularVelocityRadS=omega-spinShift;
  w.slipRatio=regularizedSlip(omega,speed,radius);w.contactSpeedMps=vlong;w.surfaceMu=mu;
  w.driveTorqueNm=actualDrive/dt;w.brakeTorqueNm=actualBrake/dt;w.tireReactionTorqueNm=-impulse/dt*radius;
  w.regenBrakeTorqueNm=actualRegenBrake/dt;w.rollingBrakeTorqueNm=actualRollingBrake/dt;w.serviceBrakeTorqueNm=Math.max(0,w.brakeTorqueNm-w.regenBrakeTorqueNm-w.rollingBrakeTorqueNm);
  w.postTcsTorqueRequestNm=postTcsRequest/dt;w.driveMechanicalPowerW=driveWork/dt;
  w.wheelEnergyJ=.5*inertia*w.angularVelocityRadS**2;
  return{endSpeedMps:speed,longitudinalForceN:impulse/dt,lateralForceN:latImpulse/dt,brakeEnergyJ:brakeEnergy,regenBrakeEnergyJ:regenBrakeEnergy,rollingBrakeEnergyJ:rollingBrakeEnergy,tireEnergyJ:tireEnergy,treadWorkJ,driveWorkJ:driveWork,motorBrakingWorkJ:motorBrakingWork,spinMomentumChangeNms:inertia*(w.angularVelocityRadS-startingOmega)};
}
