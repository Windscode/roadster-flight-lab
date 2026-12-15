import assert from 'node:assert/strict';
import {PilotSchool,trainingCar,LESSONS} from '../dist/pilot-school.js';
import {executeExperiment,validateExperimentRecord} from '../dist/experiment-records.js';

function exercise(rate,ending='complete'){
  const sim=trainingCar(),school=new PilotSchool(sim);
  const advance=raw=>sim.step(1/rate,()=>school.beforeStep(raw),undefined,
    (t,applied,dt)=>school.afterStep(t,applied,dt),()=>!school.active);
  assert.equal(school.command('land'),false);
  assert.equal(school.command('flight'),false);
  // No transition on elapsed time or unrelated keys alone.
  for(let n=0;n<rate/2;n++)advance({boost:true,pitch:1,steer:1,lift:1});
  assert.equal(school.phase,'drive');
  assert.equal(sim.telemetry().externalGasSuppliedKg,0);
  let released=false,brakeStarted=false;
  for(let frame=0;frame<rate*30&&school.active;frame++){
    const raw={throttle:1,roll:-1,boost:true};
    if(school.phase==='brake'&&ending!=='runout'){
      if(!brakeStarted){
        const start=sim.telemetry().forwardSpeedKmh;
        for(let n=0;n<rate*.35;n++)advance({throttle:1});
        assert.ok(sim.telemetry().forwardSpeedKmh<start,'acceleration must end at the boundary of its exercise');
        brakeStarted=true;
      }
      raw.brake=1;
    }
    if(['flight','land'].includes(school.action)){
      const name=school.action;
      assert.equal(school.command(name),true);
      assert.equal(school.command(name),false,'repeated switch may not toggle the requested mode off');
    }
    if(school.phase==='climb'){
      if(school.canRelease&&ending!=='ceiling')released=true;
      raw.lift=released?0:1;
    }
    advance(raw);
  }
  const s=school.snapshot();
  assert.equal(s.steps,school.record.stepCount);
  assert.equal(s.reason,ending==='complete'?'landed':ending);
  assert.ok(Math.abs(s.timeS-sim.simTime)<1e-8,'no tail of unrecorded substeps');
  validateExperimentRecord(school.record);
  if(ending==='complete'){
    assert.equal(s.status,'completed');
    assert.deepEqual(s.events.map(e=>e.phase),LESSONS);
    const [go,brake,hover,climb,land]=s.events;
    assert.ok(go.forwardSpeedKmh>=25&&go.loadedWheels===4);
    assert.ok(Math.abs(brake.forwardSpeedKmh)<1.26&&brake.loadedWheels===4);
    assert.ok(Math.abs(hover.heightM-4)<.25&&hover.loadedWheels===0);
    assert.ok(climb.heightM>=6&&climb.loadedWheels===0);
    assert.ok(s.contactVyMps<-.1&&s.contactVyMps>-.5);
    assert.equal(land.loadedWheels,4);
    assert.ok(s.airKg>100&&s.batteryWh>0);
    assert.equal(school.record.events.filter(e=>e.type==='lesson_complete').length,5);
  }else assert.equal(s.status,'failed');
  const snap=sim.telemetry().position;
  sim.reset('free');
  assert.deepEqual(school.record.samples.at(-1).position,snap);
  return school.record;
}

for(const rate of [17,60,165]){
  const record=exercise(rate);
  const replay=await executeExperiment(record,{createSim:trainingCar});
  assert.equal(replay.reproduction.status,'matched');
  console.log('PASS',rate,'Hz render,',record.stepCount,'fixed steps, five conditions and ordinary record playback');
}
for(const reason of ['runout','ceiling']){
  const record=exercise(30,reason);
  assert.equal((await executeExperiment(record,{createSim:trainingCar})).reproduction.status,'matched');
  console.log('PASS',reason,'failure replay');
}
