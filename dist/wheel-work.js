// Wheel velocities in integrateWheel were predicted at a fixed carrier rate.
// The body solve changes that rate. For a slice, add the mean carrier shift
// to all its tyre substages. This preserves the wheel's total relative work
// J (W1 - W0) (sigma0 + sigma1) / 2 exactly, including after a rigid impact.
// W is absolute axial speed. sigma is spin relative to the bearing.
import {regularizedSlip} from './tire-dynamics.js';

function passive(request,freeMidpointImpulse){
  // Keep as much of the predicted signed brake impulse as can oppose
  // the true relative motion. No passive load may drive a wheel.
  return request>=0?Math.min(request,Math.max(0,freeMidpointImpulse)):
    Math.max(request,Math.min(0,freeMidpointImpulse));
}

export function projectAxles(step,endRate){
  let changed=false;
  const J=step.J;
  for(const c of step.axles){
    if(!c.rows)continue;
    const {w,rows}=c,begin=step.start[c.i];
    const carrier=endRate.x*Math.cos(w.steer)-endRate.z*Math.sin(w.steer);
    const shift=.5*(begin.bodyRate-carrier+begin.kick);
    let correction=0,angle=0;
    for(const r of rows){
      // The tyre impulse is already in Cannon's applied wrench. Hold it
      // fixed and only reduce internal torques. At trial motor impulse d
      // and brake impulse b, relative midpoint speed is
      // u + (d - request + provisionalBrake - b)/(2 J).
      const u=r.mid+shift+correction,cap=c.maxDrivePowerW*r.h;
      const available=r.provisionalBrake+2*J*u;
      let d=r.request,b=passive(r.provisionalBrake,available);
      if(d*(u+.5*(r.provisionalBrake-b)/J)>cap){
        // In the driving direction x=|d|, solve x (v + x/(2 J)) = P h.
        // The alternate root avoids cancellation for a positive v.
        const sign=Math.sign(d),v=sign*(u+.5*(r.provisionalBrake-b-r.request)/J);
        const speed=Math.sqrt(v*v+2*cap/J);
        const limit=v>=0?2*cap/(v+speed):J*(speed-v);
        d=sign*Math.min(Math.abs(d),limit);
        b=passive(r.provisionalBrake,available+d-r.request);
      }
      r.drive=d;r.brake=b;
      const du=(d-r.request+r.provisionalBrake-b)/J;
      angle+=(correction+.5*du)*r.h;
      correction+=du;
    }
    c.angle=angle;
    const next=c.initial+correction;
    if(Math.abs(w.angularVelocityRadS-next)>1e-13+16*Number.EPSILON*Math.abs(next)){
      w.angularVelocityRadS=next;
      changed=true;
    }
  }
  return changed;
}

function relativeWork(c,shift,J,dt){
  const {w,rows}=c;
  let driveWorkJ=0,motorBrakingWorkJ=0,brakeEnergyJ=0,regenBrakeEnergyJ=0,rollingBrakeEnergyJ=0,treadWorkJ=0;
  let driveImpulse=0,regenImpulse=0,rollingImpulse=0,brakeImpulse=0;
  let correction=0;
  for(const r of rows){
    const du=(r.drive-r.request+r.provisionalBrake-r.brake)/J;
    const u=r.mid+shift+correction+.5*du;
    correction+=du;
    const work=r.drive*u,passiveJ=Math.max(0,r.brake*u);
    const regen=Math.min(passiveJ*r.regenFraction,c.regenMechanicalPowerW*r.h,
      Math.max(0,c.regenMechanicalEnergyJ-regenBrakeEnergyJ));
    driveWorkJ+=Math.max(0,work);motorBrakingWorkJ+=Math.max(0,-work);
    brakeEnergyJ+=passiveJ;regenBrakeEnergyJ+=regen;
    rollingBrakeEnergyJ+=r.rollingFraction*passiveJ;treadWorkJ+=r.tread*u;
    regenImpulse+=passiveJ>0?Math.abs(r.brake)*regen/passiveJ:0;
    rollingImpulse+=Math.abs(r.brake)*r.rollingFraction;
    driveImpulse+=r.drive;brakeImpulse+=Math.abs(r.brake);
    if(r.drive!==r.request)w.drivePowerLimited=true;
  }
  w.driveTorqueNm=driveImpulse/dt;w.brakeTorqueNm=brakeImpulse/dt;
  w.driveMechanicalPowerW=driveWorkJ/dt;
  w.regenBrakeTorqueNm=regenImpulse/dt;
  w.rollingBrakeTorqueNm=rollingImpulse/dt;
  w.serviceBrakeTorqueNm=Math.max(0,w.brakeTorqueNm-w.regenBrakeTorqueNm-w.rollingBrakeTorqueNm);
  w.rotation+=c.angle;
  return {driveWorkJ,motorBrakingWorkJ,brakeEnergyJ,regenBrakeEnergyJ,rollingBrakeEnergyJ,treadWorkJ};
}

