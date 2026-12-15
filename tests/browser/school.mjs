import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {executeExperiment,parseExperimentArchive} from '../../dist/experiment-records.js';
import {trainingCar} from '../../dist/pilot-school.js';

for(const mobile of [false,true]){
 await session(mobile?'school-touch':'school',import.meta.url,async({launch,wait,p,shot,state,download,check,packed})=>{
   const read=()=>p.evaluate(()=>window.roadsterLab.getSchool());
   const ready=phase=>p.waitForFunction(phase=>{
     const s=window.roadsterLab.getSchool(),pad=document.querySelector('#school-input');
     return s?.phase===phase&&pad&&!pad.hidden&&!pad.disabled;
   },phase);
   const live=()=>p.evaluate(()=>{
     const api=window.roadsterLab;
     const {simTime,position,velocity,quaternion,angularVelocity,wheelStates,gasMass,energyKWh,mode,context,cameraMode,scenario}=api.getState();
     const {visualRain,dusk,weatherPreset}=api.getSceneConfiguration();
     return {simTime,position,velocity,quaternion,angularVelocity,wheelStates,gasMass,energyKWh,mode,context,cameraMode,scenario,visualRain,dusk,weatherPreset,params:api.getParameters()};
   });
   await launch(mobile?'?view=school':'');
   const client=mobile?await p.context().newCDPSession(p):null;
   const pad=p.locator('#school-input');
   let source;
   if(!mobile){
     await p.click('[data-menu-page=tools]');await p.click('#menu-tools .input-config-open');
     await p.click('[data-bind-action=forward]');await p.keyboard.press('i');
     await p.click('[data-bind-action=liftUp]');await p.keyboard.press('o');
     await p.click('#input-settings [data-i=close]');await p.click('[data-menu-page=home]');
     await p.selectOption('#launch-weather','rain-night');
     await p.click('#play-city');await p.keyboard.down('i');
     await p.waitForFunction(()=>window.roadsterLab.getState().forwardSpeedKmh>14);
     await p.keyboard.up('i');await p.keyboard.press('Escape');
     await p.waitForSelector('#game-menu:visible');source=await live();
     assert.ok(source.visualRain&&source.weatherPreset==='wet-night'&&source.velocity.z>0);
     await p.click('#menu-home [data-start-school]');await ready('drive');
     assert.equal(await pad.locator('kbd').textContent(),'I');
     await p.keyboard.press('h');await p.keyboard.press('u');await p.keyboard.press('m');
     await p.keyboard.down('w');await wait(380);await p.keyboard.up('w');
     assert.ok((await read()).peakSpeedKmh<.2);
     assert.equal((await state()).maneuver,null);
     await p.keyboard.down('i');await wait(330);await p.keyboard.press('p');
     const a=await read();await wait(330);
     assert.equal((await read()).steps,a.steps);await p.keyboard.up('i');
     await p.keyboard.press('p');await wait(200);assert.ok((await read()).steps>a.steps);
     await p.keyboard.press('r');await ready('drive');assert.ok((await read()).peakSpeedKmh<.2);
     check('rebound controls, unrelated input, pause and retry',{pausedStep:a.steps,originalZ:source.position.z});
   }
   await ready('drive');await shot('initial');
   if(mobile)assert.equal(await p.locator('#expand-hud').isVisible(),false);
   async function down(k){
     if(!mobile)return p.keyboard.down(k);
     const box=await pad.boundingBox();assert.ok(box);
     await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:box.x+box.width/2,y:box.y+box.height/2}]});
   }
   async function up(k){
     if(!mobile)return p.keyboard.up(k);
     await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   }
   const press=k=>mobile?pad.tap():p.keyboard.press(k);
   await down('i');await ready('brake');await up('i');
   await down('Space');await ready('hover');await up('Space');
   await press('h');await ready('climb');
   await shot('hover');
   if(!mobile)assert.equal(await pad.locator('kbd').textContent(),'O');
   await down('o');await p.waitForFunction(()=>window.roadsterLab.getSchool().canRelease);
   await wait(130);await up('o');await ready('land');
   if(mobile){
     await p.setViewportSize({width:844,height:390});await shot('landscape');
     assert.ok((await pad.boundingBox()).y<340);
   }
   await press('l');
   await p.waitForFunction(()=>window.roadsterLab.getSchool()?.status==='completed');
   await shot('complete');
   const done=await read(),end=await state();
   assert.equal(done.events.length,5);assert.equal(done.wheels,4);
   assert.ok(end.paused&&!end.fault&&end.mode==='drive'&&Math.abs(end.simTime-done.timeS)<1e-8);
   assert.ok(done.peakHeightM>=6&&done.contactVyMps<0&&done.contactVyMps>-.6);
   check('five exercises on the same training car',{...done});
   const bytes=(await download('#school-save')).bytes;
   const [record]=parseExperimentArchive(bytes.toString());
   assert.equal(record.stepCount,done.steps);
   const replay=await executeExperiment(record,{createSim:trainingCar});
   assert.equal(replay.reproduction.status,'matched');
   check('ordinary experiment replay at the exact terminal step',{steps:record.stepCount,verdict:replay.reproduction.status,...packed('lesson',record)});
   await p.locator('.export-job-card [data-export=close]').click();
   if(mobile)await p.locator('#school-leave').tap();
   else await p.keyboard.press('Escape');
   await p.waitForSelector('#game-menu:visible');assert.equal(await read(),null);
   if(source){
     assert.deepEqual(await live(),source);
     await p.click('#menu-resume');await wait(270);
     assert.ok((await state()).simTime>source.simTime);
     check('exact restoration and resume of a moving car in rain after training');
   }else{
     assert.equal(await p.locator('#menu-resume').isVisible(),false);
     await p.setViewportSize({width:390,height:844});
     await p.locator('[data-game-panel=help]').tap();await shot('help');
     await p.locator('#help-modal [data-start-school]').tap();await ready('drive');
     await p.locator('#school-leave').tap();
     check('portrait and landscape touch, fresh menu, return through help');
   }
 },mobile?{width:390,height:844,touch:true,locale:'en-US'}:{});
}
