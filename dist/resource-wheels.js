// The one wheel/contact solver used by driving, flight, and research fixtures.
// The mount coordinates are also used for the bump stops and nozzle datum.
import * as CANNON from './vendor/cannon-es.js';
import {axleWork,projectAxles} from './wheel-work.js';
import {roadWheelAngle,frontWheelSteer} from './vehicle-models.js';
import {circularWheelSupport} from './wheel-contact-envelope.js';
import {predictContactSlip} from './contact-friction.js';
import {constrainSteering} from './wheel-stop.js';
import {integrateWheel,lateralTireForce,limitLateralReturn,lateralElasticLimit,lateralWork,parkingReaction} from './tire-dynamics.js';
import {AUXILIARY_POWER_W,regenerationAcceptance,brakeBlend} from './energy-model.js';
const V=(x=0,y=0,z=0)=>new CANNON.Vec3(x,y,z),Y=V(0,1,0),Z=V(0,0,1);
export const WHEEL_LOCATIONS=Object.freeze([
  [-.89,.06,1.42],[.89,.06,1.42],[-.89,.06,-1.42],[.89,.06,-1.42]
].map(Object.freeze));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),plain=v=>({x:v.x,y:v.y,z:v.z});
const PARKING_SPEED_MPS=.18;
// A separate support query lets the regression compare contact geometry
// while running exactly the same suspension, brake, tyre and energy laws.
export function applyResourceWheels(dt,input,support=circularWheelSupport,deferPark=false) {
    const b=this.body,p=this.params,up=b.quaternion.vmult(Y);
    // Lateral sliding does not make a fast car slow: using only body-forward
    // speed made the steering envelope grow as beta grew. Use the complete
    // tangent-plane speed and the actual road's load-weighted contact grip.
    const planarSpeed=Math.sqrt(Math.max(0,b.velocity.lengthSquared()-b.velocity.dot(up)**2));
    const previousLoad=this.wheelStates.reduce((sum,w)=>sum+(w.contact?w.normalLoadN:0),0);
    const steeringMu=previousLoad>1?this.wheelStates.reduce((sum,w)=>sum+(w.contact?this._surfaceMu(w.contactPointWorld||b.position,w.contactNormalWorld?.y??1)*w.normalLoadN:0),0)/previousLoad:this._surfaceMu(b.position);
    const steerTarget=roadWheelAngle(input.steer,planarSpeed,p,steeringMu);
    const requested=this._steerCentre+clamp((steerTarget-this._steerCentre)*(1-Math.exp(-dt/.10)),-1.8*dt,1.8*dt);
    this._steerCentre=constrainSteering(this,requested,frontWheelSteer);
    const contacts=[],contactOnsets=[];
    for(let i=0;i<4;i++) {
      const mount=V(...WHEEL_LOCATIONS[i]),from=b.pointToWorldFrame(mount);
      const extension=p.suspensionRest+p.suspensionDroop;
      const ray=this._wheelRays[i],w=this.wheelStates[i],wasContact=w.contact,airTime=w.contactAirTimeS||0;
      w.steer=i<2?frontWheelSteer(this._steerCentre,mount.x):0;
      // A wheel can strike a curb or land before its suspension ray reports
      // support. Its collider must follow the same steering command in air.
      const stopQ=new CANNON.Quaternion();stopQ.setFromEuler(0,w.steer,Math.PI/2,'YXZ');b.shapeOrientations[this._wheelStopIndices[i]].copy(stopQ);b.aabbNeedsUpdate=true;
      const wheelForward=b.quaternion.vmult(V(Math.sin(w.steer),0,Math.cos(w.steer)));
      const hit=support(this.world,{mount:from,up,forward:wheelForward,radius:p.wheelRadius,minLength:p.suspensionMin-p.wheelRadius,maxLength:extension},ray);
      w.contactGeometry=hit?{...ray.wheelSupport}:null;
      const alignment=hit?ray.hitNormalWorld.dot(up):0;
      w.contactNormalWorld=hit?plain(ray.hitNormalWorld):plain(up);
      w.contactPointWorld=hit?plain(ray.hitPointWorld):null;w.contactObjectId=hit?ray.body?.userData?.id??null:null;
      const length=hit?ray.distance-p.wheelRadius:extension;
      w.contact=!!hit && length<=extension && alignment>.30;
      w.suspensionLength=clamp(length,p.suspensionMin,extension);
      w.position={x:mount.x,y:mount.y-w.suspensionLength,z:mount.z};w.normalLoadN=0;
      w.brakeDemandN=0;w.longitudinalForceN=0;w.lateralForceN=0;w.gripUse=0;
      w.lateralSpeedMps=null;w.longitudinalSpeedMps=null;w.lateralDemandN=0;w.rollingContactWeight=0;w.slipPowerW=0;w.surfaceId=null;w.surfaceMaterial=null;w.surfaceLabel=null;w.surfaceLabelEn=null;w.surfaceKind=null;w.opticalWetness=0;w.rollingTexture=1;w.contactNormalSpeedMps=0;
      if(!w.contact) { w.relaxedSlip=0;w.contactAirTimeS=airTime+dt;continue; }
      const relative=ray.hitPointWorld.vsub(b.position);
      const velocity=b.angularVelocity.cross(relative).vadd(b.velocity);
      const vn=velocity.dot(ray.hitNormalWorld);
      const compression=p.suspensionRest-length;
      const bump=Math.max(0,p.suspensionMin+.015-length);
      const spring=clamp((p.springRate*compression-p.suspensionDamping*vn+600000*bump)/Math.max(.4,alignment),0,b.mass*p.gravity*2.3);
      w.contact=spring>1;
      if(!w.contact){w.contactAirTimeS=airTime+dt;continue;}
      w.contactAirTimeS=0;w.contactNormalSpeedMps=vn;
      const surface=this._surfaceAt(w.contactPointWorld,ray.hitNormalWorld.y);
      w.surfaceId=surface?.surfaceId??'legacy-'+p.roadSurface;w.surfaceMaterial=surface?.materialId??p.roadSurface;w.surfaceLabel=surface?.label??({dry:'干沥青',wet:'全局湿路',split:'世界X分界'}[p.roadSurface]);w.surfaceLabelEn=surface?.labelEn??p.roadSurface;w.surfaceKind=surface?.kind??'asphalt';w.opticalWetness=surface?.opticalWetness??null;w.rollingTexture=surface?.rollingTexture??1;
      if(!wasContact&&airTime>=.06&&vn<-.18&&this.simTime>.15)contactOnsets.push({wheelId:w.id,normalSpeedMps:-vn,normalEnergyJ:.5*(b.mass/4)*vn*vn,normalImpulseNs:spring*dt});
      w.normalLoadN=spring;
      b.applyForce(ray.hitNormalWorld.scale(spring),relative);
      const forward=b.quaternion.vmult(V(Math.sin(w.steer),0,Math.cos(w.steer)));
      forward.vsub(ray.hitNormalWorld.scale(forward.dot(ray.hitNormalWorld)),forward);forward.normalize();
      const right=ray.hitNormalWorld.cross(forward);right.normalize();
      const vlong=velocity.dot(forward),vlat=velocity.dot(right);
      w.lateralSpeedMps=vlat;w.longitudinalSpeedMps=vlong;
      w.slipAngle=Math.atan2(vlat,Math.abs(vlong)+.6);
      contacts.push({w,relative,normal:ray.hitNormalWorld.clone(),forward,right,vlong,vlat});
    }
    this._contactCount=contacts.length;this._noteContactOnsets(contactOnsets);
    const totalLoad=Math.max(1,contacts.reduce((sum,c)=>sum+c.w.normalLoadN,0));
    this._motorForceN=0;this._regenForceN=0;
    let driveForce=this._hasPower&&input.brake<.01&&(this.mode==='drive'||contacts.length>0)?input.throttle*p.maxMotorForce:0;
    const speed=Math.abs(b.velocity.dot(b.quaternion.vmult(Z)));
    // Keep the existing 60/40 service-axle budgets. Sharing equal quarters
    // inside an axle overloaded the lightly loaded inside tire during a bend.
    // An unloaded wheel gets no extra share while its axle partner is grounded;
    // an entirely airborne axle retains its budget for braking wheel spin.
    const axleLoads=[this.wheelStates[0].normalLoadN+this.wheelStates[1].normalLoadN,this.wheelStates[2].normalLoadN+this.wheelStates[3].normalLoadN];
    const serviceShares=this.wheelStates.map((w,i)=>axleLoads[i>>1]>1?(i<2?.6:.4)*w.normalLoadN/axleLoads[i>>1]:(i<2?.30:.20));
    const pedal=Math.abs(input.throttle),pedalU=clamp((pedal-.010)/.010,0,1),pedalBlend=pedalU*pedalU*(3-2*pedalU);
    const liftOff=p.liftOffBraking!==false&&this._hasPower&&contacts.length?Math.min(p.brakeForce,p.regenForce,p.regenPower/Math.max(speed,1))*(1-pedalBlend):0;
    const serviceRequest=input.brake*p.brakeForce,totalBrakeRequest=Math.max(liftOff,serviceRequest);
    const charge=regenerationAcceptance(p,this._energyUsed,dt);
    const blend=brakeBlend({totalBrakeRequest,liftOff,serviceShares,wheels:this.wheelStates,
      totalLoad,charge,params:p,speed});
    const {regenDemands,serviceDemands}=blend;
    // A small brake-pedal movement must not release the existing low-speed
    // parking hold. Top-ups share only the unused vehicle brake budget.
    const parkTopUps=this.wheelStates.map((w,i)=>{
      const c=contacts.find(c=>c.w===w),holding=pedal<.010&&c&&Math.abs(c.vlong)<PARKING_SPEED_MPS;
      return holding?Math.max(0,p.brakeForce*serviceShares[i]-serviceDemands[i]-regenDemands[i]):0;
    });
    const parkSum=parkTopUps.reduce((sum,value)=>sum+value,0),parkScale=Math.min(1,Math.max(0,p.brakeForce-totalBrakeRequest)/Math.max(1e-12,parkSum));
    for(let i=0;i<4;i++)serviceDemands[i]+=parkTopUps[i]*parkScale;
    const poweredWheels=p.tractionAssist?this.wheelStates.filter(w=>w.contact):this.wheelStates;
    const motorSpeed=Math.max(speed,...poweredWheels.map(w=>Math.abs(w.angularVelocityRadS*p.wheelRadius)));
    const auxiliaryReserve=AUXILIARY_POWER_W+Math.max(this._fanLevel,Number(this.suctionEnabled))*p.fanPower;
    const batteryPower=Math.max(0,(p.batteryKWh-this._energyUsed)*3.6e6/dt-auxiliaryReserve);
    const motorPower=Math.min(p.motorPower,batteryPower*.9);
    driveForce=clamp(driveForce,-motorPower/Math.max(8,motorSpeed),motorPower/Math.max(8,motorSpeed));
    const pilotDriveForce=driveForce;
    let corneringDriveScale=1;
    if(p.tractionAssist&&contacts.length&&Math.abs(driveForce)>1){
      // Preserve lateral authority before wheelspin develops. The old TCS
      // regulated longitudinal slip alone and could spend the same friction
      // budget twice when W and A/D were held together. Reduce one common
      // motor request using the most constrained contact, preserving the
      // existing load shares; this never adds a yaw moment or modifies motion.
      const requestedAy=Math.min(planarSpeed*planarSpeed*Math.abs(Math.tan(steerTarget))/2.84,
        Math.min(p.steeringAccelG,.85*steeringMu)*p.gravity*Math.abs(input.steer));
      for(const c of contacts){
        const index=this.wheelStates.indexOf(c.w),capacity=this._surfaceMu(c.w.contactPointWorld,c.w.contactNormalWorld?.y??1)*c.w.normalLoadN;
        const corner=(index<2?p.cornerStiffnessFront:p.cornerStiffnessRear)*Math.pow(Math.max(1,c.w.normalLoadN)/5500,.9);
        const currentDemand=Math.abs(Math.tanh(corner*c.w.slipAngle/Math.max(1,capacity))*capacity);
        const lateralDemand=Math.max(currentDemand,c.w.normalLoadN*requestedAy/p.gravity);
        // A 6% command reserve at full steering covers transient load changes.
        // Straight-line drive retains the complete existing torque budget.
        const commandCapacity=capacity*(1-.06*Math.abs(input.steer));
        const longitudinalLimit=Math.sqrt(Math.max(0,commandCapacity*commandCapacity-lateralDemand*lateralDemand));
        corneringDriveScale=Math.min(corneringDriveScale,longitudinalLimit/Math.max(1,Math.abs(driveForce)*c.w.normalLoadN/totalLoad));
      }
      driveForce*=corneringDriveScale;
    }
    // Bound the speed of every point of the car, not just one slow tyre
    // during a fast pivot or an oblique impact.
    const settled=contacts.length>0&&driveForce===0&&
      b.velocity.length()+b.boundingRadius*b.angularVelocity.length()<PARKING_SPEED_MPS&&
      this.wheelStates.every(w=>Math.abs(w.angularVelocityRadS*p.wheelRadius)<PARKING_SPEED_MPS)&&
      serviceDemands.some(x=>x>0)&&regenDemands.every(x=>x===0);
    // One axle torque/power budget is normalized across all four wheels. With
    // TCS, unloaded wheels are cut rather than receiving an additional quarter
    // of the already distributed grounded budget. Without TCS the fixed 25%
    // shares allow real airborne spin and waste part of the available power.
    const rawShares=this.wheelStates.map(w=>p.tractionAssist?(w.contact?w.normalLoadN/totalLoad:0):.25);
    const shareScale=1/Math.max(1,rawShares.reduce((sum,value)=>sum+value,0));
    const shares=rawShares.map(value=>value*shareScale),totalTorque=driveForce*p.wheelRadius;
    const {lateralElasticJ,excessLateralReturnJ,excessLongitudinalReturnJ}=this._driveAccounting;
    this._driveAccounting={torqueBudgetNm:Math.abs(pilotDriveForce*p.wheelRadius),requestedTorqueNm:0,postTcsTorqueNm:0,actualTorqueNm:0,
      mechanicalPowerLimitW:motorPower,mechanicalPowerW:0,electricalPowerW:0,mechanicalWorkJ:0,electricalWorkJ:0,
      powerLimited:false,airbornePolicy:p.tractionAssist?'unloaded-drive-cut':'equal-four-wheel-shares',shares:[...shares],corneringDriveScale,corneringTractionActive:corneringDriveScale<.98,steeringSurfaceMu:steeringMu,steeringSpeedMps:planarSpeed,
      brakeMechanicalWorkJ:0,liftOffBrakeMechanicalWorkJ:0,electricalRecoveredWorkJ:0,rollingLossWorkJ:0,motorBrakingWorkJ:0};
    // A parked vehicle has no drive power or generator work (the latter
    // fades to zero below 0.5 m/s). In that case we can wait until the fan,
    // aero and actuators are known before balancing the tangential loads.
    // There is one tyre solve and one charge update per integration slice.
    if(excessLongitudinalReturnJ>0)this._driveAccounting.excessLongitudinalReturnJ=excessLongitudinalReturnJ;
    if(excessLateralReturnJ>0)this._driveAccounting.excessLateralReturnJ=excessLateralReturnJ;
    const loads={dt,contacts,totalLoad,settled,charge,blend,shares,totalTorque,pilotDriveForce,lateralElasticJ};
    if(settled&&deferPark)return ()=>solveWheelLoads.call(this,loads);
    solveWheelLoads.call(this,loads);
}

