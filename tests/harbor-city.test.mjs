import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import * as T from '../dist/vendor/three.module.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {SUN_DIRECTION} from '../dist/visual-presets.js';
import {createEnvironment} from '../dist/city-environment.js';
import {RoadsterSim} from '../dist/physics.js';
import {RENDER_PROFILES} from '../dist/render-profiles.js';
import {CITY_PRACTICAL_LIGHT_BUDGET} from '../dist/city-practical-lights.js';
import {CITY_BUILDINGS} from '../dist/city-data.js';
import {LANDMARK_WATER_VOLUMES} from '../dist/city-landmarks.js';
import {createRouteSurfacePreset,queryRouteSurface,routeSurfaceHash} from '../dist/route-surface.js';
import {buildWetReflectionCamera} from '../dist/wet-road-reflection.js';
import {mirrorPlane,createReflections} from '../dist/harbor/reflections.js';
import {directions,printAtlas} from '../dist/harbor/print.js';
import {railPose,railLength} from '../dist/harbor/orbit-rail.js';
import {horizonShadow} from '../dist/harbor/horizon-shadow.js';
import {cityMeshKit} from '../dist/harbor/mesh-kit.js';
import {buildBuildings} from '../dist/harbor/architecture.js';
import {buildDistricts} from '../dist/harbor/districts.js';
import {bodyMesh} from '../dist/harbor/residents-mesh.js';
import {residentBudgets,walkCycle,writeResident} from '../dist/harbor/residents.js';
import {ferryPose} from '../dist/harbor/waterfront.js';
import {hoistPose} from '../dist/harbor/air-coast.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';

const checks=[],rows=[];
function pass(s){checks.push(s);console.log('PASS '+s);}
const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,16/9,.07,2300);
const geometry=new RoadsterSim().getWorldGeometry();
const renderer={getDrawingBufferSize:v=>v.set(1280,720)};
const oldSky=new T.Color(0x771212),oldFog=new T.FogExp2(0x1e5585,.01),oldMap=new T.Texture();
Object.assign(scene,{background:oldSky,fog:oldFog,environment:oldMap,environmentIntensity:.48});
const city=createEnvironment(scene,renderer,geometry,camera);
await city.ready;
const materials=new Map(),budget=city.stats.renderBudget;
const p=new T.Vector3(-200,.62,-345),car=new T.Group();
car.position.copy(p);scene.add(car);city.setVehicleRoot(car);

function compile(material) {
  // Run the actual CPU hooks on a fresh copy of the vendored shader sources.
  // A real graphics driver is still required for compilation and pixel checks.
  const {vertexShader,fragmentShader}=T.ShaderLib.standard;
  const shader={uniforms:{},vertexShader,fragmentShader};
  material.onBeforeCompile(shader,renderer);
  return shader;
}

let instances=0,sheets=0;
assert.equal(city.stats.buildings,CITY_BUILDINGS.length);
assert.equal(city.stats.liveScene.parts,new Set(geometry.map(g=>g.id)).size);
for(const object of city.root.children.filter(o=>o.isMesh)){
  materials.set(object.material.name.split(' / ').at(-1),object.material);
  const g=object.geometry;
  assert.ok(g.boundingSphere&&Number.isFinite(g.boundingSphere.radius),object.name);
  for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite),object.name);
  assert.ok(g.index.array.every(i=>i>=0&&i<g.attributes.position.count),object.name);
  assert.equal(g.attributes.harborSurface.count,object.isInstancedMesh?object.count:g.attributes.position.count);
  if(object.isInstancedMesh){
    assert.ok(object.instanceMatrix.array.every(Number.isFinite),object.name);
    assert.ok(object.instanceColor.array.every(Number.isFinite),object.name);
    const matrix=new T.Matrix4();
    for(let i=0;i<object.count;i++){
      object.getMatrixAt(i,matrix);
      assert.ok(matrix.determinant()>0,object.name+' has a degenerate or inverted transform '+i);
    }
    instances+=object.count;
  }else{
    assert.equal(g.attributes.uv.count,g.attributes.position.count);
    if(object.material.name.endsWith('print'))assert.ok(g.attributes.uv.array.every(v=>v>=0&&v<=1));
    sheets+=g.index.count/3;
  }
}
assert.ok(instances&&sheets);
for(const name of ['roof','facade','panel','structure','glass','leaves','print','asphalt','water','marking']){
  const material=materials.get(name);
  assert.ok(material?.isMeshStandardMaterial,name);
  const shader=compile(material);
  assert.ok(shader.uniforms.harborField.value.isDataTexture);
  assert.ok(shader.uniforms.harborHorizon.value.isDataTexture);
  assert.equal(shader.uniforms.harborNight.value,0);
  assert.equal(shader.uniforms.harborOcclusion.value,0);
  assert.equal(material.transparent,name==='glass');
  assert.equal(material.depthWrite,name!=='glass');
}
pass('City solids have a visual owner, and generated batches have finite transforms, vertices, valid indices and material bindings');

// Bind the printed turn tiles back to their actual world-space quads. Verify
// orientation from the UV baseline. At the first bend the plate is vertical
// on the real beam. Subsequent plates follow the roadway, including grade.
const atlas=printAtlas(),advance=new Map();
for(const mesh of city.root.children.filter(o=>o.material===materials.get('print'))){
  const {position,normal,uv}=mesh.geometry.attributes;
  for(let i=0;i<uv.count;i+=4){
    const id=directions.findIndex((_,j)=>atlas.tiles['direction'+j].uv.every(([u,v],offset)=>
      Math.abs(uv.getX(i+offset)-u)<1e-6&&Math.abs(uv.getY(i+offset)-v)<1e-6));
    if(id<0)continue;
    const center=new T.Vector3().fromBufferAttribute(position,i).lerp(new T.Vector3().fromBufferAttribute(position,i+2),.5);
    assert.ok(!advance.has(id));
    const point=j=>new T.Vector3().fromBufferAttribute(position,i+j);
    const face=new T.Vector3().fromBufferAttribute(normal,i),toward=point(0).sub(point(3)).normalize();
    const bounds=new T.Box3().setFromPoints([point(0),point(1),point(2),point(3)]);
    if(id===0){
      assert.ok(bounds.min.y>=5.02&&bounds.max.y<=5.4);
      assert.ok(Math.abs(bounds.min.z+174)<.03&&Math.abs(face.y)<1e-5);
    }else{
      assert.ok(face.y>.996);
      for(const j of [0,1,2,3]){
        const {x,y}=point(j);
        const deck=id===7?(x-180)*.08:0;
        assert.ok(y>deck&&y<deck+.025,'Ground sign clear of the deck by less than 25 mm');
      }
    }
    advance.set(id,{center,normal:id===0?face:toward,bounds});
  }
}
// At the low Weave portrait, sample both the ramped prism shell and the
// flush storm grate. Close-up hardware should not turn into a tyre obstacle.
{
  const lensNormals=new Set(),heights=[],grate=[];
  for(const o of city.root.children){
    const stud=o.material===materials.get('panel');
    if(!stud&&o.material!==materials.get('marking'))continue;
    const {position,normal,harborSurface}=o.geometry.attributes;
    for(let i=0;i<position.count;i++){
      const x=position.getX(i),z=position.getZ(i),y=position.getY(i);
      if(stud&&Math.abs(x+204.52)<.07&&Math.abs(z+337)<.08){
        heights.push(y);
        if(harborSurface.getX(i)>1)lensNormals.add(Math.sign(normal.getZ(i)));
      }
      if(!stud&&Math.hypot(x+198.04,z+337.58)<.36)grate.push(y);
    }
  }
  assert.deepEqual([...lensNormals].sort(),[-1,1]);
  assert.equal(Math.min(...heights),0);assert.ok(Math.max(...heights)<=.03);
  assert.ok(grate.length>=12&&grate.every(y=>y>0&&y<=.01));
}
pass('Low-lens hardware has opposed reflectors on a grounded shell and a flush drain cover');

