import {arcSample} from './air-hop.js';
import {GatePass} from './air-passages.js';
import {EXPERIMENT_LIMITS} from './experiment-records.js';
import {PHYSICS_HZ} from './physics.js';
import {AIRFRAME_RADIUS_M,distance,CityAirspace} from './airspace.js';
import {planAirRoute,sampleMotion} from './air-route.js';

const hz=PHYSICS_HZ,stepS=1/hz;
const limit=(v,cap=1)=>Math.min(cap,Math.max(-cap,v));
const stick=value=>Math.round(1000*limit(value))/1000;
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const norm=v=>Math.hypot(v.x,v.y,v.z);
const horizontal=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const isSupported=t=>t.wheelStates.filter(w=>w.contact).length===4;
const tilt=q=>Math.acos(limit(1-2*(q.x*q.x+q.z*q.z)))*180/Math.PI;
const inputPeriod=4; // Guidance at 30 Hz; the original flight controller and physics at 120 Hz.
// Leave time for the terminal event before the recorder's hard stop.
export const AIR_FLIGHT_LIMIT_S=EXPERIMENT_LIMITS.durationS-1;
const limits=Object.freeze({maxSeconds:AIR_FLIGHT_LIMIT_S,maxSegmentWaitS:6,terminalToleranceM:1.5,
  maximumTouchdownMps:1.4,stableSeconds:.5,maxBankDeg:8});

export function crossTrack(p,segment){
  const {a,dir:d,length}=segment;
  const projected=(p.x-a.x)*d.x+(p.y-a.y)*d.y+(p.z-a.z)*d.z;
  const s=Math.max(0,Math.min(length,projected));
  return {s,m:Math.hypot(p.x-a.x-d.x*s,p.y-a.y-d.y*s,p.z-a.z-d.z*s)};
}

// G mode uses body-frame references for forward speed (10 m/s), lateral
// speed (7 m/s) and yaw rate (0.8 rad/s). The two velocity loops have
// gains 1.35 and 3.3 /s. Feed-forward changes pilot requests only.
// Force limits, valve motion, wind, tyres, power and pressure remain active.
function guide(t,ref,heading,params,bias,valveLead=false){
  const {position:p,levelRecovery:g}=t;
  const axis=(key,gain,kp)=>ref.velocity[key]+ref.acceleration[key]/gain+
    kp*(ref.position[key]-p[key]);
  function horizontal(key){
    if(!ref.horizontalJerk)return axis(key,1.35,.74)+bias[key];
    // For the short hop, v' = K(command - v), with a first-order valve
    // following the requested force. Feed-forward adds tau * jerk / K.
    // Place nominal horizontal poles at omega=1.85 rad/s, damping 0.70.
    const K=1.35,omega=1.85,damping=.7,j=ref.horizontalJerk[key];
    const tau=ref.acceleration[key]*j>0?params.valveRiseTime:params.valveFallTime;
    return axis(key,K,omega**2/K)+bias[key]+(2*damping*omega/K-1)*(ref.velocity[key]-t.velocity[key])+
      (valveLead?tau*j/K:0);
  }
  const x=horizontal('x'),z=horizontal('z'),y=axis('y',3.3,1.33);
  const yaw=t.headingDeg*Math.PI/180,c=Math.cos(yaw),s=Math.sin(yaw);
  const steer=g.active?limit(1.7*wrap(heading-g.headingTargetRad)/.8,.74):0;
  return {throttle:stick((s*x+c*z)/10),roll:stick((c*x-s*z)/7),lift:stick(y/params.climbRateMps),steer:stick(steer)};
}

// Alternative final approach. Keep G armed and request descent and
// lateral motion through ordinary pilot inputs, right up to first load.
// The public Q path owns braking, ground handoff and valve closure.
function guidedDescent(t,deck,params,bias){
  if(t.contactCount>0)return {lift:-.35};
  const {position:p,velocity:v}=t;
  const gap=Math.max(0,p.y-deck.y-.65);
  const speed=Math.min(params.climbRateMps*.68,1.95,.33+.72*gap);
  const x=1.26*(deck.x-p.x)+bias.x-.38*v.x;
  const z=1.26*(deck.z-p.z)+bias.z-.38*v.z;
  const yaw=t.headingDeg*Math.PI/180,c=Math.cos(yaw),s=Math.sin(yaw);
  return {lift:stick(-speed/params.climbRateMps),throttle:stick((s*x+c*z)/10),roll:stick((c*x-s*z)/7)};
}

