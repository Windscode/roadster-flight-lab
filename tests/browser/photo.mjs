import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {session} from './session.mjs';

function dimensions(bytes){
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.ok(bytes.length>120000,'Unusually small WebGL photo');
  return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
}
const frozen=s=>({time:s.simTime,mode:s.mode,position:s.position,velocity:s.velocity,
  angular:s.angularVelocity,q:s.quaternion,gas:s.gasMass,camera:s.cameraMode});
const opened='#photo-mode[open]';

await session('photo',import.meta.url,async({p,wait,state,hold,raw,launch,download,check,report,path})=>{
  await launch('?view=photo&district=garden&weather=dusk&shot=tail');
  await p.waitForSelector(opened,{timeout:75000});await wait(900);
  assert.equal(await p.inputValue('#shot-preset'),'tail');
  const initial=await state();
  assert.equal(initial.paused,true);
  await raw('studio');
  const one=await download('#shot-save');
  const resolution=dimensions(one.bytes);
  assert.deepEqual(resolution,[1600,900]);
  writeFileSync(path('garden.png'),one.bytes);report.evidence.push('garden.png');
  await p.click('[data-shot-grid]');
  const two=await download('#shot-save');
  assert.equal(one.sha256,two.sha256);
  await p.selectOption('#shot-preset','low');
  const early=await download('#shot-save');
  await wait(600);
  const settled=await download('#shot-save');
  assert.notEqual(early.sha256,one.sha256);
  assert.equal(early.sha256,settled.sha256);
  check('Immediate save after a camera change and the settled preview use one new exposure',{sha256:settled.sha256});
  await p.keyboard.press('Escape');
  assert.deepEqual(frozen(await state()),frozen(initial));
  assert.ok(await p.isVisible('#game-menu'));
  check('Original WebGL PNG, cinematic grid excluded, paused scene restored',{resolution,sha256:one.sha256});

  await p.selectOption('#language-select','en');
  await p.click('[data-game-panel=render]');
  await p.selectOption('#quality','high');await wait(460);
  await p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
  await p.keyboard.press('Escape');await p.click('#play-city');
  await p.waitForFunction(()=>!window.roadsterLab.getState().paused);
  await p.keyboard.press('c');await p.keyboard.press('h');await hold('e',1900);
  await p.keyboard.press('F8');await p.waitForSelector(opened);
  assert.match(await p.textContent('#shot-title'),/Photo mode/);
  const paused=await state();
  assert.equal(paused.cameraMode,'cockpit');
  assert.equal(paused.paused,true);assert.equal(paused.contactCount,0);
  const compass=p.locator('#shot-angles');
  await p.waitForFunction(()=>document.querySelector('#shot-angles')?.textContent.length>0);
  const heading=await compass.textContent();
  await p.keyboard.press('ArrowRight');await wait(140);
  assert.notEqual(await compass.textContent(),heading);
  await p.keyboard.press('w');await p.keyboard.press('r');await p.keyboard.press('c');
  await p.selectOption('#shot-preset','aerial');await p.selectOption('#shot-format','21:9');
  await p.click('[data-shot-grid]');await wait(700);await raw('in-flight');
  const before=await download('#shot-save');
  assert.deepEqual(dimensions(before.bytes),[2037,873]);
  const area=await p.locator('.shot-frame').boundingBox();
  const x=area.x+area.width/2,y=area.y+area.height/2;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+105,y-20,{steps:7});await p.mouse.up();
  await p.mouse.wheel(0,116);
  await p.focus('#shot-ev');await p.keyboard.press('ArrowLeft');
  assert.equal(await p.inputValue('#shot-ev'),'-0.1');
  await p.click('[data-shot-full]');await wait(640);
  const changed=await download('#shot-save');
  assert.notEqual(changed.sha256,before.sha256);
  assert.deepEqual(dimensions(changed.bytes),dimensions(before.bytes));
  assert.deepEqual(frozen(await state()),frozen(paused));
  await raw('framing');
  await p.keyboard.press('F8');
  await p.waitForFunction(t=>window.roadsterLab.getState().simTime>t+.12,paused.simTime);
  const after=await state();assert.equal(after.cameraMode,'cockpit');assert.equal(after.mode,paused.mode);
  assert.equal(after.quality,'high');assert.ok(!after.fault);
  await raw('return');
  check('High quality in flight, rotate, dolly, exposure and return to cockpit',
    {simTime:paused.simTime,flightY:paused.position.y,resolution:dimensions(changed.bytes),before:before.sha256,after:changed.sha256});
});

await session('photo-touch',import.meta.url,async({p,wait,launch,raw,state,check,download})=>{
  await launch();
  await p.tap('#play-city');await wait(520);await p.tap('#drive-photo');
  await p.waitForSelector(opened);await wait(640);await raw('portrait');
  const still=await state();
  assert.equal(still.paused,true);
  assert.equal(await p.inputValue('#shot-format'),'4:5');
  const size=dimensions((await download('#shot-save')).bytes);
  assert.deepEqual(size,[1128,1410]);
  await p.selectOption('#shot-preset','low');
  await p.selectOption('#shot-format','9:16');
  await p.setViewportSize({width:740,height:360});
  await p.tap('[data-shot-full]');await wait(640);await raw('rotated');
  const second=dimensions((await download('#shot-save')).bytes);
  assert.deepEqual(second,[900,1600]);
  assert.deepEqual(frozen(await state()),frozen(still));
  await p.tap('[data-shot-exit]');
  await p.waitForFunction(()=>!window.roadsterLab.getState().paused);
  assert.equal(await p.isVisible('#expand-hud'),false);
  await raw('driving');
  check('Touch, portrait PNG retained after phone rotation, restored original driving view',{portrait:size,afterRotation:second});
},{touch:true,width:320,height:640});
