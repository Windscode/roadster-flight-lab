import {RoadsterSim,PHYSICS_HZ} from './physics.js';
import {createRouteSurfacePreset} from './route-surface.js';

// A route owns a disposable car. Always derive it from the same parked
// source, never from a previous attempt. The snapshot also carries wind,
// controller and sensor configuration, mount geometry, and gas model.
export function buildRouteStart(source,presetId,prepareSim){
  if(source.worldType!=='city'||!['dry-day','after-rain','after-rain-night'].includes(presetId))
    throw RangeError('Unknown city route conditions');
  const descriptor=createRouteSurfacePreset(presetId==='dry-day'?'dry-day':'after-rain');
  const {x,y,z,yaw}=descriptor.route.start;
  const sim=new RoadsterSim(source.params);
  sim.importState(source);
  prepareSim?.(sim);
  sim.reset('city');
  sim.setRoadSurface('dry');
  if(!sim.setRouteSurface(descriptor,{phase:'preparation'}))throw Error('Route surface unavailable');
  const body=sim.body;
  body.position.set(x,y,z);
  body.quaternion.setFromEuler(0,yaw,0);
  body.previousPosition.copy(body.position);
  body.interpolatedPosition.copy(body.position);
  body.previousQuaternion.copy(body.quaternion);
  body.interpolatedQuaternion.copy(body.quaternion);
  body.aabbNeedsUpdate=true;
  // Settle for half a second before starting the challenge battery ledger.
  for(let step=0;step<PHYSICS_HZ/2;step++){
    sim.advanceFixed({brake:1},1/PHYSICS_HZ);
    if(sim._fault)throw Error(sim._fault);
  }
  return {sim,descriptor};
}
