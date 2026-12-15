// Sample an isolated production rig at the simulation clock. Track names
// use cloned UUIDs. Display names are deliberately free to repeat (four
// wheels and their links), so name lookup would animate the wrong node.
import * as T from './vendor/three.module.js';
import {exportModel} from './glb-model.js';

const wait=()=>new Promise(done=>setTimeout(done,0));
const components=['position','quaternion','scale'];
const size=(node,key)=>key==='quaternion'?4:key==='morphTargetInfluences'?node[key].length:3;
function store(dst,key,value,i){
  if(key==='morphTargetInfluences')dst.set(value,i);
  else value.toArray(dst,i);
}

// Only allocate for channels that change. A full roadster has hundreds
// of stationary details. Never interpolate across a missing/reset step.
class Channel{
  constructor(src,dst,key,count){
    this.src=src;this.dst=dst;this.key=key;this.count=count;this.n=size(src,key);
    this.quat=key==='quaternion';this.weights=key==='morphTargetInfluences';
    this.values=null;
  }
  take(i){
    const {src,dst,key,n,quat,weights}=this;
    const value=src[key],base=dst[key];
    if(!this.values){
      if(weights?value.every((v,k)=>v===base[k]):value.equals(base))return;
      this.values=new Float32Array(this.count*n);
      for(let k=0;k<i*n;k+=n)store(this.values,key,base,k);
    }
    const j=i*n,a=this.values;
    store(a,key,value,j);
    if(quat){
      // Unit quaternions with consistent adjacent signs survive a full
      // somersault even in DCC tools interpolating components directly.
      const dot=a[j]*a[j-4]+a[j+1]*a[j-3]+a[j+2]*a[j-2]+a[j+3]*a[j-1];
      const unit=Math.hypot(a[j],a[j+1],a[j+2],a[j+3]);
      if(!(unit>1e-8))throw RangeError('Invalid quaternion · '+dst.name);
      const scale=(dot<0?-1:1)/unit;
      for(let k=0;k<4;k++)a[j+k]*=scale;
    }
  }
  track(times){
    if(!this.values)return null;
    if(!this.values.every(Number.isFinite))throw RangeError('Invalid transform · '+this.dst.name);
    const Type=this.quat?T.QuaternionKeyframeTrack:this.weights?T.NumberKeyframeTrack:T.VectorKeyframeTrack;
    return new Type(this.dst.uuid+'.'+this.key,times,this.values).optimize();
  }
}

// A wheel can spin by more than half a turn in one tick. Compose extra
// orientation keys from its actual unwrapped angle, preserving direction
// even if two consecutive orientation samples would happen to coincide.
export function axialSpin(node,angles,hz,axis='x'){
  const n=angles.length,s=axis==='x'?0:axis==='y'?1:2;
  const times=[],values=[];
  function key(t,a){
    times.push(t);
    const i=values.length;
    values.push(0,0,0,Math.cos(a/2));values[i+s]=Math.sin(a/2);
  }
  key(0,angles[0]);
  for(let i=1;i<n;i++){
    const diff=angles[i]-angles[i-1];
    const steps=Math.max(1,Math.ceil(Math.abs(diff)/(Math.PI*.5)));
    if(!Number.isFinite(diff)||steps>64)throw RangeError('Invalid wheel rotation');
    for(let j=1;j<=steps;j++)key((i-1+j/steps)/hz,angles[i-1]+diff*j/steps);
  }
  return new T.QuaternionKeyframeTrack(node.uuid+'.quaternion',times,values).optimize();
}

export async function motionAsset({root,pose,meta,hz,count,spins=new Map(),customize,signal,progress}){
  if(!Number.isInteger(count)||count<2||!(hz>0&&Number.isFinite(hz)))throw RangeError('Motion duration');
  signal?.throwIfAborted();
  pose(0);
  const model=exportModel(root);
  const copies=new Map(),channels=[],tracks=[];
  // Instance morphing must be expanded to individual nodes before entry.
  function pair(src,dst){
    if(!dst.visible)return;
    if(src.isInstancedMesh)throw Error('Expand instanced part · '+src.name);
    if(src.children.length!==dst.children.length)throw Error('Motion hierarchy');
    copies.set(src,dst);
    for(const key of components){
      if(key==='quaternion'&&spins.has(src))continue;
      channels.push(new Channel(src,dst,key,count));
    }
    if(src.morphTargetInfluences?.length)
      channels.push(new Channel(src,dst,'morphTargetInfluences',count));
    src.children.forEach((child,i)=>pair(child,dst.children[i]));
  }
  pair(root,model);
  const times=Float32Array.from({length:count},(_,k)=>k/hz);
  for(const [node,s] of spins)if(copies.has(node)&&s.angles.some(a=>a!==s.angles[0]))
    tracks.push(axialSpin(copies.get(node),s.angles,hz,s.axis));
  let yielded=performance.now();
  for(let i=1;i<count;i++){
    pose(i);
    for(const prop of channels)prop.take(i);
    if(i%8===0&&performance.now()-yielded>30){
      progress?.(i,count);await wait();signal?.throwIfAborted();yielded=performance.now();
    }
  }
  // The clone shares the rig's materials and some vertex buffers. Return
  // dynamic displays and non-animated materials to the first sample.
  pose(0);
  for(const prop of channels){
    const track=prop.track(times);
    if(track)tracks.push(track);
  }
  if(!tracks.length)tracks.push(new T.VectorKeyframeTrack(model.uuid+'.position',[0,times.at(-1)],
    [...model.position.toArray(),...model.position.toArray()]));
  customize?.({model,copies,times,tracks});
  const clip=new T.AnimationClip(meta.name,-1,tracks);
  if(!clip.validate())throw Error('Invalid motion keyframes');
  model.userData.motion={...meta,frequencyHz:hz,states:count,durationS:(count-1)/hz,channels:tracks.length};
  model.updateMatrixWorld(true);progress?.(count,count);
  return {model,clip};
}

export async function writeMotion({model,clip},{signal}={}){
  const {GLTFExporter}=await import('./vendor/addons/exporters/GLTFExporter.js');
  signal?.throwIfAborted();
  const file=await new GLTFExporter().parseAsync(model,{binary:true,trs:true,onlyVisible:true,animations:[clip]});
  signal?.throwIfAborted();
  return file;
}
