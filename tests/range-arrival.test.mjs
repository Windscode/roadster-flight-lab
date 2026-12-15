import assert from 'node:assert/strict';
import {Vec3,Quaternion} from '../dist/vendor/cannon-es.js';
import {airframePreset} from '../dist/airframe-lab.js';
import {TEST_PLANS} from '../dist/range-program.js';
import {RangeTrial} from '../dist/range-flight.js';
import {GEAR} from '../dist/range-ground.js';

let cases=0;
const errors={time:0,vertical:0,slide:0,pose:0,location:0,gap:0};
function check(key,delta,tolerance){
  errors[key]=Math.max(errors[key],Math.abs(delta));
  assert.ok(errors[key]<tolerance,key+' '+delta);
}
// Before the first contact an initially nonrotating article dropped with
// its valves shut follows exactly a ballistic arc. The first stroke rate
// projects the rigid foot velocity along the tilted strut onto the deck.
for(const slices of [2,4,8,16,32]){
  for(const [height,pitch,roll,vx,vz] of [
    [.35,0,0,0,0],[.35,0,0,2,1.6],[.5,6,-7,1.25,-1.7],[.3,-5,4,-2.9,3.1],
    [.77,8,3,3.7,-1],[.011,0,0,.4,-3],[.23,4,0,-4.5,2]
  ]){
    const q=new RangeTrial(airframePreset('balanced'),{...TEST_PLANS.drop,height,drop:{pitch,roll,vx,vz}},{slices});
    const r=new Quaternion().setFromEuler(pitch*Math.PI/180,0,roll*Math.PI/180,'XYZ');
    const points=GEAR.feet.map(({x,z})=>r.vmult(new Vec3(x,-GEAR.extensionM,z)));
    const lowest=Math.min(...points.map(p=>p.y));
    const gap=height+GEAR.extensionM+lowest,g=q.sim.params.gravity;
    const t=Math.sqrt(2*gap/g),speed=-g*t;
    const axis=r.vmult(new Vec3(0,1,0));
    const slip=Math.hypot(vx-speed*axis.x/axis.y,vz-speed*axis.z/axis.y);
    q.start();
    while(q.active&&!q.firstContact)q.step();
    assert.ok(q.firstContact);
    const hit=q.firstContact,point=points[GEAR.feet.findIndex(f=>f.id===hit.id)];
    check('time',t-hit.touchTimeS,1e-9);
    check('vertical',speed-hit.verticalMps,1e-8);
    check('slide',slip-hit.slipMps,1e-8);
    check('pose',Math.acos(axis.y)*180/Math.PI-hit.tiltDeg,1e-7);
    check('location',Math.hypot(hit.x-point.x-vx*t,hit.z-point.z-vz*t),1e-8);
    check('gap',hit.residualM,1e-9);
    if(!pitch&&!roll){
      assert.equal(q.impact.count,4);
      check('slide',q.impact.slipMps-slip,1e-8);
    }
    cases++;
  }
}
console.log('Ballistic first contact',cases,errors);

for(const [initialPressureBar,duration] of [[150,2.603711],[150,3.059278],[350,2.651562]]){
  const design={...airframePreset('balanced'),initialPressureBar};
  const results=[8,16,32].map(slices=>{
    const t=new RangeTrial(design,{...TEST_PLANS.hop,duration},{slices});
    t.start();while(t.active)t.step();
    return t.result();
  });
  assert.deepEqual(results.map(q=>q.reason),['hard','hard','hard']);
  for(const q of results){
    assert.ok(Math.abs(q.impact.slipMps-results[2].impact.slipMps)<.0001);
    assert.ok(Math.abs(q.impact.verticalMps-results[2].impact.verticalMps)<.001);
  }
}
console.log('Near-threshold touchdowns agree at 960, 1920, 3840 Hz');