// Exercise the same moving vertex stream used by the renderer. Check room
// ownership against the solver solids, including front glazing and each
// turning passenger's swept reach. The feet use independent shadow discs,
// so sample actual sole vertices to detect a hovering body.
const plan=(()=>{
  const kit=cityMeshKit();
  buildBuildings(kit,geometry,atlas);buildDistricts(kit,geometry,atlas);
  return kit.residents;
})();
assert.equal(plan.length,city.stats.residents.planned);
assert.ok(new Set(plan.map(p=>p.owner)).size>20);
const owners=new Map(geometry.map(g=>[g.id,g])),bodies=new Map();
const palette=new Float32Array(17*12),posed=new Float32Array(6000),normals=new Float32Array(6000);
const actions=new Set();
let roomClearance=Infinity;
for(const actor of plan){
  const owner=owners.get(actor.owner);
  assert.ok(owner,actor.owner);
  const {position:[x,y,z],size:[sx,sy,sz],quaternion:q}=owner;
  assert.ok(Math.abs(q[0])+Math.abs(q[1])+Math.abs(q[2])<1e-7,'Test assumes axis-aligned rooms');
  actions.add(actor.action);
  for(const close of [true,false]){
    const key=[actor.role,actor.look,close,actor.floor].join('/');
    if(!bodies.has(key))bodies.set(key,bodyMesh(actor.role,actor.look,close,actor.floor));
    const asset=bodies.get(key);
    assert.ok(asset.vertices*3<=posed.length);
    for(let step=0;step<47;step++){
      writeResident(actor,asset,step*1.217,palette,posed,normals);
      let sole=Infinity;
      for(let i=0;i<asset.vertices;i++){
        const u=i*3;
        roomClearance=Math.min(roomClearance,sx*.5-Math.abs(posed[u]-x),
          sy*.5-Math.abs(posed[u+1]-y),sz*.5-Math.abs(posed[u+2]-z));
        if(asset.j[i]===7||asset.j[i]===13)sole=Math.min(sole,posed[u+1]-actor.origin[1]);
      }
      assert.ok(roomClearance>.04,actor.owner+' leaves the sealed room');
      assert.ok(sole>=0&&sole<.01,actor.owner+' loses contact with the floor');
    }
  }
}
assert.deepEqual(actions,new Set(['seated','serve','phone','walk','look']));
// Distance between swept centre lines is independent of the animation
// phases. Bounding both paths by rectangles is conservative at corners.
const lanes=plan.map(({origin:[x,y,z],walk,yaw})=>({
  x,y,z,dx:walk*Math.abs(Math.cos(yaw)),dz:walk*Math.abs(Math.sin(yaw))
}));
for(const [i,a] of lanes.entries()){
  for(let j=0;j<i;j++){
    const b=lanes[j];
    if(Math.abs(a.y-b.y)>2)continue;
    const dx=Math.max(0,Math.abs(a.x-b.x)-a.dx-b.dx);
    const dz=Math.max(0,Math.abs(a.z-b.z)-a.dz-b.dz);
    assert.ok(Math.hypot(dx,dz)>.68,'Overlapping passenger lanes');
  }
}
for(let i=0;i<8;i++){
  let previous;
  for(const u of [.12,.44,.83]){
    const pose=walkCycle(3.1,0,.438*(i+u));
    const stance=pose.offset+Math.sin(pose.turn)*(i%2?pose.right:pose.left);
    assert.equal(i%2?pose.liftRight:pose.liftLeft,0);
    assert.ok((i%2?pose.liftLeft:pose.liftRight)>0);
    if(previous!==undefined)assert.ok(Math.abs(previous-stance)<1e-8);
    previous=stance;
  }
}
pass('Both character meshes stay inside sealed solids across sampled poses and maintain sole contact through alternating steps');
atlas.texture.dispose();
assert.equal(advance.size,directions.length);
const route=city.getBenchmarkRoute().points.slice(0,-1).map(v=>new T.Vector3(...v));
let bend=0;
for(let id=1;id<=route.length;id++){
  const i=id%route.length,corner=route[i];
  const approach=corner.clone().sub(route.at(i-1)).normalize();
  const exit=route[(i+1)%route.length].clone().sub(corner).normalize();
  const turn=approach.clone().cross(exit).y;
  if(Math.abs(turn)<.1)continue;
  const {center,normal}=advance.get(bend);
  const [,direction,metres]=directions[bend];
  const distance=center.clone().sub(corner).dot(normal);
  assert.ok(normal.dot(approach)<-.99);
  assert.equal(direction,turn>0?'left':'right');
  assert.ok(Math.abs(distance-metres)<2);
  bend++;
}
assert.equal(bend,4);
for(const [id,corner,dx,dz] of [
  [4,[-200,0,-132.5],1,0],[5,[100,0,-132.5],0,-1],
  [6,[100,0,-400],-1,0],[7,[300,8,300],-1,0]
]){
  const {center,normal}=advance.get(id);
  const look=new T.Vector3(dx,0,dz);
  assert.ok(normal.dot(look)>.996);
  assert.ok(Math.abs(center.clone().sub(new T.Vector3(...corner)).dot(look)-directions[id][2])<2);
}
for(const mesh of city.root.children.filter(o=>o.material===materials.get('marking'))){
  const {position}=mesh.geometry.attributes,indices=mesh.geometry.index.array;
  const bounds=new T.Box3(),v=new T.Vector3();
  for(let i=0;i<indices.length;i+=3){
    bounds.makeEmpty();
    for(let j=0;j<3;j++)bounds.expandByPoint(v.fromBufferAttribute(position,indices[i+j]));
    bounds.expandByScalar(.059);
    for(const [id,mark] of advance){
      if(mark.bounds.intersectsBox(bounds))assert.fail('Direction '+id+' overlaps road paint at '+bounds.min.toArray());
    }
  }
}
pass('The eight turn warnings follow the deck or beam, face the approach, preserve distance and avoid the lane paint');

