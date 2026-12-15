import * as T from '../vendor/three.module.js';
import {CSM} from '../vendor/addons/csm/CSM.js';
import {createRouteMarkings} from '../route-markings.js';
import {createShadowMotionTracker,SHADOW_MOTION_POLICY} from '../shadow-motion.js';
import {createLocalProbeSun} from '../local-probe-sun.js';
import {injectReceiverPlaneShadows} from '../receiver-plane-shadows.js';
import {createCityPracticalLights,cityPracticalRoadHeight} from '../city-practical-lights.js';
import {CITY_WEATHER_PRESETS,CITY_BENCHMARK_ROUTE,SUN_DIRECTION} from '../visual-presets.js';
import {CITY_ROUTES,CITY_BUILDINGS} from '../city-data.js';
import {CITY_STREETS} from '../city-plan.js';
import {RENDER_PROFILES} from '../render-profiles.js';
import {cityMeshKit} from './mesh-kit.js';
import {printAtlas} from './print.js';
import {aggregateTexture,createSky,streetField} from './lighting.js';
import {horizonShadow} from './horizon-shadow.js';
import {cityMaterials,injectHarborLight} from './materials.js';
import {buildBuildings} from './architecture.js';
import {buildRoads,skywayLanes} from './streets.js';
import {buildDistricts} from './districts.js';
import {buildDestinations} from './destinations.js';
import {buildSkyline,createTrains} from './skyline.js';
import {createCoastMachinery} from './air-coast.js';
import {buildQuays,createFerries} from './waterfront.js';
import {createResidents} from './residents.js';
import {createPrecipitation} from './rain.js';
import {createReflections} from './reflections.js';
import {createTraffic} from './traffic.js';

// A fixed lighting study, independent of elapsed time, weather and road grip.
// Bearings run from +Z toward +X. The sun rakes the long northbound avenues.
const elevation=7.22*Math.PI/180,bearing=0.62*Math.PI/180;
const duskSun=Object.freeze([Math.cos(elevation)*Math.sin(bearing),Math.sin(elevation),Math.cos(elevation)*Math.cos(bearing)]);
const duskPreset=Object.freeze({...CITY_WEATHER_PRESETS['clear-day'],name:'海岸暮光',dusk:true,exposure:.91,
  environmentIntensity:.75,fog:0x73749b,fogDensity:.00117,
  sunColor:0xffa350,sunIntensity:4.07,ambientIntensity:.72,bloomStrength:.21,
  description:'低角度夕照、云底余晖和亮起的橱窗。路况和轮胎附着维持原设定。'});
function geometryPass(geometry,root) {
  const kit=cityMeshKit(),atlas=printAtlas();
  buildBuildings(kit,geometry,atlas);
  buildRoads(kit,geometry,atlas);
  buildDistricts(kit,geometry,atlas);
  buildDestinations(kit,geometry,atlas);
  buildSkyline(kit,atlas);buildQuays(kit,atlas);
  const missing=geometry.filter(g=>!kit.parts.has(g.id));
  if(missing.length)throw Error('Missing visible road or obstacle '+missing[0].id);
  const art=cityMaterials({grain:aggregateTexture(),field:streetField(kit),ink:atlas.texture,horizon:horizonShadow(geometry,SUN_DIRECTION)});
  const batches=kit.compile(root,art.materials);
  return {art,batches,anchors:kit.lights,emitters:kit.emitters.length,residentPlan:kit.residents};
}