// The predictor reserves electrical energy for the motor before the fan and
// auxiliary loads are evaluated. Only the post-impulse solution is posted
// to the battery, brake losses and tyre work. Power and charge headroom
// were allocated once, per wheel, from the start-of-slice battery.
export function axleWork(sim,step,dt,final){
  const a=sim._driveAccounting,p=sim.params;
  let mechanicalJ=0,heatJ=0,brakeJ=0,regenJ=0,rollingJ=0;
  let motorTorque=0,regenTorque=0,absoluteTorque=0,retardingTorque=0;
  for(const c of step.axles){
    const {w,patch}=c;
    const r=final&&c.rows?relativeWork(c,step.start[c.i].shift,step.J,dt):c.predicted;
    if(patch){
      patch.treadWorkJ=r.treadWorkJ;
      retardingTorque+=w.brakeTorqueNm;
      if(final)w.slipRatio=regularizedSlip(w.angularVelocityRadS,c.predicted.endSpeedMps,p.wheelRadius);
    }
    mechanicalJ+=r.driveWorkJ;heatJ+=r.motorBrakingWorkJ;brakeJ+=r.brakeEnergyJ;
    regenJ+=r.regenBrakeEnergyJ;rollingJ+=r.rollingBrakeEnergyJ;
    motorTorque+=w.driveTorqueNm;regenTorque+=w.regenBrakeTorqueNm;absoluteTorque+=Math.abs(w.driveTorqueNm);
    a.powerLimited||=w.drivePowerLimited;
  }
  a.totalRetardingForceN=retardingTorque/p.wheelRadius;
  a.mechanicalWorkJ=mechanicalJ;a.mechanicalPowerW=mechanicalJ/dt;a.actualTorqueNm=absoluteTorque;
  a.electricalWorkJ=mechanicalJ/.9;a.electricalPowerW=a.electricalWorkJ/dt;
  a.motorBrakingWorkJ=heatJ;a.motorBrakingPowerW=heatJ/dt;
  a.brakeMechanicalWorkJ=brakeJ;a.rollingLossWorkJ=rollingJ;
  a.regenMechanicalWorkJ=regenJ;a.liftOffBrakeMechanicalWorkJ=regenJ;
  a.electricalRecoveredWorkJ=regenJ*p.regenEfficiency;a.regenConversionLossJ=regenJ-a.electricalRecoveredWorkJ;
  a.frictionBrakeWorkJ=Math.max(0,brakeJ-regenJ-rollingJ);a.chargePowerW=a.electricalRecoveredWorkJ/dt;
  sim._motorForceN=motorTorque/p.wheelRadius;sim._regenForceN=regenTorque/p.wheelRadius;
  sim._motorWork=a.electricalWorkJ;
  if(final){
    sim._brakeDissipationJ+=a.frictionBrakeWorkJ+a.regenConversionLossJ;
    sim._energyUsed=Math.max(0,Math.min(p.batteryKWh,sim._energyUsed+(a.electricalWorkJ-a.electricalRecoveredWorkJ)/3.6e6));
  }
}
