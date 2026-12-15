import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {createRearView} from '../dist/rear-view.js';
import {reverseSurvey,reversePoint} from '../dist/rear-view-geometry.js';
import {RoadsterSim} from '../dist/physics.js';
import {REAR_DISPLAY} from '../dist/rear-view-display.js';
import {createReflections} from '../dist/harbor/reflections.js';
import {VEHICLE_DRIVER_VIEW} from '../dist/roadster-cabin.js';
import {DRIVER_HEAD_LIMITS} from '../dist/driver-feedback.js';

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-5,`${x} != ${y}`);
// Compare actual tyre contact traces with the short constant-steering arcs.
// Rear travel is measured from the patches, independent of the predictor.
const patch=wheel=>new T.Vector3().copy(wheel.contactPointWorld);
const midpoint=t=>patch(t.wheelStates[2]).lerp(patch(t.wheelStates[3]),.5);
let rolling,worst=0;
for(const steer of [-1,0,1]){
  const s=new RoadsterSim();s.reset('city');
  for(let i=0;i<180;i++)s.advanceFixed({steer});
  for(let i=0;i<60;i++)s.advanceFixed({steer,throttle:-.36});
  rolling=s.telemetry();
  let previous=midpoint(rolling),travel=0;
  const guide=reverseSurvey(rolling).guide;
  assert.ok(guide&&Math.sign(guide.curvature)===steer);
  for(let i=0;i<480&&travel<5.5;i++){
    s.advanceFixed({steer,throttle:-.025});
    const t=s.telemetry(),point=midpoint(t);
    travel+=point.distanceTo(previous);previous=point;
    assert.ok(reverseSurvey(t).guide);
    for(const side of [-1,1]){
      const predicted=reversePoint(guide.curvature,travel,side*guide.halfTrack)
        .applyQuaternion(guide.orientation).add(guide.origin);
      worst=Math.max(worst,predicted.distanceTo(patch(t.wheelStates[side>0?3:2])));
    }
  }
  assert.ok(travel>=5.5&&worst<.12,'Rear wheel paths diverged from the dry-road reference');
}
assert.equal(reverseSurvey({...rolling,mode:'hover'}),null);
assert.equal(reverseSurvey({...rolling,forwardSpeedKmh:-.5}),null);
assert.equal(reverseSurvey({...rolling,contactCount:0}),null);
for(const patch of [
  {forwardSpeedKmh:-21},{rigidContactCount:1},{quaternion:{x:1,y:0,z:0,w:0}},
  {steeringCentreDeg:NaN},{wheelStates:[]}
])assert.equal(reverseSurvey({...rolling,...patch}).guide,null);
for(const patch of [
  {contact:false},{lateralSpeedMps:.3},{contactNormalWorld:{x:0,y:.8,z:.6}},
  {contactPointWorld:{...rolling.wheelStates[0].contactPointWorld,y:.04}}
]){
  const t=structuredClone(rolling);Object.assign(t.wheelStates[0],patch);
  assert.equal(reverseSurvey(t).guide,null);
}
// Identical horizontal locations can lie under or on top of the skyway.
// The projection must follow the supporting plane, never assume world Y=0.
for(const height of [0,14]){
  const s=new RoadsterSim();s.reset('city');s.body.position.set(200,height+.597,0);
  for(let i=0;i<180;i++)s.advanceFixed({});
  for(let i=0;i<30;i++)s.advanceFixed({throttle:-1});
  close(reverseSurvey(s.telemetry()).guide.origin.y,height);
}
{
  const tilted=structuredClone(rolling),base=reverseSurvey(rolling).guide;
  const q=new T.Quaternion().setFromEuler(new T.Euler(.11,.64,-.08,'YXZ'));
  tilted.quaternion=new T.Quaternion().copy(rolling.quaternion).premultiply(q);
  for(const wheel of tilted.wheelStates){
    wheel.contactPointWorld=patch(wheel).applyQuaternion(q);
    wheel.contactNormalWorld=new T.Vector3().copy(wheel.contactNormalWorld).applyQuaternion(q);
  }
  const banked=reverseSurvey(tilted).guide;
  close(banked.origin.distanceTo(base.origin.applyQuaternion(q)),0);
  close(Math.abs(banked.orientation.dot(base.orientation.premultiply(q))),1);
}
close(reversePoint(1e-12,5,.89).x,.89);
close(reversePoint(-1e-12,5,.89).z,-5);

