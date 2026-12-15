import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {parseLandingArchive,reexecuteLandingTask,validateLandingResult} from '../../dist/landing-challenge.js';
import {compareConditions} from '../../dist/research-comparison.js';
import {compareLandingExecution} from '../../dist/landing-repeat.js';
import {decisionCsv} from '../../dist/control-pair.js';
import {printFormula} from '../../dist/control-expression.js';

function equalTrials(reference,actual,otherEngine=false){
  // The worker and the live page must match exactly. Node and Edge can use
  // different floating-point math libraries. Measure only fractional physical
  // outputs there, keeping commands, events, counts and verdicts exact.
  const tolerance=16*Number.EPSILON;
  const drift={tolerance,maxScaled:0,fields:{}};
  function compare(a,b,path){
    if(!otherEngine)return assert.deepEqual(a,b,path);
    if(Object.is(a,b))return;
    if(a&&b&&typeof a==='object'&&typeof b==='object'){
      assert.equal(Array.isArray(a),Array.isArray(b),path);
      assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),path);
      for(const k of Object.keys(a))compare(a[k],b[k],path+(Array.isArray(a)?'[]':'.'+k));
      return;
    }
    const physical=/^(samples\[\]|controllerIO\[\]\.physicalResponse|finalSnapshot\.state)\./.test(path);
    if(!physical||![a,b].every(x=>Number.isFinite(x)&&!Number.isInteger(x)))return assert.equal(a,b,path);
    const error=Math.abs(a-b),scaled=error/Math.max(1,Math.abs(a),Math.abs(b));
    assert.ok(scaled<=tolerance,`${path}: ${a} versus ${b}`);
    drift.maxScaled=Math.max(drift.maxScaled,scaled);
    const metric=drift.fields[path]??={count:0,maxAbsolute:0};
    metric.count++;
    metric.maxAbsolute=Math.max(metric.maxAbsolute,error);
  }
  for(const key of ['algorithm','task','initialSnapshot','status','reason','stepCount','events','controllerIO','summary','samples','finalSnapshot']){
    if(key==='initialSnapshot'||key==='finalSnapshot'){
      const a=structuredClone(actual[key].physical),b=structuredClone(reference[key].physical);
      if(key==='finalSnapshot'){
        for(const s of [a,b]){
          assert.ok(s.state._accumulator>= -1e-9&&s.state._accumulator<=.11);
          delete s.state._accumulator;
        }
      }
      compare(a,b,key);
    }else compare(actual[key],reference[key],key);
  }
  return drift;
}

