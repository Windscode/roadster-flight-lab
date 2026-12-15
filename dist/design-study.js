import {packagingEnvelope} from './packaging-envelope.js';
import {DEFAULT_PARAMS, RoadsterSim, PHYSICS_HZ} from './physics.js';
import {MOUNT_FIELDS, ASSEMBLY_LIMITS} from './assembly.js';
import {ExperimentRecorder, exportExperimentArchive} from './experiment-records.js';
import {AIR_MODELS} from './tank-state.js';
import {tankReference} from './air-reference.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {MODEL_BUILD_ID} from './model-build.js';

// A product configuration has fewer freedoms than an arbitrary physical
// snapshot. Capacity/actuator changes carry their declared hardware mass.
export const DESIGN_FIELDS=Object.freeze({
  ...MOUNT_FIELDS,
  liftNozzleMax:{step:500,unit:'kN',scale:.001},
  tankLitres:{step:25,unit:'L'},
  initialPressureBar:{step:10,unit:'bar'},
  batteryKWh:{step:5,unit:'kWh'},
  valveRiseTime:{step:.005,unit:'ms',scale:1000},
  attitudeResponse:{step:.1,unit:'rad/s'}
});
export const STOCK=Object.freeze(Object.fromEntries(Object.keys(DESIGN_FIELDS).map(k=>[k,DEFAULT_PARAMS[k]])));
export const DESIGNS=Object.freeze({
  stock:STOCK,
  sprint:{...STOCK,tankLitres:600,initialPressureBar:500,batteryKWh:35,liftNozzleMax:11500},
  agile:{...STOCK,liftArmX:.65,liftArmZ:1.5,tankLitres:400,batteryKWh:85,valveRiseTime:.025,attitudeResponse:5.5},
  endurance:{...STOCK,tankLitres:1500,initialPressureBar:500,batteryKWh:35,liftNozzleMax:13000},
  survey:{...STOCK,payloadKg:250,payloadArmX:.7,payloadArmZ:1.3,tankLitres:900,batteryKWh:145,liftNozzleMax:16000},
  compact:{...STOCK,liftArmX:.40,liftArmZ:1.06,batteryKWh:100,tankLitres:300,liftNozzleMax:5500,valveRiseTime:.095}
});
export function designBounds(key){
  const f=DESIGN_FIELDS[key];
  return ASSEMBLY_LIMITS[key]??[f.min,f.max];
}
export function validateDesign(input){
  // Layouts saved before the two cant controls mounted all units vertically.
  if(input && !Object.hasOwn(input,'liftCantXDeg')&&!Object.hasOwn(input,'liftCantZDeg'))
    input={...input,liftCantXDeg:0,liftCantZDeg:0};
  const out={};
  for(const key of Object.keys(STOCK)){
    const [lo,hi]=designBounds(key),value=input?.[key];
    if(!Number.isFinite(value)||value<lo||value>hi)throw RangeError('Invalid design parameter '+key);
    out[key]=value;
  }
  return out;
}
export function buildDesign(input,supplyMode='finite',gasModel='adiabatic'){
  if(!AIR_MODELS.includes(gasModel))throw RangeError('Unknown tank model');
  if(!['finite','bench'].includes(supplyMode))throw RangeError('Invalid supply');
  const d=validateDesign(input);
  // A fixed glider plus a battery pack (250 Wh/kg), tank shell (0.30 kg/L),
  // four identical lift modules (2 kg/kN each) and four balanced point loads.
  const mass={chassis:810,battery:4*d.batteryKWh,tank:.30*d.tankLitres,lift:4*.002*d.liftNozzleMax,payload:d.payloadKg};
  const dryMass=Object.values(mass).reduce((sum,value)=>sum+value,0);
  if(dryMass<1000||dryMass>3500)throw RangeError('Dry mass outside chassis range');
  return {params:{...d,dryMass,supplyMode,gasModel},mass};
}
export function assessDesign(input,faultScale=1,supplyMode='finite',gasModel='adiabatic'){
  const {params,mass}=buildDesign(input,supplyMode,gasModel);
  if(!Number.isFinite(faultScale)||faultScale<0||faultScale>1)throw RangeError('Invalid fault scale');
  const sim=new RoadsterSim(params,{world:'windlab'});
  if(!sim.setNozzleFault({id:'lift-FR',scale:faultScale}))throw RangeError('Invalid fault scale');
  const trim=sim.getHoldTrimAssessment({target:'level'});
  const t=sim.telemetry();
  return {mass,params,gasCheck:tankReference(params),kg:sim.body.mass,gasKg:sim.gasMass,inertia:{...sim.body.inertia},trim,
    balancedRatio:trim.maximumScale,
    hoverS:t.hoverGasSecondsEstimate??t.hoverSecondsEstimate};
}


