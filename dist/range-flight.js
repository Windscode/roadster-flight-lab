import {Quaternion} from './vendor/cannon-es.js';
import {FrameSensors} from './frame-sensing.js';
import {AirframeSim,validateAirframe} from './airframe-lab.js';
import {GEAR,RangeGround} from './range-ground.js';
import {flightPlan,manualReference,targetAt,guidance,RANGE} from './range-program.js';

const norm=v=>Math.hypot(v.x,v.y,v.z);
const delta=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export const IDLE=Object.freeze({x:0,y:0,z:0,land:false});

export function footDistance(t,plan){
  const q=new Quaternion(t.quaternion.x,t.quaternion.y,t.quaternion.z,t.quaternion.w);
  let far=0;
  for(const {x,z,compressionM} of t.gear.legs){
    const p=q.vmult({x,y:compressionM-GEAR.extensionM,z});
    far=Math.max(far,Math.hypot(t.position.x+p.x-plan.x,t.position.z+p.z-plan.z));
  }
  return far;
}
function initialState(plan){
  if(plan.control!=='drop')return {position:{x:0,y:GEAR.extensionM,z:0}};
  const {roll,pitch,vx,vz,yawRate}=plan.drop;
  const quaternion=new Quaternion().setFromEuler(pitch*Math.PI/180,0,roll*Math.PI/180,'XYZ');
  return {position:{x:0,y:GEAR.extensionM+plan.height,z:0},quaternion,
    velocity:{x:vx,y:0,z:vz},angularVelocity:{x:0,y:yawRate,z:0}};
}
const powerless={valves:{}};

export class RangeTrial{
  constructor(source,program,{slices=8}={}){
    const design=validateAirframe(source);
    this.plan=flightPlan(program,design);
    this.field=new RangeGround(design,{windMps:this.plan.wind,slices,drag:this.plan.control!=='drop'});
    this.sim=new AirframeSim(design,{field:this.field,mode:this.plan.mode,initial:initialState(this.plan)});
    this.design=this.sim.design;this.setup=this.sim.analyze();
    this.manual=this.plan.control==='manual';
    this.drop=this.plan.control==='drop';
    this.status='ready';this.reason='';
    this.steps=0;this.stable=0;this.lastInput=IDLE;this.braking={};this.airSteps=0;this.free=0;
    this.events=[];this.firstContact=null;this.lift=null;this.landing=null;this.close=null;
    this.impact={count:0,verticalMps:0,slipMps:0,tiltDeg:0};
    this.maxErrorM=0;this.maxTilt=0;this.maxY=-Infinity;
    this.sumSq=0;this.sumN=0;this.limited=0;
    this.setpoint={x:0,y:GEAR.extensionM+this.plan.height,z:0};
    this.desired=targetAt(this.plan,0);
    if(this.drop||this.manual)this.desired.position={...this.setpoint};
    this.t=this.read(this.sim.telemetry());
    this.initialWh=this.t.energyWh;this.maxY=this.t.position.y;
    if(this.plan.sensors)this.sensors=new FrameSensors({design:this.design,program:this.plan},this.t,this.t.position);
    if(this.field.failure||this.drop&&this.t.gear.legs.some(leg=>leg.compressionM>1e-8))
      this.finish('failed','initial-contact');
  }
  get active(){return this.status==='running';}
  get phase(){
    if(!this.active)return this.status;
    if(this.drop)return this.firstContact?'settle':'drop';
    if(this.steps<this.zero)return 'load';
    if(this.close)return 'settle';
    if(this.landing)return 'land';
    return this.lift?'air':'launch';
  }
  get zero(){return this.drop?0:Math.round(RANGE.preloadS/RANGE.dt);}
  get time(){return (this.steps-this.zero)*RANGE.dt;}
  read(telemetry){
    const gear=this.field.snapshot(telemetry);
    return {...telemetry,gear};
  }
  event(kind,data={}){
    const item={kind,step:this.steps,timeS:this.time,...data};
    this.events.push(item);return item;
  }
  start(){
    if(this.status!=='ready')return false;
    this.status='running';this.event(this.drop?'release':'preload');return true;
  }

  pilot(input){
    const {plan}=this,now=this.time;
    if(this.drop||this.close||now<0)return powerless;
    const sensed=this.sensors?.input({}).feedback;
    const t=sensed??this.t;
    if(!now)this.event('arm');
    if(plan.loss&&this.steps===this.zero+plan.loss.step){
      const {id,scale}=plan.loss;
      this.sim.setFault({id,scale});this.event('fault',{id,scale});
    }
    if(this.manual){
      if(input.land&&this.lift&&!this.landing){
        this.landing=this.event('land');
        this.setpoint={...t.position};
      }
      this.desired=manualReference(t,input,this.setpoint,!!this.landing,this.braking);
      if(!this.landing)this.setpoint=this.desired.position;
    }else{
      this.desired=targetAt(plan,now);
      if(now>=plan.duration/2&&!this.landing)this.landing=this.event('land');
    }
    // Cut the commands shortly before contact. Pressure, residual valve
    // discharge and the actual drop still decide whether all feet settle.
    const Q=new Quaternion(t.quaternion.x,t.quaternion.y,t.quaternion.z,t.quaternion.w);
    const lowest=Math.min(...GEAR.feet.map(({x,z})=>t.position.y+Q.vmult({x,y:-GEAR.extensionM,z}).y));
    if(this.lift&&this.landing&&(this.manual||now>=plan.duration*.80)&&
       lowest<.034&&t.velocity.y<.02&&t.position.y<1.09){
      this.close=this.event('cut');return powerless;
    }
    const {gravity,valveRiseTime,valveFallTime}=this.sim.params;
    const {pose,tracking}=guidance(plan,t,this.desired,gravity,now,(valveRiseTime+valveFallTime)/2);
    this.sim.setTarget(pose);
    return sensed?{tracking,feedback:sensed}:{tracking};
  }

