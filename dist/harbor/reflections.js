import * as T from '../vendor/three.module.js';
import {configureCubeProbeTarget} from '../cube-probe-target.js';
import {buildWetReflectionCamera} from '../wet-road-reflection.js';
import {CITY_COLLIDERS} from '../city-data.js';
import {LANDMARK_WATER_VOLUMES} from '../city-landmarks.js';

import {RENDER_PROFILES} from '../render-profiles.js';
const clipToTexel=new T.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);

// A horizontal mirror can represent the terrace and level bridge spans.
// Derive their outlines and top faces from the source boxes. Pitched ramps
// keep rough environmental reflections without borrowing a false plane.
const receivers=CITY_COLLIDERS.filter(g=>['urban-road','skyway','terrace'].includes(g.kind))
  .filter(g=>Math.abs(g.rotation[0])+Math.abs(g.rotation[2])<1e-6)
  .map(({kind,size:[w,h,d],position:[x,y,z],rotation:[,yaw]})=>({
    x,z,y:y+h/2,halfX:w/2,halfZ:d/2,cos:Math.cos(yaw),sin:Math.sin(yaw),solid:kind==='terrace'
  }));
export function mirrorPlane(p,wet,forward=null) {
  if(!p||![p.x,p.y,p.z].every(Number.isFinite))return null;
  let water=null,edge=Infinity;
  for(const r of LANDMARK_WATER_VOLUMES){
    const gap=Math.max(r.minX-p.x,p.x-r.maxX,r.minZ-p.z,p.z-r.maxZ);
    let margin=35;
    if(forward&&gap>0&&gap<42){
      // A pool behind the lens should not steal a wet road's mirror.
      const dx=T.MathUtils.clamp(p.x,r.minX,r.maxX)-p.x;
      const dz=T.MathUtils.clamp(p.z,r.minZ,r.maxZ)-p.z;
      const toward=(dx*forward.x+dz*forward.z)/Math.hypot(dx,dz);
      margin*=T.MathUtils.smoothstep(toward,-.42,.63);
    }
    const distance=gap-margin;
    if(distance<edge){water=distance<=0?r:null;edge=distance;}
  }
  // A raised lens looks across the 80 m coastal apron before it reaches
  // the water. Use that line of sight to choose our single mirror plane.
  // A street-level camera behind the 4 m parapet keeps the wet road.
  const lead=forward?T.MathUtils.clamp((p.y-5)*6.,0,116):0;
  const sight=lead?Math.max(Math.abs(p.x+lead*forward.x),Math.abs(p.z+lead*forward.z)):0;
  const reach=Math.max(Math.abs(p.x),Math.abs(p.z));
  const coast=654-Math.max(reach,sight);
  if(coast<edge){
    water=coast<=0?{id:'outer-harbor',surfaceY:-5}:null;
    // A camera swing sweeps the projected boundary faster than a crossing.
    edge=coast*(sight>reach?6/16:1);
  }
  if(!water&&!wet)return null;
  let y=water?.surfaceY??0;
  if(!water)for(const r of receivers){
    if(!r.solid&&p.y<r.y)continue;
    const dx=p.x-r.x,dz=p.z-r.z;
    const dist=Math.max(Math.abs(dx*r.cos-dz*r.sin)-r.halfX,Math.abs(dx*r.sin+dz*r.cos)-r.halfZ);
    if(dist<=0)y=Math.max(y,r.y);
    edge=Math.min(Math.abs(edge),Math.abs(dist)*1.82);
  }
  const height=p.y-y;
  const outer=water?.id==='outer-harbor',last=outer?94:57;
  if(height<.14||height>=last)return null;
  const fade=1-T.MathUtils.smoothstep(height,outer?43:32,last);
  return {y,weight:T.MathUtils.smoothstep(Math.abs(edge),0,6)*T.MathUtils.smoothstep(height,.14,.4)*fade,water:water?.id??null};
}

