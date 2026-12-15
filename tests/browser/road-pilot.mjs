import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {RoadsterSim} from '../../dist/physics.js';
import {executeExperiment,validateExperimentRecord} from '../../dist/experiment-records.js';

const selector=key=>'[data-pilot="'+key+'"]';
const preset=key=>'[data-pilot-preset="'+key+'"]';
const pilot=p=>p.evaluate(()=>window.roadsterLab.getRoadPilot());
const started=p=>p.waitForFunction(()=>window.roadsterLab.getRoadPilot().steps>40,null,{timeout:45000});
const ended=p=>p.waitForFunction(()=>!window.roadsterLab.getRoadPilot().active,null,{timeout:95000});
const manualHistory=p=>p.evaluate(()=>window.roadsterLab.getRouteExperience().resourceHistory);
async function downloadRecord({p,check,download,packed},last){
  await p.click(selector('inspect'));
  const record=JSON.parse((await download('[data-ex-action=export-one]')).bytes.toString());
  validateExperimentRecord(record);
  assert.equal(record.kind,'road-pilot');assert.equal(record.id,last.recordId);
  assert.equal(record.status,last.completed?'completed':'cancelled');
  assert.equal(record.stepCount,last.tracking.steps);
  assert.equal(record.reason,last.reason);
  assert.deepEqual(record.events.find(e=>e.type==='road_pilot_start').detail.config,last.config);
  assert.deepEqual(record.events.find(e=>e.type==='road_pilot_result').detail.tracking,last.tracking);
  const replay=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
  assert.equal(replay.reproduction.status,'matched');
  check('Full input replay of the automatic run',{record:packed('automatic',record),steps:record.stepCount,reason:record.reason});
}

await session('road-pilot',import.meta.url,async api=>{
  const {p,wait,launch,state,check,shot,hold}=api;
  await launch();await p.click('[data-game-panel=map]');await p.click(selector('title'));
  const prior=await manualHistory(p);
  await p.click(preset('normal'));await shot('settings');
  await p.click(selector('run'));await started(p);
  await p.keyboard.press('p');await p.waitForFunction(()=>window.roadsterLab.getState().paused);
  const paused=await pilot(p);assert.ok(paused.active);
  await wait(300);assert.equal((await pilot(p)).steps,paused.steps);
  await p.keyboard.press('p');
  await p.waitForFunction(()=>window.roadsterLab.getState().position.z>-145,null,{timeout:75000});
  await shot('corner');await ended(p);
  const baseline=(await pilot(p)).lastResult;
  assert.equal((await state()).paused,true);
  assert.equal(baseline.completed,true);assert.equal(baseline.sectors.length,4);
  assert.equal(baseline.sessionOnly,false);
  assert.ok(baseline.tracking.stopM<.3&&baseline.tracking.peakM<.5);
  check('Pause, resume and settle inside the finish',{elapsed:baseline.elapsedS,netWh:baseline.netWh,stop:baseline.tracking.stopM});

  await p.click(selector('action'));await p.click(selector('run'));await started(p);
  await hold('w',250);
  const override=await pilot(p),manual=await state();
  assert.ok(!override.active&&!override.parked&&!manual.paused&&!manual.research.experiment.recording);
  assert.equal(override.lastResult.reason,'manual-takeover');
  assert.notEqual(override.recordId,baseline.recordId);
  const autoSteps=override.lastResult.tracking.steps;
  await wait(220);assert.equal((await pilot(p)).lastResult.tracking.steps,autoSteps);
  check('Keyboard takeover closes the automatic record before human input',{automaticSteps:autoSteps});

  await p.keyboard.press('m');await p.click(preset('coast'));await p.click(selector('run'));await started(p);
  await ended(p);const second=await pilot(p),result=second.lastResult;
  assert.equal(result.completed,true);assert.equal(result.sessionOnly,false);
  assert.equal(second.baseline?.recordId,baseline.recordId);
  assert.ok(result.netWh<baseline.netWh-12&&result.elapsedS>baseline.elapsedS+1.5);
  assert.deepEqual(await manualHistory(p),prior);
  await p.click(selector('action'));await shot('compare');
  assert.equal(await p.locator('.road-pilot thead th').count(),4);
  check('Matched finishes, separate manual history',{seconds:result.elapsedS-baseline.elapsedS,netWh:result.netWh-baseline.netWh});
  await downloadRecord(api,result);
});

