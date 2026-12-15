import {validateRecipe} from './frame-protocol.js';
import {sensorPoint} from './frame-sensing.js';
import {exportModel} from './glb-model.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {MODEL_BUILD_ID} from './model-build.js';

export const RECIPE_SCHEMA='roadster-frame-project-1';
export const SENSOR_RECIPE_SCHEMA='roadster-frame-project-2';
export const recipeSchema=program=>Object.hasOwn(program,'sensors')?SENSOR_RECIPE_SCHEMA:RECIPE_SCHEMA;
export function designFile(recipe){
  return {schema:recipeSchema(recipe.program),modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,...validateRecipe(recipe)};
}
export async function frameGLB(recipe){
  const [{createFrameModel},{GLTFExporter}]=await Promise.all([
    import('./frame-model.js'),import('./vendor/addons/exporters/GLTFExporter.js')
  ]);
  const project=designFile(recipe);
  const asset=createFrameModel(project.design);
  try{
    asset.group.userData.project=project;
    if(project.program.sensors){
      const {mountId}=project.program.sensors;
      asset.group.userData.instrument={mountId,positionM:sensorPoint(project.design,mountId),
        description:'Virtual optical target and IMU at the part centre, axes aligned with the frame. No added geometry or mass.'};
    }
    asset.group.userData.convention='m, +X left, +Y up, +Z forward, nozzle local +Y is thrust';
    asset.group.updateMatrixWorld(true);
    return await new GLTFExporter().parseAsync(exportModel(asset.group),{binary:true,onlyVisible:true});
  }finally{asset.dispose();}
}
export function calculate(job){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./frame-worker.js',import.meta.url),{type:'module'});
    const close=(callback,data)=>{
      clearTimeout(timeout);
      worker.terminate();callback(data);
    };
    const timeout=setTimeout(()=>close(reject,Error('Solver timeout')),30000);
    worker.onmessage=({data})=>data.error?close(reject,Error(data.error)):close(resolve,data);
    worker.onerror=event=>close(reject,Error(event.message||'Solver unavailable'));
    worker.postMessage(job);
  });
}