function solveWheelLoads({dt,contacts,totalLoad,settled,charge,blend,shares,totalTorque,pilotDriveForce,lateralElasticJ}){
    const b=this.body,p=this.params,accounting=this._driveAccounting;
    const {corneringDriveScale,mechanicalPowerLimitW:motorPower}=accounting;
    const {regenDemands,serviceDemands,regenShares}=blend;
    const contactByWheel=new Map(contacts.map(c=>[c.w,c]));
    const n=Math.max(1,contacts.length),g=this.world.gravity;
    const step=b._wheelStep;
    step.axles=[];
    if(!settled)predictContactSlip(this,contacts,dt);
    const freeAcceleration=g.vadd(b.force.scale(b.invMass));
    for(let i=0;i<4;i++) {
      const w=this.wheelStates[i],c=contactByWheel.get(w),effectiveMass=b.mass/n;
      const driveTorque=totalTorque*shares[i],maxDrivePowerW=motorPower*shares[i];
      const regenMechanicalPowerW=charge.mechanicalPowerW*regenShares[i];
      const regenMechanicalEnergyJ=charge.mechanicalEnergyJ*regenShares[i];
      accounting.requestedTorqueNm+=Math.abs(driveTorque);
      w.serviceBrakeDemandN=serviceDemands[i];w.regenBrakeDemandN=regenDemands[i];w.brakeDemandN=serviceDemands[i]+regenDemands[i];
      w.corneringDriveScale=corneringDriveScale;w.corneringTractionActive=!!c&&corneringDriveScale<.98&&Math.abs(pilotDriveForce*shares[i])>1;
      const previousJ=lateralElasticJ?.[i]??0;
      // A free wheel with no shaft load only transports angular momentum.
      // Keep the substages local to this slice, never in a replay snapshot.
      const rows=c||driveTorque||w.brakeDemandN?[]:null;
      const axle={w,i,rows,patch:c,maxDrivePowerW,regenMechanicalPowerW,regenMechanicalEnergyJ,angle:0};
      step.axles.push(axle);
      if(rows)step.projectAxles=projectAxles;
      if(!c){
        // An unloaded patch has no remaining shear capacity. Book its
        // relaxation even if none of the four wheels still touches ground.
        w.slipPowerW=previousJ/dt;this._tireDissipationJ+=previousJ;
        // Free wheels retain spin and respond to axle/brake torque. Rotation is
        // never inferred from chassis speed, including immediately after lift.
        axle.predicted=integrateWheel(w,{dt,rows,vlong:0,normalLoadN:0,mu:0,lateralForceN:0,
          driveTorqueNm:driveTorque,maxDrivePowerW,brakeTorqueNm:w.brakeDemandN*p.wheelRadius,regenTorqueNm:w.regenBrakeDemandN*p.wheelRadius,regenMechanicalPowerW,regenMechanicalEnergyJ,
          radius:p.wheelRadius,inertia:p.wheelInertia,effectiveMass,absEnabled:false,tcsEnabled:p.tractionAssist});
        w.longitudinalForceN=0;w.lateralForceN=0;w.gripUse=0;w.slipRatio=null;continue;
      }
      const mu=this._surfaceMu(w.contactPointWorld,w.contactNormalWorld?.y??1),capacity=mu*w.normalLoadN;
      const corner=(i<2?p.cornerStiffnessFront:p.cornerStiffnessRear)*Math.pow(Math.max(1,w.normalLoadN)/5500,.9);
      const relaxation=clamp(p.tireRelaxationLength/(Math.abs(c.vlong)+.8),.008,.25);
      w.relaxedSlip+=(w.slipAngle-(w.relaxedSlip||0))*(1-Math.exp(-dt/relaxation));
      // A stationary, braked wheel can carry a static tangential reaction.
      // Use normal-load shares so a cross slope does not saturate a lightly
      // loaded wheel before the others. Rolling tyres retain their existing
      // equivalent mass. The grip circle and actual brake torque still apply.
      const canHold=settled&&w.brakeDemandN>0;
      const patchMass=canHold?b.mass*w.normalLoadN/totalLoad:effectiveMass;
      const parking=canHold?parkingReaction({
        mass:patchMass,dt,patchLong:c.vlong,patchLat:c.vlat,
        centreLong:b.velocity.dot(c.forward),centreLat:b.velocity.dot(c.right),
        freeLong:freeAcceleration.dot(c.forward),freeLat:freeAcceleration.dot(c.right)
      }):null;
      // On a uniform grade the support normals have no component along
      // the road. At a kerb they can already carry some of the weight
      // projected onto another tyre's tangent. Credit only the remaining
      // gravity load. Do not cancel transient spring forces or add a
      // lateral drive on a flat surface.
      const grade=g.dot(c.right);
      const load=clamp(freeAcceleration.dot(c.right),Math.min(0,grade),Math.max(0,grade));
      const lateralContact=parking??lateralTireForce({dt,vlong:c.vlong,vlat:c.vlat,normalLoadN:w.normalLoadN,mu,cornerStiffness:corner,relaxedSlip:w.relaxedSlip,effectiveMass:patchMass,gravityLateral:load});
      w.lateralDemandN=lateralContact.forceN;w.rollingContactWeight=lateralContact.rollingWeight;
      // Apply one continuous work constraint across creep and rolling.
      // Static parking solves its own two-axis reaction instead.
      const lateral=!canHold?
        limitLateralReturn(w.lateralDemandN,previousJ,patchMass,dt,c.vlat,load):w.lateralDemandN;
      // A brake torque distribution is not an ABS. Each wheel below has real
      // rotational inertia, contact reaction torque and a slip regulator that
      // releases/reapplies its requested pressure after measured wheel slip.
      // TCS only releases its already budgeted torque; it never creates a new pool.
      // The pedal first takes over the existing lift-off deceleration, then
      // adds service braking. max(R, S) is continuous and nondecreasing in S;
      // its smooth allocation crossfade never adds R on top of the 42 kN cap.
      // The implicit solver attributes actual midpoint work to the motor.
      // SOC/charge limits are enforced inside each wheel substep; friction
      // supplies the remaining passive torque, without adding brake demand.
      const brake=w.brakeDemandN;
      const result=integrateWheel(w,{dt,rows,spinShift:c.spinShift,vlong:c.vlong,normalLoadN:w.normalLoadN,mu,lateralForceN:lateral,
        driveTorqueNm:driveTorque,maxDrivePowerW,brakeTorqueNm:brake*p.wheelRadius,regenTorqueNm:w.regenBrakeDemandN*p.wheelRadius,regenMechanicalPowerW,regenMechanicalEnergyJ,
        rollingTorqueNm:w.normalLoadN*.011*p.wheelRadius,
        radius:p.wheelRadius,inertia:p.wheelInertia,effectiveMass:patchMass,holdLongN:parking?.holdLongN,gravityLong:(canHold?freeAcceleration:g).dot(c.forward),absEnabled:p.absEnabled,tcsEnabled:p.tractionAssist});
      w.tcsActive||=w.corneringTractionActive;
      const flong=result.longitudinalForceN,flat=result.lateralForceN;
      w.longitudinalForceN=flong;w.lateralForceN=flat;w.gripUse=capacity?Math.hypot(flong,flat)/capacity:0;
      axle.predicted=result;
      b.applyForce(c.forward.scale(flong).vadd(c.right.scale(flat)),c.relative);
      // The contact moment acts on the complete vehicle. MomentumBody
      // redistributes the resulting momentum between chassis and axles.
      c.index=i;c.previousJ=previousJ;
      c.ceilingJ=lateralElasticLimit({corner,capacity,relaxation,vlong:c.vlong,relaxedSlip:w.relaxedSlip,
        rollingWeight:w.rollingContactWeight,demand:w.lateralDemandN,delivered:flat});
    }
    for(const c of step.axles){
      c.initial=c.w.angularVelocityRadS;
      accounting.postTcsTorqueNm+=Math.abs(c.w.postTcsTorqueRequestNm);
    }
    if(contacts.length)step.patches=contacts;
    accounting.chargePowerLimitW=charge.electricalPowerW;
    accounting.chargeLimitReason=charge.reason;
    axleWork(this,step,dt,false);
}

