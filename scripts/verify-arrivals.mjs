// A/B measurement against the development snapshot. Exact trajectory
// equality is diagnostic only, since math libraries can differ across hosts.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {RangeTrial} from '../dist/range-flight.js';
import {TEST_PLANS} from '../dist/range-program.js';
import {airframePreset} from '../dist/airframe-lab.js';
const source='qa/fixtures/arrival-baseline.json';
const fixture=JSON.parse(readFileSync(source,'utf8'));
const rows=[];
let sameTrajectory=0,total=0,residualM=0;
for(const {article,pressure,program,patch,runs:before} of fixture.rows){
  const design={...airframePreset(article),initialPressureBar:pressure};
  const plan={...TEST_PLANS[program],...patch};
  const runs=[];
  for(const ref of before){
    const {slices}=ref;
    const t=new RangeTrial(design,plan,{slices});t.start();
    const hash=createHash('sha256');
    while(t.active){
      const {position,quaternion,velocity,pressureBar,gear}=t.step();
      for(const hit of gear.impacts)residualM=Math.max(residualM,Math.abs(hit.residualM));
      hash.update(JSON.stringify([position,quaternion,velocity,pressureBar,gear.totals]));
    }
    const r=t.result(),trajectory=hash.digest('hex');
    if(ref.trajectory===trajectory)sameTrajectory++;
    total++;
    runs.push({slices,reason:r.reason,trajectory,verticalMps:r.impact.verticalMps,slipMps:r.impact.slipMps,
      tiltDeg:r.impact.tiltDeg,contactS:r.contact?.touchTimeS,firstMps:r.contact?.verticalMps,peakStrokeM:r.peakStrokeM});
  }
  rows.push({article,pressure,program,patch,runs});
}
function summary(set){
  const delta=key=>Math.max(...set.map(({runs})=>Math.abs(runs[0][key]-runs.at(-1)[key])));
  return {verticalMps:delta('verticalMps'),slipMps:delta('slipMps'),tiltDeg:delta('tiltDeg'),
    disagreement:set.filter(row=>new Set(row.runs.map(r=>r.reason)).size>1).length};
}
const before=summary(fixture.rows),after=summary(rows);
assert.ok(after.verticalMps<.001&&after.slipMps<.0001&&after.tiltDeg<.0001);
assert.equal(after.disagreement,0);
assert.ok(residualM<1e-8);
const report={status:'passed',modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,
  source,prior:fixture.modelBuildId,controlHz:120,contactHz:[960,1920,3840,7680],
  scope:'Absolute differences between 8 and 64 field slices, maxima over all 14 cases. Disagreement counts cases with different outcomes at any resolution. Each trajectory SHA-256 hashes JSON arrays of position, orientation, velocity, pressure and field totals, in order at every 120 Hz step. The finest solution is a reference only.',
  before,after,residualM,sameTrajectory,total,rows};
mkdirSync('qa/release-2.0',{recursive:true});
writeFileSync('qa/release-2.0/arrivals.json',JSON.stringify(report,null,2)+'\n');
console.log({before,after,residualM,sameTrajectory,total});
