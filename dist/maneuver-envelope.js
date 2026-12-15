import {sampleRollManeuver} from './vehicle-models.js';
import {valveSlice} from './nozzle-supply.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const DT=1/240;

// Auxiliary power alone. Stock and extreme mirror-mounted test runs take
// up to 6.69 s on a level road. Keep 8 s at minimum plus any longer model
// prediction. Motor work and wind can still invalidate this necessary check.
export function maneuverPowerHorizonS(launchS,rotationS,arrestS){
  return Math.max(8,launchS+rotationS+arrestS+1.5);
}

// Predict the vertical impulse of the differential lift that produces a
// roll/pitch torque. The inverted coast gets gravity only. The old launch
// speed used only the coast time and could drive the wheels into the road
// after an otherwise successful turn at high g or with long lift arms.
export function planRotationLaunch(sim,{profile,pitch,below,grounded,netAccel,minimumRotationClearanceM}){
  const {params:p,body:b}=sim,duration=profile.durationS;
  // With zero net side and axial force, the opposing jets also act on
  // the roll lever. Pitch compensation passes through the centre of mass.
  // Lever is moment per body-Y newton, not the outlet's projected radius.
  const jet=sim._nozzles[0],axis=pitch?'z':'x',arm=jet.position[axis];
  const offset=(pitch?0:sim._nozzles[4].position.y)-jet.position.y;
  const cant=jet.direction[axis],lever=Math.abs(arm+offset*cant/jet.direction.y);
  // Gas impulse for the main jet plus the lateral or axial counter-thrust.
  // The available budget is already measured in useful vertical impulse.
  const counterFlow=1+Math.abs(cant);
  const inertia=pitch?b.inertia.x:b.inertia.z;
  const n=pitch?240:200,dt=duration/n,upper=[];
  let y=0,v=0,topY=0,topV=0;
  for(let i=0;i<n;i++){
    const sample=sampleRollManeuver(profile,(i+.5)*dt);
    const vertical=inertia*Math.abs(sample.accelerationRadS2)*Math.cos(sample.angleRad)/(b.mass*lever);
    const accel=vertical-p.gravity,positiveOnly=Math.max(0,vertical)-p.gravity;
    y+=(v+.5*accel*dt)*dt;v+=accel*dt;
    topY+=(topV+.5*positiveOnly*dt)*dt;topV+=positiveOnly*dt;
    upper.push(topY);
  }
  // Project the current road plane along actual horizontal velocity.
  // Use the controller's acceleration cap, two valve time constants, and
  // the turn-exit attitude tolerance as an explicit braking allowance.
  const normal=below?.normal,roadMps=normal?.y>.7?-(normal.x*b.velocity.x+normal.z*b.velocity.z)/normal.y:0;
  const startHeight=grounded?minimumRotationClearanceM:Math.max(minimumRotationClearanceM,below?.distance??b.position.y);
  const decel=Math.min(netAccel,2*p.gravity),clearance=.60+minimumRotationClearanceM*Math.sin(.35);
  const margin=speed=>{
    const closing=Math.max(0,roadMps-v-speed);
    return startHeight+y+(speed-roadMps)*duration-clearance-2*p.valveRiseTime*closing-closing**2/(2*decel);
  };
  const nominal=p.gravity*profile.cruiseS*.5+(pitch?1.8:1.55);
  let launchVelocity=nominal;
  if(margin(nominal)<0){
    let lo=nominal,hi=nominal-margin(nominal)/duration;
    for(let k=0;k<22;k++){
      const mid=(lo+hi)/2;
      if(margin(mid)<0)lo=mid;else hi=mid;
    }
    launchVelocity=hi;
  }
  const rotationPeak=upper.reduce((peak,base,i)=>Math.max(peak,base+launchVelocity*dt*(i+1)),0);
  return {lever,counterFlow,launchVelocity,estimatedVy:v+launchVelocity,estimatedY:y+launchVelocity*duration,rotationPeak,
    braking:{roadMps,decelerationMps2:decel,nominalMarginM:margin(nominal),plannedMarginM:margin(launchVelocity),extraLaunchMps:launchVelocity-nominal}};
}

