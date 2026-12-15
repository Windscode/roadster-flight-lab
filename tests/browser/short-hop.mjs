import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {RoadsterSim} from '../../dist/physics.js';
import {validateExperimentRecord,executeExperiment} from '../../dist/experiment-records.js';

const button=k=>'[data-air='+k+']';
const flight=p=>p.evaluate(()=>window.roadsterLab.getAirTransit());
async function test(api,failed=false){
  const {p,state,launch,shot,check,download,packed,wait}=api;
  await launch('?view=short-hop');
  const t=await state(),params=await p.evaluate(()=>window.roadsterLab.getParameters());
  assert.equal(t.paused,true);assert.equal(t.simTime,0);
  assert.equal(t.supplyMode,'finite');assert.equal(params.gasModel,'heos');
  assert.equal(params.tankLitres,600);assert.equal(params.dryMass,1222);
  assert.ok(Math.abs(t.pressureBar-500)<.05);
  const start=await flight(p);
  assert.equal(start.settings.path,'hop');assert.deepEqual(start.destination,{x:-200,z:-335});
  const preview=async name=>{
    await p.click(button(name));
    await p.waitForFunction(()=>!window.roadsterLab.getAirTransit().busy,null,{timeout:30000});
    const view=await flight(p);
    assert.equal(view.problem,'');return view.reports;
  };
  if(failed){
    await p.fill(button('z'),'-330');
    await p.selectOption(button('landing'),'hop');
  }else{
    const pair=await preview('gust');
    assert.ok(pair.lead.completed&&pair.baseline.completed);
    assert.ok(pair.lead.peakTrackM<pair.baseline.peakTrackM);
    await p.locator(button('results')).scrollIntoViewIfNeeded();await shot('valve');
    check('Valve lead on matched short-hop profiles',{before:pair.baseline,after:pair.lead});
  }
  const {flight:r,staged:b}=await preview('preview');
  assert.equal(r.externalKg,0);assert.equal(b.externalKg,0);assert.equal(b.reason,'low-lift');
  assert.equal(r.completed,!failed);
  if(!failed)assert.ok(r.remainingKg>20&&r.errorM<.03&&r.airborneS>3.5);
  await p.locator(button('chart')).scrollIntoViewIfNeeded();
  await shot('flight-plan');
  assert.deepEqual((await state()).position,t.position);assert.equal((await state()).gasMass,t.gasMass);
  check('Preview keeps live gas and position unchanged',{initial:t.usableGasKg,r,b});
  await p.click(button('launch'));
  await p.waitForFunction(()=>window.roadsterLab.getAirTransit().steps>=198);
  await shot('hop');
  await p.waitForFunction(()=>window.roadsterLab.getAirTransit().parked);
  const live=await flight(p),end=await state();
  assert.ok(end.paused&&live.last.compare.sameOutcome&&live.last.compare.whole&&live.last.compare.maxM<1e-7);
  assert.equal(live.last.report.steps,r.steps);
  assert.equal(end.externalGasSuppliedKg,0);
  assert.ok(Math.abs(t.gasMass-end.gasMass-r.gasKg)<1e-6);
  if(failed){
    assert.equal(r.reason,'low-lift');assert.equal(end.contactCount,0);
    assert.ok(end.position.y>.7&&end.gasMass>10&&end.usableGasKg<.001);
  }else{
    assert.equal(end.contactCount,4);assert.equal(end.mode,'drive');
    assert.ok(Math.abs(end.position.z+335)<.03&&end.pressureBar>50);
  }
  await wait(2300);await shot(failed?'interrupted':'landed');
  await p.click(button('action'));await p.locator(button('results')).scrollIntoViewIfNeeded();
  await shot('comparison');await p.click(button('inspect'));
  const record=JSON.parse((await download('[data-ex-action=export-one]')).bytes);
  validateExperimentRecord(record);
  assert.equal(record.stepCount,r.steps);assert.equal(record.id,live.recordId);
  assert.equal(record.reason,r.reason);assert.equal(record.status,failed?'cancelled':'completed');
  const playback=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
  assert.equal(playback.reproduction.status,'matched');
  check(failed?'Unpowered terminal suspended in air and replayed':'Finite landing with four wheels and matched replay',
    {record:packed('short-hop',record),compare:live.last.compare,pressureBar:end.pressureBar,gasKg:end.gasMass,
      remainingKg:end.usableGasKg,step:r.steps,contacts:end.contactCount,speed:r.speedMps,position:end.position});
}
await session('short-hop',import.meta.url,api=>test(api));
await session('short-hop-limited',import.meta.url,api=>test(api,true),{locale:'en-US',width:1280,height:800});
