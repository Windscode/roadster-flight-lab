import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {AirframeSim,airframePreset,AIRFRAME_PARTS as sizes} from '../dist/airframe-lab.js';
import {createFrameModel} from '../dist/frame-model.js';

const V=(...p)=>new T.Vector3(...p);
const vector=p=>V().copy(p);
const close=(x,y,epsilon=2e-7)=>assert.ok(Math.abs(x-y)<epsilon,`${x} differs from ${y}`);
const same=(a,b)=>close(a.distanceTo(b),0);
const design=airframePreset(),initial=structuredClone(design);
const craft=createFrameModel(design),part=id=>craft.parts.get(id);
const plume=id=>part(id).getObjectByName('Cold gas plume');
const lamp=id=>part(id).children[0].children.find(o=>o.material.name==='Valve indicator').material;
const first=design.nozzles[0].id,second=design.nozzles[1].id,load=design.payloads[0].id;
const bracket=craft.group.getObjectByName('Selected bounds');
assert.equal(craft.parts.size,design.nozzles.length+design.payloads.length+1);
assert.deepEqual(design,initial);

// Read the buffers themselves, excluding rails and visual aids. Test
// the circular radius as well as the box, so diagonal lugs cannot escape.
function bounds(item){
  const body=item.children[0],box=new T.Box3(),p=V();
  let radius=0;
  body.traverse(mesh=>{
    if(!mesh.isMesh)return;
    assert.equal(mesh.userData.partId,item.name);
    const {position,normal}=mesh.geometry.attributes;
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).multiply(body.scale);
      box.expandByPoint(p);radius=Math.max(radius,Math.hypot(p.x,p.z));
      close(p.fromBufferAttribute(normal,i).length(),1);
    }
  });
  same(box.getCenter(V()),V());
  return {extent:box.getSize(V()),radius};
}
same(bounds(part('core')).extent,vector(sizes.core.size));
same(bounds(part(load)).extent,V().setScalar(Math.cbrt(design.payloads[0].massKg/sizes.payload.densityKgM3)));
for(const kind of ['lift','trim']){
  const parts=design.nozzles.filter(n=>n.kind===kind).map(n=>part(n.id));
  const {radiusM:r,lengthM:h}=sizes[kind],{extent,radius}=bounds(parts[0]);
  same(extent,V(2*r,h,2*r));close(radius,r);
  assert.equal(parts[0].children[0].children[0].geometry,parts[1].children[0].children[0].geometry);
  assert.notEqual(lamp(parts[0].name),lamp(parts[1].name));
}

// Host rotation and translation apply once. Even an inverted or tilted
// outlet stays fixed to its mount. Plume local -Y is opposite the thrust.
const host=new T.Group();
host.add(craft.group);host.position.set(-1,3,5);host.rotation.set(.37,-.83,.15);
function checkPose(s){
  host.updateMatrixWorld(true);
  for(const n of s.nozzles){
    const item=part(n.id),axis=vector(n.direction).normalize(),outlet=plume(n.id);
    const lip=vector(n.position).addScaledVector(axis,-sizes[n.kind].lengthM*.5);
    same(item.position,vector(n.position));
    same(V(0,1,0).applyQuaternion(item.quaternion),axis);
    same(outlet.getWorldPosition(V()),lip.applyMatrix4(host.matrixWorld));
    if(outlet.visible){
      const jet=outlet.localToWorld(V(0,-1,0)).sub(lip).normalize();
      same(jet,axis.negate().transformDirection(host.matrixWorld));
    }
  }
}
// A ray from the exhaust side hits the lip at the analytic exit plane.
// In the bore the first solid surface must be deeper inside the body.
function checkMouth(n){
  const item=part(n.id),{radiusM:r,lengthM:h}=sizes[n.kind];
  const axis=V(0,1,0).transformDirection(item.matrixWorld);
  function distance(u){
    const origin=item.localToWorld(V(u*r,-h,0));
    const hits=new T.Raycaster(origin,axis).intersectObject(item.children[0],true);
    return hits[0].distance;
  }
  close(distance(.944),h/2);
  assert.ok(distance(.31)>.75*h);
}
const sim=new AirframeSim(design);
for(let i=0;i<100;i++)sim.advanceFixed();
const t=sim.telemetry(),copy=structuredClone(t);
craft.update(t);checkPose(design);
for(const nozzle of design.nozzles)checkMouth(nozzle);
assert.deepEqual(t,copy);same(craft.group.position,V());
assert.equal(craft.group.quaternion.w,1);
assert.ok(plume(first).visible&&plume(second).visible);
const phase=plume(first).material.uniforms.phase.value;
craft.update(t);close(plume(first).material.uniforms.phase.value,phase);
sim.setFault({id:second,scale:0});
for(let i=0;i<10;i++)sim.advanceFixed();
const fault=sim.telemetry();
assert.equal(fault.nozzles.find(n=>n.id===second).forceN,0);
craft.update({...fault,nozzles:fault.nozzles.toReversed()});
assert.equal(plume(second).visible,false);assert.equal(lamp(second).emissive.getHex(),0xff2410);
const actual=(forceN,maxN)=>craft.update({powered:true,nozzles:[{id:first,forceN,maxN,commandN:4100,health:.5}]});
actual(0,3250);assert.equal(plume(first).visible,false);
// Observed in the tail of a closing valve during a 10 s offset run.
actual(1e-110,3250);
assert.equal(plume(first).visible,false);
assert.ok(Math.fround(plume(first).scale.y)>0);
actual(1400,3250);const reach=plume(first).scale.y;
assert.ok(reach>0);actual(1400,1600);close(plume(first).scale.y,reach);
actual(1600,1600);assert.ok(plume(first).scale.y>reach);
assert.equal(lamp(first).emissive.getHex(),0xff930d);

