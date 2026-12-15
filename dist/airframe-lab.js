import {Vec3,Quaternion} from './vendor/cannon-es.js';
import {DEFAULT_PARAMS,PHYSICS_HZ} from './physics.js';
import {MomentumBody} from './vehicle-momentum.js';
import {AUXILIARY_POWER_W,createEnergyLedger,energySummary} from './energy-model.js';
import {chargedMassKg,supplyPressureBar,temperatureAfterDischarge} from './tank-state.js';
import {availablePressureFactor,deliverableGasMass,dischargeStepMass,valveSlice} from './nozzle-supply.js';
import {nozzleExhaustVelocity} from './vehicle-models.js';
import {AIRFRAME_PARTS as parts,validateAirframe,installedDesign} from './airframe-design.js';
import {dryProperties,massProperties} from './airframe-mass.js';
import {activeRank,allocate,errorNorms,staticTrim,wrench,wrenchColumns} from './airframe-allocation.js';
export {AIRFRAME_PARTS,AIRFRAME_LIMITS,airframePreset,validateAirframe} from './airframe-design.js';

const dt=1/PHYSICS_HZ;
const plain=v=>({x:v.x,y:v.y,z:v.z});
const rotation=q=>({...plain(q),w:q.w});
const V=v=>new Vec3(v.x,v.y,v.z);
const asArray=v=>[v.x,v.y,v.z];
const check=(ok,field)=>{if(!ok)throw RangeError('Invalid airframe '+field);};

function checkFault(design,fault){
  if(fault===null)return null;
  check(design.nozzles.some(n=>n.id===fault?.id)&&Number.isFinite(fault.scale)&&fault.scale>=0&&fault.scale<=1,'fault');
  return {id:fault.id,scale:fault.scale};
}
function setup(design,mode,installation){
  check(mode==='finite'||mode==='bench','mode');
  const dry=dryProperties(design,installation);
  const params={...DEFAULT_PARAMS,dryMass:dry.dryMassKg,supplyMode:mode,gasModel:design.gasModel,
    tankLitres:parts.tank.litres,initialPressureBar:design.initialPressureBar,batteryKWh:parts.batteryWh/1000};
  return {dry,params};
}
const health=(n,fault)=>fault?.id===n.id?fault.scale:1;
const maximums=(design,fault,factor)=>design.nozzles.map(n=>parts[n.kind].thrustN*health(n,fault)*factor);
function analyze(design,dry,props,params,fault,factor){
  const columns=wrenchColumns(design.nozzles,props.centerOfMass),caps=maximums(design,fault,factor);
  const weightN=props.massKg*params.gravity;
  return {...structuredClone(props),weightN,capacityN:caps,rank:activeRank(columns,caps),overlaps:structuredClone(dry.overlaps),
    trim:staticTrim(columns,caps,weightN)};
}

export function analyzeAirframe(source,{mode='finite',fault=null}={}){
  const design=validateAirframe(source),{dry,params}=setup(design,mode);
  const props=massProperties(dry,chargedMassKg(params));
  return analyze(design,dry,props,params,checkFault(design,fault),availablePressureFactor(params,params.initialPressureBar));
}

const targetKeys=['position','quaternion'];
const vectorInput=(v,name,limit)=>{
  check(v&&[v.x,v.y,v.z].every(x=>Number.isFinite(x)&&Math.abs(x)<=limit),name);
  return V(v);
};
function orientation(q){
  const [x,y,z,w]=[q?.x,q?.y,q?.z,q?.w];
  check([x,y,z,w].every(Number.isFinite),'quaternion');
  const n=Math.hypot(x,y,z,w);
  check(Number.isFinite(n)&&n>1e-10,'quaternion');
  return new Quaternion(x/n,y/n,z/n,w/n);
}
function pose(partial,current){
  return {
    position:Object.hasOwn(partial,'position')?vectorInput(partial.position,'position',1e5):current?.position??new Vec3(),
    quaternion:Object.hasOwn(partial,'quaternion')?orientation(partial.quaternion):current?.quaternion??new Quaternion()
  };
}
function options(o,names){
  check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>names.includes(k)),'input');
}
const plainPose=p=>({position:plain(p.position),quaternion:rotation(p.quaternion)});
const limit=(v,max)=>v.length()>max?v.scale(max/v.length()):v;
const matvec=(matrix,v)=>new Vec3(...matrix.map(row=>row[0]*v.x+row[1]*v.y+row[2]*v.z));
function rotationError(q,target){
  const e=q.conjugate().mult(target),s=Math.hypot(e.x,e.y,e.z);
  return s<1e-15?new Vec3():V(e).scale((e.w<0?-2:2)*Math.atan2(s,Math.abs(e.w))/s);
}

