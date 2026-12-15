// Freeze a selected RangeRecording frame without touching the running
// scene. Keep its attitude about the airframe origin, omit world travel.
import * as T from './vendor/three.module.js';
import {validateAirframe} from './airframe-design.js';
import {createFrameModel} from './frame-model.js';
import {createLandingGear} from './frame-skids.js';
import {exportModel} from './glb-model.js';
import {GEAR} from './range-ground.js';
import {MODEL_BUILD_ID} from './model-build.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {PHYSICS_HZ} from './physics.js';

function snapshot(input,frame){
  const design=validateAirframe(input);
  const {step,simTime,time,phase,status,powered,position:p,quaternion:q}=frame??{};
  const check=(ok,field)=>{if(!ok)throw RangeError('Invalid range frame · '+field);};
  check(Number.isInteger(step)&&step>=0&&Number.isFinite(simTime)&&Number.isFinite(time),'clock');
  check(typeof phase==='string'&&typeof status==='string'&&typeof powered==='boolean','state');
  check(p&&q&&[p.x,p.y,p.z,q.x,q.y,q.z,q.w].every(Number.isFinite)&&
    Math.abs(Math.hypot(q.x,q.y,q.z,q.w)-1)<1e-5,'pose');
  check(Array.isArray(frame.legs)&&frame.legs.length===GEAR.feet.length,'legs');
  const legs=GEAR.feet.map(({id,x,z})=>{
    const leg=frame.legs.find(s=>s?.x===x&&s.z===z);
    check(leg&&[leg.compressionM,leg.normalN,leg.gapM].every(v=>Number.isFinite(v)&&v>=0),id);
    const {compressionM,normalN,gapM}=leg;
    return {id,x,z,compressionM,renderedCompressionM:Math.min(compressionM,GEAR.maxStrokeM),normalN,gapM};
  });
  check(Array.isArray(frame.nozzles)&&frame.nozzles.length===design.nozzles.length,'nozzles');
  const nozzles=design.nozzles.map(({id})=>{
    const valve=frame.nozzles.find(s=>s?.id===id);
    check(valve&&[valve.forceN,valve.commandN,valve.health].every(Number.isFinite),id);
    return {id,forceN:valve.forceN,commandN:valve.commandN,health:valve.health};
  });
  return {
    schema:'roadster.range-snapshot',version:1,modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,
    design,step,simTime,time,phase,status,powered,
    sourcePositionM:{x:p.x,y:p.y,z:p.z},worldQuaternion:{x:q.x,y:q.y,z:q.z,w:q.w},
    extensionM:GEAR.extensionM,maxStrokeM:GEAR.maxStrokeM,legs,nozzles,
    convention:'Metres. Body +X left, +Y up, +Z forward. Attitude applied at the origin. '+
      'Field translation, plumes and guides omitted. Leg geometry follows renderedCompressionM, '+
      'limited to maximum travel. Recorded compressionM is retained even on failure.'
  };
}

// Standard glTF has no portable per-instance morph weights. Evaluate the
// two absolute spring targets once and export ordinary indexed geometry.
function bakedSpring(mesh,index){
  const g=mesh.geometry,out=new T.BufferGeometry();
  const sample={morphTargetInfluences:g.morphAttributes.position.map(()=>0)};
  mesh.getMorphAt(index,sample);
  const weights=sample.morphTargetInfluences,base=1-weights.reduce((a,b)=>a+b,0);
  out.setIndex(g.index);
  for(const name of ['position','normal']){
    const dest=g.attributes[name].clone(),values=dest.array;
    for(let j=0;j<values.length;j++){
      let v=values[j]*base;
      for(let k=0;k<weights.length;k++)v+=g.morphAttributes[name][k].array[j]*weights[k];
      values[j]=v;
    }
    out.setAttribute(name,dest);
  }
  out.normalizeNormals();return out;
}