// Check the entire loop including corner clearances to the square flight
// boundary. The leading car and trailers use the same arc-length function.
for(let s=-17;s<=railLength+17;s+=.5){
  const {p,yaw}=railPose(s),next=railPose(s+.5),wrap=railPose(s+railLength);
  assert.ok(Math.max(Math.abs(p[0]),Math.abs(p[2]))>709);
  assert.ok(Math.abs(Math.hypot(next.p[0]-p[0],next.p[2]-p[2])-.5)<.00001);
  assert.ok(Math.abs((next.p[0]-p[0])/.5-Math.cos(yaw))<.003);
  assert.ok(Math.abs((next.p[2]-p[2])/.5+Math.sin(yaw))<.003);
  assert.ok(Math.hypot(...p.map((v,i)=>wrap.p[i]-v))<1e-8);
}
const rolling=city.root.getObjectByName('Harbor / offshore rail traffic');
const trainPose=new T.Matrix4(),point3=new T.Vector3();
let fleetTriangles=0;
for(const carPart of rolling.children){
  assert.equal(carPart.material,materials.get('structure'));
  assert.equal(carPart.instanceColor.count,carPart.count);
  const g=carPart.geometry,{position,normal,harborSurface}=g.attributes;
  assert.ok(harborSurface.array.every(Number.isFinite));
  assert.equal(harborSurface.count,position.count);
  for(let j=0;j<normal.count;j++){
    point3.fromBufferAttribute(normal,j);
    assert.ok(Math.abs(point3.length()-1)<1e-5,carPart.name+' has a degenerate face');
  }
  for(let i=0;i<carPart.count;i++){
    carPart.getMatrixAt(i,trainPose);
    assert.ok(Math.abs(trainPose.determinant()-1)<1e-6);
    for(let j=0;j<position.count;j++){
      point3.fromBufferAttribute(position,j).applyMatrix4(trainPose);
      assert.ok(Math.max(Math.abs(point3.x),Math.abs(point3.z))>700);
      assert.ok(point3.y>=39.77&&point3.y<49);
    }
  }
  fleetTriangles+=carPart.count*g.index.count/3;
}
assert.ok(fleetTriangles>0&&fleetTriangles<25000);
pass('The continuous scenic rail has tangent-aligned carriages and stays outside the flight envelope');

for(let side=0;side<4;side++){
  const berths=new Set();
  for(let t=-.5;t<=246.5;t+=.25){
    const {p,x,velocity,moored}=ferryPose(t,side);
    assert.ok(Math.abs(Math.max(Math.abs(p[0]),Math.abs(p[2]))-716)<1e-7);
    assert.equal(p[1],-5);
    assert.ok(Math.abs(x)<=525&&Math.abs(velocity)<=10.5);
    const measured=(ferryPose(t+.001,side).x-ferryPose(t-.001,side).x)/.002;
    assert.ok(Math.abs(measured-velocity)<.001);
    if(moored){
      assert.equal(Math.abs(velocity),0);assert.equal(Math.abs(x),525);
      berths.add(x);
    }
  }
  assert.deepEqual(berths,new Set([-525,525]));
}
for(let t=0;t<=104;t+=.125){
  const {x,y}=hoistPose(t);
  assert.ok(x>=907&&x<=1021&&y>=16&&y<=40);
  if(y<40)assert.equal(Math.abs(x-964),57);
}
pass('Offshore ferries match their speed through both berths and port gantries traverse only at full clearance');

// Check the generated street meshes, not just the solver data. Cables,
// suspended signs and girders used to intrude into these open flight paths.
// These few known clear prisms do not constitute a global collision proof.
const clearPaths=[
  ['Weave entry above',[-206.94,5.448,-322.6],[-193.06,27.2,-317.92]],
  ['Weave entry below',[-206.94,.204,-322.6],[-193.06,4.984,-317.92]],
  ['Weave exit above',[-206.94,5.448,-174.1],[-193.06,27.2,-169.4]],
  ['Weave exit below',[-206.94,.204,-174.1],[-193.06,4.984,-169.4]],
  ['Foundry bridge below',[91.1,.14,312],[108.9,8.64,318]],
  ['Foundry bridge above',[91.1,11.21,312],[108.9,87,318]],
  ['Foundry service slot',[91.1,9.044,313.28],[108.9,10.41,316.72]],
  ['Garden launch',[-414,.11,171],[-386,86,177]],
  ['Conservatory interior',[-497,19.78,238],[-489,23.9,318]],
  ['Tidal west court',[-45.64,.711,176.4],[-34.36,53,189.6]],
  ['Tidal east court',[34.36,.711,176.4],[45.64,53,189.6]],
  ['Quay crane reach',[-525,2.94,-500],[-521,18.24,-496]],
  ['Field test west',[-48,.112,-51],[-24,80,-27]],
  ['Field test east',[24,.112,-51],[48,80,-27]],
  ['Weave departure',[-204.95,.18,-386],[-195.05,90,-322.4]],
  ['Exchange skylight',[-201.22,.18,-317.7],[-198.78,7.43,-174.4]],
  ['Forum departure',[395,8.08,151],[405,160,399]],
  ['Forum west approach',[306,8.11,317],[384,160,326]],
  ['Skyway deck',[194,14.1,-83],[206,160,83]],
  ['Skyway underneath',[196.25,9.3,-80],[203.75,13.32,80]],
  ['Crosstown flyover',[-327,20.1,-231],[327,160,-219]],
  ['Crosstown underneath',[-201.27,16.5,-235],[-198.73,19.33,-215]]
].map(([name,lo,hi])=>({name,bounds:new T.Box3(new T.Vector3(...lo),new T.Vector3(...hi))}));
{
  const matrix=new T.Matrix4(),box=new T.Box3(),vertex=new T.Vector3();
  const flightBounds=new T.Box3(new T.Vector3(-703,-18,-703),new T.Vector3(703,353,703));
  for(const object of city.root.children.filter(o=>o.userData.renderDetail)){
    const g=object.geometry;
    const check=()=>{
      if(object.userData.renderDetail==='vista'&&object.material!==materials.get('water')){
        if(flightBounds.intersectsBox(box))assert.fail('Outer scenery in the flight zone '+object.name+' at '+box.min.toArray());
        return;
      }
      for(const path of clearPaths)if(path.bounds.intersectsBox(box))
        assert.fail(path.name+' obstructed by '+object.name+' at '+box.min.toArray());
    };
    if(object.isInstancedMesh){
      if(!g.boundingBox)g.computeBoundingBox();
      for(let j=0;j<object.count;j++){
        object.getMatrixAt(j,matrix);box.copy(g.boundingBox).applyMatrix4(matrix);check();
      }
    }else{
      for(let i=0;i<g.index.count;i+=3){
        box.makeEmpty();
        for(let j=0;j<3;j++)box.expandByPoint(vertex.fromBufferAttribute(g.attributes.position,g.index.array[i+j]));
        check();
      }
    }
  }
}
pass('Sampled takeoff, bridge, landmark and high-road flight corridors remain clear of decorative meshes');

