import {exportModel} from './glb-model.js';
export {exportModel};
import {createRoadster,VEHICLE_GEOMETRY} from './vehicle.js';

// Construct a separate high-detail model for a driving snapshot. The
// imported exporter may yield to other frames. No live pose, visibility,
// cutaway or level of detail is changed, even if the export fails.
export async function exportDrivingModel(snapshot){
  const {GLTFExporter}=await import('./vendor/addons/exporters/GLTFExporter.js');
  const {telemetry:t,colour,lamps,display,fanAngles,context,identity}=snapshot;
  const car=createRoadster({quality:'ultra',inspection:true,displayConfiguration:display});
  try{
    car.setColor(colour);await car.setLivery(snapshot.livery);car.setLampMode(lamps);car.update(t,0);
    const lift=t.nozzles.filter(n=>n.kind==='lift');
    car.propulsion.fans.forEach((fan,i)=>{fan.rotation.z=fanAngles[i];});
    const info={...identity,context,source:'simulation',geometry:VEHICLE_GEOMETRY,
      colour,livery:car.livery,lamps,display,simulationTimeS:t.simTime,physicsStep:t.physicalStep,
      model:t.mounts,worldPositionM:t.position,worldQuaternion:t.quaternion,
      pose:{wheelStates:t.wheelStates,wing:t.wing,sealLipExtensions:t.sealLipExtensions,
        liftIds:lift.map(n=>n.id),liftOutlets:lift.map(n=>n.position),
        liftDirections:lift.map(n=>n.direction),fanAngles},
      scope:'Uncut model in body coordinates. Pose at the last completed physics step. World pose stored as metadata. Ambient weather, exhaust effects and visual aids are omitted.'};
    const model=exportModel(car.group,info);
    return await new GLTFExporter().parseAsync(model,{binary:true,onlyVisible:true});
  }finally{car.dispose();}
}
