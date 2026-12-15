// A co-located optical target and virtual IMU, fixed to the mounting frame.
// Only RigSensors sees simulated motion. DelayedObserver receives delivered
// samples, the known lever arm, gravity and the declared start at rest.
import {Vec3,Quaternion} from './vendor/cannon-es.js';
import {DEFAULT_PARAMS,PHYSICS_HZ} from './physics.js';

export const OPTICAL_STRIDE=6;
const dt=1/PHYSICS_HZ,rad=Math.PI/180,gravity=new Vec3(0,-DEFAULT_PARAMS.gravity,0);
const vec=o=>new Vec3(o.x,o.y,o.z);
const xyz=v=>[v.x,v.y,v.z];
const plain=v=>({x:v.x,y:v.y,z:v.z});
const pose=q=>({...plain(q),w:q.w});
const quat=q=>new Quaternion(q.x,q.y,q.z,q.w);
const unit=q=>{q.normalize();return q;};
const exp=v=>{
  const angle=v.length();
  return angle>1e-15?new Quaternion().setFromAxisAngle(v.scale(1/angle),angle):new Quaternion();
};
function rotation(q){
  const v=vec(q),s=v.length();
  return s>1e-15?v.scale((q.w<0?-2:2)*Math.atan2(s,Math.abs(q.w))/s):new Vec3();
}

export const SENSOR_NOISE=Object.freeze({
  // Per-axis standard deviations per sample and per-trial constant bias.
  exact:Object.freeze({positionM:0,angleDeg:0,forceMps2:0,rateDegS:0,forceBiasMps2:0,rateBiasDegS:0}),
  lab:Object.freeze({positionM:.01,angleDeg:.12,forceMps2:.08,rateDegS:.15,forceBiasMps2:.025,rateBiasDegS:.08}),
  rough:Object.freeze({positionM:.035,angleDeg:.6,forceMps2:.28,rateDegS:.6,forceBiasMps2:.15,rateBiasDegS:.55})
});

function noise(seed){
  let x=seed>>>0;
  const uniform=()=>{
    x^=x<<13;x^=x>>>17;x^=x<<5;
    return ((x>>>0)+.5)/4294967296;
  };
  const normal=()=>Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform());
  return sigma=>new Vec3(sigma*normal(),sigma*normal(),sigma*normal());
}

export const lostExposure=(step,gap)=>!!gap&&step>=gap.startStep&&step<gap.startStep+gap.durationSteps;

function pointMotion(t,r){
  const q=quat(t.quaternion),arm=q.vmult(r);
  return {q,p:vec(t.position).vadd(arm),v:vec(t.velocity).vadd(vec(t.angularVelocity).cross(arm))};
}

export class RigSensors{
  constructor(r,config,initial){
    this.r=vec(r);this.config=config;
    this.previous=pointMotion(initial,this.r);
    this.queue=[];this.dropped=0;
    this.spec=SENSOR_NOISE[config.noise];
    // Model the noisy instrument link as Float32, then normalize the
    // received attitude. Keep the ideal reference at full precision.
    this.channel=config.noise==='exact'?x=>x:Math.fround;
    this.imuNoise=noise(config.seed^0x296a4bc7);
    this.opticalNoise=noise(config.seed^0x7d2b8131);
    this.biasG=this.imuNoise(this.spec.rateBiasDegS*rad);
    this.biasA=this.imuNoise(this.spec.forceBiasMps2);
  }
  sample(t){
    const now=pointMotion(t,this.r),old=this.previous,n=this.spec;
    const {step}=t,{delaySteps,blackout}=this.config;
    // Completed interval only. These are equivalent midpoint samples of
    // the point's motion, including tangential and centripetal acceleration.
    const turn=rotation(old.q.conjugate().mult(now.q));
    const mid=old.q.mult(exp(turn.scale(.5)));
    const rate=turn.scale(PHYSICS_HZ).vadd(this.biasG).vadd(this.imuNoise(n.rateDegS*rad));
    const accel=now.v.vsub(old.v).scale(PHYSICS_HZ).vsub(gravity);
    const force=mid.conjugate().vmult(accel).vadd(this.biasA).vadd(this.imuNoise(n.forceMps2));
    this.previous=now;
    if(step%OPTICAL_STRIDE===0){
      // A lost exposure still advances the random stream. Two conditions
      // on identical motion share every retained sample outside the gap.
      const p=now.p.vadd(this.opticalNoise(n.positionM));
      const q=now.q.mult(exp(this.opticalNoise(n.angleDeg*rad)));
      if(lostExposure(step,blackout))this.dropped++;
      else {
        const transmitted=unit(new Quaternion(...[...xyz(q),q.w].map(this.channel)));
        this.queue.push([step,step+delaySteps,...xyz(p).map(this.channel),...xyz(transmitted),transmitted.w]);
      }
    }
    const fix=this.queue[0]?.[1]===step?this.queue.shift():null;
    return {step,imu:[...xyz(rate),...xyz(force)].map(this.channel),fix};
  }
}

