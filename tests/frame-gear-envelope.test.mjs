import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {airframePreset,AIRFRAME_PARTS as spec,validateAirframe} from '../dist/airframe-design.js';
import {GEAR} from '../dist/range-ground.js';
import {createFrameModel} from '../dist/frame-model.js';
import {createLandingGear} from '../dist/frame-skids.js';
import {gearWarnings} from '../dist/frame-gear-envelope.js';

const V=(x,y,z)=>({x,y,z}),vec=()=>new T.Vector3();
const body=airframePreset();
const layout=(payloads=[],nozzles=[])=>validateAirframe({...body,payloads,nozzles});
const load=(position,edge=.2,id='case')=>({id,position,massKg:spec.payload.densityKgM3*edge**3});
const jet=(position,direction=V(0,1,0),kind='trim',id='valve')=>({id,kind,position,direction});
const cargo=p=>layout([load(p)]);
const nozzle=(...args)=>layout([],[jet(...args)]);
const check=(design,foot,depth)=>{
  const hits=gearWarnings(design);
  if(depth<0)return assert.deepEqual(hits,[]);
  assert.equal(hits.length,1);
  assert.deepEqual(Object.keys(hits[0]).sort(),['clearanceM','foot','id']);
  assert.equal(hits[0].foot,foot);assert.equal(hits[0].id,(design.payloads[0]??design.nozzles[0]).id);
  assert.ok(Math.abs(hits[0].clearanceM+depth)<1e-8);
};
for(const id of ['balanced','hex','offset','overload']){
  const design=airframePreset(id),saved=structuredClone(design);
  assert.deepEqual(gearWarnings(design),[]);assert.deepEqual(design,saved);
}
assert.deepEqual(gearWarnings(layout()),[]);
assert.equal(GEAR.maxStrokeM,.16);
const r=.13;
for(const {id,x,z} of GEAR.feet){
  const sx=Math.sign(x),sz=Math.sign(z);
  for(const d of [-.0001,0,.0001]){
    // Inboard tangent, a corner, the lower end, the saddle and the flange.
    check(cargo(V(x-sx*(r+.1-d),-.69,z)),id,d);
    const corner=.1+(r-d)*Math.SQRT1_2;
    check(cargo(V(x-sx*corner,-.69,z-sz*corner)),id,d);
    check(cargo(V(x-sx*.193,-GEAR.extensionM-.1+d,z)),id,d);
    check(cargo(V(x-sx*.03,-.2705-d,z-sz*.03)),id,d);
    check(cargo(V(x+sx*.14,-.3209-d,z+sz*.14)),id,d);
    for(const kind of ['lift','trim']){
      const {lengthM:h,radiusM:q}=spec[kind];
      for(const [u,v] of [[0,1],[0,-1],[1,0],[.6,.8]]){
        const width=h*.5*u+q*Math.abs(v);
        check(nozzle(V(x-sx*(r+width-d),-.69,z),V(sx*u,v,0),kind),id,d);
      }
    }
  }
}

// Direct evidence of crossings. Intersect actual strut triangle edges with
// the selected mounted object's triangles. No envelope data enters the ray.
const gear=createLandingGear(),M=new T.Matrix4(),a=vec(),b=vec(),delta=vec(),ray=new T.Raycaster();
function crosses(target,name,travel=0){
  gear.update(GEAR.feet.map(v=>({...v,compressionM:travel})));
  const source=gear.group.getObjectByName(name),g=source.geometry;
  const box=new T.Box3().setFromObject(target,true),segment=new T.Box3();
  target.traverse(o=>{if(o.isMesh)o.material.side=T.DoubleSide;});
  const fl=GEAR.feet.findIndex(v=>v.id==='FL');
  for(let slot=fl;slot<source.count;slot+=4){
    source.getMatrixAt(slot,M);
    const p=g.attributes.position,ix=g.index.array;
    for(let t=0;t<ix.length;t+=3)for(let k=0;k<3;k++){
      a.fromBufferAttribute(p,ix[t+k]).applyMatrix4(M);
      b.fromBufferAttribute(p,ix[t+(k+1)%3]).applyMatrix4(M);
      if(!segment.setFromPoints([a,b]).intersectsBox(box))continue;
      delta.subVectors(b,a);ray.near=1e-7;ray.far=delta.length()-1e-7;
      ray.set(a,delta.normalize());
      if(ray.intersectObject(target,true).length)return true;
    }
  }
  return false;
}
function hit(design,run){
  const craft=createFrameModel(design);
  craft.group.updateMatrixWorld(true);
  const warnings=gearWarnings(design);
  assert.equal(warnings.length,1);
  const [{foot,id,clearanceM}]=warnings;
  assert.equal(foot,'FL');assert.ok(clearanceM<0);
  run(...craft.parts.get(id).children);
  craft.dispose();
}
hit(layout([load(V(.83,-.68,.945),.148)]),caseBody=>{
  assert.equal(crosses(caseBody,'Torque links',0),false);
  assert.ok(crosses(caseBody,'Torque links',GEAR.maxStrokeM));
});
hit(nozzle(V(.742,-.54,.92)),valve=>assert.ok(crosses(valve,'Cylinder and saddle')));
hit(cargo(V(1.05,-.904,1.463)),(caseBody,rail)=>{
  // The housing is distant. Only the diagonal mounting truss can hit.
  assert.ok(new T.Box3().setFromObject(caseBody,true).min.x>.66+r);
  assert.ok(crosses(rail,'Cylinder and saddle'));
});
gear.dispose();
// Mirrored and tilted custom rails, including the renderer's half-turn at
// -Y. A real vertex inside either travel zone must be represented. The
// converse need not hold for these conservative, convex outer envelopes.
const fixture=nozzle(V(1,-.9,1.45)),rig=createFrameModel(fixture);
let seen=0,railOnly=0;
for(let k=0;k<96;k++){
  const {id,x,z}=GEAR.feet[k%4],scale=.95+(k%7)/6;
  const d=k%5===0?V(1e-6,-1,0):V(Math.cos(k),Math.sin(k*2.3),Math.sin(k));
  const layout=nozzle(V(x*scale,(-.3-.05*(k%9))*scale,z*scale),d);
  assert.ok(rig.reconfigure(layout));rig.group.updateMatrixWorld(true);
  const [pod,rail]=rig.parts.get('valve').children;
  const inside=obj=>{
    let hit=false;
    obj.traverseVisible(o=>{
      if(hit||!o.isMesh)return;
      const attr=o.geometry.attributes.position;
      for(let i=0;i<attr.count;i++){
        a.fromBufferAttribute(attr,i).applyMatrix4(o.matrixWorld);
        if(a.y< -1||a.y>-.3705)continue;
        const u=(a.x-x)*Math.sign(x),v=(a.z-z)*Math.sign(z);
        if(a.y<=-.4209?u*u+v*v<=r*r:Math.abs(u-v)*Math.SQRT1_2<=.036&&Math.abs((u+v)*Math.SQRT1_2+.042)<=.077){
          hit=true;break;
        }
      }
    });
    return hit;
  };
  const direct=inside(pod);
  if(!direct&&!inside(rail))continue;
  seen++;if(!direct)railOnly++;
  const hits=gearWarnings(layout);
  assert.equal(hits.length,1);assert.equal(hits[0].foot,id);
}
rig.dispose();assert.ok(seen-railOnly>10&&railOnly>15);
console.log('PASS gear envelope',JSON.stringify({seen,railOnly}));
