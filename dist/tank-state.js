import {DRY_AIR_SPEC as spec, DRY_AIR_GRID as grid} from './dry-air-table.js';

// HEOS is an optional, insulated storage model with an explicit isolation
// pressure. Air below that point stays on the vehicle and supplies no impulse.
// Normal duty still uses the lower-cost perfect-gas model with wall heating.
// Matched controls for the real-gas study share the charge envelope,
// adiabatic walls, fixed regulator and isolation policy. The reservoir
// equation of state and feed properties are the independent variable.
export const usesIsolation=model=>model==='heos'||model==='ideal50';
export const AIR_MODELS=Object.freeze(['adiabatic','isothermal','ideal50','heos']);
export function validateTankModel(p){
  if(!AIR_MODELS.includes(p.gasModel))throw RangeError('Unknown tank model');
  if(usesIsolation(p.gasModel)&&(
    p.gasTemperatureK!==spec.initialK||p.regulatorBar!==spec.stopBar||p.gasGamma!==1.4||
    !(p.initialPressureBar>=spec.firstBar&&p.initialPressureBar<=spec.lastBar)||
    !(Number.isFinite(p.tankLitres)&&p.tankLitres>0))){
    throw RangeError('Dry air requires a 100–600 bar charge at 293.15 K and a 50 bar regulator and gamma=1.4.');
  }
  return p;
}

const sqrtStop=Math.sqrt(spec.stopBar);
const cache=new WeakMap();
function isentrope(p){
  const known=cache.get(p);
  if(known?.initial===p.initialPressureBar&&known?.litres===p.tankLitres)return known;
  validateTankModel(p);
  const x=(p.initialPressureBar-spec.firstBar)/spec.stepBar;
  const i=Math.min(Math.floor(x),grid.length-2),weight=x-i;
  const a=grid[i],b=grid[i+1],points=new Float64Array(a.length);
  for(let j=0;j<points.length;j++)points[j]=(a[j]+(b[j]-a[j])*weight)/spec.divisor;
  const volume=p.tankLitres*.001;
  const curve={points,initial:p.initialPressureBar,litres:p.tankLitres,
    step:(Math.sqrt(p.initialPressureBar)-sqrtStop)/spec.slices,
    initialKg:points[spec.slices*3]*volume,residualKg:points[0]*volume,volume};
  cache.set(p,curve);
  return curve;
}

export function chargedMassKg(p){
  return p.gasModel==='heos'?isentrope(p).initialKg:
    p.initialPressureBar*1e5*(p.tankLitres/1000)/(287.05*p.gasTemperatureK);
}

export function isolatedMassKg(p){
  if(p.gasModel==='ideal50'){
    validateTankModel(p);
    return chargedMassKg(p)*(p.regulatorBar/p.initialPressureBar)**(1/p.gasGamma);
  }
  return p.gasModel==='heos'?isentrope(p).residualKg:0;
}

export function dryAirState(p,mass){
  if(p.gasModel==='ideal50'){
    const full=chargedMassKg(p);
    // Follow the analytical Poisson relation down to the identical
    // cutoff. Enforce the endpoint exactly to avoid a floating-point leak.
    const left=isolatedMassKg(p),fraction=Math.min(1,Math.max(left,mass)/full);
    return {
      pressureBar:mass<=left+1e-10?p.regulatorBar:p.initialPressureBar*fraction**p.gasGamma,
      temperatureK:p.gasTemperatureK*fraction**(p.gasGamma-1)
    };
  }
  const {points,initial,initialKg,residualKg,volume,step}=isentrope(p);
  if(mass<=residualKg+1e-10)return {pressureBar:spec.stopBar,temperatureK:points[1]};
  if(mass>=initialKg)return {pressureBar:initial,temperatureK:spec.initialK};
  const density=mass/volume;
  let low=0,high=spec.slices;
  while(high-low>1){
    const mid=(high+low)>>1;
    if(points[mid*3]<density)low=mid;else high=mid;
  }
  const j=low*3;
  const f=(density-points[j])/(points[j+3]-points[j]);
  return {
    pressureBar:(sqrtStop+(low+f)*step)**2,
    temperatureK:points[j+1]+(points[j+4]-points[j+1])*f
  };
}

// Pressure is absolute. HEOS expands through a fixed regulator at constant
// specific enthalpy. The downstream nozzle still has its own reduced model.
export function feedTemperatureK(p,pressureBar,tankK){
  if(p.gasModel!=='heos')return tankK;
  const {points,step}=isentrope(p);
  const u=Math.min(spec.slices,Math.max(0,(Math.sqrt(pressureBar)-sqrtStop)/step));
  const index=Math.min(spec.slices-1,Math.floor(u)),j=index*3+2;
  return points[j]+(points[j+3]-points[j])*(u-index);
}

export function supplyPressureBar(p,mass,temperature){
  if(p.supplyMode==='bench')return p.initialPressureBar;
  if(usesIsolation(p.gasModel))return dryAirState(p,mass).pressureBar;
  return mass*287.05*temperature/(p.tankLitres/1000)/1e5;
}

export function temperatureAfterDischarge(p,beforeKg,mass,temperature,dt){
  if(usesIsolation(p.gasModel))return dryAirState(p,mass).temperatureK;
  if(p.gasModel==='adiabatic'&&beforeKg>1e-10)temperature*=Math.pow(mass/beforeKg,p.gasGamma-1);
  else temperature=p.gasTemperatureK;
  return temperature+(p.gasTemperatureK-temperature)*(1-Math.exp(-dt/p.tankThermalTime));
}
