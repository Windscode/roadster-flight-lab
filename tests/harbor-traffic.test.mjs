import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {TrafficFleet} from '../dist/traffic.js';
import {TRAFFIC_SPEC} from '../dist/traffic-spec.js';
import {RENDER_PROFILES} from '../dist/render-profiles.js';
import {createTraffic} from '../dist/harbor/traffic.js';
import {createReflections} from '../dist/harbor/reflections.js';

const close=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,`${a} differs from ${b}`);
const samePoint=(a,b,eps=1e-6)=>close(a.distanceTo(b),0,eps);
const vec=(...args)=>new T.Vector3(...args);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,16/9,.07,2300);
let registrations=0;
const traffic=createTraffic(scene,()=>registrations++,p=>p.x>7?8:0);
const mesh=name=>scene.getObjectByName('Harbor / '+name);
const matrix=(name,index=0)=>{
  const m=new T.Matrix4(),batch=mesh(name);
  assert.ok(batch.visible&&index<batch.count,name);
  batch.getMatrixAt(index,m);return m;
};
const render=(states,t=.22,night=false,dusk=false,quality='high',probe=null)=>{
  assert.ok(traffic.setTraffic(states,t));return traffic.update(camera,quality,night,dusk,probe);
};
assert.equal(traffic.setTraffic({bad:true}),false);
assert.equal(render(null),false);assert.equal(render([]),false);
assert.equal(scene.children.length,0);assert.equal(registrations,0);

const pose={id:'car',kind:'sedan',position:{x:1,y:0,z:3},quaternion:{x:0,y:0,z:0,w:1},
  steer:.31,wheelAngle:-.628,brake:.61,signal:'left'};
const original=structuredClone(pose);
assert.equal(render([pose]),true);
assert.equal(registrations,1);
const group=mesh('road users');
assert.equal(group.children.length,12);
assert.ok(group.children.every(o=>o.isInstancedMesh));
assert.equal(scene.children.length,1);
const paint=mesh('sedan L0').material,glass=mesh('sedan panes').material;
assert.ok(paint.isMeshStandardMaterial&&glass.transparent&&!glass.depthWrite);
assert.equal(mesh('shuttle L0').material,paint);
assert.equal(mesh('shuttle panes').material,glass);
assert.ok(mesh('sedan L0').castShadow&&mesh('sedan wheels').castShadow);
assert.ok(!mesh('sedan panes').castShadow&&!mesh('traffic pools').castShadow);
const shader={uniforms:{},vertexShader:T.ShaderLib.standard.vertexShader,fragmentShader:T.ShaderLib.standard.fragmentShader};
paint.onBeforeCompile(shader);
assert.match(shader.vertexShader,/vehiclePaint/);assert.match(shader.vertexShader,/vehicleLights/);
assert.match(shader.fragmentShader,/totalEmissiveRadiance=diffuseColor/);

// Test the authored mesh rather than triangle counts alone. In particular
// the return of the tyre's inner shoulder needs a different outward normal.
for(const o of group.children){
  if(o.material.transparent&&o.material!==glass)continue;
  const g=o.geometry,{position,normal,trafficFinish}=g.attributes;
  assert.ok(position.count&&position.count===normal.count&&normal.count===trafficFinish.count);
  for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite),o.name);
  const a=vec(),b=vec(),c=vec(),n=vec(),v=vec();
  for(let i=0;i<normal.count;i++)close(v.fromBufferAttribute(normal,i).length(),1);
  for(let i=0;i<g.index.count;i+=3){
    const indices=g.index.array.subarray(i,i+3);
    a.fromBufferAttribute(position,indices[0]);b.fromBufferAttribute(position,indices[1]);c.fromBufferAttribute(position,indices[2]);
    const face=b.sub(a).cross(c.sub(a));
    n.set(0,0,0);
    for(const index of indices)n.add(v.fromBufferAttribute(normal,index));
    assert.ok(face.length()>1e-9&&face.dot(n)>0,o.name+' face '+i/3);
  }
  if(o.name.endsWith('wheels')){
    close(g.boundingBox.max.y,1);close(g.boundingBox.min.y,-1);
    assert.ok(g.boundingBox.max.x<=1.000001&&g.boundingBox.min.x>=-1.000001);
    continue;
  }
  const kind=o.name.includes('sedan')?'sedan':'shuttle',spec=TRAFFIC_SPEC[kind],{min,max}=g.boundingBox;
  assert.ok(min.y>=.129&&max.y<=spec.height+.00001);
  assert.ok(Math.max(-min.x,max.x)<=spec.width/2+.00001);
  assert.ok(Math.max(-min.z,max.z)<=spec.length/2+.00001);
  if(o===mesh(kind+' L0')){
    close(max.x-min.x,spec.width,.001);close(max.z-min.z,spec.length,.01);close(max.y,spec.height,.002);
    const circuits=new Set();
    for(let i=0;i<trafficFinish.count;i++)circuits.add(trafficFinish.getW(i));
    for(const k of [1,2,3,4,5,7])assert.ok(circuits.has(k),o.name+' lamp '+k);
  }
}
console.log('PASS traffic dimensions, tyre cross sections, material channels and triangle winding');