export function maneuverLaunchForce(mass,gravity,verticalSpeed,launchVelocity,launchAcceleration,forceLimit){
  return Math.min(forceLimit,mass*(gravity+clamp((launchVelocity-verticalSpeed)*8,0,launchAcceleration)));
}
export function landingDescentSpeed(clearance){
  return -Math.max(.30,Math.min(7,Math.sqrt(2*1.5*Math.max(0,clearance-.40))));
}

// A nominal vertical prediction with explicit engineering reserves. It is
// independent of the live solver and never writes the vehicle's state. The
// lift/rotation/landing equations are the same reduced physical relationships
// used by the maneuver controller; the coupled differential-jet force is not
// treated as free vertical lift while inverted.
export function createManeuverEnvelope(sim,plan,defaultParameters){
  const b=sim.body,p=sim.params,below=sim.traceSurface(b.position,{x:0,y:-1,z:0},220),wind=sim.getWind();
  const local=b.quaternion.conjugate().vmult(b.velocity),up=b.quaternion.vmult({x:0,y:1,z:0});
  const reasons=[];
  // The reduced model is enabled only for the default physics configuration.
  // Single-parameter research samples do not validate combinations or the
  // continuous parameter space. Keep one explicit comparison with the actual
  // kernel defaults, instead of an expanding list of special allowed cases.
  const differences=Object.entries(defaultParameters??{}).filter(([key,value])=>p[key]!==value)
    .map(([key,expected])=>({key,expected,actual:p[key]}));
  // Configurable actuation and payload also change the climb and recovery
  // trajectories. The calibrated roof corridor applies only to the stock car.
  for(const [key,expected] of [['liftArmX',.59],['liftArmZ',1.42],['liftCantXDeg',0],['liftCantZDeg',0],['payloadKg',0]]){
    const actual=p[key]??expected;
    if(actual!==expected&&!differences.some(d=>d.key===key))differences.push({key,expected,actual});
  }
  const parameterDomain={policy:'default-physics-only',differences};
  if(!defaultParameters)reasons.push('default-parameter-baseline-required');
  else if(differences.length)reasons.push('custom-physics-parameters-outside-validated-domain');
  if(sim._observationConfig?.enabled)reasons.push('ideal-control-observation-required');
  if(sim._fanLevel>.01||sim._nozzles.some(n=>n.force>1)||sim._wing?.deployment>.01)reasons.push('settled-actuator-state-required');
  if(!plan.originGrounded||sim._contactCount!==4)reasons.push('four-wheel-ground-start-required');
  if(!below||below.normal.y<Math.cos(Math.PI/180))reasons.push('approximately-level-support-required');
  if(up.y<Math.cos(3*Math.PI/180)||b.angularVelocity.length()>.15||Math.abs(b.velocity.y)>.3)reasons.push('settled-upright-start-required');
  if(Math.abs(local.x)>.5||Math.abs(sim._lastInput?.steer??0)>.08||Math.hypot(b.velocity.x,b.velocity.z)>35)reasons.push('straight-driving-envelope-required');
  if((wind?.speedMps??0)+(wind?.gustMps??0)>.1)reasons.push('still-air-required');
  if(sim._nozzleFault&&sim._nozzleFault.scale<1)reasons.push('healthy-nozzles-required');
  if(p.supplyMode!=='bench')reasons.push('constant-supply-required');
  if(p.valveRiseTime>.09||p.valveFallTime>.06)reasons.push('valve-response-outside-validated-range');
  const summary={model:'phase-envelope-1',kind:plan.name,active:reasons.length===0,fallbackReasons:reasons,parameterDomain,
    scope:'Nominal 1D force/valve prediction plus measured engineering reserves; not a mathematical upper bound or collision certificate.'};
  if(reasons.length)return {summary,samples:[]};

  const horizonS=5,timeReserveS=4*Math.max(p.valveRiseTime,p.valveFallTime)+.1,heightReserveM=.75,attitudeReserveRad=10*Math.PI/180;
  const groundY=b.position.y-below.distance,restHeight=Math.max(.52,b.position.y-groundY),mass=b.mass;
  const inertia=plan.name==='pitch'?b.inertia.x:b.inertia.z,lever=plan.name==='pitch'?Math.abs(sim._nozzles[0].position.z):Math.abs(sim._nozzles[0].position.x);
  const maxForce=sim._availableLiftForce(),samples=[],transitions={launchS:0};
  let height=b.position.y-groundY,velocity=b.velocity.y,force=sim._nozzles.filter(n=>n.kind==='lift').reduce((a,n)=>a+(n.valveEndN??n.force),0),phase='climb',phaseTime=0,angle=0;
  const upperExtent=angle=>{
    const sin=Math.sin(angle),cos=Math.cos(angle),axis=plan.name==='pitch'?{x:0,y:cos,z:sin}:{x:sin,y:cos,z:0};
    let top=0;
    for(let i=0;i<4;i++){
      const o=b.shapeOffsets[i],h=b.shapes[i].halfExtents;
      top=Math.max(top,o.x*axis.x+o.y*axis.y+o.z*axis.z+Math.abs(axis.x)*h.x+Math.abs(axis.y)*h.y+Math.abs(axis.z)*h.z);
    }
    // Include both bump-stop colliders and fully extended tyre positions.
    // A bounding sphere conservatively covers steering and tyre shoulders.
    for(let i=0;i<4;i++){
      const o=b.shapeOffsets[sim._wheelStopIndices[i]],r=Math.hypot(p.wheelRadius,.1325);
      for(const y of [o.y,.06-p.suspensionRest-p.suspensionDroop])top=Math.max(top,o.x*axis.x+y*axis.y+o.z*axis.z+r);
    }
    return top;
  };
  const record=timeS=>{
    let top=0;
    for(const offset of [-attitudeReserveRad,0,attitudeReserveRad])top=Math.max(top,upperExtent(angle+offset));
    samples.push({timeS,cgHeightM:height,upperHeightM:height+top,phase});
  };
  record(0);
  for(let i=1;i<=Math.ceil(horizonS/DT);i++){
    phaseTime+=DT;let desired;
    if(phase==='climb'){
      desired=maneuverLaunchForce(mass,p.gravity,velocity,plan.launchVelocity,plan.launchAccelerationMps2,maxForce);
      if(height>=plan.minimumRotationClearanceM&&velocity>=plan.launchVelocity-.25){phase='rotate';phaseTime=0;transitions.rotateS=i*DT;}
    }else if(phase==='rotate'){
      const sample=sampleRollManeuver(plan.profile,phaseTime);angle=sample.angleRad;
      desired=inertia*Math.abs(sample.accelerationRadS2)/lever;
      if(phaseTime>=plan.profile.durationS){phase='land';phaseTime=0;angle=0;transitions.landS=i*DT;}
    }else{
      const clearance=Math.max(0,height-.60),descent=landingDescentSpeed(clearance);
      desired=mass*(p.gravity+clamp((descent-velocity)*8,-p.gravity*.95,p.gravity*2));
    }
    desired=clamp(desired,0,maxForce);
    const valve=valveSlice(force,desired,maxForce,DT,p);
    force=valve.endN;
    const dv=(valve.meanN*Math.cos(angle)/mass-p.gravity)*DT;
    height+=(velocity+.5*dv)*DT;velocity+=dv;
    // Unilateral ground support in this prediction. Real suspension and
    // contact still decide the actual landing, including bounce or failure.
    if(height<restHeight){height=restHeight;velocity=Math.max(0,velocity);if(phase==='land')transitions.supportS??=i*DT;}
    record(i*DT);
  }
  Object.assign(summary,{horizonS,stepS:DT,timeReserveS,heightReserveM,attitudeReserveDeg:10,transitions,
    nominalPeakCgHeightM:Math.max(...samples.map(s=>s.cgHeightM)),nominalPeakUpperHeightM:Math.max(...samples.map(s=>s.upperHeightM)),
    omitted:'Full thrust allocation/tracking, horizontal force drift, wind, variable gas mass/pressure, changing support planes and future pilot changes.'});
  if(!transitions.landS){summary.active=false;summary.fallbackReasons.push('nominal-rotation-did-not-finish');}
  return {summary,samples,initialCgHeightM:b.position.y-groundY};
}

export function envelopeClearanceAt(envelope,timeS,stationHalfTimeS=0){
  const {summary,samples,initialCgHeightM}=envelope;
  if(!summary.active)return null;
  const radius=summary.timeReserveS+stationHalfTimeS,start=clamp(Math.floor((timeS-radius)/DT),0,samples.length-1),end=clamp(Math.ceil((timeS+radius)/DT),0,samples.length-1);
  let top=0;
  for(let i=start;i<=end;i++)top=Math.max(top,samples[i].upperHeightM);
  return top+summary.heightReserveM-initialCgHeightM;
}