const camera=new T.PerspectiveCamera(48,16/9,.07,2300);
const car={group:new T.Group()},scene=new T.Scene();
scene.add(car.group);
const render={calls:0,triangles:0},budget={};
const device=createRearView({info:{render}});
const accessory='Rear vision · cabin accessory';
const params={camera,scene,car,active:true,mode:'auto',simTime:0,frameMs:1000/60,quality:'high'};
let captured,target,pathMesh,wet=false;
const environment={
  stats:{renderBudget:budget},getPrecipitation:()=>wet,
  renderRearView(eye,buffer,exclude){
    const visor=scene.getObjectByName(accessory);
    // No participant of the pass can read the texture being written.
    assert.equal(visor.parent,scene);
    assert.equal(visor.visible,false);
    assert.equal(car.group.getObjectByName(accessory),undefined);
    assert.ok(exclude.includes(car.group));
    visor.traverse(object=>{if(object.isMesh)assert.ok(!eye.layers.test(object.layers));});
    const lines=scene.getObjectByName('Rear wheel paths');
    assert.equal(!!lines,!!car.reverseSample?.guide);
    if(lines)pathMesh=lines;
    captured=eye;target=buffer;
    eye.updateMatrixWorld();
    render.calls+=7;render.triangles+=83;
  }
};
let now=0;
const frame=(extra={})=>device.update({...params,environment,now:now+=extra.frameMs||params.frameMs,...extra});
frame();
assert.equal(device.stats.visible,true);
assert.equal(device.stats.calls,7);
assert.equal(device.stats.triangles,83);
assert.equal(target.width,640);
assert.equal(target.height,160);
const visor=scene.getObjectByName(accessory),screen=visor.getObjectByName('Rear vision');
assert.equal(screen.material.map,target.texture);
assert.ok(camera.layers.test(screen.layers));
assert.equal(screen.castShadow,false);

// Project a physical marker into the sensor, follow the reversed U coordinate
// to its actual screen vertex plane, and cast back through the driver's eye.
const body=car.group,ray=new T.Raycaster();
ray.layers.set(REAR_DISPLAY.layer);
function eyePosition(x=0,y=0,z=0) {
  const delta=new T.Vector3(x,y,z);
  const at=v=>body.localToWorld(new T.Vector3(...v).add(delta));
  camera.position.copy(at(VEHICLE_DRIVER_VIEW.position));
  camera.up.set(0,1,0).applyQuaternion(body.quaternion);
  camera.lookAt(at(VEHICLE_DRIVER_VIEW.target));
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
}
function projected(x,y) {
  const sensor=body.localToWorld(new T.Vector3(x,y,-8)).project(captured);
  const point=screen.localToWorld(new T.Vector3(
    sensor.x*REAR_DISPLAY.width/2,sensor.y*REAR_DISPLAY.height/2,0)).project(camera);
  ray.setFromCamera(point,camera);
  const [hit]=ray.intersectObject(screen);
  close(hit.uv.x,(sensor.x+1)/2);close(hit.uv.y,(sensor.y+1)/2);
  return point;
}
for(const [rx,ry,rz] of [[0,0,0],[.17,.77,-.68],[-.48,-2.81,3.03],[Math.PI/2,.54,.1]]){
  body.position.set(-235,41.6,381);
  body.quaternion.setFromEuler(new T.Euler(rx,ry,rz,'YXZ'));
  frame({paused:true});scene.updateMatrixWorld();eyePosition();
  assert.ok(projected(2,0).x<projected(-2,0).x);
  assert.ok(projected(0,.6).y>projected(0,-.2).y);
}
for(const ratio of [16/9,1024/768,768/1024,390/844,844/390]){
  camera.aspect=ratio;
  camera.zoom=ratio<.82?Math.max(.52,Math.min(1,ratio*1.27)):1;
  const {x,y,z}=DRIVER_HEAD_LIMITS;
  for(const dx of [-x,x])for(const dy of [-y,y])for(const dz of [-z,z]){
    eyePosition(dx,dy,dz);
    const horizon=body.localToWorld(new T.Vector3(.322,.47,200)).project(camera);
    const pos=screen.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){
      const v=screen.localToWorld(new T.Vector3().fromBufferAttribute(pos,i)).project(camera);
      assert.ok(Math.abs(v.x)<1&&v.y<1,'screen cropped');
      assert.ok(v.y>horizon.y+.09,'mirror occludes horizon');
    }
  }
}