export const PROTOCOL=Object.freeze({id:'roadster.roll-recovery-2',duration:6,altitudeM:4,initialRollDeg:25,bandDeg:2,bandTime:.4,windMps:8,gustMps:0,gustPeriodS:2.5,rateHz:PHYSICS_HZ,sampleHz:20});
export const DISTURBANCE_LIMITS=Object.freeze({
  altitudeM:[2,20], initialRollDeg:[-60,60], windMps:[-30,30], gustMps:[0,15]
});
export function trialProtocol(settings={}) {
  const out={...PROTOCOL};
  for(const [name,[min,max]] of Object.entries(DISTURBANCE_LIMITS)){
    if(!Object.hasOwn(settings,name))continue;
    const n=settings[name];
    if(!Number.isInteger(n)||n<min||n>max)throw RangeError('Invalid initial condition '+name);
    out[name]=n;
  }
  return out;
}
export function volumeSummary(params){
  const p=packagingEnvelope(params);
  const conflicts=p.payload.filter(s=>s.zone&&s.zone!=='bay');
  return {status:p.status,minimumGrossL:p.minLitres,maximumGrossL:p.maxLitres,
    excessL:p.excessLitres,fillRatio:p.fillRatio,conflicts:conflicts.map(s=>s.zone)};
}

export function runDesignTrial(input,options={}){
  const {faultScale=1,supplyMode='finite',gasModel='adiabatic',name='B'}=options;
  const {params}=buildDesign(input,supplyMode,gasModel),s=new RoadsterSim(params,{world:'windlab'});
  const p=trialProtocol(options),b=s.body;
  b.position.set(0,p.altitudeM,0);
  b.quaternion.setFromEuler(0,0,p.initialRollDeg*Math.PI/180);
  b.previousQuaternion.copy(b.quaternion); b.interpolatedQuaternion.copy(b.quaternion);
  b.previousPosition.copy(b.position); b.interpolatedPosition.copy(b.position);
  b.updateInertiaWorld(true); b.aabbNeedsUpdate=true;
  s.setObservation({});
  if(!s.setWind({speedMps:Math.abs(p.windMps),directionDeg:p.windMps<0?270:90,gustMps:p.gustMps,gustPeriodS:p.gustPeriodS}))throw Error('Invalid crosswind');
  if(!s.setNozzleFault({id:'lift-FR',scale:faultScale}))throw RangeError('Invalid fault scale');
  s.setPoseTarget({position:{x:0,y:p.altitudeM,z:0},quaternion:{x:0,y:0,z:0,w:1}});
  let record;
  const recorder=new ExperimentRecorder({getSim:()=>s,getContext:()=>'lab',onFinish:r=>record=r});
  recorder.start({kind:'design',name:'RFL '+name+' · '+p.id});
  const rows=[];
  let streak=Math.abs(p.initialRollDeg)<=p.bandDeg?1:0,firstRecoveryS=null,touchS=null,maxDriftM=0,minYM=p.altitudeM;
  let lossS=s.getHoldTrimAssessment({target:'level',includeReserve:false}).staticFeasible?null:0;
  function sample(t){
    return {t:t.simTime,roll:t.rollDeg,y:t.position.y,drift:Math.hypot(t.position.x,t.position.z),
      gas:t.onboardGasConsumedKg+t.externalGasSuppliedKg,bar:t.pressureBar,force:t.thrustN};
  }
  rows.push(sample(s.telemetry()));
  for(let i=1;i<=p.duration*p.rateHz;i++){
    const command=recorder.beforeStep({}),t=s.advanceFixed(command);
    recorder.afterStep(t,command);
    if(t.fault)break;
    const r=sample(t);
    if(r.y<minYM)minYM=r.y;
    maxDriftM=Math.max(maxDriftM,r.drift);
    if(t.contactCount>0||t.rigidContactCount>0)touchS??=r.t;
    if(!s.getHoldTrimAssessment({target:'level',includeReserve:false}).staticFeasible)lossS??=r.t;
    streak=Math.abs(r.roll)<=p.bandDeg?streak+1:0;
    if(streak-1>=p.bandTime*p.rateHz&&touchS===null)firstRecoveryS??=r.t-(streak-1)/p.rateHz;
    if(i%(p.rateHz/p.sampleHz)===0)rows.push(r);
  }
  if(recorder.active)recorder.finish('completed','Fixed duration reached');
  const end=rows.at(-1);
  return {input:params,rows,record,metrics:{firstRecoveryS,touchS,minYM:Number.isFinite(minYM)?minYM:null,maxDriftM,lossS,
    gasKg:end.gas,endYM:end.y,rollDeg:end.roll,status:record.status}};
}
export function compareDesigns(a,b,settings={}){
  const {faultScale=1,supplyMode='finite',gasModel='adiabatic'}=settings;
  const conditions={faultScale,supplyMode,gasModel},protocol=trialProtocol(settings);
  const trials=[a,b].map((v,i)=>runDesignTrial(v,{...protocol,...conditions,name:i?'B':'A'}));
  const archive=exportExperimentArchive(trials.map(t=>t.record));
  archive.scope='Two design study runs with independent snapshots, identical disturbances, and replayable fixed-step inputs.';
  archive.designStudy={protocol,modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,conditions,
    cases:trials.map(({input,metrics,rows})=>({input,metrics,rows,gasCheck:tankReference(input),space:volumeSummary(input)}))};
  return archive;
}

