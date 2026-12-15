import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {CityAirspace,distance} from '../dist/airspace.js';
import {planAirRoute} from '../dist/air-route.js';
import {arcSample,shortArc} from '../dist/air-hop.js';
import {airCsv,studyRoute} from '../dist/air-study.js';
import {createFlightSession} from '../dist/air-session.js';
import {buildDesign,DESIGNS} from '../dist/design-study.js';

const design=buildDesign(DESIGNS.sprint,'finite','heos');
const sim=new RoadsterSim(design.params);sim.reset('city');
const goal={x:-200,z:-335};
const settings={path:'hop'},plan=planAirRoute(sim,goal,settings);
const world=new CityAirspace(sim.getWorldGeometry());
const {arc}=plan;
assert.ok(plan.curveErrorM>0&&plan.curveErrorM<.007);
assert.throws(()=>planAirRoute(sim,{x:-237.7,z:-321.56},settings),/short-deck/);
assert.throws(()=>planAirRoute(sim,goal,{...settings,landing:'vertical'}),/path/);
assert.throws(()=>planAirRoute(sim,goal,{...settings,valveLead:1}),/valveLead/);
const plate={type:'box',kind:'test',position:[-200,5.9,-340],size:[10,.01,.1],id:'span',quaternion:[0,0,0,1]};
const obstructed=new CityAirspace([plate]);
assert.throws(()=>shortArc(obstructed,plan.start,plan.goal,arc.a,plan.radiusM,plan.settings),/short-blocked/);
assert.equal(world.hit(plan.arc.a,plan.arc.b,plan.radiusM,{floor:plan.start.ground.y}),null);
const initial=arcSample(arc,0),terminal=arcSample(arc,arc.duration);
assert.equal(initial.velocity.y,0);
assert.ok(Math.abs(terminal.velocity.y+arc.descentMps)<1e-10);
assert.ok(distance(initial.position,arc.a)<1e-10&&distance(terminal.position,arc.b)<1e-10);
for(const leg of plan.segments){
  for(let i=0;i<=30;i++){
    const u=i/30,t=leg.prefixS+leg.duration*u;
    const lerp=k=>leg.a[k]+(leg.b[k]-leg.a[k])*u;
    const q=arcSample(arc,t);
    assert.ok(distance(q.position,{x:lerp('x'),y:lerp('y'),z:lerp('z')})<plan.curveErrorM+1e-10);
    assert.ok(Math.hypot(q.velocity.x,q.velocity.z)<=8);
    assert.ok(Math.hypot(q.acceleration.x,q.acceleration.z)<=4.10001);
    if(t>arc.lead+.001&&t<arc.duration-.001){
      const left=arcSample(arc,t-.0001),right=arcSample(arc,t+.0001);
      for(const k of ['x','z']){
        assert.ok(Math.abs(q.horizontalJerk[k]-(right.acceleration[k]-left.acceleration[k])/.0002)<2e-6);
      }
    }
  }
}
const snapshot=sim.exportState();
const pair=studyRoute({snapshot,destination:goal,settings});
const r=pair.runs.flight.report;
assert.equal(r.steps,567);assert.ok(r.completed&&r.contacts===4&&r.remainingKg>20&&r.externalKg===0&&r.errorM<.015);
assert.equal(pair.runs.staged.report.reason,'low-lift');
const csv=airCsv(pair).trim().split('\r\n');
assert.ok(csv.every(s=>s.split(',').length===16));
assert.deepEqual(sim.exportState(),snapshot);
const contrast=studyRoute({snapshot,destination:goal,settings,study:'valve'});
assert.ok(contrast.runs.lead.report.peakTrackM<contrast.runs.baseline.report.peakTrackM);
assert.deepEqual(contrast.runs.lead.report,r);
const failure=studyRoute({snapshot,destination:{...goal,z:-330},settings}).runs.flight.report;
assert.equal(failure.reason,'low-lift');assert.ok(failure.tankKg>90&&failure.remainingKg<.00001);
assert.ok(failure.contacts===0&&failure.pressureBar===50);
// A changed pressure, payload, wind, queue or body invalidates an earlier plan
// before the live recorder or car is touched.
const session=createFlightSession({getSim:()=>sim,getPaused:()=>true,getSessionMode:()=>'live',
  getContext:()=>'city',getRecording:()=>({}),onStart(){assert.fail('Opened a stale preview');}});
sim.setWind({speedMps:3,directionDeg:30,gustMps:0,gustPeriodS:5});
assert.throws(()=>session.open(pair,'stale'),/stale/);
assert.equal(session.active,null);
console.log('Short hop with finite dry air, arc enclosure, metered touchdown, cutoff and state guards passed.');
