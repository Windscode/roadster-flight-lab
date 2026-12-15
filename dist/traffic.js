import {Vec3,Box,Material,Quaternion} from './vendor/cannon-es.js';
import {MomentumBody} from './vehicle-momentum.js';
import {LANES} from './traffic-path.js';
import {TRAFFIC_SPEC} from './traffic-spec.js';

const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
const V=(x=0,y=0,z=0)=>new Vec3(x,y,z);
const X=V(1),Y=V(0,1),Z=V(0,0,1);
const material=new Material({friction:.4,restitution:.035});
const SCHEMA='roadster.vesper-traffic';
const counts=[7,7,2,2],offsets=[76,-162,24,-97];
const definitions=LANES.flatMap((lane,j)=>Array.from({length:counts[j]},(_,i)=>{
  const bus=j%2===0&&i%4===1;
  return {id:'service-'+j+'-'+i,kind:bus?'shuttle':'sedan',lane,
    start:offsets[j]+i*lane.length/counts[j],cruise:(bus?10.7:11.5)+(i*7+j*3)%4*.35};
}));

// Reduced traffic model. Each vehicle is a free 6-DOF body. Four unilateral
// springs support it. Lateral slip damping and a longitudinal force request
// share a friction circle at each contact. No path lock or velocity servo.
function buildCar(def){
  const {id,kind,lane,start}=def,spec=TRAFFIC_SPEC[kind];
  const bus=kind==='shuttle',mass=bus?3850:1710,cg=bus?.91:.61;
  const p=lane.sample(start);
  const body=new MomentumBody({mass,material,linearDamping:0,angularDamping:0,
    collisionFilterGroup:6,collisionFilterMask:7,allowSleep:false});
  body.userData={id,kind:'traffic',vehicle:kind};
  const hull=(lo,hi,width,length,z=0)=>body.addShape(new Box(V(width/2,(hi-lo)/2,length/2)),V(0,(hi+lo)/2-cg,z));
  const roof=bus?1.16:.85;
  hull(.13,roof,spec.width-.09,spec.length);
  hull(roof,spec.height,spec.width-.24,spec.length*(bus?.95:.64),bus?0:-.18);
  body.position.set(p.x+p.fx*spec.wheelbase*.5,lane.y+cg,p.z+p.fz*spec.wheelbase*.5);
  body.quaternion.setFromEuler(0,Math.atan2(p.fx,p.fz),0);
  const initial=Math.min(7,Math.sqrt(2.2*lane.radius+4*p.turnIn));
  body.velocity.set(initial*p.fx,0,initial*p.fz);
  body.angularVelocity.y=p.curvature*initial;
  body.previousPosition.copy(body.position);body.previousQuaternion.copy(body.quaternion);
  body.updateInertiaWorld(true);
  return {...def,spec,cg,body,steer:Math.atan(spec.wheelbase*p.curvature),brake:0,wheelAngle:0,
    signal:null,stopped:false,strikes:0,impactTime:null};
}

function measure(car){
  const {body:b,lane,spec}=car;
  const left=b.quaternion.vmult(X),up=b.quaternion.vmult(Y),front=b.quaternion.vmult(Z);
  const rearX=b.position.x-front.x*spec.wheelbase*.5,rearZ=b.position.z-front.z*spec.wheelbase*.5;
  const {s,distance}=lane.project(rearX,rearZ);
  const pose=lane.sample(s);
  const speed=b.velocity.x*front.x+b.velocity.z*front.z;
  return {left,up,front,rearX,rearZ,s,distance,pose,speed};
}

// Project another body onto our own lane, including its yaw-dependent
// footprint. Same-lane neighbours reuse the projection from this slice.
function obstacle(car,b,spec,cached){
  const {lane,spec:own,body,reading}=car;
  const dx=b.position.x-body.position.x,dz=b.position.z-body.position.z;
  if(dx*dx+dz*dz>65*65||b.position.y>lane.y+own.height+spec.height*.65||b.position.y<lane.y-.6)return null;
  const p=cached??lane.project(b.position.x,b.position.z);
  const s=p.s+(cached?spec.wheelbase*.5:0),ds=lane.forward(reading.s+own.wheelbase*.5,s);
  if(ds>64||ds<.02)return null;
  const ref=lane.sample(s),front=cached?.front??b.quaternion.vmult(Z);
  const c=Math.abs(front.x*ref.fx+front.z*ref.fz),a=Math.abs(front.x*ref.fz-front.z*ref.fx);
  const halfWidth=.5*(a*spec.length+c*spec.width);
  if(p.distance>own.width*.5+halfWidth+.22)return null;
  return {gap:Math.max(.1,ds-.5*(own.length+c*spec.length+a*spec.width)),
    speed:b.velocity.x*ref.fx+b.velocity.z*ref.fz};
}
const playerSize={length:4.72,width:2.26,height:1.48};

