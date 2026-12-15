import assert from 'node:assert/strict';
import {defaultProfile,restoreProfile,validateProfile} from '../dist/semantic-input.js';
import {RENDER_PROFILES} from '../dist/render-profiles.js';
import {FILM,PHOTO_SHOTS,negative,lensFor,frameLens,photoOrbit,photoPose} from '../dist/photo-optics.js';

const close=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<=tol, a+' != '+b);
const position={x:7,y:18,z:82};
for(const [format,[w,h]] of Object.entries(FILM)){
  for(const [quality,profile] of Object.entries(RENDER_PROFILES)){
    const film=negative(format,quality);
    assert.equal(film.width*h,film.height*w);
    assert.ok(film.width*film.height<=profile.maxPixels);
    assert.ok(Math.min(film.width,film.height)>640);
    for(const shot of PHOTO_SHOTS){
      const model=lensFor(shot,film.aspect),headingDeg=-model.yaw;
      const pose=photoPose({position,headingDeg,model,aspect:film.aspect});
      close(pose.position.x,position.x);
      assert.ok(pose.position.z>position.z);
      close(pose.distanceM,model.distance);
      close(Math.tan(pose.fov*Math.PI/360)*Math.max(1,film.aspect),18/model.lens);
      assert.ok(!pose.obstructed);
      const rotated=photoPose({position,headingDeg:headingDeg+90,model,aspect:film.aspect});
      close(rotated.position.z,position.z);
      close(rotated.position.x-position.x,pose.position.z-position.z);
      const wide=frameLens(model,film.aspect,16/9);
      close(wide.distance,lensFor(shot,16/9).distance);
      close(frameLens(wide,16/9,film.aspect).distance,model.distance);
    }
  }
}
const model={...lensFor('profile'),yaw:0,pitch:0,lens:18};
const wall={type:'box',id:'wall',size:[7,4,.5],position:[7,18,86]};
const guarded=(x,y)=>photoPose({position,headingDeg:0,model:{...model,x,y},aspect:16/9,geometryNear:()=>[wall]});
assert.ok(guarded(0,0).obstructed);
assert.ok(guarded(0,0).position.z<85.7);
assert.ok(guarded(.36,0).distanceM<guarded(0,0).distanceM);
assert.equal(guarded(0,-.36).distanceM,guarded(.36,0).distanceM);
const moved=photoOrbit(model,-1088,222,.0001);
assert.equal(moved.yaw,-8);
assert.equal(moved.pitch,88);
assert.equal(moved.distance,2.9);
assert.equal(photoOrbit(moved,0,0,9999).distance,85);
assert.deepEqual(negative('constructor'),negative());
assert.deepEqual(lensFor('__proto__'),lensFor());
const old=defaultProfile();delete old.keys.photo;
assert.deepEqual(restoreProfile(old),defaultProfile());
old.keys.flight=['F8'];
const restored=restoreProfile(old);
assert.deepEqual(restored.keys.flight,['F8']);
assert.deepEqual(restored.keys.photo,['F10']);
assert.equal(old.keys.photo,undefined);
assert.throws(()=>validateProfile(old));
assert.throws(()=>restoreProfile({...old,keys:{...old.keys,level:['F8']}}));
console.log('Photo optics: long-edge sensor, all preset poses, reframe, pixel budgets and shifted near-plane obstruction passed');