export class AirPilot{
  constructor(sim,plan,world=new CityAirspace(sim.getWorldGeometry())){
    this.sim=sim;this.plan=plan;this.world=world;
    this.t=sim.telemetry();
    this.initial={energyKWh:this.t.energyKWh,gas:this.t.onboardGasConsumedKg,external:this.t.externalGasSuppliedKg};
    this.bias={x:0,z:0};
    this.gateLog=[];this.crossing=null;
    this.steps=0;this.phase=plan.arc?'hop':'lift';this.airborneSteps=0;this.heading=this.t.headingDeg*Math.PI/180;this.index=0;this.startStep=0;this.input={};
    this.holdSteps=0;this.touchdown=null;this.completed=false;this.reason=null;
    this.bumpSteps=0;this.bumpImpulseNs=0;this.peakWheelLoadN=0;
    this.history=[];this.events=[];this.travelM=0;this.peakM=0;this.minLift=Infinity;
    this.peakTrackM=0;this.peakTimeErrorM=0;this.rms2=0;this.rmsN=0;
    this.peakTiltDeg=0;this.peakSpeedMps=0;this.progressM=0;
    this.recordSample();
  }
  get segment(){return this.plan.segments[this.index];}
  get elapsedS(){return this.steps*stepS;}
  get phaseTimeS(){return (this.steps-this.startStep)*stepS;}
  event(name,detail={}){
    this.events.push({name,step:this.steps,phase:this.phase,segment:this.index,...detail});
  }
  enter(phase){
    this.phase=phase;this.startStep=this.steps;this.holdSteps=0;this.event(phase);
  }
  beforeStep(){
    if(this.reason)throw Error('Air pilot finished');
    if(!this.steps){
      this.sim.setStabilizationMode('level');this.sim.setMode('hover');this.event(this.phase);
    }
    if(this.phase==='hop'){
      if(this.steps%inputPeriod===0){
        const ref=arcSample(this.plan.arc,this.elapsedS+inputPeriod*stepS*.5);
        this.input=guide(this.t,ref,this.heading,this.sim.params,this.bias,this.plan.settings.valveLead);
      }
      return this.input;
    }
    if(this.phase==='land'){
      if(this.plan.settings.landing==='guided'){
        if((this.steps-this.startStep)%inputPeriod===0||this.t.contactCount)
          this.input=guidedDescent(this.t,this.plan.goal.ground,this.sim.params,this.bias);
        return this.input;
      }
      if(this.startStep===this.steps)this.sim.startManeuver('land');
      return {};
    }
    if(this.phase==='stop')return {brake:1};
    if((this.steps-this.startStep)%inputPeriod===0){
      const ref=sampleMotion(this.segment,this.phaseTimeS+inputPeriod*stepS*.5);
      const d=this.plan.segments.slice(this.index).find(s=>Math.hypot(s.dir.x,s.dir.z)>.01)?.dir;
      const heading=d?Math.atan2(d.x,d.z):this.t.headingDeg*Math.PI/180;
      this.input=guide(this.t,ref,heading,this.sim.params,this.bias);
    }
    return this.input;
  }
  afterStep(t){
    if(this.reason)return;
    const last=this.t;this.t=t;this.steps++;
    const speed=norm(t.velocity),p=t.position;
    const {start,goal,settings}=this.plan;
    if(!t.contactCount)this.airborneSteps++;
    this.travelM+=distance(p,last.position);this.peakSpeedMps=Math.max(this.peakSpeedMps,speed);
    this.peakTiltDeg=Math.max(this.peakTiltDeg,tilt(t.quaternion));
    this.peakM=Math.max(this.peakM,p.y);
    this.minLift=Math.min(this.minLift,t.controlAuthority.balancedLiftMaxN/t.controlAuthority.weightN);
    if(t.fault)return this.finish('solver-fault');
    // Inspect all solver slices. A tyre's compression stop bears against
    // its own support under load. A side strike, different object or body
    // contact is an obstacle even when the last substep is already clear.
    const ledger=t.integration?.contactLedger;
    if(ledger?.obstacleContact||!ledger&&t.rigidContactCount>0){
      this.event('collision',ledger?.obstacleContact??{});
      return this.finish('obstacle-contact');
    }
    if(ledger?.wheelStopEquations){
      this.bumpSteps++;
      this.bumpImpulseNs+=ledger.normalImpulseNs;
    }
    for(const wheel of t.wheelStates)this.peakWheelLoadN=Math.max(this.peakWheelLoadN,wheel.normalLoadN);

    if(this.elapsedS>=limits.maxSeconds)return this.finish('timeout');
    if(this.phase!=='stop'){
      if(t.energyKWh<=1e-8)return this.finish('battery-empty');
      if(t.controlAuthority.balancedLiftMaxN<t.controlAuthority.weightN)return this.finish('low-lift');
      if(this.peakTiltDeg>limits.maxBankDeg)return this.finish('attitude');
      if(p.y>settings.ceilingM)return this.finish('ceiling-breach');
      const floor=this.phase==='lift'||this.phase==='hop'?start.ground.y:this.phase==='land'?goal.ground.y:-Infinity;
      const hit=this.world.hit(last.position,p,AIRFRAME_RADIUS_M,{floor});
      if(hit){this.event('proximity',{hit});return this.finish('proximity');}
    }
    if(this.phase==='hop'){
      const ref=arcSample(this.plan.arc,this.elapsedS);
      if(!t.contactCount)this.accumulateBias(ref.position);
      // Measure distance to the spatial path independently of time error.
      let best=Infinity;
      for(const [index,line] of this.plan.segments.entries()){
        const {s,m}=crossTrack(p,line);
        if(m>=best)continue;
        best=m;this.index=index;this.progressM=line.prefixM+s;
      }
      this.trackError(best,distance(ref.position,p));
      if(t.contactCount&&this.airborneSteps){
        if(this.elapsedS<.65*this.plan.arc.duration||this.airborneSteps<1.6*hz||this.peakM-start.ground.y<1.8)
          return this.finish('unplanned-contact');
        this.event('flare',{position:{...p}});
        this.enter('land');
      }else if(this.elapsedS>this.plan.durationS+2)return this.finish('landing-timeout');
      else if(this.elapsedS>1&&!this.airborneSteps)return this.finish('no-takeoff');
    }
    if(this.phase==='land'||this.phase==='stop'){
      if(this.phase==='land'&&!t.contactCount&&settings.landing==='guided')this.accumulateBias(goal.ground);
      const error=horizontal(p,goal.ground);
      if(!this.touchdown&&t.contactCount){
        this.touchdown={step:this.steps,position:{...p},verticalMps:last.velocity.y,errorM:error,
          normalMps:Math.min(...t.wheelStates.filter(w=>w.contact).map(w=>w.contactNormalSpeedMps))};
        this.event('touchdown',{...this.touchdown});
        if(this.touchdown.normalMps < -limits.maximumTouchdownMps)return this.finish('hard-landing');
      }
      if(t.mode==='drive'&&this.phase==='land')this.enter('stop');
      if(error>limits.terminalToleranceM)return this.finish('missed-pad');
      if(this.phase==='stop'){
        const stable=isSupported(t)&&speed<.25&&Math.abs(p.y-goal.ground.y-.60)<.2&&
          t.wheelStates.every(w=>w.contactObjectId===goal.support&&w.normalLoadN>0);
        this.holdSteps=stable?this.holdSteps+1:0;
        if(this.holdSteps>=limits.stableSeconds*hz)return this.finish('arrived');
      }
      if(this.phaseTimeS>15)return this.finish('landing-timeout');
    }else if(this.phase!=='hop'){
      if(this.phase==='transit'&&t.contactCount)return this.finish('unplanned-contact');
      const line=this.segment,ref=sampleMotion(line,this.phaseTimeS);
      if(line.passage){
        const tracker=this.crossing??=new GatePass(line.passage);
        if(!tracker.reason){
          const wasInside=tracker.entry,wasCentered=tracker.center;
          tracker.advance(last.position,p,this.steps,stepS);
          const code=line.passage.gate.code;
          if(!wasInside&&tracker.entry)this.event('gate-entry',{code,sample:tracker.entry});
          if(!wasCentered&&tracker.center)this.event('gate-center',{code,sample:tracker.center});
          if(tracker.reason){
            if(tracker.reason!=='passed')return this.finish(tracker.reason);
            this.gateLog.push(tracker.result());
            this.event('gate-exit',{code,sample:tracker.exit,marginM:tracker.minMarginM});
          }
        }
      }
      if(!t.contactCount)this.accumulateBias(ref.position);
      const {s,m}=crossTrack(p,line),timeError=distance(p,ref.position);
      this.progressM=line.prefixM+s;
      this.trackError(m,timeError);
      if(this.phaseTimeS>=line.duration){
        if(distance(p,line.b)<.2&&speed<.27){
          if(line.passage&&this.crossing?.reason!=='passed')return this.finish('gate-missed');
          this.crossing=null;
          this.event('fix',{position:{...p},timeError});
          if(this.index+1===this.plan.segments.length){
            this.progressM=this.plan.distanceM;this.enter('land');
          }else{this.index++;this.enter('transit');}
        }else if(this.phaseTimeS>=line.duration+limits.maxSegmentWaitS)return this.finish('tracking-timeout');
      }
    }
    if(this.steps%12===0)this.recordSample();
  }
  trackError(m,timeError){
    this.peakTrackM=Math.max(this.peakTrackM,m);
    this.peakTimeErrorM=Math.max(this.peakTimeErrorM,timeError);
    this.rms2+=m*m;this.rmsN++;
  }
  accumulateBias(ref){
    // Bounded integral of tracking error rejects sustained crosswinds.
    // Freeze each component when the axis is already at its stick limit.
    if(Math.abs(this.input.throttle)>.985||Math.abs(this.input.roll)>.985)return;
    for(const k of ['x','z'])this.bias[k]=limit(this.bias[k]+.25*(ref[k]-this.t.position[k])*stepS,1.35);
  }
  recordSample(){
    const t=this.t;
    this.history.push({step:this.steps,p:{...t.position},phase:this.phase,segment:this.index,progressM:this.progressM,
      speed:norm(t.velocity),track:['lift','transit','hop'].includes(this.phase)?crossTrack(t.position,this.segment).m:null,
      tilt:tilt(t.quaternion),available:t.usableGasKg,tankKg:t.gasMass,pressureBar:t.pressureBar,energyKWh:t.energyKWh});
  }
  finish(reason){
    if(this.reason)return;
    if(reason==='arrived'&&this.plan.settings.via?.length>this.gateLog.length)reason='gate-missed';
    this.completed=reason==='arrived';this.reason=reason;this.event(reason);
    if(this.history.at(-1).step!==this.steps)this.recordSample();
  }
  report(){
    const t=this.t;
    return {completed:this.completed,reason:this.reason,phase:this.phase,steps:this.steps,elapsedS:this.elapsedS,
      ...(this.plan.settings.via?{gates:this.gateLog.slice(),inGate:this.crossing?.entry&&!this.crossing.exit?this.crossing.result():null}:{}),
      segment:this.index,progressM:this.progressM,travelM:this.travelM,peakM:this.peakM,peakSpeedMps:this.peakSpeedMps,
      airborneS:this.airborneSteps/hz,remainingKg:t.usableGasKg,tankKg:t.gasMass,pressureBar:t.pressureBar,
      bumpSteps:this.bumpSteps,bumpImpulseNs:this.bumpImpulseNs,peakWheelLoadN:this.peakWheelLoadN,
      peakTiltDeg:this.peakTiltDeg,minLiftToWeight:Number.isFinite(this.minLift)?this.minLift:null,
      peakTrackM:this.peakTrackM,peakTimeErrorM:this.peakTimeErrorM,rmsTrackM:Math.sqrt(this.rms2/Math.max(1,this.rmsN)),
      errorM:horizontal(t.position,this.plan.goal.ground),speedMps:norm(t.velocity),touchdown:this.touchdown,
      electricityWh:(this.initial.energyKWh-t.energyKWh)*1000,gasKg:t.onboardGasConsumedKg-this.initial.gas,
      externalKg:t.externalGasSuppliedKg-this.initial.external,contacts:t.contactCount};
  }
}
export function previewAirRoute(sim,destination,settings,{onPlan,onProgress}={}){
  const world=new CityAirspace(sim.getWorldGeometry());
  const plan=planAirRoute(sim,destination,settings,world);
  onPlan?.(plan);
  const pilot=new AirPilot(sim,plan,world);
  while(!pilot.reason){
    const controls=pilot.beforeStep();
    const t=sim.advanceFixed(controls,stepS);
    pilot.afterStep(t);
    if(pilot.steps%240===0)onProgress?.(pilot.report());
  }
  return {plan,report:pilot.report(),history:pilot.history,events:pilot.events};
}
