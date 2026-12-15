// A finite set of independent ground-to-ground trials. Only the two named
// coordinates change. No fitted boundary, extrapolation or retained state.
import {MODEL_BUILD_ID} from './model-build.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {PHYSICS_HZ} from './physics.js';
import {AIRFRAME_LIMITS} from './airframe-design.js';
import {RangeTrial} from './range-flight.js';
import {RANGE} from './range-program.js';
import {GEAR} from './range-ground.js';
import {gearWarnings} from './frame-gear-envelope.js';
import {rangePlanFile} from './range-bridge.js';

export const GRID_SCHEMA='roadster.range-grid.v1';
export const GRID_SIZES=[3,5,7,9];
const requireGrid=(value,message)=>{if(!value)throw RangeError('Grid · '+message);};
const round=x=>Math.round(x*1e6)/1e6;
const numeric=x=>Number.isFinite(x)?x:null;
const solverReasons=['allocation','convergence'];
const L=AIRFRAME_LIMITS;
const descriptor=(key,base,min,max,span,unit,integer=false)=>({key,base,min,max,span,unit,integer});
export function coordinates({design,program:p}){
  requireGrid(p.control!=='manual','Requires an automatic trajectory or a drop');
  const drop=p.control==='drop';
  const axes=drop?[
    descriptor('height',p.height,0,2,.35,'m'),
    descriptor('pitch',p.drop.pitch,-20,20,12,'°'),
    descriptor('roll',p.drop.roll,-20,20,12,'°'),
    descriptor('vx',p.drop.vx,-8,8,3,'m/s'),
    descriptor('vz',p.drop.vz,-8,8,3,'m/s'),
    descriptor('yawRate',p.drop.yawRate,-1,1,.5,'rad/s')
  ]:[
    descriptor('duration',p.duration,2,30,Math.max(1,round(.3*p.duration)),'s'),
    descriptor('x',p.x,-12,12,5,'m'),
    descriptor('z',p.z,-10,48,Math.max(4,round(Math.abs(p.z)*.6)),'m'),
    descriptor('height',p.height,.4,12,Math.max(.8,round(p.height*.5)),'m'),
    descriptor('wind',p.wind,-16,16,12,'m/s')
  ];
  axes.push(descriptor('charge',design.initialPressureBar,L.minPressureBar,L.maxPressureBar,200,'bar'));
  for(const [i,load] of design.payloads.entries()){
    axes.push({...descriptor('mass'+i,load.massKg,L.minPayloadKg,L.maxPayloadKg,200,'kg'),load:load.id});
  }
  if(p.loss&&!drop){
    axes.push(descriptor('scale',100*p.loss.scale,0,100,50,'%'));
    axes.push(descriptor('lossStep',p.loss.step,0,Math.floor(RANGE.timeoutS*PHYSICS_HZ)-1,PHYSICS_HZ,'tick',true));
  }
  if(p.sensors&&p.sensors.source!=='truth'){
    axes.push(descriptor('delay',p.sensors.delaySteps,0,PHYSICS_HZ/2,24,'tick',true));
    if(p.sensors.source==='fusion')axes.push(descriptor('response',p.sensors.responseMs,50,2000,200,'ms',true));
  }
  return axes;
}

export function suggestedAxis(base,key){
  const axis=coordinates(base).find(a=>a.key===key);
  requireGrid(axis,'Unknown variable');
  const {span,min,max}=axis;
  const lo=Math.max(min,Math.min(max-2*span,axis.base-span));
  return {key,lo:Math.max(min,round(lo)),hi:Math.min(max,round(lo+span*2))};
}
export function suggestGrid(recipe){
  const base=rangePlanFile(recipe),p=base.program;
  const drop=p.control==='drop';
  return {base,size:5,refine:true,
    horizontal:suggestedAxis(base,drop?'height':'duration'),
    vertical:suggestedAxis(base,drop?'roll':p.mode==='finite'?'charge':'wind')};
}

