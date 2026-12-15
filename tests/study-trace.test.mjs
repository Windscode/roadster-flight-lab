import assert from 'node:assert/strict';
import {closestObservation,observationsAt} from '../dist/study-trace.js';
import {responseDomain} from '../dist/study-plots.js';
const rows=[{time:0,x:3},{time:.1,x:6},{time:.2,x:4}];
const entry=(items)=>({report:{rows:items,input:{duration:2}}});
assert.equal(closestObservation(rows,0),rows[0]);
assert.equal(closestObservation(rows,.05),rows[0]);
assert.equal(closestObservation(rows,.2+1e-10),rows[2]);
assert.equal(closestObservation(rows,.2+.000001),null);
assert.equal(closestObservation(rows,-.01),null);
assert.equal(closestObservation(rows,NaN),null);
assert.equal(closestObservation([],0),null);
const series=[
  entry(rows),entry([{time:0,x:9},{time:.1,x:0}]),
  entry([{time:0,x:0},{time:.08,x:2},{time:.2,x:8}]),
  entry([{time:.1,x:null},{time:.2,x:NaN}]),
];
const at=observationsAt(series,.09,'x');
assert.deepEqual(at.map(p=>p.value),[6,0,2,null]);
assert.deepEqual(at.map(p=>p.delta),[null,-6,null,null]);
assert.deepEqual(observationsAt(series,.2,'x').map(p=>p.delta),[null,null,4,null]);
assert.equal(observationsAt(series,.2,'x')[1].time,null);
const positive=responseDomain(series,'x');
assert.ok(positive.lo<0&&positive.hi>9&&positive.count===8&&positive.maxT===2);
const negative=responseDomain([entry([{time:.1,x:-7},{time:.2,x:-9}])],'x');
assert.ok(negative.lo< -9&&negative.hi>0);
const dense=responseDomain([entry(Array.from({length:250000},(_,i)=>({time:i/125000,x:0})))],'x');
assert.ok(dense.count===250000&&dense.hi>dense.lo);
console.log('Chart domain, gaps, independent sample times and aligned differences verified.');
