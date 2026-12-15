import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {RoadsterSim} from '../../dist/physics.js';
import {executeExperiment,validateExperimentRecord} from '../../dist/experiment-records.js';

// Pure pursuit at walking/city speed, via keyboard only. The clock and
// renderer remain live. Archive the exact inputs to reproduce each session.
const condition=process.env.ROAD_CONDITION||'dry-day';
assert.ok(['dry-day','after-rain-night'].includes(condition));
const points=[];
for(let z=-380;z<=-142.5;z+=.5)points.push([-200,z]);
for(let n=1;n<=30;n++){
 const a=n/30*Math.PI/2;
 points.push([-190-10*Math.cos(a),-142.5+10*Math.sin(a)]);
}
for(let x=-190;x<=-145;x+=.5)points.push([x,-132.5]);

await session('route-'+condition,import.meta.url,async({p,wait,launch,check,set,raw,shot,packed,download})=>{
 await launch();await p.click('[data-game-panel=map]');
 await p.selectOption('[data-route=condition]',condition);
 await p.selectOption('[data-route=throttle]','coast');
 const action=name=>p.click('[data-route-action='+name+']');
 await action('prepare');await p.waitForSelector('[data-route-action=start]:enabled');
 await action('start');await p.waitForFunction(()=>window.roadsterLab.getRouteExperience().run?.finished===false);
 await wait(350);
 let i=0,captures=0,peak=0;
 const start=performance.now();
 while(performance.now()-start<105000){
   const s=await p.evaluate(()=>{
     const lab=window.roadsterLab,d=lab.getState(),m=lab.getRouteExperience();
     return {x:d.position.x,z:d.position.z,speed:Math.hypot(d.velocity.x,d.velocity.z),yaw:d.headingDeg,
       steer:d.steeringCentreDeg,paused:d.paused,done:m.run?.finished,reason:m.resource?.failure,fault:d.fault};
   });
   assert.ok(!s.fault&&!s.reason);
   if(s.done)break;
   assert.ok(!s.paused);
   const {x,z,speed,yaw,steer}=s;
   peak=Math.max(speed,peak);
   while(i<points.length-1&&Math.hypot(x-points[i][0],z-points[i][1])<4.8)i++;
   const a=points[i],err=Math.atan2(a[0]-x,a[1]-z)-yaw*Math.PI/180;
   const angle=Math.atan2(2*2.84*Math.sin(err),Math.max(2,Math.hypot(a[0]-x,a[1]-z)))*180/Math.PI;
   const rem=Math.hypot(x+145,z+132.5),cruise=z<-175?9.5:x<-185?4.5:7;
   const target=Math.min(cruise,Math.sqrt(2*2.8*Math.max(0,rem-1)));
   const desired=[];
   if(rem<2.1||x>-145.1||speed>target+1.2)desired.push('Space');
   else if(speed<target-.16)desired.push('w');
   if(Math.abs(angle)>.45&&Math.abs(steer)<Math.abs(angle)*1.08)desired.push(angle>0?'a':'d');
   await set(...desired);
   if(z>-328&&captures===0){await raw('straight');captures++;}
   if(z>-155&&captures===1){await raw('turn');captures++;}
   if(x>-185&&captures===2){await raw('stopzone');captures++;}
   await wait(26);
 }
 await set();await wait(350);
 const data=await p.evaluate(()=>window.roadsterLab.getRouteExperience());
 const budget=data.resourceHistory.at(-1);
 assert.equal(data.lastResult?.reason,'route-completed');
 assert.equal(budget.completed,true);assert.equal(budget.sectors.length,4);
 assert.ok(Math.abs(budget.balanceErrorJ)<.01&&budget.remainingKWh>0);
 assert.equal(budget.gasUsedKg,0);
 assert.ok(Math.abs(budget.identity.initialKWh*3.6e6-budget.remainingKWh*3.6e6-budget.netEnergyJ)<.01);
 check('120 Wh challenge, four physical sectors, corner and stop',{condition,peakMps:peak,elapsedS:budget.elapsedS,
   remainingWh:budget.remainingKWh*1000,netWh:budget.netEnergyJ/3600,errorJ:budget.balanceErrorJ,
   distanceM:data.lastResult.distanceM,route:packed('sectors',budget)});
 await shot('finish');
 if(!await p.isVisible('[data-route-action=inspect]'))await p.keyboard.press('m');
 await action('inspect');
 const record=JSON.parse((await download('[data-ex-action=export-one]')).bytes.toString());
 validateExperimentRecord(record);assert.equal(record.id,data.lastResult.recordId);
 const replay=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
 assert.equal(replay.reproduction.status,'matched');
 check('inspect, download and replay using recorded inputs',{steps:record.stepCount,reproduction:replay.reproduction.status,record:packed('drive',record)});
});
