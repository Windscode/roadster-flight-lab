import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {parseCityFlightArchive} from '../../dist/city-flight-challenge.js';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';

await session('planner',import.meta.url,async({p,wait,shot,launch,check,packed,download})=>{
 const vehicle=()=>p.evaluate(()=>{
   const lab=window.roadsterLab,t=lab.getState();
   return {time:t.simTime,position:t.position,velocity:t.velocity,rotation:t.quaternion,gas:t.gasMass,pressure:t.pressureBar,
     params:lab.getParameters(),battery:t.energyAccounting.remainingJ,context:t.context,mode:t.mode,
     quality:t.quality,camera:t.cameraMode,records:lab.getCityFlightRecords().length};
 });
 const review=()=>p.evaluate(()=>window.roadsterLab.getCityFlight().review);
 const scores=i=>p.locator('#ap-scores [data-case="'+i+'"]').waitFor({state:'visible',timeout:75000});
 const watch=async()=>{
   await p.click('#ap-watch');await p.waitForSelector('.city-review-deck:visible');
   await p.waitForFunction(()=>window.roadsterLab.getCityFlight().review?.playing);
 };
 const back=async()=>{
   await p.click('.city-review-deck [data-cf-action=return-live]');
   await p.waitForSelector('#ap-watch:enabled');await wait(300);
 };
 const toggle=()=>p.click('[data-cf-action=play-review]');
 await launch();
 await p.click('[data-menu-page=tools]');await p.click('[data-open-plan]');
 const initial=await vehicle();await scores(1);await shot('planner');
 assert.equal(await p.locator('#ap-scores .ap-done').count(),1);
 const record=parseCityFlightArchive((await download('#ap-json')).bytes.toString()).records[0];
 const m=record.approachStudy.metrics;
 assert.equal(record.attemptClass,'practice');
 assert.equal(record.status,'completed');assert.ok(m.screened&&m.usableKg>25);
 assert.ok(Math.abs(record.summary.onboardDischargedKg-m.gasUsedKg)<1e-8);
 const csv=(await download('#ap-csv')).bytes.toString().trim().split('\n');
 assert.ok(csv.length>260&&csv.every(line=>line.split(',').length===25));
 assert.ok(csv.slice(1).every(line=>line.split(',')[7]===MODEL_BUILD_ID));
 check('two isolated city approaches and real CSV / JSON downloads',{...m,csvSamples:csv.length-1,run:packed('rolling',record)});
 await watch();
 await p.selectOption('[data-review=speed]','0.25');await wait(560);await toggle();
 const atPause=await review();
 assert.ok(!atPause.playing&&atPause.step>0&&atPause.step<record.stepCount);
 await wait(320);assert.deepEqual(await review(),atPause);
 const gate=record.events.findIndex(e=>e.type==='gate_crossing');
 assert.ok(gate>0);
 await p.selectOption('[data-review=events]',String(gate));
 await p.waitForFunction(step=>window.roadsterLab.getCityFlight().review?.step===step,record.events[gate].step);
 await shot('flight-review');
 await p.locator('[data-review=step]').press('Home');
 await p.waitForFunction(()=>window.roadsterLab.getCityFlight().review?.step===0);
 await p.selectOption('[data-review=speed]','1');await toggle();
 await p.waitForFunction(()=>window.roadsterLab.getCityFlight().review?.complete);
 const end=await review();
 assert.equal(end.step,record.stepCount);assert.equal(end.reproduction,'matched');
 await toggle();
 await p.waitForFunction(()=>window.roadsterLab.getCityFlight().review?.playing);
 await back();assert.deepEqual(await vehicle(),initial);
 check('pause, event seek, rewind, 120 Hz reproduction, restart and restore live resources and rank',{atPause,gateStep:record.events[gate].step,end});
 await p.selectOption('#ap-mode','roads');await p.click('#ap-run');await p.click('#ap-stop');
 assert.ok(await p.locator('#ap-load').isDisabled());assert.deepEqual(await vehicle(),initial);
 await p.click('#ap-run');await scores(11);await shot('paired-roads');
 const roads=await p.innerText('#ap-guide');assert.match(roads,/[-−]2/);
 await p.selectOption('#ap-mode','pressure');await p.click('#ap-run');await scores(7);
 const pressure=await p.innerText('#ap-guide');assert.match(pressure,/400 bar/);
 const selected=parseCityFlightArchive((await download('#ap-json')).bytes.toString()).records[0];
 assert.ok(selected.approachStudy.metrics.screened);
 assert.equal(selected.liveExperiment.initialSnapshot.physical.params.initialPressureBar,400);
 await p.click('#ap-load');await p.waitForSelector('#rig-planner');
 assert.equal(await p.inputValue('#rig-supply'),'finite');assert.equal(await p.inputValue('#rig-gas-model'),'heos');
 const saved=JSON.parse((await download('#rig-export')).bytes.toString());
 assert.equal(saved.draft.initialPressureBar,400);
 assert.deepEqual(await vehicle(),initial);
 await p.click('#rig-planner');await scores(1);
 assert.equal(await p.inputValue('#ap-design'),'draft');
 await p.setViewportSize({width:390,height:844});await p.locator('#ap-chart').scrollIntoViewIfNeeded();await shot('planner-narrow');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.click('#ap-close');await wait(400);
 assert.deepEqual(await vehicle(),initial);
 check('cancelled worker, paired roads, pressure screen, round trip via design B, narrow viewport',{roads,pressure,selected:selected.approachStudy.metrics});
});
