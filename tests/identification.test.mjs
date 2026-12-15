// Run from the repository root. --sweep adds a predeclared seed and delay
// matrix. The negative controls are real new flights, never edited results.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {STANDARD,runIdentification,reproduceIdentification,identificationCSV,asThrust} from '../dist/identification.js';
import {fitValve,predictValve} from '../dist/identification-fit.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';

const out='qa/release-'+REPORT_VERSION;
const evidence={modelBuildId:MODEL_BUILD_ID,clean:[],blind:[],noisy:[],rejected:[]};
const run=opts=>runIdentification({...STANDARD,...opts});
const near=(a,b,tol)=>assert.ok(Math.abs(a-b)<tol,JSON.stringify({a,b,tol}));
const rms=values=>Math.sqrt(values.reduce((n,x)=>n+x*x,0)/values.length);
function independentChecks(r){
  const {fit,training,validation,predictions}=r;
  assert.equal(r.modelBuildId,MODEL_BUILD_ID);
  assert.notEqual(training.seed,validation.seed);
  assert.equal(training.samples.commands.length,384);
  assert.equal(validation.samples.commands.length,288);
  assert.notDeepEqual(training.samples.commands.slice(0,288),validation.samples.commands);
  assert.deepEqual(training.rig.start,validation.rig.start);
  // Restrict access to the recorded sensor channel, commands, clock, and
  // inertial calibration. Neither the recipe nor either truth label exists.
  const input=new Proxy(training.samples,{get(obj,key){
    assert.ok(['channel','dtS','commands','observed','massKg','gravityMps2','initialMps'].includes(key));
    return obj[key];
  }});
  assert.deepEqual(fitValve(input),fit);
  assert.equal(fit.profile.length,6);
  assert.equal(fit.delaySteps,fit.profile.reduce((a,b)=>b.rmse<a.rmse?b:a).delaySteps);
  assert.deepEqual(predictValve(validation.samples,fit),predictions.validation);
  for(const key of ['training','validation']){
    const s=r[key].samples,p=predictions[key];
    assert.equal(s.observed.length,s.commands.length);
    const delta=s.observed.map((v,i)=>v-p.predicted[i]);
    near(p.rmse,rms(delta),1e-12);near(p.peak,Math.max(...delta.map(Math.abs)),1e-12);
    assert.deepEqual(p.residual,delta);
    assert.equal(r[key].rig.firstLimitedStep,null);
    assert.equal(r[key].rig.massKg,r[key].rig.endMassKg);
  }
  // Replacing all held-out outputs cannot change the frozen model or its
  // forward prediction. The velocity trial has one separate measured anchor.
  const independent=structuredClone(validation.samples);
  independent.observed.fill(-1);
  const recheck=predictValve(independent,fit);
  assert.deepEqual(recheck.predicted,predictions.validation.predicted);
  assert.notEqual(recheck.rmse,predictions.validation.rmse);
}

// Independent artificial source, in addition to the actual vehicle below.
// Integrate with RK4 and trapezoidal quadrature instead of reusing either
// production valve implementation. Include closing slower than opening.
for(const [gainN,openS,closeS,delaySteps] of [[73300,.016,.093,0],[41780,.124,.014,5]]){
  const commands=Array.from({length:296},(_,i)=>i<9||i>262?0:((i*271%1297)/1297)*.9);
  const n=192,h=1/120/n,raw=[];
  let x=0;
  for(const u of commands){
    let total=0;
    const d=v=>h*(gainN*u-v)/(gainN*u>v?openS:closeS);
    for(let j=0;j<n;j++){
      const a=d(x),b=d(x+a/2),c=d(x+b/2),k=d(x+c);
      const next=x+(a+2*b+2*c+k)/6;
      total+=(x+next)*.5/n;x=next;
    }
    raw.push(total);
  }
  const trace={channel:'force',commands,dtS:1/120,observed:raw.map((_,i)=>raw[i-delaySteps]??0)};
  const fit=fitValve(trace);
  near(fit.gainN,gainN,.05);near(fit.openS,openS,1e-7);near(fit.closeS,closeS,1e-7);
  assert.equal(fit.delaySteps,delaySteps);
  evidence.blind.push({gainN,openS,closeS,delaySteps,fit});
  assert.equal(fitValve({...trace,observed:raw.map(()=>0)}).error,'no-response');
  assert.equal(fitValve({...trace,commands:raw.map(()=>0)}).error,'no-input');
  assert.throws(()=>fitValve({...trace,observed:[NaN,...raw.slice(1)]}),/invalid-samples/);
}

// Identical blind lag tests with and without a thrust transducer. Integrate
// or difference using only the measured velocity, weighed mass and gravity.
for(const [specimen,lag,K,up,down] of [['stock',0,80000,.045,.025],['replacement',5,63000,.082,.038]]){
  const runs=['force','velocity'].map(sensor=>run({specimen,sensor,noise:'none',lag}));
  for(const r of runs){
    independentChecks(r);assert.equal(r.status,'identified');assert.equal(r.fit.delaySteps,lag);
    near(r.fit.gainN,K,1e-5);near(r.fit.openS,up,1e-10);near(r.fit.closeS,down,1e-10);
    assert.ok(r.predictions.validation.rmse<1e-7);
    evidence.clean.push({sensor:r.config.sensor,specimen,lag,fit:r.fit,heldRmse:r.predictions.validation.rmse});
  }
  for(const role of ['training','validation']){
    const force=runs[0][role].samples,velocity=runs[1][role].samples;
    const equivalent=asThrust(velocity.observed,velocity.initialMps,velocity);
    assert.ok(Math.max(...equivalent.map((v,i)=>Math.abs(v-force.observed[i])))<1e-6);
  }
}

