import {captureExperimentSnapshot,canonicalJSON} from './experiment-records.js';
import {validateHeightAlgorithm} from './bounded-height-controller.js';
import {createLandingFixture,executeLandingTask,validateLandingResult,validateLandingTask} from './landing-challenge.js';
import {compareConditions} from './research-comparison.js';
import {windStudyPlan} from './wind-control-study.js';

// Each point in the grid is a separate deterministic A/B intervention.
// The delay applies to the existing inner and outer observations. It is
// independent of the lag parameter of the illustrative linear model.
export const CHECKS=Object.freeze({
  reference:Object.freeze({profile:null,delayMs:0}),
  reserve:Object.freeze({profile:'crosswind',seed:79219,delayMs:75}),
  stress:Object.freeze({profile:'strong',seed:79133,delayMs:100})
});
export function pairConditions(input,scenario,delaySteps=undefined){
  if(!Object.hasOwn(CHECKS,scenario))throw Error('Unrecognised control experiment');
  const config=CHECKS[scenario],task=validateLandingTask(input);
  const steps=delaySteps??config.delayMs*120/1000;
  if(!Number.isInteger(steps)||steps<0||steps>12)throw RangeError('delaySteps');
  if(!config.profile&&!steps)return {task,observation:null};
  const delayMs=steps*1000/120;
  const observation={enabled:true,seed:task.seed,delayMs,positionNoiseM:0,velocityNoiseMps:0,attitudeNoiseDeg:0,angularRateNoiseRadS:0};
  if(!config.profile)return {task,observation};
  const plan=windStudyPlan(task,config);
  Object.assign(observation,{positionNoiseM:.015,velocityNoiseMps:.035,attitudeNoiseDeg:.1,angularRateNoiseRadS:.004});
  return {task:plan.task,observation};
}

export async function runControlPair({task,scenario,a,b,delaySteps},{signal,onProgress=()=>{},yieldEvery=120}={}){
  const conditions=pairConditions(task,scenario,delaySteps);
  const algorithms=[a,b].map(value=>validateHeightAlgorithm(value).algorithm);
  const sim=createLandingFixture(conditions.task);
  if(conditions.observation)sim.setObservation(conditions.observation);
  const initialSnapshot=captureExperimentSnapshot(sim,'lab');
  const results=[];
  for(const [index,algorithm] of algorithms.entries()){
    const result=await executeLandingTask({task:conditions.task,algorithm,initialSnapshot,
      signal,yieldEvery,onProgress:s=>onProgress({index,timeS:s.timeS,phase:s.phase})});
    if(result.status==='cancelled'||signal?.aborted)throw Error('cancelled');
    results.push(result);
  }
  const [baseline,candidate]=results;
  const pair={scenario,delaySteps:Math.round((conditions.observation?.delayMs||0)*.12),baseline,candidate,comparison:compareConditions(baseline,candidate)};
  checkPair(pair,{task,scenario,a,b,delaySteps});
  return pair;
}

export function checkPair(pair,specification){
  const {task,scenario,a,b,delaySteps}=specification,{baseline,candidate}=pair;
  const conditions=pairConditions(task,scenario,delaySteps);
  if(pair.scenario!==scenario||pair.delaySteps!==Math.round((conditions.observation?.delayMs||0)*.12))throw Error('Scenario changed');
  for(const [index,record] of [baseline,candidate].entries()){
    validateLandingResult(record);
    const expected=validateHeightAlgorithm(index?b:a);
    const observer=record.initialSnapshot.physical.state._observationConfig;
    if(canonicalJSON(record.algorithm)!==canonicalJSON(expected)||
       canonicalJSON(record.task)!==canonicalJSON(conditions.task)||
       (conditions.observation?canonicalJSON(observer)!==canonicalJSON(conditions.observation):observer.enabled)||
       record.initialControllerState.lastStep!==null||record.initialControllerState.states.some(v=>v!==0)||
       record.initialControllerState.lastOutput!==0||record.initialControllerState.fault!==null)
      throw Error('Control experiment conditions changed');
  }
  const comparison=compareConditions(baseline,candidate);
  if(canonicalJSON(baseline.initialSnapshot.physical)!==canonicalJSON(candidate.initialSnapshot.physical)||
     !comparison.controlled||canonicalJSON(comparison)!==canonicalJSON(pair.comparison))
    throw Error('Unmatched initial conditions');
  return pair;
}

export function pairLibrary(pair){
  const records=[pair.baseline,pair.candidate];
  const algorithms=records.map(r=>r.algorithm.algorithm);
  if(canonicalJSON(algorithms[0])===canonicalJSON(algorithms[1]))algorithms.pop();
  return {schema:'roadster.landing-library',version:1,records,algorithms};
}

// Use numeric columns explicitly. No formula or name from an imported
// graph is ever inserted in a spreadsheet cell or rendered as HTML.
export function decisionCsv(pair){
  const lines=['arm,step,t_s,target_m,measured_m,truth_m,measured_mps,truth_mps,raw_mps2,limited_mps2,output_mps2,applied_mps2,next_step_net_mps2,requested_body_lift_N,achieved_body_lift_N,flow_kg_s,slot0,slot1,slot2,slot3'];
  for(const [index,r] of [pair.baseline,pair.candidate].entries()){
    for(const d of r.controllerIO){
      const {inputs:i,truth:t,physicalResponse:y}=d;
      lines.push([index?'B':'A',d.step,d.timeS,i.targetHeight,i.height,t.heightM,i.verticalSpeed,t.verticalSpeedMps,d.raw,
        d.limited,d.output,d.actuatorRequest?.applied,y?.netVerticalAccelerationMps2,y?.requestedBodyLiftN,y?.achievedBodyLiftN,y?.massFlowKgS,...d.states].join(','));
    }
  }
  return lines.join('\r\n')+'\r\n';
}
