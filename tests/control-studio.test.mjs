import assert from 'node:assert/strict';
import {HEIGHT_TEMPLATES as T,validateHeightAlgorithm} from '../dist/bounded-height-controller.js';
import {parseFormula,printFormula,pdGains} from '../dist/control-expression.js';
import {RATES,LAGS_MS,hoverMatrix,testRadius,radiusInterval,hoverScreen} from '../dist/hover-linear.js';
import {compareLandingExecution} from '../dist/landing-repeat.js';
import {seriesFor,atTime} from '../dist/control-scope.js';
import {checkPair,runControlPair,pairConditions,pairLibrary,decisionCsv} from '../dist/control-pair.js';
import {DEFAULT_LANDING_TASK as task,bestLanding,reexecuteLandingTask,parseLandingArchive} from '../dist/landing-challenge.js';

const close=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<tol,`${a} ≠ ${b}`);
const law=s=>parseFormula(s).algorithm;
function roundTrip(graph){
  const copy=parseFormula(printFormula(graph),graph);
  assert.deepEqual(copy,validateHeightAlgorithm(graph));
}
Object.values(T).forEach(roundTrip);
assert.deepEqual(pdGains(T.pd),{kp:3.2,kd:3.6});
assert.equal(pdGains(T.filteredPI),null);
for(const s of [
  'e - (v - 3)', '(e + v) / (.5 * (r - 1))', 'min(h,max(v, t))', '2.5e-5 * error + -1e-8 * targetHeight',
  'clamp(-verticalSpeed + (height - r), -3, 6)', 'integrate(filter(e, 0.005, 3), 0.01, 0) / (dt + dt)',
  'filter((v/2) * (h / r), .2, 1) - clamp(t - time,-.2, .2)', '-(t * e) - (-1 + 23)'
])roundTrip(law(s));
let seed=4409;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const sample=a=>a[Math.floor(random()*a.length)];
function graph(depth){
  if(!depth||random()<.25)return {op:'const',value:sample([-1e-12,0,.2,Math.PI,-1000,1e-99,999])};
  return {op:sample(['add','sub','mul','div','max','min']),args:[graph(depth-1),graph(depth-1)]};
}
for(let i=0;i<500;i++)roundTrip({...T.pd,root:graph(5)});
for(const text of ['','1/','1e400','-1001','2e','constructor','v.y','Math.sin(e)','alert(1)','h=1','min(1)','min(1,2,3)',
  'filter(1,1e-9,2)','filter(v,.5,1)+integrate(e,1,1)','integrate(e,2,5)','integrate(e,2,t)','clamp(e,2,1)',
  '1;dt','({})','2**3','e["v"]','1:3', '4 '.repeat(3000),'('.repeat(90)+'e'+')'.repeat(90),'e+'.repeat(35)+'e']){
  assert.throws(()=>law(text),undefined,text);
}
assert.throws(()=>parseFormula('e',{...T.pd,controlHz:44}));
assert.throws(()=>parseFormula('e',{...T.pd,outputLimit:6.1}));
assert.throws(()=>parseFormula('e',{...T.pd,slewLimit:31}));

// Ideal unsaturated PD with no lag. From the quadratic formula and Jury:
// kp>0, kp*T/2 < kd < 2/T. The exact boundary must not be painted green.
let analytic=0;
for(const hz of RATES)for(const kp of [-1,.8,5.1,50.5,125.3])for(const kd of [-1,.25,2.3,9,17,45]){
  const F=hoverMatrix({...law(`${kp}*e - ${kd}*v`),controlHz:hz},{lagMs:0});
  const [a,b]=F[0],[c,d]=F[1],trace=a+d,det=a*d-b*c,disc=trace*trace-4*det;
  const rho=disc<0?Math.sqrt(det):(Math.abs(trace)+Math.sqrt(disc))/2;
  assert.equal(testRadius(F),kp>0&&kd>kp/(2*hz)&&kd<2*hz);
  const bounds=radiusInterval(F);
  assert.ok(bounds.lo<=rho+1e-9&&rho<=bounds.hi+1e-9);
  analytic++;
}
assert.equal(testRadius([[1]]),null);
assert.equal(testRadius([[-1]]),null);
for(const key of ['e+t','e+1','1/0','max(e,0)','clamp(e,0,1)','filter(h,.1,0)'])
  assert.ok(hoverScreen(law(key)).flat().every(x=>x.stable===null));
