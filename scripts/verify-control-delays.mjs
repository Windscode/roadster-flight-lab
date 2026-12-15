// Same wind schedule, varied observation seeds. Never infer a monotone
// delay margin from sampled nonlinear landings. See docs/height-control.md.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {DEFAULT_LANDING_TASK} from '../dist/landing-challenge.js';
import {HEIGHT_TEMPLATES} from '../dist/bounded-height-controller.js';
import {parseFormula,printFormula} from '../dist/control-expression.js';
import {hoverMatrix,radiusInterval} from '../dist/hover-linear.js';
import {runControlPair,CHECKS,pairConditions} from '../dist/control-pair.js';

const a=HEIGHT_TEMPLATES.pd;
const b=parseFormula('17 * e - 6 * v',{...a,name:'PD / high gain'}).algorithm;
const scenario='reserve';
const seeds=[31415,601,113,40517,81011,501921,982063,746833];
const windows=[];
function compact(record){
  const s=record.summary;
  return {reason:record.reason,steps:record.stepCount,initial:record.initialSnapshot.stateLabel,
    terminal:record.finalSnapshot.stateLabel,impactMps:s.firstContact?.preContactVerticalMps??null,
    tiltDeg:s.firstContact?.tiltDeg??null,settlingS:s.hoverSettlingTimeS,limitsS:s.controllerLimitedSeconds,
    windM:s.windResponse.complete?s.windResponse.heightRmseM:null};
}
for(let delaySteps=0;delaySteps<=12;delaySteps++){
  const rows=[];
  for(const seed of seeds){
    const task={...DEFAULT_LANDING_TASK,seed};
    const {baseline,candidate,comparison}=await runControlPair({task,scenario,a,b,delaySteps},{yieldEvery:0});
    assert.ok(comparison.controlled);
    assert.deepEqual(baseline.initialSnapshot.physical,candidate.initialSnapshot.physical);
    assert.equal(baseline.observationPolicy.configuration.seed,seed);
    assert.equal(baseline.observationPolicy.configuration.delayMs,delaySteps*1000/120);
    rows.push({seed,a:compact(baseline),b:compact(candidate)});
  }
  const summary=(key,graph)=>({
    completed:rows.filter(r=>r[key].reason==='stable_landing').length,
    localRadius:radiusInterval(hoverMatrix(graph,{delaySteps,lagMs:45}))
  });
  const window={delaySteps,delayMs:delaySteps*1000/120,a:summary('a',a),b:summary('b',b),rows};
  windows.push(window);
  console.log(delaySteps,window.a.completed,window.b.completed,window.b.localRadius.hi.toFixed(5));
}
assert.equal(windows[6].rows[0].b.reason,'stable_landing');
assert.equal(windows[9].rows[0].b.reason,'hard_or_tilted_touchdown');
const report={modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,protocol:'rfl.height-delay.v1',
  scope:'One crosswind schedule. Eight independent deterministic observer seeds. Delay affects sensing in both loops. Ideal vertical linearization uses a symmetric 45 ms actuator. Actual runs include valve asymmetry, contacts, lateral and attitude loops and both layers of limits.',
  stimulus:CHECKS[scenario],defaultConditions:pairConditions(DEFAULT_LANDING_TASK,scenario),
  laws:[a,b].map(algorithm=>({algorithm,formula:printFormula(algorithm)})),windows};
mkdirSync('qa/release-2.0',{recursive:true});
writeFileSync('qa/release-2.0/control-delays.json',JSON.stringify(report,null,2)+'\n');
