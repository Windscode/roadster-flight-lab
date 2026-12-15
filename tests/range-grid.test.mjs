import assert from 'node:assert/strict';
import {airframePreset} from '../dist/airframe-lab.js';
import {TEST_PLANS,RANGE} from '../dist/range-program.js';
import {RangeTrial} from '../dist/range-flight.js';
import {sensorDefaults} from '../dist/frame-sensing.js';
import {coordinates,gridPlan,suggestGrid,gridRecipe,gridCSV,gridExport,gridStats,
  readGrid,gridMatches,summarizePoint,solvePoint,outcome} from '../dist/range-grid.js';

const design=airframePreset('balanced');
const make=id=>({design,program:TEST_PLANS[id]});
const plan=gridPlan(suggestGrid(make('hop')));
assert.deepEqual(plan.horizontal.samples,[2.3,2.8,3.3,3.8,4.3]);
assert.deepEqual(plan.vertical.samples,[150,250,350,450,550]);
assert.deepEqual(gridRecipe(plan,12),plan.base);
assert.throws(()=>gridRecipe(plan,25));
assert.throws(()=>suggestGrid(make('survey')),/automatic/);
assert.throws(()=>gridPlan({...plan,size:4}));
assert.throws(()=>gridPlan({...plan,refine:'false'}));
assert.throws(()=>gridPlan({...plan,horizontal:plan.vertical}));
for(const [key,lo,hi] of [['x',0,0],['height',.39,1],['z',0,48.01],['wind',-16,NaN],
    ['charge',99,500],['duration',2,2.000001],['mass7',5,10],['roll',1,2],['x',1,'2']]){
  assert.throws(()=>gridPlan({...plan,horizontal:{key,lo,hi}}));
}
const loss={id:design.nozzles[0].id,step:180,scale:.5};
const sensors=sensorDefaults();
const keyed=source=>suggestGrid({design,program:{...TEST_PLANS.hop,loss,sensors:{...sensors,source}}});
const axes=source=>coordinates(keyed(source).base).map(a=>a.key);
assert.ok(axes('fusion').includes('response'));
assert.ok(axes('optical').includes('delay')&&!axes('optical').includes('response'));
assert.ok(!axes('truth').includes('delay'));
const integer=gridPlan({...keyed('fusion'),size:5,horizontal:{key:'response',lo:50,hi:58},
  vertical:{key:'delay',lo:12,hi:17}});
assert.deepEqual(integer.vertical.samples,[12,13,15,16,17]);
assert.deepEqual(gridRecipe(integer,7).program.sensors,{...sensors,responseMs:54,delaySteps:13});
for(const [lo,hi] of [[0,3],[10.5,15],[56,61]])assert.throws(()=>gridPlan({...integer,vertical:{key:'delay',lo,hi}}));
const fault=gridPlan({...integer,horizontal:{key:'scale',lo:0,hi:100},
  vertical:{key:'lossStep',lo:0,hi:5000}});
assert.deepEqual(gridRecipe(fault,0).program.loss,{...loss,step:0,scale:0});
assert.deepEqual(gridRecipe(fault,21).program.loss,{...loss,step:5000,scale:.25});
const early=solvePoint(fault,0),late=solvePoint(fault,20);
assert.ok(early.result.reason!==late.result.reason||early.result.airKg!==late.result.airKg);
const gear=gridPlan({...suggestGrid(make('drop')),refine:false,horizontal:{key:'mass0',lo:50,hi:450},
  vertical:{key:'pitch',lo:-5,hi:5}});
const light=solvePoint(gear,10),heavy=solvePoint(gear,14);
assert.ok(Math.abs(heavy.massKg-light.massKg-400)<1e-8);
assert.ok(light.result.peakNormalN!==heavy.result.peakNormalN);
assert.equal(light.fine,null);
assert.equal(gridRecipe(gear,0).program.drop.pitch,-5);
assert.equal(design.payloads[0].massKg,260);

const points=Array.from({length:25},(_,i)=>solvePoint(plan,i));
const stats=gridStats(plan,points);
assert.deepEqual([stats.pass,stats.fail,stats.review,stats.boundaries.length],[17,8,0,9]);
assert.deepEqual(points.slice(0,3).map(p=>p.result.reason),['hard','landed','hard']);
assert.ok(points[0].result.slipMps>RANGE.slideMps);
assert.ok(points[1].result.slipMps<RANGE.slideMps);
for(const [a,b] of stats.boundaries){
  assert.equal(points[a].status,'pass');assert.equal(points[b].status,'fail');
  assert.equal(Math.abs(a%5-b%5)+Math.abs(Math.floor(a/5)-Math.floor(b/5)),1);
}
for(const i of [0,1,12]){
  const {design,program}=gridRecipe(plan,i);
  const q=new RangeTrial(design,program);q.start();while(q.active)q.step();
  assert.deepEqual(summarizePoint(q.result()),points[i].result);
}
assert.ok(points[24].massKg>points[4].massKg);
const net=points[1].result;
assert.equal(outcome(net,points[0].result),'review');
for(const reason of ['convergence','allocation'])assert.equal(outcome({...net,reason}),'review');
assert.equal(gridStats(plan,[points[0],{...points[1],status:'review'},points[2]]).boundaries.length,0);

const pieces=points.map((p,i)=>[0,3,4,12].includes(i)?p:null);
const encoded=gridExport(plan,pieces),csv=gridCSV(plan,pieces).trim().split('\r\n');
assert.equal(encoded.status,'partial');assert.equal(csv.length,5);
assert.equal(encoded.stats.solved,4);
assert.ok(csv.every(row=>row.split(',').length===csv[0].split(',').length));
assert.ok(csv[0].includes('fine_slipMps'));assert.ok(!gridCSV(gear,[heavy]).includes('fine_'));
assert.throws(()=>gridCSV(plan,[]));
const archived=JSON.parse(JSON.stringify(gridExport(plan,points)));
const restored=readGrid(archived);
assert.equal(restored.sameBuild,true);
assert.equal(readGrid({...archived,modelBuildId:'0'.repeat(64)}).sameBuild,false);
assert.ok(gridMatches(restored.plan,plan));
for(const p of points)assert.ok(gridMatches(restored.points.get(p.index),p));
archived.points[0].result.airKg+=1;
assert.ok(!gridMatches(readGrid(archived).points.get(0),points[0]));
for(const invalid of [{schema:'another'},{points:[points[0],points[0]]},{points:[{index:-1}]},
    {points:[{index:25,result:{}}]},{plan:{...plan,vertical:{...plan.vertical,samples:[1]}}}]){
  assert.throws(()=>readGrid({...archived,...invalid}));
}
console.log('Flight grid ·',stats.pass,'landed /',stats.fail,'hard /',stats.boundaries.length,'adjacent pass–fail pairs');
