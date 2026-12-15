import * as T from './vendor/three.module.js';
import {OrbitControls} from './vendor/addons/controls/OrbitControls.js';
import {createEnvironment} from './harbor/scene.js';
import {RoadsterSim} from './physics.js';
import {RANGE} from './range-program.js';
import {surveyDeck} from './range-survey.js';
import {installStation} from './range-station.js';
import {createDeck,SURFACE} from './range-deck.js';
import {createFrameModel} from './frame-model.js';
import {createLandingGear} from './frame-skids.js';

const V=(...args)=>new T.Vector3(...args);
const location=p=>V(p.x,p.y+SURFACE,p.z+RANGE.originZ);

export function createScene(canvas,context,{wake,sun='day',quality='balanced'}){
  const geometry=new RoadsterSim().getWorldGeometry();
  if(!surveyDeck(geometry).clear)throw Error('The flight range conflicts with the city map.');
  const renderer=new T.WebGLRenderer({canvas,context});
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.outputColorSpace=T.SRGBColorSpace;
  Object.assign(renderer.shadowMap,{enabled:true,autoUpdate:false,type:T.PCFSoftShadowMap,needsUpdate:true});
  renderer.info.autoReset=false;
  const scene=new T.Scene(),deck=createDeck(),camera=new T.PerspectiveCamera(39,1,.056,2250);
  scene.add(deck.root);
  const station=installStation(scene);
  const controls=new OrbitControls(camera,canvas);
  controls.enableDamping=false;controls.enablePan=false;
  controls.zoomSpeed=.72;controls.rotateSpeed=.56;
  controls.minDistance=.96;controls.maxDistance=52;
  controls.minPolarAngle=.001;controls.maxPolarAngle=Math.PI*.56;
  camera.position.set(-4,3,RANGE.originZ-5);
  controls.target.set(0,1,RANGE.originZ);controls.update();
  const env=createEnvironment(scene,renderer,geometry,camera);
  const key=new T.DirectionalLight(0x99c4ff,.6);
  key.position.set(-12,12,-16);scene.add(key);
  let airframe=null,gear=null,spec='',lastPlan=null;
  let program,mode='follow',snap=true,zoom=1;
  let position,q,dead=false;
  let focusN=0;
  function resize(){
    const width=Math.max(1,canvas.clientWidth),height=Math.max(1,canvas.clientHeight);
    const aspect=width/height;
    const scale=Math.min(devicePixelRatio,quality==='balanced'?1.48:2,2048/width,1280/height);
    renderer.setSize(Math.floor(width*scale),Math.floor(height*scale),false);
    camera.aspect=aspect;camera.updateProjectionMatrix();
    env.resize();snap=true;wake();
  }
  function weather(light){
    sun=light;
    env.setWeatherPreset(light==='night'?'wet-night':'clear-day');
    env.setDusk(light==='dusk');
    key.intensity=light==='day'?.74:light==='night'?2.87:1.18;
    renderer.toneMappingExposure=env.getPresentation().exposure;
    renderer.shadowMap.needsUpdate=true;wake();
  }
  function tearDown(){
    if(!airframe)return;
    const group=airframe.group;
    group.removeFromParent();env.disposeArticle(group);
    gear.dispose();group.remove(gear.group);airframe.dispose();
    gear=airframe=null;
  }
  function mount(recipe,tracks,active){
    const key=JSON.stringify(recipe.design);
    const dimensions=[recipe.program.x,recipe.program.z,recipe.program.height,recipe.program.control].join(',');
    program=recipe.program;
    if(lastPlan!==dimensions){lastPlan=dimensions;snap=true;}
    if(key!==spec){
      tearDown();
      airframe=createFrameModel(recipe.design);gear=createLandingGear();
      const {group}=airframe;
      group.traverse(mesh=>{
        if(mesh.isMesh&&!mesh.userData.visualOnly&&!mesh.material.transparent)
          mesh.castShadow=mesh.receiveShadow=true;
      });
      group.add(gear.group);
      Object.assign(group.userData,{lampMode:'off',testArticle:true,shadowShapeRevision:0});
      scene.add(group);env.setVehicleRoot(group);
      const box=new T.Box3().setFromObject(group);
      zoom=Math.min(1.8,Math.max(1,box.getSize(V()).x/4.3));
      spec=key;snap=true;
    }
    deck.route(program,tracks,active);
    renderer.shadowMap.needsUpdate=true;wake();
  }
  function view(choice){
    mode=choice;snap=true;wake();
  }
  function frameCamera(){
    const scale=Math.max(1,1.54/camera.aspect);
    let target=position.clone(),offset=V(-3.98,1.11,-4.96).multiplyScalar(zoom*scale);
    if(mode==='deck'){
      target=location({x:program.x*.5,y:Math.max(.56,program.height*.32),z:program.z*.5});
      const extent=Math.hypot(program.x,program.z);
      const height=Math.max(6.8*zoom,program.height*1.4,extent*.77+3.5);
      offset=V(.0001,height*scale*1.81,-.023);
    }else if(mode==='gear'){
      const rel=V(-.66,-.68,-.92).applyQuaternion(q);
      target.add(rel);target.y=Math.max(target.y,.24);
      offset=V(-.56,.043,-1.62).multiplyScalar(Math.sqrt(scale));
    }else if(mode==='chase'){
      if(program.control==='manual'){
        offset=V(0,5.64,-8.24).multiplyScalar(zoom*Math.sqrt(scale));
        target.z+=2.1;target.y-=.23;
      }else{
        offset=V(0,2.16,-7.36).multiplyScalar(zoom*Math.sqrt(scale));
        target.y+=.12;
      }
    }
    if(snap){
      controls.target.copy(target);camera.position.copy(target).add(offset);
      camera.fov=mode==='gear'?33:39;
      if(mode==='deck')camera.fov=46;
      camera.updateProjectionMatrix();env.resize();snap=false;
    }else{
      camera.position.add(target.clone().sub(controls.target));controls.target.copy(target);
    }
    camera.position.y=Math.max(camera.position.y,.135);
    controls.update();camera.updateMatrixWorld(true);
  }
  function draw(frame,running=false){
    if(!airframe||dead)return;
    renderer.info.reset();
    position=location(frame.position);
    q=new T.Quaternion().copy(frame.quaternion);
    const obj=airframe.group;
    obj.position.copy(position);obj.quaternion.copy(q);
    const stroke=frame.legs.map(l=>Math.round(l.compressionM*1000)).join('/');
    if(stroke!==obj.userData.stroke){
      obj.userData.stroke=stroke;obj.userData.shadowShapeRevision++;
    }
    gear.update(frame.legs);airframe.update(frame);
    deck.update(frame,q);station.update(program.wind||0,frame.simTime);
    frameCamera();
    const time=frame.simTime;
    env.update(time,position,!running);
    if(env.wantsShadowUpdate(time,position,{quaternion:q}))renderer.shadowMap.needsUpdate=true;
    env.updateReflections(time,position,[deck.cues]);
    renderer.toneMappingExposure=env.exposureAt(position);
    renderer.render(scene,camera);focusN++;
  }
  const changed=()=>wake();
  controls.addEventListener('change',changed);
  function dispose(){
    if(dead)return;dead=true;
    controls.removeEventListener('change',changed);controls.dispose();
    tearDown();env.dispose();station.dispose();deck.dispose();renderer.dispose();
  }
  function setQuality(level){
    quality=level;env.setQuality(level);resize();wake();
  }
  function project(point){
    const v=location(point).project(camera);
    if(v.z<-1||v.z>1||Math.abs(v.x)>.99||Math.abs(v.y)>.99)return null;
    return {x:canvas.clientWidth*.5*(1+v.x),y:canvas.clientHeight*.5*(1-v.y)};
  }
  const inspect=()=>({webgl:true,mode,sun,quality,frames:focusN,
    calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,
    probes:env.stats.renderBudget.probeCaptures,memory:{...renderer.info.memory},
    camera:camera.position.toArray(),target:controls.target.toArray(),position:position?.toArray()});
  setQuality(quality);weather(sun);
  return {webgl:true,draw,project,view,mount,resize,dispose,weather,setQuality,inspect,
    paths(show){deck.cues.visible=show;wake();}};
}
