// Level deck, four massless sliding pads with independent telescopic legs.
// The moving hardware is lumped into sprung masses. All loads below act on
// the principal-axis body at the actual time slice, never on a render mesh.
import {contactIteration} from './range-coupling.js';
import {Vec3,Quaternion} from './vendor/cannon-es.js';
import {AIRFRAME_PARTS as part} from './airframe-design.js';

const vec=p=>new Vec3(p.x,p.y,p.z),up=new Vec3(0,1,0);
const legs=[['FR',-1,1],['FL',1,1],['RR',-1,-1],['RL',1,-1]];
export const GEAR=Object.freeze({
  extensionM:1,maxStrokeM:.16,springNpm:160000,damperNsPm:12500,
  friction:.68,regularizationMps:.14,
  feet:Object.freeze(legs.map(([id,x,z])=>Object.freeze({id,x:x*.66,z:z*.92}))),
  assemblies:Object.freeze(legs.map(([id,x,z])=>Object.freeze({
    id:'gear:'+id,massKg:8,size:Object.freeze({x:.13,y:.55,z:.13}),
    position:Object.freeze({x:x*.66,y:-.700,z:z*.92})
  })))
});
export const FIELD_AIR=Object.freeze({density:1.225,dragAreaM2:2.5});
const verticalBody=q=>q.conjugate().vmult(up);
const rowLength=v=>Math.abs(v.x)+Math.abs(v.y)+Math.abs(v.z);

// Support function of each rigid primitive along world -Y. A tilted
// cylinder has an axial and a circular projection, not a rotating box.
function makeEnvelope(design){
  const {x,y,z}=part.core.size;
  const cuboid=(x,y,z)=>a=>new Vec3(-Math.sign(a.x)*x/2,-Math.sign(a.y)*y/2,-Math.sign(a.z)*z/2);
  const core={id:'core',position:new Vec3(),support:cuboid(x,y,z),span:a=>(Math.abs(a.x)*x+Math.abs(a.y)*y+Math.abs(a.z)*z)/2};
  const goods=design.payloads.map(p=>{
    const r=.5*Math.cbrt(p.massKg/part.payload.densityKgM3);
    return {id:p.id,position:vec(p.position),support:cuboid(2*r,2*r,2*r),span:a=>r*rowLength(a)};
  });
  const jets=design.nozzles.map(p=>{
    const {radiusM,lengthM}=part[p.kind],d=vec(p.direction);
    return {id:p.id,position:vec(p.position),support:a=>{
      const projection=d.dot(a);
      const radial=a.vsub(d.scale(projection));
      const base=d.scale(-Math.sign(projection)*lengthM/2);
      if(radial.length()<1e-12)return base;
      return base.vsub(radial.scale(radiusM/radial.length()));
    },span:a=>{
      const c=Math.abs(d.dot(a));
      return c*lengthM/2+radiusM*Math.sqrt(Math.max(0,1-c*c));
    }};
  });
  return [core,...goods,...jets];
}
function lowest(envelope,altitude,vertical){
  let clearanceM=Infinity,id='';
  for(const box of envelope){
    const y=altitude+box.position.dot(vertical)-box.span(vertical);
    if(y<clearanceM){clearanceM=y;id=box.id;}
  }
  return {id,clearanceM};
}

// A massless leg sliding along the rotating unit vector u must satisfy
// F·u = k d + c d'. Solve for its normal load *after* including tangential
// friction. N = demand / (uy + tau·u), tau = T/N. The rigid point moves at
// v, but the pad slips at v + u d'. Then
//   F·v + (k d)d' = -(F·u - k d)d' + T·slip <= 0
// including force clipping at separation. Valid only before the stroke limit.
export function skidResponse(compressionM,v,u){
  const {friction:mu,regularizationMps:v0,springNpm:k,damperNsPm:c}=GEAR;
  const speedMps=-v.y/u.y;
  const vx=v.x+speedMps*u.x,vz=v.z+speedMps*u.z;
  const slipMps=Math.hypot(vx,vz);
  const factor=-mu/Math.hypot(v0,slipMps),tx=factor*vx,tz=factor*vz;
  const elastic=k*compressionM;
  const axialN=Math.max(0,elastic+c*speedMps);
  const projection=u.y+u.x*tx+u.z*tz;
  if(!(projection>0))throw RangeError('gear projection');
  const normalN=axialN/projection;
  const force=new Vec3(tx*normalN,normalN,tz*normalN);
  return {normalN,force,speedMps,slipMps,axialN,elasticJ:elastic*compressionM*.5,
    dampingW:(axialN-elastic)*speedMps,slidingW:-(vx*force.x+vz*force.z),bodyW:v.dot(force)};
}
const zeroLoads=()=>({dampingJ:0,slidingJ:0,gearWorkJ:0,dragWorkJ:0,windWorkJ:0,aeroLossJ:0,normalNs:0});
const blank=foot=>({...foot,normalN:0,verticalMps:0,slipMps:0,compressionM:0});

