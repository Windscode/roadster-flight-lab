import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {createRoadster} from '../dist/vehicle.js';
import {createVehicleSurfaceDiagnostics} from '../dist/vehicle-surface-diagnostics.js';
import {WRAP,paintSide,paintEnd} from '../dist/roadster-uv.js';
import {PAINTS} from '../dist/roadster-finish.js';
import {ORIGINAL,LIVERY_KEY,PAINT_KEY,SCHEMES,RIMS,normalizeLivery,readLivery,saveFinish,readFinishPreview,finishURL} from '../dist/roadster-style.js';

// A paint-only save remains valid. Untrusted local values never enter an
// SVG, a path string, a shader or the mechanical configuration.
const data=new Map([[PAINT_KEY,'#9b1929']]);
const storage={
  getItem(key){return data.get(key)??null;},
  setItem(key,value){data.set(key,value);},
  removeItem(key){data.delete(key);}
};
assert.equal(readLivery(storage),ORIGINAL);
for(const invalid of ['{','null','{}','[]','{"scheme":"__proto__","wheels":"constructor"}']){
  data.set(LIVERY_KEY,invalid);assert.equal(readLivery(storage),ORIGINAL);
}
const denied={getItem(){throw Error('disabled');}};
assert.equal(readLivery(denied),ORIGINAL);
for(const [number,expected] of [['',''],[0,'00'],['8','08'],['24','24'],[99,'99'],[-1,'02'],['42px','02'],[123,'02'],[{toString:null},'02']]){
  assert.deepEqual(normalizeLivery({scheme:'datum',number,wheels:'ring'}),{scheme:'datum',number:expected,wheels:'ring'});
}
const custom={scheme:'tide',number:'78',wheels:'graphite'};
saveFinish('#edf0ed',custom,storage);
assert.deepEqual(readLivery(storage),custom);
const quota={...storage,setItem(key,value){
  if(key===PAINT_KEY)throw Error('quota');
  storage.setItem(key,value);
}};
assert.throws(()=>saveFinish('#126164',ORIGINAL,quota),/quota/);
assert.deepEqual(readLivery(storage),custom);assert.equal(data.get(PAINT_KEY),'#edf0ed');
saveFinish('#126164',ORIGINAL,storage);
assert.equal(data.get(PAINT_KEY),'#126164');assert.ok(!data.has(LIVERY_KEY));

// No profile data, design, camera or query arguments other than the
// visible finish travel with a shared preview. Blank numbers survive.
const home='https://example.org/roadster/vehicle-inspection.html';
const incoming=home+'?layout=draft&view=mounts&surface=normals&user=hidden#private';
for(const {id:scheme} of SCHEMES)for(const {id:wheels} of RIMS)for(const paint of PAINTS)for(const number of ['','08','99']){
  const style=normalizeLivery({scheme,wheels,number});
  const url=new URL(finishURL(incoming,paint,style));
  assert.equal(url.origin+url.pathname,home);assert.equal(url.hash,'');
  for(const key of url.searchParams.keys())assert.ok(['livery','paint','number','wheels'].includes(key));
  assert.deepEqual(readFinishPreview(url.searchParams,PAINTS),{paint,style});
  if(scheme==='factory')assert.ok(!url.searchParams.has('number'));
}
const preview=query=>readFinishPreview(new URLSearchParams(query),PAINTS);
assert.equal(preview('livery=invalid&paint=edf0ed'),null);
assert.deepEqual(preview('livery=apex&paint=000001&number=abc&wheels=bad'),{paint:PAINTS[0],style:{...ORIGINAL,scheme:'apex'}});
assert.deepEqual(preview('livery=tide&number=&paint=EDF0ED'),{paint:PAINTS[1],style:{...ORIGINAL,scheme:'tide',number:''}});

// Corner coordinates agree for every vertical sample. Apply a tighter
// test to the analytic charts than to the actual float32 GPU attributes.
for(const side of [-1,1])for(const front of [false,true])for(let i=0;i<=100;i++){
  const v=i/100,p=paintSide([],side,front?2.30:-2.28,v),q=paintEnd([],front,side,v);
  assert.ok(Math.abs(p[3]-q[3])+Math.abs(p[4]-q[4])<1e-12);
}

