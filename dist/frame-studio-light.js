import * as T from './vendor/three.module.js';
import {lightMap} from './roadster-studio.js';

// Shared studio reflection cards. The rectangular lights are baked only
// into the metal response. The directional key also casts moving shadows.
export function attachWorkLight(renderer,scene){
  const target=lightMap(renderer);
  scene.environment=target.texture;
  scene.environmentIntensity=.86;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.02;
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  const hemi=new T.HemisphereLight(0xd2e5ff,0x686a7d,.74);
  const key=new T.DirectionalLight(0xffefd6,1.88);
  key.castShadow=true;
  key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{left:-6,right:6,bottom:-6,top:6,near:.5,far:29});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias=.008;
  key.shadow.bias=-.00014;
  const rim=new T.DirectionalLight(0x91d7ff,2.32);
  const fill=new T.DirectionalLight(0xc4dfff,.64);
  scene.add(hemi,key,rim,fill,key.target);
  rim.target=fill.target=key.target;
  const a=new T.Vector3(4.5,7,5.1),b=new T.Vector3(-4,3,-6),c=new T.Vector3(-3,2,4);
  function aim(center){
    const p=key.target.position;
    p.copy(center);key.position.copy(p).add(a);rim.position.copy(p).add(b);fill.position.copy(p).add(c);
  }
  aim(new T.Vector3());
  return {aim,dispose(){
    scene.environment=null;
    scene.remove(hemi,key,rim,fill,key.target);
    key.shadow.dispose();target.dispose();
  }};
}
