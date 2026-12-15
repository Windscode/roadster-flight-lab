import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {GLTFLoader} from '../dist/vendor/addons/loaders/GLTFLoader.js';
import {RoadsterSim} from '../dist/physics.js';
import {ExperimentRecorder} from '../dist/experiment-records.js';
import {buildTape,exampleRecord} from '../dist/review-solver.js';
import {HZ,vehicleFrame,WHEELS} from '../dist/review-tape.js';
import {continuous,clipWindow,MAX_MOTION_TICKS} from '../dist/motion-window.js';
import {axialSpin} from '../dist/glb-animation.js';
import {buildCarMotion} from '../dist/review-motion.js';
import {rangeMotionGLB} from '../dist/range-export.js';
import {calculateRange} from '../dist/range-record.js';
import {airframePreset} from '../dist/airframe-design.js';
import {TEST_PLANS} from '../dist/range-program.js';
import {createRoadster} from '../dist/vehicle.js';
import {SKIRT_MAX_EXTENSION} from '../dist/vehicle-layout.js';
import {GEAR} from '../dist/range-ground.js';

const near=(x,y,eps=1e-6)=>assert.ok(Math.abs(x-y)<eps,`${x} vs ${y} (${eps})`);
function poses(model,clip){
  const nodes={};
  model.traverse(n=>{
    const key=n.userData.mechanism;
    if(key){assert.ok(!nodes[key],key);nodes[key]=n;}
  });
  const mixer=new T.AnimationMixer(model),action=mixer.clipAction(clip);
  action.setLoop(T.LoopOnce);action.clampWhenFinished=true;action.play();
  return i=>{mixer.setTime(Math.fround(i/HZ));model.updateMatrixWorld(true);return nodes;};
}
function suctionRun(){
  const s=new RoadsterSim(),rec=new ExperimentRecorder({getSim:()=>s});
  s.reset('free');rec.start({name:'Drive, steering and skirt'});
  for(let i=0;i<560;i++){
    if(i===30)s.setSuction(true);
    if(i===290)s.setSuction(false);
    const input=i<350?{throttle:.76,steer:Math.sin(i/52)*.28}:{brake:1};
    rec.beforeStep(input);
    const t=s.advanceFixed(input,1/HZ);
    assert.ok(!t.fault);
    rec.afterStep(t,t.driverInput,1/HZ);
  }
  return rec.finish();
}
const zero=new T.Vector3(),q=new T.Quaternion(),p=new T.Vector3();
function checkPose(node,position,rotation){
  near(node.position.distanceTo(p.copy(position)),0,.00002);
  near(node.quaternion.clone().normalize().angleTo(q.copy(rotation).normalize()),0,.00003);
}
let total=0,maxTransform=0,maxLip=0;
for(const [record,travel,first] of [[suctionRun(),true,12],[exampleRecord('roll'),true,0],
                                    [exampleRecord('pitch'),false,31],[exampleRecord('wet'),true,216]]){
  const tape=buildTape(record);
  assert.equal(tape.verdict.status,'matched');
  const car=createRoadster({quality:'balanced',inspection:true});
  const {model,clip,dispose}=await buildCarMotion(tape,{quality:'balanced',travel,first});
  const at=poses(model,clip),info=model.userData.motion;
  assert.equal(info.states,tape.steps-first+1);
  near(clip.duration,(tape.steps-first)/HZ);
  const source=vehicleFrame(tape,first);
  const target=new T.Vector3();
  for(let k=first;k<=tape.steps;k++){
    const i=k-first,t=vehicleFrame(tape,k),nodes=at(i);
    const start={...source.position,y:0};
    const pos=travel?target.copy(t.position).sub(start):zero;
    checkPose(nodes.body,pos,t.quaternion);
    car.update(t,i?1/HZ:0);
    const compare=(node,expected)=>{
      const a=node.quaternion.clone().normalize().angleTo(expected.quaternion.clone().normalize());
      const err=Math.max(a,node.position.distanceTo(expected.position),node.scale.distanceTo(expected.scale));
      maxTransform=Math.max(maxTransform,err);
      assert.ok(err<.00005,`${node.name} at ${k} · ${err}`);
    };
    for(const [j,id] of WHEELS.entries()){
      const {assembly,spin}=car.wheels[j];assert.equal(car.wheels[j].id,id);
      compare(nodes['wheel-'+id],spin);compare(nodes['hub-'+id],assembly);
      compare(nodes['rocker-'+id],car.suspensions[j].bell);
      compare(nodes['coil-'+id],car.suspensions[j].coil);
    }
    compare(nodes.steering,car.cockpitSteering[0]);compare(nodes.wing,car.wing);
    car.propulsion.fans.forEach((fan,j)=>compare(nodes['fan-'+j],fan));
    if(tape.seals){
      const mesh=nodes.seal,n=t.sealLipExtensions.length,last=mesh.geometry.attributes.position.count-n-1;
      assert.ok(mesh.morphTargetInfluences?.length>0&&mesh.morphTargetInfluences.length<=n);
      for(let j=0;j<=n;j++){
        mesh.getVertexPosition(last+j,p);
        const y=-Math.min(SKIRT_MAX_EXTENSION,Math.max(.04,t.sealLipExtensions[j%n]));
        maxLip=Math.max(maxLip,Math.abs(p.y-y));near(p.y,y,2e-6);
      }
    }
    total++;
  }
  dispose();car.dispose();
}
assert.ok(maxLip>0);
console.log('Animated car mechanisms',{total,maxTransform,maxLip});
const u=new T.Group(),angles=[8,8+4*Math.PI,8+.5*Math.PI];
const track=axialSpin(u,angles,HZ);
assert.ok(track.times.length>12);
let last,theta=0;
for(let i=0;i<track.times.length;i++){
  const a=2*Math.atan2(track.values[i*4],track.values[i*4+3]);
  if(last!=null)theta+=Math.atan2(Math.sin(a-last),Math.cos(a-last));
  if(i===8)near(theta,4*Math.PI);
  last=a;
}
near(theta,.5*Math.PI);
const test={steps:20000,breaks:new Uint8Array(20001),rigs:[{step:0},{step:530}]};
test.breaks[49]=1;
assert.equal(continuous(test,0,49),'reset');
assert.equal(continuous(test,49,529),'');
assert.equal(continuous(test,49,530),'reset');
assert.equal(continuous(test,6,6),'ticks');
assert.equal(continuous(test,599,7800),'duration');
assert.deepEqual(clipWindow(test,231,-480,5500),{first:49,last:529,min:49,max:529,at:231});
assert.equal(clipWindow(test,19900,0,20000).first,20000-MAX_MOTION_TICKS);
const abort=AbortSignal.abort();
await assert.rejects(buildCarMotion(buildTape(exampleRecord('dry')),{signal:abort}),{name:'AbortError'});