for(const [i,steps] of [0,1,3,6,9,12].entries()){
  const graph={...T.filteredPI,controlHz:RATES[i]};
  for(const lagMs of LAGS_MS){
    const F=hoverMatrix(graph,{lagMs,delaySteps:steps});
    assert.equal(F.length,2+Number(lagMs>0)+2+Math.ceil(steps*graph.controlHz/120));
    assert.ok(F.every(r=>r.length===F.length&&r.every(Number.isFinite)));
    if(steps*graph.controlHz>120)assert.equal(F.at(-1).at(-2),1);
  }
}
const F=hoverMatrix(T.pd,{delaySteps:3,lagMs:0});
assert.deepEqual(F.at(-1),[0,0,1,0]);
assert.deepEqual(F.at(-2).map(x=>x||0),[-3.2,-3.6,0,0]);
close(F[1][2],1/120);close(F[1][3],1/120);
close(F[0][2],.5/120**2);close(F[0][3],1.5/120**2);
assert.throws(()=>hoverMatrix(T.pd,{delaySteps:13}));
assert.throws(()=>pairConditions(task,'__proto__'));
assert.throws(()=>pairConditions(task,'reference',2.5));
assert.equal(pairConditions(task,'reference',0).observation,null);
assert.equal(pairConditions(task,'reference',12).observation.positionNoiseM,0);
assert.equal(pairConditions(task,'reserve').observation.delayMs,75);
assert.equal(pairConditions(task,'stress').observation.delayMs,100);

const spec={task,scenario:'reserve',a:T.pd,b:law('17*e - 6*v')};
const fast=await runControlPair({...spec,delaySteps:6},{yieldEvery:0});
const late=await runControlPair(spec,{yieldEvery:0});
const rerun=await reexecuteLandingTask(late.candidate,{yieldEvery:0});
assert.equal(fast.candidate.reason,'stable_landing');
assert.equal(late.baseline.reason,'stable_landing');
assert.equal(late.candidate.reason,'hard_or_tilted_touchdown');
assert.ok(late.candidate.summary.firstContact.preContactVerticalMps>1.4);
assert.deepEqual(late.candidate.task,fast.candidate.task);
assert.deepEqual(late.candidate.controllerIO,rerun.controllerIO);
assert.deepEqual(late.candidate.finalSnapshot.physical,rerun.finalSnapshot.physical);
assert.ok(late.comparison.controlled);
const terminal=structuredClone(rerun);
assert.equal(compareLandingExecution(late.candidate,terminal).fullStateMatch,true);
terminal.finalSnapshot.physical.state._accumulator=.003;
let receipt=compareLandingExecution(late.candidate,terminal);
assert.equal(receipt.fullStateMatch,false);
assert.equal(receipt.fixedMatch,true);
assert.equal(receipt.repeatCarryS,.003);
terminal.finalSnapshot.physical.state._accumulator=.2;
assert.equal(compareLandingExecution(late.candidate,terminal).fixedMatch,false);
terminal.finalSnapshot.physical.state._accumulator=0;
terminal.finalSnapshot.physical.state.gasMass-=1e-10;
terminal.controllerIO[14].output+=1e-10;
receipt=compareLandingExecution(late.candidate,terminal);
assert.deepEqual(receipt.different,['finalSnapshot','controllerIO']);
assert.equal(receipt.firstTraceDifference.step,28);
const base=[fast.baseline,late.baseline];
for(const r of base)assert.equal(bestLanding(base,r.task,r.algorithm.hash,r),r);
assert.equal(bestLanding(base,base[0].task,base[0].algorithm.hash),null);
assert.equal(bestLanding([fast.candidate],late.candidate.task,late.candidate.algorithm.hash,late.candidate),null);
assert.throws(()=>checkPair(late,{...spec,delaySteps:6}));
assert.throws(()=>checkPair(fast,spec));
assert.throws(()=>checkPair({...late,baseline:fast.baseline},spec));
const lib=pairLibrary(late);
assert.deepEqual(parseLandingArchive(JSON.stringify(lib)).records.map(r=>r.summary),lib.records.map(r=>r.summary));
const csv=decisionCsv(late).trim().split('\r\n');
assert.equal(csv.length,late.candidate.controllerIO.length+late.baseline.controllerIO.length+1);
assert.ok(csv.every(line=>line.split(',').length===csv[0].split(',').length));
const series=seriesFor(late,'height');
assert.equal(atTime(series.points[2],10),null);
assert.ok(atTime(series.points[1],10));
assert.equal(atTime(series.points[1],1.02)[0],1);
assert.equal(seriesFor(late,'response').points[2][87][1],late.candidate.controllerIO[87].physicalResponse.netVerticalAccelerationMps2);
const fault=await runControlPair({...spec,b:law('1/0')},{yieldEvery:0});
assert.equal(fault.candidate.reason,'controller_fault');
assert.equal(fault.candidate.stepCount,0);
assert.equal(fault.candidate.summary.windResponse.complete,false);
assert.equal(atTime(seriesFor(fault,'raw').points[2],0),null);
const cancel=new AbortController();
cancel.abort();
await assert.rejects(runControlPair(spec,{signal:cancel.signal}),/cancelled/);
console.log(JSON.stringify({analytic,delayImpactMps:[fast,late].map(r=>r.candidate.summary.firstContact.preContactVerticalMps)}));
