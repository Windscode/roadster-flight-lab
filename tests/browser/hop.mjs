import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {RoadsterSim} from '../../dist/physics.js';
import {executeExperiment} from '../../dist/experiment-records.js';
import {validateCityFlightResult} from '../../dist/city-flight-challenge.js';

const hardware=process.env.FLIGHT_ARTICLE||'sprint';
assert.ok(['stock','sprint','endurance','guided'].includes(hardware));
const rolling=hardware!=='endurance';

await session('hop-'+hardware,import.meta.url,async({p,wait,launch,check,set,raw,shot,packed})=>{
 const practice=hardware==='guided';
 let live;
 if(practice){
   await launch('?view=planner');
   await p.waitForSelector('#ap-practice:enabled');
   live=await p.evaluate(()=>{
     const lab=window.roadsterLab,s=lab.getState();
     return {t:s.simTime,pos:s.position,gas:s.gasMass,params:lab.getParameters(),rate:lab.getLearningSession().rate};
   });
   await p.click('#ap-practice');
   await p.waitForSelector('.city-practice-ready:visible');
   assert.equal(await p.inputValue('[data-cf-rate]'),'0.5');
   await shot('practice');
   await p.click('.city-practice-ready [data-cf-action=start]');
   assert.equal(await p.evaluate(()=>window.roadsterLab.getLearningSession().rate),.5);
 }else{
   await launch('?view=design');
 await p.click('[data-design='+hardware+']');await p.selectOption('#rig-gas-model','heos');
 await p.selectOption('#rig-supply','finite');
 await p.click('#rig-run');await p.waitForSelector('#rig-chart svg');
 await shot('check');
 await p.click('#rig-apply');await wait(600);await p.keyboard.press('Escape');
 await p.selectOption('#launch-district','harbor');await p.click('#play-city');await wait(850);
 const config=await p.evaluate(()=>window.roadsterLab.getParameters());
 assert.equal(config.gasModel,'heos');assert.equal(config.tankLitres,rolling?600:1500);
 assert.equal(config.initialPressureBar,hardware==='stock'?350:500);
 await p.keyboard.press('m');await p.click('[data-map-page=flight]');
 await p.selectOption('.city-flight-panel [data-cf=supply]','finite');
 await p.click('.city-flight-panel [data-cf-action=start]');
 }
 await p.waitForFunction(()=>window.roadsterLab.getCityFlight().running);
 const limits=await p.evaluate(()=>window.roadsterLab.getParameters());
 const start=performance.now();
 let stage='drive',descending=false,gate=false,approach=false;
 const trace=[];
 while(performance.now()-start<45000){
   const data=await p.evaluate(()=>{
     const s=window.roadsterLab.getState(),c=window.roadsterLab.getCityFlight();
     return {t:s.simTime,z:s.position.z,y:s.position.y,v:s.velocity.z,u:s.velocity.y,contacts:s.contactCount,
       mode:s.mode,fault:s.fault,run:c.running,phase:c.live?.phase,mass:s.mass};
   });
   const {t,z,y,v,u}=data;
   assert.ok(!data.fault);
   if(stage!==trace.at(-1)?.stage||!data.run)trace.push({...data,stage});
   if(!data.run)break;
   if(stage==='drive'){
     if(z>=252.08){await set();await p.keyboard.press('h');await set(rolling?'Shift':'w');stage='fly';}
     else if(v<(rolling?15:9))await set('w');else await set();
   }else if(rolling){
     // H establishes the +4 m target. A press of Shift tracks 15 m/s in
     // flight. Release before the centre, hold Q through initial contact,
     // then use only the wheel brakes. No changes to time or vehicle state.
     const brake=305-z<=v*v/(2*Math.min(6,limits.axialNozzleMax/data.mass))+.35;
     if(brake&&stage==='fly')stage='slow';
     if(z>=282.8&&!descending){descending=true;stage='descend';}
     if(descending&&data.contacts)stage='rollout';
     if(stage==='rollout')await set('Space',...(data.mode==='hover'?['q']:[]));
     else await set(...(stage==='fly'||(descending&&!brake&&z<285.2)?['Shift']:[]),...(descending?['q']:[]));
   }else if(stage==='fly'&&z>295.8){await set();stage='slow';}
   else if(stage==='slow'&&Math.abs(v)<.6){
     if(z<302){await set('w');stage='adjust';}
     else{await p.keyboard.press('l');stage='land';}
   }else if(stage==='adjust'&&z>303-v*v/12){await set();stage='slow';}
   if(!approach&&z>267){approach=true;await raw('approach');}
   if(!gate&&z>287){gate=true;await raw('gate');}
   await wait(15);
 }
 await set();await wait(650);await shot('finish');
 const record=await p.evaluate(()=>window.roadsterLab.getCityFlightRecords().at(-1));
 validateCityFlightResult(record);
 const r=record.summary;
 check('assembly to real drive, take-off, gate and finite landing, keyboard only',{hardware,steps:record.stepCount,
   outcome:record.status,reason:record.reason,elapsedS:record.durationS,preContactMps:r.firstContact?.preContactVerticalMps,
   stopErrorM:r.landingErrorM,usableKg:r.gasAboveIsolationKg,usedKg:r.onboardDischargedKg,run:packed('flight',record),trace});
 assert.equal(record.attemptClass,practice?'practice':'official');
 assert.equal(record.supplyMode,'finite');assert.ok(r.gateCrossing);
 assert.equal(r.externalSupplyKg,0);assert.ok(r.onboardDischargedKg>0);
 assert.equal(record.status,hardware==='stock'?'failed':'completed');
 if(hardware==='stock')assert.ok(r.gasAboveIsolationKg<1e-4);
 else assert.ok(r.gasAboveIsolationKg>5&&r.landingErrorM<4.5);
 if(practice){
   assert.ok(record.parentRunId);
   await p.click('.city-flight-status [data-cf-action=retry]');
   await p.waitForSelector('.city-practice-ready:visible');
   await p.selectOption('[data-cf-rate]','0.25');
   await p.click('.city-practice-ready [data-cf-action=start]');
   await p.waitForFunction(()=>window.roadsterLab.getCityFlight().running);
   assert.equal(await p.evaluate(()=>window.roadsterLab.getLearningSession().rate),.25);
   await p.click('.city-flight-status [data-cf-action=return-live]');
   await p.waitForSelector('#ap-practice:enabled');
   const original=await p.evaluate(()=>{
     const lab=window.roadsterLab,s=lab.getState();
     return {t:s.simTime,pos:s.position,gas:s.gasMass,params:lab.getParameters(),rate:lab.getLearningSession().rate};
   });
   assert.deepEqual(original,live);
   assert.equal(await p.locator('.city-flight-status:visible').count(),0);
   const records=await p.evaluate(()=>window.roadsterLab.getCityFlightRecords().map(r=>[r.attemptClass,r.status]));
   assert.deepEqual(records,[['practice','completed'],['practice','cancelled']]);
   check('half-speed practice and quarter-speed retry, cancelled and restored live state',{records});
 }else{
   await p.click('.city-flight-status [data-cf-action=review]');
   await p.waitForSelector('.city-review-deck:visible');await shot('review');
 }
 const result=await executeExperiment(record.liveExperiment,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
 assert.equal(result.reproduction.status,'matched');
 check('reproduce complete city recording outside the browser',{steps:record.stepCount,status:result.reproduction.status});
});