// Bidirectional samples catch two different defects. A visual body can
// project into free space. A contact can also lack a visible surface. Work
// from the actual batches after assembly, so this test is independent of
// how a builder recorded its ownership. Bounds on rods are conservative.
function staticClearance(){
  const corners=[];
  for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])corners.push(new T.Vector3(x,y,z));
  const points=corners.slice();
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1])points.push(new T.Vector3().setComponent(axis,sign));
  const step=16,space=new Map(),faces=new Map(),probes=[];
  const key=(x,z)=>Math.floor(x/step)*65536+Math.floor(z/step);
  function visit(bounds,callback){
    for(let x=Math.floor(bounds.min.x/step);x<=Math.floor(bounds.max.x/step);x++)
      for(let z=Math.floor(bounds.min.z/step);z<=Math.floor(bounds.max.z/step);z++)callback(x*65536+z);
  }
  function push(map,id,value){
    if(!map.has(id))map.set(id,[]);
    map.get(id).push(value);
  }
  const v=new T.Vector3(),q=new T.Vector3(),axis=new T.Vector3(),box=new T.Box3(),scale=new T.Vector3();
  const world=new T.Matrix4(),inverse=new T.Matrix4(),tri=new T.Triangle();
  for(const body of geometry){
    const half=new T.Vector3(...body.size).multiplyScalar(.5);
    world.makeRotationFromQuaternion(new T.Quaternion(...body.quaternion)).setPosition(...body.position);
    const inv=world.clone().invert(),bounds=new T.Box3().setFromCenterAndSize(v.set(0,0,0),scale.fromArray(body.size));
    const seat=body.kind==='landmark'&&(/-bench-.*-seat$|-cafe-seat-/.test(body.id));
    visit(bounds.applyMatrix4(world).expandByScalar(.16),id=>push(space,id,{inv,half,seat}));
    for(const dir of points){
      // The single city floor is surfaced on the top only.
      if(body.kind==='floor'&&dir.y!==1)continue;
      const point=dir.clone().multiply(half).applyMatrix4(world);
      const roof=dir.y===1&&dir.x===0&&dir.z===0&&body.kind==='building';
      const sample={body,point,tolerance:roof?.037:.108,covered:false};
      probes.push(sample);push(faces,key(point.x,point.z),sample);
    }
  }
  let count=0;
  const gap=(p,h)=>Math.hypot(Math.max(0,Math.abs(p.x)-h.x),Math.max(0,Math.abs(p.y)-h.y),Math.max(0,Math.abs(p.z)-h.z));
  function confirm(p,name){
    count++;
    for(const {inv,half,seat} of space.get(key(p.x,p.z))||[]){
      q.copy(p).applyMatrix4(inv);
      if(gap(q,half)<.151)return;
      // Some landmark benches only own the seat plate. Allow the narrow
      // legs below that plate, within its footprint, down to the pavement.
      if(seat&&q.y<0&&p.y>=-.001&&Math.abs(q.x)<=half.x&&Math.abs(q.z)<=half.z)return;
    }
    assert.fail(name+' outside the solid envelope at '+p.toArray());
  }
  function cover(cell,mesh){
    const batch=faces.get(cell);
    if(!batch)return;
    for(const sample of batch){
      if(sample.covered||!box.containsPoint(sample.point))continue;
      const p=sample.point;
      const d=mesh.isInstancedMesh?gap(q.copy(p).applyMatrix4(inverse),scale):
        tri.closestPointToPoint(p,q).distanceTo(p);
      if(d<=sample.tolerance)sample.covered=true;
    }
  }
  for(const mesh of city.root.children){
    const layer=mesh.userData.renderDetail;
    if(!layer||['vista','leaves'].includes(layer)||[materials.get('water'),materials.get('leaves')].includes(mesh.material))continue;
    const g=mesh.geometry;
    if(mesh.isInstancedMesh){
      if(!g.boundingBox)g.computeBoundingBox();
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,world);
        scale.setFromMatrixScale(world).multiplyScalar(.5);
        // Trunk proxies are checked from the contact side. Branches and
        // leaf clusters above them are scenery, with no vehicle collision.
        if(layer!=='trees'||g.type==='BoxGeometry'){
          for(const dir of corners)confirm(v.copy(dir).multiplyScalar(.5).applyMatrix4(world),mesh.name);
          confirm(v.setFromMatrixPosition(world),mesh.name);
          for(let j=0;j<3;j++){
            const h=scale.getComponent(j);
            if(h<=2)continue;
            axis.set(0,0,0);
            for(let u=1.8;u<2*h;u+=1.8)confirm(v.copy(axis.setComponent(j,(u/h-1)*.5)).applyMatrix4(world),mesh.name);
          }
        }
        inverse.extractRotation(world).setPosition(v.setFromMatrixPosition(world)).invert();
        box.copy(g.boundingBox).applyMatrix4(world).expandByScalar(.11);
        visit(box,id=>cover(id,mesh));
      }
    }else{
      const {position}=g.attributes;
      for(let j=0;j<position.count;j++)confirm(v.fromBufferAttribute(position,j),mesh.name);
      for(let i=0;i<g.index.count;i+=3){
        tri.setFromAttributeAndIndices(position,...g.index.array.subarray(i,i+3));
        confirm(tri.getMidpoint(v),mesh.name);
        box.setFromPoints([tri.a,tri.b,tri.c]).expandByScalar(.11);
        visit(box,id=>cover(id,mesh));
      }
    }
  }
  const missing=probes.filter(p=>!p.covered);
  assert.deepEqual(missing.slice(0,6).map(({body,point})=>[body.id,point.toArray()]),[]);
  return {visualSamples:count,contactSamples:probes.length,solids:geometry.length,flightPrisms:clearPaths.length};
}
const clearance=staticClearance();
pass('Static scene samples fit the collision envelope and every solid has visible support near its sampled faces and corners');


const shadow=horizonShadow([{id:'test',kind:'building',size:[10,24,12],position:[0,12,0],quaternion:[0,0,0,1]}],[1,1,0],100,100);
const height=(x,z)=>shadow.map.image.data[(z+50)*100+(x+50)];
assert.equal(height(-24,0),24);
assert.ok(height(-7,0)>7&&height(-7,0)<15);
assert.equal(height(12,0),0);
assert.equal(height(-35,0),0);
shadow.map.dispose();
pass('Sheared distant shadows fall away from the sun and resolve height along a projected ray');

const u=compile(materials.get('asphalt')).uniforms;
const {data,width}=u.harborPlan.value.image;
const coating=(x,z)=>data[(Math.floor((z+640)*width/1280)*width+Math.floor((x+640)*width/1280))*4+3];
for(const [x,z] of [[-200,-155],[0,-132.5],[100,-335],[400,300],[-430,-416]])assert.equal(coating(x,z),0);
assert.ok(coating(-537,296)>180);
assert.ok(coating(38,218)>70);
pass('The shared flush ground plan preserves ground and upper roads while separating paving and botanical land cover');