function values(axis,variable,size){
  const {lo,hi}=axis;
  requireGrid(Number.isFinite(lo)&&Number.isFinite(hi)&&lo>=variable.min&&lo<hi&&hi<=variable.max,variable.key+' bounds');
  requireGrid(!variable.integer||Number.isInteger(lo)&&Number.isInteger(hi),variable.key+' integer');
  const samples=Array.from({length:size},(_,i)=>{
    const x=lo+(hi-lo)*i/(size-1);
    return i===0?lo:i===size-1?hi:variable.integer?Math.round(x):round(x);
  });
  requireGrid(samples.every((x,i)=>!i||x>samples[i-1]),variable.key+' duplicate levels');
  return samples;
}
export function gridPlan(input){
  const base=rangePlanFile(input.base),axes=coordinates(base);
  const {size,refine}=input;
  requireGrid(GRID_SIZES.includes(size)&&typeof refine==='boolean','Resolution');
  function select(a){
    const variable=axes.find(v=>v.key===a?.key);
    requireGrid(variable,'Unknown variable');
    return {key:variable.key,lo:a.lo,hi:a.hi,unit:variable.unit,samples:values(a,variable,size)};
  }
  const horizontal=select(input.horizontal),vertical=select(input.vertical);
  requireGrid(horizontal.key!==vertical.key,'Two different variables required');
  return {base,horizontal,vertical,size,refine};
}

function set(recipe,key,value){
  const {design,program:p}=recipe;
  if(key==='charge')design.initialPressureBar=value;
  else if(key.startsWith('mass'))design.payloads[+key.slice(4)].massKg=value;
  else if(key==='scale')p.loss.scale=value/100;
  else if(key==='lossStep')p.loss.step=value;
  else if(key==='delay')p.sensors.delaySteps=value;
  else if(key==='response')p.sensors.responseMs=value;
  else if(['roll','pitch','vx','vz','yawRate'].includes(key))p.drop[key]=value;
  else if(['duration','height','x','z','wind'].includes(key))p[key]=value;
  else throw RangeError('Unknown coordinate');
}

export function gridRecipe(plan,index){
  const {base,horizontal,vertical,size}=plan;
  requireGrid(Number.isInteger(index)&&index>=0&&index<size*size,'Index');
  const entry=structuredClone(base);
  set(entry,horizontal.key,horizontal.samples[index%size]);
  set(entry,vertical.key,vertical.samples[Math.floor(index/size)]);
  return rangePlanFile(entry);
}

export function summarizePoint(r){
  const touch=!!r.contact,impact=touch&&r.impact.count>0;
  return {status:r.status,reason:r.reason,steps:r.steps,
    airKg:r.airKg,usedWh:r.usedWh,remainingBar:r.pressureBar,
    peakTiltDeg:r.peakTiltDeg,peakStrokeMm:r.peakStrokeM*1000,peakNormalN:r.peakNormalN,
    contactS:touch?r.contact.touchTimeS:null,sinkMps:impact?-r.impact.verticalMps:null,
    slipMps:impact?r.impact.slipMps:null,touchTiltDeg:impact?r.impact.tiltDeg:null,
    footRadiusM:r.farthestFootM,centerErrorM:r.targetOffsetM,
    limitedS:r.limitedS,rmsM:numeric(r.trackingRmsM),endS:r.commandS};
}

function fly(recipe,slices){
  const q=new RangeTrial(recipe.design,recipe.program,{slices});
  q.start();
  while(q.active){
    if(q.steps>(RANGE.timeoutS+RANGE.preloadS+1)*PHYSICS_HZ)throw Error('Grid · runaway');
    q.step();
  }
  return {q,result:summarizePoint(q.result())};
}