function drive(car,vehicles,sim,dt){
  const {lane,spec,kind,cruise,reading:o}=car;
  const bus=kind==='shuttle';
  const speed=Math.max(0,o.speed),look=2.2+.45*speed;
  const target=lane.sample(o.s+look),dx=target.x-o.rearX,dz=target.z-o.rearZ;
  const curvature=2*(dx*o.left.x+dz*o.left.z)/Math.max(.2,dx*dx+dz*dz);
  const request=clamp(Math.atan(spec.wheelbase*curvature),-.57,.57);
  car.steer+=clamp(request-car.steer,-dt*1.4,dt*1.4);
  // An incident can put a vehicle past its useful steering envelope.
  // Disable propulsion there and let it stop under the tyre limits.
  if(o.distance>3.4||o.up.y<.56||o.front.x*o.pose.fx+o.front.z*o.pose.fz<.32)car.stopped=true;
  car.signal=car.stopped?'hazard':o.pose.turnIn<19?(lane.direction>0?'left':'right'):null;
  const a=bus?1.75:2.2,comfort=2.5;
  const turnSpeed=Math.sqrt((bus?2.15:2.7)*lane.radius);
  const turnLimit=Math.sqrt(turnSpeed**2+2*2.15*Math.max(0,o.pose.turnIn-3));
  const free=Math.min(a*(1-(speed/cruise)**4),2.1*(turnLimit-speed));
  let margin=0;
  function follow(leader){
    if(!leader)return;
    const gap=2+Math.max(0,1.25*speed+speed*(speed-leader.speed)/(2*Math.sqrt(a*comfort)));
    margin=Math.max(margin,(gap/leader.gap)**2);
  }
  if(!car.stopped){
    follow(obstacle(car,sim.body,playerSize));
    for(const other of vehicles){
      if(other===car||other.lane.y!==lane.y)continue;
      if(other.lane!==lane&&!other.stopped&&other.reading.distance<1.8)continue;
      follow(obstacle(car,other.body,other.spec,other.lane===lane?other.reading:null));
    }
  }
  const accel=car.stopped?-o.speed*7:Math.min(free,a*(1-(speed/cruise)**4-margin));
  const bounded=clamp(accel,-7,car.stopped?7:a);
  car.brake=clamp(-bounded/5,0,1);
  if((car.stopped||margin>1)&&speed<.2)car.brake=1;
  // A brake cannot reverse the car. As v tends to zero, taper the request
  // continuously instead of overwriting velocity at a stop.
  return bounded<0?Math.max(bounded,-speed*9):bounded;
}

function roadBelow(car,point,sim){
  if(sim&&(car.stopped||car.reading?.distance>2.5)){
    const hit=sim.traceSurface({x:point.x,y:point.y+.42,z:point.z},{x:0,y:-1,z:0},.65);
    return hit&&hit.normal.y>.7?hit.point.y:null;
  }
  return car.lane.y;
}