const planned=createRouteSurfacePreset('after-rain');
city.setRouteSurfaceDescription(planned);
assert.equal(city.stats.preparedRoute.hash,routeSurfaceHash(planned));
assert.ok(Object.isFrozen(city.getRouteSurfaceDescription()));
assert.equal(u.routeCount.value,planned.regions.length);
assert.equal(city.root.children.filter(o=>o.userData.markPlan).length,1);
for(const region of planned.regions) {
  const {minX,maxX,minZ,maxZ}=region.bounds;
  for(const [x,z] of [[minX,minZ],[maxX,maxZ],[(minX+maxX)/2,(minZ+maxZ)/2]]){
    const actual=queryRouteSurface(planned,x,z);
    let expected=null;
    for(let i=0;i<u.routeCount.value;i++){
      const b=u.routeBounds.value[i];
      if(x>=b.x&&x<=b.y&&z>=b.z&&z<=b.w)expected=u.routeValues.value[i];
    }
    assert.deepEqual(expected.toArray(),[actual.opticalWetness,actual.roughness,Number(actual.kind==='metal'),Number(actual.kind==='patch')]);
  }
}
const invalid=structuredClone(planned);invalid.regions[0].bounds.minX=NaN;
assert.throws(()=>city.setRouteSurfaceDescription(invalid));
assert.equal(city.stats.preparedRoute.hash,routeSurfaceHash(planned));
function rainResources(mesh){
  const disposed=[];
  for(const part of [mesh.geometry,mesh.material,mesh.material.uniforms.rainShelter.value])
    part.addEventListener('dispose',()=>disposed.push(part));
  return ()=>{assert.equal(mesh.parent,null);assert.equal(disposed.length,3);assert.equal(new Set(disposed).size,3);};
}
const rainName='Harbor / wind-driven rain';
{
  const stats=city.stats.precipitation,initial=city.getPresentation(),rev=city.preparationRevision;
  assert.equal(city.getPrecipitation(),false);assert.equal(city.rainExposure(p),0);
  assert.equal(city.setPrecipitation(false),true);assert.equal(city.setPrecipitation('on'),false);
  assert.equal(stats.allocated,false);assert.equal(stats.draws,0);
  assert.equal(city.root.getObjectByName(rainName),undefined);
  assert.equal(city.setPrecipitation(true),true);
  for(const invalid of [null,{},[1,2,3],{x:0,y:NaN,z:1}])assert.equal(city.rainExposure(invalid),0);
  assert.equal(city.rainExposure(p),1);
  for(const [x,y,z,visible] of [[200,.6,0,0],[200,14.6,0,1],[-200,.6,-320,0],[-200,5,-320,1],
    [-206,.6,-269,0],[36,.6,10,0],[0,760,51,1]])
    assert.equal(city.rainExposure({x,y,z}),visible,'Cabin exposure at '+[x,y,z]);
  const transition=Array.from({length:41},(_,j)=>city.rainExposure({x:-200,y:.6,z:-323+.05*j}));
  assert.ok(transition[0]>.8&&transition.at(-1)<.2);
  for(let i=1;i<transition.length;i++)assert.ok(transition[i]<=transition[i-1]+1e-8&&transition[i-1]-transition[i]<.08);
  const rain=city.root.getObjectByName(rainName),checkReleased=rainResources(rain);
  const uniforms=rain.material.uniforms,atlas=uniforms.rainShelter.value;
  const {data,width:n}=atlas.image,shear=uniforms.rainShear.value;
  assert.equal(city.setPrecipitation(true),true);
  assert.equal(city.preparationRevision,rev);
  assert.equal(city.root.getObjectByName(rainName),rain);
  assert.deepEqual(city.getPresentation(),initial);
  assert.equal(city.stats.preparedRoute.hash,routeSurfaceHash(planned));
  assert.equal(stats.draws,1);assert.equal(stats.allocated,true);assert.equal(stats.shelterBytes,data.byteLength);
  assert.ok(rain.userData.skipContactAO&&!rain.castShadow&&rain.material.depthTest&&!rain.material.depthWrite&&rain.material.forceSinglePass);
  assert.ok(rain.geometry.isInstancedBufferGeometry&&rain.geometry.index.count===6);
  assert.equal(atlas.format,T.RedIntegerFormat);assert.equal(atlas.magFilter,T.NearestFilter);
  // Coordinates here are the y=0 intercept of each oblique rain ray.
  const cell=x=>Math.floor((x*shear.z+.5)*n);
  const surface=(x,z)=>data[cell(x)+n*cell(z)]/256-8;
  for(const [x,z,h] of [[-200,-345,0],[-200,-320,5.4],[-200,-269,0],[36,10,8.5],
    [400,272,8],[200,-26,14],[0,-225,20],[-450,-542,1.35],[0,711,-5]])
    assert.ok(Math.abs(surface(x,z)-h)<.003,'Rain elevation at '+[x,z]);
  assert.ok(surface(-206,-269)>7,'The exchange roofs flank a real open slot');
  const y=surface(200,-120),z=((cell(-120)+.5)/n-.5)/shear.z+y*shear.y;
  assert.ok(Math.abs(y-(z+170)*14/85)<.003,'Oblique ray intersects the rising skyway');
  camera.position.set(-200,3,-350);city.update(511.98,p);
  camera.position.z+=1;city.update(512.02,p);
  assert.ok(Math.abs(uniforms.eyeVelocity.value.z-25)<.001);
  assert.ok(Math.abs(uniforms.rainTime.value-.02)<.001);
  camera.position.z+=250;city.update(512.04,p);
  assert.equal(uniforms.eyeVelocity.value.length(),0);
  for(const preset of ['wet-night','clear-day']){
    city.setWeatherPreset(preset);
    let previous=0;
    for(const quality of ['balanced','high','ultra']){
      city.setQuality(quality);
      assert.equal(city.getPrecipitation(),true);assert.equal(city.root.getObjectByName(rainName),rain);
      assert.equal(rain.geometry.instanceCount,stats.dropCount+stats.impactCount);
      assert.ok(rain.geometry.instanceCount>previous&&rain.geometry.instanceCount<=18432);
      assert.ok(rain.geometry.instanceCount<=rain.geometry.attributes.rainSeed.count);
      previous=rain.geometry.instanceCount;
      assert.equal(uniforms.harborNight.value,preset==='wet-night'?1:0);
      for(const mode of ['off','low-beam']){
        car.userData.lampMode=mode;city.update(513,p);
        assert.equal(uniforms.rainBeam.value,preset==='wet-night'&&mode==='low-beam'?1:0);
      }
      delete car.userData.lampMode;
      assert.equal(city.stats.preparedRoute.hash,routeSurfaceHash(planned));
    }
  }
  assert.equal(city.setPrecipitation(false),true);assert.equal(city.setPrecipitation(false),true);
  assert.equal(stats.shelterBytes,0);assert.equal(stats.allocated,false);assert.equal(stats.draws,0);
  assert.equal(city.rainExposure(p),0);assert.equal(scene.fog.density,initial.fogDensity);checkReleased();
}
pass('Optional visual rain follows actual elevated surfaces, remains independent of grip, and releases its resources');

