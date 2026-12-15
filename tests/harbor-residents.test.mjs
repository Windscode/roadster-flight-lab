// node tests/harbor-residents.test.mjs
// Inspect the real occupied rooms, fittings and posed vertex buffers. This
// checks presentation geometry only. Pedestrians do not enter the solver.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as T from '../dist/vendor/three.module.js';
import {RoadsterSim} from '../dist/physics.js';
import {cityMeshKit} from '../dist/harbor/mesh-kit.js';
import {buildBuildings} from '../dist/harbor/architecture.js';
import {buildDistricts} from '../dist/harbor/districts.js';
import {printAtlas} from '../dist/harbor/print.js';
import {bodyMesh,coatColor} from '../dist/harbor/residents-mesh.js';
import {pose,whiteKeyHeight,whiteKeyPitch} from '../dist/harbor/resident-pose.js';
import {createResidents,residentBudgets,writeResident} from '../dist/harbor/residents.js';

const geometry=new RoadsterSim().getWorldGeometry(),kit=cityMeshKit(),atlas=printAtlas();
const plan=kit.residents,boxes=[],keys=[],block=kit.block;
// The same poster was visible both on several entrance pillars and on the
// wall directly behind them. Check actual panel positions on both sides of the glass.
const sign=kit.sign,displays=new Map();
const posters=new Set(Object.entries(atlas.tiles).filter(([key])=>key.startsWith('poster')).map(([,v])=>v));
kit.sign=(p,w,h,yaw,tile,opts)=>{
  if(p[1]<12&&posters.has(tile)){
    const shown=displays.get(tile)??[];
    for(const [x,y,z] of shown)assert.ok(Math.hypot(p[0]-x,p[1]-y,p[2]-z)>10,'Repeated neighbouring poster at '+p);
    shown.push(p);displays.set(tile,shown);
  }
  sign(p,w,h,yaw,tile,opts);
};
kit.block=(p,size,color,yaw=0,opts={})=>{
  // Record axis-aligned furniture. Tiny trim, overhead equipment, printed
  // surfaces and turned/tapered parts are outside this box approximation.
  const [w,h,d]=size;
  if(typeof yaw==='number'&&Math.abs(Math.sin(2*yaw))<1e-7&&p[1]>=.04&&p[1]<16&&!opts.shape){
    const [u,v,b]=Math.cos(2*yaw)>0?size:[d,h,w];
    const box={p,x:u/2,y:v/2,z:b/2,top:p[1]+v/2};
    if(h>.012&&w>.029&&d>.029)boxes.push(box);
    if(h===.034&&Math.abs(w-whiteKeyPitch)<.003&&d===.165)keys.push(box);
  }
  block(p,size,color,yaw,opts);
};
buildBuildings(kit,geometry,atlas);buildDistricts(kit,geometry,atlas);
assert.equal(displays.size,posters.size);
atlas.texture.dispose();
const counters=new Map(),samples=new Float32Array(6000),normal=samples.slice();
const matrices=new Float32Array(17*12);
const layouts=plan.map((person,id)=>{
  const {origin:[x,y,z],role,walk,yaw,action,opening}=person;
  const dx=walk*Math.abs(Math.cos(yaw)),dz=walk*Math.abs(Math.sin(yaw));
  const at=(b,height)=>Math.abs(b.top-y-height)<.0006&&
    Math.abs(b.p[0]-x)<b.x&&Math.abs(b.p[2]-z)<b.z;
  const nearby=boxes.filter(b=>Math.abs(b.p[0]-x)<b.x+dx+.729&&
    Math.abs(b.p[2]-z)<b.z+dz+.729&&b.top>y+.032&&b.p[1]-b.y<y+2.06);
  assert.ok(boxes.some(b=>at(b,0)),'No floor below '+person.owner);
  if(action==='seated')assert.ok(nearby.some(b=>at(b,.461)),'Missing cushion in '+person.owner);
  if(role==='pianist'){
    const octaves=keys.filter(b=>Math.abs(b.top-y-whiteKeyHeight)<1e-7&&
      Math.abs(b.p[0]-x)<1&&Math.abs(b.p[2]-z)<1);
    assert.equal(octaves.length,36,'Five octaves and an upper C');
  }
  if(opening.side)assert.ok(opening.roomDepth>=3.3);
  const cuts=counters.get(role)??new Set();cuts.add(person.dyed);counters.set(role,cuts);
  return {person,id,x,y,z,dx,dz,nearby,pairs:[],lo:new Float32Array(45),hi:new Float32Array(45)};
});
assert.ok(counters.has('pianist')&&counters.has('runner')&&counters.has('courier'));
assert.equal(counters.get('guest').size,2);
for(const a of layouts)for(const b of layouts){
  if(b.id>=a.id)break;
  if(Math.abs(a.y-b.y)>2)continue;
  const dx=Math.max(0,Math.abs(a.x-b.x)-a.dx-b.dx);
  const dz=Math.max(0,Math.abs(a.z-b.z)-a.dz-b.dz);
  if(Math.hypot(dx,dz)<1.38){
    a.pairs.push(b);
    const p=a.person,q=b.person;
    if(p.owner===q.owner&&p.role==='guest'&&q.role==='guest')
      assert.notEqual(coatColor(p.role,p.look,p.dyed),coatColor(q.role,q.look,q.dyed));
  }
}

