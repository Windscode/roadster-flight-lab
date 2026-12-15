import assert from 'node:assert/strict';
import {World,Body,Box,Quaternion,Vec3,RaycastResult} from '../dist/vendor/cannon-es.js';
import {WheelStop,crownBoxContact} from '../dist/wheel-stop.js';
import {circularWheelSupport} from '../dist/wheel-contact-envelope.js';
import {RoadsterSim} from '../dist/physics.js';
import {crownPenetrationBound,worldBox,vehiclePenetrations} from './contact-geometry-oracle-3.16.mjs';

const V=(...args)=>new Vec3(...args),arr=v=>[v.x,v.y,v.z],r=.37,w=.1325,up=V(0,1,0),side=V(1,0,0),forward=V(0,0,1);
const wheel=new WheelStop(r,w);
const overlap=(p,a,h)=>crownPenetrationBound(arr(p),arr(a),arr(h),r,w);
let seed=42963,hits=0,capHits=0;
function random(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;}
function sample(){return random()*2-1;}

// OBB-frame active-set oracle, including contacts clipped by one or both
// shoulder planes. A valid separating bound never leaves residual overlap.
for(let i=0;i<12000;i++){
  const a=V(sample(),sample(),sample());a.normalize();
  const h=V(.01+random()*.5,.01+random()*.5,.01+random()*2);
  const p=V(sample()*(h.x+r),sample()*(h.y+r),sample()*(h.z+r));
  const depth=overlap(p,a,h),contact=crownBoxContact(p,a,h,r,w);
  assert.equal(!!contact,depth>0,JSON.stringify({i,p,a,h,contact,depth}));
  if(!contact)continue;
  hits++;
  const {q,n}=contact;
  assert.ok(Math.abs(n.lengthSquared()-1)<1e-11);
  assert.ok(contact.depth>0);
  assert.ok(arr(q).every((x,k)=>Math.abs(x)<=arr(h)[k]+1e-10));
  assert.ok(Math.abs(q.dot(n)-arr(h).reduce((s,x,k)=>s+Math.abs(arr(n)[k])*x,0))<1e-9);
  assert.equal(overlap(p.vadd(n.scale(contact.depth+1e-8)),a,h),0);
  if(Math.abs(n.dot(a))*r>w)capHits++;
}
assert.ok(hits>5000&&capHits>500);

const world=new World(),box=new Body({mass:0,position:V(0,-.5,0)}),half=V(4,.5,4);
box.addShape(new Box(half));world.addBody(box);
const result=new RaycastResult(),arm=.24,delta=1e-6;
function checkSupport(mount,u,f,a){
  assert.ok(circularWheelSupport(world,{mount,up:u,forward:f,radius:r,halfWidth:w,minLength:0,maxLength:.5},result));
  assert.ok(Math.abs(result.wheelSupport.suspensionLengthM-arm)<1e-9);
  const hub=mount.vsub(u.scale(arm)).vsub(box.position);
  const outside=hub.vadd(u.scale(delta)),inside=hub.vsub(u.scale(delta));
  assert.equal(crownBoxContact(outside,a,half,r,w),null);
  assert.equal(overlap(outside,a,half),0);
  assert.ok(overlap(inside,a,half)>0);
  const strike=crownBoxContact(inside,a,half,r,w);
  assert.ok(strike.n.distanceTo(result.hitNormalWorld)<1e-5);
}

// The compliant support must reach exactly the rigid limit, including the
// transition to each shoulder. Verify the broadphase bounds with real support
// witnesses on all six signed faces, after arbitrary steering and bank.
const seam=Math.asin(w/r);
for(const yaw of [-.48,0,.48])for(const pitch of [-.25,0,.25]){
  for(const roll of [-.7,-seam-1e-7,-seam,-seam+1e-7,-.02,0,.02,seam-1e-7,seam,seam+1e-7,.7]){
    const q=new Quaternion();q.setFromEuler(pitch,yaw,roll,'YXZ');
    const u=q.vmult(up),f=q.vmult(forward),a=q.vmult(side);
    const hub=V(.31,1.25,-.24),lo=V(),hi=V();
    const axle=new Quaternion();axle.setFromAxisAngle(forward,-Math.PI/2);
    wheel.calculateWorldAABB(hub,q.mult(axle),lo,hi);
    for(const n of [side,up,forward])for(const sign of [-1,1]){
      const dir=n.scale(sign),along=a.dot(dir),radial=a.cross(dir).cross(a);radial.normalize();
      const x=Math.max(-w,Math.min(w,along*r));
      const witness=hub.vadd(a.scale(x)).vadd(radial.scale(Math.sqrt(r*r-x*x)));
      assert.ok(Math.abs(witness.dot(dir)-(sign<0?lo:hi).dot(dir))<1e-11,JSON.stringify({dir,q,a,ax:q.mult(axle).vmult(up),lo,hi,radial,witness}));
    }
    const mount=V(0,hi.y-hub.y+arm*u.y,0);
    checkSupport(mount,u,f,a);
  }
}
for(const gap of [.02,.10,.20,.30]){
  const mount=V(0,arm+Math.sqrt(r*r-gap*gap),-half.z-gap);
  checkSupport(mount,up,forward,side);
}
console.log('PASS crown active sets, swept camber, hard stops and AABB', {hits,capHits});

// A 1 mm side gap is smaller than a normal parking-speed move within one
// caller interval. Check both sides of the old 1.8 m/s broadphase shortcut.
function lateralStrike(speed,hz){
  const sim=new RoadsterSim(),body=sim.body;
  for(const other of [...sim.world.bodies])if(other!==body&&other.userData?.id!=='ground')sim.world.removeBody(other);
  sim.geometry=sim.geometry.filter(g=>g.id==='ground');sim.reset('free');sim.setAirStabilization(false);
  body.position.set(0,.62,0);
  sim._addBox('side-wall','wall',[.1,.4,6],[.89+w+.001+.05,.3,0]);
  const walls=sim.geometry.map(worldBox);
  for(let i=0;i<120;i++)sim._advance(1/120,{brake:1});
  body.velocity.x=speed;
  let peakM=0,finalM=0,impulseNs=0,entries=0;
  const step=sim.world.step;
  sim.world.step=function(dt){
    step.call(this,dt);
    finalM=Math.max(0,...vehiclePenetrations(sim,walls,true).map(p=>p.penetrationM));
    peakM=Math.max(peakM,finalM);
  };
  for(let k=0;k<hz;k++){
    const t=sim.advanceFixed({},1/hz);assert.equal(sim._fault,null);
    const {reason,substeps,substepDtS,contactLedger}=t.integration;
    if(reason==='predicted-wheel-stop'){
      assert.equal(substeps,3840/hz);
      assert.equal(substepDtS,1/3840);entries++;
    }
    if(contactLedger){
      assert.ok(contactLedger.pairs.every(p=>p.objectId==='side-wall'&&p.vehiclePart.startsWith('wheel-stop')));
      impulseNs+=contactLedger.normalImpulseNs;
    }
  }
  assert.equal(entries,1);assert.ok(impulseNs>0);
  assert.ok(peakM<.001&&finalM<1e-5,JSON.stringify({speed,hz,peakM,finalM}));
  return impulseNs;
}
for(const speed of [.5,1,1.75,1.85]){
  const runs=[60,120,240].map(hz=>lateralStrike(speed,hz));
  assert.ok(Math.max(...runs)/Math.min(...runs)<1.04);
  console.log('PASS parking side contact',speed,'m/s, impulse N s',runs);
}
