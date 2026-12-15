import {RANGE_SCHEMA,FIELD_BYTES,validateRangeRecord} from './range-record.js';
import {TEST_PLANS} from './range-program.js';
import {FRAME_SCHEMA,SENSOR_FRAME_SCHEMA,validateRecipe} from './frame-protocol.js';
import {airframePreset} from './airframe-lab.js';
import {RECIPE_SCHEMA,SENSOR_RECIPE_SCHEMA} from './frame-files.js';
import {appendTrial,recentTrials} from './trial-store.js';

const DB='roadster-flight-range';
export const LIMIT=8;
const DATA='roadster-flight-range-pair-1';
import {DESIGN,rangePlanFile,fromWorkshop} from './range-bridge.js';
export {rangePlanFile,fromWorkshop};
const check=(ok,why)=>{if(!ok)throw RangeError('Flight range · '+why);};

export function examplePair(which){
  if(which==='layout'){
    return ['balanced','hex'].map((id,i)=>({
      design:airframePreset(id),program:{...TEST_PLANS.hop,control:'vector',
        loss:{id:i?'lift-3':'lift-FR',step:48,scale:0}}
    }));
  }
  throw RangeError('Unknown example');
}
export function bundle(tracks){
  check(tracks.length===1||tracks.length===2,'tracks');
  return tracks.length===1?tracks[0].record:{schema:DATA,records:tracks.map(t=>t.record)};
}
export function inspect(value){
  if([RECIPE_SCHEMA,SENSOR_RECIPE_SCHEMA,FRAME_SCHEMA,SENSOR_FRAME_SCHEMA].includes(value?.schema)){
    return {plan:fromWorkshop(value),workshop:true};
  }
  if(value?.schema===DESIGN)return {plan:rangePlanFile(value)};
  if(value?.schema==='roadster-airframe-1')return {plan:rangePlanFile({design:value,program:TEST_PLANS.hop})};
  const records=value?.schema===DATA?value.records:value?.schema===RANGE_SCHEMA?[value]:null;
  check(Array.isArray(records)&&(records.length===1||records.length===2),'format');
  const verified=records.map(validateRangeRecord);
  return {records,verified,sameBuild:verified.every(r=>r.sameBuild)};
}
export async function readFile(file){
  check(file.size<=FIELD_BYTES*2,'24 MiB');
  return inspect(JSON.parse(await file.text()));
}
export async function loadLibrary(){
  const history=await recentTrials(DB);
  return history.filter(row=>{
    try{return Number.isFinite(row.time)&&!!inspect(row.item).records;}
    catch{return false;}
  });
}
export async function archive(tracks){
  // Store only simulations produced here. Opening or rechecking old
  // records must never evict anything from the on-device history.
  check(tracks.every(t=>t.verdict==='new'),'source');
  return appendTrial(DB,{time:Date.now(),item:bundle(tracks)},LIMIT);
}

export function calculate(job,signal){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./range-worker.js',import.meta.url),{type:'module'});
    const finish=(fn,value)=>{
      clearTimeout(timer);worker.terminate();
      signal?.removeEventListener('abort',abort);fn(value);
    };
    const timer=setTimeout(()=>finish(reject,Error('Solver timeout')),60000);
    const abort=()=>finish(reject,new DOMException('Cancelled','AbortError'));
    if(signal?.aborted)return abort();
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>data.error?finish(reject,Error(data.error)):finish(resolve,data.results);
    worker.onerror=e=>finish(reject,Error(e.message||'Solver unavailable'));
    worker.onmessageerror=()=>finish(reject,Error('Solver response'));
    try{worker.postMessage(job);}catch(error){finish(reject,error);}
  });
}