function struts(source,legs,owned,links=null){
  const assembly=new T.Group();
  assembly.name=source.name;
  const stations=legs.map(leg=>{
    const station=new T.Group();
    station.name='Strut · '+leg.id;station.userData.leg=leg;
    assembly.add(station);return station;
  });
  const transform=new T.Matrix4(),tint=new T.Color();
  for(const part of source.children){
    const variants=new Map();
    for(let i=0;i<part.count;i++){
      const slot=i%legs.length;
      let material=part.material,geometry=part.geometry;
      if(part.instanceColor){
        part.getColorAt(i,tint);
        const key=tint.toArray().join();
        if(!variants.has(key)){
          const copy=material.clone();copy.color.multiply(tint);
          variants.set(key,copy);owned.push(copy);
        }
        material=variants.get(key);
      }
      if(!links&&geometry.morphAttributes.position){
        geometry=bakedSpring(part,i);owned.push(geometry);
      }
      const mesh=new T.Mesh(geometry,material);
      const layer=part.count===legs.length?'':i<legs.length?' · upper':' · lower';
      mesh.name=legs[slot].id+' · '+part.name+layer;
      part.getMatrixAt(i,transform);
      transform.decompose(mesh.position,mesh.quaternion,mesh.scale);mesh.quaternion.normalize();
      if(links){
        const morph=!!geometry.morphAttributes.position;
        if(morph)part.getMorphAt(i,mesh);
        mesh.userData.mechanism=legs[slot].id+'-'+part.name+layer;
        links.push({part,index:i,mesh,morph});
      }
      stations[slot].add(mesh);
    }
  }
  return assembly;
}

export async function rangeGLB(design,frame){
  // Read all user-controlled values before awaiting a module or image.
  const data=snapshot(design,frame);
  const {GLTFExporter}=await import('./vendor/addons/exporters/GLTFExporter.js');
  const craft=createFrameModel(data.design),gear=createLandingGear(),owned=[];
  let legs;
  try{
    craft.update(data);gear.update(data.legs);
    craft.group.traverse(o=>{if(o.userData.visualOnly)o.visible=false;});
    craft.group.quaternion.copy(data.worldQuaternion).normalize();
    craft.group.userData.range=data;
    legs=struts(gear.group,data.legs,owned);
    craft.group.add(legs);
    const model=exportModel(craft.group);
    model.updateMatrixWorld(true);
    return await new GLTFExporter().parseAsync(model,{binary:true,onlyVisible:true,trs:true});
  }finally{
    legs?.removeFromParent();
    for(const resource of owned)resource.dispose();
    gear.dispose();craft.dispose();
  }
}

// glTF animation targets refer to nodes, not to instances within a draw.
// Expand the four stations. Their absolute spring targets can now receive
// independent weight tracks, including asymmetric and oblique impacts.
export async function rangeMotionGLB(track,{signal,progress}={}){
  const {frames,record}=track;
  const first=snapshot(record.design,frames[0]);
  if(first.step!==0||frames.length<2||frames.length!==record.summary.steps+1)throw Error('Range interval');
  const {motionAsset,writeMotion}=await import('./glb-animation.js');
  signal?.throwIfAborted();
  const craft=createFrameModel(first.design),gear=createLandingGear(),owned=[],links=[];
  let legs;
  try{
    const body=craft.group;
    body.userData.mechanism='frame';
    craft.update(first);gear.update(first.legs);
    body.traverse(o=>{if(o.userData.visualOnly)o.visible=false;});
    legs=struts(gear.group,first.legs,owned,links);
    body.add(legs);
    const transform=new T.Matrix4();
    function pose(i){
      const frame=frames[i];
      if(frame.step!==i)throw Error('Range tick');
      body.position.copy(frame.position);
      body.quaternion.copy(frame.quaternion).normalize();
      gear.update(frame.legs);
      for(const {part,index,mesh,morph} of links){
        part.getMatrixAt(index,transform);
        transform.decompose(mesh.position,mesh.quaternion,mesh.scale);
        mesh.quaternion.normalize();
        if(morph)part.getMorphAt(index,mesh);
      }
    }
    const {events,reason,failure,peakStrokeM}=record.summary;
    const renderedPeakM=frames.reduce((peak,t)=>Math.max(peak,...t.legs.map(leg=>
      Math.min(GEAR.maxStrokeM,leg.compressionM))),0);
    const meta={schema:'roadster.motion',version:1,kind:'range',name:'Range '+reason,
      modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,first:0,last:frames.length-1,
      source:{verdict:track.verdict,reason,peakStrokeM,renderedPeakM,failure},program:record.program,design:first.design,
      zeroTimeS:-first.time,maxStrokeM:GEAR.maxStrokeM,
      events:events.map(({kind,step})=>({kind,step,timeS:step/PHYSICS_HZ})),
      scope:'Deck coordinates in metres. +X left, +Y up, +Z forward. Clip includes preload. '+
        'Four independently sampled struts, stroke clipped for display. '+
        'Indicator materials frozen at first tick. No plumes, guides or environment.'};
    const data=await motionAsset({root:body,pose,meta,hz:PHYSICS_HZ,count:frames.length,signal,progress});
    return await writeMotion(data,{signal});
  }finally{
    legs?.removeFromParent();
    for(const resource of owned)resource.dispose();
    gear.dispose();craft.dispose();
  }
}
