import assert from 'node:assert/strict';
import {RoadsterSim,DEFAULT_PARAMS} from '../dist/physics.js';
import {supplyPressureBar,dryAirState,chargedMassKg,isolatedMassKg,feedTemperatureK} from '../dist/tank-state.js';
import {availablePressureFactor,deliverableGasMass} from '../dist/nozzle-supply.js';
import {tankReference} from '../dist/air-reference.js';
import {runExperiment} from '../dist/experiment-worker.js';
import {buildStudyRequests} from '../dist/research-study.js';
import {compareDesigns,STOCK,DESIGNS} from '../dist/design-study.js';
import {executeExperiment,validateExperimentRecord} from '../dist/experiment-records.js';

const close=(x,y,t=1e-8)=>assert.ok(Math.abs(x-y)<t,`${x} vs ${y}, tolerance ${t}`);
const standard={...DEFAULT_PARAMS,supplyMode:'finite',gasModel:'heos'};
for(const initialPressureBar of [100,112.25,204,350,500,531.2,600]){
 const p={...standard,initialPressureBar};
 const charge=chargedMassKg(p),residual=isolatedMassKg(p),check=tankReference(p).reference;
 close(charge,check.initialKg,.0004); close(residual,check.residualKg,.0004);
 close(deliverableGasMass(p,charge,p.initialPressureBar,Infinity),charge-residual);
 assert.equal(deliverableGasMass(p,residual,p.regulatorBar,1),0);
 assert.equal(availablePressureFactor(p,p.regulatorBar),0);
 let last=Infinity;
 for(let n=0;n<=100;n++){
   const m=charge-(charge-residual)*n/100;
   const {temperatureK,pressureBar}=dryAirState(p,m);
   assert.ok(pressureBar<last&&pressureBar>=50&&temperatureK>150&&temperatureK<=293.15);
   const feed=feedTemperatureK(p,pressureBar,temperatureK);
   assert.ok(feed<=temperatureK+.001&&feed>150);
   last=pressureBar;
 }
 close(last,50); close(dryAirState(p,residual).temperatureK,check.endK,.001);
}
close(feedTemperatureK(standard,350,293.15),261.2,.1);
for(const changes of [{initialPressureBar:601},{initialPressureBar:99},{gasTemperatureK:300},{regulatorBar:51},{gasModel:'unknown'}]){
 assert.throws(()=>new RoadsterSim({...standard,...changes}));
}
const a=new RoadsterSim(standard,{world:'windlab'});a.setMode('hover');
for(let i=0;i<100;i++)a.advanceFixed({});
const mid=a.exportState(),b=new RoadsterSim({},{world:'windlab'});
b.importState(mid);
assert.throws(()=>b.setParam('gasModel','adiabatic'));
assert.throws(()=>b.setParam('regulatorBar',40));
for(const key of ['gasMass','gasTemperature','gasInitialMass']){
 const broken=structuredClone(mid); broken.state[key]+=.5;
 assert.throws(()=>b.importState(broken));
}
for(let i=0;i<550;i++){
 const u=a.advanceFixed({}),v=b.advanceFixed({});
 assert.equal(u.fault,null); assert.equal(u.pressureBar,v.pressureBar);assert.deepEqual(u.position,v.position);
 assert.ok(u.pressureBar>=50&&u.usableGasKg>=0&&u.gasMass>=u.trappedGasKg-1e-9);
}
const stopped=a.telemetry();
assert.equal(stopped.pressureBar,50);close(stopped.usableGasKg,0);
close(stopped.gasMass,isolatedMassKg(standard));
close(stopped.initialGasMass-stopped.gasMass,stopped.onboardGasConsumedKg);
assert.equal(stopped.thrustN,0);
assert.equal(stopped.thrustMargin,0);
a.setSupplyMode('bench');
assert.equal(supplyPressureBar(a.params,a.gasMass,a.gasTemperature),350);
a.refillGas();close(a.gasMass,chargedMassKg(standard));

