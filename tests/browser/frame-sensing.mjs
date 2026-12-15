import assert from 'node:assert/strict';
import {session,root,hash} from './session.mjs';
import {FRAME_SCHEMA,SENSOR_FRAME_SCHEMA,frameCsv,recomputeFrame} from '../../dist/frame-protocol.js';
import {sensorCsv,replayMeasurements} from '../../dist/frame-sensing.js';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';

const page=new URL('frame-studio.html',root).href;
const ready=p=>p.waitForFunction(()=>window.frameLab?.getState().ready);
const records=(p,n)=>p.waitForFunction(count=>{
  const s=window.frameLab.getState();
  return s.mode==='review'&&!s.busy&&s.records===count;
},n);
const state=p=>p.evaluate(()=>window.frameLab.getState());
const mode=m=>'[data-mode='+m+']';
const action=a=>'[data-act='+a+']';

async function marker(p,id){
  const probe=p.locator('[data-probe]');
  await probe.locator('span').waitFor({state:'visible'});
  const delta=await probe.evaluate((e,id)=>{
    const {screen:q}=window.frameLab.getState().view.parts.find(part=>part.id===id);
    const m=new DOMMatrix(getComputedStyle(e).transform);
    return Math.hypot(q.x-m.m41,q.y-m.m42);
  },id);
  assert.ok(delta<.12,'Sensor marker off part centre by '+delta+' px');
  return delta;
}
async function fit(p){
  const overflow=await p.evaluate(()=>{
    const visible=['body','#flight-fields','#inspector','#timeline','#history','#sensor-options',
      '[data-instruments]','#sense-studies','[data-sensor-rms]'].map(s=>document.querySelector(s)).filter(e=>e?.clientWidth);
    const clip=visible.filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.id||e.tagName);
    const trace=document.getElementById('trace-values');
    if(trace?.getBoundingClientRect().right>document.getElementById('chart').getBoundingClientRect().right+1)clip.push('cursor');
    return clip;
  });
  assert.deepEqual(overflow,[]);
}
function unpack(bytes){
  assert.equal(bytes.readUInt32LE(0),0x46546c67);
  const end=20+bytes.readUInt32LE(12),gltf=JSON.parse(bytes.subarray(20,end));
  const extras=gltf.nodes.find(n=>n.extras?.project).extras;
  return {binary:hash(bytes.subarray(end)),meshes:gltf.meshes.length,extras};
}