const revised=structuredClone(initial),n=revised.nozzles[0],box=revised.payloads[0];
const handle=part(first),geometry=handle.children[0].children[0].geometry;
craft.select(first);assert.ok(bracket.visible);
for(const [x,y,z] of [[0,-1,0],[1e-9,1,0],[2,-3,.25],[0,1,0]]){
  n.position={x:3,y:-1.5,z:-3};n.direction={x,y,z};
  assert.ok(craft.reconfigure(revised));checkPose(revised);checkMouth(n);
  same(bracket.position,handle.position);close(bracket.quaternion.angleTo(handle.quaternion),0);
}
assert.equal(part(first),handle);assert.equal(handle.children[0].children[0].geometry,geometry);
craft.select(load);
for(const mass of [5,22.73,500]){
  box.massKg=mass;assert.ok(craft.reconfigure(revised));
  same(bounds(part(load)).extent,V().setScalar(Math.cbrt(mass/sizes.payload.densityKgM3)));
}
const rail=part(load).getObjectByName('Articulated rail');
box.position={x:0,y:0,z:0};craft.reconfigure(revised);
assert.ok(!rail.visible&&rail.children.every(o=>!o.visible));
const before=part(first).position.clone();
assert.equal(craft.reconfigure(airframePreset('hex')),false);
const invalid=structuredClone(revised);invalid.nozzles[0].direction=V();
assert.throws(()=>craft.reconfigure(invalid),RangeError);
same(part(first).position,before);assert.ok(craft.reconfigure(initial));
assert.ok(rail.visible&&rail.children.every(o=>o.visible));
craft.update({powered:false});assert.equal(lamp(first).emissiveIntensity,0);
craft.update(null);assert.ok(!plume(first).visible);
craft.select(null);assert.ok(!bracket.visible);

// Geometry buffers are shared inside the model and released only once.
const watched=new Map();
for(const selection of [first,load,'core',null]){
  craft.select(selection);
  craft.group.traverse(o=>{
    for(const asset of [o.geometry,o.material]){
      if(!asset||watched.has(asset))continue;
      watched.set(asset,0);
      asset.addEventListener('dispose',()=>watched.set(asset,watched.get(asset)+1));
    }
  });
}
craft.dispose();craft.dispose();
assert.ok([...watched.values()].every(count=>count===1));
assert.equal(craft.group.children.length,0);
const bare=createFrameModel({...design,payloads:[],nozzles:[]});
assert.deepEqual([...bare.parts.keys()],['core']);bare.dispose();
console.log('PASS airframe mounts, geometry, selection, nozzle axes, telemetry and cleanup');
