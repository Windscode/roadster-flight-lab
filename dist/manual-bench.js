// Calculations shared with the car. A manual illustration must not become
// a second simulator with different parameter defaults or discharge laws.
import {DEFAULT_PARAMS} from './physics.js';
import {STOCK,DESIGNS,buildDesign,assessDesign} from './design-study.js';
import {chargedMassKg,isolatedMassKg,dryAirState} from './tank-state.js';
import {nozzleExhaustVelocity,hoverBudget,rearWingLoad,rearWingPose} from './vehicle-models.js';

export function tankCase(initialPressureBar,tankLitres,gasModel){
  if(!['ideal50','heos'].includes(gasModel))throw RangeError('50 bar isolation required');
  const design={...STOCK,initialPressureBar,tankLitres};
  const p={...DEFAULT_PARAMS,...buildDesign(design,'finite',gasModel).params};
  const full=chargedMassKg(p),left=isolatedMassKg(p),released=full-left;
  const points=Array.from({length:65},(_,k)=>{
    const x=released*k/64,{pressureBar,temperatureK}=dryAirState(p,full-x);
    return {x,pressureBar,temperatureK,ve:nozzleExhaustVelocity(p,pressureBar,temperatureK)};
  });
  return {full,left,released,points,mass:p.dryMass+full,gasModel,
    hoverS:hoverBudget(p,full,p.gasTemperatureK).gasSeconds};
}
export function wingCase(speedKmh,deployment){
  if(!Number.isFinite(speedKmh)||Math.abs(speedKmh)>300||!Number.isFinite(deployment)||deployment<0||deployment>1)
    throw RangeError('wing example bounds');
  const velocity={x:0,y:0,z:speedKmh/3.6};
  const load=rearWingLoad(DEFAULT_PARAMS,deployment,velocity),pose=rearWingPose(deployment);
  const {applicationPoint:p}=pose,{forceBody:f}=load;
  return {speedKmh,deployment,load,pose,pitchNm:p.y*f.z-p.z*f.y};
}
export function trimCase(design,available,cantX){
  if(!['stock','sprint','compact'].includes(design))throw RangeError('unknown design');
  const input={...DESIGNS[design],liftCantXDeg:cantX};
  const {trim,kg,balancedRatio}=assessDesign(input,available,'finite','heos');
  const lift=trim.nozzles.filter(n=>n.id.startsWith('lift-'));
  const side=trim.nozzles.filter(n=>n.id.startsWith('roll-')).reduce((n,r)=>n+r.forceN,0);
  return {trim,kg,balancedRatio,side,lift,weightN:trim.requestedWrench[1],input};
}
export function brakeSpec(speedKmh,initialSoc,roadSurface){
  return {kind:'brake',speedKmh,initialSoc,params:{roadSurface}};
}
export function brakeCurve(run){
  const points=run.rows.filter(row=>row.time>=.5-1e-8);
  const stop=run.metrics.stop;
  const {tireMu,roadSurface,wetGripMultiplier,gravity}=run.appliedParams;
  const mu=tireMu*(roadSurface==='wet'?wetGripMultiplier:1);
  const speed=stop?.entrySpeedKmh??points[0].speed;
  const duration=stop?.confirmedAt??Infinity;
  const curve=points.filter(row=>row.time<=duration+1e-7)
    .map(row=>({x:Math.max(0,row.time-.5),speed:Math.max(0,row.speed)}));
  return {curve,mu,stop,idealM:(speed/3.6)**2/(2*mu*gravity),speed};
}
