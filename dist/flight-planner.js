// Closed-loop experiment on a surveyed straight, with the public pilot
// controls and official task observer. Only the isolated simulator is driven.
// No post-step edits, thrust injection, refill, or scoring exceptions.
import {RoadsterSim,PHYSICS_HZ} from './physics.js';
import {buildDesign,validateDesign,volumeSummary,DESIGNS} from './design-study.js';
import {CityFlightChallenge,CITY_FLIGHT_ROUTE as route,makeCityFlightTask,validateCityFlightResult} from './city-flight-challenge.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {MODEL_BUILD_ID} from './model-build.js';

export const FLIGHT_PLAN_PROTOCOL='forum-approach-study-1';
export const PLAN_DEFAULTS=Object.freeze({speedMps:15,descentOffsetM:3,surface:'dry'});
export const PLAN_LIMITS=Object.freeze({speedMps:[7,19],descentOffsetM:[-4,14]});
export const SCREEN=Object.freeze({maximumErrorM:1.5,maximumVerticalMps:1,minimumUsableKg:10});
const dt=1/PHYSICS_HZ,gate=route.gate.center[2],centre=route.landing.center[2];
const number=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

export function planSettings(request={}){
  const config={...PLAN_DEFAULTS,...request};
  if(!['dry','wet'].includes(config.surface))throw RangeError('Invalid route surface');
  for(const [key,range] of Object.entries(PLAN_LIMITS)){
    if(!number(config[key],...range))throw RangeError('Invalid '+key);
  }
  return {speedMps:config.speedMps,descentOffsetM:config.descentOffsetM,surface:config.surface};
}

// Speed loop on the runway. H selects the existing +4 m CG reference from
// this platform. The normal boost key tracks 15 m/s in flight. Release it
// when the remaining distance first falls below an estimated braking range.
// The estimate neglects drag, pitch and valve delay. It is NOT the measured
// deceleration. The physical allocator, normal loads and wheel slip decide it.
function makePilot(sim,method,plan,mark){
  let launched=false,descending=false,braking=false,onWheels=false;
  const command=(name,...args)=>sim[name](...args);
  return t=>{
    const z=t.position.z,v=t.velocity.z;
    if(!launched){
      if(z<route.drive.checkpointZ+.05)return {throttle:clamp((plan.speedMps-v)*.55,0,.85)};
      launched=true;
      command('setMode','hover');mark('lift',t);
    }
    if(onWheels)return {brake:1};
    const decel=Math.min(6,sim.params.axialNozzleMax/t.mass);
    if(!braking&&centre-z<=v*v/(2*decel)+.08){
      braking=true;mark('brake',t);
    }
    if(method==='hover'){
      if(braking&&!descending&&Math.abs(v)<.4){
        descending=true;command('startManeuver','land');mark('descent',t);
      }
      return braking?{}:{boost:true};
    }
    if(!descending&&z>=gate+plan.descentOffsetM){
      descending=true;mark('descent',t);
    }
    if(descending&&t.contactCount>0){
      onWheels=true;command('setMode','drive');mark('wheel-brake',t);
      return {brake:1};
    }
    return {boost:!braking,lift:descending?-1:0};
  };
}

export function runApproach(design,settings={},method='rolling'){
  if(!['rolling','hover'].includes(method))throw RangeError('Invalid approach');
  const plan=planSettings(settings);
  const {params,mass}=buildDesign(design,'finite','heos');
  const sim=new RoadsterSim({...params,roadSurface:plan.surface},{world:'city'});
  sim.reset('harbor');
  let t;
  for(let step=0;step<2*PHYSICS_HZ;step++)t=sim.advanceFixed({brake:1},dt);
  const initial=t,commandMarks=[],series=[];
  const task=makeCityFlightTask({supplyMode:'finite'});
  const runner=new CityFlightChallenge(sim,{task,attemptClass:'practice',
    getSceneConfiguration:()=>({context:'city',weatherPreset:plan.surface==='wet'?'wet-night':'clear-day'})
  }).start();
  const sample=state=>({
    step:runner.step,timeS:runner.step*dt,zM:state.position.z,cgM:state.position.y,
    forwardMps:state.velocity.z,verticalMps:state.velocity.y,usableKg:state.usableGasKg,
    totalKg:state.gasMass,pressureBar:state.pressureBar,contacts:state.contactCount,
    netWh:(initial.energyAccounting.remainingJ-state.energyAccounting.remainingJ)/3600
  });
  const record=(name,state)=>commandMarks.push({name,...sample(state)});
  const pilot=makePilot(sim,method,plan,record);
  series.push(sample(t));
  let cutoffS=null,firstWheel=null,previousV=t.velocity.z;
  while(!runner.finished){
    const input=runner.beforeStep(pilot(t));
    if(runner.finished)break;
    previousV=t.velocity.z;
    t=sim.advanceFixed(input,dt);
    runner.afterStep(t,input,dt);
    if(!firstWheel&&runner.summary.firstContact)firstWheel={...sample(t),preForwardMps:previousV};
    if(cutoffS===null&&t.usableGasKg<1e-8){cutoffS=runner.step*dt;record('isolate',t);}
    if(runner.step%6===0||runner.finished)series.push(sample(t));
  }
  const result=runner.result;
  validateCityFlightResult(result);
  const {summary}=result;
  const touch=summary.firstContact,cruise=commandMarks.find(m=>m.name==='lift');
  // Each record keeps its original inputs and immutable initial hardware.
  // Command marks are supplementary diagnostics, not a playback dependency.
  const end=series.at(-1);
  const metrics={
    status:result.status,reason:result.reason,durationS:result.durationS,
    initialMassKg:initial.mass,dryMassKg:params.dryMass,initialUsableKg:initial.usableGasKg,
    gasUsedKg:initial.gasMass-t.gasMass,usableKg:t.usableGasKg,isolatedKg:t.trappedGasKg,cutoffS,
    netWh:end.netWh,launchSpeedMps:cruise?.forwardMps??null,
    gateCgM:result.events.find(e=>e.type==='gate_crossing')?.detail?.position?.y??null,
    touchdownMps:touch?.preContactVerticalMps??null,touchForwardMps:firstWheel?.preForwardMps??null,
    contactZ:touch?.position?.z??null,terminalZ:t.position.z,landingErrorM:summary.landingErrorM??null,
    rollOutM:touch?t.position.z-touch.position.z:null,
    minimumGapM:summary.minimumHullGapEstimateM??null,
    peakSpeedMps:summary.peakSpeedMps
  };
  metrics.screened=metrics.status==='completed'&&number(metrics.landingErrorM,0,SCREEN.maximumErrorM)&&
    number(metrics.touchdownMps,-SCREEN.maximumVerticalMps,SCREEN.maximumVerticalMps)&&
    metrics.usableKg>=SCREEN.minimumUsableKg;
  const audit={protocol:FLIGHT_PLAN_PROTOCOL,method,plan,commandMarks,metrics};
  result.approachStudy=audit;
  return {method,plan,design:validateDesign(design),mass,space:volumeSummary(params),metrics,series,commandMarks,record:result};
}