// Align the first principal axis, then set the twist about it. A change
// of basis (including an eigenvalue crossing) must not rotate the frame.
function principalRotation(axes){
  const u=V(axes[0]),v=V(axes[1]);
  const first=new Quaternion().setFromVectors(new Vec3(1,0,0),u);
  const axis=first.vmult(new Vec3(0,1,0));
  const angle=Math.atan2(u.dot(axis.cross(v)),axis.dot(v));
  const q=new Quaternion().setFromAxisAngle(u,angle).mult(first);
  q.normalize();
  return q;
}

// Pose, velocity and omega are world values at the *mounting origin* O.
// The integrator advances a principal-axis body frozen at the slice's
// logarithmic mean mass. Rebase to O before changing gas or principal axes.
function integrate(body,state,props,basis,load,gravity,subload,field){
  const {position,velocity,quaternion:q,angularVelocity:w}=state;
  const c=V(props.centerOfMass),r=q.vmult(c);
  body.mass=props.massKg;body.invMass=1/body.mass;
  body.inertia.set(...props.principalMoments);
  body.invInertia.set(...props.principalMoments.map(v=>1/v));
  body.position.copy(position.vadd(r));body.velocity.copy(velocity.vadd(w.cross(r)));
  body.quaternion.copy(q.mult(basis));body.angularVelocity.copy(w);
  body.updateInertiaWorld(true);body.updateSolveMassProperties();
  // A body-fixed thrust rotates during the slice. Use the estimated
  // midpoint attitude, refining the drift on rapid spins. The valve and
  // resource ledgers still book a single impulse per 120 Hz command.
  const rotationSlices=subload?Math.max(1,Math.min(32,Math.ceil(w.length()*dt/.04))):1;
  const slices=field?Math.max(field.slices,rotationSlices):rotationSlices,h=dt/slices;
  field?.begin();
  for(let k=0;k<slices;k++){
    const f=slices===1||!subload?load:subload(h);
    const mounted=k?body.quaternion.mult(basis.conjugate()):q;
    let orient=mounted;
    const omega=body.angularVelocity,speed=omega.length();
    if(speed>1e-12)orient=new Quaternion().setFromAxisAngle(omega.scale(1/speed),speed*h/2).mult(orient);
    body.force.copy(orient.vmult(new Vec3(...f.slice(0,3))));
    body.force.y-=body.mass*gravity;
    body.torque.copy(orient.vmult(new Vec3(...f.slice(3))));
    field?.accumulate(body,mounted,c,h,k);
    body.integrate(h,true,false);
  }
  const next=body.quaternion.mult(basis.conjugate());next.normalize();
  const end=next.vmult(c);
  state.position=body.position.vsub(end);state.quaternion=next;
  state.velocity=body.velocity.vsub(body.angularVelocity.cross(end));
  state.angularVelocity=body.angularVelocity.clone();
}

function holdFeedback(input,truth){
  if(!Object.hasOwn(input,'feedback'))return truth;
  const f=input.feedback;
  options(f,[...targetKeys,'velocity','angularVelocity']);
  // All four channels must come from the same observation. Never fill
  // a missing one with the current simulated pose or rate.
  return {position:vectorInput(f.position,'feedback position',1e8),quaternion:orientation(f.quaternion),
    velocity:vectorInput(f.velocity,'feedback velocity',1e8),
    angularVelocity:vectorInput(f.angularVelocity,'feedback rate',1e8)};
}

function desiredHold(state,target,props,g,tracking){
  const q=state.quaternion,inv=q.conjugate(),w=inv.vmult(state.angularVelocity);
  const a=tracking??limit(target.position.vsub(state.position).scale(3.6).vsub(state.velocity.scale(3.2)),5.5);
  const alpha=limit(rotationError(q,target.quaternion).scale(16).vsub(w.scale(7)),8);
  const c=V(props.centerOfMass),ac=alpha.cross(c).vadd(w.cross(w.cross(c)));
  a.y+=g;
  const force=inv.vmult(a).vadd(ac).scale(props.massKg);
  const torque=matvec(props.inertia,alpha).vadd(w.cross(matvec(props.inertia,w)));
  return [...asArray(force),...asArray(torque)];
}

function directForces(nozzles,caps,valves){
  options(valves,nozzles.map(n=>n.id));
  return nozzles.map(({id},i)=>{
    const value=Object.hasOwn(valves,id)?valves[id]:0;
    check(Number.isFinite(value)&&value>=0&&value<=1,id+' valve');
    return caps[i]*value;
  });
}