function checkLamps(on,brake,left,right){
  const lamp=mesh('sedan L0').geometry.attributes.vehicleLights;
  [on,brake,left,right].forEach((x,i)=>close(lamp.array[i],x));
}
checkLamps(0,.61,1,0);
assert.equal(render([pose],.55,true),false);checkLamps(1,.61,0,0);
assert.equal(render([pose],.87,false,true),false);checkLamps(1,.61,1,0);
render([{...pose,lights:'off',signal:'right',brake:0}],.87,true);checkLamps(0,0,0,1);
render([{...pose,signal:'hazard',brake:1}],.24);checkLamps(0,1,1,1);
render([pose],.55,true);checkLamps(1,.61,0,0);
render([pose],.22);checkLamps(0,.61,1,0);
assert.deepEqual(pose,original);
render([pose,{...pose,quaternion:{x:NaN,y:0,z:0,w:1}},{...pose,suspension:[0,0,Infinity,0]}]);
assert.equal(traffic.stats.count,1);
assert.equal(mesh('traffic pools').count,1);
const spec=TRAFFIC_SPEC.sedan;
samePoint(vec().setFromMatrixPosition(matrix('sedan wheels')),vec(1-spec.track/2,spec.radius,3+spec.wheelbase/2));
const q=new T.Quaternion().setFromEuler(new T.Euler(.41,.84,-.36));
const rolling={...pose,quaternion:q,suspension:[-.105,.06,.038,-.024]};
assert.equal(render([rolling]),true);
assert.equal(mesh('traffic pools').count,0);
samePoint(vec(0,0,1).transformDirection(matrix('sedan L0')),vec(0,0,1).applyQuaternion(q));
assert.deepEqual(matrix('sedan panes').elements,matrix('sedan L0').elements);
for(let i=0;i<4;i++){
  const s=i%2?1:-1,front=i<2,steer=front?pose.steer:0,y=vec(0,1,0);
  const m=matrix('sedan wheels',i);
  const hub=vec(s*spec.track/2,spec.radius+rolling.suspension[i],(front?1:-1)*spec.wheelbase/2);
  samePoint(vec().setFromMatrixPosition(m),hub.applyQuaternion(q).add(pose.position));
  samePoint(vec(1,0,0).transformDirection(m),vec(s,0,0).applyAxisAngle(y,steer).applyQuaternion(q));
  samePoint(vec(0,1,0).transformDirection(m),vec(0,Math.cos(pose.wheelAngle),Math.sin(pose.wheelAngle))
    .applyAxisAngle(y,steer).applyQuaternion(q));
  close(vec().setFromMatrixColumn(m,1).length(),spec.radius);
  assert.ok(m.determinant()>0);
}
render([{...pose,position:{x:0,y:.68,z:1}}]);assert.equal(mesh('traffic pools').count,0);
render([{...pose,suspension:[-.105,-.105,-.105,-.105]}]);assert.equal(mesh('traffic pools').count,0);
render([{...pose,kind:'shuttle',position:{x:12,y:8,z:0}}]);
close(vec().setFromMatrixPosition(matrix('traffic pools')).y,8.022);
assert.equal(mesh('shuttle wheels').count,4);
console.log('PASS 6-DOF attitude, reverse spin, steering, per-wheel travel, simulation-time lights and ground support');

const levels=[[46,'near'],[49,'near'],[51,'middle'],[46,'near'],[135,'middle'],[150,'middle'],[157,'far']];
for(const [z,band] of levels){
  render([{...pose,position:{x:0,y:0,z}}]);assert.equal(traffic.stats[band],1);
}
const pile=Array.from({length:18},(_,i)=>({...pose,id:'stress'+i,kind:i%2?'sedan':'shuttle',
  position:{x:0,y:0,z:1+i}}));
