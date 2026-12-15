import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {parseExperimentArchive,executeExperiment} from '../../dist/experiment-records.js';
import {RoadsterSim} from '../../dist/physics.js';

const field=name=>'[data-air="'+name+'"]';
const read=p=>p.evaluate(()=>window.roadsterLab.getAirTransit());
async function preview(p){
  await p.click(field('preview'));
  await p.waitForFunction(()=>!window.roadsterLab.getAirTransit().busy,null,{timeout:90000});
  return read(p);
}

await session('gates',import.meta.url,async({launch,p,check,shot,wait,state,download,packed})=>{
  await launch('?view=gates');
  assert.deepEqual((await read(p)).settings.via,['G01']);
  await p.fill(field('ceilingM'),'22');
  assert.equal((await preview(p)).problem,'gate-ceiling');
  assert.ok((await state()).paused);
  await p.fill(field('ceilingM'),'80');
  const r=await preview(p);
  const {flight,free,finite}=r.reports;
  assert.ok(flight.completed&&free.completed&&!finite.completed);
  assert.ok(flight.externalKg>free.externalKg);
  assert.equal(finite.reason,'low-lift');
  await p.locator(field('launch')).scrollIntoViewIfNeeded();await shot('chart');
  const sample=flight.gates[0];
  check('Low ceiling rejected, matched departure and route cost comparison',
    {report:flight,unrestricted:free,finite:finite.reason});
  await p.click(field('launch'));
  const reach=seconds=>p.waitForFunction(s=>{
    const t=window.roadsterLab.getAirTransit();
    return !t.active||t.steps>=s*120;
  },seconds,{timeout:145000});
  await reach(sample.entry.timeS-1);
  assert.equal((await read(p)).active,true);await shot('entry');
  await reach(sample.center.timeS-.6);await shot('center');
  assert.match(await p.textContent('.air-hud [data-air=detail]'),/G01/);
  await reach(sample.exit.timeS+1);
  assert.match(await p.textContent('.air-hud [data-air=detail]'),/1 \/ 1/);
  await reach(flight.elapsedS+1);
  const done=await read(p);
  assert.ok(done.parked&&done.last.report.completed);
  assert.ok(done.recordId);
  assert.deepEqual(done.last.report.gates,flight.gates);
  assert.equal(done.last.compare.maxM,0);assert.ok(done.last.compare.whole);
  await shot('touchdown');await p.click(field('action'));
  const csv=(await download(field('gateCsv'))).bytes.toString().trim().split(/\r?\n/);
  assert.equal(csv.length,3);
  assert.ok(csv[1].startsWith('flight,G01,1,')&&csv[2].startsWith('live,G01,1,'));
  assert.equal(Number(csv[2].split(',')[13]),sample.center.offsetM);
  const study=JSON.parse((await download(field('json'))).bytes);
  assert.equal(study.runs.live.recordId,done.recordId);
  assert.deepEqual(study.runs.live.report,done.last.report);
  assert.deepEqual(study.runs.flight.plan.settings.via,['G01']);
  await p.locator(field('passages')).scrollIntoViewIfNeeded();await shot('passages');
  check('Same measured entry, centre and exit in the live run, JSON and event CSV',
    {compare:done.last.compare,gate:sample,article:packed('route',study)});
  await p.click(field('inspect'));
  const [record]=parseExperimentArchive((await download('[data-ex-action=export-one]')).bytes.toString());
  assert.equal(record.id,done.recordId);
  assert.equal(record.stepCount,done.last.report.steps);
  const replay=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
  assert.equal(replay.reproduction.status,'matched');
  check('Replay fixed-step inputs in a fresh engine',{status:replay.reproduction.status,record:packed('record',record)});
});

await session('gates-touch',import.meta.url,async({launch,p,check,shot,state})=>{
  await launch('?view=gates');
  const via=field('via');
  await p.selectOption(via,'G02');await p.selectOption(via,'G03');
  assert.ok(await p.locator(via).isDisabled());
  await p.selectOption(field('destination'),'forge');
  await p.tap(field('fit'));await shot('itinerary');
  const r=await preview(p);
  const gates=r.reports.flight.gates;
  assert.deepEqual(gates.map(x=>x.code),['G01','G02','G03']);
  assert.ok(r.reports.flight.completed);assert.ok((await state()).paused);
  await p.locator(field('passages')).scrollIntoViewIfNeeded();await shot('results');
  assert.ok(await p.locator('.air-transit').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await p.tap('[data-gate=G02]');assert.deepEqual((await read(p)).settings.via,['G01','G03']);
  await p.selectOption(field('landing'),'hop');
  assert.ok(!(await read(p)).settings.via);
  assert.ok(!(await p.locator(via).isVisible()));
  check('Three gates in order, remove a middle waypoint, change to hop',
    {steps:r.reports.flight.steps,gates:gates.map(g=>[g.code,g.sign,g.center.offsetM])});
},{width:320,height:690,locale:'en-US',touch:true});
