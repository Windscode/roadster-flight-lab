import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {RoadsterSim,PHYSICS_HZ} from '../dist/physics.js';
import {AIRFRAME_RADIUS_M,CityAirspace,findCorridor,distance} from '../dist/airspace.js';
import {AIR_ROUTE_STATIONS,planAirRoute,sampleMotion,routeSettings,motionProfile} from '../dist/air-route.js';
import {AirPilot,previewAirRoute} from '../dist/air-pilot.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {ExperimentRecorder,validateExperimentRecord,compactExperiment,executeExperiment} from '../dist/experiment-records.js';

const dt=1/PHYSICS_HZ;
const drive=(params={},scenario='city')=>{const s=new RoadsterSim(params);s.reset(scenario);return s;};
const [roof,north]=AIR_ROUTE_STATIONS;
const gust={speedMps:20,directionDeg:180,gustMps:9,gustPeriodS:4};
const windy=(params={})=>{const s=drive(params);s.setWind(gust);return s;};

function geometry(){
  const c=Math.cos(Math.PI/8),s=Math.sin(Math.PI/8);
  const world=new CityAirspace([
    {id:'thin',type:'box',kind:'test',position:[7.18,14,5],size:[.003,2,20],quaternion:[0,s,0,c]},
    {id:'grade',type:'box',kind:'test',position:[0,0,-5],size:[6,.1,4],quaternion:[s,0,0,c]}
  ]);
  const a={x:-5,y:14,z:5},b={x:15,y:14,z:5};
  const hit=world.hit(a,b,0,{nearest:true});
  assert.equal(hit.id,'thin');
  assert.ok(Math.abs(hit.point.x-7.18+.0015*Math.SQRT2)<1e-7);
  assert.equal(world.hit({...a,y:15.001},{...b,y:15.001},0),null);
  assert.equal(world.hit({...a,y:15.001},{...b,y:15.001},.01),'thin');
  assert.equal(world.hit({x:0,y:1,z:-6},{x:0,y:1,z:-6},0),'grade');
  assert.equal(world.hit({x:0,y:1,z:-4},{x:0,y:1,z:-4},0),null);
  const detour=findCorridor(world,a,b,1.5,18,5);
  assert.ok(detour.points.length>2);
  for(let i=1;i<detour.points.length;i++)assert.ok(!world.hit(detour.points[i-1],detour.points[i],1.5));
  assert.throws(()=>routeSettings({speedMps:Infinity}));
  assert.throws(()=>routeSettings({landing:'snap'}));
  assert.throws(()=>planAirRoute(drive(),roof,{ceilingM:25}),/ceiling/);
  assert.throws(()=>planAirRoute(drive({},'traffic'),roof),/traffic/);
  assert.throws(()=>planAirRoute(drive(),{x:-200,z:-346}),/same-site/);
  // -226 moved inside the reconstructed roof. -222 is too close to its rim.
  assert.equal(planAirRoute(drive(),{x:-226,z:-370}).goal.support,'market-front--1-0-tier-4');
  assert.throws(()=>planAirRoute(drive(),{x:-222,z:-370}),/goal-blocked/);
  const yaw=drive();
  yaw.setStabilizationMode('level');yaw.setMode('hover');
  for(let i=0;i<500;i++)yaw.advanceFixed({steer:i<300?0:.75},dt);
  const levelTurn=yaw.telemetry();
  assert.ok(Math.abs(levelTurn.angularVelocity.y)>.5&&levelTurn.levelRecovery.tiltErrorDeg<.01);
  assert.equal(levelTurn.levelRecovery.status,'level');
  const s0=drive();
  for(const [i,shape] of s0.body.shapes.entries()){
    assert.ok(shape.boundingSphereRadius+s0.body.shapeOffsets[i].length()<AIRFRAME_RADIUS_M+1e-6);
  }
  for(const end of [{x:.1,y:.1,z:.05},{x:0,y:125,z:0},{x:400,y:0,z:120},{x:-15,y:-40,z:88}]){
    const segment=motionProfile({x:0,y:0,z:0},end,routeSettings(),s0.params);
    const times=[0,segment.ramp,segment.ramp+segment.cruise,segment.duration];
    assert.ok(distance(sampleMotion(segment,segment.duration).position,end)<1e-9);
    for(const t of times){
      const q=sampleMotion(segment,t);
      assert.ok(Math.hypot(...Object.values(q.acceleration))<1e-9);
      if(t===0||t===segment.duration)assert.equal(Math.hypot(...Object.values(q.velocity)),0);
      else{
        const left=sampleMotion(segment,t-1e-6),right=sampleMotion(segment,t+1e-6);
        assert.ok(distance(left.position,right.position)<2e-5);
        assert.ok(distance(left.velocity,right.velocity)<1e-7);
      }
    }
    for(let i=1;i<1200;i++){
      const q=sampleMotion(segment,i*segment.duration/1200);
      assert.ok(Math.abs(q.velocity.y)<=4.11&&Math.abs(q.acceleration.y)<=2.600001);
      assert.ok(Math.hypot(...Object.values(q.velocity))<=8.000001);
    }
  }
}