async function trial({p,wait,state,launch,check,shot,packed,download},gpu){
  const control=k=>p.locator(`[data-cs="${k}"]`);
  const finished=async()=>{
    await p.waitForSelector('#control-studio[open][data-status="done"]',{timeout:30000});
    assert.equal(await p.locator('#control-studio').evaluate(e=>e.scrollWidth>e.clientWidth),false);
  };
  const pair=async()=>{
    const file=await download('[data-cs=json]');
    await p.click('[data-export=close]');
    const [baseline,candidate]=parseLandingArchive(file.bytes.toString()).records;
    assert.ok(compareConditions(baseline,candidate).controlled);
    assert.deepEqual(baseline.initialSnapshot.physical,candidate.initialSnapshot.physical);
    return {baseline,candidate};
  };
  if(gpu){
    await launch();await p.click('[data-menu-page=tools]');await p.click('#menu-tools [data-open-control]');
  }else await launch('?view=control');
  await finished();await shot('design');
  assert.equal(await control('fly').isDisabled(),!gpu);
  const nominal=await pair();
  assert.ok(nominal.candidate.summary.hoverSettlingTimeS<nominal.baseline.summary.hoverSettlingTimeS);
  assert.equal(nominal.candidate.reason,'stable_landing');
  const csv=await download('[data-cs=csv]');
  await p.click('[data-export=close]');
  assert.equal(csv.bytes.toString().replace(/^\uFEFF/,''),decisionCsv(nominal));
  check('One initial state, same commanded trajectory, all decision rows exported',{
    settlingS:[nominal.baseline,nominal.candidate].map(r=>r.summary.hoverSettlingTimeS),csvBytes:csv.bytes.length
  });
  await control('formula').fill('process.exit()');
  assert.ok(await control('run').isDisabled());
  assert.ok(await control('stage').isDisabled());
  assert.equal(await control('results').isVisible(),false);
  await control('formula').fill('2.5 * e + .5 * integrate(e, 2, 0) - 3 * filter(v, .08, 1)');
  assert.equal(await control('run').isDisabled(),false);
  await control('run').click();
  await control('run').click();
  await wait(250);
  assert.equal(await p.locator('#control-studio').getAttribute('data-status'),'idle');
  check('Unknown identifiers refused, edit clears stale traces, cancelling produces no archived pair');
  await control('preset').selectOption('edge');
  if(!gpu)await control('jump').tap();
  await p.click('[data-case=reserve]');
  await finished();
  const late=await pair(),failed=late.candidate;
  assert.equal(late.baseline.status,'completed');
  assert.equal(failed.reason,'hard_or_tilted_touchdown');
  assert.equal(failed.observationPolicy.configuration.delayMs,75);
  assert.ok(await p.locator('.cs-grid .fail').count()>0);
  assert.equal(await p.locator('[data-cs=metrics] tr:first-child td:last-child').innerText(),'—');
  if(!gpu){await control('jump').tap();await control('jump').tap();}
  await shot('delay');
  await control('delay').selectOption('6');
  await finished();
  const early=await pair(),c=early.candidate;
  assert.equal(c.observationPolicy.configuration.delayMs,50);
  assert.deepEqual(c.task,failed.task);
  assert.deepEqual(c.algorithm,failed.algorithm);
  assert.equal(c.reason,'stable_landing');
  await control('signal').selectOption('response');
  await p.locator('.cs-trace input').press('Home');
  assert.match(await p.locator('.cs-probe').innerText(),/0\.000 s/);
  await shot('response');
  check('High gain law, same prescribed crosswind with one delay change',{
    impactSpeed75:failed.summary.firstContact.preContactVerticalMps,
    impactSpeed50:c.summary.firstContact.preContactVerticalMps,
    evidence:packed('delay-pair',{late:failed,early:c})
  });
  if(!gpu){
    await control('archive').click();
    await p.waitForFunction(()=>window.roadsterApp.getState().research.landing.recordCount===2);
    await shot('stored');
    await p.click('[data-lr-present=setup]');
    await p.click('.lr-control');
    await finished();
    await control('stage').click();
    assert.equal(printFormula(JSON.parse(await p.inputValue('[data-lr=algorithm]'))),printFormula(c.algorithm.algorithm));
    check('No WebGL, archive A/B in landing library and stage B in JSON editor');
    return;
  }
  await control('fly').click();
  await p.waitForFunction(()=>window.roadsterLab.getState().research.landing.live?.step>350);
  await shot('live');
  await p.waitForFunction(()=>window.roadsterLab.getState().research.landing.recordCount===1,null,{timeout:35000});
  await shot('landed');
  if(!await p.isVisible('.research-console'))await p.click('.game-tools [data-research-console]');
  await p.click('[data-rc-tab=landing]');
  await p.click('[data-lr-present=analysis]');
  const live=JSON.parse((await download('[data-lr-action=one]')).bytes.toString());
  validateLandingResult(live);
  equalTrials(c,live);
  const receipt=compareLandingExecution(c,live);
  assert.ok(receipt.fixedMatch);
  assert.deepEqual(live.repetition,receipt);
  const replay=await reexecuteLandingTask(live,{yieldEvery:0});
  const nodeDrift=equalTrials(c,replay,true);
  const after=(await state()).research.landing;
  assert.equal(after.exitContract.authority,'pilot');
  check('Worker and live flight match exactly. Node replay preserves commands, events and verdict with measured physical differences',{
    receipt,nodeDrift,steps:live.stepCount,decisions:live.controllerIO.length,samples:live.samples.length,reason:live.reason,terminal:live.finalSnapshot.stateLabel
  });
}
await session('control',import.meta.url,tools=>trial(tools,true));
await session('control-touch',import.meta.url,tools=>trial(tools,false),
  {width:360,height:780,locale:'en-US',touch:true,webgl:false});