  step(input=IDLE){
    if(!this.active)return this.t;
    this.lastInput=input;
    const command=this.pilot(input);
    const t=this.read(this.sim.advanceFixed(command));this.t=t;this.steps++;
    if(!this.manual&&!this.drop)this.desired=targetAt(this.plan,this.time);
    this.sensors?.observe(t);
    const {gear:g,position:p}=t;
    this.maxTilt=Math.max(this.maxTilt,g.tiltDeg);this.maxY=Math.max(this.maxY,p.y);
    if(this.drop||this.lift)this.touch(g);
    if(g.failure)return this.finish('failed',g.failure.reason);
    if(Math.abs(p.x)>RANGE.x||p.z<RANGE.zMin||p.z>RANGE.zMax||p.y>RANGE.top)
      return this.finish('failed','boundary');
    if(!t.allocationConverged)return this.finish('failed','allocation');
    if(this.steps===this.zero){
      this.preload={y:p.y,legs:g.legs.map(l=>l.normalN),tilt:g.tiltDeg};
      if(!g.loaded||norm(t.angularVelocity)>.3||norm(t.velocity)>.15)
        return this.finish('failed','unstable');
    }
    if(this.time<0)return t;
    if(this.time>0&&!this.drop&&!this.close){
      const error=delta(p,this.desired.position);
      this.maxErrorM=Math.max(this.maxErrorM,error);
      this.sumSq+=error*error;this.sumN++;
      if(t.status==='limited')this.limited++;
    }
    if(!g.normalN){
      this.free++;
      if(!this.drop&&this.free>=12&&!this.lift&&p.y>GEAR.extensionM+.05)
        this.lift=this.event('lift');
      if(this.lift)this.airSteps++;
    }else this.free=0;
    if(this.firstContact){
      const supported=g.legs.every(leg=>leg.normalN>5&&leg.compressionM>0);
      this.stable=supported&&norm(t.velocity)<.05&&norm(t.angularVelocity)<.04?this.stable+1:0;
      if(this.stable*RANGE.dt>=RANGE.dwellS){
        if(this.drop)return this.finish('completed','supported');
        const {verticalMps,slipMps,tiltDeg}=this.impact;
        const reason=!this.landing?'early':verticalMps< -RANGE.normalMps||slipMps>RANGE.slideMps||
          tiltDeg>RANGE.angleDeg?'hard':footDistance(t,this.plan)>RANGE.padM?'miss':'landed';
        return this.finish(reason==='landed'?'completed':'failed',reason);
      }
    }
    if(!this.drop&&!this.lift&&this.time>=Math.min(3,this.plan.duration*.75))return this.finish('failed','grounded');
    const limit=this.drop?this.plan.duration:this.manual?RANGE.timeoutS:this.plan.duration+5;
    if(this.time>=limit)return this.finish('failed','timeout');
    return t;
  }
  touch(g){
    if(!this.firstContact&&g.first){
      const touchTimeS=this.time-RANGE.dt+g.first.elapsedS;
      this.firstContact=this.event('contact',{...g.first,tilt:g.first.tiltDeg,touchTimeS});
      if(!this.drop&&!this.close)this.close=this.event('cut');
    }
    // A glancing first touch can precede a hard strike on another leg.
    const worst=this.impact;
    for(const hit of g.impacts){
      worst.count++;
      if(hit.verticalMps<worst.verticalMps){
        worst.verticalMps=hit.verticalMps;worst.foot=hit.id;worst.step=this.steps;
      }
      worst.slipMps=Math.max(worst.slipMps,hit.slipMps);
      worst.tiltDeg=Math.max(worst.tiltDeg,hit.tiltDeg);
    }
  }
  finish(status,reason){
    this.status=status;this.reason=reason;
    this.event('end',{status,reason});
    return this.t;
  }
  result(){
    const t=this.t,g=t.gear;
    return {status:this.status,reason:this.reason,steps:this.steps,durationS:t.simTime,
      commandS:this.time,preload:this.preload??null,lift:this.lift,contact:this.firstContact,impact:{...this.impact},
      cut:this.close,peakY:this.maxY,peakTiltDeg:this.maxTilt,maxErrorM:this.maxErrorM,
      trackingRmsM:this.sumN?Math.sqrt(this.sumSq/this.sumN):null,limitedS:this.limited*RANGE.dt,
      targetOffsetM:Math.hypot(t.position.x-this.plan.x,t.position.z-this.plan.z),
      farthestFootM:footDistance(t,this.plan),peakStrokeM:g.peakStrokeM,peakNormalN:g.peakNormalN,
      failure:g.failure,massKg:t.massKg,pressureBar:t.pressureBar,airKg:t.onboardGasConsumedKg+t.externalGasSuppliedKg,
      onboardKg:t.onboardGasConsumedKg,externalKg:t.externalGasSuppliedKg,usedWh:this.initialWh-t.energyWh,
      impulseNs:t.deliveredImpulseNs,finalPosition:{...t.position},finalTilt:g.tiltDeg,
      sensors:this.sensors?.summary()??null,totals:{...g.totals},events:structuredClone(this.events)};
  }
}