function checkPose(a,time){
  const {mesh,person,nearby,lo,hi}=a;
  writeResident(person,mesh,time,matrices,samples,normal);
  lo.fill(Infinity);hi.fill(-Infinity);
  for(let i=0;i<mesh.contact;i++){
    const base=i*3,j=mesh.j[i]*3;
    for(let dim=0;dim<3;dim++){
      const v=samples[base+dim];
      lo[j+dim]=Math.min(lo[j+dim],v);
      hi[j+dim]=Math.max(hi[j+dim],v);
    }
  }
  for(const b of nearby){
    const [x,y,z]=b.p;
    for(let v=0;v<mesh.contact*3;v+=3){
      if(Math.abs(samples[v]-x)<b.x-.005&&Math.abs(samples[v+1]-y)<b.y-.005&&
         Math.abs(samples[v+2]-z)<b.z-.005)assert.fail(person.owner+' intersects a fitting at '+time);
    }
  }
  // Compare joint bounds only between nearby lanes at the same instant.
  // This includes hand props, the tray and a passenger's moving suitcase.
  for(const b of a.pairs)for(let i=0;i<45;i+=3)for(let j=0;j<45;j+=3){
    if(hi[i]>b.lo[j]&&b.hi[j]>lo[i]&&hi[i+1]>b.lo[j+1]&&b.hi[j+1]>lo[i+1]&&
       hi[i+2]>b.lo[j+2]&&b.hi[j+2]>lo[i+2])assert.fail('Shared body space in '+person.owner);
  }
  if(person.action==='seated')assert.ok(Math.abs(lo[1]-a.y-.461)<1e-5);
  if(person.role==='pianist')for(const [n,j] of [4,10].entries()){
    const lift=lo[j*3+1]-a.y-whiteKeyHeight;
    assert.ok(lift>=-.00002&&lift<.033);
    if(lift<.00002)a.strikes[n]++;
  }
  for(const joint of [2,3,5,6,8,9,11,12]){
    const k=joint*12;
    const length=Math.hypot(matrices[k+1],matrices[k+5],matrices[k+9]);
    if(Math.abs(length-1)>1e-5)assert.fail(person.owner+' stretches an arm or leg');
  }
}

let hdr=false,cacheBytes=0;
for(const near of [true,false]){
  const templates=new Map();
  for(const a of layouts){
    const {role,look}=a.person,key=role+'/'+look;
    if(!templates.has(key)){
      const body=bodyMesh(role,look,near,0xffffff);
      assert.equal(body.j.length,body.vertices);
      assert.equal(body.c.length,body.secondary.length);
      assert.ok(body.vertices*3<=samples.length&&body.i.length<=body.vertices*6);
      assert.ok(body.i.every(index=>index<body.vertices));
      for(const channel of [body.c,body.secondary,body.fx]){
        assert.ok(channel instanceof Uint16Array);
        for(const bits of channel){
          const v=T.DataUtils.fromHalfFloat(bits);
          if(!Number.isFinite(v))assert.fail('Non-finite clothing attribute');
          if(v>1)hdr=true;
        }
      }
      for(const item of Object.values(body))if(ArrayBuffer.isView(item))cacheBytes+=item.byteLength;
      templates.set(key,body);
    }
    a.mesh=templates.get(key);a.strikes=[0,0];
  }
  for(let i=0;i<39;i++)for(const a of layouts)checkPose(a,.70283*i);
  for(const a of layouts)if(a.person.role==='pianist')assert.ok(a.strikes.every(n=>n>0));
  // Check the cup and handset in their own coordinate systems. The poses
  // below sample two holds, with independent head and torso motion.
  for(const {person,mesh} of layouts)if(person.role==='drinker'||person.role==='caller'){
    for(const beat of [3.31,3.91,14.56]){
      const time=10.4+beat-(person.cue??person.seed*.137)%10.4;
      const scale=pose(matrices,person,time,mesh.seat,mesh.handDepth);
      const held=(x,y,z)=>{
        const m=matrices,p=14*12;
        const point=[0,4,8].map(s=>{
          const h=12+s;
          return (m[h+3]-m[p+s+3])/scale+m[h]*x+m[h+1]*y+m[h+2]*z;
        });
        return [0,1,2].map(k=>m[p+k]*point[0]+m[p+k+4]*point[1]+m[p+k+8]*point[2]);
      };
      if(person.role==='drinker'){
        const [x,y,z]=held(0,-.063,.108);
        assert.ok(Math.hypot(y-.074,Math.hypot(x,z)-.047)<.006,'Lips separated from lid');
      }else{
        const [x,y,z]=held(.086,-.01,.004);
        assert.ok(Math.abs(z)<.012&&Math.abs(x)<.038&&Math.abs(y)<.073,'Phone separated from ear');
      }
    }
  }
}

