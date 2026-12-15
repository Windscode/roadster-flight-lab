import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {historicalCity} from '../dist/city-history.js';
import {CITY_BUILDINGS,buildingMassing} from '../dist/city-data.js';
import {architectureFamily} from '../dist/skyline.js';
import {AIRFRAME_RADIUS_M,CityAirspace} from '../dist/airspace.js';
import {canonicalGeometryJSON} from '../dist/geometry-identity.js';

// SHA-256 of canonicalGeometryJSON(new RoadsterSim().getWorldGeometry())
// exported independently from v1.4.0 (4028dc8). Includes all transforms,
// dimensions, custom properties, collider order and identities.
const reference='4f7d67bf14ad81d8e0b8e3c59016fc61deef77010f3f38ab745e2efa3937a0b9';
const baseline='12a15f0f63724b629d6e32a560a577b3bc101ae7c21df7bc1ede432520f95fda';
const digest=g=>createHash('sha256').update(canonicalGeometryJSON(g)).digest('hex');
const sim=new RoadsterSim({}, {world:'city'});
const geometry=sim.getWorldGeometry();
assert.equal(geometry.length,2367);
assert.equal(digest(geometry),baseline,'Document and migrate deliberate physical map changes.');
for(const mutate of [
  g=>{g.find(o=>o.id==='boundary-west').size[1]+=.001;},
  g=>{g.find(o=>o.id==='east-ridge-107').position[1]+=.001;},
  g=>{g.find(o=>o.id==='arcology-west-tier-1').size[0]+=.001;},
  g=>g.reverse(),g=>g.pop(),g=>g.push(g[0]),
]) {
  const changed=structuredClone(geometry);
  mutate(changed);
  assert.notEqual(digest(changed),baseline);
}
const snap=sim.exportState();
const old=historicalCity(sim,snap);
assert.equal(digest(old.geometry),reference,'Published 4028dc8 map reconstruction');
assert.deepEqual(sim.exportState(),snap,'Preparing historical descriptors changed live state');
const deltas=old.geometry.map((g,i)=>[g,geometry[i]]).filter(([a,b])=>digest(a)!==digest(b));
assert.equal(deltas.length,347);
assert.equal(deltas.filter(([o])=>o.kind==='building').length,338);
assert.equal(old.migration.changedStaticBoxes,deltas.length);
for(const [prior,current] of deltas){
  assert.equal(prior.id,current.id);
  if(prior.kind==='building')assert.match(prior.id,/-tier-[1-4]$/);
  else if(prior.kind==='landmark'){
    assert.match(prior.id,/^landmark-sail-anchor-[012]$/);
    assert.ok(Math.abs(current.position[0]+430)>6.1,'ramp obstruction');
    assert.ok(Math.abs(current.position[1]-current.size[1]*.5)<1e-9);
  }else if(prior.kind==='plan-structure'){
    assert.match(prior.id,/^plan-forum-side-screen-(340|390)$/);
    const top=prior.position[1]+prior.size[1]/2;
    assert.ok(Math.abs(current.position[1]+current.size[1]/2-top)<1e-9);
    assert.ok(Math.abs(current.position[1]-current.size[1]/2-8.12)<1e-9);
  }else{
    assert.match(prior.id,/^street-courtyard-[01]-[ab]$/);
    assert.ok(Math.abs(current.position[1]-current.size[1]*.5-8.1)<1e-9);
  }
}
for(const box of deltas[0]){
  const near=structuredClone(snap);
  near.body.position.values=box.position;
  assert.throws(()=>historicalCity(sim,near),/3.2 m/);
}
const liveTier=sim.world.bodies.find(b=>b.userData?.id===deltas[0][0].id);
const before=liveTier.position.x;
liveTier.position.x+=.00001;
assert.throws(()=>historicalCity(sim,snap),/场景几何/);
liveTier.position.x=before;
console.log('PASS exact Vesper and 4028dc8 surveys, migration rejects modified or nearby towers');
const worldObject=sim.world.bodies.find(b=>b.userData?.id==='boundary-west');
assert.ok(worldObject);
worldObject.position.y+=.001;
assert.throws(()=>sim.importState(snap),/场景几何/);
console.log('PASS altered descriptors and changed live transform rejected');

// All physical towers stay within the original street parcels. Each upper
// wing must have a supported footprint and actual free air between twins.
const world=new CityAirspace(geometry);
let portals=0,sections=0;
for(const b of CITY_BUILDINGS){
  const tiers=buildingMassing(b);
  const inside=(p,x,z)=>{
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    return Math.abs(c*(x-p.x)-s*(z-p.z))<=p.w/2+1e-7&&Math.abs(s*(x-p.x)+c*(z-p.z))<=p.d/2+1e-7;
  };
  const family=architectureFamily(b);
  assert.ok(Math.abs(Math.max(...tiers.map(t=>t.top))-b.height)<1e-9,b.id);
  for(const t of tiers){
    assert.ok(t.d>0&&t.w>0&&t.top>t.bottom,b.id);
    const c=Math.cos(t.yaw),s=Math.sin(t.yaw);
    const parcel={x:0,z:0,yaw:0,w:b.w,d:b.d};
    const below=tiers.filter(p=>Math.abs(p.top-t.bottom)<1e-6);
    let resting=0;
    for(let i=-8;i<=8;i++)for(let j=-8;j<=8;j++){
      const x=t.x+i*t.w*c/16+j*t.d*s/16,z=t.z-i*t.w*s/16+j*t.d*c/16;
      assert.ok(inside(parcel,x,z),b.id+' outside parcel');
      if(below.some(p=>inside(p,x,z)))resting++;
      if(Math.max(Math.abs(i),Math.abs(j))<8)
        assert.ok(!tiers.some(p=>p!==t&&Math.min(p.top,t.top)>Math.max(p.bottom,t.bottom)+1e-8&&inside(p,x,z)),b.id+' interpenetration');
    }
    assert.ok(t.bottom===0||resting>48,b.id+' insufficient geometric support '+resting);
    sections++;
  }
  if(!['gate','pier'].includes(family))continue;
  const [,,left,right,roof]=tiers,span=family==='gate';
  const offset=span?'x':'z',size=span?'w':'d';
  const centre=(left[offset]+left[size]/2+right[offset]-right[size]/2)*.5;
  const at=(a,y=(left.bottom+left.top)*.5)=>({x:b.x+(span?centre:a),y:b.baseY+y,z:b.z+(span?a:centre)});
  assert.equal(world.hit(at(-30),at(30),AIRFRAME_RADIUS_M+3),null,b.id+' passage');
  assert.equal(world.hit(at(0),at(0,roof.top),.02),b.id+'-tier-4',b.id+' lintel');
  const mid={x:b.x+left.x,z:b.z+left.z,y:at(0).y};
  assert.equal(world.hit(at(0),mid,.02),b.id+'-tier-2',b.id+' pier');
  portals++;
}
assert.equal(portals,11);
console.log('PASS',sections,'storey volumes checked inside lots and',portals,'full-clearance throughways');