export function createEnvironment(scene,renderer,geometry,camera) {
  const begin=performance.now();
  const {background,environment,environmentIntensity,fog}=scene;
  const root=new T.Group();root.name='Vesper / tidal research port';scene.add(root);
  const {art,batches,anchors,emitters,residentPlan}=geometryPass(geometry,root);
  const {shared}=art;
  // Tower boxes are upright. Allow 10 m above the highest physical roof.
  const highestRoof=geometry.reduce((top,g)=>Math.max(top,g.position[1]+.5*g.size[1]),0);
  const duskMargin=Math.ceil((highestRoof+10)/duskSun[1]);
  const dayShadow={map:shared.harborHorizon.value,shear:shared.harborShear.value};
  let duskShadow=null,dusk=false;
  const living=new T.Group();living.name='Harbor / district activity';root.add(living);
  const residents=createResidents(living,art.materials.panel,residentPlan);
  const trains=createTrains(T,root,art.materials.structure);
  const ferries=createFerries(living,art.materials,shared);
  const coast=createCoastMachinery(living,art.materials);
  const roadMarks=createRouteMarkings(root);
  const sky=createSky(scene,renderer,shared);
  const hemi=new T.HemisphereLight(0xc9dcee,0xc4a68c,.5);scene.add(hemi);
  const probeSun=createLocalProbeSun(scene,renderer);
  const lightingRoutes=[...CITY_ROUTES,...skywayLanes(geometry)];
  const surfaceHeight=p=>cityPracticalRoadHeight(p,CITY_STREETS,lightingRoutes);
  const practicals=createCityPracticalLights(scene,anchors,{surfaceHeight});
  const traffic=createTraffic(root,group=>{registerTree(group);revision++;},surfaceHeight);
  let trafficMoved=false;
  const precipitation=createPrecipitation(root,geometry,shared);
  const reflections=createReflections({scene,renderer,camera,shared,probeSun,groups:batches.groups,precipitation});
  const motion=createShadowMotionTracker(),originals=new Map();
  const particleAmbient=new T.Color();
  const budget=reflections.state;
  Object.assign(budget,{practicalLights:practicals.stats,shadowUpdates:0,motionShadowUpdates:0,shadowPolicy:SHADOW_MOTION_POLICY,probeSun:probeSun.stats});
  const stats={districts:3,buildings:CITY_BUILDINGS.length,routes:CITY_ROUTES.length,
    cityArt:'Vesper / Harbor',weatherPreset:'clear-day',preparedRoute:art.routeState,streetEmitters:emitters,
    precipitation:precipitation.stats,traffic:traffic.stats,residents:residents.stats,liveScene:batches.stats,vehicleLocalProbe:true,renderBudget:budget,lightingDiagnostics:{practicals:practicals.stats,probeSun:probeSun.stats},
    benchmarkRoute:{id:CITY_BENCHMARK_ROUTE.id,lengthMetres:CITY_BENCHMARK_ROUTE.lengthMetres}};
  let quality='balanced',weatherPreset='clear-day',presentation=CITY_WEATHER_PRESETS[weatherPreset];
  let csm=null,profile=null,vehicle=null,revision=0,lastShadow=-Infinity,configured='';
  let disposed=false,bodyLevel;
  scene.fog=new T.FogExp2(presentation.fog,presentation.fogDensity);
  function restoreShadowHook(m,base) {
    m.onBeforeCompile=base.hook;
    m.customProgramCacheKey=base.key;
    m.needsUpdate=true;
  }
  function retireShadows() {
    if(!csm)return;
    csm.remove();
    for(const l of csm.lights){l.shadow.map?.dispose();l.shadow.mapPass?.dispose();}
    csm.dispose();
    for(const [m,o] of originals){
      restoreShadowHook(m,o);m.dispose();
    }
    csm=null;
  }
  function register(m) {
    if(!m?.isMeshStandardMaterial||csm.shaders.has(m))return;
    if(!originals.has(m))originals.set(m,{hook:m.onBeforeCompile,key:m.customProgramCacheKey,id:m.customProgramCacheKey()});
    const base=originals.get(m);
    csm.setupMaterial(m);
    const bind=m.onBeforeCompile,day=!presentation.night;
    m.onBeforeCompile=function(shader,r){
      base.hook?.call(this,shader,r);bind.call(this,shader,r);
      injectHarborLight(shader,shared,day);
      if(day)probeSun.inject(shader);
      injectReceiverPlaneShadows(shader);
    };
    m.customProgramCacheKey=()=>base.id+'|harbor-light-'+(day?'day':'night')+'-'+csm.cascades;
    m.needsUpdate=true;
  }
  function registerTree(obj) {
    obj.traverse(o=>{
      if(o.isMesh)for(const m of Array.isArray(o.material)?o.material:[o.material])register(m);
    });
    probeSun.refreshCasters();
  }
  function calibrateShadows() {
    for(const light of csm.lights){
      const c=light.shadow.camera,pitch=(c.right-c.left)/light.shadow.mapSize.x;
      light.shadow.normalBias=T.MathUtils.clamp(pitch*.27,.004,.066);
      light.shadow.bias=-.000008*(845/c.far);light.shadow.radius=2.04;
    }
  }
  function configure() {
    const {night}=presentation,{shadowSize,shadowHz}=profile;
    const cascades=night?1:profile.shadowCascades;
    const key=[night,cascades,night?0:shadowSize,night?0:profile.shadowFar].join('/');
    if(key!==configured){
      retireShadows();
      csm=new CSM({camera,parent:scene,cascades,maxFar:profile.shadowFar,mode:'custom',
        customSplitsCallback:(n,near,far,splits)=>{
          if(n===1)splits.push(1);else if(n===2)splits.push(36/far,1);else splits.push(21/far,81/far,1);
        },
        shadowMapSize:shadowSize,lightDirection:new T.Vector3(...getSunDirection()).negate(),lightIntensity:presentation.sunIntensity,
        lightMargin:292,lightFar:845});
      csm.fade=true;csm.updateFrustums();
      registerTree(scene);configured=key;
    }
    // The light count and shader program stay identical between sunlight modes.
    // Change the actual projection, including off-camera casters and the local
    // cube's separate sun camera. A low sun needs much more depth headroom.
    csm.lightDirection.copy(shared.harborSun.value).negate();
    csm.lightMargin=dusk?duskMargin:292;
    csm.lightFar=csm.lightMargin+553;
    for(const light of csm.lights){
      light.color.set(presentation.sunColor);light.castShadow=!night;
      light.shadow.camera.far=csm.lightFar;
      light.shadow.camera.updateProjectionMatrix();
    }
    calibrateShadows();
    probeSun.setDirection(getSunDirection(),dusk?duskMargin:260);
    updateSky();
    practicals.configure(quality);practicals.setEnabled(night);
    traffic.releaseProbe();reflections.configure(profile,night);precipitation.configure(quality);
    shared.harborShadowDistance.value=profile.shadowFar;
    motion.reset();lastShadow=-Infinity;
    shared.harborOcclusion.value=quality!=='balanced'&&shared.harborAO.value?1:0;
    Object.assign(budget,{quality,shadowSize:night?0:shadowSize,shadowCascades:night?0:cascades,shadowHz,nightSunShadowMaps:0});
    stats.shadowCascades=budget.shadowCascades;
    revision++;
  }
  function setQuality(q,overrides={}) {
    if(!Object.hasOwn(RENDER_PROFILES,q))return false;
    const next={...RENDER_PROFILES[q],...overrides};
    if(profile&&q===quality&&Object.keys(next).every(key=>next[key]===profile[key]))return true;
    quality=q;profile=next;configure();return true;
  }
  function setPrecipitation(value) {
    if(!precipitation.setPrecipitation(value))return false;
    updateSky();
    return true;
  }
  function updateSky() {
    const active=precipitation.getPrecipitation();
    sky.rain.value=active?1:0;
    const density=presentation.fogDensity;
    shared.harborAir.value.set(density*(active?1.48:1),density*(presentation.night?.51:.47)*(active?1.16:1));
    for(const light of csm.lights)light.intensity=presentation.sunIntensity*(active?.55:1);
    updateFog();
  }
  function updateFog() {
    // Marine haze is densest near the ground. The smooth altitude response
    // keeps the two distant orbital terminals legible from a high viewpoint.
    const altitude=T.MathUtils.smoothstep(camera.position.y,25,260);
    const density=presentation.fogDensity*(1-(presentation.night?.49:.53)*altitude);
    scene.fog.density=density*(1+sky.rain.value*(.48-.32*altitude));
  }
  function getSunDirection() {return dusk?duskSun:SUN_DIRECTION;}
  function setDusk(value) {
    if(disposed||typeof value!=='boolean'||(value&&weatherPreset!=='clear-day'))return false;
    if(value===dusk)return true;
    dusk=value;applyPresentation();return true;
  }
  function setWeatherPreset(value) {
    if(disposed||!Object.hasOwn(CITY_WEATHER_PRESETS,value))return false;
    if(profile&&value===weatherPreset)return true;
    weatherPreset=value;dusk=false;applyPresentation();return true;
  }
  function applyPresentation() {
    presentation=dusk?duskPreset:CITY_WEATHER_PRESETS[weatherPreset];
    if(dusk&&!duskShadow){
      const coast=batches.groups.filter(g=>g.layer==='vista'&&g.object.material===art.materials.facade);
      duskShadow=horizonShadow(geometry,duskSun,2048,4096,coast.map(g=>g.object.geometry));
    }
    const shadow=dusk?duskShadow:dayShadow;
    shared.harborHorizon.value=shadow.map;shared.harborShear.value=shadow.shear;
    shared.harborDusk.value=dusk?1:0;shared.harborSun.value.fromArray(getSunDirection());
    const {night}=presentation;
    shared.harborWetness.value=presentation.wetness;shared.harborNight.value=night?1:0;
    scene.fog.color.set(presentation.fog);scene.fog.density=presentation.fogDensity;
    scene.background=new T.Color(presentation.fog);
    scene.environment=sky.environment(night,dusk);scene.environmentIntensity=presentation.environmentIntensity;
    hemi.color.set(night?0x99bcff:dusk?0xadc2ed:0xd2e3ff);
    hemi.groundColor.set(night?0x5e425a:dusk?0xc49b89:0xdeb89f);
    hemi.intensity=presentation.ambientIntensity;
    particleAmbient.set(night?0x46557c:dusk?0xe0a493:0xbad7ee);
    Object.assign(stats,{weatherPreset,dusk,sunDirection:getSunDirection(),wetReflections:night});
    if(profile)configure();
  }
  // A replaceable test article can have a different footprint and no
  // automotive lighting. Unregister its private materials before disposal
  // so successive workshop edits do not retain shader programs.
  function disposeArticle(obj) {
    if(vehicle===obj)setVehicleRoot(null);
    obj.traverse(o=>{
      if(!o.isMesh)return;
      for(const m of Array.isArray(o.material)?o.material:[o.material]){
        const base=originals.get(m);
        if(!base)continue;
        csm?.shaders.delete(m);
        restoreShadowHook(m,base);
        originals.delete(m);
      }
    });
    probeSun.refreshCasters();
  }
  function setVehicleRoot(next) {
    if(vehicle===next)return;
    vehicle=next;motion.reset();practicals.setVehicleRoot(next);traffic.releaseProbe();reflections.setVehicle(next);
    if(next&&csm)registerTree(next);
    if(!next)shared.harborBody.value.makeTranslation(0,10000,0);
  }
  let photoTime=null;
  function update(time,p,photoMode=false) {
    if(disposed)return;
    shared.harborTime.value=time%100000;
    updateFog();
    if(vehicle) {
      vehicle.updateWorldMatrix(true,false);
      if(vehicle.userData.testArticle)shared.harborBody.value.makeTranslation(0,10000,0);
      else shared.harborBody.value.copy(vehicle.matrixWorld).invert();
      if(vehicle.userData.geometryQuality!==bodyLevel){
        bodyLevel=vehicle.userData.geometryQuality;
        registerTree(vehicle);reflections.refreshVehicle();
      }
    }
    probeSun.beginFrame();
    trafficMoved=traffic.update(camera,quality,presentation.night,dusk,reflections.vehicleEnvironment);
    trains.update(time);ferries.update(time);coast.update(time);residents.update(time,camera,quality);
    batches.update(camera.position,quality,profile.shadowFar,dusk?duskMargin:325);
    photoTime=photoMode?time:null;
    practicals.update(time,camera.position,camera,photoMode);
    if(precipitation.mesh)precipitation.update(time,camera.position,practicals.stats.headlightSpots);
    budget.spotShadowMaps=practicals.stats.shadowMaps;
  }
  function wantsShadowUpdate(time,p,display={}) {
    for(let j=0;j<4;j++){
      const wheel=display.wheelStates?.[j];
      if(wheel?.position){const {x,y,z}=wheel.position;shared.harborTyres.value[j].set(x,y,z,.372);}
    }
    const sample=motion.sample(p,{...display,camera,shapeRevision:vehicle?.userData.shadowShapeRevision});
    const casterChanged=sample.casterChanged||trafficMoved;
    const sun=!presentation.night&&(sample.cameraChanged||casterChanged||time<lastShadow||time-lastShadow>=1/profile.shadowHz);
    const lamps=practicals.wantsShadowUpdate(time,{casterChanged});
    if(sun){camera.updateMatrixWorld(true);csm.update();lastShadow=time;}
    if(sun||lamps){
      budget.shadowUpdates++;
      if(sample.cameraChanged||casterChanged)budget.motionShadowUpdates++;
    }
    Object.assign(budget,{shadowMotion:sample,shadowUpdatedThisFrame:sun||lamps,shadowIdleHz:profile.shadowHz});
    return sun||lamps;
  }
  function resize() {
    csm.updateFrustums();calibrateShadows();lastShadow=-Infinity;
    renderer?.getDrawingBufferSize?.(shared.harborSize.value);
  }
  function setContactAO(t) {
    shared.harborAO.value=t;
    shared.harborOcclusion.value=t&&quality!=='balanced'?1:0;
  }
  function setRouteSurfaceDescription(value) {
    art.setRouteSurfaceDescription(value);
    roadMarks.setRouteSurfaceDescription(art.getRouteSurfaceDescription());
  }
  function dispose() {
    if(disposed)return;
    disposed=true;precipitation.dispose();retireShadows();reflections.dispose();practicals.dispose();probeSun.dispose();
    traffic.dispose();roadMarks.dispose();residents.dispose();ferries.dispose();coast.dispose();trains.dispose();sky.dispose();art.dispose();batches.dispose();
    duskShadow?.map.dispose();duskShadow=null;shared.harborHorizon.value=null;
    originals.clear();root.removeFromParent();hemi.removeFromParent();
    Object.assign(scene,{background,environment,environmentIntensity,fog});
  }
  setWeatherPreset('clear-day');setQuality('balanced');resize();
  stats.generationCpuMs=performance.now()-begin;
  return {
    root,ready:Promise.resolve(true),stats,setQuality,setWeatherPreset,setDay:v=>setWeatherPreset(v?'clear-day':'wet-night'),
    setTraffic:traffic.setTraffic,
    setDusk,getDusk:()=>dusk,getSunDirection,
    setPrecipitation,getPrecipitation:precipitation.getPrecipitation,rainExposure:precipitation.rainExposure,
    setVehicleRoot,disposeArticle,setContactAO,resize,update,wantsShadowUpdate,dispose,
    get preparationRevision(){return revision;},get weatherPreset(){return weatherPreset;},
    getPresentation:()=>({...presentation}),getBenchmarkRoute:()=>CITY_BENCHMARK_ROUTE,
    getPracticalLightAnchors:()=>structuredClone(anchors),setRouteSurfaceDescription,
    getRouteSurfaceDescription:art.getRouteSurfaceDescription,
    particleLighting:()=>({ambient:particleAmbient,lights:[]}),
    exposureAt(p,sunVisible) {
      const shade=sunVisible===false||(dusk&&p&&duskShadow?.offshoreShade(p));
      return presentation.exposure*(!presentation.night&&shade?1.25:1);
    },
    prepareReflections:reflections.prepare,renderRearView:reflections.renderRearView,
    updateReflections(time,p,exclude){reflections.update(time,p,exclude,photoTime);}
  };
}
