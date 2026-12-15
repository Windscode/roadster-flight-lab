import assert from 'node:assert/strict';
import {FrameProject,presetFor,indicatedAngles,directionFromAngles} from '../dist/frame-project.js';
import {programForm} from '../dist/frame-panels.js';
import {airframePreset,analyzeAirframe} from '../dist/airframe-lab.js';
import {
  FRAME_HZ,FrameTrial,defaultProgram,runTrial,recomputeFrame,programDifferences,frameCsv,sampleIndex
} from '../dist/frame-protocol.js';

const clone=structuredClone;
const p=new FrameProject(),balanced=clone(p.current);
assert.equal(presetFor(balanced.design),'balanced');
p.select('load-1');p.begin();
for(let i=1;i<=50;i++)p.setField('mount-x',-1.55+i/50);
p.end();
assert.equal(p.undoStack.length,1);
assert.ok(Math.abs(p.part.position.x+.55)<1e-10);
p.begin();p.setField('payload-kg',430);p.end(true);
assert.equal(p.part.massKg,260);
p.undo();assert.deepEqual(p.current.design,balanced.design);
p.undo(true);p.add('payload','x');
assert.ok(Math.abs(p.part.position.x-.55)<1e-10);p.remove();
assert.equal(p.current.design.payloads.length,2);
p.select('lift-FR');p.begin();
p.setField('azimuth',53);p.setField('elevation',62);p.end();
for(const k of ['x','y','z'])assert.equal(p.part.direction[k],directionFromAngles(62,53)[k]);
assert.ok(Math.abs(indicatedAngles(p.part.direction).azimuth-53)<1e-12);
p.add('lift','z');
assert.ok(p.part.position.z<0&&p.part.direction.z<0);
p.begin();p.setField('failed',p.part.id);p.setField('loss-time',2.22);p.end();
assert.equal(p.current.program.loss.atStep,266);
p.begin();p.setField('duration',1);p.end();
assert.equal(p.current.program.loss.atStep,119);
p.preset('hex');assert.equal(p.current.program.loss,null);
const prior=clone(p.current);
assert.throws(()=>p.perform(s=>s.design.nozzles[0].direction.y=NaN));
assert.deepEqual(p.current,prior);

const result=runTrial(balanced);
assert.equal(result.summary.steps,6*FRAME_HZ);
assert.equal(result.summary.onboardKg,0);
assert.ok(result.summary.externalKg>100&&result.summary.finalPositionErrorM<1e-4);
const changed=clone(result);changed.samples[1].nozzles[0].forceN+=.01;
const divergence=recomputeFrame(changed).verdict;
assert.equal(divergence.status,'diverged');
assert.equal(divergence.firstDifference,'samples.1.nozzles.0.forceN');
changed.modelBuildId='an-older-protocol';
assert.equal(recomputeFrame(changed).verdict.status,'different-model');
changed.samples.pop();assert.throws(()=>recomputeFrame(changed));
const offGrid=runTrial(balanced,209);
assert.equal(offGrid.samples.at(-1).step,209);
assert.equal(offGrid.reason,'stopped');
assert.equal(sampleIndex(offGrid,207),offGrid.samples.length-1);
assert.equal(recomputeFrame(JSON.parse(JSON.stringify(offGrid))).verdict.status,'matched');
for(const name of ['balanced','offset','overload','hex']){
  const design=airframePreset(name),program=defaultProgram();
  for(const failed of [false,true]){
    if(failed)program.loss={id:design.nozzles[0].id,scale:0,atStep:240};
    const r=runTrial({design,program});
    const restored=recomputeFrame(JSON.parse(JSON.stringify(r)));
    assert.equal(restored.verdict.status,'matched');
    assert.equal(r.samples[40].nozzles[0].health,1);
    assert.equal(r.samples[41].nozzles[0].health,failed?0:1);
    assert.equal(r.samples.length,121);
    const csv=frameCsv(r).trim().split('\r\n');
    assert.equal(csv.length,122);
    const width=csv[0].split(',').length;
    for(const line of csv){
      assert.ok(!/undefined|NaN|Infinity|,,/.test(line));
      assert.equal(line.split(',').length,width);
    }
    assert.equal(programDifferences(r,result).length,failed?1:0);
    console.log(name,failed?'loss':'nominal',r.samples.at(-1).status,r.summary.finalPositionErrorM,'m');
  }
}
const load=clone(balanced);
load.program.control='direct';load.design.nozzles[0].id='toString';
assert.doesNotMatch(programForm(load.design,load.program),/NaN/);
const direct=new FrameTrial(load);
assert.equal(direct.current.control,'direct');
assert.ok(direct.current.nozzles.every(n=>n.forceN===0));
const dropped=runTrial(load);
assert.equal(dropped.reason,'out-of-range');
assert.ok(dropped.summary.durationS<4);
assert.equal(recomputeFrame(dropped).verdict.status,'matched');
const trim=analyzeAirframe(load.design,{mode:'bench'}).trim;
load.program.valves=Object.fromEntries(direct.current.nozzles.map((n,i)=>[n.id,trim.forcesN[i]/n.maxN]));
const drift=runTrial(load);
assert.ok(drift.samples.at(-1).position.y<-2.6&&drift.samples.at(-1).position.y>-2.7);
assert.deepEqual(programDifferences(drift,dropped),['valves']);
const finite=clone(balanced);
finite.design.gasModel='heos';finite.design.initialPressureBar=100;
finite.program.mode='finite';finite.program.durationS=5;
const blowdown=runTrial(finite);
assert.ok(blowdown.summary.firstPressureLossStep>0);
assert.ok(blowdown.summary.onboardKg>0&&blowdown.summary.externalKg===0);
assert.equal(recomputeFrame(JSON.parse(JSON.stringify(blowdown))).verdict.status,'matched');
assert.deepEqual(programDifferences(blowdown,result),['mode','durationS','initialPressureBar','gasModel']);
const failedNow=new FrameProject(load);
failedNow.perform(({program})=>{program.loss={id:'toString',atStep:0,scale:0};program.valves={};});
assert.ok(failedNow.setTrim());
assert.deepEqual(failedNow.current.program.valves,load.program.valves);
const first=new FrameTrial(failedNow.current);
assert.ok(first.recipe.program.valves.toString>0&&first.recipe.program.valves.toString<1);
assert.equal(first.current.nozzles[0].maxN,0);
assert.equal(first.advance().nozzles[0].forceN,0);
console.log('PASS reversible assembly, 120 Hz fault boundaries, clipped run endpoints, telemetry CSV, direct and feedback records, finite tank and cross-build checks');
