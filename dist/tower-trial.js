import {RoadsterSim,PHYSICS_HZ} from './physics.js';
import {ExperimentRecorder} from './experiment-records.js';
import {CityAirspace,AIRFRAME_RADIUS_M} from './airspace.js';
import {GatePass,lateralAxis} from './air-passages.js';
import {towerCourse} from './tower-courses.js';

const dt=1/PHYSICS_HZ;
const norm=v=>Math.hypot(v.x,v.y,v.z);
const flat=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const bank=q=>Math.acos(Math.min(1,Math.max(-1,1-2*(q.x*q.x+q.z*q.z))))*180/Math.PI;
export const TRIAL_RULES=Object.freeze({
  version:1,timeoutS:130,radiusM:3,touchMps:1.4,tiltDeg:8,settleS:.6,
  centreM:1.25,preciseLandingM:1.5,corridorRadiusM:AIRFRAME_RADIUS_M
});
export const TRIAL_AXES=Object.freeze(['forward','reverse','liftUp','liftDown','rollLeft','rollRight','brake']);
export const TRIAL_WINDS=Object.freeze({
  calm:{speedMps:0,gustMps:0},breeze:{speedMps:9,gustMps:2},squall:{speedMps:18,gustMps:7}
});

// The trial is a fresh article at an explicitly declared, surveyed start.
// No other car is moved or refilled. Inputs after dispatch are ordinary
// G-mode speed requests and the existing public landing command.
export function trialCar({code,sign,wind='calm'}={}){
  if(!Object.hasOwn(TRIAL_WINDS,wind))throw RangeError('trial-wind');
  const course=towerCourse(code,sign),{id,gate,from,to}=course;
  const sim=new RoadsterSim({supplyMode:'bench'});
  sim.reset(id);
  const world=new CityAirspace(sim.getWorldGeometry());
  const r=4,start=world.site(from.x,from.z,r),goal=world.site(to.x,to.z,r);
  const a={...from,y:gate.y},b={...to,y:gate.y};
  if(!start||!goal||Math.abs(start.ground.y-from.y)>.001||Math.abs(goal.ground.y-to.y)>.001||
    world.hit(start.approach,a,r)||world.hit(a,b,r)||world.hit(b,goal.approach,r))
    throw Error('Tower course survey changed · '+id);
  const weather={...TRIAL_WINDS[wind],gustPeriodS:4,directionDeg:gate.normal==='z'?90:0};
  if(!sim.setWind(weather))throw Error('tower-weather');
  return {sim,course,world,wind,weather,start,goal};
}

// Cue only. For v' = -min(Kv,a), integrate v dt through saturation and
// the exponential tail. Neither the task nor the solver receives a target.
// Crosswinds, simultaneous nozzle demand and finite valves affect roll-out.
export function releaseDistance(v,gain,a){
  const speed=Math.abs(v);
  const d=speed<=a/gain?speed/gain:speed**2/(2*a)+a/(2*gain**2);
  return Math.sign(v)*d;
}
export function trialGuidance(course,t,params){
  const {from,to,gate,sign,runM}=course;
  const p=t.position,v=t.velocity,k=gate.normal,other=lateralAxis(gate);
  const travelled=sign*(p[k]-from[k]),remaining=runM-travelled;
  const left=(k==='z'?1:-1)*sign,lateral=left*(p[other]-gate[other]);
  const forwardMps=sign*v[k],lateralMps=left*v[other];
  const heading=Math.atan2(to.x-from.x,to.z-from.z)-t.headingDeg*Math.PI/180;
  const mass=t.mass;
  return {travelled,remaining,forwardMps,lateralMps,lateral,
    angleDeg:Math.atan2(Math.sin(heading),Math.cos(heading))*180/Math.PI,
    gateM:sign*(gate[k]-p[k]),padM:flat(p,to),heightErrorM:p.y-gate.y,
    coastY:p.y+releaseDistance(v.y,3.3,params.verticalAccelerationMps2),
    coastRemaining:remaining-releaseDistance(forwardMps,1.35,10000/mass),
    coastLateral:lateral+releaseDistance(lateralMps,1.35,8500/mass)};
}