function tires(car,sim,dt,command){
  const {body:b,reading:o,cg,spec,lane}=car;
  const mass=b.mass*.25,g=sim.params.gravity,travel=.105;
  const cos=Math.cos(car.steer),sin=Math.sin(car.steer);
  const {left:l,front:f,up:u}=o;
  car.wheelAngle=(car.wheelAngle+o.speed*dt/spec.radius)%(2*Math.PI);
  if(u.y<.2)return;
  const v=b.velocity,w=b.angularVelocity;
  for(const axle of [-1,1]){
    let tx=f.x,tz=f.z;
    if(axle>0){tx=cos*f.x+sin*l.x;tz=cos*f.z+sin*l.z;}
    const norm=Math.max(.001,Math.hypot(tx,tz));tx/=norm;tz/=norm;
    for(const side of [-1,1]){
      const x=side*spec.track*.5,z=axle*spec.wheelbase*.5;
      const rx=x*l.x+z*f.x-cg*u.x,ry=x*l.y+z*f.y-cg*u.y,rz=x*l.z+z*f.z-cg*u.z;
      const point={x:b.position.x+rx,y:b.position.y+ry,z:b.position.z+rz};
      // Both signed routes are level. Off the route, query the static scene
      // below the hub so a vehicle can also leave the elevated deck.
      const roadY=roadBelow(car,point,sim);
      if(roadY===null)continue;
      const compression=travel+roadY-point.y;
      if(compression<=0)continue;
      const vx=v.x+w.y*rz-w.z*ry,vy=v.y+w.z*rx-w.x*rz,vz=v.z+w.x*ry-w.y*rx;
      const normal=mass*clamp(g*compression/travel-1.45*Math.sqrt(g/travel)*vy,0,6*g);
      if(normal===0)continue;
      const slip=vx*tz-vz*tx;
      const longitudinal=mass*command,lat=-mass*slip*25;
      const maxForce=Math.min(1,sim._surfaceMu(point))*normal;
      const ratio=Math.min(1,maxForce/Math.max(1,Math.hypot(longitudinal,lat)));
      const fx=(longitudinal*tx+lat*tz)*ratio,fz=(longitudinal*tz-lat*tx)*ratio;
      b.force.x+=fx;b.force.y+=normal;b.force.z+=fz;
      b.torque.x+=ry*fz-rz*normal;b.torque.y+=rz*fx-rx*fz;b.torque.z+=rx*normal-ry*fx;
    }
  }
}

