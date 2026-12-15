import {ExperimentRecorder, FIXED_HZ} from './experiment-records.js';
import {RoadsterSim} from './physics.js';

// Deliberately a small flight envelope on the flat central test strip. Each
// exercise exposes one pilot input. The solver still owns all forces, actuator
// dynamics, flight assist and contact. Nothing in this observer sets a pose.
export const LESSONS = ['drive','brake','hover','climb','land'];
const neutral = {throttle:0,brake:0,lift:0};
const threshold = {speedKmh:25,hoverM:4,climbM:6,maxHeightM:20,runoutZ:70,durationS:180};
const held = {brake:.35,hover:.5,climb:.36,land:.6};
const clamp01 = n => Math.max(0,Math.min(1,n));
const loaded = t => t.wheelStates.filter(w=>w.contact && w.normalLoadN>10).length;

export function trainingCar(){
  const sim = new RoadsterSim({supplyMode:'bench',liftOffBraking:false},{world:'city'});
  sim.reset('free');
  return sim;
}

export class PilotSchool {
  constructor(sim,getSceneConfiguration){
    this.sim=sim;
    this.recorder=new ExperimentRecorder({getSim:()=>this.sim,getSceneConfiguration,onFinish:record=>this.record=record});
    this.index=0;
    this.startStep=this.steps=this.stable=0;
    this.events=[];
    this.status='running';
    this.reason=null;
    this.landingRequested=false;
    this.contactSpeed=null;
    this.t=sim.telemetry();
    this.peakSpeed=0;
    this.peakAltitude=this.t.altitude;
    this.record=null;
    this.recorder.start({name:'首次飞行 / First flight',kind:'pilot-school',program:{schema:'roadster.pilot-school',version:1,threshold,held}});
  }
  get active(){return this.status==='running';}
  get phase(){return LESSONS[this.index];}
  get action(){
    if(!this.active)return null;
    switch(this.phase){
      case 'drive':return 'forward';
      case 'brake':return 'brake';
      case 'hover':return this.t.mode==='hover'?null:'flight';
      case 'climb':return 'liftUp';
      case 'land':return this.landingRequested?null:'land';
    }
  }
  get canRelease(){
    const {altitude,verticalSpeed:vy,targetAltitude}=this.t;
    // Cue only. Acceptance uses settled height and released lift, never a prediction.
    return this.phase==='climb' && Math.max(altitude+Math.max(vy,0)**2/16,targetAltitude)>=threshold.climbM+.1;
  }
  command(action){
    if(!this.active||action!==this.action)return false;
    if(action==='flight')this.sim.setMode('hover');
    else if(action==='land'){
      if(this.sim.startManeuver('land')===false)return false;
      this.landingRequested=true;
    }else return false;
    this.t=this.sim.telemetry();
    return true;
  }
  beforeStep(raw={}){
    if(!this.active)return neutral;
    // A held key cannot spill into a new task. Record the commands that
    // actually reach the solver, so normal playback needs no tutorial code.
    const input={...neutral};
    switch(this.action){
      case 'forward':input.throttle=clamp01(raw.throttle||0);break;
      case 'brake':input.brake=clamp01(raw.brake||0);break;
      case 'liftUp':input.lift=clamp01(raw.lift||0);break;
    }
    this.input=input;
    return this.recorder.beforeStep(input);
  }
  afterStep(t,applied,dt){
    if(!this.active)return;
    this.recorder.afterStep(t,applied,dt);
    const prev=this.t;
    this.t=t;
    this.steps++;
    if(!this.recorder.active||t.fault)return this.finish('failed',t.fault?'solver':'recording');
    if(this.steps>=threshold.durationS*FIXED_HZ)return this.finish('failed','timeout');
    if(t.position.z>threshold.runoutZ)return this.finish('failed','runout');
    if(t.altitude>threshold.maxHeightM)return this.finish('failed','ceiling');
    this.peakSpeed=Math.max(this.peakSpeed,t.forwardSpeedKmh);
    this.peakAltitude=Math.max(this.peakAltitude,t.altitude);
    const speed=Math.hypot(t.velocity.x,t.velocity.z);
    const wheels=loaded(t);
    const grounded=wheels===4 && speed<.35 && Math.abs(t.verticalSpeed)<.15 && t.mode==='drive';
    const floating=wheels===0 && t.mode==='hover' && Math.abs(t.verticalSpeed)<.45 && speed<.5;
    let valid=false;
    switch(this.phase){
      case 'drive':
        valid=t.forwardSpeedKmh>=threshold.speedKmh && t.mode==='drive' && wheels===4;
        break;
      case 'brake':
        valid=grounded && this.input.brake>.15;
        break;
      case 'hover':
        valid=floating && Math.abs(t.altitude-threshold.hoverM)<.25;
        break;
      case 'climb':
        valid=floating && t.altitude>=threshold.climbM && this.input.lift<.04;
        break;
      case 'land':
        if(this.landingRequested && this.contactSpeed===null && t.wheelStates.some(w=>w.contact)){
          this.contactSpeed=prev.verticalSpeed;
          this.recorder.event('first_wheel_contact',{previousStepVyMps:this.contactSpeed});
        }
        valid=this.landingRequested && this.contactSpeed!==null && grounded && !t.maneuver;
        break;
    }
    this.stable=valid?this.stable+1:0;
    if(this.stable>=Math.ceil((held[this.phase]??dt)*FIXED_HZ)){
      const event={phase:this.phase,step:this.steps,durationS:(this.steps-this.startStep)/FIXED_HZ,heightM:t.altitude,forwardSpeedKmh:t.forwardSpeedKmh,verticalSpeedMps:t.verticalSpeed,loadedWheels:wheels};
      this.recorder.event('lesson_complete',event);
      this.events.push(event);
      if(this.index===LESSONS.length-1)this.finish('completed','landed');
      else{this.index++;this.startStep=this.steps;this.stable=0;}
    }
  }
  finish(status='cancelled',reason='exit'){
    if(!this.active)return;
    this.status=status;
    this.reason=reason;
    if(this.recorder.active)this.recorder.finish(status,reason);
  }
  snapshot(){
    const t=this.t;
    return {phase:this.phase,index:this.index,status:this.status,reason:this.reason,steps:this.steps,action:this.action,canRelease:this.canRelease,
      timeS:this.steps/FIXED_HZ,stableS:this.stable/FIXED_HZ,events:this.events.map(e=>({...e})),
      speedKmh:t.forwardSpeedKmh,heightM:t.altitude,vyMps:t.verticalSpeed,wheels:loaded(t),
      peakSpeedKmh:this.peakSpeed,peakHeightM:this.peakAltitude,contactVyMps:this.contactSpeed,
      airKg:t.externalGasSuppliedKg,batteryWh:t.energyUsedKWh*1000};
  }
}
