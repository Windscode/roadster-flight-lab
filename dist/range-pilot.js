import {TRACKING,RANGE} from './range-program.js';
import {FIELD_AIR} from './range-ground.js';
import {footDistance} from './range-flight.js';
import {valveSlice} from './nozzle-supply.js';

// Display only. Approximate a level article, holding command through the
// driver's release time, then letting the position servo brake. Use the
// two signed trim budgets independently. This ignores the cost of holding
// attitude, future faults and changes in pressure. Never writes a setpoint.
export function releaseCue(trial,delay=.2){
  const {t,plan,setpoint,lastInput:input,sim}=trial;
  if(!trial.manual||!trial.lift||trial.landing||!trial.active)return null;
  const dx=plan.x-t.position.x,dz=plan.z-t.position.z;
  const speed=Math.hypot(t.velocity.x,t.velocity.z);
  const inside=footDistance(t,plan)<RANGE.padM-.12;
  const ready=inside&&speed<.25&&t.gear.tiltDeg<5;
  const moving=Math.hypot(input.x,input.z)>.03;
  const cue={dx,dz,speed,inside,ready,moving,brake:false,projected:null};
  if(t.gear.tiltDeg>6||plan.mode!=='bench'||plan.loss||plan.sensors&&plan.sensors.source!=='truth')return cue;
  const axes=['x','z'].map(k=>{
    let pos=0,neg=0,a=0,b=0;
    for(const [i,n] of trial.design.nozzles.entries()){
      const d=n.direction[k];
      if(Math.abs(d)<.9999)continue;
      const valve=t.nozzles[i];
      if(d>0){pos+=valve.nextMaxN;a+=valve.valveEndN;}
      else{neg+=valve.nextMaxN;b+=valve.valveEndN;}
    }
    return {pos,neg,a,b,k,p:t.position[k],v:t.velocity[k],aim:setpoint[k],target:plan[k],stopping:!!trial.braking[k],
      wind:k==='x'?plan.wind:0,rate:input[k]*(k==='x'?4:5),
      lo:k==='x'?-14:-12,hi:k==='x'?14:53};
  });
  if(axes.some(u=>Math.min(u.pos,u.neg)<1))return cue;
  const dt=4*RANGE.dt,m=t.massKg;
  let stable=0;
  const clip=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  for(let i=0;i<240;i++){
    for(const u of axes){
      const v=i*dt<delay?u.rate:0;
      let next=v?clip(clip(u.aim+v*dt,u.lo,u.hi),u.p-1.8,u.p+1.8):u.aim;
      let desired=clip((next-u.aim)/dt,-5,5);
      if(v)u.stopping=true;
      else if(u.stopping){
        next=u.p;desired=0;
        if(Math.abs(u.v)<.12)u.stopping=false;
      }
      u.accel=(next-u.p)*TRACKING.kp+(desired-u.v)*TRACKING.kd;
      u.aim=next;
    }
    const f=TRACKING.maxHorizontal;
    const factor=f/Math.max(f,Math.hypot(axes[0].accel,axes[1].accel));
    const drag=.5*FIELD_AIR.density*FIELD_AIR.dragAreaM2*Math.hypot(axes[0].v-plan.wind,axes[1].v);
    for(const u of axes){
      const demand=u.accel*factor*m;
      const a=valveSlice(u.a,demand,u.pos,dt,sim.params);
      const b=valveSlice(u.b,-demand,u.neg,dt,sim.params);
      u.a=a.endN;u.b=b.endN;
      const dv=(a.meanN-b.meanN-drag*(u.v-u.wind))*dt/m;
      u.p+=(u.v+dv*.5)*dt;u.v+=dv;
    }
    // Report the first stop, before the position loop can reverse.
    if(i*dt>delay&&Math.hypot(axes[0].v,axes[1].v)<.19){
      if(++stable>=2)break;
    }else stable=0;
  }
  if(!stable)return cue;
  const [x,z]=axes;
  const cross=Math.hypot(x.target-x.p,z.target-z.p);
  cue.projected={x:x.p,z:z.p,offsetM:cross};
  const approach=input.x*dx+input.z*dz;
  cue.brake=moving&&speed>.24&&(cross<.4||approach>0&&input.x*(x.target-x.p)+input.z*(z.target-z.p)<=0);
  return cue;
}
