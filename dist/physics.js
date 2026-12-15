import {usesIsolation,validateTankModel,isolatedMassKg,chargedMassKg} from './tank-state.js';
import {ASSEMBLY_LIMITS,MOUNT_DEFAULTS,assemblyInertia,assemblyNozzles,validateMounts} from './assembly.js';
import {RoadsterSim as Kernel,DEFAULT_PARAMS as KERNEL_PARAMS} from './physics-kernel-319.js';
import {AUXILIARY_POWER_W,RESOURCE_DEFAULTS,validateResourceParams,createEnergyLedger,validateEnergyLedger,energySummary} from './energy-model.js';
import {resetSafetyJournal} from './simulation-safety.js';
export {PHYSICS_HZ,TELEMETRY_HZ,SCENARIOS} from './physics-kernel-319.js';
export const DEFAULT_PARAMS=Object.freeze({...KERNEL_PARAMS,...RESOURCE_DEFAULTS,...MOUNT_DEFAULTS});
const clone=value=>structuredClone(value);
export class RoadsterSim extends Kernel{
  constructor(params={},options={}){super(validateTankModel(validateMounts(validateResourceParams({...DEFAULT_PARAMS,...params}))),options);}
  _setInertia(mass){
    const i=assemblyInertia(mass,this.params);
    this.body.inertia.set(i.x,i.y,i.z);
  }
  reset(scenario='free'){
    this._nozzles=assemblyNozzles(this,this.params);
    const result=super.reset(scenario);
    if(!Object.hasOwn(this,'_resourceLedger')){
      Object.defineProperty(this,'_resourceLedger',{value:null,writable:true});
      Object.defineProperty(this,'_resourceSlice',{value:null,writable:true});
    }
    this._resourceLedger=createEnergyLedger(this.params.batteryKWh*3.6e6);
    this._resourceSlice=null;resetSafetyJournal(this);return result;
  }
  // Structural edits are applied together at a fresh initial state. In
  // particular, never change lever arms while the valves are delivering gas.
  configureAssembly(changes,scenario=this.scenario){
    const next={...this.params,...changes};
    validateResourceParams(next);
    validateMounts(next);validateTankModel(next);
    for(const [key,v] of Object.entries(changes)){
      if(key==='gasModel')continue;
      if(key==='supplyMode'){if(!['bench','finite'].includes(v))throw RangeError('Invalid supply');continue;}
      if(Object.hasOwn(MOUNT_DEFAULTS,key))continue;
      if(!Object.hasOwn(ASSEMBLY_LIMITS,key))throw Error('Unknown assembly field '+key);
      const [lo,hi]=ASSEMBLY_LIMITS[key];
      if(!Number.isFinite(v)||v<lo||v>hi)throw RangeError('Invalid assembly field '+key);
    }
    this.params=next;
    return this.reset(scenario);
  }
  setParam(key,value,options){
    if(key==='gasModel'&&(usesIsolation(value)||usesIsolation(this.params.gasModel))){
      if(value===this.params.gasModel)return;
      if(this.simTime!==0)throw Error('Changing the storage equation requires a new initial charge');
      validateTankModel({...this.params,gasModel:value});
      this.params.gasModel=value;this._resetMass();
      return;
    }
    if(usesIsolation(this.params.gasModel)&&['initialPressureBar','gasTemperatureK','regulatorBar','tankLitres','gasGamma'].includes(key)){
      validateTankModel({...this.params,[key]:Number(value)});
      if(options?.refillGas===false&&this.params[key]!==Number(value))throw Error('Changing an isolated charge requires a refill');
    }
    if(Object.hasOwn(MOUNT_DEFAULTS,key)){
      if(this.params[key]===value)return;
      if(this.simTime!==0)throw Error('Mount edits require a reset');
      this.configureAssembly({[key]:value});
      return;
    }
    if(key in RESOURCE_DEFAULTS){
      const next={...this.params,[key]:value};validateResourceParams(next);this.params[key]=value;return;
    }
    return super.setParam(key,value,options);
  }
  prepareEnergy(remainingKWh){
    if(!Number.isFinite(remainingKWh)||remainingKWh<0||remainingKWh>this.params.batteryKWh)throw RangeError('Energy must be within physical battery capacity');
    if(this.body.velocity.length()>.45||this._maneuver)throw Error('Prepare resources only at a stopped initial state');
    this._energyUsed=this.params.batteryKWh-remainingKWh;
    this._hasPower=remainingKWh>0;
    this._resourceLedger=createEnergyLedger(remainingKWh*3.6e6,(this._resourceLedger?.revision??0)+1);
    resetSafetyJournal(this);
  }
  _suction(dt){
    // Reserve the wheel work already solved plus the 800 W auxiliary load.
    // When the battery runs out the fan force cannot spend unprovided energy.
    const rated=this.params.fanPower,before=this._energyUsed;
    const remaining=Math.max(0,(this.params.batteryKWh-before)*3.6e6-this._motorWork);
    // One declared auxiliary supply powers valve/control electronics and the
    // wing actuator. Do not grant a full slice of powered actuation for an
    // arbitrarily small positive battery remainder. The sub-slice cutoff is
    // conservative by at most this integration slice; no hidden energy source
    // or pose correction is used. _aero still books the delivered remainder.
    this._hasPower=remaining>=AUXILIARY_POWER_W*dt;
    const available=Math.max(0,remaining-AUXILIARY_POWER_W*dt);
    this.params.fanPower=Math.min(rated,available/dt);
    try{super._suction(dt);}finally{this.params.fanPower=rated;}
    if(this._resourceSlice)this._resourceSlice.fanJ=Math.max(0,(this._energyUsed-before)*3.6e6);
  }
  _aero(dt){
    const before=this._energyUsed,requested=AUXILIARY_POWER_W*dt;
    super._aero(dt);
    const available=Math.max(0,(this.params.batteryKWh-before)*3.6e6-this._motorWork);
    const delivered=Math.min(requested,available);
    this._energyUsed=before+delivered/3.6e6;
    if(this._resourceSlice){this._resourceSlice.auxiliaryJ=delivered;this._resourceSlice.unservedAuxiliaryJ=requested-delivered;}
  }
  _advanceContactSlice(dt,raw,observation=true){
    this._resourceSlice={dt,tireBefore:this._tireDissipationJ,fanJ:0,auxiliaryJ:0,unservedAuxiliaryJ:0};
    super._advanceContactSlice(dt,raw,observation);
    this._settleEnergySlice();
  }
  _sanity(phase='after-fixed-step'){
    // The kernel captures the failed terminal state before resetting it. Book
    // the completed slice first so that snapshot carries the same energy as
    // its body/actuator state, then allow the original failure lifecycle to run.
    if(phase==='after-fixed-step'||phase==='after-contact-substep')this._settleEnergySlice();
    return super._sanity(phase);
  }
  _settleEnergySlice(){
    if(!this._resourceSlice)return;
    const a=this._driveAccounting,l=this._resourceLedger,s=this._resourceSlice;
    l.seconds+=s.dt;l.motorMechanicalJ+=a.mechanicalWorkJ;l.motorElectricalJ+=a.electricalWorkJ;
    l.motorLossJ+=Math.max(0,a.electricalWorkJ-a.mechanicalWorkJ);
    l.motorBrakingHeatJ+=a.motorBrakingWorkJ??0;
    l.fanJ+=s.fanJ;l.auxiliaryJ+=s.auxiliaryJ;l.unservedAuxiliaryJ+=s.unservedAuxiliaryJ;
    l.regenMechanicalJ+=a.regenMechanicalWorkJ??0;l.recoveredJ+=a.electricalRecoveredWorkJ??0;
    l.regenLossJ+=a.regenConversionLossJ??0;l.frictionBrakeJ+=a.frictionBrakeWorkJ??0;
    l.rollingLossJ+=a.rollingLossWorkJ??0;
    l.brakeHeatJ+=(a.frictionBrakeWorkJ??0)+(a.regenConversionLossJ??0);
    l.tireDissipationJ+=Math.max(0,this._tireDissipationJ-s.tireBefore);
    this._resourceSlice=null;
  }
  exportState(){
    const snapshot=super.exportState();
    snapshot.resourceAccounting=this._resourceLedger?clone(this._resourceLedger):createEnergyLedger(Math.max(0,this.params.batteryKWh-this._energyUsed)*3.6e6);
    return snapshot;
  }
  importState(snapshot,options){
    // Validate before mutating the live car. The kernel continues to reject
    // cross-version execution and to validate every original physical field.
    const ledger=validateEnergyLedger(snapshot?.resourceAccounting);
    validateResourceParams(snapshot.params);
    validateMounts(snapshot.params);validateTankModel(snapshot.params);
    const remaining=(snapshot.params.batteryKWh-snapshot.state?._energyUsed)*3.6e6;
    const summary=energySummary(ledger,remaining,snapshot.params.batteryKWh*3.6e6);
    if(!Number.isFinite(remaining)||remaining<-.01||remaining>snapshot.params.batteryKWh*3.6e6+.01||Math.abs(summary.balanceErrorJ)>.02)throw Error('Battery snapshot does not close');
    const result=super.importState(snapshot,options);this._resourceLedger=ledger;this._resourceSlice=null;resetSafetyJournal(this);return result;
  }
  telemetry(){
    const result=super.telemetry();
    const remaining=Math.max(0,this.params.batteryKWh-this._energyUsed)*3.6e6;
    const {payloadKg,payloadArmX,payloadArmZ,liftArmX,liftArmZ,liftCantXDeg,liftCantZDeg}=this.params;
    const isolated=isolatedMassKg(this.params);
    const usable=Math.max(0,result.gasMass-isolated);
    if(this._traffic)result.traffic=this._traffic.summary();
    result.tankModel=this.params.gasModel;
    result.trappedGasKg=isolated;
    result.usableGasKg=usable;
    result.usableGasFraction=isolated>0?usable/Math.max(.001,chargedMassKg(this.params)-isolated):result.gasFraction;
    result.mounts={payloadKg,payloadArmX,payloadArmZ,liftArmX,liftArmZ,liftCantXDeg,liftCantZDeg};
    result.energyAccounting=energySummary(this._resourceLedger??createEnergyLedger(remaining),remaining,this.params.batteryKWh*3.6e6,this._driveAccounting);
    result.electricalSupply={controlPowered:this._hasPower,auxiliaryDemandW:AUXILIARY_POWER_W,fanSpinFraction:this._fanLevel,
      policy:'reserve-full-auxiliary-slice-before-powered-actuation',scope:'Lumped auxiliary supply; cutoff is conservative within one integration slice.'};
    return result;
  }
}