const count=device.stats.captures;
for(let i=0;i<30;i++)frame({paused:true});
assert.equal(device.stats.captures,count);
frame({paused:true,simTime:8});assert.equal(device.stats.captures,count+1);
wet=true;frame({paused:true,simTime:8});assert.equal(device.stats.captures,count+2);
const before=device.stats.captures;
budget.probeFacesPerFrame=1;
for(let i=0;i<120;i++)frame();
assert.ok(device.stats.captures-before>=44&&device.stats.captures-before<=49);
assert.ok(device.stats.deferred>0);
budget.probeFacesPerFrame=0;
// Project the lower centre pixel onto a flat patch under the car. Both
// crops must come from the same lens, with no flip or compensating pitch.
const nearRoad=()=>{
  const foot=new T.Vector3(0,-1,0).unproject(captured).sub(captured.position);
  return foot.z*captured.position.y/foot.y;
};
body.position.set(0,.6,0);body.quaternion.identity();
frame({paused:true,simTime:10});
close(device.stats.horizontalFovDeg,84);
const normal=nearRoad(),sensorPose=captured.quaternion.clone();
assert.ok(normal>2.6&&normal<2.9);
car.reverseSample=reverseSurvey(rolling);
frame({simTime:10.125,frameMs:52});
assert.ok(device.stats.horizontalFovDeg>84&&device.stats.horizontalFovDeg<110);
assert.ok(device.stats.backing&&device.stats.guide);
assert.equal(scene.getObjectByName('Rear wheel paths'),undefined);
assert.ok(pathMesh.material.depthTest&&!pathMesh.material.depthWrite);
assert.ok(!pathMesh.castShadow);
let releasedLines=0;
pathMesh.geometry.addEventListener('dispose',()=>releasedLines++);
pathMesh.material.addEventListener('dispose',()=>releasedLines++);
frame({simTime:10.25,frameMs:52});
close(device.stats.horizontalFovDeg,110);
close(Math.abs(captured.quaternion.dot(sensorPose)),1);
assert.ok(nearRoad()>1.3&&nearRoad()<1.45);
car.reverseSample={guide:null};
frame({paused:true,simTime:12});assert.ok(device.stats.backing&&!device.stats.guide);
car.reverseSample=null;frame({paused:true,simTime:9});
close(device.stats.horizontalFovDeg,84);close(nearRoad(),normal);
assert.ok(!device.stats.backing&&!device.stats.guide);

let released=0;
target.addEventListener('dispose',()=>released++);
frame({mode:'off'});
assert.equal(released,1);assert.equal(releasedLines,2);assert.equal(screen.material.map,null);
assert.equal(scene.getObjectByName(accessory),undefined);assert.equal(camera.layers.mask,1);
frame({quality:'ultra'});assert.equal(target.width,768);
frame({active:false});assert.equal(device.stats.status,'inactive');
for(let i=0;i<55;i++)frame({frameMs:46});
assert.equal(device.stats.status,'suspended');
for(let i=0;i<440;i++)frame();
assert.equal(device.stats.status,'live');assert.equal(device.stats.width,640);
for(let i=0;i<55;i++)frame({mode:'on',frameMs:46});
assert.equal(device.stats.status,'live');assert.equal(device.stats.width,320);
frame({mode:'off'});
camera.layers.enable(REAR_DISPLAY.layer);
frame({quality:'balanced'});assert.equal(target.width,448);
device.dispose();device.dispose();
assert.equal(frame().status,'disposed');
assert.ok(camera.layers.isEnabled(REAR_DISPLAY.layer));
assert.equal(scene.getObjectByName(accessory),undefined);

// A failed reverse draw must not leave the prediction in the main pass.
{
  camera.layers.disable(REAR_DISPLAY.layer);
  car.reverseSample=reverseSurvey(rolling);
  const fail=createRearView({info:{render}}),warnings=[];
  const warn=console.warn;
  let disposed=0;
  try{
    console.warn=(...args)=>warnings.push(args);
    const status=fail.update({...params,now:1,environment:{renderRearView(eye,target){
      const path=scene.getObjectByName('Rear wheel paths');
      for(const resource of [path.geometry,path.material,target])resource.addEventListener('dispose',()=>disposed++);
      throw Error('test capture fault');
    }}});
    assert.equal(status.status,'unavailable');
  }finally{console.warn=warn;}
  assert.equal(warnings.length,1);assert.equal(warnings[0][1].message,'test capture fault');
  assert.equal(disposed,3);
  assert.equal(scene.getObjectByName('Rear wheel paths'),undefined);
  assert.equal(scene.getObjectByName(accessory),undefined);
  assert.equal(camera.layers.mask,1);
  fail.dispose();car.reverseSample=null;camera.layers.enable(REAR_DISPLAY.layer);
}

