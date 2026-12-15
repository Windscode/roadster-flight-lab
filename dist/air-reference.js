import {AIR_SOURCE,AIR_ROWS} from './air-reference-table.js';

// Independent reservoir check, deliberately outside the integrator. Heating
// from the vessel, downstream losses and motor work are excluded on both sides.
export function tankReference({initialPressureBar:p,tankLitres:litres,gasTemperatureK=293.15,regulatorBar=50,gasGamma=1.4}){
  const meta=AIR_SOURCE;
  if(!Number.isFinite(p)||p<meta.firstBar||p>meta.lastBar||!Number.isFinite(litres)||litres<=0||
     gasTemperatureK!==meta.temperatureK||regulatorBar!==meta.stopBar||gasGamma!==1.4){
    throw RangeError('Dry-air reference is for 100–600 bar absolute, 293.15 K, regulator at 50 bar and ideal gamma = 1.4');
  }
  const index=(p-meta.firstBar)/meta.stepBar,lo=Math.floor(index),fraction=index-lo;
  const [initialDensity,residualDensity,endK]=AIR_ROWS[lo].map((v,i)=>
    fraction===0?v:v+fraction*(AIR_ROWS[lo+1][i]-v));
  const v=litres*.001;
  function sample(initialKg,residualKg,temperatureK){
    return {initialKg,residualKg,releasedKg:initialKg-residualKg,endK:temperatureK};
  }
  const reference=sample(initialDensity*v,residualDensity*v,endK);
  const idealMass=p*1e5*v/(287.05*meta.temperatureK),ratio=meta.stopBar/p;
  const ideal=sample(idealMass,idealMass*ratio**(1/gasGamma),meta.temperatureK*ratio**((gasGamma-1)/gasGamma));
  return {engine:meta.engine,source:meta.reference,pressureBar:p,temperatureK:meta.temperatureK,
    stopBar:meta.stopBar,tankLitres:litres,reference,ideal,
    massBias:ideal.initialKg/reference.initialKg-1,releasedBias:ideal.releasedKg/reference.releasedKg-1,
    scope:'Rigid adiabatic tank, dry air, uniform state, exit stream at tank enthalpy. Independent comparison to 50 bar. Does not modify simulation, flight time or replay.'};
}
