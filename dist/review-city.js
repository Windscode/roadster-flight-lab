// A presentation of a solved run. The only live simulator here is a read-only
// source for the same street meshes and camera obstruction queries as driving.
// Nothing in the scene can feed back into the tape or the paused live car.
import * as T from './vendor/three.module.js';
import {RoadsterSim} from './physics.js';
import {createEnvironment} from './harbor/scene.js';
import {createRoadster} from './vehicle.js';
import {resolveCameraObstruction} from './chase-camera.js';
import {streetFrame} from './review-street.js';
import {stripLights} from './jump-lights.js';
import {JUMP_CONDITIONS} from './jump-course.js';
import {presentFinish} from './review-motion.js';

const V=(...p)=>new T.Vector3(...p);
const forward=V(0,0,1);

// Use the solved path, not a damped state depending on previous rendered
// frames. On a loop or backflip the camera must not spin with the subject.
// At low speed we look for a wheels-down heading within this continuous run.
export function streetOffset(tape,k,aspect){
  const {c,breaks}=tape;
  const v=V(c.vx[k],0,c.vz[k]),speed=v.length();
  const heading=forward.clone(),q=new T.Quaternion();
  for(let j=k;j>=Math.max(k-480,0);j--){
    q.set(c.qx[j],c.qy[j],c.qz[j],c.qw[j]).normalize();
    if(1-2*(q.x*q.x+q.z*q.z)>.64){
      heading.copy(forward).applyQuaternion(q);heading.y=0;heading.normalize();
      break;
    }
    if(breaks[j])break;
  }
  if(v.dot(heading)<0)v.negate();
  heading.lerp(v.normalize(),T.MathUtils.smoothstep(speed,2,10)).normalize();
  const back=7.65+Math.min(speed*.061,3.6);
  return V(-heading.x*back-3.36*heading.z,1.86+speed*.016,-heading.z*back+3.36*heading.x)
    .multiplyScalar(1/Math.max(.44,Math.min(aspect/1.4,1)));
}

export function createReviewCity(renderer,redraw){
  const sim=new RoadsterSim(),scene=new T.Scene();
  const geometryNear=(a,b,r)=>sim.cameraGeometryNear(a,b,r);
  const camera=new T.PerspectiveCamera(33,1,.07,2400);
  const env=createEnvironment(scene,renderer,sim.getWorldGeometry(),camera);
  const car=createRoadster({quality:'high'}),{colour,livery}=presentFinish();
  const {group}=car;
  scene.add(group);env.setVehicleRoot(group);
  let closed=false,ready=false;
  car.setColor(colour);
  void car.setLivery(livery).catch(()=>{}).then(()=>{
    if(!closed){ready=true;redraw();}
  });
  const to=V(),from=V(),pin=V();
  let size='',mode=null,take=null,style='',removeGate=null,steady=0,previous='';
  const setup={type:renderer.shadowMap.type,autoUpdate:renderer.shadowMap.autoUpdate,exposure:renderer.toneMappingExposure};
  const excluded=[];
  function lighting(sky){
    if(sky===style)return;
    style=sky;
    env.setWeatherPreset(sky==='night'||sky==='rain'?'wet-night':'clear-day');
    env.setDusk(sky==='dusk');env.setPrecipitation(sky==='rain');
    car.setLampMode(sky==='night'||sky==='rain'?'low-beam':'drl');
    renderer.shadowMap.needsUpdate=true;
  }
  function reset(){
    mode=null;previous='';steady=0;
  }
  function draw(tape,k,frame,options,orbit,partner){
    if(closed)return;
    Object.assign(renderer.shadowMap,{autoUpdate:false,type:T.PCFSoftShadowMap});
    const {aspect}=orbit;
    const route=tape.route;
    if(take!==tape){
      removeGate?.();removeGate=tape.strip?stripLights(scene,JUMP_CONDITIONS[tape.strip]):null;
      env.setRouteSurfaceDescription(route);
      take=tape;previous='';steady=0;
    }
    const {time,surface,traffic,fan}=streetFrame(tape,k);
    const sky=options.sky==='auto'?(surface==='wet'?'night':'day'):options.sky;
    lighting(sky);
    env.setTraffic(traffic,time);
    group.position.copy(frame.position);group.quaternion.copy(frame.quaternion).normalize();
    car.update(frame,0);
    for(const f of car.propulsion.fans)f.rotation.z=fan;
    // Shadow contact stamps use actual wheel local centres, not CG offsets.
    for(let i=0;i<4;i++)frame.wheelStates[i].position=car.wheels[i].assembly.position;
    to.copy(group.position);to.y+=.08;
    const framing=options.rig;
    if(framing==='pin'&&mode!=='pin'){
      pin.copy(mode?camera.position:orbit.position);
    }
    mode=framing;
    if(framing==='pin')from.copy(pin);
    else if(framing==='follow')from.copy(to).add(streetOffset(tape,k,aspect));
    else from.copy(orbit.position);
    const fov=framing==='pin'?31:framing==='follow'?33:orbit.fov;
    const view=resolveCameraObstruction({target:to,desired:from,geometryNear,near:camera.near,fov,aspect});
    const key=[renderer.domElement.width,renderer.domElement.height,fov].join('/');
    if(size!==key){
      size=key;camera.aspect=aspect;camera.fov=fov;camera.updateProjectionMatrix();env.resize();
    }
    camera.position.copy(view.position);camera.lookAt(to);camera.updateMatrixWorld(true);
    const current=[k,style,ready,key,...camera.position.toArray(),partner?.visible,options.focus].join('/');
    if(previous!==current||options.running)steady=0;
    previous=current;
    const parent=partner?.parent;
    excluded.length=0;
    // An aligned comparison is an overlay. It should neither cast shadows
    // nor enter the automobile's environment probe or wet-road reflection.
    if(partner?.visible){scene.add(partner);excluded.push(partner);}
    try{
      env.update(time,group.position,!options.running);
      if(env.wantsShadowUpdate(time,group.position,frame))renderer.shadowMap.needsUpdate=true;
      env.updateReflections(time,group.position,excluded);
      renderer.toneMappingExposure=env.exposureAt(group.position);
      renderer.render(scene,camera);
    }finally{
      if(parent&&partner.parent!==parent)parent.add(partner);
    }
    if(!options.running&&++steady<10)redraw();
    return {obstructed:view.obstructed,tooNear:view.distanceM<1.1,sky,
      camera:camera.position.toArray(),target:to.toArray(),pin:pin.toArray(),traffic:traffic?.length??0,
      complete:!options.running&&ready&&steady>=10};
  }
  function restore(){
    renderer.shadowMap.autoUpdate=setup.autoUpdate;
    renderer.shadowMap.type=setup.type;
    renderer.toneMappingExposure=setup.exposure;
    renderer.shadowMap.needsUpdate=true;previous='';
  }
  function dispose(){
    closed=true;
    restore();removeGate?.();removeGate=null;
    group.removeFromParent();env.disposeArticle(group);env.dispose();car.dispose();
    take=null;excluded.length=0;
  }
  return {draw,reset,dispose};
}