for(const [quality,near,middle,max] of [['balanced',3,5,53000],['high',5,6,78000],['ultra',8,6,111000]]){
  render(pile,.24,false,false,quality);
  assert.equal(traffic.stats.count,18);
  assert.equal(traffic.stats.near,near);assert.equal(traffic.stats.middle,middle);
  assert.ok(traffic.stats.triangles<=max&&traffic.stats.batches<=12);
  assert.equal(mesh('distant wheels').count,4*(18-near));
}
const fleet=new TrafficFleet(),states=fleet.visual(.63),prior=fleet.snapshot();
camera.position.set(-200,2.4,-321);
render(states);
assert.equal(traffic.stats.count,states.length);assert.equal(traffic.stats.count,18);
assert.ok(traffic.stats.near>0&&traffic.stats.middle>0&&traffic.stats.far>0);
assert.deepEqual(fleet.snapshot(),prior);
for(const o of group.children)if(o.visible){
  assert.ok(o.instanceMatrix.array.every(Number.isFinite));
  if(o.frustumCulled)assert.ok(Number.isFinite(o.boundingSphere.radius));
}
const active=structuredClone(traffic.stats);
assert.equal(render(null),true);assert.equal(traffic.stats.triangles,0);assert.equal(group.visible,false);
assert.equal(render(null),false);
assert.equal(render(states),true);assert.equal(registrations,1);
assert.deepEqual(traffic.stats,active);
console.log('PASS real fleet transforms, reusable batches and three LOD budgets',active);

// The renderer keeps a PMREM cache for standard materials. Three r180
// installs its release hook on a version-zero lookup. A hidden paint mesh
// must receive that initial lookup before the first dynamic update.
const avatar=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());
avatar.visible=false;scene.add(avatar);
let primed=0,freed=0,target=null;
const renderer={
  coordinateSystem:T.WebGLCoordinateSystem,xr:{enabled:false},shadowMap:{needsUpdate:false,autoUpdate:false},
  getRenderTarget:()=>target,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
  setRenderTarget:v=>{target=v;},getViewport:x=>x,getScissor:x=>x,getScissorTest:()=>false,
  setViewport(){},setScissor(){},setScissorTest(){},clear(){},render(){},
  compile(obj,view,owner){
    assert.equal(obj,avatar);assert.equal(view,camera);assert.equal(owner,scene);
    const source=obj.material.envMap;
    assert.equal(source.pmremVersion,0);
    source.addEventListener('dispose',()=>freed++);primed++;
  }
};
const shared={routeCount:{value:0},harborMirrorWeight:{value:0},harborMirror:{value:null},
  harborReflectionTexel:{value:new T.Vector2()},harborOcclusion:{value:0}};
const rig=createReflections({scene,renderer,camera,groups:[],shared,probeSun:{configure(){},render(){},setActive(){}}});
rig.setVehicle(avatar);
function capture(t){
  for(let i=0;i<6;i++)rig.update(t+i/60,camera.position);
}
rig.configure(RENDER_PROFILES.balanced,false);
capture(1);const cube=rig.vehicleEnvironment;
assert.ok(cube.isCubeTexture);assert.equal(primed,1);
render(states,.3,false,false,'balanced',cube);
assert.equal(paint.envMap,cube);assert.equal(glass.envMap,cube);
capture(15);assert.equal(cube.pmremVersion,1);assert.equal(primed,1);
traffic.releaseProbe();assert.equal(paint.envMap,null);assert.equal(glass.envMap,null);
rig.configure(RENDER_PROFILES.balanced,false);
capture(20);assert.equal(primed,1);assert.equal(freed,0);
rig.configure(RENDER_PROFILES.high,false);assert.equal(freed,1);
capture(35);assert.equal(primed,2);assert.notEqual(rig.vehicleEnvironment,cube);
rig.dispose();assert.equal(freed,2);assert.equal(rig.vehicleEnvironment,null);
avatar.geometry.dispose();avatar.material.dispose();avatar.removeFromParent();

let released=0;
const resources=new Set(group.children.flatMap(o=>[o,o.geometry,o.material]));
for(const resource of resources)resource.addEventListener('dispose',()=>released++);
traffic.dispose();traffic.dispose();
assert.equal(released,resources.size);
assert.equal(scene.children.length,0);assert.equal(traffic.setTraffic(states,0),false);
console.log('PASS shared probe, hidden receiver warm-up, resize, idempotent fleet release');