await session('frame-sensing',import.meta.url,async({p,wait,shot,check,download,packed})=>{
  const act=a=>p.click(action(a));
  const input=async(selector,value)=>{await p.fill(selector,String(value));await p.press(selector,'Tab');};
  const file=async kind=>{
    await p.click('#save');
    const {bytes}=await download('[data-export-frame='+kind+']');
    await p.click('[data-export=close]');return bytes;
  };
  const send=archive=>p.setInputFiles('#open-file',{name:'frame.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(archive))});
  await p.goto(page);await ready(p);
  const start=await state(p);
  assert.ok(start.view.webgl&&start.view.triangles>50000);
  const original=unpack(await file('model'));
  assert.equal(original.extras.instrument,undefined);
  await p.click(mode('fly'));
  await act('sense-studies');await fit(p);await shot('studies');
  await p.click('[data-study=feedback]');await records(p,2);
  const delayed=await state(p);
  assert.deepEqual(delayed.recipe,start.recipe);
  assert.ok(delayed.a.positionRmsM>2&&delayed.b.positionRmsM<.5);
  assert.match(await p.textContent('[data-study-note]'),/光学保持.*融合/);
  await shot('delayed-feedback');
  const flight=JSON.parse(await file('trial'));
  assert.equal(flight.modelBuildId,MODEL_BUILD_ID);
  assert.equal(flight.schema,SENSOR_FRAME_SCHEMA);
  assert.equal(recomputeFrame(flight).verdict.status,'matched');
  const csv=await file('samples'),raw=await file('sensors');
  assert.equal(csv.toString(),frameCsv(flight));assert.equal(raw.toString(),sensorCsv(flight));
  let observed=0;
  replayMeasurements(flight,(step,o)=>{
    if(step%6===0){
      const saved=flight.samples[step/6].sensing;
      assert.deepEqual(saved.optical,o.optical);assert.deepEqual(saved.fusion,o.fusion);
      observed++;
    }
  });
  assert.equal(observed,121);
  const project=JSON.parse(await file('design')),assembled=unpack(await file('model'));
  assert.equal(assembled.meshes,original.meshes);
  assert.equal(assembled.binary,original.binary);
  assert.deepEqual(assembled.extras.project,project);
  assert.deepEqual(assembled.extras.instrument.positionM,flight.sensorLog.armM);
  assert.equal(assembled.extras.instrument.mountId,'load-2');
  assert.equal(await p.inputValue('#metric'),'positionErrorM');
  await p.selectOption('#metric','sense-y');
  assert.equal(await p.locator('#trace-values tspan').count(),3);
  const held=await p.locator('#chart polyline').last().evaluate(line=>Array.from(line.points,p=>p.x));
  assert.equal(held[1],held[2]);
  const exposure=(held[1]-held[0])/(held.at(-1)-held[0])*720;
  assert.ok(Math.abs(exposure-15)<.1);
  await p.press('#seek','Home');await p.press('#seek','ArrowRight');
  assert.equal(await p.inputValue('#seek'),'6');
  await p.press('#seek','End');
  const delta=await marker(p,'load-2');
  await p.locator('[data-sensor-rms]').scrollIntoViewIfNeeded();
  await fit(p);await shot('height-measurements');
  check('Shared motion traces, 75 ms lag, two CSV products, raw-only reconstruction and virtual GLB mount',{
    feedback:packed('feedback',flight),heldFirstStep:exposure,markerOffsetPx:delta,
    observed,meshCount:assembled.meshes,unchangedGeometrySHA256:assembled.binary});
  await act('verify');
  await p.waitForFunction(()=>window.frameLab.getState().verified?.status==='matched');
  await act('sense-gallery');await p.click('[data-study=arm]');await records(p,4);
  const arm=await state(p);
  assert.deepEqual(arm.recipe,start.recipe);
  assert.ok(Math.abs(arm.a.finalPositionErrorM-2*1.55*Math.sin(Math.PI/36))<.00005);
  assert.ok(arm.b.finalPositionErrorM<.00001);
  assert.match(await p.textContent('[data-study-note]'),/0\.270 m/);
  await shot('lever-calibration');
  await act('sense-gallery');await p.click('[data-study=drift]');await records(p,6);
  const drift=await state(p);
  assert.deepEqual(drift.recipe,start.recipe);
  assert.equal(drift.a.positionRmsM,drift.b.positionRmsM);
  assert.ok(drift.b.sensing.fusion.rms.positionM>1);
  assert.match(await p.textContent('[data-study-note]'),/轨迹相同/);
  await p.selectOption('#metric','sense-age');
  assert.equal(await p.locator('#chart [data-gap]').count(),1);
  assert.equal(await p.locator('#chart polyline').evaluate(line=>line.points.length),721);
  await p.click('#sense-settings summary');
  await p.locator('#sense-settings').scrollIntoViewIfNeeded();await fit(p);await shot('lost-fixes');
  check('Calibration and dropout counterexamples keep the draft untouched',{
    fixedLeverM:arm.a.finalPositionErrorM,rotatingLeverM:arm.b.finalPositionErrorM,
    hoverRmsM:drift.b.positionRmsM,missing:drift.b.sensing.dropped,
    fusedRmsM:drift.b.sensing.fusion.rms.positionM,heldRmsM:drift.b.sensing.optical.rms.positionM});
  await p.reload();await ready(p);assert.equal((await state(p)).records,6);
  await send(flight);await records(p,7);
  assert.equal((await state(p)).verified.status,'matched');
  const altered=structuredClone(flight);
  altered.sensorLog.imu[0][0]+=.05;
  await send(altered);await p.waitForSelector('#alert[data-error=true]:visible');
  assert.match(await p.textContent('#alert'),/sensorLog\.imu\.0\.0/);
  assert.equal((await state(p)).records,7);
  await send(project);await p.waitForFunction(()=>window.frameLab.getState().mode==='build');
  assert.deepEqual((await state(p)).recipe.program,flight.program);
  await p.click('[data-item=load-2]');await act('remove');
  assert.equal((await state(p)).recipe.program.sensors.mountId,'core');
  await p.click('#undo');
  assert.equal(await p.isVisible('#alert'),false);
  assert.equal((await state(p)).recipe.program.sensors.mountId,'load-2');
  await p.click(mode('fly'));await p.click('#sensor-rig summary');
  await p.selectOption('#sense-delay','18');await p.selectOption('#sense-noise','rough');
  await input('#sense-start',.5);await input('#sense-length',1.25);
  await p.click('#sensor-options summary');
  await input('#sense-seed',149);await p.selectOption('#sense-response','100');
  const custom=(await state(p)).recipe;
  assert.deepEqual(custom.program.sensors,{source:'fusion',noise:'rough',seed:149,responseMs:100,delaySteps:18,
    armMode:'body',mountId:'load-2',blackout:{startStep:60,durationSteps:150}});
  await p.locator('#sensor-rig').scrollIntoViewIfNeeded();await fit(p);await shot('setup');
  await act('start');
  await p.waitForFunction(()=>window.frameLab.getState().status?.step>99);
  await act('pause');
  const paused=await state(p);
  assert.ok(paused.paused&&paused.status.sensing.ageSteps>20);
  await p.locator('[data-sensor-live]').scrollIntoViewIfNeeded();await shot('live-feedback');
  await wait(150);assert.equal((await state(p)).status.step,paused.status.step);
  await act('end');await records(p,8);
  const partial=JSON.parse(await file('trial'));
  assert.equal(partial.summary.steps,paused.status.step);
  assert.equal(partial.reason,'stopped');assert.equal(recomputeFrame(partial).verdict.status,'matched');
  await p.click(mode('fly'));await act('sense-current');await records(p,10);
  const pair=await state(p);
  assert.deepEqual(pair.recipe,custom);
  assert.equal(pair.a.sensing.dropped,25);assert.equal(pair.b.sensing.dropped,25);
  check('Local history, reject one altered raw sample, remove and undo mount, pause, manual stop and paired rerun',{
    config:custom.program.sensors,stoppedStep:partial.summary.steps,rows:pair.records});
  await p.click(mode('fly'));await p.selectOption('#control','direct');
  assert.equal((await state(p)).recipe.program.sensors.source,'truth');
  assert.equal(await p.locator('[data-act=sense-current]').count(),0);
  await p.selectOption('#sense-source','off');await act('solve');await records(p,11);
  const legacy=JSON.parse(await file('trial'));
  assert.equal(legacy.schema,FRAME_SCHEMA);assert.equal(legacy.sensorLog,undefined);
  assert.equal(await p.locator('#metric [data-sensing]:enabled').count(),0);
  await p.click('#save');assert.ok(!await p.isVisible('[data-export-frame=sensors]'));
  await p.click('#exports .dismiss');await send(legacy);await records(p,12);
  assert.equal((await state(p)).verified.status,'matched');
  check('Disabled instruments restore original project and record formats',{schema:legacy.schema});
});

await session('frame-sensing-mobile',import.meta.url,async({p,wait,shot,check})=>{
  await p.goto(page);await ready(p);
  assert.equal((await state(p)).view.webgl,false);
  await p.tap(mode('fly'));await p.tap(action('sense-studies'));
  assert.equal(await p.locator('#sense-studies [data-study]').count(),3);
  await fit(p);await shot('studies');
  await p.tap('[data-study=drift]');await records(p,2);
  assert.match(await p.textContent('[data-study-note]'),/same path/);
  assert.ok((await state(p)).b.sensing.fusion.rms.positionM>1);
  await p.waitForSelector('#alert',{state:'hidden'});
  await p.locator('[data-sensor-rms]').scrollIntoViewIfNeeded();
  await fit(p);await shot('drift');
  const chart=await p.locator('#chart').boundingBox();
  await p.touchscreen.tap(chart.x+chart.width*.6,chart.y+chart.height*.45);
  assert.ok(Number(await p.inputValue('#seek'))>240&&Number(await p.inputValue('#seek'))<480);
  await p.tap('[data-choose=list]');await fit(p);
  await p.tap(action('sense-gallery'));await p.tap('[data-study=arm]');await records(p,4);
  await p.selectOption('#metric','sense-y');
  await fit(p);
  assert.equal(await p.locator('#trace-values tspan').count(),3);
  await p.tap(mode('fly'));await p.selectOption('#sense-source','fusion');
  await p.selectOption('#sense-mount','load-2');await p.selectOption('#sense-delay','9');
  await p.selectOption('#sense-gap','on');await p.tap('#sensor-options summary');
  await p.selectOption('#sense-response','600');await p.selectOption('#sense-arm','zero');
  await p.locator('#sensor-options').scrollIntoViewIfNeeded();await wait(120);
  const delta=await marker(p,'load-2');
  await fit(p);await shot('tuning');
  await p.tap(action('sense-current'));await records(p,6);
  const active=(await state(p)).recipe.program.sensors;
  assert.equal(active.armMode,'zero');assert.equal(active.responseMs,600);
  await p.selectOption('#metric','sense-y');await fit(p);await shot('measured-height');
  await p.tap(action('verify'));await p.waitForFunction(()=>window.frameLab.getState().verified?.status==='matched');
  await p.setViewportSize({width:568,height:320});
  await p.selectOption('#language','zh');await wait(200);
  await p.selectOption('#metric','sense-velocity');await fit(p);
  await p.waitForSelector('#alert',{state:'hidden'});await shot('landscape');
  await p.tap(mode('fly'));await p.tap('[data-choose=details]');await p.tap(action('start'));
  await p.waitForFunction(()=>window.frameLab.getState().status?.step>20);
  await p.tap(action('pause'));
  assert.equal((await state(p)).paused,true);
  await p.tap(action('end'));await records(p,7);
  await p.reload();await ready(p);
  assert.deepEqual((await state(p)).recipe.program.sensors,active);
  check('Touch in English and Chinese, no WebGL, B-only chart, calibration, live flight and restored draft',{
    views:['320x690','568x320'],markerOffsetPx:delta,sensors:active,history:(await state(p)).records});
},{width:320,height:690,locale:'en-US',webgl:false,touch:true});
