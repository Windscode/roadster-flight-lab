// A straight-line time trial on the central 180 m strip. Coordinates along
// the strip are measured from the initial CG. The two light curtains measure
// the CG, not hull clearance. No prop is added to the physical collision map.
import {RoadsterSim,PHYSICS_HZ} from './physics.js';
import {STRIP,JUMP_CONDITIONS,measureStrip,stopPrediction,position} from './jump-course.js';
import {ExperimentRecorder} from './experiment-records.js';
import {buildDesign,DESIGNS} from './design-study.js';

const dt=1/PHYSICS_HZ;
const clamp=x=>Math.min(1,Math.max(0,Number(x)||0));
const norm=v=>Math.hypot(v.x,v.y,v.z);

export function prepareJump(id='dry'){
  if(!Object.hasOwn(JUMP_CONDITIONS,id))throw RangeError('jump-surface');
  const condition=JUMP_CONDITIONS[id];
  const sim=new RoadsterSim({...buildDesign(DESIGNS.sprint,'finite','heos').params,
    hoverHeight:STRIP.launchM,roadSurface:condition.surface});
  if(position(sim.telemetry())!==0)throw Error('jump-start');
  sim.prepareEnergy(STRIP.energyWh/1000);
  return {sim,id,condition};
}

export class JumpRun{
  constructor(prepared,getSceneConfiguration){
    Object.assign(this,prepared);
    this.type='jump';
    this.t=this.sim.telemetry();this.status='ready';this.reason='';
    this.steps=0;this.stable=0;this.peakKmh=0;this.peakM=this.t.position.y;
    this.record=this.pilotInput=this.launch=this.departure=this.entry=this.exit=null;
    this.landing=this.touchdown=this.rollout=this.brake=this.minY=this.maxY=null;
    this.recorder=new ExperimentRecorder({getSim:()=>this.sim,getSceneConfiguration,onFinish:r=>this.record=r});
  }
  get active(){return this.status==='running';}
  get action(){
    if(this.status==='ready')return 'forward';
    return !this.active?null:!this.launch?'flight':!this.landing?'land':null;
  }
  get phase(){
    if(!this.active)return this.status;
    if(!this.launch)return 'drive';
    if(!this.landing)return 'jump';
    if(!this.rollout)return 'descend';
    return this.stable?'settle':'stop';
  }
  get distanceM(){return position(this.t);}
  get predictedM(){return stopPrediction(this.t,this.sim.params.gravity);}
  mark(key,value={}){
    const {speedKmh,pressureBar,energyKWh}=this.t;
    const data={step:this.steps,distanceM:this.distanceM,speedKmh,pressureBar,energyWh:energyKWh*1000,...value};
    this[key]=data;
    this.recorder.event('jump_'+key,data);
  }
  command(id){
    if(!id||id!==this.action)return false;
    if(id==='forward'){
      this.recorder.start({name:'180 m · '+this.id+' / Jump & stop',kind:'jump-run',
        program:{schema:'roadster.jump-run',condition:this.id,rules:STRIP}});
      this.status='running';
    }else if(id==='flight'){
      this.sim.setStabilizationMode('off');
      this.sim.setMode('hover');this.mark('launch');
    }else if(id==='land'){
      if(this.sim.startManeuver('land')===false)return false;
      this.mark('landing');
    }
    this.t=this.sim.telemetry();
    return true;
  }
  beforeStep(raw={}){
    if(!this.active)return {};
    // Straight-line controls only. H, L, propulsion, regeneration and blended
    // brakes use the same public interfaces as unassisted open-road driving.
    this.pilotInput={throttle:clamp(raw.throttle),brake:clamp(raw.brake)};
    if(this.rollout&&!this.brake&&this.pilotInput.brake>.05)this.mark('brake',{predictedM:this.predictedM});
    return this.recorder.beforeStep(this.pilotInput);
  }
  afterStep(t,applied,h=dt){
    if(!this.active)return;
    const prev=this.t;this.t=t;this.steps++;
    this.recorder.afterStep(t,applied,h);
    this.peakKmh=Math.max(this.peakKmh,t.speedKmh);this.peakM=Math.max(this.peakM,t.position.y);
    if(t.fault||!this.recorder.active)return this.finish('failed',t.fault?'solver':'recording');
    if(this.steps>=STRIP.timeoutS*PHYSICS_HZ)return this.finish('failed','timeout');
    if(t.integration?.contactLedger?.obstacleContact||t.rigidContactCount>0)return this.finish('failed','collision');
    if(Math.abs(t.position.x)>STRIP.widthM/2||this.distanceM<-.2)return this.finish('failed','outside');
    if(this.distanceM>STRIP.finishM+STRIP.radiusM)return this.finish('failed','long');
    if(this.launch&&!this.departure&&!t.contactCount)this.mark('departure');
    const light=measureStrip(prev.position,t.position,this.steps);
    if(light){
      if(light.entry&&!this.entry)this.mark('entry',light.entry);
      if(light.exit&&!this.exit)this.mark('exit',light.exit);
      this.minY=Math.min(this.minY??light.min,light.min);
      this.maxY=Math.max(this.maxY??light.max,light.max);
      if(light.reason)return this.finish('failed',light.reason);
    }
    if(this.departure&&!this.touchdown&&t.contactCount){
      const normalMps=Math.min(...t.wheelStates.filter(w=>w.contact).map(w=>w.contactNormalSpeedMps));
      this.mark('touchdown',{normalMps});
      if(!Number.isFinite(normalMps)||normalMps< -STRIP.maxNormalMps)return this.finish('failed','hard');
      if(!this.exit)return this.finish('failed','early');
      if(!this.landing)return this.finish('failed','uncontrolled');
    }
    if(this.touchdown&&!this.rollout&&t.mode==='drive')this.mark('rollout');
    if(this.rollout){
      const supported=t.wheelStates.every(w=>w.contact&&w.normalLoadN>0);
      this.stable=supported&&t.mode==='drive'&&norm(t.velocity)<STRIP.stopMps&&
        Math.abs(this.distanceM-STRIP.finishM)<=STRIP.radiusM?this.stable+1:0;
      if(this.stable>=Math.ceil(STRIP.settleS*PHYSICS_HZ))return this.finish('completed','stopped');
    }
  }
  finish(status,reason){
    if(!this.active)return;
    this.status=status;this.reason=reason;
    const s=this.snapshot();
    this.recorder.event('jump_result',s);
    if(this.recorder.active)this.recorder.active.name=`180 m · ${this.id} · ${s.timeS.toFixed(2)} s · ${reason}`;
    this.recorder.finish(status==='completed'?'completed':status==='cancelled'?'cancelled':'failed',reason);
  }
  snapshot(){
    const {t,status,distanceM}=this,errorM=distanceM-STRIP.finishM;
    return {type:this.type,id:this.id,status,phase:this.phase,reason:this.reason,steps:this.steps,timeS:this.steps*dt,
      distanceM,errorM,position:{...t.position},speedKmh:t.speedKmh,peakKmh:this.peakKmh,peakM:this.peakM,
      pressureBar:t.pressureBar,energyWh:t.energyKWh*1000,usedWh:STRIP.energyWh-t.energyKWh*1000,
      usedKg:t.onboardGasConsumedKg,usableKg:t.usableGasKg,externalKg:t.externalGasSuppliedKg,
      predictedM:this.predictedM,launch:this.launch,departure:this.departure,landing:this.landing,entry:this.entry,exit:this.exit,
      minY:this.minY,maxY:this.maxY,touchdown:this.touchdown,rollout:this.rollout,brake:this.brake,
      precise:status==='completed'&&Math.abs(errorM)<=STRIP.preciseM};
  }
}