// Exercise the real city adapter's state guards, including interrupted draws.
{
  const own={visible:true},rain={visible:true},trail={visible:true},inactive={visible:false};
  const sun={value:1},occlusion={value:.46},weight={value:.83};
  const prior=new T.WebGLRenderTarget(2,2),sensor=new T.WebGLRenderTarget(64,16);
  const viewport=new T.Vector4(11,15,221,170),clip=new T.Vector4(13,15,218,170);
  let target=prior,face=3,mip=2,test=true,fail=false,draws=0;
  const renderer={
    xr:{enabled:true},shadowMap:{needsUpdate:true,autoUpdate:true},
    getRenderTarget:()=>target,getActiveCubeFace:()=>face,getActiveMipmapLevel:()=>mip,
    getViewport:x=>x.copy(viewport),getScissor:x=>x.copy(clip),getScissorTest:()=>test,
    setViewport:x=>assert.ok(x.equals(viewport)),setScissor:x=>assert.ok(x.equals(clip)),
    setScissorTest:v=>test=v,setRenderTarget:(value,side,lod)=>{target=value;face=side;mip=lod;},
    clear(){},render(s,eye){
      draws++;
      assert.equal(s,scene);assert.equal(eye,captured);assert.equal(target,sensor);
      assert.equal(this.xr.enabled,false);assert.equal(this.shadowMap.needsUpdate,false);
      assert.equal(this.shadowMap.autoUpdate,false);assert.equal(test,false);
      assert.ok(!rain.visible&&!trail.visible&&!inactive.visible&&!own.visible);
      assert.equal(weight.value,0);assert.equal(occlusion.value,0);assert.equal(sun.value,0);
      if(fail)throw Error('interrupted draw');
    }
  };
  const adapter=createReflections({scene,camera,renderer,groups:[],precipitation:{mesh:rain},
    shared:{harborMirrorWeight:weight,harborOcclusion:occlusion},
    probeSun:{uniforms:{probeSunActive:sun},setActive:v=>sun.value=v?1:0}});
  const draw=()=>adapter.renderRearView(captured,sensor,[own,trail,inactive]);
  for(fail of [false,true]){
    if(fail)assert.throws(draw,/interrupted draw/);else draw();
    assert.equal(target,prior);assert.equal(face,3);assert.equal(mip,2);assert.equal(test,true);
    assert.ok(renderer.xr.enabled&&renderer.shadowMap.needsUpdate&&renderer.shadowMap.autoUpdate);
    assert.ok(own.visible&&rain.visible&&trail.visible&&!inactive.visible);
    assert.equal(weight.value,.83);assert.equal(occlusion.value,.46);assert.equal(sun.value,1);
  }
  assert.equal(draws,2);
  // The wet street lens copies the driver's Camera. It must not inherit
  // permission to draw the cabin layer back into a second reflection.
  const shared={harborMirrorWeight:weight,harborOcclusion:occlusion,harborMirror:{},
    harborReflectionTexel:{value:new T.Vector2()},harborReflectionTransform:{value:new T.Matrix4()},
    harborMirrorHeight:{}};
  let worldOnly=false;
  renderer.render=(s,eye)=>{worldOnly=eye.layers.mask===1;};
  const wetRoad=createReflections({scene,camera,renderer,shared,groups:[],probeSun:{configure(){}}});
  wetRoad.configure({probeSize:0,probeFar:90,reflectionWidth:64,reflectionHeight:32,reflectionHz:12},true);
  camera.position.set(-202.55,1.04,-345);camera.quaternion.identity();
  wetRoad.update(1,camera.position,[]);
  assert.ok(worldOnly&&camera.layers.isEnabled(REAR_DISPLAY.layer));
  wetRoad.dispose();
  prior.dispose();sensor.dispose();
}
console.log('Rear vision passed. Maximum dry crawl wheel path error (m)',worst);