// Include the user's draft even if it falls between grid nodes. A requested
// setting off the hardware mass envelope is reported, never clipped into range.
export const SWEEP_KEYS=Object.freeze(['tankLitres','initialPressureBar','liftArmX','liftArmZ','liftCantXDeg','liftCantZDeg','liftNozzleMax','payloadKg','batteryKWh','valveRiseTime','attitudeResponse']);
export function sweepValues(draft,key){
  if(!SWEEP_KEYS.includes(key))throw RangeError('Unknown sweep variable');
  const [lo,hi]=designBounds(key),{step}=DESIGN_FIELDS[key];
  const values=new Set([validateDesign(draft)[key]]);
  const intervalCount=Math.round((hi-lo)/step);
  for(let i=0;i<=6;i++)values.add(Number((lo+Math.round(intervalCount*i/6)*step).toFixed(5)));
  return [...values].sort((a,b)=>a-b);
}
export function sweepDesign(input,key,options={},progress=()=>{}){
  const design=validateDesign(input),protocol=trialProtocol(options);
  const {supplyMode='finite',gasModel='adiabatic',faultScale=1}=options;
  const conditions={supplyMode,gasModel,faultScale};
  buildDesign(design,supplyMode,gasModel);
  const values=sweepValues(design,key),rows=[];
  for(const value of values){
    const d={...design,[key]:value};
    let row;
    try{
      const trial=runDesignTrial(d,{...protocol,...conditions,name:key+' '+value});
      const p=trial.input;
      row={value,params:p,space:volumeSummary(p),...trial.metrics};
    }catch(error){
      if(!(error instanceof RangeError)||error.message!=='Dry mass outside chassis range')throw error;
      row={value,status:'outside-mass-range'};
    }
    rows.push(row);
    progress(rows.length,values.length);
  }
  return {schema:'roadster.design-sweep.v1',modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,
    design,key,protocol,conditions,rows,
    scope:'One changed design input recalculates the hardware mass, inertia, gas and trim. All trials start independently. Space estimates are gross, unverified volumes.'};
}
export function designCSV(study){
  const keys=['t','roll','y','drift','gas','bar','force'];
  return ['model,build,case,time_s,roll_deg,altitude_m,horizontal_drift_m,gas_throughput_kg,pressure_bar,thrust_N,gas_model,supply_mode,fr_thrust_scale,initial_y_m,initial_roll_deg,wind_mps,gust_mps,gust_period_s,dry_mass_kg,tank_l,space_upper_l,lift_arm_x_m,lift_arm_z_m,lift_cant_x_deg,lift_cant_z_deg',
    ...study.cases.flatMap((trial,i)=>trial.rows.map(row=>[study.modelVersion,study.modelBuildId,i?'B':'A',...keys.map(k=>row[k]),trial.input.gasModel,trial.input.supplyMode,study.conditions.faultScale,study.protocol.altitudeM,study.protocol.initialRollDeg,study.protocol.windMps,study.protocol.gustMps,study.protocol.gustPeriodS,trial.input.dryMass,trial.input.tankLitres,trial.space.maximumGrossL,trial.input.liftArmX,trial.input.liftArmZ,trial.input.liftCantXDeg,trial.input.liftCantZDeg].join(',')))].join('\r\n')+'\r\n';
}