let dayDisposed=0,duskDisposed=0;
{
  const dayMap=u.harborHorizon.value,day=city.getPresentation();
  dayMap.addEventListener('dispose',()=>dayDisposed++);
  const originalProgram=materials.get('asphalt').customProgramCacheKey(),rev=city.preparationRevision;
  assert.equal(city.getDusk(),false);assert.deepEqual(city.getSunDirection(),SUN_DIRECTION);
  assert.equal(city.setDusk(false),true);assert.equal(city.setDusk(1),false);
  assert.equal(city.preparationRevision,rev);
  assert.equal(city.setDusk(true),true);assert.equal(city.setDusk(true),true);
  assert.equal(city.preparationRevision,rev+1);
  assert.equal(city.stats.dusk,true);assert.equal(city.getDusk(),true);
  assert.equal(city.weatherPreset,'clear-day');assert.equal(u.harborWetness.value,day.wetness);
  assert.equal(u.harborNight.value,0);assert.equal(u.harborDusk.value,1);
  assert.equal(materials.get('asphalt').customProgramCacheKey(),originalProgram);
  const sun=new T.Vector3(...city.getSunDirection());
  assert.ok(Object.isFrozen(city.getSunDirection())&&Math.abs(sun.length()-1)<1e-12);
  assert.ok(sun.y>.08&&sun.y<.2&&sun.z>.97);assert.ok(u.harborSun.value.equals(sun));
  const sky=scene.getObjectByName('Harbor / marine atmosphere').material.uniforms;
  assert.equal(sky.sun,u.harborSun);assert.equal(sky.dusk,u.harborDusk);
  const duskMap=u.harborHorizon.value,shear=u.harborShear.value;
  duskMap.addEventListener('dispose',()=>duskDisposed++);
  assert.notEqual(duskMap,dayMap);assert.equal(duskMap.format,T.RGFormat);
  assert.equal(duskMap.image.data.byteLength,8*1024**2);
  assert.ok(Math.abs(shear.x-sun.x/sun.y)<1e-12&&Math.abs(shear.y-sun.z/sun.y)<1e-12);
  const sunset=city.getPresentation();assert.equal(sunset.id,day.id);assert.equal(sunset.night,false);
  assert.notEqual(sunset.sunColor,day.sunColor);assert.notEqual(sunset.fog,day.fog);
  assert.equal(city.exposureAt(p,true),sunset.exposure);
  assert.ok(city.exposureAt({x:100,y:1,z:-305},true)>sunset.exposure,'Offshore towers shade the Foundry approach');
  assert.equal(city.setPrecipitation(true),true);
  assert.equal(city.getDusk(),true);assert.equal(city.rainExposure(p),1);
  const rainUniforms=city.root.getObjectByName(rainName).material.uniforms;
  assert.equal(rainUniforms.harborSun,sky.sun);assert.equal(rainUniforms.harborDusk,sky.dusk);
  const tallest=Math.max(...geometry.map(g=>g.position[1]+g.size[1]*.5));
  for(const [quality,profile] of Object.entries(RENDER_PROFILES)){
    city.setQuality(quality);city.resize();city.update(530,p);
    assert.ok(city.wantsShadowUpdate(530,p));
    const lights=scene.children.filter(o=>o.isDirectionalLight&&o.castShadow);
    assert.equal(lights.length,profile.shadowCascades);
    for(const l of lights){
      assert.ok(l.position.clone().sub(l.target.position).normalize().distanceTo(sun)<1e-9);
      assert.ok(l.shadow.camera.far>tallest/sun.y+profile.shadowFar);
      assert.equal(l.color.getHex(),sunset.sunColor);
      assert.ok(l.intensity>0&&l.intensity<sunset.sunIntensity);
    }
    assert.equal(u.harborHorizon.value,duskMap);assert.equal(budget.probeSun.mapSize,profile.probeShadowSize);
    assert.equal(budget.practicalLights.headlightSpots,0);
    assert.equal(city.getPrecipitation(),true);
    assert.equal(city.stats.preparedRoute.hash,routeSurfaceHash(planned));
  }
  city.setPrecipitation(false);
  assert.equal(city.setDusk(false),true);assert.deepEqual(city.getPresentation(),day);
  assert.equal(u.harborHorizon.value,dayMap);assert.deepEqual(city.getSunDirection(),SUN_DIRECTION);
  assert.equal(city.setDusk(true),true);assert.equal(u.harborHorizon.value,duskMap);
  assert.equal(city.setWeatherPreset('wet-night'),true);
  assert.equal(city.getDusk(),false);assert.equal(city.setDusk(true),false);
  assert.equal(city.getPresentation().night,true);assert.equal(u.harborDusk.value,0);
  assert.equal(city.setWeatherPreset('clear-day'),true);assert.deepEqual(city.getPresentation(),day);
  assert.equal(dayDisposed,0);assert.equal(duskDisposed,0);
}
pass('Dusk follows one low sun across sky, live cascades and offshore shadows without changing the weather ID or route grip');

city.setWeatherPreset('wet-night');city.setQuality('ultra');
assert.equal(city.stats.preparedRoute.hash,routeSurfaceHash(planned));
city.setRouteSurfaceDescription(null);
assert.equal(u.routeCount.value,0);
assert.equal(city.root.children.some(o=>o.userData.markPlan),false);
pass('Road appearance follows solver region priority at edges, retains prepared maps through weather changes and removes timing paint on exit');