// Finite enumerations with raw unsuccessful trials retained. The paired-road
// screen ranks only candidates passing on both surfaces. Never extrapolate
// between settings or call a minimum over this grid a global optimum.
export function approachPlan(design=DESIGNS.sprint,settings={},mode='compare'){
  const d=validateDesign(design),p=planSettings(settings);
  if(mode==='compare')return ['hover','rolling'].map(method=>({design:d,plan:p,method}));
  if(mode==='roads'){
    const offsets=[...new Set([-2,0,3,6,9,12,p.descentOffsetM])].sort((a,b)=>a-b);
    return offsets.flatMap(descentOffsetM=>['dry','wet'].map(surface=>({design:d,method:'rolling',plan:{...p,surface,descentOffsetM}})));
  }
  if(mode==='pressure'){
    const pressures=[...new Set([250,300,350,400,450,500,550,600,d.initialPressureBar])].sort((a,b)=>a-b);
    return pressures.map(initialPressureBar=>({design:{...d,initialPressureBar},plan:p,method:'rolling'}));
  }
  throw RangeError('Unknown approach plan');
}
export function selectApproach(mode,rows){
  if(mode==='compare')return null;
  const group=new Map();
  for(const [index,x] of rows.entries()){
    const key=mode==='roads'?x.plan.descentOffsetM:x.design.initialPressureBar;
    if(!group.has(key))group.set(key,[]);
    group.get(key).push({...x,index});
  }
  const passed=[];
  for(const [value,items] of group){
    if(!items.every(x=>x.metrics.screened))continue;
    if(mode==='roads'&&!['dry','wet'].every(s=>items.some(x=>x.plan.surface===s)))continue;
    passed.push({value,indices:items.map(x=>x.index),maxGasKg:Math.max(...items.map(x=>x.metrics.gasUsedKg))});
  }
  passed.sort((a,b)=>mode==='roads'?a.maxGasKg-b.maxGasKg||a.value-b.value:a.value-b.value);
  return passed[0]??null;
}
export function approachBatch(design,settings,mode='compare',onProgress=()=>{}){
  const jobs=approachPlan(design,settings,mode),cases=[];
  for(const job of jobs){
    cases.push(runApproach(job.design,job.plan,job.method));
    onProgress(cases.length,jobs.length);
  }
  return {protocol:FLIGHT_PLAN_PROTOCOL,modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,mode,
    design:validateDesign(design),settings:planSettings(settings),screen:SCREEN,
    selection:selectApproach(mode,cases),cases};
}
export function approachCSV(batch){
  const fields=['step','timeS','zM','cgM','forwardMps','verticalMps','usableKg','totalKg','pressureBar','contacts','netWh'];
  const header=['case','method','surface','charge_bar','descent_offset_m','status','model_version','build_sha256','run_id','dry_kg','capacity_l','battery_kWh','jet_max_N','speed_command_mps','step_120hz','s','z_m','cg_y_m','vz_mps','vy_mps','usable_kg','tank_kg','bar_abs','contacts','net_Wh'];
  return [header,...batch.cases.flatMap(({method,plan,design,metrics,series,record},i)=>
    series.map(s=>[i+1,method,plan.surface,design.initialPressureBar,method==='rolling'?plan.descentOffsetM:'',metrics.status,MODEL_VERSION,MODEL_BUILD_ID,record.id,metrics.dryMassKg,design.tankLitres,design.batteryKWh,design.liftNozzleMax,plan.speedMps,...fields.map(key=>s[key])]))]
    .map(row=>row.join(',')).join('\n')+'\n';
}