function predict(s,imu){
  const turn=new Vec3(imu[0],imu[1],imu[2]).scale(dt);
  const specific=new Vec3(imu[3],imu[4],imu[5]);
  const a=s.q.mult(exp(turn.scale(.5))).vmult(specific).vadd(gravity);
  const q=unit(s.q.mult(exp(turn)));
  return {q,p:s.p.vadd(s.v.scale(dt)).vadd(a.scale(.5*dt*dt)),v:s.v.vadd(a.scale(dt))};
}

// A fixed-gain alpha-beta observer at regular spacing. For a gap T, the
// constant-velocity error transition has repeated pole exp(-T/tau).
function correct(s,p,q,T,tau){
  const pole=Math.exp(-T/tau),beta=(1-pole)**2,alpha=1-pole*pole;
  const residual=p.vsub(s.p),turn=rotation(s.q.conjugate().mult(q));
  return {p:s.p.vadd(residual.scale(alpha)),v:s.v.vadd(residual.scale(beta/T)),
    q:unit(s.q.mult(exp(turn.scale(1-pole))))};
}

function atOrigin(position,velocity,q,omega){
  return {position:plain(position),velocity:plain(velocity),quaternion:pose(q),angularVelocity:plain(omega)};
}
const numbers=(v,n)=>Array.isArray(v)&&v.length===n&&Array.from(v).every(Number.isFinite);

export class DelayedObserver{
  constructor(r,{delaySteps,responseMs,armMode='body'},initialOrigin={x:0,y:0,z:0}){
    // Known survey coordinate at rest. Field and bench runs both start
    // level with zero rates, but only the free-space bench starts at Y=0.
    this.rotateArm=armMode==='body';
    this.r=vec(r);this.delay=delaySteps;this.tau=responseMs*.001;
    this.step=0;this.fixStep=0;this.fixes=0;this.spinRisk=0;this.lastTurn=0;
    this.optical=atOrigin(vec(initialOrigin),new Vec3(),new Quaternion(),new Vec3());
    this.ring=Array(delaySteps+1);
    this.ring[0]={state:{p:this.r.vadd(vec(initialOrigin)),q:new Quaternion(),v:new Vec3()},turn:0,imu:[0,0,0,0,0,0]};
  }
  slot(step){return this.ring[step%this.ring.length];}
  advance({step,imu,fix}){
    if(step!==this.step+1||!numbers(imu,6))throw RangeError('Invalid IMU sequence');
    if(fix!==null&&(!numbers(fix,9)||fix[0]%OPTICAL_STRIDE||fix[0]<=this.fixStep||
      fix[0]!==step-this.delay||fix[1]!==step||Math.abs(Math.hypot(...fix.slice(5))-1)>1e-8))
      throw RangeError('Invalid optical sequence');
    const last=this.slot(this.step);
    this.step=step;
    this.ring[step%this.ring.length]={imu:imu.slice(),state:predict(last.state,imu),
      turn:last.turn+Math.hypot(imu[0],imu[1],imu[2])*dt};
    if(fix)this.accept(fix);
    return this.read();
  }
  accept([capture,,x,y,z,qx,qy,qz,qw]){
    const p=new Vec3(x,y,z),q=new Quaternion(qx,qy,qz,qw);
    const T=(capture-this.fixStep)*dt,s=this.slot(capture);
    // Held optical position and attitude, with finite differences between
    // actual exposure times. No velocity or angular rate from the plant.
    // The calibration counterexample only zeros the starting offset.
    // The transducer stays at the actual part centre in both experiments.
    const o=p.vsub(this.rotateArm?q.vmult(this.r):this.r);
    const v=o.vsub(vec(this.optical.position)).scale(1/T);
    const w=rotation(q.mult(quat(this.optical.quaternion).conjugate())).scale(1/T);
    this.optical=atOrigin(o,v,q,w);
    if(s.turn-this.lastTurn>=Math.PI)this.spinRisk++;
    this.fixStep=capture;this.fixes++;this.lastTurn=s.turn;
    // Correct the saved state at acquisition, then propagate only already
    // received IMU samples. Previously emitted outputs are never rewritten.
    s.state=correct(s.state,p,q,T,this.tau);
    for(let i=capture+1;i<=this.step;i++){
      const row=this.slot(i);
      row.state=predict(this.slot(i-1).state,row.imu);
    }
  }
  read(){
    const {state:s,imu}=this.slot(this.step);
    const arm=this.rotateArm?s.q.vmult(this.r):this.r;
    const w=s.q.vmult(new Vec3(imu[0],imu[1],imu[2]));
    const v=this.rotateArm?s.v.vsub(w.cross(arm)):s.v;
    return {optical:structuredClone(this.optical),fusion:atOrigin(s.p.vsub(arm),v,s.q,w),
      fixStep:this.fixStep,ageSteps:this.step-this.fixStep,fixes:this.fixes,spinRisk:this.spinRisk};
  }
}

export function estimateErrors(estimate,actual){
  const dq=quat(estimate.quaternion).conjugate().mult(quat(actual.quaternion));
  return {positionM:vec(estimate.position).distanceTo(actual.position),
    velocityMps:vec(estimate.velocity).distanceTo(actual.velocity),
    angleDeg:rotation(dq).length()/rad,rateRadS:vec(estimate.angularVelocity).distanceTo(actual.angularVelocity)};
}
