import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {overheadAdvisory} from '../dist/overhead-advisory.js';

function cross({throttle=126,brake=false,monitor=true}={}){
  const sim=new RoadsterSim();sim.reset('city');
  const dt=1/120,events={throttle,brake};
  let t,misses=0;
  for(let step=-216-throttle-168;step<228;step++){
    if(step===0)sim.setMode('hover');
    const input=step>=0?{lift:1}:step>=-168?{brake:brake?1:0}:step>=-168-throttle?{throttle:1}:{};
    t=sim.advanceFixed(input,dt);
    assert.equal(t.fault,null);
    if(!monitor)continue;
    const n=overheadAdvisory(sim,t);
    if(n){
      assert.equal(n.objectId,'market-footbridge--320');assert.equal(n.worldUndersideM,5.02);
      assert.ok(n.gapM>=0&&n.entryM>=0&&n.entryS<=n.horizonS);
      events.noticeStep??=step;
      if(n.urgent)events.urgentStep??=step;
    }
    if(t.rigidContactCount&&events.hitStep===undefined){
      events.hitStep=step;events.impactY=t.position.y;
    }
    if(step>=0&&!n&&events.hitStep===undefined)misses++;
  }
  if(!monitor)return sim.exportState();
  assert.ok(events.noticeStep<-150);
  if(brake){
    assert.ok(!events.hitStep&&events.urgentStep===undefined&&t.position.y>6);
    assert.equal(overheadAdvisory(sim,t),null);
  }else{
    assert.ok(events.hitStep>130&&events.hitStep<180);
    assert.ok(events.urgentStep<events.hitStep-75,'allow more than 625 ms before the sampled strike');
    assert.equal(misses,0,'no lost warning on drive-to-flight transfer');
    assert.ok(Math.abs(events.impactY-4.4)<.05);
  }
  return {events,state:sim.exportState()};
}
const first=cross();
assert.deepEqual(first.state,cross({monitor:false}),'advisory cannot change the trajectory');
const stop=cross({brake:true}),shorter=cross({throttle:120});

// Horizontal projection of a rotated box and a very thin awning. At
// 40 m/s a 2 cm awning would often be missed by discrete point tests.
const sim=new RoadsterSim({},{world:'windlab'}),sample=sim.telemetry();
const body=sim.body;
const obstacle=(x,y,z,yaw=0)=>({type:'box',id:'canopy',kind:'test',
  position:[x,y,z],size:[6,.2,.02],quaternion:[0,Math.sin(yaw/2),0,Math.cos(yaw/2)]});
function test(box,state={}){
  const d={...sample,position:{x:0,y:.6,z:0},velocity:{x:0,y:0,z:40},
    quaternion:{x:0,y:0,z:0,w:1},mode:'drive',...state};
  return overheadAdvisory({body,params:sim.params,getWorldGeometry:()=>[box]},d);
}
const thin=test(obstacle(0,5,49));assert.ok(thin&&Math.abs(thin.entryM-46.79)<.001);
assert.ok(test(obstacle(0,5,49,1.2)));
assert.ok(test(obstacle(0,5,-28,.5),{velocity:{x:0,y:0,z:-32}}));
assert.equal(test(obstacle(0,5,-28,.5)),null);
assert.equal(test(obstacle(9,5,49)),null);
assert.equal(test(obstacle(0,15,49)),null);
assert.equal(test(obstacle(0,5,110)),null);
assert.equal(test(obstacle(0,5,0),{maneuver:{name:'roll'}}),null);
assert.equal(test(obstacle(0,5,0),{quaternion:{x:1,y:0,z:0,w:0}}),null);
assert.equal(test(obstacle(0,5,0),{position:{x:0,y:7,z:0}}),null);
console.log(JSON.stringify([first.events,stop.events,shorter.events]));
