import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {RoadsterSim} from '../../dist/physics.js';
import {validateExperimentRecord,executeExperiment} from '../../dist/experiment-records.js';

const sel=name=>'[data-air="'+name+'"]';
const report=p=>p.evaluate(()=>window.roadsterLab.getAirTransit());
const study=async(p,key='preview')=>{
  await p.click(sel(key));
  await p.waitForFunction(()=>!window.roadsterLab.getAirTransit().busy,null,{timeout:55000});
  return report(p);
};
const step=(p,n)=>p.waitForFunction(k=>{
  const r=window.roadsterLab.getAirTransit();
  return r.steps>=k||r.last&&!r.active;
},n,{timeout:58000});
const ended=p=>p.waitForFunction(()=>!window.roadsterLab.getAirTransit().active,null,{timeout:70000});
const source=p=>p.evaluate(()=>JSON.stringify(window.roadsterLab.getState().position));
async function replay({p,download,packed,check},result){
  await p.click(sel('inspect'));
  const record=JSON.parse((await download('[data-ex-action=export-one]')).bytes.toString());
  validateExperimentRecord(record);
  const last=result.last.report;
  assert.equal(record.kind,'air-transit');assert.equal(record.id,result.recordId);
  assert.equal(record.reason,last.reason);assert.equal(record.stepCount,last.steps);
  assert.equal(record.status,last.completed?'completed':'cancelled');
  const plan=record.events.find(e=>e.type==='air_plan').detail;
  const summary=record.events.find(e=>e.type==='air_result').detail;
  assert.deepEqual(summary.report,last);assert.deepEqual(summary.compare,result.last.compare);
  assert.ok(plan.plan.goal.support&&plan.plan.goal.ground.y>25);
  const fresh=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
  assert.equal(fresh.reproduction.status,'matched');
  check('Replay of public mode changes and every fixed input',{record:packed('record',record),
    steps:last.steps,end:last.reason,status:fresh.reproduction.status});
}

await session('air-transit',import.meta.url,async api=>{
  const {p,wait,launch,state,check,shot,download,packed}=api;
  await launch();await p.click('[data-game-panel=map]');await p.click('[data-map-page=air]');
  const initial=await source(p);
  await p.fill(sel('ceilingM'),'20');
  assert.equal((await study(p)).problem,'ceiling');
  await p.fill(sel('ceilingM'),'65');
  await p.selectOption(sel('destination'),'north');
  const bridge=(await study(p)).reports.flight;
  assert.equal(bridge.completed,true);assert.ok(bridge.peakM>13&&bridge.peakM<16);
  assert.ok(bridge.travelM>205&&bridge.errorM<.1);
  check('Rejected low ceiling and flight across a blocked street',{bridge});
  await shot('bridge');
  await p.selectOption(sel('destination'),'roof');
  const {vertical,guided}=(await study(p,'gust')).reports;
  for(const r of [vertical,guided])assert.ok(r.completed&&r.touchdown.normalMps>-1.4);
  assert.ok(vertical.touchdown.errorM>.65&&guided.touchdown.errorM<.1);
  await p.locator(sel('results')).scrollIntoViewIfNeeded();await shot('gust');
  check('Paired gust arrivals',{guided:guided.touchdown,vertical:vertical.touchdown});
  const preview=await study(p);
  const {flight,finite}=preview.reports;
  assert.equal(finite.reason,'low-lift');assert.equal(flight.completed,true);
  assert.ok(flight.externalKg>950&&flight.gasKg===0&&finite.externalKg===0);
  assert.equal(await source(p),initial);assert.ok((await state()).paused);
  check('External supply and finite tank in isolated copies',{flight,finite});
  await p.locator(sel('chart')).scrollIntoViewIfNeeded();await shot('dispatch');
  await p.click(sel('launch'));await step(p,1180);
  assert.ok((await report(p)).active);
  const flying=await state();assert.ok(flying.position.y>20&&flying.research.experiment.recording);
  await shot('climb');
  await step(p,2210);await shot('roof');
  await ended(p);const outcome=await report(p),t=await state();
  assert.equal(outcome.last.report.completed,true);
  assert.equal(outcome.last.sessionOnly,false);
  assert.ok(outcome.parked&&t.paused&&!t.research.experiment.recording);
  assert.ok(t.wheelStates.every(w=>w.contact&&w.normalLoadN>0));
  assert.ok(outcome.last.compare.whole&&outcome.last.compare.sameOutcome&&outcome.last.compare.maxM<1e-7);
  assert.equal(outcome.last.report.steps,flight.steps);
  check('Exact fixed-step arrival on the roof',{report:outcome.last.report,compare:outcome.last.compare});
  await wait(2600);await shot('landed');await p.click(sel('action'));
  const data=JSON.parse((await download(sel('json'))).bytes);
  assert.equal(data.schema,'roadster-air-study-1');
  assert.equal(data.runs.live.recordId,outcome.recordId);
  assert.deepEqual(data.runs.live.history,data.runs.flight.history);
  assert.ok(t.wheelStates.every(w=>w.contactObjectId===data.runs.flight.plan.goal.support));
  const csv=(await download(sel('csv'))).bytes.toString().trim().split(/\r?\n/);
  assert.equal(csv.length,1+Object.values(data.runs).reduce((s,r)=>s+r.history.length,0));
  check('All samples on a shared chart and CSV',{samples:csv.length-1,article:packed('article',data)});
  await shot('comparison');
  await p.click(sel('back'));const back=await study(p);
  assert.ok(back.reports.flight.completed);
  assert.deepEqual(back.destination,{x:-200,z:-345});
  assert.ok((await state()).paused);assert.equal((await state()).simTime,t.simTime);
  check('Return route from the actual touchdown without a reset',{preview:back.reports.flight});
  await replay(api,outcome);
});