const vectors=['position','previousPosition','velocity','angularVelocity','quaternion','previousQuaternion'];
const stateKeys=['steer','brake','wheelAngle','signal','stopped','strikes','impactTime'];
function encode(car){
  const state={id:car.id,kind:car.kind};
  for(const k of vectors)state[k]=car.body[k].toArray();
  for(const k of stateKeys)state[k]=car[k];
  return state;
}
function restore(car,value){
  function require(ok){if(!ok)throw Error('Invalid traffic state: '+car.id);}
  require(value?.id===car.id&&value.kind===car.kind);
  for(const k of vectors){
    const a=value[k],quat=k.toLowerCase().includes('quat');
    require(Array.isArray(a)&&a.length===(quat?4:3)&&a.every(Number.isFinite));
    if(quat)require(Math.abs(Math.hypot(...a)-1)<1e-7);
    else require(Math.hypot(...a)<(k==='velocity'||k==='angularVelocity'?500:3000));
    car.body[k].set(...a);
  }
  require(['steer','brake','wheelAngle'].every(k=>Number.isFinite(value[k])));
  require(Math.abs(value.steer)<=.57&&value.brake>=0&&value.brake<=1&&Math.abs(value.wheelAngle)<=2*Math.PI);
  require(typeof value.stopped==='boolean'&&['left','right','hazard',null].includes(value.signal));
  require(Number.isSafeInteger(value.strikes)&&value.strikes>=0);
  require(value.impactTime===null||Number.isFinite(value.impactTime)&&value.impactTime>=0);
  for(const k of stateKeys)car[k]=value[k];
  car.body.updateInertiaWorld(true);
}
export class TrafficFleet{
  constructor(snapshot){
    this.cars=definitions.map(buildCar);
    if(snapshot!==undefined){
      if(snapshot?.schema!==SCHEMA||snapshot.version!==1||!Array.isArray(snapshot.cars)||snapshot.cars.length!==definitions.length)throw Error('Unrecognised traffic scene');
      this.cars.forEach((car,i)=>restore(car,snapshot.cars[i]));
    }
    this.byBody=new Map(this.cars.map(c=>[c.body,c]));
  }
  before(sim,dt){
    for(const car of this.cars)car.reading=measure(car);
    for(const car of this.cars)tires(car,sim,dt,drive(car,this.cars,sim,dt));
  }
  after(sim,dt){
    for(const c of sim.world.contacts){
      if(!c.enabled||c.multiplier*dt<2)continue;
      for(const b of [c.bi,c.bj]){
        const car=this.byBody.get(b);
        if(!car)continue;
        if(car.impactTime===null||sim.simTime-car.impactTime>.45)car.strikes++;
        car.impactTime=sim.simTime;
        if(c.multiplier*dt>car.body.mass*.4)car.stopped=true;
      }
    }
  }
  cameraGeometry(candidates,result){
    for(const b of candidates){
      if(!this.byBody.has(b))continue;
      b.shapes.forEach((shape,index)=>{
        const h=shape.halfExtents,point=b.pointToWorldFrame(b.shapeOffsets[index]);
        result.push({id:b.userData.id+'-'+index,type:'box',kind:'traffic',size:[2*h.x,2*h.y,2*h.z],
          position:point.toArray(),quaternion:b.quaternion.toArray()});
      });
    }
    return result;
  }
  // Use both point speeds, including the case of a stationary Roadster.
  // Do not increase the time scale of the entire city for ordinary passing.
  refine(player,dt,schedule){
    if(player.aabbNeedsUpdate)player.updateAABB();
    const lo=player.aabb.lowerBound,hi=player.aabb.upperBound;
    for(const {body:b,id} of this.cars){
      const v=player.velocity.distanceTo(b.velocity)+2.5*player.angularVelocity.length()+3.3*b.angularVelocity.length();
      if(v<.36)continue;
      const pad=.045+v*dt;
      if(player.position.distanceSquared(b.position)>(pad+7)**2)continue;
      if(b.aabbNeedsUpdate)b.updateAABB();
      const a=b.aabb.lowerBound,z=b.aabb.upperBound;
      if(a.x>hi.x+pad||a.z>hi.z+pad||a.y>hi.y+pad||z.x<lo.x-pad||z.y<lo.y-pad||z.z<lo.z-pad)continue;
      const n=Math.ceil(dt*clamp(v/.008,960,7680)-1e-10);
      if(n>schedule.count)Object.assign(schedule,{count:n,reason:'approaching-moving-contact',objectId:id});
    }
  }
  invalidField(){
    for(const c of this.cars){
      const b=c.body;
      if(!Number.isFinite(b.position.lengthSquared()+b.velocity.lengthSquared()+b.angularVelocity.lengthSquared()+
        b.quaternion.x+b.quaternion.y+b.quaternion.z+b.quaternion.w+c.steer+c.brake+c.wheelAngle))return c.id;
    }
    return null;
  }
  summary(){
    let strikes=0,stopped=0;
    for(const c of this.cars){strikes+=c.strikes;stopped+=Number(c.stopped);}
    return {vehicles:this.cars.length,stopped,vehicleImpactOnsets:strikes};
  }
  snapshot(){return {schema:SCHEMA,version:1,cars:this.cars.map(encode)};}
  visual(alpha=1,sim){
    return this.cars.map(car=>{
      const {body:b,id,kind,cg,steer,brake,signal,wheelAngle,spec}=car;
      const q=b.previousQuaternion.slerp(b.quaternion,alpha,new Quaternion());
      const position=V();b.previousPosition.lerp(b.position,alpha,position);
      position.vsub(q.vmult(V(0,cg,0)),position);
      const up=q.vmult(Y),suspension=[];
      for(const axle of [1,-1])for(const side of [-1,1]){
        const p=position.vadd(q.vmult(V(side*spec.track/2,0,axle*spec.wheelbase/2)));
        const y=up.y>.2?roadBelow(car,p,sim):null;
        suspension.push(y===null?-.105:clamp((y-p.y+spec.radius*(1-up.y))/up.y,-.105,.105));
      }
      return {id,kind,position,quaternion:q,steer,brake,signal,wheelAngle,suspension};
    });
  }
}
export function installTraffic(sim,fleet){
  if(!sim._traffic&&!fleet)return;
  if(sim._traffic)for(const c of sim._traffic.cars)sim.world.removeBody(c.body);
  if(fleet)for(const c of fleet.cars)sim.world.addBody(c.body);
  Object.defineProperty(sim,'_traffic',{value:fleet,writable:true,configurable:true});
  // Static scene 1, Roadster 2 and service vehicles 2|4. Suspension beams
  // probe only fixed road geometry. Vehicle-to-vehicle impulses are bilateral.
  sim.body.collisionFilterMask=fleet?5:1;
}