export function createReflections({scene,renderer,camera,shared,probeSun,groups,precipitation}) {
  let cube=null,profile=RENDER_PROFILES.balanced,vehicle=null,night=false,mirror=null,face=-1;
  let lastStart=-Infinity,lastCapture=-Infinity,lastPlane=null;
  const origin=new T.Vector3(Infinity,0,0),mirrorCamera=new T.PerspectiveCamera();
  const paint=new Map(),lastEye=new T.Vector3(Infinity,0,0),lastOrientation=new T.Quaternion();
  let lastFov=0,captured=false,needsFirstLookup=true,probeReceiver=null;
  function onPreparedWetRoute(p) {
    for(let j=0;j<shared.routeCount.value;j++){
      if(shared.routeValues.value[j].x<=.02)continue;
      const b=shared.routeBounds.value[j],padding=58;
      if(p.x>=b.x-padding&&p.x<=b.y+padding&&p.z>=b.z-padding&&p.z<=b.w+padding)return true;
    }
    return false;
  }
  function bindPaint(m,base){
    const texture=cube?.target?.texture;
    if(!captured||!texture)return;
    if(m.envMap!==texture){m.envMap=texture;m.needsUpdate=true;}
    m.envMapIntensity=base.envMapIntensity*(night?1.49:1.43);
  }
  function refreshVehicle() {
    vehicle?.traverse(obj=>{
      if(!obj.isMesh)return;
      for(const m of Array.isArray(obj.material)?obj.material:[obj.material]){
        if(!m?.isMeshStandardMaterial||paint.has(m))continue;
        probeReceiver??=obj;
        const base={envMap:m.envMap,envMapIntensity:m.envMapIntensity};
        paint.set(m,base);bindPaint(m,base);
      }
    });
  }
  const state={probeFacesPerFrame:0,probeFacesRendered:0,probeCaptures:0,probePendingFace:-1,
    wetRoadReflection:{enabled:false,passesThisFrame:0,passes:0,width:0,height:0,maximumHz:0,plane:null}};
  function setVehicle(root) {
    if(root===vehicle)return;
    for(const [m,{envMap,envMapIntensity}] of paint) {
      m.envMap=envMap;m.envMapIntensity=envMapIntensity;m.needsUpdate=true;
    }
    paint.clear();vehicle=root;probeReceiver=null;
    captured=false;refreshVehicle();
    lastStart=-Infinity;face=-1;
  }
  function configure(next,dark) {
    const root=vehicle;
    setVehicle(null);
    profile=next;night=dark;
    const old=cube?.target;
    cube=configureCubeProbeTarget(scene,cube,profile.probeSize,profile.probeFar);
    if(old!==cube.target){old?.texture.dispose();needsFirstLookup=true;}
    probeSun.configure(night?0:profile.probeShadowSize);
    setVehicle(root);
    const {reflectionWidth:width,reflectionHeight:height,reflectionHz:maximumHz}=profile;
    if(!mirror)mirror=new T.WebGLRenderTarget(width,height,{type:T.HalfFloatType,depthBuffer:true,stencilBuffer:false});
    else mirror.setSize(width,height);
    mirror.texture.name='Harbor / planar radiance';
    shared.harborReflectionTexel.value.set(1/width,1/height);
    shared.harborMirror.value=null;shared.harborMirrorWeight.value=0;
    Object.assign(state.wetRoadReflection,{enabled:false,width,height,maximumHz,plane:null});
    Object.assign(state,{probeSize:profile.probeSize,probeFar:profile.probeFar,probePendingFace:-1});
    lastStart=-Infinity;lastCapture=-Infinity;lastPlane=null;
  }
  // No city pass may change the caller's logical viewport, occlusion state or
  // texture bindings, including on program failures or interrupted captures.
  function capture(target,side,exclude,draw,{renderShadows=false,reduceDetail=!renderShadows}={}) {
    const prior=renderer.getRenderTarget(),active=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
    const viewport=renderer.getViewport(new T.Vector4()),scissor=renderer.getScissor(new T.Vector4()),test=renderer.getScissorTest();
    const xr=renderer.xr.enabled,shadow=renderer.shadowMap.needsUpdate,auto=renderer.shadowMap.autoUpdate;
    const occlusion=shared.harborOcclusion.value;
    const hidden=[];
    let sent=false;
    try {
      const rain=precipitation?.mesh;
      if(rain?.visible){hidden.push(rain);rain.visible=false;}
      for(const item of exclude)if(item?.visible){hidden.push(item);item.visible=false;}
      if(reduceDetail)for(const {object,layer} of groups){
        if(object.visible&&(layer==='detail'||layer==='leaves')){hidden.push(object);object.visible=false;}
      }
      renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=shadow&&renderShadows;
      shared.harborOcclusion.value=0;renderer.xr.enabled=false;
      renderer.setScissorTest(false);renderer.setRenderTarget(target,side,0);renderer.clear();
      draw();sent=true;
    } finally {
      if(!sent||!renderShadows)renderer.shadowMap.needsUpdate=shadow;
      renderer.shadowMap.autoUpdate=auto;renderer.xr.enabled=xr;shared.harborOcclusion.value=occlusion;
      renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(test);
      renderer.setRenderTarget(prior,active,mip);
      for(const item of hidden)item.visible=true;
    }
  }
  const sightline=new T.Vector3();
  function planar(time,exclude,locked=false) {
    const stats=state.wetRoadReflection;
    const p=camera.position;
    const facing=camera.getWorldDirection(sightline);
    const plane=mirrorPlane(p,night||onPreparedWetRoute(p),facing);
    stats.enabled=!!plane;stats.passesThisFrame=0;
    if(!plane){shared.harborMirrorWeight.value=0;lastPlane=null;stats.plane=null;return;}
    shared.harborMirrorWeight.value=plane.weight;
    const jumped=lastEye.distanceToSquared(camera.position)>81||
      Math.abs(lastOrientation.dot(camera.quaternion))<.982||Math.abs(lastFov-camera.fov)>4;
    if(!jumped&&lastPlane===plane.y&&(locked||(time>=lastCapture&&time-lastCapture<1/stats.maximumHz)))return;
    const bounded=buildWetReflectionCamera(camera,mirrorCamera,{planeY:plane.y+.012,far:552,clipBias:.0002});
    if(!bounded){shared.harborMirrorWeight.value=0;return;}
    // The reflected lens copied the driver's layer mask. Reflect the world
    // only, like the cube probe, never the digital display inside the cabin.
    mirrorCamera.layers.set(0);
    const before=performance.now();
    // The ground shader samples this pass. Unbind the sampler even when the
    // fragment's mirror branch would be disabled to avoid a WebGL feedback loop.
    shared.harborMirror.value=null;shared.harborMirrorWeight.value=0;lastPlane=null;
    capture(mirror,0,exclude.filter(o=>o!==vehicle),()=>renderer.render(scene,mirrorCamera),{renderShadows:true});
    shared.harborReflectionTransform.value.copy(clipToTexel).multiply(bounded.baseProjection).multiply(mirrorCamera.matrixWorldInverse);
    shared.harborMirror.value=mirror.texture;
    shared.harborMirrorHeight.value=plane.y;
    shared.harborMirrorWeight.value=plane.weight;
    lastEye.copy(camera.position);lastOrientation.copy(camera.quaternion);lastFov=camera.fov;
    lastPlane=plane.y;lastCapture=time;
    stats.passes++;stats.passesThisFrame=1;stats.plane=plane;stats.lastCpuMs=performance.now()-before;
  }
  function nextFace(time,p,exclude) {
    if(!cube?.target||!vehicle)return;
    const eye=cube.camera,rt=cube.target;
    if(face<0){
      const age=time-lastStart;
      if(age>=0&&(age<profile.probeInterval||(origin.distanceToSquared(p)<profile.probeDistance**2&&age<profile.probeMaxAge)))return;
      face=0;
      origin.set(p.x,p.y+.54,p.z);
      eye.position.copy(origin);eye.updateMatrixWorld(true);
    }
    if(eye.coordinateSystem!==renderer.coordinateSystem){eye.coordinateSystem=renderer.coordinateSystem;eye.updateCoordinateSystem();}
    const before=performance.now(),weight=shared.harborMirrorWeight.value;
    try {
      rt.texture.generateMipmaps=face===5;
      shared.harborMirrorWeight.value=0;
      capture(rt,face,[vehicle,...exclude],()=>{
        if(!night&&face===0)probeSun.render(origin,profile.probeFar);
        probeSun.setActive(!night);
        renderer.render(scene,eye.children[face]);
      });
      state.probeFacesPerFrame++;state.probeFacesRendered++;
      if(++face===6){
        if(!needsFirstLookup)rt.texture.needsPMREMUpdate=true;
        lastStart=time;face=-1;captured=true;
        for(const [m,base] of paint)bindPaint(m,base);
        // Three r180 registers the filtered cube's dispose handler only on
        // its initial, version-zero lookup. Prime one existing paint receiver
        // even when the camera currently looks away from the vehicle.
        if(needsFirstLookup&&probeReceiver){
          renderer.compile?.(probeReceiver,camera,scene);
          needsFirstLookup=false;
        }
        state.probeCaptures++;
      }
    } finally {
      shared.harborMirrorWeight.value=weight;probeSun.setActive(false);
      rt.texture.generateMipmaps=true;state.probePendingFace=face;state.lastProbeCpuMs=performance.now()-before;
    }
  }
  // A shot can move the lens and change its projection while scene time
  // stands still. Throttle live framing normally, then converge a fresh
  // six-face probe and its reflection within the ten settled photo frames.
  const shotView=new T.Matrix4(),shotLens=new T.Matrix4();
  let lastPhoto=null,framing=false;
  function update(time,p,exclude=[],photoTime=null) {
    state.probeFacesPerFrame=0;
    const still=photoTime!==null;
    const moved=still&&(!shotView.equals(camera.matrixWorld)||!shotLens.equals(camera.projectionMatrix));
    if(moved||photoTime!==lastPhoto){
      if(still){shotView.copy(camera.matrixWorld);shotLens.copy(camera.projectionMatrix);}
      if(photoTime!==lastPhoto)lastPlane=null;
      lastPhoto=photoTime;face=-1;lastStart=-Infinity;state.probePendingFace=-1;
    }
    if(framing&&!moved)lastPlane=null;
    planar(time,exclude,still&&!moved);
    framing=moved&&!state.wetRoadReflection.passesThisFrame;
    if(!moved){
      nextFace(still?photoTime:time,p,exclude);
      if(still&&state.probeFacesPerFrame&&face<0)lastPlane=null;
    }
    state.planarReflectionPasses=state.wetRoadReflection.passesThisFrame;
  }
  // The rear sensor sees the live city, including traffic and the canopy.
  // Reuse the most recent vehicle-local sun map. The main view's planar
  // reflection and screen-space occlusion cannot be projected into this eye.
  function renderRearView(eye,target,exclude=[]) {
    const weight=shared.harborMirrorWeight.value,active=!!probeSun.uniforms?.probeSunActive?.value;
    try {
      shared.harborMirrorWeight.value=0;
      probeSun.setActive(captured&&!night);
      capture(target,0,[vehicle,...exclude],()=>renderer.render(scene,eye),{reduceDetail:false});
    } finally {
      shared.harborMirrorWeight.value=weight;
      probeSun.setActive(active);
    }
  }
  // A material outside the opening view can still trigger a blocking first
  // draw on ANGLE even after compile(). In particular the first trees ahead
  // of Weave Street enter the camera at different distances in each preset.
  // Submit one small batch per shared material under the real light setup.
  function prepareBatches(exclude) {
    if(!renderer?.isWebGLRenderer)return;
    const tiny=new T.WebGLRenderTarget(8,8,{type:T.HalfFloatType});
    const samples=new Map(),previous=[];
    try {
      for(const batch of groups){
        const {object,count}=batch;
        previous.push([object,object.visible,object.frustumCulled]);
        object.visible=false;
        const candidate=samples.get(object.material);
        if(!candidate||count<candidate.count)samples.set(object.material,batch);
      }
      for(const {object} of samples.values()){
        object.visible=true;object.frustumCulled=false;
      }
      capture(tiny,0,[vehicle,...exclude],()=>renderer.render(scene,camera),{reduceDetail:false});
    } finally {
      for(const [object,visible,culled] of previous){object.visible=visible;object.frustumCulled=culled;}
      tiny.dispose();
    }
  }
  async function prepare(time,p,exclude=[]) {
    prepareBatches(exclude);
    face=-1;lastStart=-Infinity;
    for(let i=0;i<6;i++) {
      update(time,p,exclude);
      if(typeof requestAnimationFrame==='function')await new Promise(resolve=>requestAnimationFrame(resolve));
    }
  }
  return {state,configure,setVehicle,refreshVehicle,update,prepare,renderRearView,
    // Standard materials resolve this to the same filtered PMREM as the
    // player paint. Consumers must not sample the raw, active cube target.
    get vehicleEnvironment(){return captured&&probeReceiver?cube?.target?.texture:null;},
    dispose(){
      setVehicle(null);
      cube?.target?.dispose();cube?.target?.texture.dispose();cube?.camera?.removeFromParent();
      mirror?.dispose();shared.harborMirror.value=null;
    }};
}