async function recordedFlight(){
  const sim=windy();
  const source=sim.exportState();
  const isolated=drive();
  isolated.importState(source);
  const preview=previewAirRoute(isolated,roof);
  const plan=planAirRoute(sim,roof);
  assert.deepEqual(sim.exportState(),source);
  assert.deepEqual(plan,preview.plan);
  const pilot=new AirPilot(sim,plan);
  const rec=new ExperimentRecorder({getSim:()=>sim});
  rec.start({name:'Weave rooftop',kind:'air-transit'});
  rec.event('air_plan',plan);
  while(!pilot.reason){
    const input=pilot.beforeStep(),request=rec.beforeStep(input);
    assert.ok(Object.values(request).every(n=>Math.abs(n)<=1));
    const t=sim.advanceFixed(request,dt);
    rec.afterStep(t,request,dt);
    pilot.afterStep(t);
  }
  const report=pilot.report();
  assert.equal(report.reason,'arrived');
  assert.ok(report.errorM<.08&&report.peakTrackM<.2);
  assert.equal(report.contacts,4);
  assert.ok(report.touchdown.normalMps>-.45);
  assert.deepEqual(report,preview.report);
  rec.event('air_result',report);
  const record=compactExperiment(validateExperimentRecord(rec.finish('completed',report.reason)));
  assert.deepEqual(record.events.filter(e=>e.kind==='command').map(e=>e.method),['setStabilizationMode','setMode']);
  const replay=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
  assert.equal(replay.reproduction.status,'matched');
  return {report,replay:replay.reproduction.status,recordBytes:JSON.stringify(record).length};
}

geometry();
const recorded=await recordedFlight();
const guided=recorded.report,vertical=previewAirRoute(windy(),roof,{landing:'vertical'}).report;
assert.ok(vertical.completed&&vertical.errorM>guided.errorM+.6);
assert.equal(vertical.peakTrackM,guided.peakTrackM);
const finite=previewAirRoute(drive({supplyMode:'finite'}),roof).report;
assert.equal(finite.reason,'low-lift');
assert.ok(finite.gasKg>200&&finite.externalKg===0);
const heavy=previewAirRoute(windy({dryMass:3300}),roof).report;
assert.ok(heavy.completed&&heavy.bumpSteps>0);
const bridge=previewAirRoute(drive(),north);
assert.ok(bridge.plan.directObstruction.id.includes('footbridge'));
assert.ok(bridge.report.completed&&bridge.report.peakM<16&&bridge.report.peakM>12&&bridge.report.errorM<.06);
const report={modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,gust,recorded,vertical,finite,heavy,bridge:bridge.report};
mkdirSync('qa/release-2.0',{recursive:true});
writeFileSync('qa/release-2.0/air-transit.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
