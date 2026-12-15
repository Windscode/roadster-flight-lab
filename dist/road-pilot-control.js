// Closed-loop Weave tracking. Only reads the prepared route, current vehicle
// calibration and telemetry. No pose, velocity, tyre or motor-state writes.
import {roadWheelAngle} from './vehicle-models.js';
import {ResourceMission,prepareResourceRoute} from './resource-mission.js';
import {createRouteSurfacePreset,routeSurfaceHash,routeSurfaceProgress} from './route-surface.js';

const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
// A finite command resolution avoids storing sub-noise input changes.
const quantize=v=>Math.round(v*1000)/1000;
const R=10, L=2.84, arc=R*Math.PI/2, decelMps2=2.5;
export const PILOT_FIELDS=Object.freeze({
  cruiseKmh:{min:15,max:90,step:1,value:45},
  cornerKmh:{min:12,max:45,step:1,value:21},
  lookaheadM:{min:2,max:20,step:.5,value:5},
  coastM:{min:0,max:40,step:1,value:20}
});
export function pilotSettings(options={}){
  const config={};
  for(const [key,field] of Object.entries(PILOT_FIELDS)){
    const v=options[key]===undefined?field.value:options[key];
    if(!Number.isFinite(v)||v<field.min||v>field.max)throw RangeError(key);
    config[key]=v;
  }
  return Object.freeze(config);
}

export function prepareRoadPilot(sim){
  prepareResourceRoute(sim,true);
  sim.setParam('liftOffBraking',false);
}

// Official timing still uses the two original legs. The rounded reference
// stays inside their 10 m corridor. s is unwrapped distance on that reference.
function reference(surface){
  const {descriptor:d}=surface??{};
  if(!d||surface.descriptorHash!==routeSurfaceHash(createRouteSurfacePreset(d.presetId)))
    throw Error('This controller requires the prepared Weave route');
  const [a,b,c]=d.route.waypoints,xc=b.x+R,zc=b.z-R,entry=zc-a.z,exit=entry+arc;
  return {entry,exit,length:exit+c.x-xc,bend:b,
    project(x,z){
      if(z<=zc)return {s:z-a.z,error:x-a.x};
      if(x>=xc)return {s:exit+x-xc,error:b.z-z};
      return {s:entry+R*Math.atan2(z-zc,xc-x),error:R-Math.hypot(z-zc,xc-x)};
    },
    point(s){
      if(s<entry)return {x:a.x,z:a.z+s};
      if(s>=exit)return {x:xc+s-exit,z:c.z};
      const angle=(s-entry)/R;
      return {x:xc-R*Math.cos(angle),z:zc+R*Math.sin(angle)};
    },
    finish:c
  };
}

function guide(path,config,t,p){
  const {x,z}=t.position,yaw=t.headingDeg*Math.PI/180,sin=Math.sin(yaw),cos=Math.cos(yaw);
  const rearX=x-L*.5*sin,rearZ=z-L*.5*cos;
  const goal=path.point(path.project(rearX,rearZ).s+config.lookaheadM);
  const dx=goal.x-rearX,dz=goal.z-rearZ;
  const angle=Math.atan2(2*L*(cos*dx-sin*dz),dx*dx+dz*dz);
  const v=Math.hypot(t.velocity.x,t.velocity.z);
  const cap=roadWheelAngle(1,v,p,t.driveAccounting?.steeringSurfaceMu);
  const steer=clamp(angle/cap,-1,1);
  const {s,error}=path.project(x,z),cruise=config.cruiseKmh/3.6;
  const corner=Math.min(cruise,config.cornerKmh/3.6);
  const remaining=path.length-s,exit=s>=path.exit+L*.5;
  // Feed forward the constant deceleration while riding the envelope.
  // Early release inhibits positive torque only, the brake law stays the same.
  const turnLimit=exit?Infinity:Math.sqrt(corner*corner+2*decelMps2*Math.max(0,path.entry-s));
  const stopLimit=Math.sqrt(2*decelMps2*Math.max(0,remaining));
  const target=Math.min(turnLimit,stopLimit,cruise);
  const vEnd=exit?0:corner,dist=exit?remaining:path.entry-s;
  const brakingM=(v*v-vEnd*vEnd)/(2*decelMps2);
  const coasting=v>vEnd+.4&&dist<brakingM+config.coastM;
  const braking=target===stopLimit||target===turnLimit&&s<path.entry;
  const demand=clamp(2.6*(target-v)-(braking?decelMps2:0),-5,3.6);
  const hold=remaining<=.10;
  const throttle=hold||coasting?0:quantize(clamp(demand*t.mass/p.maxMotorForce,0,1));
  const brake=hold?0.3:quantize(clamp(-demand*t.mass/p.brakeForce,0,1));
  const phase=hold?'hold':brake>0?'brake':coasting?'coast':s>=path.entry&&!exit?'turn':'drive';
  return {input:{steer:quantize(steer),throttle,brake},phase,targetKmh:target*3.6,errorM:error,remainingM:remaining};
}

