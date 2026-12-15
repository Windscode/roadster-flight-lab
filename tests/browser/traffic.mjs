import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {validateExperimentRecord} from '../../dist/experiment-records.js';

await session('traffic',import.meta.url,async({p,state,wait,launch,check,shot,raw,download,packed})=>{
  const fleet=()=>p.evaluate(()=>window.roadsterLab.getTraffic());
  const visual=()=>p.evaluate(()=>window.roadsterLab.getPerformance().scene.traffic);
  const task=key=>p.click('[data-ex-action="'+key+'"]');
  const ready=()=>p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
  const enter=async(loc,light)=>{
    await p.selectOption('#launch-district',loc);await ready();
    await p.selectOption('#launch-weather',light);await wait(300);await ready();
    await p.click('#play-city');await wait(660);await ready();
  };
  const open=async()=>{
    if(!await p.locator('.research-console').isVisible())await p.click('.game-tools [data-research-console]');
    await p.click('[data-rc-tab=experiments]');
  };
  await launch();
  await enter('traffic','wet-night');
  const init=await state(),a=await fleet();
  assert.equal(a.length,18);assert.equal(init.traffic.vehicles,a.length);
  assert.ok(Math.abs(init.position.x+202.55)<.01);
  await p.keyboard.press('F9');await shot('commute');
  await p.keyboard.press('F9');
  await p.click('#operation-pause');await wait(350);
  const stopped=await fleet();assert.ok((await state()).paused);
  assert.ok(stopped[0].position.z>a[0].position.z);
  await wait(540);assert.deepEqual(await fleet(),stopped);
  const draw=await visual();assert.ok(draw.enabled&&draw.count===18&&draw.triangles>0&&draw.batches<=12);
  check('Two signed loops, real vehicle movement and full pause',{draw,roadster:init.position,lead:stopped[0].position});
  await p.click('#operation-pause');await open();await task('record');
  await p.waitForFunction(()=>window.roadsterLab.getState().research.experiment.recording);
  await p.click('[data-rc-action=close]');await wait(240);
  if((await state()).paused)await p.click('#operation-pause');
  await p.keyboard.down('w');
  try{
    await p.waitForFunction(()=>window.roadsterLab.getState().forwardSpeedKmh>92);
    await raw('closing');
    await p.waitForFunction(()=>window.roadsterLab.getState().traffic.vehicleImpactOnsets>=1,null,{timeout:15000});
  }finally{await p.keyboard.up('w');}
  await p.keyboard.down('Space');await wait(400);await raw('impact');await wait(2750);await p.keyboard.up('Space');
  const hit=await state(),hazards=(await fleet()).filter(c=>c.signal==='hazard');
  assert.ok(hit.traffic.stopped>=1&&hazards.length>0&&!hit.fault);
  await shot('hazards');
  check('Real keyboard encounter, braking and hazard lights',{timeS:hit.simTime,traffic:hit.traffic,
    hazards:hazards.map(c=>c.id),position:hit.position,velocity:hit.velocity});
  await open();await task('stop-record');
  await p.waitForFunction(()=>window.roadsterLab.getState().research.experiment.recordCount>0);
  const record=JSON.parse((await download('[data-ex-action=export-one]')).bytes);
  validateExperimentRecord(record);
  assert.equal(record.initialSnapshot.physical.traffic.cars.length,18);
  assert.ok(record.finalSnapshot.physical.traffic.cars.some(c=>c.stopped));
  await p.click('[data-export=close]');await task('numeric-replay');
  await p.waitForSelector('[data-ex-action=export-analysis]:enabled',{timeout:60000});
  const archive=JSON.parse((await download('[data-ex-action=export-analysis]')).bytes);
  const numeric=archive.analysis?.reproduction;
  assert.equal(numeric?.status,'matched',JSON.stringify(numeric?.firstDivergence));
  check('Worker replay of the shared crash scene',{steps:record.stepCount,status:numeric.status,
    compared:numeric.controller.comparedScalars,record:packed('traffic-record',record),analysis:packed('traffic-worker',archive)});
  await p.click('[data-export=close]');await p.click('[data-rc-action=close]');
  await p.keyboard.press('Escape');await p.waitForSelector('#game-menu:visible');
  await enter('city','clear-day');assert.equal(await fleet(),null);
  const disabled=await visual();assert.equal(disabled.triangles,0);
  assert.equal((await state()).traffic,undefined);
  check('Reset clears the optional fleet in both solvers and rendering',{disabled});
  await p.keyboard.press('Escape');await p.waitForSelector('#game-menu:visible');
  await enter('traffic','dusk');
  await p.keyboard.press('h');await wait(1900);
  await p.keyboard.down('e');await wait(1550);await p.keyboard.up('e');
  await wait(500);
  const high=await state();
  assert.ok(high.position.y>6&&high.contactCount===0&&!high.fault);
  await p.keyboard.press('F9');await shot('flyover');await p.keyboard.press('F9');
  await p.keyboard.press('l');
  await p.waitForFunction(()=>{const t=window.roadsterLab.getState();return t.contactCount===4&&t.mode==='drive'&&!t.maneuver;});
  const low=await state();assert.ok(!low.fault&&low.traffic.stopped===0);
  check('Lift, fly and land with active traffic',{heightM:high.position.y,landM:low.position.y,traffic:low.traffic});
});
