import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {createLandingGear} from '../dist/frame-skids.js';
import {createFrameModel} from '../dist/frame-model.js';
import {airframePreset} from '../dist/airframe-design.js';

const gear=createLandingGear(),axes=[[-.66,.92],[.66,.92],[-.66,-.92],[.66,-.92]];
const mesh=name=>gear.group.getObjectByName(name);
const housing=mesh('Cylinder and saddle'),head=mesh('Head and gland');
const hinge=mesh('Torque links'),hub=mesh('Knee pins');
const coils=mesh('Coils'),signals=mesh('Reaction indicators'),feet=mesh('Tread');
const matrix=(part,i)=>{const m=new T.Matrix4();part.getMatrixAt(i,m);return m;};
const near=(a,b,eps=2e-6)=>assert.ok(Math.abs(a-b)<=eps,a+' versus '+b);
const emit=values=>values.map((compressionM,i)=>({x:axes[i][0],z:axes[i][1],compressionM,normalN:23000*compressionM}));
const p=new T.Vector3(),a=p.clone(),b=p.clone(),c=p.clone();
const pieces=gear.group.children.slice();
let triangles=0,worstRadius=0,minimumPitch=1,minimumRailGap=1;
for(const part of pieces){
  const g=part.geometry,{position,normal}=g.attributes,ix=g.index.array;
  triangles+=part.count*ix.length/3;
  for(const attr of [normal,...(g.morphAttributes.normal??[])]){
    for(let i=0;i<attr.count;i++)near(p.fromBufferAttribute(attr,i).length(),1);
  }
  for(let i=0;i<ix.length;i+=3){
    a.fromBufferAttribute(position,ix[i]);b.fromBufferAttribute(position,ix[i+1]);c.fromBufferAttribute(position,ix[i+2]);
    assert.ok(b.sub(a).cross(c.sub(a)).length()>1e-11,'Degenerate '+part.name);
  }
}
assert.ok(pieces.length<=12&&triangles<40000);

// Evaluate the instanced buffers, including the actual morph weights read by
// the spring shader. Probe the entire stroke at 1 mm intervals per corner.
const weights={morphTargetInfluences:[0,0]};
function envelope(i,d){
  const [x,z]=axes[i];
  let bottom=1,top=-1,seat=1,crown=-1,nearest=1,worst=0;
  for(const part of pieces){
    const g=part.geometry,base=g.attributes.position,targets=g.morphAttributes.position;
    if(targets)part.getMorphAt(i,weights);
    const [first,last]=weights.morphTargetInfluences;
    const samples=[];
    for(let index=i;index<part.count;index+=4){
      const m=matrix(part,index);
      for(let j=0;j<base.count;j++){
        p.fromBufferAttribute(base,j);
        if(targets){
          p.multiplyScalar(1-first-last).addScaledVector(a.fromBufferAttribute(targets[0],j),first)
            .addScaledVector(b.fromBufferAttribute(targets[1],j),last);
          seat=Math.min(seat,p.y);crown=Math.max(crown,p.y);
          if(j%8===0)samples.push(p.y);
        }
        p.applyMatrix4(m);
        if(part!==housing&&part!==head&&p.y>-.425)assert.fail('Travel above body plane');
        const r2=(p.x-x)**2+(p.z-z)**2;
        worst=Math.max(worst,r2);
        if(p.y<bottom){bottom=p.y;nearest=r2;}
        top=Math.max(top,p.y);
      }
    }
    // Seven and a quarter turns with 24 rings per revolution.
    for(let j=24;j<samples.length;j++)minimumPitch=Math.min(minimumPitch,samples[j]-samples[j-24]);
  }
  worstRadius=Math.max(worstRadius,Math.sqrt(worst));
  near(bottom,-1+d);near(nearest,0,1e-11);near(top,-.3705);
  near(seat,-.838+d);near(crown,-.485);
  const fixed=matrix(housing,i).invert();
  const joint=matrix(hub,i).premultiply(fixed);
  for(const lower of [false,true]){
    const plate=matrix(hinge,i+(lower?4:0)).premultiply(fixed);
    const axis=new T.Vector3().applyMatrix4(plate);
    near(axis.x,-.0545);near(axis.y,lower?-.877+d:-.647);
    const end=new T.Vector3(.1185,0,0).applyMatrix4(plate);
    near(end.x,joint.elements[12]);near(end.y,joint.elements[13]);near(end.z,axis.z);
    near(axis.distanceTo(end),.1185);assert.ok(end.x>axis.x);
  }
}
for(let mm=0;mm<=160;mm++){
  const strokes=axes.map((_,i)=>(mm+41*i)%161/1000);
  gear.update(emit(strokes).reverse());
  strokes.forEach((d,i)=>envelope(i,d));
}
assert.ok(worstRadius<=.13);assert.ok(minimumPitch>.0144);
const version=()=>[...pieces.map(o=>o.instanceMatrix.version),coils.morphTexture.version,signals.instanceColor.version];
const brightness=()=>axes.map((_,i)=>{const colour=new T.Color();signals.getColorAt(i,colour);return colour.g;});
gear.update();const baseline=brightness();
const input=emit([0,.04,.08,.16]);
gear.update(input);const current=version(),intensity=brightness();
gear.update(input);assert.deepEqual(version(),current);
assert.equal(intensity[0],baseline[0]);
for(let i=1;i<4;i++)assert.ok(intensity[i]>intensity[i-1]);
gear.update([{compressionM:-1},{compressionM:.25},{compressionM:NaN}]);
near(matrix(feet,0).elements[13],0);near(matrix(feet,1).elements[13],.16);
near(matrix(feet,2).elements[13],0);near(matrix(feet,3).elements[13],0);
gear.update();assert.deepEqual(brightness(),baseline);
near(new T.Box3().setFromObject(gear.group).min.y,-1);

