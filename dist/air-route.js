// A plan contains geometric references and speed limits, never recorded
// vehicle poses. The controller receives no direct body or valve access.
import {SKYPORTS} from './skyports.js';
import {shortArc} from './air-hop.js';
import {selectedGates,passageRoute} from './air-passages.js';
import {CityAirspace,AIRFRAME_RADIUS_M,distance,findCorridor} from './airspace.js';

export const AIR_ROUTE_PROTOCOL='vesper-air-transit-1';
export const AIR_ROUTE_DEFAULTS=Object.freeze({ceilingM:65,marginM:1.2,speedMps:8,landing:'guided',path:'corridor'});
export const AIR_ROUTE_LIMITS=Object.freeze({ceilingM:[10,160],marginM:[.5,3],speedMps:[3,9]});
export const AIR_ROUTE_STATIONS=Object.freeze([
  SKYPORTS[0],
  ['north',-200,-145,'北街站','North Street'],
  ['quay',-430,-424,'南岸水庭','South Quay'],
  ['weave',-200,-345,'织桥街','Weave Street'],
  ['east',220,-225,'环城高架','Crosstown viaduct'],
  ['lab',0,-28,'车辆试验中心','Test centre'],
  ['forum',400,230,'上城议庭','Upper Forum'],
  ['skyway',200,0,'空中长廊','Skyway'],
  ['tidal',-52,166,'潮汐广场','Tidal Plaza'],
  ['garden',-400,174,'穹顶植物园','Dome Garden'],
  ['works',100,315,'机造里','Foundry'],
  ...SKYPORTS.slice(1)
].map(entry=>{
  if(!Array.isArray(entry))return entry;
  const [id,x,z,zh,en]=entry;
  return Object.freeze({id,x,z,zh,en});
}));

const linear=(a,b,u)=>a+(b-a)*u;
const interpolate=(a,b,u)=>({x:linear(a.x,b.x,u),y:linear(a.y,b.y,u),z:linear(a.z,b.z,u)});
const scale=(v,k)=>({x:v.x*k,y:v.y*k,z:v.z*k});
const delta=(a,b)=>({x:b.x-a.x,y:b.y-a.y,z:b.z-a.z});

export function routeSettings(config={}){
  const values={};
  for(const [k,[lo,hi]] of Object.entries(AIR_ROUTE_LIMITS)){
    const value=config[k]===undefined?AIR_ROUTE_DEFAULTS[k]:config[k];
    if(!Number.isFinite(value)||value<lo||value>hi)throw RangeError(k);
    values[k]=value;
  }
  const landing=config.landing??AIR_ROUTE_DEFAULTS.landing;
  if(!['guided','vertical'].includes(landing))throw RangeError('landing');
  const path=config.path??AIR_ROUTE_DEFAULTS.path;
  if(!['corridor','hop'].includes(path)||path==='hop'&&landing!=='guided')throw RangeError('path');
  if(config.valveLead!==undefined&&typeof config.valveLead!=='boolean')throw RangeError('valveLead');
  const via=selectedGates(config.via);
  if(via.length){
    if(path==='hop')throw RangeError('gate-hop');
    return {...values,landing,path,via};
  }
  return path==='hop'?{...values,landing,path,valveLead:config.valveLead??true}:{...values,landing,path};
}

