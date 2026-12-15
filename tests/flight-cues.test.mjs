import assert from 'node:assert/strict';
import {Scene} from '../dist/vendor/three.module.js';
import {guidance} from '../dist/flight-director.js';
import {createTaskMarkers} from '../dist/flight-cues.js';
import {CITY_FLIGHT_ROUTE as route} from '../dist/city-flight-challenge.js';
import {setLanguage} from '../dist/i18n.js';

const scene=new Scene(),markers=createTaskMarkers(scene),mesh=markers.root;
assert.equal(scene.children.length,1);
assert.equal(mesh.isMesh,true);
assert.equal(mesh.visible,false);
assert.equal(mesh.material.depthTest,true);
assert.equal(mesh.material.depthWrite,false);
assert.equal(mesh.material.forceSinglePass,true);
const {position:xyz,color}=mesh.geometry.attributes;
assert.equal(color.itemSize,4);
assert.equal(color.count,xyz.count);
const [x,y,z]=route.gate.center,{halfWidthM:w,halfHeightM:h}=route.gate;
const borders=new Set();
let high=0;
for(let i=0;i<xyz.count;i++){
 const a=xyz.getX(i),b=xyz.getY(i),c=xyz.getZ(i);
 assert.ok(Number.isFinite(a+b+c+color.getW(i)));
 if(b<route.surfaceY+.08)continue;
 high++;
 assert.equal(c,z);
 const dx=Math.abs(a-x),dy=Math.abs(b-y);
 assert.ok(dx>=w-1e-5||dy>=h-1e-5,'no intrusion into scored aperture');
 if(Math.abs(dx-w)<1e-5)borders.add(a<x?'west':'east');
 if(Math.abs(dy-h)<1e-5)borders.add(b<y?'down':'up');
}
assert.ok(high>0);
assert.equal(borders.size,4);
const t={velocity:{x:0,y:-.003,z:1},position:{x:x-.00001,y,z},gasMass:80.18,usableGasKg:.227,mode:'drive'};
const original=structuredClone(t);
for(const [index,phase] of ['drive','takeoff','gate','landing'].entries()){
 const state={phase,running:true,timeS:1,supplyMode:'finite'};
 markers.update(true,state);
 const revision=color.version;
 markers.update(true,state);
 assert.equal(color.version,revision,'no per-frame buffer updates');
 assert.equal(mesh.visible,true);
 const msg=guidance(t,state);
 assert.equal(msg.index,index);assert.ok(msg.title&&msg.action);
 assert.match(msg.supply,/0\.2 kg/);
 assert.doesNotMatch(msg.secondary,/-0\.0 m/);
 if(index===2)assert.match(msg.action,/0\.0 m/);
}
assert.deepEqual(t,original);
assert.ok(color.getW(0)<.3);
markers.update(true,{running:false});
assert.equal(color.getW(0),1);
setLanguage('en',{persist:false});
const end=guidance({...t,position:{x,y,z:route.landing.center[2]},velocity:{x:0,y:0,z:0}},{running:true,phase:'landing',supplyMode:'bench'});
assert.match(end.action,/auto landing/);
assert.equal(end.supply,'External');
markers.dispose();
assert.equal(scene.children.length,0);
console.log('Flight overlay matches the scored opening, phase, supply and language.');
