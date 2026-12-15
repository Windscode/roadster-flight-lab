import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {GLTFLoader} from '../dist/vendor/addons/loaders/GLTFLoader.js';
import {airframePreset} from '../dist/airframe-design.js';
import {GEAR} from '../dist/range-ground.js';
import {RangeRecording,calculateRange} from '../dist/range-record.js';
import {TEST_PLANS} from '../dist/range-program.js';
import {rangeGLB} from '../dist/range-export.js';
import {createLandingGear} from '../dist/frame-skids.js';

// Three's browser GLB writer uses FileReader for its binary chunks. Node
// needs only the Blob-to-buffer operation here. No canvas atlas in Node.
const shim=typeof globalThis.FileReader==='undefined';
if(shim)globalThis.FileReader=class{
  readAsArrayBuffer(blob){
    blob.arrayBuffer().then(result=>{this.result=result;this.onloadend();});
  }
};

const v=new T.Vector3(),w=v.clone(),axis=v.clone(),m=new T.Matrix4();
const weights={morphTargetInfluences:[0,0]},tint=new T.Color();
const gear=createLandingGear();
let vertices=0,maxError=0,maxNormal=0;
async function roundTrip(design,frame){
  // Simulate the user switching the selected frame and changing the
  // aircraft while the first export is still awaiting its writer module.
  const scratch=structuredClone({design,frame});
  const promise=rangeGLB(scratch.design,scratch.frame);
  scratch.frame.legs[0].compressionM+=.04;
  scratch.frame.quaternion.x=.75;scratch.frame.position.x+=2;
  scratch.design.nozzles[0].position.x+=.5;
  scratch.frame.nozzles[0].forceN+=10;
  const bytes=await promise;
  assert.ok(bytes instanceof ArrayBuffer);
  const {scene,parser}=await new GLTFLoader().parseAsync(bytes,'');
  assert.ok(!parser.json.extensionsUsed?.includes('EXT_mesh_gpu_instancing'));
  const root=scene.children[0],data=root.userData.range;
  const rotation=new T.Quaternion().copy(frame.quaternion).normalize();
  assert.equal(scene.children.length,1);assert.equal(root.position.length(),0);
  assert.ok(root.quaternion.angleTo(rotation)<1e-7);
  assert.deepEqual(data.design,design);
  assert.equal(data.step,frame.step);assert.deepEqual(data.sourcePositionM,{...frame.position});
  assert.deepEqual(data.nozzles,frame.nozzles);
  const stations=[],materials=new Set(),geometries=new Set();
  root.updateMatrixWorld(true);
  root.traverse(o=>{
    if(o.userData.leg)stations.push(o);
    assert.ok(!o.isInstancedMesh&&!o.userData.visualOnly);
    if(!o.isMesh)return;
    assert.ok(!o.geometry.morphAttributes.position&&!o.material.isShaderMaterial);
    geometries.add(o.geometry);materials.add(o.material);
  });
  assert.equal(stations.length,4);
  assert.ok([...materials].some(m=>m.name==='Valve indicator'));
  gear.update(frame.legs);
  for(const part of gear.group.children)for(let i=0;i<part.count;i++){
    const k=i%4,leg=frame.legs[k],{id}=GEAR.feet[k];
    const station=stations.find(o=>o.userData.leg.id===id);
    const layer=part.count===4?'':i<4?' · upper':' · lower';
    const mesh=station.children.find(o=>o.userData.name===id+' · '+part.name+layer);
    assert.ok(mesh?.isMesh,part.name);
    const sample=station.userData.leg;
    assert.equal(sample.compressionM,leg.compressionM);
    assert.equal(sample.renderedCompressionM,Math.min(leg.compressionM,GEAR.maxStrokeM));
    assert.equal(sample.normalN,leg.normalN);
    const g=part.geometry,rest=mesh.geometry;
    const colour=part.material.color.clone();
    if(part.instanceColor){part.getColorAt(i,tint);colour.multiply(tint);}
    assert.ok(colour.equals(mesh.material.color));
    if(part.material.vertexColors)assert.deepEqual(g.attributes.color.array,rest.attributes.color.array);
    if(part.morphTexture)part.getMorphAt(i,weights);
    part.getMatrixAt(i,m);
    for(const key of ['position','normal']){
      const src=g.attributes[key],dest=rest.attributes[key],targets=g.morphAttributes[key];
      assert.equal(src.count,dest.count);
      for(let j=0;j<src.count;j++){
        v.fromBufferAttribute(src,j);w.fromBufferAttribute(dest,j);
        if(targets){
          const [a,b]=weights.morphTargetInfluences;
          v.multiplyScalar(1-a-b).addScaledVector(axis.fromBufferAttribute(targets[0],j),a)
            .addScaledVector(axis.fromBufferAttribute(targets[1],j),b);
        }
        if(key==='position'){
          v.applyMatrix4(m).applyQuaternion(rotation);w.applyMatrix4(mesh.matrixWorld);
          maxError=Math.max(maxError,v.distanceTo(w));vertices++;
        }else{
          v.transformDirection(m).applyQuaternion(rotation);w.transformDirection(mesh.matrixWorld);
          maxNormal=Math.max(maxNormal,v.distanceTo(w));
        }
      }
    }
  }
  for(const resource of [...materials,...geometries])resource.dispose();
}

try{
  const design=airframePreset('balanced'),program=TEST_PLANS.hop;
  const initial=new RangeRecording({design,program}).last;
  await roundTrip(design,initial);
  const frames=calculateRange({design,program}).frames;
  const peak=frames.reduce((a,b)=>a.position.y>b.position.y?a:b);
  assert.ok(peak.nozzles.some(n=>n.forceN>0));
  await roundTrip(design,peak);
  await roundTrip(design,frames.at(-1));
  const drop={...TEST_PLANS.drop,drop:{pitch:7,roll:-4,vx:.1,vz:.25,yawRate:.5}};
  const stroke=f=>Math.max(...f.legs.map(v=>v.compressionM));
  const tilt=calculateRange({design,program:drop}).frames.reduce((a,b)=>stroke(a)>stroke(b)?a:b);
  assert.ok(tilt.tilt>1&&stroke(tilt)>.08);
  await roundTrip(design,tilt);
  const excess=structuredClone(tilt);
  excess.legs[0].compressionM=GEAR.maxStrokeM+.02;
  await roundTrip(design,excess);
  await assert.rejects(rangeGLB(design,{...tilt,legs:[]}),RangeError);
  await assert.rejects(rangeGLB(design,{...tilt,quaternion:{...tilt.quaternion,x:NaN}}),RangeError);
  assert.ok(vertices>0&&maxError<1e-6&&maxNormal<1e-6);
  console.log('PASS range GLB',JSON.stringify({vertices,maxError,maxNormal}));
}finally{
  gear.dispose();
  if(shim)delete globalThis.FileReader;
}