export class RangeGround{
  constructor(design,{windMps=0,drag=true,slices=8}={}){
    if(!Number.isFinite(windMps)||Math.abs(windMps)>20||![2,4,8,16,32,64].includes(slices))
      throw RangeError('field setup');
    this.slices=slices;
    this.solve=contactIteration(GEAR,skidResponse);
    this.maxIterations=0;this.maxError=0;
    this.installation=GEAR.assemblies;
    this.windMps=windMps;this.drag=drag;
    this.envelope=makeEnvelope(design);
    this.totals=zeroLoads();
    this.peakNormalN=this.peakStrokeM=0;
    this.failure=null;
    this.begin();
  }
  begin(){
    this.first=null;this.impacts=[];
    this.legs=GEAR.feet.map(blank);
    this.normalNs=0;this.dragN={x:0,y:0,z:0};
  }
  fail(reason,slice,detail={}){
    this.failure??={reason,slice,...detail};
  }
  strike(bottom,origin,q,vertical,k){
    // Keep the sampled support point, including a small negative depth.
    // At a support face tie, choose its centre instead of an arbitrary corner.
    const part=this.envelope.find(p=>p.id===bottom.id);
    const local=part.position.vadd(part.support(vertical));
    const {x,y,z}=q.vmult(local).vadd(origin);
    this.fail('strike',k,{...bottom,point:{x,y,z}});
  }
  accumulate(body,q,center,h,k){
    // Record the stroke violation immediately. Complete this one control
    // interval with the compliant law extrapolated; the trial cannot
    // advance a further tick. No rigid rebound model exists past travel.
    if(this.failure&&this.failure.reason!=='stroke')return;
    const c=q.vmult(center);
    const origin=body.position.vsub(c),velocity=body.velocity.vsub(body.angularVelocity.cross(c));
    const axis=q.vmult(up);
    const totals=this.totals;
    if(this.drag){
      const relative=velocity.clone();relative.x-=this.windMps;
      const f=relative.scale(-.5*FIELD_AIR.density*FIELD_AIR.dragAreaM2*relative.length());
      body.force.vadd(f,body.force);body.torque.vsub(c.cross(f),body.torque);
      totals.dragWorkJ+=velocity.dot(f)*h;totals.windWorkJ+=this.windMps*f.x*h;
      totals.aeroLossJ-=relative.dot(f)*h;
      this.dragN={x:f.x,y:f.y,z:f.z};
    }
    // No inversion support. Deck trials terminate at 35 degrees, before
    // projection onto the local strut axis could become poorly conditioned.
    if(axis.y<Math.cos(35*Math.PI/180))return this.fail('tilt',k);
    if(origin.y>5)return;
    const vertical=verticalBody(q);
    const bottom=lowest(this.envelope,origin.y,vertical);
    if(bottom.clearanceM<0)return this.strike(bottom,origin,q,vertical,k);
    const solution=this.solve(body,q,center,h);
    if(!solution)return;
    if(solution.failed)return this.fail(solution.failed,k,{error:solution.error});
    this.maxIterations=Math.max(this.maxIterations,solution.iterations);
    this.maxError=Math.max(this.maxError,solution.error);
    const {pads,f,m}=solution;
    for(const {i,id,arm,response,fraction,v,end,arrival} of pads){
      if(end>GEAR.maxStrokeM)this.fail('stroke',k,{id,compressionM:end});
      const {normalN,dampingW,slidingW,bodyW,slipMps}=response;
      const dwell=h*fraction,foot=this.legs[i];
      if(normalN>0){
        const record=arrival??{fraction:0,verticalMps:v.y,slipMps,
          x:body.position.x+arm.x,z:body.position.z+arm.z,
          tiltDeg:Math.acos(Math.min(1,Math.max(-1,axis.y)))*180/Math.PI};
        const touch={slice:k,id,...record,elapsedS:(k+record.fraction)*h};
        if(!this.first||touch.elapsedS<this.first.elapsedS||
            touch.elapsedS===this.first.elapsedS&&touch.verticalMps<this.first.verticalMps)this.first=touch;
        if(arrival)this.impacts.push(touch);
      }
      foot.normalN+=normalN*dwell*120;
      foot.verticalMps=v.y;foot.slipMps=slipMps;
      this.normalNs+=normalN*dwell;
      this.peakNormalN=Math.max(this.peakNormalN,normalN);
      this.peakStrokeM=Math.max(this.peakStrokeM,end);
      totals.normalNs+=normalN*dwell;
      totals.dampingJ+=dampingW*dwell;
      totals.slidingJ+=slidingW*dwell;
      totals.gearWorkJ+=bodyW*dwell;
    }
    body.force.vadd(f,body.force);body.torque.vadd(m,body.torque);
  }
  snapshot(t){
    const q=new Quaternion(t.quaternion.x,t.quaternion.y,t.quaternion.z,t.quaternion.w);
    const v=verticalBody(q),alt=t.position.y;
    const bottom=lowest(this.envelope,alt,v);
    if(v.y<Math.cos(35*Math.PI/180))this.fail('tilt',this.slices);
    if(bottom.clearanceM<0)this.strike(bottom,t.position,q,v,this.slices);
    let elasticJ=0,loaded=0;
    const supports=this.legs.map(leg=>{
      const gapM=alt+v.x*leg.x+v.z*leg.z-GEAR.extensionM*v.y;
      const compressionM=Math.max(0,-gapM/Math.max(.1,v.y));
      if(compressionM>GEAR.maxStrokeM)this.fail('stroke',this.slices,{id:leg.id,compressionM});
      this.peakStrokeM=Math.max(this.peakStrokeM,compressionM);
      elasticJ+=.5*GEAR.springNpm*compressionM**2;
      if(compressionM>0&&leg.normalN>0)loaded++;
      return {...leg,compressionM,gapM:Math.max(0,gapM)};
    });
    return {iterations:this.maxIterations,residual:this.maxError,legs:supports,loaded,elasticJ,...bottom,normalN:this.normalNs*120,first:this.first,impacts:this.impacts,
      peakNormalN:this.peakNormalN,peakStrokeM:this.peakStrokeM,dragN:this.dragN,totals:{...this.totals},
      tiltDeg:Math.acos(Math.max(-1,Math.min(1,v.y)))*180/Math.PI,failure:this.failure};
  }
}