const standard=run({}),inertial=run({sensor:'velocity'});
for(const r of [standard,inertial]){
  independentChecks(r);
  assert.equal(r.status,'identified');assert.equal(r.fit.delaySteps,r.config.lag);
  for(const key of ['openS','closeS','gainN'])assert.ok(Math.abs(r.fit[key]/r.reference[key]-1)<.02);
  assert.ok(r.predictions.validation.rmse<r.validation.noiseSD*2);
  const text=identificationCSV(r).trim().split('\n'),columns=text[0].split(',');
  assert.equal(text.length,673);
  for(const line of text.slice(1)){
    const row=line.split(',');assert.equal(row.length,columns.length);
    const cell=k=>row[columns.indexOf(k)],role=cell('run'),i=+cell('step');
    assert.equal(+cell('measured'),r[role].samples.observed[i]);
    assert.equal(+cell('predicted'),r.predictions[role].predicted[i]);
    assert.equal(+cell('residual'),r.predictions[role].residual[i]);
  }
  evidence.noisy.push({sensor:r.config.sensor,seeds:[r.training.seed,r.validation.seed],fit:r.fit,
    trainRmse:r.predictions.training.rmse,heldRmse:r.predictions.validation.rmse});
}

// Equal kinematics can give the wrong K. This is a structural ambiguity
// that a successful prediction alone cannot diagnose.
const biased=run({sensor:'velocity',massRatio:1.1});
assert.deepEqual(biased.training.samples.observed,inertial.training.samples.observed);
assert.deepEqual(biased.validation.samples.observed,inertial.validation.samples.observed);
near(biased.fit.gainN/inertial.fit.gainN,1.1,1e-7);
near(biased.fit.openS,inertial.fit.openS,1e-8);
near(biased.fit.closeS,inertial.fit.closeS,1e-8);
near(biased.predictions.validation.rmse,inertial.predictions.validation.rmse,1e-9);
assert.ok(biased.issues.includes('mass-bias'));
evidence.biasedMass={gainN:biased.fit.gainN,heldRmse:biased.predictions.validation.rmse};
const stress=run({sensor:'velocity',noise:'rough'});
assert.ok(stress.issues.includes('ambiguous-delay'));assert.equal(stress.status,'review');
evidence.lagAmbiguity=stress.fit.profile;
for(const [config,reason] of [[{excitation:'ramp'},'no-closing'],[{sensor:'velocity',specimen:'finite'},'pressure']]){
  const r=run(config);assert.equal(r.status,'rejected');assert.equal(r.fit,null);
  assert.equal(r.predictions,null);assert.deepEqual(r.issues,[reason]);
  if(reason==='pressure'){
    assert.ok(r.training.rig.firstLimitedStep>0&&r.training.rig.firstLimitedStep<150);
    near(r.training.rig.pressureEndBar,50,1e-8);
    assert.ok(r.training.rig.endMassKg<r.training.rig.massKg);
  }
  assert.ok(r.training.samples.observed.every(Number.isFinite));
  assert.equal(identificationCSV(r).trim().split('\n').length,673);
  evidence.rejected.push({reason,rig:r.training.rig});
}

const record=JSON.parse(JSON.stringify(standard));
record.fit.gainN=1;record.reference={openS:95};record.predictions=null;
assert.deepEqual(reproduceIdentification(record),standard);
record.training.samples.observed[4]+=1;
assert.throws(()=>reproduceIdentification(record),/capture-mismatch/);
assert.throws(()=>run({seed:0}),/invalid-settings/);
assert.throws(()=>run({massRatio:1.1}),/invalid-settings/);
assert.throws(()=>reproduceIdentification({schema:'other'}),/invalid-archive/);
mkdirSync(out,{recursive:true});
writeFileSync(out+'/identification.json',JSON.stringify(standard)+'\n');
writeFileSync(out+'/identification-summary.json',JSON.stringify(evidence,null,2)+'\n');
console.log('PASS independent valve fits, held-out predictions, inertial scale ambiguity, excitation and supply limits');

if(process.argv.includes('--sweep')){
  const rows=[];
  for(const sensor of ['force','velocity'])for(const specimen of ['stock','replacement']){
    for(const noise of ['lab','rough'])for(let j=0;j<24;j++){
      const config={sensor,specimen,noise,lag:j%6,seed:129+6163*j},r=run(config);
      const relativeError=r.fit?Object.fromEntries(['gainN','openS','closeS'].map(k=>[k,r.fit[k]/r.reference[k]-1])):null;
      if(noise==='lab'){
        assert.equal(r.fit.delaySteps,config.lag);
        assert.ok(Math.max(...Object.values(relativeError).map(Math.abs))<.05);
      }
      rows.push({...config,status:r.status,issues:r.issues,delaySteps:r.fit?.delaySteps,relativeError,
        trainRmse:r.predictions?.training.rmse,heldRmse:r.predictions?.validation.rmse});
    }
  }
  const missed=rows.filter(r=>r.delaySteps!==r.lag);
  writeFileSync(out+'/identification-sweep.json',JSON.stringify({modelBuildId:MODEL_BUILD_ID,rows},null,2)+'\n');
  console.log('Blind delay errors',missed.length,'of',rows.length,'unflagged',missed.filter(r=>r.status==='identified').length);
}
