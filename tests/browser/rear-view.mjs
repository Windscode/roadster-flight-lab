import assert from 'node:assert/strict';
import {session} from './session.mjs';

await session('rear-view',import.meta.url,async({p,wait,state,hold,set,raw,shot,launch,check,download})=>{
  const rear=()=>p.evaluate(()=>window.roadsterLab.getRearView());
  const config=()=>p.evaluate(()=>window.roadsterLab.getSceneConfiguration());
  const ready=()=>p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
  const running=()=>p.waitForFunction(()=>!window.roadsterLab.getState().paused);
  const menu=async()=>{
    await p.keyboard.press('Escape');await p.waitForSelector('#game-menu:visible');
  };
  const drawer=async(mode,lamp='auto')=>{
    await p.click('[data-game-panel=render]');
    await p.selectOption('#rear-view-mode',mode);
    await p.selectOption('#driving-lamp-mode',lamp);
  };
  const resume=async()=>{
    await p.keyboard.press('Escape');await p.click('#menu-resume');await running();
  };
  const cockpit=async()=>{
    for(let i=0;i<5&&(await state()).cameraMode!=='cockpit';i++){
      await p.keyboard.press('c');await wait(270);
    }
    assert.equal((await state()).cameraMode,'cockpit');
  };
  const enter=async(district,weather)=>{
    await p.selectOption('#launch-district',district);await ready();
    await p.selectOption('#launch-weather',weather);await wait(450);await ready();
    await p.click('#play-city');await ready();await running();
    await wait(680);await cockpit();
  };
  const history=()=>p.evaluate(()=>window.roadsterLab.getResourceHistory().at(-1));
  const resources=async()=>{
    await wait(360);
    const prior=(await history())?.at;
    await p.waitForFunction(at=>window.roadsterLab.getResourceHistory().at(-1)?.at!==at,prior);
    const {memory,programs}=await history();
    return {...memory,programs};
  };
  // A trip in reverse can also bring new street geometry into view between
  // the two resource snapshots. Observe only the actual mirror attachments.
  await p.addInitScript(()=>{
    const tools=window.__THREE_DEVTOOLS__=new EventTarget();
    const seen=new WeakSet();
    tools.addEventListener('observe',({detail})=>{
      if(!detail.isScene)return;
      detail.addEventListener('childadded',({child})=>{
        if(!window.mirrorResources||!['Rear vision · cabin accessory','Rear wheel paths'].includes(child.name))return;
        child.traverse(node=>{
          if(!node.isMesh||seen.has(node))return;
          seen.add(node);
          const record={name:node.name,geometry:0,material:0};
          window.mirrorResources.push(record);
          for(const key of ['geometry','material'])node[key].addEventListener('dispose',()=>record[key]++);
        });
      });
    });
  });
  await launch();await ready();
  const title=p.locator('label[for=rear-view-mode]');
  assert.match(await title.textContent(),/数字后视镜/);
  await p.selectOption('#language-select','en');
  await drawer('off');
  assert.match(await title.textContent(),/digital rear-view mirror/i);
  const options=await p.locator('#rear-view-mode option').allTextContents();
  assert.deepEqual(options.map(text=>text.trim().split(' ')[0]),['Auto','On','Off']);
  assert.ok(options.every(text=>!/[\u3400-\u9fff]/.test(text)));
  await p.selectOption('#quality','high');await wait(460);await ready();
  await p.locator('#rear-view-mode').scrollIntoViewIfNeeded();await shot('english');
  await p.keyboard.press('Escape');await p.selectOption('#language-select','zh');
  assert.match(await title.textContent(),/数字后视镜/);
  check('Translated setting survives language changes',{mode:(await config()).rearViewMode});

  await enter('city','clear-day');
  const dark=await resources();
  assert.equal((await rear()).status,'off');assert.equal((await rear()).captures,0);
  assert.equal((await config()).vehicleLampMode,'drl');
  await shot('clear-off');
  await menu();await drawer('on');await resume();
  const lit=await resources(),live=await rear();
  assert.equal(live.status,'live');assert.ok(live.captures>1&&live.calls>0&&live.triangles>0);
  assert.equal(live.width/live.height,4);
  assert.equal(lit.textures,dark.textures+1);
  await shot('clear-on');
  await menu();await drawer('off');await resume();
  const released=await resources();
  assert.equal(released.textures,dark.textures);
  assert.equal(released.programs,dark.programs);
  assert.equal((await rear()).width,0);
  check('Off, on, off at the same viewpoint releases the HDR target and programs',{dark,lit,released,live});

  // Reverse from rest with real steering and the built-in direction delay.
  await p.evaluate(()=>{window.mirrorResources=[];});
  await menu();await drawer('on');await resume();
  await set('a');await wait(500);await set('a','s');
  try {
    await p.waitForFunction(()=>window.roadsterLab.getState().forwardSpeedKmh<-8,null,{timeout:3800});
  } finally {await set('a');}
  await wait(160);
  const turn=await state(),back=await rear();
  assert.ok(turn.steeringCentreDeg>20&&turn.forwardSpeedKmh<-.5&&turn.rigidContactCount===0);
  assert.ok(back.guide&&back.backing&&back.horizontalFovDeg>108);
  await raw('reverse-left',95);
  await set('Space');await wait(1100);await set();
  await p.waitForFunction(()=>Math.abs(window.roadsterLab.getRearView().horizontalFovDeg-84)<.01);
  const forward=await rear();assert.ok(!forward.backing&&!forward.guide);
  const parked=await resources();
  await menu();await drawer('off');await resume();
  const clean=await resources();
  assert.equal(clean.textures,parked.textures-1);
  const disposed=await p.evaluate(()=>{
    const records=window.mirrorResources;
    delete window.mirrorResources;
    return records;
  });
  assert.deepEqual(disposed.map(item=>item.name).sort(),['Graphite visor','Rear vision','Rear wheel paths']);
  assert.ok(disposed.every(item=>item.geometry===1&&item.material===1),JSON.stringify(disposed));
  check('Reverse crop, wheel paths, normal framing after stop and guide disposal',{
    steeringDeg:turn.steeringCentreDeg,speedKmh:turn.forwardSpeedKmh,back,parked,clean,disposed
  });

  await menu();await drawer('auto');await p.keyboard.press('Escape');
  await enter('traffic','rain-night');
  await p.waitForFunction(()=>window.roadsterLab.getRearView().captures>0&&window.roadsterLab.getRainGlass()?.count>0);
  const night=await config();assert.equal(night.vehicleLampMode,'low-beam');
  assert.ok(night.visualRain&&night.rearViewMode==='auto');
  await p.click('#operation-pause');await wait(450);
  const paused=await rear();assert.equal(paused.status,'paused');await wait(370);
  assert.equal((await rear()).captures,paused.captures);
  await p.click('#operation-pause');await running();
  for(const [width,height,tag] of [[390,844,'portrait'],[640,375,'landscape'],[1440,900,'night']]){
    await p.setViewportSize({width,height});await wait(500);
    assert.ok((await rear()).visible);await shot(tag);
  }
  // Let an actual follower approach on its suspension. Neither the camera
  // nor traffic is teleported to obtain the close-up.
  const follower=await p.waitForFunction(()=>{
    const lab=window.roadsterLab,{x,z}=lab.getState().position;
    return lab.getTraffic().find(v=>Math.abs(v.position.x-x)<1.5&&v.position.z<z-4&&v.position.z>z-10);
  },null,{timeout:42000});
  const car=await follower.jsonValue();await shot('headlamps');
  const glass=await p.evaluate(()=>window.roadsterLab.getRainGlass());
  assert.ok(glass.wiped>0);
  check('Rear traffic, rain, pause, narrow displays and automatic low beams',{
    vehicle:car.id,position:car.position,glass,paused:paused.captures,resumed:(await rear()).captures
  });

  const before=await state();
  await hold('w',1460);const drive=await state();
  assert.ok(drive.velocity.z>7&&drive.position.z>before.position.z+3&&!drive.fault);
  await shot('driving');await hold('Space',2400);
  await p.keyboard.press('h');await hold('e',1200);
  const air=await state();assert.ok(air.position.y>2&&air.contactCount===0);
  await shot('climbing');await hold('w',690);await shot('tracking');
  check('Accelerate, brake, lift and track horizontal flight',{driveKmh:drive.forwardSpeedKmh,
    flightHeightM:air.position.y,climbMps:air.verticalSpeed,mirror:await rear()});

  await p.click('#operation-pause');await wait(340);
  const held=await state(),gs=Math.hypot(held.velocity.x,held.velocity.z)*3.6;
  const read=key=>p.locator('#hud-'+key).textContent();
  const speed=await read('speed'),vertical=await read('vertical'),height=await read('height');
  assert.equal(speed,gs<30?gs.toFixed(1):String(Math.round(gs)));
  assert.ok(Math.abs(+height-held.heightWorld)<=.05001);
  assert.ok(Math.abs(+vertical-held.verticalSpeed)<=.05001);
  check('Paused flight HUD uses the final horizontal speed, world height and vertical speed',{speed,vertical,height});
  await p.click('#operation-pause');await running();
  await p.setViewportSize({width:390,height:844});await shot('portrait-flight');
  await p.setViewportSize({width:1440,height:900});await wait(240);

  await menu();await drawer('on','off');
  const file=await download('#export-model-btn');
  const json=file.bytes.toString('utf8',20,20+file.bytes.readUInt32LE(12));
  const gltf=JSON.parse(json);
  assert.doesNotMatch(json,/Rear vision|Graphite visor|rear sensor|Rear wheel paths/);
  assert.equal(gltf.images.length,6);
  await resume();
  assert.equal((await config()).vehicleLampMode,'off');await shot('lamps-off');
  await p.keyboard.press('c');await wait(640);
  const outside=await rear();
  assert.ok(!outside.visible&&outside.status==='inactive');
  await wait(340);assert.equal((await rear()).captures,outside.captures);
  assert.equal(await p.evaluate(()=>document.querySelector('#viewport canvas').getContext('webgl2').getError()),0);
  check('Driving GLB contains static textures only. Leaving the cockpit stops capture',{
    file:file.name,sha256:file.sha256,images:gltf.images.length,outside
  });

  // The simulator is paused while the review clock advances. The display
  // must keep its own frame budget, then refresh on a seek and hold still.
  await launch('?view=planner');
  await p.waitForSelector('#ap-watch:enabled',{timeout:75000});
  await p.click('#ap-watch');await p.waitForSelector('.city-review-deck:visible');
  await p.waitForFunction(()=>window.roadsterLab.getCityFlight().review?.playing);
  assert.equal((await state()).cameraMode,'chase');
  await p.selectOption('[data-review=speed]','0.25');
  await p.click('#viewport canvas');await cockpit();
  const sample=()=>p.evaluate(()=>({...window.roadsterLab.getRearView(),at:performance.now()}));
  const start=await sample();await wait(1450);const playing=await sample();
  const hz=(playing.captures-start.captures)*1000/(playing.at-start.at);
  assert.equal(playing.status,'live');assert.ok(hz>0&&hz<=Math.max(start.maximumHz,playing.maximumHz)+2);
  await p.click('[data-cf-action=play-review]');await wait(350);
  const still=await rear();assert.equal(still.status,'paused');
  await wait(430);assert.equal((await rear()).captures,still.captures);
  await p.locator('[data-review=step]').press('Home');
  await p.waitForFunction(()=>window.roadsterLab.getCityFlight().review?.step===0);
  await wait(350);const seek=await rear();
  assert.equal((await state()).cameraMode,'cockpit');
  assert.ok(seek.visible&&seek.status==='paused'&&seek.captures>still.captures);
  await shot('review-seek');
  const slider=await p.locator('[data-review=step]').boundingBox();
  await p.mouse.move(slider.x+8,slider.y+slider.height/2);
  await p.mouse.down();
  await p.mouse.move(slider.x+.62*slider.width,slider.y+slider.height/2,{steps:12});
  await p.mouse.up();
  await p.waitForFunction(()=>window.roadsterLab.getCityFlight().review?.step>30);
  await wait(350);const scrubbed=await rear();
  assert.equal((await state()).cameraMode,'cockpit');
  assert.ok(scrubbed.visible&&scrubbed.status==='paused'&&scrubbed.captures>seek.captures);
  await shot('review-drag');assert.equal((await rear()).captures,scrubbed.captures);
  await p.click('.city-review-deck [data-cf-action=return-live]');
  await p.waitForSelector('#ap-watch:enabled');await wait(350);
  assert.ok(!(await rear()).visible);
  check('Replay cadence, cockpit retained across a seek, display released on return',{
    hz,heldCaptures:still.captures,seekCaptures:seek.captures,dragCaptures:scrubbed.captures
  });
});