// Node has Blob, but the exporter normally uses a browser FileReader.
const shim=!globalThis.FileReader;
if(shim)globalThis.FileReader=class{
  readAsArrayBuffer(blob){blob.arrayBuffer().then(r=>{this.result=r;this.onloadend();});}
};
try{
  for(const [design,program] of [
    [airframePreset(),TEST_PLANS.hop],
    [airframePreset('offset'),{...TEST_PLANS.drop,height:.18,drop:{pitch:-6,vx:1.2,vz:1.5}}]
  ]){
    const t=calculateRange({design,program});
    const glb=await rangeMotionGLB(t);
    const {scene,animations}=await new GLTFLoader().parseAsync(glb,'');
    assert.equal(animations.length,1);
    const at=poses(scene,animations[0]),sample={};
    let progress=0;
    for(const frame of t.frames){
      const nodes=at(frame.step);
      checkPose(nodes.frame,frame.position,frame.quaternion);
      for(const [i,leg] of frame.legs.entries()){
        const id=GEAR.feet[i].id;
        const c=Math.min(GEAR.maxStrokeM,leg.compressionM);
        const mesh=nodes[id+'-Tread'],spring=nodes[id+'-Coils'];
        sample[id]??=mesh.position.y-Math.min(GEAR.maxStrokeM,t.frames[0].legs[i].compressionM);
        near(mesh.position.y,sample[id]+c);
        const k=2*c/GEAR.maxStrokeM;
        near(spring.morphTargetInfluences[0],1-Math.abs(1-k));
        near(spring.morphTargetInfluences[1],Math.max(0,k-1));
        progress=Math.max(c,progress);
      }
    }
    const source=scene.children[0].userData.motion.source;
    near(progress,source.renderedPeakM);near(source.peakStrokeM,t.record.summary.peakStrokeM);
    // A 960 Hz contact peak can fall between the sampled 120 Hz poses.
    assert.ok(progress<=source.peakStrokeM+1e-8);
    console.log('Animated GLB struts',t.record.summary.reason,t.frames.length,glb.byteLength);
  }
}finally{if(shim)delete globalThis.FileReader;}
