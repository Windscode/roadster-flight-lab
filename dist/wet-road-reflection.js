import * as THREE from './vendor/three.module.js';

export const WET_REFLECTION_DISTANCE_M=400;

// Copy lens settings, then construct a NEW bounded perspective projection.
// Copying the main projection after setting .far silently restores its 2300 m
// frustum. This also preserves zoom, film offset and sub-view/aspect settings.
export function buildWetReflectionCamera(source,virtual=new THREE.PerspectiveCamera(),{planeY=.011,far=WET_REFLECTION_DISTANCE_M,clipBias=.003}={}){
  if(!source?.isPerspectiveCamera)throw new TypeError('Wet-road reflection needs a perspective camera');
  source.updateMatrixWorld(true);virtual.copy(source,false);
  virtual.near=source.near;virtual.far=Math.min(source.far,Math.max(source.near+.1,far));virtual.updateProjectionMatrix();
  const baseProjection=virtual.projectionMatrix.clone(),direction=new THREE.Vector3();source.getWorldDirection(direction);
  const position=source.getWorldPosition(new THREE.Vector3()),target=position.clone().add(direction);target.y=2*planeY-target.y;
  virtual.position.set(position.x,2*planeY-position.y,position.z);virtual.up.set(0,1,0).applyQuaternion(source.getWorldQuaternion(new THREE.Quaternion()));virtual.up.y=-virtual.up.y;
  virtual.lookAt(target);virtual.updateMatrixWorld(true);
  const plane=new THREE.Plane(new THREE.Vector3(0,1,0),-planeY).applyMatrix4(virtual.matrixWorldInverse);
  const clip=new THREE.Vector4(plane.normal.x,plane.normal.y,plane.normal.z,plane.constant),q=new THREE.Vector4(),projection=virtual.projectionMatrix.elements;
  q.set((Math.sign(clip.x)+projection[8])/projection[0],(Math.sign(clip.y)+projection[9])/projection[5],-1,(1+projection[10])/projection[14]);
  const divisor=clip.dot(q);if(!Number.isFinite(divisor)||Math.abs(divisor)<1e-7)return null;
  clip.multiplyScalar(2/divisor);projection[2]=clip.x;projection[6]=clip.y;projection[10]=clip.z+1-clipBias;projection[14]=clip.w;
  virtual.projectionMatrixInverse.copy(virtual.projectionMatrix).invert();
  return {camera:virtual,baseProjection,far:virtual.far,planeY};
}
