import {Quaternion,Vec3} from './vendor/cannon-es.js';
import {PHYSICS_HZ} from './physics.js';
import {GEAR} from './range-ground.js';
import {validateSensors} from './frame-sensing.js';

const clip=(x,a,b)=>Math.max(a,Math.min(b,x));
const unitY=new Vec3(0,1,0);
const I=()=>({x:0,y:0,z:0,w:1});
const zero=()=>({x:0,y:0,z:0});
const axes=['x','y','z'];
export const RANGE=Object.freeze({x:17,zMin:-16,zMax:58,top:24,padM:2.55,
  normalMps:1.4,slideMps:1.15,angleDeg:8,timeoutS:42,dwellS:.6,preloadS:1,
  originZ:-38,dt:1/PHYSICS_HZ});
export const TEST_PLANS=Object.freeze({
  hop:{mode:'finite',control:'level',x:0,z:3,height:1.1,duration:3.3},
  traverse:{mode:'bench',control:'vector',x:4,z:16,height:3,duration:7},
  return:{mode:'finite',control:'level',x:0,z:0,height:1.5,duration:3.2},
  survey:{mode:'bench',control:'manual',x:0,z:12,height:3,duration:10},
  drop:{mode:'bench',control:'drop',x:0,z:0,height:.35,duration:2}
});
const finite=(x,a,b,label)=>{
  if(!Number.isFinite(x)||x<a||x>b)throw RangeError('field '+label);
  return x;
};
export function flightPlan(source,design){
  if(!source||typeof source!=='object'||Array.isArray(source))throw RangeError('field source');
  const {mode,control,x,z,height,duration,wind=0,loss=null,drop={}}=source;
  if(!['bench','finite'].includes(mode)||!['level','vector','manual','drop'].includes(control))
    throw RangeError('field controller');
  const free=control==='drop';
  const ok=loss==null||typeof loss==='object'&&Number.isInteger(loss.step)&&
    loss.step>=0&&loss.step<RANGE.timeoutS*PHYSICS_HZ&&
    design.nozzles.some(n=>n.id===loss.id)&&Number.isFinite(loss.scale)&&loss.scale>=0&&loss.scale<=1;
  if(!ok||free&&loss)throw RangeError('field fault');
  const program={
    mode,control,x:finite(x,-12,12,'x'),z:finite(z,-10,48,'z'),
    height:finite(height,free?0:.4,free?2:12,'height'),
    duration:finite(duration,2,30,'duration'),wind:finite(wind,-16,16,'crosswind'),
    loss:loss?{step:loss.step,id:loss.id,scale:loss.scale}:null
  };
  if(source.sensors!=null&&!free)program.sensors=validateSensors(source.sensors,design,'hold');
  if(free){
    const {pitch=0,roll=0,vx=0,vz=0,yawRate=0}=drop;
    program.drop={pitch:finite(pitch,-20,20,'pitch'),roll:finite(roll,-20,20,'roll'),
      vx:finite(vx,-8,8,'vx'),vz:finite(vz,-8,8,'vz'),yawRate:finite(yawRate,-1,1,'yaw rate')};
    program.x=program.z=0;
  }
  return program;
}

// Both controllers follow exactly the same analytic target. Horizontal
// minimum-jerk quintic and a symmetric sextic height arch. The first two
// derivatives of each coordinate vanish at lift and touchdown.
export function targetAt(plan,t){
  const T=plan.duration,u=clip(t/T,0,1),v=1-u,m=u*v;
  const phase=u*u*u*(10+u*(-15+6*u)),speed=30*m*m/T,accel=60*m*(1-2*u)/(T*T);
  const amplitude=64*plan.height;
  return {
    position:{x:plan.x*phase,y:GEAR.extensionM+amplitude*m*m*m,z:plan.z*phase},
    velocity:{x:plan.x*speed,y:3*amplitude*m*m*(1-2*u)/T,z:plan.z*speed},
    acceleration:{x:plan.x*accel,y:6*amplitude*m*(1-5*m)/(T*T),z:plan.z*accel}
  };
}
function fromVertical(a,g,amount){
  const slope=Math.min(1,Math.tan(18*Math.PI/180)*(g+a.y)/Math.max(.001,Math.hypot(a.x,a.z)));
  const n=new Vec3(amount*slope*a.x,g+a.y,amount*slope*a.z);n.normalize();
  const q=new Quaternion().setFromVectors(unitY,n);
  return {x:q.x,y:q.y,z:q.z,w:q.w};
}
export const TRACKING=Object.freeze({kp:4.4,kd:3.8,maxHorizontal:4});
export function guidance(plan,t,desired,gravity,time,valveTime){
  const tracking=zero();
  for(const k of axes){
    const p=desired.position[k]-t.position[k],v=desired.velocity[k]-t.velocity[k];
    tracking[k]=desired.acceleration[k]+p*TRACKING.kp+v*TRACKING.kd;
  }
  tracking.y=clip(tracking.y,-6,5.8);
  const scale=TRACKING.maxHorizontal/Math.max(TRACKING.maxHorizontal,Math.hypot(tracking.x,tracking.z));
  tracking.x*=scale;tracking.z*=scale;
  // Low-frequency group delay of the attitude loop, plus valve lag.
  // Advance only our known manoeuvre, never measurements or the plant.
  // Remove the tilt request ahead of touchdown so the actual body has
  // time to arrest its rotation before the opposite feet touch.
  let quaternion=I();
  if(plan.control==='vector'){
    const preview=targetAt(plan,time+7/16+valveTime);
    const gate=clip((plan.duration-time-1)/.6,0,1);
    const amount=gate*gate*(3-2*gate)*clip((preview.position.y-GEAR.extensionM)/.35,0,1);
    const lead={};
    for(const k of axes)lead[k]=tracking[k]-desired.acceleration[k]+preview.acceleration[k];
    lead.y=clip(lead.y,-6,5.8);
    quaternion=fromVertical(lead,gravity,amount);
  }
  return {pose:{position:desired.position,quaternion},tracking};
}

export function manualReference(t,input,setpoint,landing,braking={}){
  const at=(k,min,max,rate)=>clip(setpoint[k]+input[k]*rate*RANGE.dt,min,max);
  const velocity=zero();
  let position;
  if(landing){
    position={x:setpoint.x,z:setpoint.z,y:Math.max(.94,t.position.y-.08)};
    velocity.y=-clip((t.position.y-.88)*1.45,.18,2.2);
  }else{
    position={x:at('x',-14,14,4),y:at('y',1.5,18,2.5),z:at('z',-12,53,5)};
    // Bound pilot command lead, not the vehicle's position or momentum.
    for(const k of axes)if(input[k])position[k]=clip(position[k],t.position[k]-1.8,t.position[k]+1.8);
    for(const k of axes)velocity[k]=(position[k]-setpoint[k])*PHYSICS_HZ;
    // Do not create a velocity impulse if the command lead limiter engaged
    // while a saturated or failed craft continued moving past its reference.
    for(const k of axes){
      velocity[k]=clip(velocity[k],-5,5);
      if(input[k])braking[k]=true;
      else if(braking[k]){
        // Brake on measured velocity first. Capture the hold point only
        // at low speed, so a long braking distance cannot command a
        // return flight to the key-release position.
        position[k]=t.position[k];velocity[k]=0;
        if(Math.abs(t.velocity[k])<.12)braking[k]=false;
      }
    }
  }
  return {position,velocity,acceleration:zero()};
}