await session('air-transit-touch',import.meta.url,async api=>{
  const {p,launch,state,check,shot,wait}=api;
  await launch('?view=transit');
  const layout=async()=>{
    assert.ok(await p.locator('.air-transit').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    assert.ok(await p.locator('.trip-nav').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  };
  await layout();await shot('entry');
  await p.tap(sel('all'));await wait(200);
  const rect=await p.locator(sel('chart')).boundingBox();
  await p.touchscreen.tap(rect.x+rect.width*.35,rect.y+rect.height*.42);
  assert.notEqual((await report(p)).destination.x,-237.7);
  await p.selectOption(sel('destination'),'roof');
  const gust=await study(p,'gust');assert.equal(gust.reports.guided.completed,true);
  await p.locator(sel('results')).scrollIntoViewIfNeeded();await layout();await shot('gust');
  const pilot=await study(p);assert.equal(pilot.reports.flight.completed,true);
  await layout();await shot('dispatch');
  await p.tap(sel('launch'));await step(p,170);
  for(const [width,height] of [[320,690],[568,320],[390,844],[844,390]]){
    await p.setViewportSize({width,height});await shot('flying-'+width);
    const covered=await p.locator('[data-touch],[data-flight-key],[data-air=action],[data-air=record],#operation-pause')
      .evaluateAll(nodes=>nodes.filter(el=>{
        const r=el.getBoundingClientRect(),top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return !top||!el.contains(top);
      }).map(el=>el.dataset.air||el.dataset.touch||el.dataset.flightKey||el.id));
    assert.deepEqual(covered,[],width+' touch targets '+covered.join(','));
  }
  await p.tap('#operation-pause');await wait(180);
  const paused=await report(p);assert.ok(paused.active&&(await state()).paused);
  await wait(320);assert.equal((await report(p)).steps,paused.steps);
  await p.tap('#operation-pause');await step(p,paused.steps+25);
  await p.tap('[data-touch=KeyW]');await wait(200);
  const override=await report(p),current=await state();
  assert.equal(override.last.report.reason,'manual-takeover');
  assert.ok(!override.active&&!override.parked&&!current.paused&&!current.research.experiment.recording);
  assert.ok(current.position.y>2);
  check('Touch selection, rotation, pause and brake-free takeover',{before:paused.steps,after:override.last.report.steps});
  await p.tap('#compact-map');await p.tap('[data-map-page=air]');
  await layout();await replay(api,override);
},{width:320,height:690,locale:'en-US',touch:true});