assert.ok(hdr,'The lit clothes should retain highlights above one');
assert.ok(cacheBytes<18*1048576,'Two levels of clothing templates exceeded 18 MiB');

// The heel stays anchored through each support phase, including a pivot.
// Measure in world metres across several unsynchronised lane lengths.
for(const a of layouts.filter(r=>r.person.walk).filter((_,i)=>i%9===0)){
  const p=a.person,m=new Float64Array(17*12),last=m.slice();
  const end=2.4*p.walk+10;
  for(let t=0;t<end;t+=1/72){
    pose(m,p,t,a.mesh.seat,a.mesh.handDepth);
    for(const j of [7,13]){
      const k=j*12;
      if(t===0||Math.abs(m[k+7]-a.y)>1e-9||Math.abs(last[k+7]-a.y)>1e-9)continue;
      assert.ok(Math.hypot(m[k+3]-last[k+3],m[k+11]-last[k+11])<1e-7);
    }
    last.set(m);
  }
}

const eye=new T.PerspectiveCamera(48,16/9,.07,2300),root=new T.Group();
const material=new T.MeshStandardMaterial({vertexColors:true});
function aim(camera,target){
  eye.position.fromArray(camera);eye.lookAt(...target);eye.updateMatrixWorld(true);
}
const crowd=createResidents(root,material,plan),stream=root.children[0];
assert.equal(root.children.length,1);
assert.ok(stream.receiveShadow);
const g=stream.geometry,attrs=g.attributes;
assert.ok(attrs.color.isFloat16BufferAttribute&&attrs.harborSurface.isFloat16BufferAttribute);
assert.equal(attrs.uv.count,attrs.position.count);
function snapshot(){
  const hash=createHash('sha256'),n=crowd.stats.vertices;
  for(const name of ['position','normal','color','harborSurface']){
    const a=attrs[name];
    hash.update(a.array.subarray(0,a.itemSize*n));
  }
  hash.update(g.index.array.subarray(0,g.drawRange.count));
  return hash.digest('hex');
}
for(const [quality,limit] of Object.entries(residentBudgets)){
  const front=()=>aim([-200,1.85,-345],[-200,1.8,-313]);
  front();crowd.update(1.001,eye,quality);
  const photo=snapshot(),version=attrs.position.version;
  const {active,vertices}=crowd.stats;
  assert.ok(active>0&&active<=limit.people&&vertices<=limit.vertices);
  assert.ok(g.index.array.subarray(0,g.drawRange.count).every(i=>i<vertices));
  crowd.update(1.004,eye,quality);
  assert.equal(attrs.position.version,version,'A frozen pose must not upload again');
  aim([900,1000,850],[900,200,850]);crowd.update(1.004,eye,quality);
  assert.equal(stream.visible,false);
  front();crowd.update(1.004,eye,quality);
  assert.equal(snapshot(),photo,'Returning to the same exposure changed the pose');
  crowd.update(1.213,eye,quality);assert.notEqual(snapshot(),photo);
}
let retired=false;
g.addEventListener('dispose',()=>{retired=true;});
crowd.dispose();assert.ok(retired&&root.children.length===0);

const pianist=plan.find(o=>o.owner.startsWith('market-')&&o.role==='pianist');
const one=createResidents(root,material,[pianist]);
for(const [view,visible] of [[[-191,1.63,-350],true],[[-188.36,1.3,-347.2],true],[[-180,2,-355],false]]){
  aim(view,pianist.origin);one.update(1.23,eye,'high');
  assert.equal(root.children[0].visible,visible,'Corner window clipped from '+view);
}
// The rim of a floor penumbra is multiplied by the local room colour.
aim([-191,1.63,-350],pianist.origin);one.update(1.23,eye,'high');
const tint=root.children[0].geometry.attributes.color;
const outer=new T.Color(pianist.floor),v=one.stats.vertices-1;
assert.ok(Math.abs(tint.getX(v)-outer.r)<.001&&Math.abs(tint.getY(v)-outer.g)<.001&&
  Math.abs(tint.getZ(v)-outer.b)<.001);
one.dispose();material.dispose();
console.log('Room clearance, body contacts, grounded turns, LOD and photo checks passed',plan.length,'residents');
