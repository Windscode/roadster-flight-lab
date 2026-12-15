import assert from 'node:assert/strict';
import {session,root} from './session.mjs';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';
import {airframePreset} from '../../dist/airframe-lab.js';
import {calculateRange,rangeCSV} from '../../dist/range-record.js';
import {sensorCsv} from '../../dist/frame-sensing.js';

async function openRange(p,url='flight-range.html'){
  await p.goto(new URL(url,root).href,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.roadsterRange?.inspect().ready,null,{timeout:90000});
  assert.equal(await p.evaluate(async()=>(await import('./model-build.js')).MODEL_BUILD_ID),MODEL_BUILD_ID);
  const s=()=>p.evaluate(()=>window.roadsterRange.inspect());
  const finished=()=>p.waitForFunction(()=>{
    const state=window.roadsterRange.inspect();
    return state.page==='results'&&!state.solving;
  });
  const change=async(id,value)=>{
    const e=p.locator('#cfg-'+id);await e.fill(String(value));await e.press('Tab');
  };
  const select=(id,value)=>p.selectOption('#'+id,value);
  const run=async(id='quick')=>{await p.click('#'+id);await finished();return s();};
  const back=()=>p.click('#back');
  return {s,finished,change,run,select,back};
}

function transfer(p,download){
  const save=async key=>{
    const rect=await p.locator('#stage').boundingBox();
    await p.click('#export');
    const data=await download('[data-save="'+key+'"]');
    await p.waitForSelector('.export-job-card[data-export-status="handed-off"]');
    assert.deepEqual(await p.locator('#stage').boundingBox(),rect);
    await p.click('[data-export=close]');
    return data;
  };
  const load=async data=>p.setInputFiles('#file',{name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  return {save,load};
}
async function cue(p,id,timeout=14000){
  await p.waitForSelector('#steer-hint[data-cue="'+id+'"]',{timeout});
}
const desktop=async({p,wait,shot,raw,check,packed,download,report})=>{
  const {s,finished,change,run,select,back}=await openRange(p);
  const {save,load}=transfer(p,download);
  await wait(800);const init=await s();
  assert.ok(init.view.webgl&&init.frame.legs.length===4);
  assert.equal(init.cursor,-120);assert.equal(init.program.z,3);
  report.runtime=init.view;
  await shot('preflight');
  const preview=JSON.parse((await save('plan')).bytes);
  await p.click('#start');
  await p.waitForFunction(()=>window.roadsterRange.inspect().phase==='air');
  await p.keyboard.press('p');
  const paused=await s();
  assert.ok(paused.paused);
  await p.click('#next');await wait(180);assert.equal((await s()).step,paused.step+1);
  await p.keyboard.press('p');await finished();
  const flight=await s();
  assert.equal(flight.tracks[0].summary.reason,'landed');
  const first=JSON.parse((await save('log')).bytes);
  const rebuilt=calculateRange(null,first);
  assert.equal(rebuilt.verdict,'matched');
  assert.equal(rangeCSV(rebuilt),(await save('table')).bytes.toString('utf8'));
  await p.click('[data-jump="'+Math.round(first.summary.contact.timeS*120)+'"]');
  await select('camera','gear');await select('channel','load');await wait(430);await shot('strut');
  const selected=await s();
  assert.equal(selected.step,first.summary.contact.step);
  const glb=await save('shape');
  const g=glb.bytes;
  assert.equal(g.toString('ascii',0,4),'glTF');
  const scene=JSON.parse(g.toString('utf8',20,20+g.readUInt32LE(12)));
  const extras=scene.nodes.find(o=>o.extras?.range)?.extras.range;
  assert.ok(extras);assert.equal(extras.step,selected.step);
  check('Finite mission with live pause, single step, touchdown seek and GLB from that pose',{
    glb:glb.sha256,contact:first.summary.contact,record:packed('finite',first)});
  await p.click('#prev');assert.equal((await s()).step,selected.step-1);
  await select('camera','follow');
  await back();await p.click('[data-plan=traverse]');
  const pair=await run('compare');
  const [a,b]=pair.tracks.map(t=>t.summary);
  assert.ok(a.targetOffsetM>.9&&b.targetOffsetM<.02&&b.airKg<a.airKg-18);
  await p.click('[data-slot="1"]');
  await select('channel','error');
  await p.locator('#seek').fill('350');
  await shot('bank');
  const bank=await s();
  assert.equal(bank.cursor,350);assert.equal(bank.idx,1);
  assert.ok(bank.frame.tilt>1);
  const paired=JSON.parse((await save('log')).bytes);
  assert.equal(paired.records.length,2);
  assert.ok(paired.records.every(r=>calculateRange(null,r).verdict==='matched'));
  await select('sun','dusk');await wait(400);await shot('evening');
  await select('camera','deck');await shot('overhead');
  check('Paired translation and preview bank, same-time switch, air and stroke',{
    airKg:[a.airKg,b.airKg],worst:[a.impact,b.impact],record:packed('crossing',paired)});
  await back();await select('camera','follow');await p.click('[data-plan=hop]');
  await select('cfg-control','vector');await select('pair','observer');
  const sensors=await run('compare');
  assert.deepEqual(sensors.tracks.map(t=>t.summary.reason),['tilt','landed']);
  await p.click('[data-slot="1"]');await select('channel','estimation');
  const study=JSON.parse((await save('log')).bytes);
  const packets=await save('sensing');
  assert.equal(packets.bytes.toString('utf8'),sensorCsv(study.records[1]));
  await shot('optical-fusion');
  await back();await load(study);await finished();
  assert.deepEqual((await s()).tracks.map(t=>t.verdict),['matched','matched']);
  check('Delayed optical vs fusion, raw packets and independent re-solve',{packets:packets.sha256,record:packed('delay',study)});
  await back();await select('pair','layout');
  const fault=await run('compare');
  assert.deepEqual(fault.tracks.map(t=>t.summary.reason),['early','landed']);
  await p.click('[data-slot="1"]');await p.locator('#seek').fill('172');await shot('one-out');
  await p.click('#use');
  assert.equal((await s()).design.nozzles.length,12);
  const workshop=await p.locator('#to-studio').getAttribute('href');
  await p.click('[data-plan="drop"]');await select('article','offset');
  await change('height',.18);await change('pitch',-6);await change('vx',1.2);await change('vz',1.5);
  const tip=await run();
  assert.equal(tip.tracks[0].summary.failure.id,'load-2');
  assert.equal(tip.step,tip.tracks[0].summary.steps);
  await p.waitForSelector('#strike');
  assert.match(await p.textContent('#strike'),/load-2/);
  await p.click('#prev');
  await p.waitForSelector('#strike',{state:'hidden'});
  await p.click('[data-jump]:last-child');await select('sun','night');await wait(500);
  await shot('body-strike');
  check('Failure demo and unpowered oblique load strike',{outage:fault.tracks.map(t=>t.summary.reason),contact:tip.tracks[0].summary.failure});
  await p.click('[data-page="history"]');
  await p.waitForSelector('.record:nth-of-type(5)');
  await shot('history');
  const prior=(await s()).stored;
  await p.locator('[data-open]').first().click();await finished();
  assert.equal((await s()).tracks[0].verdict,'matched');
  await p.click('[data-page="history"]');await p.locator('[data-pick]').last().click();await finished();
  assert.equal((await s()).tracks.length,2);
  assert.equal((await s()).stored,prior);
  await back();const altered=structuredClone(first);altered.samples[2].position.y+=.01;
  await load(altered);await finished();
  assert.equal((await s()).tracks[0].verdict,'changed');
  await back();altered.modelBuildId='1'.repeat(64);
  await load(altered);await p.click('#recompute');await finished();
  assert.equal((await s()).tracks[0].verdict,'recomputed');
  assert.equal((await s()).stored,prior);
  await back();await load(preview);await p.waitForFunction(()=>window.roadsterRange.inspect().program.z===3);
  await load({schema:'unrecognised'});await p.waitForSelector('#toast[data-error=true]');
  assert.deepEqual((await s()).design,init.design);
  check('History pairs and mismatch handling preserve sources and active design',{prior});
  await p.goto(new URL(workshop,root).href);
  await p.waitForFunction(()=>!!window.frameLab);
  const rig=await p.evaluate(()=>window.frameLab.getState());
  assert.deepEqual(rig.recipe.design,airframePreset('hex'));
  assert.equal(rig.recipe.program.loss.atStep,48);
  await p.click('[data-item="load-2"]');await p.fill('#payload-kg','333');await p.press('#payload-kg','Tab');
  await raw('edit');
  const link=await p.locator('#to-range').getAttribute('href');
  await openRange(p,link);
  const restored=await s();
  assert.ok(restored.design.payloads[1].massKg===333&&restored.program.loss.step===48);
  assert.equal(restored.program.control,'vector');
  check('Edit the visible six-jet article in the workshop, preserve the range mission on return');
};
async function pilot({p,wait,shot,raw,check,packed,report,download}){
  const {touch}=report;
  if(!report.webgl){
    // Reproduce a restrictive iframe permissions policy.
    await p.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{value(){
      throw new DOMException('Unavailable in this context','SecurityError');
    }}));
  }
  const {s,finished,run,select,back}=await openRange(p,'flight-range.html?mission=survey');
  const {save}=transfer(p,download);
  report.runtime=(await s()).view;
  assert.equal(report.runtime.webgl,report.webgl);
  if(!report.webgl)assert.ok(await p.isDisabled('#camera'));
  if(touch){
    await select('language','en');
    assert.equal(await p.textContent('#help'),'Guide');
    await p.tap('#help');await p.waitForSelector('#quality');
    assert.match(await p.locator('#content a').getAttribute('href'),/frame-studio.html.*article=/);
    await p.tap('#close');
  }
  await p.click('#start');
  await p.waitForFunction(()=>window.roadsterRange.inspect().cursor>=145);
  await shot('lift');
  if(touch){
    const cdp=await p.context().newCDPSession(p);
    const r=await p.locator('[data-stick="forward"]').boundingBox();
    const move=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    await move('touchStart',[{x:r.x+r.width/2,y:r.y+r.height/2}]);
    await cue(p,'release');await wait(135);
    await move('touchEnd',[]);
    await raw('braking');
    await cue(p,'land');await shot('ready');await p.tap('#land');
  }else{
    await p.keyboard.down('w');
    await wait(280);
    await p.evaluate(()=>window.dispatchEvent(new FocusEvent('blur')));
    const a=await s();
    assert.ok(a.paused);
    await wait(230);assert.equal((await s()).step,a.step);
    await p.keyboard.press('p');
    await wait(460);await p.keyboard.up('w');
    await p.keyboard.down('w');await cue(p,'release');await wait(135);
    await p.keyboard.up('w');
    await cue(p,'land');await shot('ready');await p.keyboard.press('l');
  }
  await finished();
  const landed=(await s()).tracks[0].summary;
  assert.equal(landed.reason,'landed');
  await shot('landed');
  const record=JSON.parse((await save('log')).bytes);
  assert.equal(calculateRange(null,record).verdict,'matched');
  assert.ok(record.inputs.some(({input})=>input.z===1));
  if(!touch){
    const go=record.inputs.findIndex(({input})=>input.z===1);
    assert.equal(record.inputs[go+1].input.z,0);
    assert.ok(record.inputs[go+2].step-record.inputs[go+1].step>23);
  }
  check(touch?'Touch, release, brake cue and landing':'Orthographic flight, blocked gamepad API, blur, keyboard and landing',{
    offsetM:landed.targetOffsetM,impact:landed.impact,record:packed('manual',record)});
  await back();
  await p.click('[data-plan=hop]');
  await select('pair','observer');
  await run('compare');
  if(touch)await p.setViewportSize({width:844,height:390});
  await p.click('[data-slot="1"]');
  assert.equal((await s()).idx,1);
  await shot('replay');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  check('Paired observer comparison with the active second run');
}
await session('range',import.meta.url,desktop);
await session('range-touch',import.meta.url,pilot,{width:390,height:844,locale:'en-US',touch:true});
await session('range-plot',import.meta.url,pilot,{webgl:false,width:1280,height:800});
