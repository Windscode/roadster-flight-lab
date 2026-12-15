import assert from 'node:assert/strict';
import {Body,Shape} from '../dist/vendor/cannon-es.js';
import {OverlapHistory} from '../dist/overlap-history.js';
import {RoadsterSim} from '../dist/physics.js';
import {matchesRestoredSnapshot} from '../dist/experiment-restore.js';

const h=new OverlapHistory();
h.set(65539,1);h.set(3,1);h.set(65537,3);h.set(1,3);
assert.deepEqual(h.current,[[1,3],[1,65539],[3,65537]]);
h.tick();h.set(1,3);h.set(2**39+1,3);
const plus=[],minus=[];
h.getDiff(plus,minus);
assert.deepEqual(plus,[3,2**39+1]);
assert.deepEqual(minus,[1,65539,3,65537]);

// Move forward past the 15- and 16-bit boundaries without constructing and
// discarding dozens of full cities. Counters remain monotone in this process.
let reference;
for(const minimum of [0,32770,65550,2**25,2**33]){
  Body.idCounter=Math.max(Body.idCounter,minimum);
  Shape.idCounter=Math.max(Shape.idCounter,minimum);
  const a=new RoadsterSim();
  a.reset('free');a.body.position.y=.235;
  const contacts=[],shapes=[],ends=[];
  a.world.addEventListener('beginContact',({bodyA,bodyB})=>contacts.push([bodyA,bodyB]));
  a.world.addEventListener('beginShapeContact',({shapeA,shapeB})=>shapes.push([shapeA,shapeB]));
  a.world.addEventListener('endContact',({bodyA,bodyB})=>ends.push([bodyA,bodyB]));
  a.advanceFixed({});
  assert.equal(contacts.length,1);assert.ok(contacts[0].includes(a.body)&&contacts[0].includes(a.world.bodies[0]));
  assert.ok(shapes.length>1&&shapes.flat().every(Boolean));
  const snap=a.exportState();
  assert.deepEqual(snap.world.bodyOverlaps.current,[[0,a.body.index]]);
  assert.equal(snap.world.shapeOverlaps.current.length,shapes.length);
  if(!reference)reference=snap;
  else assert.deepEqual(snap,reference);
  const b=new RoadsterSim();
  b.importState(snap);
  assert.ok(matchesRestoredSnapshot(b,snap));
  for(let j=0;j<80;j++){a.advanceFixed({});b.advanceFixed({});}
  assert.equal(ends.length,1);assert.ok(ends[0].includes(a.body)&&ends[0].includes(a.world.bodies[0]));
  assert.deepEqual(a.exportState(),b.exportState());
}
console.log('PASS body and shape event identity, snapshot and continuation across 15-, 16- and 32-bit boundaries');