const anchors=city.getPracticalLightAnchors();
assert.equal(anchors.length,new Set(anchors.map(a=>a.id)).size);
for(const anchor of anchors){
  assert.ok(anchor.position.every(Number.isFinite)&&anchor.target.every(Number.isFinite));
  assert.ok(anchor.intensity>0&&anchor.position[1]>anchor.target[1]);
}
// Stop scene time exactly at zero and move the camera. Photography must
// resolve visible lamps even when the first frame arrived mid-crossfade.
{
  const frame=(x,y,z)=>{
    camera.position.set(x,y,z);camera.lookAt(x,y,z+10);camera.updateMatrixWorld(true);
    city.update(0,p,true);
    const {selectionSurfaceY,selected}=budget.practicalLights;
    assert.ok(selected.every(lamp=>lamp.gain===1));
    return {y:selectionSurfaceY,ids:selected.map(lamp=>lamp.id)};
  };
  const below=frame(200,1.7,-71);
  camera.position.y=15.4;camera.updateMatrixWorld(true);city.update(.016,p);
  assert.equal(budget.practicalLights.selectionSurfaceY,14);
  assert.ok(!budget.practicalLights.selected.some(lamp=>below.ids.includes(lamp.id)),
    'Returning to a deck view must not retain the lights or shadows from beneath it');
  const above=frame(200,15.4,-71);
  assert.equal(below.y,0);assert.ok(below.ids.some(id=>id.includes('soffit')));
  assert.equal(above.y,14);assert.ok(!above.ids.some(id=>below.ids.includes(id)));
  assert.ok(Math.abs(frame(200,9,-127).y-43*14/85)<1e-6);
  assert.ok(frame(-200,2,-346).ids.length>0);
  assert.deepEqual(frame(200,1.7,-71),below);
}
pass('Frozen camera changes reselect lights on the actual Skyway deck, ramp or road below');
const poses=[[-200,2,-352],[100,4,263],[400,11,284],[-499,6,218],[0,120,0],[33,810,47]];
const limits={balanced:[820000,400],high:[1150000,700],ultra:[1700000,1040]};
let time=0;
for(const weather of ['clear-day','wet-night']){
  assert.equal(city.setWeatherPreset(weather),true);
  for(const [name,profile] of Object.entries(RENDER_PROFILES)){
    city.setQuality(name);const lights=CITY_PRACTICAL_LIGHT_BUDGET[name];
    assert.equal(budget.probeSize,profile.probeSize);
    assert.equal(budget.wetRoadReflection.width,profile.reflectionWidth);
    assert.equal(budget.wetRoadReflection.height,profile.reflectionHeight);
    assert.equal(budget.wetRoadReflection.maximumHz,profile.reflectionHz);
    assert.equal(budget.shadowCascades,weather==='clear-day'?profile.shadowCascades:0);
    assert.equal(budget.probeSun.mapSize,weather==='clear-day'?profile.probeShadowSize:0);
    for(const position of poses){
      camera.position.fromArray(position);camera.lookAt(position[0],position[1]-.1,position[2]+10);
      camera.updateMatrixWorld(true);
      for(let i=0;i<9;i++){time+=.08;city.update(time,p);city.wantsShadowUpdate(time,p);}
      const {activeDistanceTriangles:triangles,activeDistanceBatches:batches,shadowDistanceTriangles:casts}=city.stats.liveScene;
      assert.ok(triangles<=limits[name][0]&&batches<=limits[name][1]&&casts<=triangles,name+' distance budget '+JSON.stringify({position,triangles,batches,casts}));
      const visible=new Set(city.root.children.filter(o=>o.visible).map(o=>o.userData.renderDetail));
      assert.ok(visible.has('mass')&&visible.has('vista'));
      if(position[1]>=800)assert.ok(!visible.has('detail')&&!visible.has('street'));
      if(position[2]===-352)assert.ok(visible.has('detail')&&visible.has('street'));
      const selected=budget.practicalLights.selected.map(a=>a.id);
      assert.equal(new Set(selected).size,selected.length);
      assert.equal(budget.practicalLights.headlightSpots,weather==='wet-night'?lights.heads:0);
      assert.ok(budget.spotShadowMaps<=lights.heads+lights.street);
      const population=city.stats.residents,limitsRoom=residentBudgets[name];
      assert.ok(population.active<=limitsRoom.people&&population.near<=population.active);
      assert.ok(population.vertices<=limitsRoom.vertices&&population.triangles<=2*population.vertices);
      if(position[2]===-352)assert.ok(population.active>0&&population.triangles>0);
      if(position[1]>=800)assert.equal(population.active,0);
      rows.push({weather,name,position,triangles,batches,casts,spots:budget.spotShadowMaps,residents:{...population}});
    }
  }
}
// Include the actual resident draw range and every movable offshore batch in
// this second pass. The synthetic grid also samples building interiors. It
// bounds generated geometry at these probes and is not a driving trajectory.
const activeHarbor=city.root.getObjectByName('Harbor / district activity');
const sweep=[];
for(const name of Object.keys(RENDER_PROFILES)){
  city.setQuality(name);
  let samples=0,maxBatches=0,maxTriangles=0,heaviest=null;
  for(const y of [2,23,182])for(let x=-600;x<=600;x+=50)for(let z=-600;z<=600;z+=50){
    camera.position.set(x,y,z);camera.lookAt(x,y-.25,z+6);camera.updateMatrixWorld();
    time+=.041;city.update(time,camera.position);
    const live=city.stats.liveScene;
    let drawn=live.activeDistanceTriangles+fleetTriangles,count=live.activeDistanceBatches+rolling.children.length;
    activeHarbor.traverseVisible(o=>{
      if(!o.isMesh)return;
      count++;
      drawn+=Math.min(o.geometry.index.count,o.geometry.drawRange.count)/3*(o.isInstancedMesh?o.count:1);
    });
    samples++;
    if(drawn>maxTriangles){maxTriangles=drawn;heaviest=[x,y,z];}
    maxBatches=Math.max(maxBatches,count);
  }
  const peak={name,samples,maxTriangles,heaviest,maxBatches};
  assert.ok(maxTriangles<=limits[name][0]&&maxBatches<=limits[name][1],JSON.stringify(peak));
  sweep.push(peak);
}
pass('Three elevation grids stay inside the generated geometry budget including resident, rail, ferry, rotor and crane meshes');
assert.equal(city.setWeatherPreset('unknown'),false);
assert.equal(city.setQuality('unknown'),false);
pass('City LOD, practical light allocation and reflection sizes stay within their profiles over low driving, deck and flight viewpoints');
{
  const view={x:-445,y:38,z:-603},out={x:0,z:-1},inland={x:0,z:1};
  assert.deepEqual(mirrorPlane(view,false,out),{water:'outer-harbor',y:-5,weight:1});
  assert.equal(mirrorPlane(view,false,inland).water,'south-canal');
  assert.equal(mirrorPlane({...view,y:3},true,out).y,0,'The parapet hides the sea from road level');
  assert.equal(mirrorPlane({...view,y:122},true,out),null);
}
assert.deepEqual(mirrorPlane({x:677,y:6,z:200},false),{water:'outer-harbor',y:-5,weight:1});
assert.equal(mirrorPlane({x:-200,y:2,z:-346},false),null);
assert.equal(mirrorPlane({x:402,y:9.3,z:291},true).y,8);
for(const [x,z,deck] of [[200,0,14],[-200,-225,20],[297,-228,20]]){
  assert.deepEqual(mirrorPlane({x,y:deck+2,z},true),{water:null,y:deck,weight:1});
  assert.equal(mirrorPlane({x,y:deck-3,z},true).y,0);
  assert.equal(mirrorPlane({x,y:deck+2,z},false),null);
}
assert.ok(mirrorPlane({x:206.9,y:16,z:15},true).weight<.01);
assert.equal(mirrorPlane({x:402,y:8.06,z:291},true),null);
assert.equal(mirrorPlane({x:402,y:88,z:291},true),null);
assert.equal(mirrorPlane({x:NaN,y:2,z:291},true),null);
for(const water of LANDMARK_WATER_VOLUMES){
  const pos={x:(water.minX+water.maxX)*.5,y:water.surfaceY+2,z:(water.minZ+water.maxZ)*.5};
  const plane=mirrorPlane(pos,false);
  assert.equal(plane.y,water.surfaceY);assert.equal(plane.weight,1);
  assert.equal(mirrorPlane({...pos,y:water.surfaceY+.08},false),null);
}
camera.position.set(-200,3,-347);camera.lookAt(-200,1,-305);camera.zoom=1.23;camera.updateProjectionMatrix();
const source=camera.projectionMatrix.clone();
const planeY=.015,{camera:virtual,baseProjection}=buildWetReflectionCamera(camera,undefined,{planeY,far:552});
assert.equal(camera.projectionMatrix.equals(source),true);
assert.equal(virtual.position.y,2*planeY-camera.position.y);
assert.equal(virtual.far,552);
const lens=camera.clone();lens.far=552;lens.updateProjectionMatrix();
assert.equal(lens.projectionMatrix.equals(baseProjection),true);
const identity=virtual.projectionMatrixInverse.clone().multiply(virtual.projectionMatrix).elements;
assert.ok(identity.every((v,i)=>Math.abs(v-Number(i%5===0))<1e-8));
assert.ok(new T.Vector3(-200,.7,-329).project(virtual).z>=-1);
assert.ok(new T.Vector3(-200,-1,-329).project(virtual).z< -1);
pass('The planar mirror respects water and upper decks, fades before altitude limits and clips below the receiver with a bounded lens');

