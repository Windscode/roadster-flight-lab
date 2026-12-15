import assert from 'node:assert/strict';
import {brakeCurve,brakeSpec,wingCase,tankCase,trimCase} from '../dist/manual-bench.js';
import {runExperiment} from '../dist/experiment-worker.js';
import {DEFAULT_PARAMS} from '../dist/physics.js';
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b}`);
const dry=brakeCurve(runExperiment(brakeSpec(100,.7,'dry')));
const wet=brakeCurve(runExperiment(brakeSpec(100,.7,'wet')));
const full=brakeCurve(runExperiment(brakeSpec(100,1,'dry')));
for(const r of [dry,wet,full]){
  const {speed,mu,idealM,curve,stop}=r;
  near(curve[0].x,0);near(speed,curve[0].speed);
  near(idealM,(speed/3.6)**2/(2*mu*DEFAULT_PARAMS.gravity));
  assert.ok(stop.distanceM>0&&Math.abs(stop.distanceM-idealM)<5);
  assert.ok(curve.at(-1).x>stop.timeSeconds&&curve.at(-1).speed<.36);
  assert.ok(curve.every((p,k)=>!k||p.x>curve[k-1].x));
}
assert.ok(wet.stop.distanceM>1.7*dry.stop.distanceM);
assert.ok(full.stop.recoveredWh<dry.stop.recoveredWh);
const wing=wingCase(90,1),reverse=wingCase(-90,1),fast=wingCase(180,1);
near(wing.load.downforceN,fast.load.downforceN/4);
near(wing.load.forceBody.z,-reverse.load.forceBody.z);
near(reverse.load.downforceN,0);
assert.ok(wing.load.relativePowerW<0&&wing.pitchNm<0&&wing.pose.applicationPoint.y<wing.pose.position.y);
near(wingCase(260,0).pitchNm,0);
for(const pressure of [100,350,600])for(const litres of [200,600,1800]){
  for(const gas of ['ideal50','heos']){
    const r=tankCase(pressure,litres,gas);
    near(r.points.at(-1).pressureBar,50);
    near(r.points[0].pressureBar,pressure);
    near(r.points.at(-1).x+r.left,r.full);
    assert.ok(r.hoverS>0&&r.points.every((p,i)=>p.ve>0&&(!i||p.pressureBar<r.points[i-1].pressureBar)));
    if(gas==='ideal50')near((r.left/r.full)**1.4,50/pressure);
  }
}
assert.ok(tankCase(600,600,'heos').hoverS<tankCase(600,600,'ideal50').hoverS);
for(const name of ['compact','sprint','stock'])for(const scale of [0,.5,1])for(const angle of [-10,0,6,10]){
  const {trim,lift,balancedRatio,side}=trimCase(name,scale,angle);
  assert.equal(lift.length,4);
  assert.ok(lift.every(l=>l.forceN>=0&&l.forceN<=l.maximumN+1e-7));
  assert.equal(balancedRatio>=1,trim.staticFeasible);
  if(trim.staticFeasible){
    near(trim.forceResidualN,0,1e-4);near(trim.torqueResidualNm,0,1e-4);
  }
  if(name==='compact'&&angle===6&&scale===.5)assert.ok(side>200);
}
assert.equal(trimCase('compact',0,6).trim.staticFeasible,false);
assert.equal(trimCase('stock',0,6).trim.staticFeasible,true);
console.log(JSON.stringify({braking:[dry.stop.distanceM,wet.stop.distanceM],wingNm:wing.pitchNm}));