export class TowerTrial{
  constructor(prepared,getSceneConfiguration){
    Object.assign(this,prepared);
    this.type='tower';
    this.t=this.sim.telemetry();
    this.steps=0;this.stable=0;this.flightSteps=0;
    this.status='ready';this.reason='';this.record=null;
    this.landing=false;this.touchdown=null;this.peakSpeed=0;
    this.initialGas=this.t.externalGasSuppliedKg;
    this.pass=new GatePass({gate:this.course.gate,sign:this.course.sign,y:this.course.gate.y});
    this.recorder=new ExperimentRecorder({getSim:()=>this.sim,getSceneConfiguration,onFinish:r=>this.record=r});
  }
  get active(){return this.status==='running';}
  get action(){return this.status==='ready'?'flight':this.active&&!this.landing?'land':null;}
  get phase(){
    if(this.status!=='running')return this.status;
    if(this.touchdown)return 'settle';
    if(this.landing)return 'descent';
    if(this.pass.exit)return 'pad';
    if(this.pass.entry)return 'gate';
    return 'approach';
  }
  get guidance(){return trialGuidance(this.course,this.t,this.sim.params);}
  command(action){
    if(action==='flight'&&this.status==='ready'){
      this.recorder.start({name:this.course.gate.code+' · '+this.wind+' / Tower run',kind:'tower-run',
        program:{schema:'roadster.tower-trial',course:this.course,wind:this.weather,rules:TRIAL_RULES}});
      this.sim.setStabilizationMode('level');
      this.sim.setMode('hover');
      this.t=this.sim.telemetry();this.status='running';
      return true;
    }
    if(action==='land'&&this.active&&!this.landing){
      if(this.sim.startManeuver('land')===false)return false;
      this.landing=true;this.t=this.sim.telemetry();
      return true;
    }
    return false;
  }
  beforeStep(raw={}){
    if(!this.active)return {};
    const input={};
    // Three translation axes. The public level controller holds launch
    // heading, with the usual allocation limits. Yaw is not a course input.
    for(const k of ['throttle','roll','lift','brake'])input[k]=raw[k]??0;
    this.pilotInput=input;
    return this.recorder.beforeStep(input);
  }
  afterStep(t,applied,h=dt){
    if(!this.active)return;
    const prev=this.t;this.t=t;this.steps++;
    this.recorder.afterStep(t,applied,h);
    const {gate,from,to}=this.course;
    const rules=TRIAL_RULES;
    this.peakSpeed=Math.max(this.peakSpeed,norm(t.velocity));
    if(t.fault||!this.recorder.active)return this.finish('failed',t.fault?'solver':'recording');
    if(this.steps>=rules.timeoutS*PHYSICS_HZ)return this.finish('failed','timeout');
    const ledger=t.integration?.contactLedger;
    if(ledger?.obstacleContact||!ledger&&t.rigidContactCount>0)return this.finish('failed','collision');
    if(t.position.y>gate.top+3||flat(t.position,from)>this.course.runM+24||
      Math.abs(t.position[lateralAxis(gate)]-gate[lateralAxis(gate)])>20)
      return this.finish('failed','outside');
    if(!t.contactCount)this.flightSteps++;
    if(!this.pass.reason){
      const {entry,center,exit}=this.pass;
      const before={entry,center,exit};
      this.pass.advance(prev.position,t.position,this.steps,h);
      for(const key of ['entry','center','exit'])if(!before[key]&&this.pass[key])
        this.recorder.event('tower_'+key,this.pass[key]);
      if(this.pass.reason&&this.pass.reason!=='passed')return this.finish('failed',this.pass.reason);
    }
    if(t.contactCount&&this.flightSteps>12&&!this.touchdown){
      const normalMps=Math.min(...t.wheelStates.filter(w=>w.contact).map(w=>w.contactNormalSpeedMps));
      this.touchdown={step:this.steps,normalMps,tiltDeg:bank(t.quaternion),errorM:flat(t.position,to)};
      this.recorder.event('tower_touchdown',this.touchdown);
      if(!this.pass.exit)return this.finish('failed','gate-missed');
      if(this.touchdown.errorM>rules.radiusM)return this.finish('failed','pad');
      if(normalMps< -rules.touchMps||this.touchdown.tiltDeg>rules.tiltDeg)return this.finish('failed','hard');
    }
    if(this.touchdown){
      if(flat(t.position,to)>rules.radiusM)return this.finish('failed','pad');
      const loaded=t.wheelStates.every(w=>w.contact&&w.contactObjectId===this.goal.support&&w.normalLoadN>0);
      this.stable=t.mode==='drive'&&loaded&&norm(t.velocity)<.25?this.stable+1:0;
      if(this.stable>=rules.settleS*PHYSICS_HZ)return this.finish('completed','landed');
    }
  }
  finish(status,reason){
    if(!this.active)return;
    this.status=status;this.reason=reason;
    this.recorder.event('tower_result',this.snapshot());
    this.recorder.finish(status==='completed'?'completed':reason==='solver'?'failed':'cancelled',reason);
  }
  snapshot(){
    const {gate,sign,id}=this.course,t=this.t;
    return {type:this.type,id,code:gate.code,sign,wind:this.wind,status:this.status,reason:this.reason,
      phase:this.phase,steps:this.steps,timeS:this.steps*dt,position:{...t.position},vy:t.velocity.y,
      guidance:this.guidance,externalKg:t.externalGasSuppliedKg-this.initialGas,
      peakSpeed:this.peakSpeed,pass:this.pass.result(),touchdown:this.touchdown,
      precise:this.status==='completed'&&this.pass.center.offsetM<=TRIAL_RULES.centreM&&
        this.touchdown.errorM<=TRIAL_RULES.preciseLandingM};
  }
}