/** Mounting rig. Free flight by default, optional external forces from a test field. */
export class AirframeSim{
  constructor(source,{mode='finite',fault=null,initial={},field=null}={}){
    this.design=installedDesign(source);
    this.field=field;
    const {dry,params}=setup(this.design,mode,field?.installation);
    this.dry=dry;this.params=params;this.mode=mode;
    options(initial,[...targetKeys,'velocity','angularVelocity','energyWh']);
    const {velocity=new Vec3(),angularVelocity=new Vec3(),energyWh=parts.batteryWh}=initial;
    check(Number.isFinite(energyWh)&&energyWh>=0&&energyWh<=parts.batteryWh,'initial energy');
    this.state={...pose(initial),velocity:vectorInput(velocity,'velocity',1e3),
      angularVelocity:vectorInput(angularVelocity,'angularVelocity',100)};
    this.target=pose({});this.setFault(fault);
    this.energy=createEnergyLedger(energyWh*3600);
    this.gasKg=chargedMassKg(params);this.temperature=params.gasTemperatureK;
    this.step=0;this.impulseNs=0;this.onboardKg=0;this.externalKg=0;
    this.props=massProperties(dry,this.gasKg);
    this.basis=principalRotation(this.props.principalAxes);
    this._body=new MomentumBody({mass:this.props.massKg,allowSleep:false,linearDamping:0,angularDamping:0});
    this.valves=this.design.nozzles.map(()=>({meanN:0,endN:0}));
    this.commands=this.valves.map(()=>0);this.limits=this.caps;
    this.last={control:'hold',desiredWrench:desiredHold(this.state,this.target,this.props,params.gravity),
      achievedWrench:Array(6).fill(0),commandWrench:Array(6).fill(0),allocationConverged:true,
      spinExhaustRatio:0,massFlowKgS:0,exhaustVelocityMps:nozzleExhaustVelocity(params,this.pressure,this.temperature)};
  }
  get pressure(){return supplyPressureBar(this.params,this.gasKg,this.temperature);}
  get remainingJ(){return Math.max(0,this.energy.initialEnergyJ-this.energy.auxiliaryJ);}
  get powered(){return this.remainingJ+1e-9>=AUXILIARY_POWER_W*dt;}
  get factor(){return availablePressureFactor(this.params,this.pressure);}
  get caps(){return maximums(this.design,this.fault,this.powered?this.factor:0);}
  setFault(value){this.fault=checkFault(this.design,value);}
  setTarget(value){options(value,targetKeys);this.target=pose(value,this.target);}
  analyze(){
    return analyze(this.design,this.dry,this.props,this.params,this.fault,this.powered?this.factor:0);
  }
  advanceFixed(input={}){
    options(input,this.field?['valves','feedback','tracking']:['valves','feedback']);
    const {params:p,design:{nozzles},state,props,caps}=this;
    const initial=wrenchColumns(nozzles,props.centerOfMass);
    const direct=Object.hasOwn(input,'valves');
    check(!direct||!Object.hasOwn(input,'feedback'),'mixed direct and feedback input');
    const commands=direct?directForces(nozzles,caps,input.valves):null;
    // The field controller requests the acceleration of mounting origin O.
    // Actuator allocation, saturation, lag and discharge are unchanged.
    const tracking=Object.hasOwn(input,'tracking')?vectorInput(input.tracking,'tracking',20):null;
    check(!direct||!tracking,'mixed direct and tracking input');
    const desiredWrench=direct?wrench(initial,commands):desiredHold(holdFeedback(input,state),this.target,props,p.gravity,tracking);
    const {forces,converged}=direct?{forces:commands,converged:true}:allocate(initial,caps,desiredWrench,this.commands);
    const pressure=this.pressure,ve=nozzleExhaustVelocity(p,pressure,this.temperature);
    const valves=forces.map((v,i)=>valveSlice(this.valves[i].endN,v,caps[i],dt,p));
    const requested=valves.reduce((s,v)=>s+v.meanN,0)*dt/ve,bench=this.mode==='bench';
    const delivered=bench?requested:deliverableGasMass(p,this.gasKg,pressure,requested);
    const scale=requested>0?delivered/requested:1;
    const spin=state.quaternion.conjugate().vmult(state.angularVelocity);
    let spinExhaustRatio=0;
    for(let i=0;i<valves.length;i++){
      const v=valves[i];v.meanN*=scale;
      if(scale<1)v.endN=0;
      if(v.meanN>0){
        const n=nozzles[i],exit=V(n.position).vsub(V(n.direction).scale(parts[n.kind].lengthM/2));
        spinExhaustRatio=Math.max(spinExhaustRatio,spin.cross(exit).length()/ve);
      }
    }
    const used=bench?0:delivered;
    const midMass=dischargeStepMass(props.massKg,used);
    const moving=midMass!==props.massKg;
    const mid=moving?massProperties(this.dry,midMass-props.dryMassKg):props;
    const columns=moving?wrenchColumns(nozzles,mid.centerOfMass):initial;
    const achievedWrench=wrench(columns,valves.map(v=>v.meanN));
    let partial=this.valves;
    integrate(this._body,state,mid,moving?principalRotation(mid.principalAxes):this.basis,achievedWrench,p.gravity,!delivered?null:h=>{
      partial=forces.map((v,i)=>valveSlice(partial[i].endN,v,caps[i],h,p));
      return wrench(columns,partial.map(v=>v.meanN*scale));
    },this.field);

    if(bench)this.externalKg+=delivered;
    else{
      const before=this.gasKg;
      this.onboardKg+=delivered;this.gasKg=Math.max(0,before-delivered);
      this.temperature=temperatureAfterDischarge(p,before,this.gasKg,this.temperature,dt);
      if(before!==this.gasKg){
        this.props=massProperties(this.dry,this.gasKg);
        this.basis=principalRotation(this.props.principalAxes);
      }
    }
    this.step++;this.impulseNs+=delivered*ve;
    const ledger=this.energy;
    ledger.seconds=this.step/PHYSICS_HZ;
    ledger.auxiliaryJ=Math.min(ledger.initialEnergyJ,ledger.seconds*AUXILIARY_POWER_W);
    ledger.unservedAuxiliaryJ=ledger.seconds*AUXILIARY_POWER_W-ledger.auxiliaryJ;
    this.valves=valves;this.commands=forces;this.limits=caps;
    this.last={control:direct?'direct':tracking?'tracking':'hold',desiredWrench,achievedWrench,commandWrench:wrench(initial,forces),
      allocationConverged:converged,spinExhaustRatio,massFlowKgS:delivered/dt,exhaustVelocityMps:ve};
    return this.telemetry();
  }
  telemetry(input={}){
    const {props,state,target,caps}=this;
    const last=structuredClone(this.last);
    if(!this.step){
      options(input,['valves']);
      const direct=Object.hasOwn(input,'valves');
      last.control=direct?'direct':'hold';
      last.desiredWrench=direct?wrench(wrenchColumns(this.design.nozzles,props.centerOfMass),
        directForces(this.design.nozzles,caps,input.valves)):desiredHold(state,target,props,this.params.gravity);
    }
    const positionErrorM=state.position.distanceTo(target.position);
    const attitudeErrorDeg=rotationError(state.quaternion,target.quaternion).length()*180/Math.PI;
    const fit=errorNorms(last.desiredWrench,last.commandWrench);
    const limited=!last.allocationConverged||fit.forceResidualN>props.massKg*.05||fit.torqueResidualNm>props.massKg*.05;
    const errors=errorNorms(last.desiredWrench,last.achievedWrench);
    const settled=positionErrorM<.05&&attitudeErrorDeg<1&&state.velocity.length()<.05&&state.angularVelocity.length()<.03&&
      errors.forceResidualN<props.massKg*.05&&errors.torqueResidualNm<props.massKg*.05;
    const status=!this.powered?'power-exhausted':this.factor<=0?'pressure-exhausted':last.control==='direct'?'direct':
      this.step&&limited?'limited':this.step&&settled?'holding':'tracking';
    return {simTime:this.step/PHYSICS_HZ,step:this.step,mode:this.mode,status,
      ...plainPose(state),velocity:plain(state.velocity),angularVelocity:plain(state.angularVelocity),
      centerOfMass:plain(props.centerOfMass),centerOfMassWorld:plain(state.position.vadd(state.quaternion.vmult(V(props.centerOfMass)))),
      target:plainPose(target),positionErrorM,attitudeErrorDeg,massKg:props.massKg,dryMassKg:props.dryMassKg,gasKg:this.gasKg,
      onboardGasConsumedKg:this.onboardKg,externalGasSuppliedKg:this.externalKg,pressureBar:this.pressure,gasTemperatureK:this.temperature,
      pressureFactor:this.factor,powered:this.powered,energyWh:this.remainingJ/3600,
      energyAccounting:energySummary(this.energy,this.remainingJ,parts.batteryWh*3600),
      deliveredImpulseNs:this.impulseNs,fault:this.fault&&{...this.fault},
      ...last,...errors,
      nozzles:this.design.nozzles.map((n,i)=>({id:n.id,forceN:this.valves[i].meanN,valveEndN:this.valves[i].endN,
        commandN:this.commands[i],maxN:this.step?this.limits[i]:caps[i],nextMaxN:caps[i],health:health(n,this.fault)}))};
  }
}
