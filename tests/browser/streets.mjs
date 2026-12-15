import assert from 'node:assert/strict';
import {session} from './session.mjs';

await session('streets',import.meta.url,async({p,state,wait,launch,shot,check,hold,raw})=>{
 const scene=()=>p.evaluate(()=>window.roadsterLab.getSceneConfiguration());
 const physical=()=>p.evaluate(()=>({
   params:window.roadsterLab.getParameters(),wind:window.roadsterLab.getState().wind,
   route:window.roadsterLab.getPreparedSurface()
 }));
 const ready=async()=>{
   await p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
   await p.waitForFunction(()=>!window.roadsterLab.getState().paused);
   await wait(1120);
 };
 const enter=async(name,weather)=>{
   await p.selectOption('#launch-district',name);
   await p.selectOption('#launch-weather',weather);
   await wait(500);await p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
   await p.click('#play-city');await ready();
 };
 const menu=async()=>{
   await p.keyboard.press('Escape');await p.waitForSelector('#game-menu:visible');
 };
 const camera=async target=>{
   for(let i=0;i<4&&(await state()).cameraMode!==target;i++)await p.keyboard.press('c');
   await wait(900);assert.equal((await state()).cameraMode,target);
 };
 await launch();
 await shot('launch');
 await p.click('[data-game-panel=render]');await p.selectOption('#quality','high');
 await wait(600);await p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
 await p.keyboard.press('Escape');
 await enter('city','clear-day');
 const settled=await state(),base=await physical();
 assert.equal(settled.quality,'high');assert.equal(settled.contactCount,4);
 assert.equal((await scene()).visualRain,false);
 check('settled at Weave Quarter',{position:settled.position,weather:(await scene()).weatherPreset});
 await p.keyboard.press('F9');await shot('weave');
 await hold('w',1950);const drive=await state();
 assert.ok(drive.velocity.z>10&&drive.contactCount>=3&&!drive.fault);
 await raw('accelerate');await hold('Space',2350);
 await p.keyboard.press('F9');
 const stop=await state();assert.ok(Math.abs(stop.velocity.z)<.3);
 check('accelerate then stop',{speedKmh:drive.forwardSpeedKmh,stopM:stop.position.z-drive.position.z});
 await menu();
 await p.selectOption('#launch-weather','rain-day');await wait(500);
 assert.equal((await scene()).visualRain,true);assert.deepEqual(await physical(),base);
 await p.selectOption('#launch-weather','wet-night');await wait(450);
 assert.equal((await scene()).visualRain,false);assert.deepEqual(await physical(),base);
 await shot('wet-menu');
 await enter('city','rain-night');assert.deepEqual(await physical(),base);
 await p.keyboard.press('F9');
 await shot('night-rain');
 await camera('cockpit');await hold('w',1450);await raw('cockpit');await hold('Space',2200);
 await p.keyboard.press('F9');
 check('wet-night and rain do not alter grip or wind',{rain:(await scene()).visualRain,tyreSurface:base.params.roadSurface,camera:(await state()).cameraMode});
 const starts=[['skyway','rain-night',14],['garden','clear-day'],['waterfront','wet-night'],['sculpture','clear-day'],['harbor','wet-night',8]];
 for(const [name,weather,deck] of starts){
   await menu();await enter(name,weather);
   const s=await state();
   assert.ok(!s.fault&&s.contactCount===4,name+' start');
   if(deck)assert.ok(Math.abs(s.position.y-deck-.6)<.08);
   await p.keyboard.press('F9');await shot(name);
   if(name==='skyway'){
     await p.keyboard.press('h');
     await p.waitForFunction(()=>{const s=window.roadsterLab.getState();return s.mode==='hover'&&Math.abs(s.position.y-18)<.02&&Math.abs(s.velocity.y)<.02;});
     const flight=await state();
     check('on-deck height datum',{datumM:flight.launchDatumM,worldCgM:flight.position.y});
     await raw('deck-air');await p.keyboard.press('l');
     await p.waitForFunction(()=>{const s=window.roadsterLab.getState();return s.contactCount===4&&s.mode==='drive'&&!s.maneuver;});
     assert.ok(Math.abs((await state()).position.y-deck-.6)<.08);
   }
   await p.keyboard.press('F9');
   check('alternate start '+name,{position:s.position,contactCount:s.contactCount,rain:(await scene()).visualRain,weather});
 }
 await p.keyboard.press('h');await hold('e',2900);await wait(800);
 const fly=await state();assert.ok(fly.position.y>15&&fly.contactCount===0);
 await shot('flight-hud');
 await p.keyboard.press('l');
 await p.waitForFunction(()=>{const d=window.roadsterLab.getState();return d.mode==='drive'&&d.contactCount===4&&!d.maneuver;});
 check('elevated start climb and auto-land',{climbM:fly.position.y,terminalM:(await state()).position.y});
 await menu();
 await enter('city','dusk');
 const dusk=await scene(),sundown=await p.evaluate(()=>window.roadsterLab.getPerformance().scene);
 assert.ok(dusk.dusk&&!dusk.visualRain&&sundown.dusk);
 assert.deepEqual(await physical(),base);
 await p.keyboard.press('F9');await shot('dusk');await p.keyboard.press('F9');
 await menu();await enter('skyway','rain-dusk');
 assert.ok((await scene()).dusk&&(await scene()).visualRain);
 const rainGlass=()=>p.evaluate(()=>window.roadsterLab.getRainGlass());
 await camera('cockpit');
 await p.waitForFunction(()=>window.roadsterLab.getRainGlass()?.wiped>3);
 const wet=await rainGlass();assert.ok(wet.exposure>.3&&wet.count>0);
 await raw('dusk-wipers');
 await menu();const frozen=await rainGlass();await wait(340);
 assert.deepEqual(await rainGlass(),frozen);
 await p.selectOption('#launch-weather','dusk');await wait(300);
 assert.equal((await rainGlass())?.count??0,0);
 await p.selectOption('#launch-weather','clear-day');await wait(400);
 assert.equal((await scene()).dusk,false);
 assert.deepEqual(await physical(),base);
 check('coastal sunset, rain, curved windscreen, paused wiper and dry reset',{sun:sundown.sunDirection,glass:wet});
},{width:1920,height:1080});
