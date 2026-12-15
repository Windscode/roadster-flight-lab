import {createShadowMotionTracker,snapDirectionalShadow,SHADOW_MOTION_POLICY} from './shadow-motion.js';
import * as THREE from './vendor/three.module.js';
import {buildWindRoom} from './wind-room.js';
import {WIND_LAB_GEOMETRY,WIND_LAB_DIMENSIONS} from './wind-lab-data.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finiteVector=v=>v&&[v.x,v.y,v.z].every(Number.isFinite);
const QUALITY=Object.freeze({balanced:{flowCount:44,shadowSize:1024,shadowHz:20,detail:false},high:{flowCount:100,shadowSize:1536,shadowHz:30,detail:true},ultra:{flowCount:160,shadowSize:2048,shadowHz:40,detail:true}});

/**
 * One room, one simulation datum, one shadow map. Flow tracers are passive
 * samples of the supplied spatially uniform wind velocity; they do not infer
 * a wake, separation, pressure, turbulence or CFD around the vehicle.
 *
 * Use a separate Scene and Roadster instance: city CSM/irradiance shaders are
 * deliberately not applied here. Call update(telemetry, physicalDeltaSeconds)
 * only for the active scene. A zero physical delta leaves flow and fans still.
 */
export function createWindLaboratory(scene,renderer,camera,geometry=WIND_LAB_GEOMETRY){
  const group=new THREE.Group();group.name='VECTOR / 07 — Roadster wind-field laboratory';scene.add(group);
  const originalBackground=scene.background,originalFog=scene.fog,originalEnvironment=scene.environment,originalEnvironmentIntensity=scene.environmentIntensity;
  scene.background=new THREE.Color(0x263941);scene.fog=new THREE.Fog(0x455861,95,180);scene.environmentIntensity=.65;
  const geometries=new Set(),materials=new Set(),textures=new Set(),detailMeshes=[];
  const keepGeometry=g=>{geometries.add(g);return g;},keepMaterial=m=>{materials.add(m);return m;};
  const standard=(color,roughness=.7,metalness=0)=>keepMaterial(new THREE.MeshStandardMaterial({color,roughness,metalness}));
  const basic=(color,extra={})=>keepMaterial(new THREE.MeshBasicMaterial({color,...extra}));
  const {floorMap,rotors,fanCenters,matrixObject,load,updateFloor}=buildWindRoom({group,geometry,keepGeometry,keepMaterial,textures,detailMeshes,standard,basic,renderer});
  function lineSegments(name,segments,color,opacity){
    const g=keepGeometry(new THREE.BufferGeometry());
    g.setAttribute('position',new THREE.Float32BufferAttribute(segments.flat(2),3));
    const lines=new THREE.LineSegments(g,keepMaterial(new THREE.LineBasicMaterial({color,opacity,transparent:true,depthWrite:false})));
    lines.name=name;
    return lines;
  }
  const hemi=new THREE.HemisphereLight(0xe4f4ff,0x8798ac,1.06);group.add(hemi);
  const key=new THREE.DirectionalLight(0xfff4ea,3.15);key.name='laboratory broad overhead key approximation';key.position.set(10,25.3,17);key.target.position.set(0,4.8,0);key.castShadow=true;key.shadow.autoUpdate=false;key.shadow.camera.left=key.shadow.camera.bottom=-36;key.shadow.camera.right=key.shadow.camera.top=36;key.shadow.camera.near=.5;key.shadow.camera.far=115;key.shadow.bias=-.000012;key.shadow.normalBias=.032;key.shadow.radius=2;group.add(key,key.target);
  const fill=new THREE.DirectionalLight(0xb9dbff,.96);fill.name='laboratory nonshadowed soft fill';fill.position.set(-16,17,-26);group.add(fill,fill.target);
  const ambient=new THREE.Color(.73,.86,.90),particleLights=[{position:new THREE.Vector3(0,22,0),color:new THREE.Color(0xc9e7f0),intensity:300,distance:65}];

  const flowGeometry=keepGeometry(new THREE.BufferGeometry()),flowPositions=new Float32Array(160*6);flowGeometry.setAttribute('position',new THREE.BufferAttribute(flowPositions,3).setUsage(THREE.DynamicDrawUsage));flowGeometry.setDrawRange(0,0);
  const flowMaterial=keepMaterial(new THREE.LineBasicMaterial({color:0xa3d3d7,transparent:true,opacity:.38,depthWrite:false})),flow=new THREE.LineSegments(flowGeometry,flowMaterial);flow.name='passive tracers of the prescribed uniform velocity — not CFD';flow.frustumCulled=false;flow.visible=false;flow.userData.skipContactAO=true;group.add(flow);
  const seeds=new Float64Array(160*3),flowMin=WIND_LAB_DIMENSIONS.flowBounds.min,flowMax=WIND_LAB_DIMENSIONS.flowBounds.max,flowRange=flowMax.map((v,i)=>v-flowMin[i]);
  function radicalInverse(n,base){let value=0,scale=1;while(n>0){scale/=base;value+=(n%base)*scale;n=Math.floor(n/base);}return value;}
  for(let i=0;i<160;i++)for(let axis=0;axis<3;axis++)seeds[i*3+axis]=flowMin[axis]+radicalInverse(i+1,[2,3,5][axis])*flowRange[axis];
  const flowArrow=new THREE.ArrowHelper(new THREE.Vector3(0,0,1),new THREE.Vector3(0,1.2,-13),5,0xb3dcd9,.85,.38);flowArrow.name='prescribed wind direction datum';flowArrow.visible=false;group.add(flowArrow);flowArrow.line.material.transparent=true;flowArrow.line.material.opacity=.75;
  // ArrowHelper's cone/line geometries are shared by Three.js globally. Own
  // only its materials, leaving shared geometry to its original owner.
  materials.add(flowArrow.line.material);materials.add(flowArrow.cone.material);

  const targetGroup=new THREE.Group();targetGroup.name='commanded pose reference only';targetGroup.visible=false;targetGroup.userData.skipContactAO=true;group.add(targetGroup);
  // The reference symbol shows a target attitude, not a solid vehicle.
  const ghostSegments=[];
  for(const side of [-1,1])for(const end of [-1,1]){
    const corner=[side*1.02,0,end*2.27];
    ghostSegments.push([corner,[side*.48,0,end*2.27]],[corner,[side*1.02,0,end*1.66]]);
    const r=new THREE.Vector3(side*.59,0,end*1.42);
    for(let i=0;i<32;i++){
      const edge=n=>[r.x+.16*Math.cos(n*Math.PI/16),0,r.z+.16*Math.sin(n*Math.PI/16)];
      ghostSegments.push([edge(i),edge(i+1)]);
    }
  }
  ghostSegments.push([[-.5,0,1.2],[0,0,1.8]],[[0,0,1.8],[.5,0,1.2]]);
  targetGroup.add(lineSegments('Envelope and forward direction',ghostSegments,0xff9757,.96));
  const axisSegments=[],axisColors=[];
  for(let axis=0;axis<3;axis++){const end=[0,0,0];end[axis]=2.5;const wingA=[...end],wingB=[...end];wingA[axis]=wingB[axis]=2.18;wingA[(axis+1)%3]=.18;wingB[(axis+1)%3]=-.18;axisSegments.push([[0,0,0],end],[end,wingA],[end,wingB]);const color=new THREE.Color([0xe6b17d,0x91c9b4,0x8fbfda][axis]);for(let i=0;i<6;i++)axisColors.push(color.r,color.g,color.b);}
  const axesGeometry=keepGeometry(new THREE.BufferGeometry());axesGeometry.setAttribute('position',new THREE.Float32BufferAttribute(axisSegments.flat(2),3));axesGeometry.setAttribute('color',new THREE.Float32BufferAttribute(axisColors,3));const axes=new THREE.LineSegments(axesGeometry,keepMaterial(new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.9,depthWrite:false})));axes.name='commanded body axes X/Y/Z';targetGroup.add(axes);
  const targetGuideGeometry=keepGeometry(new THREE.BufferGeometry()),targetGuidePositions=new Float32Array(6);targetGuideGeometry.setAttribute('position',new THREE.BufferAttribute(targetGuidePositions,3).setUsage(THREE.DynamicDrawUsage));const targetGuide=new THREE.LineSegments(targetGuideGeometry,keepMaterial(new THREE.LineDashedMaterial({color:0xe5c18f,transparent:true,opacity:.45,dashSize:.28,gapSize:.24,depthWrite:false})));targetGuide.name='commanded altitude projection to floor';targetGuide.visible=false;targetGuide.frustumCulled=false;group.add(targetGuide);

  let quality='balanced',profile=QUALITY.balanced,elapsed=0,fanPhase=0,fanClock=0,flowVisible=true,manualPose=undefined,disposed=false;
  const shadowMotion=createShadowMotionTracker(),shadowTarget=new THREE.Vector3(),shadowOffset=new THREE.Vector3(10,20.5,17);
  let lastShadowTime=-Infinity,environmentTarget=null,environmentCaptured=false,shadowVehicleRoot=null;const lastShadowPoint=new THREE.Vector3(Infinity,Infinity,Infinity),windVector=new THREE.Vector3(),windDirection=new THREE.Vector3();
  const stats={name:'VECTOR / 07',type:'windlab',physicalSolids:geometry.length,dimensions:WIND_LAB_DIMENSIONS,prescribedFlow:{model:'spatially uniform input velocity; passive tracers, no CFD',velocity:{x:0,y:0,z:0},speedMps:0,tracers:0},environmentCapture:{status:'not attempted',size:128,captures:0},renderBudget:{quality:'balanced',shadowCascades:1,shadowSize:1024,shadowHz:20,shadowUpdates:0,shadowUpdatedThisFrame:false,pointLights:0,spotShadowMaps:0,probeFacesPerFrame:0,probeSize:0},liveScene:{}};
  function updateCost(){let allocated=0,draws=0,triangles=0,shadowDraws=0,shadowTriangles=0;group.traverse(o=>{if(!(o.isMesh||o.isLine)||!o.geometry)return;allocated++;let p=o;while(p&&p!==group){if(!p.visible)return;p=p.parent;}draws++;const n=o.isMesh?(o.geometry.index?.count||o.geometry.attributes.position.count)/3*(o.isInstancedMesh?o.count:1):0;triangles+=n;if(o.castShadow){shadowDraws++;shadowTriangles+=n;}});Object.assign(stats.liveScene,{scope:'visible scene objects before camera culling; vehicle excluded',allocatedBatches:allocated,activeDistanceBatches:draws,activeDistanceTriangles:Math.round(triangles),shadowDistanceBatches:shadowDraws,shadowDistanceTriangles:Math.round(shadowTriangles)});}
  function setQuality(name){quality=QUALITY[name]?name:'balanced';profile=QUALITY[quality];detailMeshes.forEach(m=>m.visible=profile.detail);const maxAnisotropy=renderer?.capabilities?.getMaxAnisotropy?.()||4,anisotropy=Math.min(quality==='balanced'?2:8,maxAnisotropy);if(floorMap.anisotropy!==anisotropy){floorMap.anisotropy=anisotropy;floorMap.needsUpdate=true;}if(key.shadow.mapSize.x!==profile.shadowSize){key.shadow.map?.dispose();key.shadow.map=null;key.shadow.mapSize.set(profile.shadowSize,profile.shadowSize);key.shadow.camera.updateProjectionMatrix();}key.shadow.needsUpdate=true;lastShadowTime=-Infinity;Object.assign(stats.renderBudget,{quality,shadowSize:profile.shadowSize,shadowHz:profile.shadowHz});stats.prescribedFlow.tracers=flow.visible?profile.flowCount:0;flowGeometry.setDrawRange(0,profile.flowCount*2);updateCost();}
  function wantsShadowUpdate(time,position,displayPose={}){
    if(disposed)return false;
    const p=finiteVector(position)?position:{x:0,y:0,z:0},t=Number.isFinite(time)?time:elapsed,
      motion=shadowMotion.sample(p,{...displayPose,shapeRevision:shadowVehicleRoot?.userData.shadowShapeRevision}),needed=motion.casterChanged||t-lastShadowTime>=1/profile.shadowHz;
    Object.assign(stats.renderBudget,{shadowUpdatedThisFrame:needed,shadowPolicy:SHADOW_MOTION_POLICY,shadowMotion:motion,shadowIdleHz:profile.shadowHz});
    if(needed){
      shadowTarget.set(clamp(p.x,-12,12),4.8,clamp(p.z,-26,26));
      stats.renderBudget.shadowTexelSnap=snapDirectionalShadow(THREE,key,shadowTarget,shadowOffset);
      key.shadow.needsUpdate=true;lastShadowPoint.copy(p);lastShadowTime=t;stats.renderBudget.shadowUpdates++;
      if(motion.casterChanged)stats.renderBudget.motionShadowUpdates=(stats.renderBudget.motionShadowUpdates||0)+1;
    }
    return needed;
  }
  function applyTarget(telemetry){
    const automatic=telemetry?.holdPositionTarget&&telemetry?.holdQuaternionTarget?{position:telemetry.holdPositionTarget,quaternion:telemetry.holdQuaternionTarget}:null;
    const pose=manualPose===undefined?automatic:manualPose,p=pose?.position,q=pose?.quaternion;
    const valid=pose?.enabled!==false&&finiteVector(p)&&q&&[q.x,q.y,q.z,q.w].every(Number.isFinite)&&Math.hypot(q.x,q.y,q.z,q.w)>1e-6;
    targetGroup.visible=targetGuide.visible=!!valid;if(!valid)return;
    targetGroup.position.set(p.x,p.y,p.z);targetGroup.quaternion.set(q.x,q.y,q.z,q.w).normalize();targetGuidePositions.set([p.x,.022,p.z,p.x,Math.max(.022,p.y),p.z]);targetGuideGeometry.attributes.position.needsUpdate=true;targetGuide.computeLineDistances();
  }
  function update(telemetry={},dt=0){
    if(disposed)return;const wasFlowVisible=flow.visible,wasTargetVisible=targetGroup.visible,delta=Number.isFinite(dt)?clamp(dt,0,.25):0;elapsed+=delta;
    const wind=telemetry.windVelocity||telemetry.wind?.velocity||telemetry.wind;
    windVector.set(finiteVector(wind)?wind.x:0,finiteVector(wind)?wind.y:0,finiteVector(wind)?wind.z:0);const speed=windVector.length();
    Object.assign(stats.prescribedFlow.velocity,{x:windVector.x,y:windVector.y,z:windVector.z});stats.prescribedFlow.speedMps=speed;flow.visible=flowArrow.visible=flowVisible&&speed>.015;stats.prescribedFlow.tracers=flow.visible?profile.flowCount:0;
    if(speed>.015&&flowVisible){const length=clamp(speed*.085,.20,2.5),scale=length/speed;for(let i=0;i<160;i++){let tailScale=scale;for(let axis=0;axis<3;axis++){const v=axis===0?windVector.x:axis===1?windVector.y:windVector.z,offset=i*3+axis;seeds[offset]=flowMin[axis]+((seeds[offset]-flowMin[axis]+v*delta)%flowRange[axis]+flowRange[axis])%flowRange[axis];if(v>0)tailScale=Math.min(tailScale,(seeds[offset]-flowMin[axis])/v);else if(v<0)tailScale=Math.min(tailScale,(flowMax[axis]-seeds[offset])/-v);}if(i<profile.flowCount)for(let axis=0;axis<3;axis++){const v=axis===0?windVector.x:axis===1?windVector.y:windVector.z;flowPositions[i*6+axis]=seeds[i*3+axis];flowPositions[i*6+3+axis]=seeds[i*3+axis]-v*tailScale;}}flowGeometry.attributes.position.needsUpdate=true;flowGeometry.setDrawRange(0,profile.flowCount*2);flowArrow.setDirection(windDirection.copy(windVector).multiplyScalar(1/speed));flowArrow.setLength(clamp(speed*.22+1.2,1.3,8),.7,.32);}
    // Aggregate animation uploads are limited to20 Hz; physical wind is still
    // evaluated by the simulation at its own fixed step.
    fanClock+=delta;fanPhase=(fanPhase+Math.min(speed*.18,10)*delta)%(Math.PI*2);
    if(speed>.015&&fanClock>=.05){fanClock%=.05;fanCenters.forEach(([x,y,z],i)=>{matrixObject.position.set(x,y,z+.065);matrixObject.rotation.set(0,0,fanPhase+(i%2)*.17);matrixObject.scale.set(1,1,1);matrixObject.updateMatrix();rotors.setMatrixAt(i,matrixObject.matrix);});rotors.instanceMatrix.needsUpdate=true;}
    updateFloor(telemetry);applyTarget(telemetry);
    if(wasFlowVisible!==flow.visible||wasTargetVisible!==targetGroup.visible)updateCost();
  }
  function setTargetPose(pose){manualPose=pose===undefined?undefined:pose?{position:{...pose.position},quaternion:{...pose.quaternion},enabled:pose.enabled}:null;applyTarget({});}
  function captureEnvironment(){
    if(environmentCaptured||disposed)return !!environmentTarget;
    environmentCaptured=true;
    if(!renderer?.isWebGLRenderer){stats.environmentCapture.status='unsupported renderer; external environment allowed';return false;}
    const previous={target:renderer.getRenderTarget(),face:renderer.getActiveCubeFace(),mip:renderer.getActiveMipmapLevel(),viewport:renderer.getViewport(new THREE.Vector4()),scissor:renderer.getScissor(new THREE.Vector4()),scissorTest:renderer.getScissorTest(),xr:renderer.xr.enabled,shadowAuto:renderer.shadowMap.autoUpdate,shadowNeeded:renderer.shadowMap.needsUpdate,toneMapping:renderer.toneMapping,autoClear:renderer.autoClear,background:scene.background,keyShadow:key.castShadow};
    const hidden=[...scene.children.filter(o=>o!==group),flow,flowArrow,targetGroup,targetGuide],visibility=hidden.map(o=>o.visible);let generator;
    try{hidden.forEach(o=>o.visible=false);key.castShadow=false;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=false;renderer.setScissorTest(false);group.updateMatrixWorld(true);generator=new THREE.PMREMGenerator(renderer);environmentTarget=generator.fromScene(scene,.02,.1,150,{size:128,position:new THREE.Vector3(0,2,0)});environmentTarget.texture.name='static indoor lab reflection — one capture at datum';scene.environment=environmentTarget.texture;stats.environmentCapture.status='captured';stats.environmentCapture.captures=1;return true;}
    catch(error){environmentTarget?.dispose();environmentTarget=null;stats.environmentCapture.status='capture unavailable; external environment allowed';stats.environmentCapture.reason=String(error?.message||error).slice(0,180);return false;}
    finally{generator?.dispose();hidden.forEach((o,i)=>o.visible=visibility[i]);key.castShadow=previous.keyShadow;scene.background=previous.background;renderer.xr.enabled=previous.xr;renderer.shadowMap.autoUpdate=previous.shadowAuto;renderer.shadowMap.needsUpdate=previous.shadowNeeded;renderer.toneMapping=previous.toneMapping;renderer.autoClear=previous.autoClear;renderer.setViewport(previous.viewport);renderer.setScissor(previous.scissor);renderer.setScissorTest(previous.scissorTest);renderer.setRenderTarget(previous.target,previous.face,previous.mip);key.shadow.needsUpdate=true;}
  }
  function dispose(){if(disposed)return;disposed=true;group.removeFromParent();group.traverse(o=>{if(o.isInstancedMesh)o.dispose();});if(scene.environment===environmentTarget?.texture)scene.environment=originalEnvironment;scene.background=originalBackground;scene.fog=originalFog;scene.environmentIntensity=originalEnvironmentIntensity;environmentTarget?.dispose();key.shadow.map?.dispose();key.shadow.mapPass?.dispose();for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();}
  setQuality('balanced');captureEnvironment();updateCost();
  const ready=load(()=>disposed).catch(error=>{
    stats.assetError=String(error.message).slice(0,200);
    return 'partial';
  }).then(asset=>{if(!disposed){stats.asset=asset;updateCost();}return stats.environmentCapture;});
  return {group,stats,ready,update,setQuality,wantsShadowUpdate,setTargetPose,setVehicleRoot(root){shadowVehicleRoot=root;shadowMotion.reset();},
    setFlowVisible(value){flowVisible=!!value;if(!flowVisible){flow.visible=flowArrow.visible=false;stats.prescribedFlow.tracers=0;updateCost();}},
    particleLighting:()=>({ambient,lights:particleLights}),exposureAt:()=>.90,
    resize(){},setDay(){},setContactAO(){},updateReflections(){},captureEnvironment,dispose,
  };
}
