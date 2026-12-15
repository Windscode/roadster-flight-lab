// Vesper 2.0. The optical presentation does not change the solver's grip map.
const sun=[.475,.496,.727];
export const SUN_DIRECTION=Object.freeze(sun.map(v=>v/Math.hypot(...sun)));
export const CITY_WEATHER_PRESETS=Object.freeze({
  'clear-day':Object.freeze({id:'clear-day',name:'晴天',night:false,wetness:0,exposure:.87,
    backgroundIntensity:1,environmentIntensity:.72,fog:0xacc5d9,fogDensity:.00118,
    sunIntensity:4.16,sunColor:0xffdfb4,ambientIntensity:.66,bloomStrength:.18,
    description:'程序化海湾天空、暖色日光与实时阴影，街区遮蔽按建筑和设施布置估计。'}),
  'wet-night':Object.freeze({id:'wet-night',name:'湿夜',night:true,wetness:1,exposure:1.02,
    backgroundIntensity:1,environmentIntensity:.65,fog:0x394873,fogDensity:.00139,
    sunIntensity:0,sunColor:0xbfcfff,ambientIntensity:.56,bloomStrength:.26,
    description:'夜间灯箱、近场投射灯与平面反射。单独切换观赏天气会改变光照和材质，保留当前轮胎附着设定。'})
});
const routePoints=[[-200,0,-400],[-200,0,-320],[-200,0,-262],[-200,0,-225],[-200,0,-132.5],
  [-120,0,-132.5],[0,0,-132.5],[100,0,-132.5],[100,0,-265],[100,0,-400],[0,0,-400],[-110,0,-400],[-200,0,-400]];
const routeLength=routePoints.slice(1).reduce((s,b,i)=>s+Math.hypot(...b.map((v,k)=>v-routePoints[i][k])),0);
export const CITY_BENCHMARK_ROUTE=Object.freeze({
  id:'weave-canal-loop-38',name:'织桥 · 南岸环线',version:1,points:routePoints,
  presentationRevision:'2.0 / Harbor. Procedural atmosphere, storey-aware interiors, bounded vehicle and street reflections',
  lengthMetres:routeLength,speedKmh:30,estimatedDurationS:routeLength/(30/3.6),
  suggestedDurationS:[136,180],spawn:{position:{x:-200,y:.74,z:-390},heading:0},
  streetIds:['weave-main','crosstown-link','foundry-main','canal-link'],
  instructions:['沿织桥街向前，经过交换厅和高架桥下。','在中央横街左转，前往机造大道。','在机造大道左转，再左转驶入南岸联络大道，回到织桥入口。'],
  cameras:[
    {id:'weave-entry',name:'01 / 织桥入口',position:[-202.6,2.15,-393],target:[-198.5,4.0,-324],fov:48},
    {id:'exchange',name:'02 / 交换厅',position:[-202.4,2.05,-296],target:[-198.0,4.4,-254],fov:48},
    {id:'viaduct',name:'03 / 高架桥下',position:[-201.2,2.2,-244],target:[-198.3,4.2,-200],fov:48},
    {id:'junction',name:'04 / 横街路口',position:[-201.8,2.0,-146],target:[-176.0,4.0,-128.5],fov:48},
    {id:'canal',name:'05 / 南岸归途',position:[-138,2.1,-398],target:[-204,5.0,-402],fov:48},
    {id:'crosstown',name:'06 / 横街衔接',position:[-78,2.05,-135],target:[96,5.0,-129],fov:48},
    {id:'foundry-south',name:'07 / 机造大道南段',position:[102.5,2.1,-286],target:[99,5.0,-390],fov:48}
  ],
  limits:'按 30 km/h 并在路口减速估算，全程约 2–3 分钟。基准路线提供驾驶导航和实机取景点。'
});

export const CITY_VISUAL_CAPTURE_PROTOCOL=Object.freeze({
  schema:'roadster.visual-comparison',version:4,baselineCommit:'4028dc8f579184637baf224d9b8a1428c2496457',baselineModelVersion:'1.4.0',
  referenceResolution:[1280,720],pixelRatio:1,weather:['clear-day','wet-night'],quality:['balanced','high','ultra'],
  cameraIds:['weave-entry','exchange','viaduct','junction','canal'],
  addedViewIds:['crosstown','foundry-south'],routeId:CITY_BENCHMARK_ROUTE.id,
  baselineScope:'1.4.0 release cameras and preserved street network. Upper floors, collision volumes and flight paths have changed. Compare matched viewports, quality, pose and weather. Distinguish active driving from paused inspection.',
  stillConditions:'Same camera position/target, 48 degree vertical FOV, full paused vehicle position/quaternion/wing/light state, 1280x720 drawing buffer, pixel ratio 1, quality and weather. Wait 3 s of rendered frames for light selection to settle. Lock matched baseline exposure (day .87, night 1.02). Save source build, actual light IDs/gains, vehicle state, exposure, reflection time/position with the same PNG. A changed lighting preset is a separate comparison.',
  timingConditions:'Record observed browser/renderer (unknown stays unknown), resolution and quality. Separate paused 30 Hz refresh, loading/5 s warmup and 150 s driven steady capture. Actual route inputs/trajectory accompany p50/p95/p99 and long frames. A point HUD FPS is not a route benchmark.',
  acceptance:'Requires actual WebGL images and measured display/GPU timing. Scene graph, shader and DOM checks are separate structural evidence.'
});

export function vehicleProjectedPixels({distance,fov,height,diameter=4.8}){
  if(![distance,fov,height,diameter].every(Number.isFinite)||height<=0)return 0;
  return diameter*height/(2*Math.tan(Math.max(1,Math.min(175,fov))*Math.PI/360)*Math.max(.3,distance));
}

export function chooseVehicleGeometryProfile(quality,pixels,{inspection=false,previous=quality}={}){
  const maximum=['balanced','high','ultra'].includes(quality)?quality:'high';
  if(maximum==='balanced')return 'balanced';
  // Hysteresis changes the switch threshold according to the previous profile.
  const lowThreshold=previous==='balanced'?245:200;
  if(pixels<lowThreshold)return 'balanced';
  if(maximum==='high')return 'high';
  const highThreshold=previous==='ultra'?610:720;
  return inspection&&pixels>highThreshold?'ultra':'high';
}
