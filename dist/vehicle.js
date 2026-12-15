// The presentation is a read-only consumer of vehicle-frame telemetry.
// No mesh, interpolation, steering display or workshop action changes a force.
import * as T from './vendor/three.module.js';
import {vehicleBrakeSignal} from './vehicle-light-state.js';
import {reverseSurvey} from './rear-view-geometry.js';
import {vehicleProjectedPixels,chooseVehicleGeometryProfile} from './visual-presets.js';
import {node,clamp} from './automotive-mesh.js';
import {makeBody} from './roadster-body.js';
import {createFinish} from './roadster-finish.js';
import {ORIGINAL,normalizeLivery} from './roadster-style.js';
import {makeCabin} from './roadster-cabin.js';
import {makeWheels,TYRE} from './roadster-wheels.js';
import {makeSuspension} from './roadster-suspension.js';
import {makeMechanics} from './roadster-mechanics.js';
import {createGlassRain} from './roadster-rain.js';

export {VEHICLE_DRIVER_VIEW,VEHICLE_STEERING_PRESENTATION} from './roadster-cabin.js';
export const VEHICLE_GEOMETRY=Object.freeze({
  model:'Flight Lab 02 · original experimental roadster',
  wheelTrackHalf:.89,wheelbaseHalf:1.42,tyreRadius:TYRE.radius,
  frontTyreWidth:2*TYRE.halfWidth,rearTyreWidth:2*TYRE.halfWidth,suspensionMountY:.06,
  suspensionMinimum:.24,suspensionMaximum:.41,maxSteer:.49,
  basis:'Metres in the vehicle frame. +X left, +Y up, +Z forward.',
  scope:'Fixed physical hard points, independently authored exterior, illustrative hidden equipment.'
});
const qualityIndex={balanced:0,high:1,ultra:2};

function buildProfile(m,level){
  const root=node(null,'Roadster / '+level);
  const body=makeBody(root,m,level),wheels=makeWheels(root,m,level);
  const chassis=makeMechanics(root,m,level),cabin=makeCabin(root,m,level);
  const suspensions=wheels.map(w=>makeSuspension(root,w,m,level));
  return {root,body,wheels,chassis,cabin,suspensions,level};
}