// A symmetric S profile. Smoothstep velocity ramps have integral 1/2,
// peak derivative 1.5, and zero endpoint acceleration. For short segments
// the two ramps meet at a lower peak speed and the cruise phase vanishes.
export function motionProfile(a,b,config,params){
  const length=distance(a,b);
  if(length<1e-5)throw RangeError('short-segment');
  const dir=scale(delta(a,b),1/length);
  const vertical=Math.abs(dir.y),horizontal=Math.hypot(dir.x,dir.z);
  const speed=Math.min(config.speedMps,params.climbRateMps*.82/vertical);
  const maxA=Math.min(2.15/horizontal,Math.min(2.6,params.verticalAccelerationMps2*.65)/vertical);
  const peak=Math.min(speed,Math.sqrt(length*maxA/1.5));
  const ramp=1.5*peak/maxA,cruise=Math.max(0,length/peak-ramp),duration=2*ramp+cruise;
  return {a,b,length,dir,peak,ramp,cruise,duration};
}
export function sampleMotion(segment,time){
  const {a,b,length,dir,peak,ramp,duration}=segment;
  const t=Math.max(0,Math.min(duration,time)),reversed=t>duration/2;
  const tau=reversed?duration-t:t;
  let s,v,acc;
  if(tau>=ramp){
    s=peak*(tau-ramp/2);v=peak;acc=0;
  }else{
    const u=tau/ramp;
    s=peak*ramp*u*u*u*(1-u/2);
    v=peak*u*u*(3-2*u);
    acc=peak*6*u*(1-u)/ramp;
  }
  if(reversed){s=length-s;acc=-acc;}
  return {s,position:interpolate(a,b,s/length),velocity:scale(dir,v),acceleration:scale(dir,acc)};
}

const ensure=(ok,reason)=>{if(!ok)throw RangeError(reason);};
export function surveyDeparture(sim,world,radius){
  ensure(sim.worldType==='city','requires-city');
  const t=sim.telemetry();
  ensure(sim.scenario!=='traffic','moving-traffic');
  ensure(!t.fault&&t.mode==='drive'&&!t.suctionEnabled&&!t.maneuver,'unsupported-mode');
  const {x,y,z}=t.position,v=t.velocity;
  ensure(Math.hypot(v.x,v.y,v.z)<.25&&Math.hypot(...Object.values(t.angularVelocity))<.1,'moving');
  ensure(t.contactCount===4||t.simTime===0,'no-support');
  const ground=sim.traceSurface(t.position,{x:0,y:-1,z:0},1.2);
  ensure(ground?.normal.y>.99999&&ground.distance>=.45&&ground.distance<.84,'no-support');
  const start=world.site(x,z,radius,y-ground.distance);
  ensure(start,'departure-blocked');
  return start;
}
export function planAirRoute(sim,destination,options={},world=new CityAirspace(sim.getWorldGeometry())){
  const settings=routeSettings(options),r=AIRFRAME_RADIUS_M+settings.marginM;
  const start=surveyDeparture(sim,world,r);
  const {x,z}=destination;
  const goal=world.site(x,z,r);
  ensure(goal,'goal-blocked');
  ensure(settings.via||Math.hypot(start.ground.x-x,start.ground.z-z)>6,'same-site');
  if(settings.path==='hop'){
    const curve=shortArc(world,start,goal,sim.telemetry().position,r,settings);
    return {protocol:AIR_ROUTE_PROTOCOL,settings,start,goal,...curve};
  }
  // The initial vertical climb and the landing column are separate from
  // the obstacle search. Only their support deck is allowed under the car.
  const ceiling=settings.ceilingM-.4;
  const path=settings.via?passageRoute(world,start.approach,goal.approach,r,ceiling,settings.via):
    findCorridor(world,start.approach,goal.approach,r,ceiling);
  ensure(!path.reason,path.reason);
  const initial=sim.telemetry().position,points=[{...initial},...path.points];
  const segments=[];
  let distanceM=0,durationS=0;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(distance(a,b)<1e-5)continue;
    const profile=motionProfile(a,b,settings,sim.params);
    const passage=path.passages?.find(p=>p.entryIndex===i-2);
    if(passage)profile.passage={gate:passage.gate,sign:passage.sign,y:passage.y};
    segments.push({...profile,prefixM:distanceM,prefixS:durationS});
    distanceM+=profile.length;durationS+=profile.duration;
  }
  return {protocol:AIR_ROUTE_PROTOCOL,settings,start,goal,points,segments,visited:path.visited,
    distanceM,durationS,peakM:Math.max(...points.map(p=>p.y)),directObstruction:path.blocked,
    radiusM:r,staticBoxes:world.boxes.length};
}