function validateShell(car){
  const shell=car.group.getObjectByName('02 / monocoque').children.find(o=>o.material===car.materials.paint);
  const {uv,position}=shell.geometry.attributes,index=shell.geometry.index.array;
  const sheet=i=>[uv.getX(i)*WRAP.width-WRAP.cx,uv.getY(i)*WRAP.height-WRAP.cy];
  // Separate trim islands live inside the unpainted glass opening.
  const main=([x,y])=>Math.abs(y)>766||x< -640||x>1170;
  let seamSamples=0,worstMm=0,minArea=Infinity;
  const points=new Map();
  assert.ok(uv.array.every(x=>x>0&&x<1));
  for(let i=0;i<uv.count;i++){
    const xy=sheet(i);
    if(!main(xy))continue;
    const key=[position.getX(i),position.getY(i),position.getZ(i)].map(x=>Math.round(x*1e6)).join('/');
    const previous=points.get(key);
    if(previous){
      seamSamples++;
      worstMm=Math.max(worstMm,Math.hypot(previous[0]-xy[0],previous[1]-xy[1]));
    }else points.set(key,xy);
  }
  for(let i=0;i<index.length;i+=3){
    const a=sheet(index[i]);
    if(!main(a))continue;
    const [x,y]=a,[u,v]=sheet(index[i+1]),[s,t]=sheet(index[i+2]);
    const area=((y-v)*(x-s)-(x-u)*(y-t))/2;
    minArea=Math.min(minArea,area);
  }
  assert.ok(seamSamples>500);
  assert.ok(worstMm<.002,'Broken seam in the continuous paint pattern');
  assert.ok(minArea>.001,'A deck, side, bumper or wheel-arch triangle folded in UV space');
  return {quality:car.quality,seamSamples,worstMm,minArea};
}

const car=createRoadster({quality:'balanced'});
const first=car.setLivery({scheme:'datum'});
await car.setLivery(null);await first;
assert.equal(car.livery,undefined);assert.equal(car.materials.paint.map,null);
const {alloy,wheelBarrel}=car.materials;
const rimState=()=>[alloy,wheelBarrel].map(m=>[m.color.getHex(),m.roughness,m.metalness,m.vertexColors]);
const originalRims=rimState(),summaries=[],costs={};
function verifyRing(){
  const rims=car.wheels.map(w=>w.spin.children[0].children.find(m=>m.material===alloy));
  assert.equal(new Set(rims.map(o=>o.geometry)).size,1);
  const {position,color}=rims[0].geometry.attributes;
  assert.equal(position.count,color.count);
  const dye=new T.Color(car.colour),actual=new T.Color();
  let rim=0;
  for(let i=0;i<position.count;i++){
    const radius=Math.hypot(position.getY(i),position.getZ(i));
    if(radius<.28)continue;
    actual.fromBufferAttribute(color,i);
    assert.equal(actual.getHex(),dye.getHex());rim++;
  }
  assert.ok(rim>50);
}
car.setColor('#9b1929');
costs.balanced=car.getRenderCost();
// Reflectionless clones must follow a shader switch and release removed
// maps even if the user explores other diagnostics afterwards.
const diagnostics=createVehicleSurfaceDiagnostics(new T.Scene());
const rim=car.wheels[0].spin.children[0].children.find(o=>o.material===alloy);
diagnostics.setMode('no-environment');diagnostics.apply([car]);
const clone=rim.material;
let released=0;clone.addEventListener('dispose',()=>released++);
diagnostics.restore();await car.setLivery({wheels:'ring'});diagnostics.apply([car]);
assert.notEqual(rim.material,clone);assert.equal(released,1);assert.equal(rim.material.vertexColors,true);
diagnostics.restore();diagnostics.dispose();verifyRing();
assert.equal(car.materials.paint.map,null);
for(const quality of ['balanced','high','ultra']){
  car.setQuality(quality);summaries.push(validateShell(car));
  verifyRing();costs[quality]??=car.getRenderCost();
}
car.setColor('#ff6425');
for(const quality of ['ultra','high','balanced']){
  car.setQuality(quality);verifyRing();assert.deepEqual(car.getRenderCost(),costs[quality]);
}
for(const wheels of ['bronze','graphite']){
  await car.setLivery({wheels});
  assert.notDeepEqual(rimState(),originalRims);
  assert.ok(!alloy.vertexColors);assert.equal(car.colour,'#ff6425');
}
await car.setLivery(null);
assert.deepEqual(rimState(),originalRims);
assert.equal(car.colour,'#ff6425');
assert.equal(car.livery,undefined);assert.deepEqual(car.getRenderCost(),costs.balanced);
const pending=car.setLivery({scheme:'apex'});car.dispose();await pending;
assert.equal(car.group.children.length,0);assert.equal(car.materials.paint.map,null);
console.log('PASS vehicle livery',JSON.stringify(summaries));