export function createRoadster({quality:initialQuality='high',inspection=false,displayConfiguration='experimental'}={}){
  const group=node(null,'Roadster Flight Lab · 02');
  const materials=createFinish(),profiles=new Map();
  let active,quality,geometryQuality,projectedPixels=null,last={},brake=false;
  let rain,exposure=0,artist,finishRevision=0;
  let cutaway=false,assemblyOnly=false,seatReference=false,interior=false,display='experimental',lamps='low-beam';
  const viewPoint=new T.Vector3();
  group.userData.shadowShapeRevision=0;
  group.userData.displayOnly=inspection;
  group.userData.interiorView=false;

  function visibility(){
    const {body,cabin,level,suspensions,chassis}=active;
    body.visible=!cutaway;
    chassis.structure.frame.visible=cutaway;
    chassis.chamber.roof.visible=!cutaway;
    chassis.chamber.root.visible=!assemblyOnly;
    for(const link of suspensions)link.group.visible=cutaway||inspection||level>1;
    cabin.root.visible=(!assemblyOnly||seatReference)&&(inspection||level>0||cutaway||interior);
    cabin.configuration(display,seatReference);
    // Darkened glass still shields the simplified cabin on distant LODs.
    materials.glass.opacity=interior ? .18 : cabin.root.visible ? .835 : .96;
    group.userData.cutaway=cutaway;group.userData.assemblyOnly=assemblyOnly;
    group.userData.seatReference=seatReference;
  }

  function setProfile(name){
    if(geometryQuality===name)return name;
    if(!profiles.has(name)){
      const profile=buildProfile(materials,qualityIndex[name]);
      profiles.set(name,profile);artist?.include(profile);
    }
    const previous=active;
    if(previous)group.remove(previous.root);
    active=profiles.get(name);group.add(active.root);
    if(rain)active.body.add(rain.root);
    geometryQuality=name;group.userData.geometryQuality=name;
    if(previous)active.chassis.propulsion.fans.forEach((f,i)=>{
      f.rotation.z=previous.chassis.propulsion.fans[i].rotation.z;
    });
    visibility();
    group.userData.shadowShapeRevision++;
    update(last,0);
    return name;
  }
  function setQuality(name){
    quality=Object.hasOwn(qualityIndex,name)?name:'high';group.userData.quality=quality;
    return setProfile(quality);
  }
  function setViewBudget(camera,height,{inspection:inspect=false}={}){
    if(!camera?.isPerspectiveCamera||!Number.isFinite(height))return geometryQuality;
    group.getWorldPosition(viewPoint);viewPoint.applyMatrix4(camera.matrixWorldInverse);
    projectedPixels=viewPoint.z>=0?0:vehicleProjectedPixels({distance:-viewPoint.z,fov:camera.fov,height});
    group.userData.projectedPixels=projectedPixels;
    return setProfile(interior||cutaway?quality:chooseVehicleGeometryProfile(quality,projectedPixels,{inspection:inspect,previous:geometryQuality}));
  }
  function setCutaway(value){
    value=!!value;
    if(value===cutaway)return;
    cutaway=value;if(!cutaway){assemblyOnly=false;seatReference=false;}
    group.userData.shadowShapeRevision++;
    if(cutaway)setProfile(quality);
    visibility();update(last,0);
  }
  function setAssemblyView(value,{seats=false}={}){
    if(value&&!inspection)throw Error('Mount inspection is limited to the workshop.');
    const reference=!!value&&seats;
    if(assemblyOnly===!!value&&seatReference===reference)return;
    if(value)setCutaway(true);
    assemblyOnly=!!value;seatReference=reference;visibility();update(last,0);
    group.userData.shadowShapeRevision++;
  }
  function setInteriorView(value){
    if(interior===!!value)return interior;
    interior=!!value;group.userData.interiorView=interior;
    if(interior)setProfile(quality);
    visibility();rain?.interior(interior);active.cabin.display?.update(last,true,brake);
    return interior;
  }
  function setDisplayConfiguration(value){
    if(!['experimental','two-seat'].includes(value))throw RangeError('Unknown cabin.');
    if(value!=='experimental'&&!inspection)throw Error('Two-seat layout is for display only.');
    display=value;group.userData.displayConfiguration=value;
    visibility();return value;
  }
  function setColor(value){
    if(artist)artist.setColor(value);
    else materials.paint.color.set(value);
  }
  async function setLivery(value){
    const revision=++finishRevision,next=normalizeLivery(value);
    if(next===ORIGINAL){artist?.dispose();artist=null;return;}
    if(!artist){
      const {createLivery}=await import('./roadster-livery.js');
      if(revision!==finishRevision||!active)return;
      artist=createLivery(materials,profiles,inspection);
    }
    try{artist.apply(next);}
    catch(error){artist.dispose();artist=null;throw error;}
  }
  function tailSignal(){
    materials.tailLight.emissiveIntensity=brake?2.4:lamps==='off'?0:1.04;
  }
  function setLampMode(value){
    if(!['off','drl','low-beam'].includes(value))throw RangeError('Unknown lamps.');
    lamps=value;group.userData.lampMode=value;
    materials.whiteLight.emissiveIntensity=value==='off'?0:value==='drl'?2.15:3.1;
    materials.emitter.emissiveIntensity=value==='low-beam'?3.6:0;
    materials.amber.emissiveIntensity=value==='off'?0:.49;
    tailSignal();return value;
  }

  function setRainExposure(value){
    exposure=!inspection&&Number.isFinite(value)?clamp(value):0;
    if(exposure>0&&!rain){
      rain=createGlassRain(materials);rain.interior(interior);active.body.add(rain.root);
    }
    return exposure;
  }
  function resetRain(){exposure=0;rain?.reset();}
  function update(t={},dt=1/60){
    last=t;
    const {wheels,cabin,suspensions,chassis}=active;
    const state=t.wheelStates??t.wheels;
    let changed=false;
    for(let i=0;i<4;i++){
      const w=wheels[i],s=state?.[i];
      if(!s)continue;
      const p=w.assembly.position;
      const x=s.position?.x??p.x,z=s.position?.z??p.z;
      const y=s.position?.y??(Number.isFinite(s.suspensionLength) ? VEHICLE_GEOMETRY.suspensionMountY-s.suspensionLength : p.y);
      const turn=s.steer??0,angle=s.rotation??0;
      if(Math.abs(p.y-y)+Math.abs(p.x-x)+Math.abs(p.z-z)+Math.abs(w.assembly.rotation.y-turn)+Math.abs(w.spin.rotation.x-angle)>.00001)changed=true;
      p.set(x,y,z);w.assembly.rotation.y=turn;w.spin.rotation.x=angle;
      if(suspensions[i].group.visible)suspensions[i].update();
    }
    const next=vehicleBrakeSignal(t,brake);
    cabin.update(t,interior,inspection,next);
    rain?.update(t,dt,exposure);
    if(chassis.update(t,clamp(Number.isFinite(dt)?dt:0,0,.1))||changed)group.userData.shadowShapeRevision++;
    if(!group.userData.brakeSignal||next!==brake){
      brake=next;tailSignal();
      group.userData.brakeSignal={active:brake,source:'Service brake or measured regenerative deceleration',presentationOnly:true};
    }
  }

  function getRenderCost(){
    const cost={quality,geometryQuality,projectedPixels,drawables:0,meshes:0,vertices:0,triangles:0,shadowMeshes:0};
    group.traverseVisible(o=>{
      if(!o.isMesh)return;
      const n=o.geometry.attributes.position.count,instances=o.geometry.instanceCount??1;
      cost.vertices+=n*instances;
      cost.drawables++;cost.meshes++;cost.triangles+=instances*(o.geometry.index?.count??n)/3;
      if(o.castShadow)cost.shadowMeshes++;
    });
    return cost;
  }
  function dispose(){
    finishRevision++;artist?.dispose();artist=null;
    rain?.dispose();rain=null;
    const geos=new Set(),mats=new Set(Object.values(materials)),maps=new Set();
    for(const {root} of profiles.values())root.traverse(o=>{
      if(o.isMesh){geos.add(o.geometry);mats.add(o.material);}
    });
    for(const material of mats){
      // Environment probes and shadow targets belong to the studio or city.
      if(material.map?.isTexture)maps.add(material.map);
      if(material.normalMap?.isTexture)maps.add(material.normalMap);
      material.dispose();
    }
    for(const g of geos)g.dispose();for(const map of maps)map.dispose();
    profiles.clear();group.clear();active=null;last={};
  }

  setQuality(initialQuality);setDisplayConfiguration(displayConfiguration);setLampMode('low-beam');
  return {group,materials,setQuality,setViewBudget,setCutaway,setAssemblyView,setInteriorView,setDisplayConfiguration,setColor,setLivery,setLampMode,
    update,getRenderCost,dispose,setRainExposure,resetRain,
    get colour(){return artist?.colour??'#'+materials.paint.color.getHexString();},
    get livery(){return artist?.style;},
    get reverseSample(){return reverseSurvey(last);},
    get instruments(){return active?.cabin.display?.sample??null;},
    get rainState(){return rain?{exposure,...rain.snapshot()}:null;},
    get lampMode(){return lamps;},get displayConfiguration(){return display;},
    get quality(){return quality;},get interiorView(){return interior;},
    get wheels(){return active.wheels;},get suspensions(){return active.suspensions;},
    get wing(){return active.chassis.foil.wing;},get chamber(){return active.chassis.chamber;},
    get propulsion(){return active.chassis.propulsion;},get cockpitSteering(){return [active.cabin.yoke];}
  };
}