await session('road-pilot-mobile',import.meta.url,async api=>{
  const {p,launch,state,check,shot,wait}=api;
  await launch();await p.tap('[data-game-panel=map]');await p.tap(selector('title'));
  const road=async()=>{await p.tap('#hud-map');await p.tap('[data-map-page=road]');};
  await p.tap(selector('run'));await started(p);
  const coveredControls=()=>p.locator('[data-touch],[data-flight-key],[data-pilot=action],[data-pilot=record],#operation-pause')
    .evaluateAll(buttons=>buttons.filter(button=>{
      const r=button.getBoundingClientRect();
      return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)!==button;
    }).map(b=>b.dataset.touch||b.dataset.flightKey||b.dataset.pilot||b.id));
  for(const [width,height] of [[320,690],[568,320]]){
    await p.setViewportSize({width,height});
    await shot('touch-'+width);
    assert.deepEqual(await coveredControls(),[]);
    const overlap=await p.evaluate(()=>{
      const rect=selector=>document.querySelector(selector).getBoundingClientRect();
      const a=rect('.road-pilot-hud:not([hidden])'),b=rect('.driver-hud .speed-block');
      return Math.min(a.right,b.right)>Math.max(a.left,b.left)&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top);
    });
    assert.equal(overlap,false,'Auto controls cover the speed display');
  }
  await p.setViewportSize({width:320,height:690});
  await p.tap('[data-touch=KeyD]');
  await ended(p);assert.equal((await pilot(p)).lastResult.reason,'manual-takeover');
  await road();await p.tap(selector('run'));await started(p);
  const own=(await pilot(p)).recordId;
  await p.tap(selector('record'));
  const inspected=await state();
  assert.ok(inspected.paused&&inspected.research.open&&!inspected.research.experiment.recording);
  assert.equal(inspected.research.experiment.selectedId,own);
  assert.equal((await pilot(p)).lastResult.reason,'pilot-ended');
  check('Touch steering, no obscured controls, stop and inspect own record',{widths:[320,568],recordId:own});
  await p.tap('[data-rc-action=close]');await road();
  await p.selectOption('[data-route=condition]','after-rain-night');
  await p.tap(preset('fast'));await p.tap(selector('run'));await started(p);
  assert.equal((await pilot(p)).condition,'after-rain-night');
  const scene=await p.evaluate(()=>window.roadsterLab.getSceneConfiguration());
  assert.equal(scene.routeSurface.descriptor.presetId,'after-rain');
  assert.equal(scene.weatherPreset,'wet-night');assert.equal(scene.visualRain,false);
  await shot('night');
  await ended(p);const result=(await pilot(p)).lastResult,t=await state();
  assert.ok(t.paused&&t.speedKmh>20&&!result.completed);
  assert.equal(result.reason,'left-lane');assert.ok(result.tracking.lanePeakM>5);
  assert.ok(Math.abs(t.speedKmh-result.tracking.terminalKmh)<1e-6);
  assert.ok((await p.textContent(selector('detail'))).includes('Brake first'));
  assert.deepEqual(await manualHistory(p),[]);
  check('Damp road with night lighting, loss of lane and exact-step pause',{speed:t.speedKmh,peakM:result.tracking.lanePeakM});
  await shot('paused');await wait(2500);await p.tap(selector('action'));
  assert.ok(await p.locator('.road-pilot').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await shot('failure');await downloadRecord(api,result);
},{width:320,height:690,locale:'en-US',touch:true});
