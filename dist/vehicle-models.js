export const MODEL_VERSION='2.0.0';
import {liftAxis} from './assembly.js';
import {usesIsolation,chargedMassKg,feedTemperatureK,dryAirState,isolatedMassKg} from './tank-state.js';
import {availablePressureFactor} from './nozzle-supply.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
// Reduced engineering models. Parameters are explicit hypotheses, not OEM data.
export function rearWingPose(deployment){
 const u=clamp(deployment,0,1),incidenceRad=.25*u,position={x:0,y:.325+.30*u,z:-2.065};
 return{position,incidenceRad,applicationPoint:{x:0,y:position.y-.05*Math.sin(incidenceRad),z:position.z+.05*Math.cos(incidenceRad)}};
}
// Quasi-steady 2D rear section. The caller supplies the velocity at the
// application point in body coordinates (relative to the moving air).
// Lift is perpendicular to section flow. In reverse, only drag remains.
export function rearWingLoad(p,deployment,section,target={}){
  const speed=Math.hypot(section.y,section.z);
  const uy=speed?section.y/speed:0,uz=speed?section.z/speed:0;
  const dynamicPressurePa=.5*p.airDensity*speed*speed;
  const load=dynamicPressurePa*p.wingAreaM2*deployment;
  const lift=load*p.wingDownforceCoefficient*Math.max(0,uz)**2;
  const dragN=load*p.wingDragCoefficient;
  const forceBody={x:0,y:-lift*uz-dragN*uy,z:lift*uy-dragN*uz};
  target.dynamicPressurePa=dynamicPressurePa;
  target.dragN=dragN;
  target.downforceN=lift*Math.max(0,uz);
  target.forceBody=forceBody;
  target.relativePowerW=forceBody.y*section.y+forceBody.z*section.z;
  return target;
}
// Ackermann front-wheel angles for the 2.84 m wheelbase; x is signed
// lateral offset from the vehicle centre. Rear wheels remain unsteered.
export function frontWheelSteer(centreRad, offsetX){
  if(centreRad===0)return 0;
  const radius=2.84/Math.tan(Math.abs(centreRad));
  return Math.sign(centreRad)*Math.atan(2.84/(radius-Math.sign(centreRad)*offsetX));
}
export function roadWheelAngle(input,speed,p,surfaceMu=p.tireMu*(p.roadSurface==='wet'?p.wetGripMultiplier:1)){
 // A road wheel needs both geometric curvature and a small tyre-slip angle.
 // The old pure bicycle-angle cap fell below two degrees at ordinary highway
 // speed, even before the compliant tyres could develop their target force.
 // Use the selected lateral-acceleration envelope, bounded by available grip, with the
 // front/rear slip difference from the inverse nonlinear corner stiffness law.
 // These are steering references only: the contact solver still decides grip.
 const mu=Math.max(.01,surfaceMu),lateralG=Math.min(p.steeringAccelG,.85*mu);
 const load=(p.dryMass+Math.max(0,chargedMassKg(p)))*p.gravity/4;
 const front=Math.max(1,p.cornerStiffnessFront)*Math.pow(Math.max(1,load)/5500,.9);
 const rear=Math.max(1,p.cornerStiffnessRear)*Math.pow(Math.max(1,load)/5500,.9);
 const utilization=Math.min(.85,lateralG/mu);
 const requiredSlip=load*mu*Math.atanh(utilization);
 const slip=Math.max(0,requiredSlip*(1/front-1/rear));
 const max=p.steeringAssist?Math.min(.49,Math.atan(2.84*lateralG*p.gravity/(speed*speed+4))+slip):.49;
 return clamp(input,-1,1)*max;
}
// Preserve the 3.11/3.12 pilot-envelope profile for explicit historical
// recomputation. New X actions use the separately declared quick-roll profile
// below; comfort sliders must not silently slow the automatic maneuver.
export function rollManeuverProfile(p,angleRad=2*Math.PI){
 const acceleration=p.angularAccelerationDegS2*Math.PI/180;
 const rate=Math.min(p.rollRateDegS*Math.PI/180,Math.sqrt(angleRad*acceleration));
 const ramp=rate/acceleration,cruise=Math.max(0,(angleRad-rate*ramp)/rate);
 return{kind:'pilot-rate-envelope',angleRad,rateRadS:rate,accelerationRadS2:acceleration,rampS:ramp,cruiseS:cruise,durationS:2*ramp+cruise};
}
// Acceleration occupies the upright quarter-turns; the inverted half-turn
// is a 0.5 s constant-rate coast. These are reference commands, never a body
// state override. The existing pressure/valve/nozzle allocator remains binding.
export function quickRollManeuverProfile(){
 return{...rollManeuverProfile({rollRateDegS:360,angularAccelerationDegS2:720}),kind:'quick-roll-1'};
}
export function sampleRollManeuver(profile,timeS){
 const t=clamp(timeS,0,profile.durationS),a=profile.accelerationRadS2,r=profile.rampS,w=profile.rateRadS;
 if(t>=profile.durationS)return{angleRad:profile.angleRad,rateRadS:0,accelerationRadS2:0};
 if(t<r)return{angleRad:.5*a*t*t,rateRadS:a*t,accelerationRadS2:a};
 if(t<r+profile.cruiseS)return{angleRad:.5*a*r*r+w*(t-r),rateRadS:w,accelerationRadS2:0};
 const remaining=profile.durationS-t;
 return{angleRad:profile.angleRad-.5*a*remaining*remaining,rateRadS:a*remaining,accelerationRadS2:-a};
}
export function nozzleExhaustVelocity(p,pressureBar,temperatureK){
 if(p.nozzleModel==='constant')return p.exhaustVelocity;
 const chamber=Math.min(p.regulatorBar,pressureBar),ratio=clamp(p.ambientPressureBar/Math.max(chamber,p.ambientPressureBar),0,1);
 const feedK=feedTemperatureK(p,pressureBar,temperatureK);
 const energy=2*p.gasGamma/(p.gasGamma-1)*287.05*Math.max(1,feedK)*(1-ratio**((p.gasGamma-1)/p.gasGamma));
 return Math.max(.1,p.nozzleVelocityEfficiency*Math.sqrt(Math.max(0,energy)));
}
// Quasi-static level hover. Integrate in discharged mass, independently of
// the 120 Hz controller. With constant ve, dt = ve/g * log(Mstart/Mend).
// An optional electrical horizon limits usable impulse. The uncapped gas
// horizon is retained so an external supply can be distinguished from power.
export function hoverBudget(p,gasMass,temperatureK,powerSeconds=Infinity,{balancedFactor=1,weakScale=1,yawRatio=0}={}){
 const c=liftAxis(p).y;
 const supported=(pressure,m)=>4*p.liftNozzleMax*c*balancedFactor*availablePressureFactor(p,pressure)>=(p.dryMass+m)*p.gravity;
 // A level hover uses total lift W/c. If one corner cannot carry W/(4c),
 // the excess on the opposite diagonal requires compensating side flow.
 // Convert the actual exhaust speed to useful vertical impulse per kg.
 const effectiveSpeed=(pressure,temperature,m)=>{
   const ve=nozzleExhaustVelocity(p,pressure,temperature);
   if(yawRatio===0||weakScale===1)return ve*c;
   const weight=(p.dryMass+m)*p.gravity,total=weight/c;
   const weak=p.liftNozzleMax*weakScale*availablePressureFactor(p,pressure);
   return ve*weight/(total+yawRatio*Math.max(0,total-4*weak));
 };
 const empty={seconds:0,gasSeconds:0,impulseNs:0};
 if(p.supplyMode==='bench'){
   if(!supported(p.initialPressureBar,gasMass))return empty;
   return{seconds:powerSeconds,gasSeconds:Infinity,impulseNs:powerSeconds*(p.dryMass+gasMass)*p.gravity};
 }
 if(usesIsolation(p.gasModel)){
   const residual=isolatedMassKg(p);
   if(gasMass<=residual||!supported(dryAirState(p,gasMass).pressureBar,gasMass))return empty;
   // Integrate to isolation without counting the trapped residual. The
   // regulated branch has constant force capacity and a variable exhaust speed.
   let m=gasMass,gasSeconds=0,impulseNs=0;
   const bins=40;
   for(let i=1;i<=bins;i++){
     const end=gasMass-(gasMass-residual)*i/bins;
     const mid=dryAirState(p,(m+end)*.5);
     const ve=effectiveSpeed(mid.pressureBar,mid.temperatureK,(m+end)*.5);
     const dt=ve*Math.log1p((m-end)/(p.dryMass+end))/p.gravity;
     if(powerSeconds>gasSeconds){
       const take=gasSeconds+dt<=powerSeconds?m-end:
         (p.dryMass+m)*(-Math.expm1(-p.gravity*(powerSeconds-gasSeconds)/ve));
       impulseNs+=take*ve;
     }
     gasSeconds+=dt;m=end;
   }
   return {seconds:Math.min(powerSeconds,gasSeconds),gasSeconds,impulseNs};
 }
 const pressureScale=287.05/(p.tankLitres*100);
 if(gasMass<=0||!supported(gasMass*temperatureK*pressureScale,gasMass))return empty;
 const ambient=p.gasTemperatureK,k=p.gasGamma-1,thermal=p.gasModel==='adiabatic';
 let m=gasMass,T=temperatureK,gasSeconds=0,impulseNs=0;
 function slice(endMass){
   const midMass=(m+endMass)*.5;
   const logRatio=Math.log1p((m-endMass)/(p.dryMass+endMass));
   let midT=ambient;
   if(thermal){
     // Half adiabatic discharge, heat return, half discharge. Recompute
     // the step duration with the midpoint state including half the heat.
     midT=T*(midMass/m)**k;
     const trial=effectiveSpeed(midMass*midT*pressureScale,midT,midMass)*logRatio/p.gravity;
     midT+=(ambient-midT)*(-Math.expm1(-trial/(2*p.tankThermalTime)));
   }
   const ve=effectiveSpeed(midMass*midT*pressureScale,midT,midMass);
   const dt=ve*logRatio/p.gravity;
   const endT=thermal?T*(endMass/m)**k+
     (ambient*(endMass/midMass)**k-T*(endMass/m)**k)*(-Math.expm1(-dt/p.tankThermalTime)):ambient;
   return{dt,ve,endT,holds:supported(endMass*endT*pressureScale,endMass)};
 }
 // Smaller bins near the unregulated tail. A bisection ends exactly at
 // loss of static support instead of crediting one whole extra mass bin.
 const bins=48;
 for(let i=1;i<=bins;i++){
   let next=gasMass*((bins-i)/bins)**2,step=slice(next);
   const cutoff=!step.holds;
   if(cutoff){
     let low=next,high=m;
     for(let j=0;j<18;j++){
       const mid=(low+high)*.5;
       if(slice(mid).holds)high=mid;else low=mid;
     }
     next=high;step=slice(next);
   }
   if(powerSeconds>gasSeconds){
     const availableS=powerSeconds-gasSeconds;
     const take=step.dt<=availableS?m-next:(p.dryMass+m)*(-Math.expm1(-p.gravity*availableS/step.ve));
     impulseNs+=take*step.ve;
   }
   gasSeconds+=step.dt;T=step.endT;m=next;
   if(cutoff)break;
 }
 return{seconds:Math.min(gasSeconds,powerSeconds),gasSeconds,impulseNs};
}
