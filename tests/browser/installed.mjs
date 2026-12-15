// Installation, actual flight and a frozen mechanical pose from the main
// toolbar. Work through the ordinary controls with a fresh browser profile.
import {session} from './session.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';

await session('installed',import.meta.url,async({p,launch,check,state,hold,shot,wait,packed,download,path})=>{
  await launch('?view=design');
  await p.click('[data-design=stock]');await p.click('#rig-cant');
  await p.selectOption('#rig-supply','bench');await p.selectOption('#rig-gas-model','heos');
  await p.click('#rig-apply');
  await p.waitForFunction(()=>!window.roadsterLab.getState().paused);
  await wait(1400);
  const initial=await state();
  assert.equal(initial.mounts.liftCantXDeg,8);assert.equal(initial.mounts.liftCantZDeg,-6);
  assert.equal(initial.contactCount,4);assert.equal(initial.supplyMode,'bench');
  const dirs=initial.nozzles.slice(0,4).map(n=>n.direction);
  assert.ok(dirs.every(d=>d.y<1&&d.y>.98));
  check('apply cant to driveable car',{mounts:initial.mounts,directions:dirs});
  await p.keyboard.down('w');
  await p.waitForFunction(()=>window.roadsterLab.getState().forwardSpeedKmh>34);
  await p.keyboard.up('w');
  await p.waitForFunction(()=>window.roadsterLab.getOverheadAdvisory()?.objectId==='market-footbridge--320');
  const warning=await p.evaluate(()=>window.roadsterLab.getOverheadAdvisory());
  assert.equal(warning.phase,'before-launch');
  assert.equal(warning.worldUndersideM,5.02);
  await shot('approach');
  await hold('Space',2200);
  const stop=await state();assert.ok(stop.position.z<-327&&Math.abs(stop.velocity.z)<.05);
  assert.equal(await p.evaluate(()=>window.roadsterLab.getOverheadAdvisory()),null);
  check('show overhead caution before the footbridge, clear upon braking',{warning,stop:stop.position});
  await p.keyboard.press('h');await hold('e',1700);await wait(1000);
  const hover=await state();assert.ok(hover.position.y>6&&hover.contactCount===0&&!hover.fault);
  await shot('canted-flight');
  await p.keyboard.press('Escape');await p.waitForSelector('#game-menu:visible');
  await p.click('[data-game-panel=render]');
  const before=await state();
  assert.ok(before.paused);
  await p.click('#cutaway-btn');
  await p.locator('#export-model-btn').scrollIntoViewIfNeeded();
  const glb=await download('#export-model-btn');
  assert.equal(glb.bytes.toString('ascii',0,4),'glTF');
  assert.equal(glb.bytes.readUInt32LE(8),glb.bytes.length);
  writeFileSync(path('live.glb'),glb.bytes);
  const json=JSON.parse(glb.bytes.subarray(20,20+glb.bytes.readUInt32LE(12)).toString());
  const info=json.nodes.map(n=>n.extras?.workshop).find(Boolean);
  assert.equal(info.modelBuildId,MODEL_BUILD_ID);assert.equal(info.physicsStep,before.physicalStep);
  assert.deepEqual(info.pose.liftDirections,dirs);assert.deepEqual(info.worldPositionM,before.position);
  assert.equal(info.context,'city');assert.ok(json.meshes.length>140);
  // glTF JSON has no distinct encoding for a negative zero torque.
  assert.deepEqual(info.pose.wheelStates,JSON.parse(JSON.stringify(before.wheelStates)));
  assert.ok(json.buffers.every(b=>!b.uri));
  assert.ok(!json.nodes.some(n=>n.extras?.weatherOnly));
  assert.equal(await p.getAttribute('#cutaway-btn','aria-checked'),'true');
  const after=await state();
  for(const k of ['simTime','quaternion','position','velocity','wheelStates','nozzles','mounts','quality'])assert.deepEqual(after[k],before[k],k);
  check('GLB taken at a frozen simulation step, live state and cutaway unchanged',{
    step:before.physicalStep,position:before.position,meshes:json.meshes.length,bytes:glb.bytes.length,sha256:glb.sha256,metadata:packed('pose',info)});
  await p.click('#cutaway-btn');await p.keyboard.press('Escape');
  if(await p.isVisible('#game-menu'))await p.click('#menu-resume');
  await p.waitForFunction(()=>!window.roadsterLab.getState().paused);
  await p.keyboard.press('l');
  await p.waitForFunction(()=>{const s=window.roadsterLab.getState();return s.mode==='drive'&&s.contactCount===4&&!s.maneuver;});
  const end=await state();assert.equal(end.fault,null);
  check('automatic landing after export',{terminal:end.position,externalKg:end.externalGasSuppliedKg});
});
