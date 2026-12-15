import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {AUXILIARY_POWER_W} from '../dist/energy-model.js';
import {compactExperiment,ExperimentRecorder,EXPERIMENT_LIMITS} from '../dist/experiment-records.js';
import {exampleRecord,buildTape} from '../dist/review-solver.js';
import {traceSegments} from '../dist/review-plots.js';
import {JETS,vehicleFrame,windowMetrics,alignmentCSV,stepAt,at,difference,compareClocks,HZ} from '../dist/review-tape.js';
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
const mark=(t,kind)=>t.events.find(e=>e.kind===kind)?.step;
function verify(r){
  const raw=JSON.stringify(r);
  const tape=buildTape(compactExperiment(r,10));
  assert.equal(JSON.stringify(r),raw);
  assert.equal(tape.verdict.status,'matched');
  assert.equal(tape.steps,r.stepCount);
  assert.equal(tape.c.speed.length,r.stepCount+1);
  near(tape.c.throughput.at(-1),r.summary.gasThroughputKg);
  near(tape.c.net.at(-1),r.summary.energyUsedKWh*1000,1e-6);
  near(tape.c.regen.at(-1),r.summary.energyRecoveredKWh*1000,1e-6);
  assert.equal(at(tape,'flow',0),null);
  let total=0;
  for(let i=1;i<=tape.steps;i++)total+=tape.c.flow[i]/HZ;
  near(total,tape.c.throughput.at(-1),1e-7);
  for(const s of r.samples.slice(0,90)){
    // Off-cadence final samples are captured by finish() after terminal
    // commands. The last integrated tick is intentionally pre-command.
    if(s.step===r.stepCount&&s.step%6!==0&&r.events.some(e=>e.step===s.step&&e.kind==='command'))continue;
    const frame=vehicleFrame(tape,s.step);
    for(const key of ['x','y','z'])near(frame.position[key],s.position[key]);
    for(const key of ['x','y','z','w'])near(frame.quaternion[key],s.quaternion[key]);
    near(frame.wing.deployment,s.wingDeployment);
  }
  return tape;
}
const r=exampleRecord('roll'),p=exampleRecord('pitch');
const flip=[verify(r),verify(p)];
const aligned=compareClocks(flip,'touch');
assert.ok(aligned.offsets[0]<aligned.offsets[1]);
for(const [i,tape] of flip.entries()){
  const k=stepAt(tape,aligned,i,0);
  assert.equal(mark(tape,'touch'),k);
  assert.equal(tape.c.contacts[k-1],0);
  assert.ok(tape.c.contacts[k]>0);
  assert.equal(at(tape,'FRS',k-1),null);
}
assert.equal(stepAt(flip[0],aligned,0,aligned.first),null);
assert.equal(stepAt(flip[1],aligned,1,aligned.first),0);
assert.equal(stepAt(flip[0],aligned,0,aligned.last),flip[0].steps);
assert.equal(stepAt(flip[1],aligned,1,aligned.last),null);
assert.equal(vehicleFrame(flip[0],null),null);
assert.throws(()=>compareClocks(flip,'pins',[-1,0]),/alignment event/);
assert.throws(()=>compareClocks(flip,'impact'),/alignment event/);
const custom=compareClocks(flip,'pins',[340,623]);
assert.equal(stepAt(flip[1],custom,1,-5),618);
assert.equal(difference('yaw',359,1),2);
assert.equal(difference('roll',-179,179),-2);
assert.equal(difference('y',null,4),null);
const samples=windowMetrics(flip,aligned,'y',aligned.first,aligned.last);
let squares=0;
for(let k=aligned.overlap[0];k<=aligned.overlap[1];k++){
  squares+=(flip[0].c.y[k+aligned.offsets[0]]-flip[1].c.y[k+aligned.offsets[1]])**2;
}
assert.equal(samples.n,aligned.overlap[1]-aligned.overlap[0]+1);near(samples.rms,Math.sqrt(squares/samples.n));
const lines=alignmentCSV(flip,aligned,['y','vy','forward'],aligned.first,aligned.last).trim().split('\r\n');
assert.equal(lines.length,aligned.last-aligned.first+2);
assert.deepEqual(lines[1].split(',').slice(2,5),['','0','']);
assert.ok(lines[1].endsWith(','));
assert.equal(lines.at(-1).split(',')[3],'');
assert.ok(lines.every(s=>!s.includes('NaN')&&!s.includes('undefined')));
const atZero=lines[1-aligned.first].split(',');
assert.equal(+atZero[0],0);assert.equal(+atZero[3],aligned.offsets[1]);near(+atZero[6],+atZero[5]-atZero[4]);
assert.throws(()=>alignmentCSV(flip,aligned,['=bad'],0,2));
assert.throws(()=>alignmentCSV(flip,aligned,['y'],0,Infinity));
const road=[verify(exampleRecord('dry')),verify(exampleRecord('wet'))];
const brakes=compareClocks(road,'brake');
assert.deepEqual(brakes.offsets,[360,360]);
for(const key of ['x','z','y','speed','yaw','pressure','FRW','FRS','FLW','RRS','RLS','net']){
  assert.deepEqual(road[0].c[key].slice(0,361),road[1].c[key].slice(0,361));
}
const distances=road.map(t=>t.c.distance[mark(t,'stop')]-t.c.distance[mark(t,'brake')]);
assert.ok(distances[1]>1.8*distances[0]);
// With a released accelerator, fan off and no powered actuation, the
// only difference between gross recovery and battery gain is auxiliary work.
for(const t of road){
  const a=mark(t,'brake'),b=mark(t,'stop');
  const delta=key=>t.c[key][b]-t.c[key][a];
  assert.ok(delta('heat')>delta('regen')&&delta('regen')>0&&delta('net')<0);
  near(delta('regen')+delta('net'),AUXILIARY_POWER_W*(b-a)/HZ/3600,1e-6);
}
assert.equal(road[1].c.brake[361],100);
const fake={steps:50000,c:{roll:new Float32Array(50001)},breaks:new Uint8Array(50001)};
fake.c.roll[116]=73;fake.c.roll[117]=-32;
fake.c.roll[337]=NaN;fake.c.roll[9304]=178;fake.c.roll[9305]=-179;fake.breaks[41002]=1;
const path=traceSegments(fake,'roll',0,50000,180);
assert.ok(path.length<800);
for(const k of [116,117,9304,9305])assert.ok(path.some(([s])=>s===k));
for(const k of [338,9305,41002])assert.ok(path.some(([s,,move])=>s===k&&move));
console.log('Matched 120 Hz mechanisms, equal speed braking, event alignment, paired RMS and sparse plots',{touch:aligned.offsets,distances});
function recordRun({scenario='traffic',steps=125,callback,terminal}={}){
  const sim=new RoadsterSim();
  sim.reset(scenario);
  let saved;
  const rec=new ExperimentRecorder({getSim:()=>sim,onFinish:r=>saved=r});
  rec.start();
  for(let i=0;i<steps;i++){
    const input=callback?.(i,sim)??{};
    rec.beforeStep(input);const t=sim.advanceFixed(input,1/HZ);rec.afterStep(t,t.driverInput);
  }
  terminal?.(sim);
  if(rec.active)rec.finish();
  return saved;
}
// Integrate the actual, time-weighted nozzle samples at each contact
// boundary. Test the production playback and exported rows against those
// samples, independently of the extra measurements in t.integration.
{
  const sim=new RoadsterSim();sim.reset('free');
  sim.body.velocity.y=-7;sim.body.position.y=.78;
  const recorder=new ExperimentRecorder({getSim:()=>sim});recorder.start();
  let slices=[];
  const integrate=sim._advanceContactSlice;
  sim._advanceContactSlice=function(dt,...args){
    integrate.call(this,dt,...args);
    slices.push({dt,jets:Object.fromEntries(this._nozzles.map(n=>[n.id,
      {force:n.force,command:n.command,end:n.valveEndN}]))});
  };
  const rows=[];
  for(let i=0;i<20;i++){
    slices=[];
    const input={frontJets:i%2?0:.9,rearJets:.83};
    recorder.beforeStep(input);
    const t=sim.advanceFixed(input,1/HZ);
    recorder.afterStep(t,t.driverInput);
    rows.push(slices);
  }
  // Remove the observer before strict continuation-state capture.
  delete sim._advanceContactSlice;
  const tape=buildTape(recorder.finish());
  assert.equal(tape.verdict.status,'matched');
  assert.ok(rows.some(r=>r.length===1)&&rows.some(r=>r.length>=8));
  let largest=0;
  for(const [i,parts] of rows.entries()){
    const k=i+1;
    near(parts.reduce((sum,s)=>sum+s.dt,0),1/HZ,1e-12);
    let total=0;
    for(const [j,id] of JETS.entries()){
      const mean=key=>parts.reduce((sum,s)=>sum+s.jets[id][key]*s.dt,0)*HZ/1000;
      const last=parts.at(-1).jets[id],delivered=mean('force');
      near(tape.c['j'+j][k],delivered,2e-6);
      near(tape.c['cmd_'+id][k],mean('command'),2e-6);
      near(tape.c['valve_'+id][k],last.end/1000,2e-6);
      total+=tape.c['j'+j][k];
    }
    near(total,tape.c.thrust[k],5e-6);
    largest=Math.max(largest,Math.abs(tape.c.thrust[k]-
      Object.values(parts.at(-1).jets).reduce((s,n)=>s+n.force,0)/1000));
  }
  assert.ok(largest>1,'The fixture must distinguish last-slice and whole-step readings');
  const keys=['cmd_lift-FR','j0','valve_lift-FR'];
  const csv=alignmentCSV([tape],compareClocks([tape]),keys,0,tape.steps);
  const [heading,...samples]=csv.trim().split('\r\n').map(row=>row.split(','));
  assert.deepEqual(heading.slice(3),['A_cmd_lift-FR [kN]','A_delivered_lift-FR [kN]','A_valve_lift-FR [kN]']);
  assert.equal(samples[0][3],'');
  for(const [k,row] of samples.entries())if(k)keys.forEach((key,j)=>assert.equal(+row[j+3],tape.c[key][k]));
  console.log('Independent nozzle integration, peak last-slice error in kN',largest);
}
const switchRun=recordRun({callback(i,s){
  if(i===48)s.reset('free');
  if(i===63)s.setMode('hover');
  return i<48?{throttle:1}:{};
},terminal:s=>s.reset('free')});
const switchTape=verify(switchRun);
assert.equal(switchTape.c.hasTraffic[48],1);assert.equal(switchTape.c.hasTraffic[49],0);
assert.equal(switchTape.traffic.models.length,18);
assert.equal(switchTape.breaks[49],1);
assert.equal(switchTape.c.x[49],0);
assert.ok(Math.abs(switchTape.c.x[48])>100&&switchTape.c.distance[49]<2);
assert.notEqual(switchTape.c.y.at(-1),switchRun.summary.finalPosition.y);
near(switchRun.samples.at(-1).position.y,switchRun.summary.finalPosition.y);
assert.equal(switchTape.commands.at(-1).step,switchTape.steps);
const corrupt=structuredClone(r);corrupt.samples[1].position.y+=1;
const failed=buildTape(corrupt);
assert.equal(failed.verdict.status,'diverged');near(failed.c.y[6],flip[0].c.y[6]);
const older=structuredClone(r);
for(const row of [older,older.initialSnapshot,older.finalSnapshot])row.identity.modelBuildId='a'.repeat(64);
assert.throws(()=>buildTape(older));
assert.equal(buildTape(older,{recompute:true}).verdict.status,'not_applicable');
console.log('Matched traffic, reset discontinuity and terminal semantics. Rejected altered reference and implicit migration.');
if(process.argv.includes('--long')){
  const start=performance.now();
  const source=recordRun({scenario:'free',steps:EXPERIMENT_LIMITS.steps,callback(i,sim){
    if(i===186)sim.setMode('hover');
    if(i===EXPERIMENT_LIMITS.steps-1020)sim.startManeuver('land');
  }});
  const collected=performance.now();
  const tape=verify(source),finished=performance.now();
  const bytes=Object.values(tape.c).reduce((a,v)=>a+v.byteLength,0)+tape.normals.byteLength+tape.breaks.byteLength+(tape.seals?.byteLength??0);
  assert.ok(bytes<55*1024**2);
  console.log('600s',{steps:tape.steps,events:tape.events,bytes,recordSeconds:(collected-start)/1e3,replaySeconds:(finished-collected)/1e3});
}
