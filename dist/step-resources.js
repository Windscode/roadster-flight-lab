// The instantaneous flow and thrust in telemetry belong to the final
// contact slice. Integrate the whole control interval when accounting for
// resources. Older telemetry streams have only a point estimate.
export function gasThroughputKg(t,dt){
  const step=t.integration;
  if(Number.isFinite(step?.gasThroughputKg)&&Math.abs(step.controlDtS-dt)<1e-10)
    return step.gasThroughputKg;
  return Math.max(0,t.massFlowKgS||0)*dt;
}
export function deliveredImpulseNs(t,dt){
  const step=t.integration;
  if(Number.isFinite(step?.deliveredImpulseNs)&&Math.abs(step.controlDtS-dt)<1e-10)
    return step.deliveredImpulseNs;
  return Math.max(0,t.thrustN||0)*dt;
}
