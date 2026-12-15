import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';
import {reproduceIdentification} from '../../dist/identification.js';

async function ready(p,status='identified'){
  await p.waitForSelector('#ident-state[data-status="'+status+'"]');
  await p.waitForSelector('#ident-trace svg');
  await p.waitForSelector('#ident-json:enabled');
  assert.equal(await p.locator('#app').evaluate(el=>el.inert),true);
  assert.equal(await p.evaluate(()=>window.roadsterApp.getState().identifying),true);
}
async function closed(p){
  await p.waitForSelector('#identification-lab',{state:'hidden'});
  assert.equal(await p.locator('#app').evaluate(el=>el.inert),false);
  assert.equal(await p.evaluate(()=>window.roadsterApp.getState().identifying),false);
}
async function record(download){
  const file=await download('#ident-json'),data=JSON.parse(file.bytes.toString());
  assert.equal(data.modelBuildId,MODEL_BUILD_ID);
  const replay=reproduceIdentification(data);
  assert.equal(replay.status,data.status);
  if(data.fit){
    assert.ok(Math.abs(replay.fit.openS-data.fit.openS)<1e-8);
    assert.ok(Math.abs(replay.fit.closeS-data.fit.closeS)<1e-8);
    assert.equal(replay.fit.delaySteps,data.fit.delaySteps);
  }
  return data;
}
await session('identification',import.meta.url,async({p,launch,check,shot,packed,download})=>{
  await launch();
  await p.click('[data-menu-page="tools"]');
  await p.click('#menu-tools [data-open-identify]');
  await ready(p);
  await shot('holdout');
  const stock=await record(download);
  assert.ok(Math.abs(stock.fit.gainN-80000)<1000);
  const csv=(await download('#ident-csv')).bytes.toString().trim().split('\n');
  assert.equal(csv.length,673);
  assert.equal(csv[1].split(',')[1],'training');
  assert.equal(csv.at(-1).split(',')[1],'validation');
  await p.click('#ident-reveal');
  assert.match(await p.innerText('#ident-metrics'),/80\.00/);
  await p.click('[data-role=training]');
  const trace=p.locator('#ident-trace');
  await trace.press('Home');assert.equal(await trace.getAttribute('aria-valuenow'),'1');
  const before=await p.innerText('#ident-reading');
  await trace.press('ArrowRight');assert.notEqual(await p.innerText('#ident-reading'),before);
  await trace.press('End');assert.equal(await trace.getAttribute('aria-valuenow'),'384');
  check('Live menu, isolated training / holdout, keyboard cursor, CSV and JSON reproduction',
    {stock:packed('stock',stock),csvRows:csv.length-1});
  await p.click('[data-sensor=velocity]');await p.selectOption('#ident-massRatio','1.1');
  assert.ok(await p.isDisabled('#ident-json'));
  await p.click('#ident-run');await ready(p,'review');
  const biased=await record(download);assert.ok(biased.issues.includes('mass-bias'));
  assert.ok(Math.abs(biased.fit.gainN-88000)<1000);
  await p.click('[data-export=close]');
  await p.click('#ident-equivalent');assert.match(await p.innerText('#ident-reading'),/kN/);
  await p.click('#ident-delay summary');
  assert.equal(await p.locator('#ident-profile tbody tr').count(),6);
  await shot('scale-ambiguity');
  check('Velocity-only fit with biased mass, differencing and all six lag hypotheses',{fit:biased.fit});
  await p.selectOption('#ident-excitation','ramp');await p.click('#ident-run');await ready(p,'rejected');
  const failed=await record(download);assert.equal(failed.fit,null);assert.deepEqual(failed.issues,['no-closing']);
  await p.click('[data-export=close]');await shot('unexcited');
  const altered=structuredClone(stock);altered.training.samples.observed[4]+=1;
  const upload=archive=>p.setInputFiles('#ident-file',{name:'record.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(archive))});
  await upload(altered);await p.waitForSelector('#ident-alert:visible');
  await upload(stock);
  await p.waitForSelector('#ident-state[data-imported=true]');await ready(p);
  assert.deepEqual(await record(download),stock);
  check('One-sided input rejected, changed samples refused, original JSON independently recomputed',{reason:failed.issues});
  await p.keyboard.press('Escape');await closed(p);
  assert.ok(await p.isVisible('#menu-tools'));
  check('Escape returns control to the application menu');
});

await session('identification-numerical',import.meta.url,async({p,launch,check,shot,download})=>{
  await launch('?view=identify');
  await ready(p);
  assert.equal(await p.locator('html').getAttribute('lang'),'en');
  assert.match(await p.innerText('#ident-title'),/Lift valve/);
  assert.doesNotMatch(await p.innerText('#identification-lab'),/[\u4e00-\u9fff]/);
  const noOverflow=async()=>{
    const overflow=await p.locator('#identification-lab :is(.id-shell,.id-scroll,.id-actions,.id-grid,#ident-output,#ident-config)').evaluateAll(
      nodes=>nodes.map(x=>x.scrollWidth-x.clientWidth));
    assert.ok(overflow.every(d=>d<=1),JSON.stringify(overflow));
  };
  await noOverflow();await shot('touch');
  const cursor=p.locator('#ident-trace'),old=await cursor.getAttribute('aria-valuenow');
  await cursor.tap({position:{x:251,y:132}});assert.notEqual(await cursor.getAttribute('aria-valuenow'),old);
  await p.tap('#ident-jump');await p.tap('[data-sensor=velocity]');
  await p.selectOption('#ident-noise','rough');await p.tap('#ident-run');await ready(p,'review');
  const rough=await record(download);
  assert.ok(rough.issues.includes('ambiguous-delay'));
  await p.tap('[data-export=close]');
  await p.tap('#ident-delay summary');await noOverflow();
  await shot('sensor-lag');
  check('English touch layout without WebGL, ambiguous integer delay',{issues:rough.issues,lag:rough.fit.delaySteps});
  await p.tap('#ident-jump');await p.selectOption('#ident-specimen','finite');
  await p.tap('#ident-run');await ready(p,'rejected');
  const exhausted=await record(download);
  assert.equal(exhausted.fit,null);assert.deepEqual(exhausted.issues,['pressure']);
  await p.setViewportSize({width:320,height:650});await noOverflow();
  await p.tap('#ident-close');await closed(p);
  await p.tap('#graphics-status [data-open-identify]');await ready(p,'rejected');
  check('Pressure-limited record retained on return from the graphics fallback',{firstLimitedStep:exhausted.training.rig.firstLimitedStep});
  await p.tap('#ident-reset');await p.tap('#ident-close');await closed(p);
  await p.tap('#graphics-status [data-open-identify]');
  await p.tap('#ident-reset');await ready(p);
  await p.waitForSelector('.export-job-card[data-folded=true]');
  const fresh=await record(download);assert.equal(fresh.config.specimen,'stock');
  check('Cancel and reopen leave no stale worker result');
},{webgl:false,width:390,height:844,touch:true,locale:'en-US'});
