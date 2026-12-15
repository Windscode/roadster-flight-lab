import {AirPilot} from './air-pilot.js';
import {canonicalJSON} from './experiment-records.js';
import {distance} from './airspace.js';

const axes=['steer','throttle','brake','lift','roll','pitch','boost','frontJets','rearJets'];
export function comparePaths(actual,preview){
  // Sampling agreement is a useful diagnostic. Full replay verification is
  // a separate operation applying all public commands and every fixed input.
  let count=0,maxM=0;
  for(const [i,sample] of actual.history.entries()){
    const p=preview.history[i];
    if(!p||sample.step!==p.step)break;
    maxM=Math.max(maxM,distance(sample.p,p.p));count++;
  }
  return {count,maxM,whole:count===actual.history.length&&count===preview.history.length,
    sameOutcome:actual.report.reason===preview.report.reason&&actual.report.steps===preview.report.steps};
}
export function createFlightSession({getSim,getSessionMode,getRecording,getContext,getPaused,
    onStart,onPark,onFinish,recordEvent,onComplete}){
  let active=null;
  function ownsRecord(){
    const r=getRecording();
    return !!active&&r?.recording&&r.id===active.recordId;
  }
  function open(article,name){
    const branch=article?.runs?.flight;
    if(!branch||active||getRecording()?.recording||getRecording()?.replaying||!getPaused()||
       getContext()!=='city'||getSessionMode()!=='live')throw Error('invalid-state');
    const sim=getSim();
    if(canonicalJSON(sim.exportState())!==canonicalJSON(article.initial))throw Error('stale');
    const pilot=new AirPilot(sim,branch.plan),record=onStart(name);
    if(!record?.recording||!record.id)throw Error('no-recorder');
    active={sim,pilot,recordId:record.id,branch,command:null};
    recordEvent('air_plan',{plan:branch.plan,departureKey:article.departureKey,forecast:branch.report});
  }
  function finish(reason,park=false){
    if(!active)return;
    const own=ownsRecord(),{pilot,recordId,branch}=active;
    active=null;pilot.finish(reason);
    const result={plan:pilot.plan,report:pilot.report(),events:pilot.events,history:pilot.history,source:branch.source};
    result.compare=comparePaths(result,branch);
    result.recordId=recordId;
    if(own){
      recordEvent('air_result',{report:result.report,events:result.events,compare:result.compare});
      onFinish(reason);
    }
    result.sessionOnly=!!getRecording()?.persistence?.sessionOnly;
    if(park)onPark();
    onComplete(result,park);
  }
  function beforeStep(input,dt){
    if(!active)return input;
    if(!ownsRecord())finish('recording-ended-externally');
    else if(axes.some(k=>input[k]))finish('manual-takeover');
    else if(getSim()!==active.sim||getContext()!=='city'||getSessionMode()!=='live')finish('mode-changed');
    else if(!Number.isFinite(dt)||Math.abs(dt-1/120)>1e-8)finish('non-fixed-step');
    if(!active)return input;
    active.command=active.pilot.beforeStep();
    return {...input,...active.command};
  }
  function afterStep(t,applied){
    if(!active)return;
    const {pilot,command}=active;
    pilot.afterStep(t);
    if(t.fault)finish('solver-fault',true);
    else if(!ownsRecord())finish('recording-ended-externally');
    else if(!command||axes.some(k=>(applied[k]||0)!==(command[k]||0)))finish('input-changed',true);
    else if(pilot.reason)finish(pilot.reason,true);
  }
  return {get active(){return active;},open,finish,beforeStep,afterStep,ownsRecord};
}

// Both supervisors own a live recorder. A single driver supplies each
// fixed input. Manual control, reset, context loss, etc. pre-empt both.
export function coordinatePilots(road,air){
  const current=()=>air.needsFixedStep()?air:road;
  return {
    needsFixedStep:()=>current().needsFixedStep(),
    beforeStep:(input,dt)=>current().beforeStep(input,dt),
    afterStep:(t,input,dt)=>current().afterStep(t,input,dt),
    cancel(reason){air.cancel(reason);road.cancel(reason);},
    update(){road.update();air.update();}
  };
}
