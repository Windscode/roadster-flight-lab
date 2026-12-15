import {isolatedMassKg,usesIsolation} from './tank-state.js';

// Shared reduced regulator map for the actual valves, authority display and
// maneuver/hover estimates. All pressures are absolute bar. With no positive
// chamber-to-ambient pressure difference, a passive nozzle cannot deliver
// thrust or drain the tank. This is not a measured production nozzle map.
export function nozzlePressureFactor(pressureBar,regulatorBar,ambientPressureBar){
  if(![pressureBar,regulatorBar,ambientPressureBar].every(Number.isFinite)||ambientPressureBar<0||regulatorBar<=ambientPressureBar)return 0;
  return Math.max(0,Math.min(1,(pressureBar-ambientPressureBar)/(regulatorBar-ambientPressureBar)));
}

export function availablePressureFactor(params,pressureBar){
  if(usesIsolation(params.gasModel)&&params.supplyMode!=='bench'&&pressureBar<=params.regulatorBar)return 0;
  return nozzlePressureFactor(pressureBar,params.regulatorBar,params.ambientPressureBar);
}

// Exact integral of a first-order valve over a constant-command slice.
// force(t) = command + (start-command) exp(-t/tau). The endpoint seeds the
// next slice. Only the time average may generate impulse or consume gas here.
export function valveSlice(startN,commandN,maximumN,dt,p){
  const start=Math.min(maximumN,Math.max(0,startN));
  const command=Math.min(maximumN,Math.max(0,commandN));
  if(start===command)return {meanN:start,endN:start};
  const x=dt/(command>start?p.valveRiseTime:p.valveFallTime);
  const open=-Math.expm1(-x);
  return {
    meanN:Math.min(maximumN,Math.max(0,command+(start-command)*open/x)),
    endN:Math.min(maximumN,Math.max(0,start+(command-start)*open))
  };
}

// The equivalent constant mass for a slice of constant thrust and flow is
// the logarithmic mean of the endpoint masses. With no other force this gives
// exactly delta-v = ve * log(M_before / M_after), including tiny gas pulses.
export function dischargeStepMass(beforeKg,takeKg){
  // A closing valve can have a subnormal tail. Below one machine unit
  // the vehicle mass cannot change, and take/before could underflow to 0.
  if(takeKg<=Number.EPSILON*beforeKg)return beforeKg;
  return takeKg/(-Math.log1p(-takeKg/beforeKg));
}

// During a discharge slice P/P0 = (m/m0)^k, before heat flows back from the tank.
// Only mass above ambient equilibrium can escape through a passive valve.
export function deliverableGasMass(params,mass,pressureBar,requestedKg){
  if(requestedKg<=0||mass<=0||pressureBar<=params.ambientPressureBar)return 0;
  if(usesIsolation(params.gasModel)){
    if(pressureBar<=params.regulatorBar)return 0;
    return Math.min(requestedKg,Math.max(0,mass-isolatedMassKg(params)));
  }
  const exponent=params.gasModel==='adiabatic'?params.gasGamma:1;
  const drop=(pressureBar-params.ambientPressureBar)/pressureBar;
  // Concavity gives a cheap lower bound far from cutoff, including normal driving.
  if(requestedKg<=mass*drop/exponent)return requestedKg;
  const available=mass*(-Math.expm1(Math.log1p(-drop)/exponent));
  return Math.min(requestedKg,available);
}