const pair=buildStudyRequests({kind:'hover',params:{supplyMode:'finite'}},{mode:'pair',pairKey:'dryAir'});
const [ideal,real]=pair.map(entry=>runExperiment(entry.request));
assert.equal(ideal.metrics.isolatedAtSeconds,null);
assert.ok(ideal.metrics.lossOfSupportSeconds>real.metrics.lossOfSupportSeconds);
assert.ok(real.metrics.gasUsedKg>136&&real.metrics.gasUsedKg<137);
assert.equal(real.metrics.gasAboveIsolationKg,0);
close(real.metrics.isolatedAtSeconds,real.metrics.lossOfSupportSeconds);
close(real.metrics.initialHoverEstimateSeconds,real.metrics.lossOfSupportSeconds,.02);
close(real.metrics.massBalanceErrorKg,0);
assert.ok(real.events.some(e=>e.type==='regulator_isolation'));
const archive=compareDesigns(STOCK,DESIGNS.endurance,{gasModel:'heos'});
assert.equal(archive.designStudy.conditions.gasModel,'heos');
const [stock,range]=archive.designStudy.cases;
assert.ok(stock.metrics.touchS>3&&stock.metrics.touchS<5);
assert.equal(range.metrics.touchS,null);
for(const r of archive.records){
 validateExperimentRecord(r);
 const replay=await executeExperiment(r,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
 assert.equal(replay.reproduction.status,'matched');assert.deepEqual(replay.summary,r.summary);
}
console.log(JSON.stringify({model:'HEOS + isolating regulator',stockHover:real.metrics.initialHoverEstimateSeconds,
 cutoff:real.metrics.isolatedAtSeconds,remainingKg:stopped.gasMass,gasUsedKg:real.metrics.gasUsedKg,
 massClosureKg:real.metrics.massBalanceErrorKg,replayed:archive.records.length}));

import {estimateLandingReserve} from '../dist/landing-reserve.js';
import {finiteProgramRecoveryDecision} from '../dist/finite-program-recovery.js';

// At four metres most of the forecast final mass is trapped in the tank.
// A controller using gross mass would silently keep the program running.
for(const h of [2,4,5]){
  const sim=new RoadsterSim(standard,{world:'windlab'});
  sim.reset('hover');sim.body.position.y=h;sim._contactCount=0;
  const t=sim.telemetry(),original=sim.exportState();
  const clearance=sim.getClearanceEstimate({includeQuickRoll:false,maxDistance:120,directions:['down']});
  const estimate=estimateLandingReserve(t,sim.params,clearance);
  const l=estimate.landing;
  close(l.trappedGasKg,t.trappedGasKg);
  close(l.gasRemainingKg+l.gasRequiredKg,t.gasMass);
  close(l.usableGasRemainingKg+l.gasRequiredKg,t.usableGasKg);
  const recovery=finiteProgramRecoveryDecision(sim,t);
  if(h===2)assert.equal(recovery,null);
  if(h===4){
    assert.equal(recovery.reason,'predicted-remaining-fraction-low');
    assert.ok(l.gasRemainingKg/t.gasMass>.25&&l.usableGasRemainingKg<1);
    close(recovery.predictedRemainingFraction,l.usableGasRemainingKg/t.usableGasKg);
  }
  if(h===5)assert.equal(recovery.reason,'current-landing-estimate-insufficient');
  assert.deepEqual(sim.exportState(),original);
  const support=estimateLandingReserve({...t,contactCount:4},sim.params,clearance);
  close(support.landing.usableGasRemainingKg,t.usableGasKg);
  sim.setSupplyMode('bench');
  const bench=estimateLandingReserve(sim.telemetry(),sim.params,clearance);
  assert.equal(bench.landing.usableGasRemainingKg,null);
  assert.equal(bench.landing.trappedGasKg,null);
}

// Separate the equation of state from two other changes (heat from the
// wall and derating vs isolation). This pair holds both boundaries fixed.
{
const matched=buildStudyRequests({kind:'hover',params:{supplyMode:'finite'}},{mode:'pair',pairKey:'dryAirMatched'});
const [insulated,heos]=matched.map(job=>runExperiment(job.request));
const pp=insulated.appliedParams;
assert.equal(pp.gasModel,'ideal50');assert.equal(heos.appliedParams.gasModel,'heos');
assert.deepEqual({...heos.appliedParams,gasModel:pp.gasModel},pp);
close(insulated.metrics.gasUsedKg,tankReference(pp).ideal.releasedKg);
close(heos.metrics.gasUsedKg,tankReference(pp).reference.releasedKg,.0004);
close(insulated.metrics.massBalanceErrorKg,0);
close(insulated.metrics.gasAboveIsolationKg,0);
close(insulated.metrics.lossOfSupportSeconds,insulated.metrics.initialHoverEstimateSeconds,.02);
assert.ok(heos.metrics.lossOfSupportSeconds<insulated.metrics.lossOfSupportSeconds);
assert.ok(insulated.metrics.lossOfSupportSeconds<ideal.metrics.lossOfSupportSeconds);
for(const pressure of [100,101.2,250,350,449,600]){
 const p={...pp,initialPressureBar:pressure};
 const ref=tankReference(p).ideal;
 const M=chargedMassKg(p),R=isolatedMassKg(p);
 close(M,ref.initialKg);close(R,ref.residualKg);
 const end=dryAirState(p,R);
 close(end.temperatureK,ref.endK);close(end.pressureBar,p.regulatorBar);
 close(deliverableGasMass(p,M,pressure,2*M),M-R);
 assert.equal(availablePressureFactor(p,end.pressureBar),0);
 assert.equal(availablePressureFactor({...p,supplyMode:'bench'},pressure),1);
 for(let i=0;i<=50;i++){
   const m=R+(M-R)*i/50;
   const {temperatureK:T,pressureBar:P}=dryAirState(p,m);
   close(P*100*p.tankLitres,m*287.05*T,1e-6);
   close(P/p.initialPressureBar,(m/M)**p.gasGamma);
   close(feedTemperatureK(p,P,T),T);
 }
}
const idealRig=new RoadsterSim(pp);
idealRig.reset('free');
for(let i=0;i<40;i++)idealRig.advanceFixed({lift:1},1/120);
const mid=idealRig.exportState(),fresh=new RoadsterSim(pp,{world:mid.worldType});
fresh.importState(mid);
assert.deepEqual(fresh.exportState(),mid);
const altered=structuredClone(mid);altered.state.gasTemperature+=.01;
assert.throws(()=>fresh.importState(altered));
assert.throws(()=>fresh.setParam('gasModel','heos'));
assert.deepEqual(fresh.exportState(),mid);
console.log(JSON.stringify({isolationBar:50,insulatedIdealS:insulated.metrics.lossOfSupportSeconds,
  insulatedHEOSS:heos.metrics.lossOfSupportSeconds,wallAndDeratingS:ideal.metrics.lossOfSupportSeconds}));
}