// This renderer double tracks nested render state and asserts the identities of
// textures bound during the actual production reflection callbacks. There is
// no driver, shader compilation, GPU timing or visual comparison in this test.
const beforeTarget=new T.WebGLRenderTarget(213,171);
const screen=new T.Vector4(1,2,640,480),clip=new T.Vector4(3,4,600,420);
let target=beforeTarget,activeFace=2,mip=1,scissor=true;
const mock={
  coordinateSystem:T.WebGLCoordinateSystem,xr:{enabled:true},shadowMap:{needsUpdate:true,autoUpdate:true},
  getRenderTarget:()=>target,getActiveCubeFace:()=>activeFace,getActiveMipmapLevel:()=>mip,
  setRenderTarget:(rt,f=0,m=0)=>{target=rt;activeFace=f;mip=m;},
  getViewport:v=>v.copy(screen),setViewport:v=>screen.copy(v),
  getScissor:v=>v.copy(clip),setScissor:v=>clip.copy(v),getScissorTest:()=>scissor,setScissorTest:x=>{scissor=x;},
  clear(){assert.equal(scissor,false);},render(){assert.fail('Unexpected reflection pass');}
};
const sun={configure(size){this.size=size;},render(){this.captures++;},setActive(on){this.active=on;},active:false,captures:0};
const mirrorScene=new T.Scene(),body=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial()),decor=new T.Group();
const hidden=new T.Group(),small=new T.Group();hidden.visible=false;mirrorScene.add(body,decor,hidden,small);
const groups=[{object:small,layer:'detail'}];
const veil=new T.Group();mirrorScene.add(veil);
const reflections=createReflections({scene:mirrorScene,renderer:mock,camera,shared:u,probeSun:sun,groups,precipitation:{mesh:veil}});
const excluded=[body,decor,hidden];
body.material.envMapIntensity=.79;
reflections.setVehicle(body);reflections.configure(RENDER_PROFILES.balanced,true);
let mirrorPasses=0,facePasses=0,injectFailure=false;
u.harborOcclusion.value=1;
mock.render=(s,c)=>{
  assert.equal(s,mirrorScene);assert.equal(veil.visible,false);
  assert.equal(mock.xr.enabled,false);
  assert.equal(decor.visible,false);assert.equal(hidden.visible,false);
  assert.equal(u.harborOcclusion.value,0);
  assert.equal(u.harborMirrorWeight.value,0);
  if(target.isWebGLCubeRenderTarget){
    assert.equal(activeFace,facePasses%6);
    assert.equal(small.visible,false);assert.equal(body.visible,false);
    // A later capture reuses the same texture. Hiding the vehicle prevents
    // that receiver from being drawn into its own texture.
    if(!facePasses)assert.equal(body.material.envMap,null);
    facePasses++;
  }else{
    assert.equal(body.visible,true);assert.equal(small.visible,true);
    assert.equal(u.harborMirror.value,null,'The active planar render target must never be sampled');
    assert.equal(c.far,552);
    if(injectFailure)throw Error('injected mirror failure');
    mirrorPasses++;
  }
};
const restored=()=>{
  assert.equal(veil.visible,true);assert.equal(target,beforeTarget);assert.equal(activeFace,2);assert.equal(mip,1);
  assert.equal(scissor,true);assert.equal(mock.xr.enabled,true);assert.equal(mock.shadowMap.autoUpdate,true);
  assert.equal(decor.visible,true);assert.equal(hidden.visible,false);assert.equal(body.visible,true);
  assert.equal(small.visible,true);assert.equal(u.harborOcclusion.value,1);assert.equal(sun.active,false);
};
injectFailure=true;
assert.throws(()=>reflections.update(1,p,excluded),/injected mirror failure/);
restored();injectFailure=false;
for(let frame=0;frame<6;frame++){
  reflections.update(2+frame/120,p,excluded);restored();
  assert.equal(reflections.state.probeFacesPerFrame,1);
}
assert.equal(mirrorPasses,1);assert.equal(facePasses,6);
assert.equal(reflections.state.probeCaptures,1);
assert.equal(sun.captures,0);
assert.ok(body.material.envMap?.isCubeTexture);
assert.notEqual(body.material.envMapIntensity,.79);
reflections.update(2.07,p,excluded);
assert.equal(mirrorPasses,1);assert.equal(facePasses,6);
camera.position.x+=15;reflections.update(2.08,p,excluded);
assert.equal(mirrorPasses,2,'Large camera jumps invalidate the old planar projection');
city.setRouteSurfaceDescription(planned);
reflections.configure(RENDER_PROFILES.high,false);
assert.equal(body.material.envMap,null);
await reflections.prepare(3,p,excluded);restored();
assert.equal(mirrorPasses,3,'A prepared damp map must still reflect in optical daylight');
assert.equal(facePasses,12);assert.equal(sun.captures,1);
assert.equal(reflections.state.probeCaptures,2);assert.equal(sun.size,512);
// Frame, settle, then offset the lens without a pose or time change.
{
  const settle=start=>{
    const before=reflections.state.probeCaptures;
    for(let i=0;i<10;i++){reflections.update(start+i/60,p,excluded,0);restored();}
    assert.equal(reflections.state.probeCaptures,before+1);
    assert.equal(reflections.state.probePendingFace,-1);
    const count=[mirrorPasses,facePasses];
    reflections.update(start+1,p,excluded,0);restored();
    assert.deepEqual([mirrorPasses,facePasses],count,'Idle export must reuse the settled shot');
  };
  settle(5);
  const prev=u.harborReflectionTransform.value.clone();
  camera.setViewOffset(1024,576,12,0,1024,576);
  settle(7);
  assert.ok(!prev.equals(u.harborReflectionTransform.value),'The last mirror must use the shifted lens');
  camera.clearViewOffset();
}
pass('A frozen six-face capture and shifted planar lens settle before the end of the photo frame budget');
// Render one batch per material before an unseen detail enters the road view.
// Preparation failure must not leave previously culled groups visible.
mock.isWebGLRenderer=true;
const leaf=new T.Mesh(),large=new T.Mesh(leaf.geometry,leaf.material);
leaf.visible=false;large.frustumCulled=false;
mirrorScene.add(leaf,large);
groups.push({object:large,layer:'leaves',count:61},{object:leaf,layer:'leaves',count:4});
mock.render=(s,c)=>{
  assert.equal(veil.visible,false);assert.equal(c,camera);assert.equal(target.width,8);
  assert.equal(mock.shadowMap.needsUpdate,false);
  assert.equal(leaf.visible,true);assert.equal(leaf.frustumCulled,false);
  assert.equal(large.visible,false);assert.equal(body.visible,false);
  throw Error('injected preparation failure');
};
await assert.rejects(reflections.prepare(4,p,excluded),/injected preparation failure/);
restored();assert.equal(leaf.visible,false);assert.equal(leaf.frustumCulled,true);
assert.equal(large.visible,true);assert.equal(large.frustumCulled,false);
leaf.geometry.dispose();leaf.material.dispose();
reflections.dispose();
assert.equal(body.material.envMap,null);assert.equal(body.material.envMapIntensity,.79);
assert.equal(u.harborMirror.value,null);
beforeTarget.dispose();body.geometry.dispose();body.material.dispose();
pass('Nested mirror and cube passes unbind active receivers and restore state on errors, respect cadence and retire replaced resources');

const stats={...city.stats.liveScene};
delete stats.visibilityCpuMs;
city.setPrecipitation(true);
const verifyReleased=rainResources(city.root.getObjectByName(rainName));
city.dispose();city.dispose();verifyReleased();
assert.equal(city.rainExposure(p),0);assert.equal(city.setDusk(true),false);
assert.equal(dayDisposed,1);assert.equal(duskDisposed,1);
assert.equal(city.setPrecipitation(true),false);assert.equal(city.getPrecipitation(),false);
assert.deepEqual(scene.children,[car]);
assert.equal(scene.background,oldSky);assert.equal(scene.fog,oldFog);assert.equal(scene.environment,oldMap);
assert.equal(scene.environmentIntensity,.48);oldMap.dispose();
pass('Disposing the city twice releases city-owned objects while retaining the external vehicle');
const report={status:'passed',modelBuildId:MODEL_BUILD_ID,checks,stats,rows,
  residents:{planned:plan.length,rooms:new Set(plan.map(p=>p.owner)).size,
    minSampledClearanceM:Number(roomClearance.toFixed(4)),posesPerMesh:47},
  fleetTriangles,sweep,clearance,
  scope:'Static batch counts precede frustum culling. Population is camera-selected. No rendered-pixel, GPU timing or driving claims.'};
writeFileSync('qa/harbor-city-'+REPORT_VERSION+'.json',JSON.stringify(report,null,2)+'\n');