// Work of the applied patch wrench at its original moment arm. The implicit
// per-wheel velocity predicts a force. Only the complete chassis advance
// knows the effect of the other tyres, body rotation and remaining loads.
// A brief return of lateral work from the lagged tyre is not negative heat.
export function settleTireWork(sim,step,dt){
  if(step?.axles)axleWork(sim,step,dt,true);
  if(!step?.patches||!step.meanVelocity)return;
  const a=sim._driveAccounting;
  for(const {w,relative,forward,right,treadWorkJ,index,previousJ,ceilingJ} of step.patches){
    const velocity=step.meanAngularVelocity.cross(relative);
    velocity.vadd(step.meanVelocity,velocity);
    const longitudinalJ=treadWorkJ-w.longitudinalForceN*velocity.dot(forward)*dt;
    const lateralJ=-w.lateralForceN*velocity.dot(right)*dt;
    const {stored,heat:sideHeat,excess}=lateralWork(previousJ,lateralJ,ceilingJ);
    if(stored>0)(a.lateralElasticJ??=[0,0,0,0])[index]=stored;
    if(excess>0)a.excessLateralReturnJ=(a.excessLateralReturnJ??0)+excess;
    // The frozen contact force can also give back longitudinal work,
    // especially at an impact. This law has no longitudinal spring.
    if(longitudinalJ<0)a.excessLongitudinalReturnJ=(a.excessLongitudinalReturnJ??0)-longitudinalJ;
    const heat=Math.max(0,longitudinalJ)+sideHeat;
    w.slipPowerW=heat/dt;sim._tireDissipationJ+=heat;
  }
}

