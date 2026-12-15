import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {Vec3} from '../dist/vendor/cannon-es.js';
import {frontWheelSteer} from '../dist/vehicle-models.js';
import {createRoadster,VEHICLE_STEERING_PRESENTATION} from '../dist/vehicle.js';
import {worldBox,vehiclePenetrations} from './contact-geometry-oracle-3.16.mjs';

const car=createRoadster({inspection:true,quality:'balanced'}),up=new Vec3(0,1,0);
const near=(x,y,tolerance=1e-10)=>assert.ok(Math.abs(x-y)<tolerance,x+' vs '+y);
function verifySteering(sim){
  const t=sim.telemetry(),centre=t.steeringCentreDeg*Math.PI/180;
  car.update(t);
  near(car.cockpitSteering[0].rotation.z,-centre*VEHICLE_STEERING_PRESENTATION.ratio,1e-6);
  for(const [i,w] of t.wheelStates.entries()){
    const index=sim._wheelStopIndices[i],offset=sim.body.shapeOffsets[index];
    const steer=i<2?frontWheelSteer(centre,offset.x):0;
    const collider=sim.body.shapeOrientations[index].vmult(up).negate();
    near(collider.distanceTo(new Vec3(Math.cos(steer),0,-Math.sin(steer))),0);
    near(w.steer,steer);
    near(car.wheels[i].assembly.rotation.y,steer);
    near(car.wheels[i].spin.rotation.x,w.rotation);
  }
  return t;
}

// The front wheel can sweep through the wall even when the car is stopped.
// Check both shoulders, release, reverse steering and driving clear under
// load. The same test covers the two signed 14/85 slopes and flat deck.
function parked(side,grade,hz=120,height=1.6){
  const s=new RoadsterSim();s.reset('skyway');
  const b=s.body,x=200,y=grade?7:14,z=-127.5*grade,angle=-Math.atan(grade*14/85);
  b.position.set(x,y+.62,z);b.quaternion.setFromEuler(angle,0,0);b.aabbNeedsUpdate=true;
  s._addBox('side-wall','wall',[.1,height,.8],[x+side*(.89+.1325+.01+.05),y+height/2+1.42*grade*14/85,z+1.42]);
  const boxes=s.geometry.filter(g=>g.id==='side-wall').map(worldBox);
  for(let i=0;i<240;i++)s._advance(1/120,{brake:1});
  let peak=0,impulse=0;
  function hold(seconds,input){
    for(let i=0;i<Math.round(seconds*hz);i++){
      s._advance(1/hz,input);assert.equal(s._fault,null);
      const hits=vehiclePenetrations(s,boxes,true);
      peak=Math.max(peak,...hits.map(h=>h.penetrationM));
      for(const p of s._integration.contactLedger?.pairs??[])if(p.objectId==='side-wall')impulse+=p.normalImpulseNs;
    }
    return verifySteering(s);
  }
  function limit(sign){
    const t=hold(.45,{steer:sign,brake:1}),l=t.integration.steeringLimit;
    assert.ok(l?.activeAtEnd&&l.slices>=1&&l.slices<=t.integration.substeps);
    assert.equal(l.wheelId,side>0?'FL':'FR');assert.equal(l.objectId,'side-wall');
    near(t.steeringCentreDeg*Math.PI/180,l.achievedCentreRad);
    assert.ok(sign*l.requestedCentreRad>sign*l.achievedCentreRad);
    const achieved=sign*t.wheelStates[side>0?1:0].steer;
    assert.ok(achieved>.025&&achieved<.035);
    if(!grade){
      // Exact lateral extent of a turned spherical crown between two caps.
      const width=.1325*Math.cos(achieved)+Math.sqrt(.37**2-.1325**2)*Math.sin(achieved);
      assert.ok(width<=.1425&&width>.14249);
    }
  }
  limit(side);limit(-side);
  const neutral=hold(1,{brake:1});
  assert.ok(!neutral.integration.steeringLimit);
  near(neutral.steeringCentreDeg,0,.001);
  limit(side);
  const free=hold(2,{steer:side,throttle:-.25});
  assert.ok(!free.integration.steeringLimit&&side*free.steeringCentreDeg>24);
  assert.ok(free.position.z<z-1.5);
  if(!grade)near(impulse,0,1e-8);
  assert.ok(peak<.0001,'Side intrusion reached '+peak+' m');
  console.log('PASS constrained rack and release',{side,grade,hz,height,peakM:peak});
}

// Steering a moving car over a step must not bind the rack to the road.
// The front and rear wheels also need to regain support after descending.
function platform(height,speed){
  const s=new RoadsterSim(),b=s.body;
  for(const other of [...s.world.bodies])if(other!==b&&other.userData?.id!=='ground')s.world.removeBody(other);
  s.geometry=s.geometry.filter(g=>g.id==='ground');s.reset('free');s.setAirStabilization(false);
  b.position.set(0,.62,-5);
  s._addBox('platform','platform',[18,height,7],[0,height/2,3.5]);
  for(let i=0;i<180;i++)s._advance(1/120,{brake:1});
  b.velocity.z=speed;
  for(const w of s.wheelStates)w.angularVelocityRadS=speed/s.params.wheelRadius;
  let seen=0,off=0,rigid=0,turn=0;
  for(let i=0;i<900&&b.position.z<11;i++){
    const steer=.05*Math.sin(i/23),throttle=Math.max(0,Math.min(.4,(speed-b.velocity.z)*.3+.02));
    s._advance(1/120,{steer,throttle});
    assert.equal(s._fault,null);assert.ok(!s._integration.steeringLimit);
    if(s.wheelStates.every(w=>w.contactObjectId==='platform'&&w.contact))seen++;
    if(seen&&s.wheelStates.every(w=>w.contactObjectId==='ground'&&w.contact))off++;
    if(s._integration.contactLedger){rigid++;verifySteering(s);}
    turn=Math.max(turn,Math.abs(s._steerCentre));
  }
  assert.ok(seen>20&&off>20&&turn>.02&&b.position.z>=11);
  if(height===.12)assert.ok(rigid>0);
  console.log('PASS ascent and descent with steering',{height,speed,rigid});
}
try{
  for(const grade of [0,1,-1])for(const side of [1,-1])parked(side,grade);
  for(const hz of [60,240])parked(1,0,hz,.5);
  for(const height of [.02,.06,.12])for(const speed of [3,6])platform(height,speed);
}finally{car.dispose();}