// Conservative plan regions. Above the flange, the fixed saddle fits in
// a much narrower inboard rectangle. The lower assembly fits the 130 mm
// disk, circumscribed here by 24 half planes. Clip each visible triangle
// so a passing rail cannot be missed just because its vertices lie outside.
const region=Array.from({length:24},(_,i)=>[Math.cos(i*Math.PI/12),Math.sin(i*Math.PI/12),.13]);
const saddle=[[1,0,.036],[-1,0,.036],[0,1,.035],[0,-1,.119]];
const flangeY=-.4209;
function clip(poly,planes){
  for(const [x,z,d] of planes){
    if(!poly.length)break;
    const next=[];
    let v=poly.at(-1),h=v.x*x+v.z*z-d;
    for(const w of poly){
      const t=w.x*x+w.z*z-d;
      if((h>0)!==(t>0))next.push(v.clone().lerp(w,h/(h-t)));
      if(t<=0)next.push(w);
      v=w;h=t;
    }
    poly=next;
  }
  return poly;
}
function faces(o,rel,work){
  const ix=o.geometry.index?.array,pos=o.geometry.attributes.position;
  const v=Array.from({length:pos.count},(_,i)=>new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(rel));
  if(v.every(j=>j.y>-.32))return;
  for(let j=0;j<(ix?.length??v.length);j+=3){
    work(ix?[v[ix[j]],v[ix[j+1]],v[ix[j+2]]]:v.slice(j,j+3));
  }
}
for(const fixed of [housing,head])faces(fixed,new T.Matrix4(),tri=>{
  if(tri.some(t=>t.y>flangeY)){
    for(const [x,z,d] of saddle)assert.ok(tri.every(p=>p.x*x+p.z*z<=d));
  }
});
for(const preset of ['balanced','hex','offset','overload']){
  const frame=createFrameModel(airframePreset(preset));frame.group.updateMatrixWorld(true);
  for(let i=0;i<4;i++){
    const toLocal=matrix(housing,i).invert();
    let lowestCore=Infinity;
    frame.group.traverseVisible(o=>{
      if(!o.isMesh)return;
      faces(o,toLocal.clone().multiply(o.matrixWorld),tri=>{
        if(tri.every(p=>p.x>.14)||tri.every(p=>p.x<-.14)||tri.every(p=>p.z>.14)||tri.every(p=>p.z<-.14))return;
        if(o.userData.partId==='core'){
          for(const p of clip(tri,region))lowestCore=Math.min(lowestCore,p.y);
        }else{
          for(const p of clip(tri,region))minimumRailGap=Math.min(minimumRailGap,p.y-flangeY);
          for(const p of clip(tri,saddle))minimumRailGap=Math.min(minimumRailGap,p.y+.3705);
        }
      });
    });
    near(lowestCore,-.3705);
  }
  frame.dispose();
}
assert.ok(minimumRailGap>.01);
const host=new T.Group();host.add(gear.group);
const resources=new Set([coils.morphTexture,...pieces,...pieces.map(o=>o.geometry),...pieces.map(o=>o.material)]);
let releases=0;
for(const resource of resources)resource.addEventListener('dispose',()=>releases++);
gear.dispose();gear.dispose();assert.equal(host.children.length,0);assert.equal(releases,resources.size);
console.log('PASS landing gear',JSON.stringify({draws:pieces.length,triangles,worstRadius,minimumPitch,minimumRailGap}));