export class RoadPilotTrial{
  constructor(sim,options={}){
    this.config=pilotSettings(options);
    const surface=sim.getRouteSurface();
    this.path=reference(surface);
    if(sim.mode!=='drive'||sim.params.liftOffBraking!==false)throw Error('Road pilot requires drive mode with coast on release');
    this.mission=new ResourceMission(sim,{descriptorHash:surface.descriptorHash});
    this.t=this.mission.initial;
    const start=surface.descriptor.route.start;
    if(Math.hypot(this.t.position.x-start.x,this.t.position.z-start.z)>.25||this.t.speedKmh>1||this.mission.timing.previous.support!==4)
      throw Error('Prepare the car at rest on the starting line');
    this.steps=0;this.sumSq=0;this.peak=0;this.lanePeak=0;this.coastS=0;
    this.command=null;this.reason=null;this.trace=[];this.entryKmh=null;
  }
  nextInput(){
    if(this.reason)throw Error('Road trial already ended');
    this.command=guide(this.path,this.config,this.t,this.mission.identity.parameters);
    return this.command.input;
  }
  observe(sim,t){
    if(this.reason)return this.reason;
    const {timing}=this.mission,dt=t.simTime-this.t.simTime;
    const failure=this.mission.check(sim,t);
    if(failure)this.reason=failure.reason;
    if(failure&&failure.resourceScope!=='live-terminal-state')return this.reason;
    if(!Number.isFinite(dt)||Math.abs(dt-1/120)>1e-8){
      this.reason??='non-fixed-step';
      return this.reason;
    }
    const {x,z}=t.position,{s,error}=this.path.project(x,z);
    const progress=failure?routeSurfaceProgress(timing.descriptor,t.position):timing.progress;
    this.t=t;this.steps++;
    this.sumSq+=error*error;
    this.peak=Math.max(this.peak,Math.abs(error));
    this.lanePeak=Math.max(this.lanePeak,progress.lateralDistanceM);
    if(this.command?.phase==='coast')this.coastS+=dt;
    if(this.entryKmh===null&&s>=this.path.entry)this.entryKmh=Math.hypot(t.velocity.x,t.velocity.z)*3.6;
    if(!failure){
      if(t.mode!=='drive')this.reason='mode-changed';
      else if(timing.missedGate)this.reason='missed-gate';
      else if(timing.previous.support<3)this.reason='lost-support';
      else if(progress.lateralDistanceM>timing.descriptor.route.widthM/2)this.reason='left-lane';
      else if(timing.finished)this.reason='route-completed';
    }
    // Compact x/z samples, metres relative to the bend. The exact inputs
    // and the physics step are preserved independently by ExperimentRecorder.
    if((this.steps%12===0||this.reason)&&Math.abs(x-this.path.bend.x)<23&&Math.abs(z-this.path.bend.z)<23)
      this.trace.push([x-this.path.bend.x,z-this.path.bend.z]);
    return this.reason;
  }
  result(sim,reason=this.reason??'pilot-ended'){
    const run=this.mission.result(sim,reason),{x,z}=this.t.position;
    const stop=run.completed?Math.hypot(x-this.path.finish.x,z-this.path.finish.z):null;
    return {...run,config:this.config,tracking:{
      steps:this.steps,rmsM:this.steps?Math.sqrt(this.sumSq/this.steps):null,peakM:this.steps?this.peak:null,
      lanePeakM:this.lanePeak,stopM:stop,coastS:this.coastS,entryKmh:this.entryKmh,terminalKmh:run.resourceEvidence.scope==='live-terminal-state'?this.t.speedKmh:null,
      distanceM:routeSurfaceProgress(this.mission.timing.descriptor,this.t.position).distanceM,bendXZ:this.trace
    }};
  }
}