export function outcome(normal,fine=null){
  if(solverReasons.includes(normal.reason)||fine&&(
    solverReasons.includes(fine.reason)||normal.reason!==fine.reason||normal.status!==fine.status
  ))return 'review';
  return normal.status==='completed'?'pass':'fail';
}
export function solvePoint(plan,index){
  const recipe=gridRecipe(plan,index),{q,result}=fly(recipe,8);
  const fine=plan.refine?fly(recipe,16).result:null;
  const {massKg,trim,overlaps}=q.setup;
  return {index,a:plan.horizontal.samples[index%plan.size],b:plan.vertical.samples[Math.floor(index/plan.size)],
    massKg,trimFeasible:trim.feasible,supportRatio:numeric(trim.supportRatio),
    warnings:overlaps.length+gearWarnings(recipe.design).length,
    status:outcome(result,fine),result,fine};
}

export function gridStats(plan,rows){
  const valid=rows.filter(Boolean),pass=valid.filter(x=>x.status==='pass');
  const count=name=>valid.filter(x=>x.status===name).length;
  // Adjacent cells differ in exactly one quantity. Only count a transition
  // when both endpoints are valid and the outcome actually changes.
  const boundaries=[];
  for(const {index,status} of valid){
    if(status==='review')continue;
    for(const j of [index-plan.size,index%plan.size?index-1:-1]){
      const neighbor=rows[j];
      if(!neighbor||neighbor.status==='review'||neighbor.status===status)continue;
      boundaries.push(status==='pass'?[index,j]:[j,index]);
    }
  }
  return {solved:valid.length,total:plan.size**2,pass:pass.length,fail:count('fail'),review:count('review'),
    warnings:valid.filter(r=>r.warnings>0).length,boundaries};
}

export function gridExport(plan,rows){
  const stats=gridStats(plan,rows);
  return {schema:GRID_SCHEMA,modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,
    controlHz:PHYSICS_HZ,contactHz:8*PHYSICS_HZ,refinedHz:plan.refine?16*PHYSICS_HZ:null,
    status:stats.solved===stats.total?'complete':'partial',plan,stats,points:rows.filter(Boolean),
    limits:{...RANGE,maxStrokeM:GEAR.maxStrokeM},
    scope:'Independent simulations at the listed samples. No interpolation or safety certification. Paired refinement changes field slices only. Review denotes a numerical failure or a changed outcome.'};
}

export function gridCSV(plan,rows){
  const points=rows.filter(Boolean);
  requireGrid(points.length,'No results');
  const fields=Object.keys(points[0].result),fine=plan.refine?fields.map(k=>'fine_'+k):[];
  const header=['index',plan.horizontal.key+'_'+plan.horizontal.unit,plan.vertical.key+'_'+plan.vertical.unit,
    'initialMassKg','trimFeasible','supportRatio','warnings','classification',...fields,...fine];
  const table=points.map(r=>[r.index,r.a,r.b,r.massKg,r.trimFeasible,r.supportRatio,r.warnings,r.status,
    ...fields.map(key=>r.result[key]),...(plan.refine?fields.map(key=>r.fine[key]):[])]);
  return [header,...table].map(r=>r.join(',')).join('\r\n')+'\r\n';
}

// This compares numerical results, not authentication or provenance. Do not
// display any imported metric until the trial has run on this build.
export function gridMatches(a,b){
  if(typeof a==='number'&&typeof b==='number')return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-7+1e-8*Math.abs(a);
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&gridMatches(a[key],b[key]));
}
export function readGrid(source){
  requireGrid(source?.schema===GRID_SCHEMA&&typeof source.modelVersion==='string'&&
    /^[0-9a-f]{64}$/.test(source.modelBuildId),'Format');
  const plan=gridPlan(source.plan);
  requireGrid(gridMatches(plan,source.plan),'Inconsistent coordinates');
  requireGrid(Array.isArray(source.points)&&source.points.length<=plan.size**2,'Point count');
  const points=new Map();
  for(const point of source.points){
    const k=point?.index;
    requireGrid(Number.isInteger(k)&&k>=0&&k<plan.size**2&&!points.has(k)&&point.result,'Point index');
    points.set(k,point);
  }
  const sameBuild=source.modelBuildId===MODEL_BUILD_ID&&source.modelVersion===MODEL_VERSION;
  return {plan,points,sameBuild};
}
