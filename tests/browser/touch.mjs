import assert from 'node:assert/strict';
import {session} from './session.mjs';

await session('touch',import.meta.url,async({p,wait,launch,check,state,shot})=>{
 const rootWidth=()=>p.evaluate(()=>document.documentElement.scrollWidth);
 const press=async selector=>p.locator(selector).first().tap();
 await launch();
 assert.ok((await rootWidth())<=390);
 await shot('touch-menu');
 await press('#game-menu [data-study-panel]:visible');await p.waitForSelector('[data-study-id=study-close]');
 await press('[data-study-id=study-close]');
 await p.waitForSelector('#game-menu:visible');assert.ok((await state()).paused);
 await press('#play-city');await p.waitForTimeout(650);
 await shot('touch-drive');
 const client=await p.context().newCDPSession(p);
 const fingers=async(...selectors)=>{
   const touchPoints=await Promise.all(selectors.map(async(s,i)=>{
     const box=await p.locator(s).boundingBox();assert.ok(box,s);
     return {id:i+1,x:box.x+box.width/2,y:box.y+box.height/2};
   }));
   await client.send('Input.dispatchTouchEvent',{type:touchPoints.length?'touchStart':'touchEnd',touchPoints});
 };
 await fingers('[data-touch=KeyW]');await wait(820);await fingers();
 assert.ok((await state()).velocity.z>3);
 await fingers('[data-touch=Space]');await wait(1500);await fingers();
 const stop=await state();assert.ok(Math.abs(stop.velocity.z)<.25&&stop.contactCount>=3);
 check('touch pedal and service brake',{zM:stop.position.z,speedMps:stop.velocity.z});
 await press('#touch-mode');await wait(1900);
 await fingers('[data-touch=ShiftLeft]','[data-touch=KeyE]');await wait(880);
 const flight=await state();await fingers();
 assert.ok(flight.contactCount===0&&flight.driverInput.boost&&flight.driverInput.lift>.8);
 await shot('touch-air');
 await wait(350);const released=await state();
 assert.ok(!released.driverInput.boost&&Math.abs(released.driverInput.lift)<.1);
 await press('#touch-land');
 await p.waitForFunction(()=>{const t=window.roadsterLab.getState();return t.contactCount===4&&t.mode==='drive'&&!t.maneuver;});
 const land=await state();assert.equal(land.fault,null);
 check('simultaneous touchscreen climb and boost, release, assisted landing',{speedMps:flight.velocity.z,heightM:flight.position.y,
   verticalMps:flight.velocity.y,landedM:land.position.y,contacts:land.contactCount});
 await press('#hud-map');await p.waitForSelector('#map-drawer:visible');await shot('map-phone');
 await press('#map-drawer [data-close]');await wait(350);await press('#context-switch');
 await p.waitForFunction(()=>window.roadsterLab.getState().context==='lab');
 await wait(600);await shot('wind-phone');
 await p.setViewportSize({width:844,height:390});await wait(700);
 assert.ok((await rootWidth())<=844);await shot('wind-landscape');
 check('touch map, close, wind lab and rotation',{width:await rootWidth(),context:(await state()).context});
},{width:390,height:844,touch:true});
