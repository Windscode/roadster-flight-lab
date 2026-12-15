import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {airframePreset} from '../dist/airframe-lab.js';
import {TEST_PLANS} from '../dist/range-program.js';
import {RangeTrial,IDLE} from '../dist/range-flight.js';
import {RangeRecording,calculateRange} from '../dist/range-record.js';
import {fromLink,linkFor,benchPreview,fromWorkshop} from '../dist/range-bridge.js';
import {examplePair} from '../dist/range-files.js';
import {releaseCue} from '../dist/range-pilot.js';

for(const recipe of [...examplePair('layout'),{design:airframePreset(),program:{...TEST_PLANS.survey,loss:{id:'lift-FR',step:4921,scale:.1}}}]){
  const link=linkFor('frame-studio.html',recipe);
  const field=fromLink(new URL(link,'https://localhost').hash);
  const studio=benchPreview(field);
  const restored=fromWorkshop(studio,'hop',field);
  assert.deepEqual(restored.program,field.program);
  assert.deepEqual(restored.design,recipe.design);
}
assert.equal(fromLink('#unrelated'),null);
assert.throws(()=>fromLink('#article=%7B%7D'));
assert.throws(()=>fromLink('#article='+' '.repeat(66000)));

const grid=process.argv.includes('--sweep');
const trials=[];
for(const frame of ['balanced','hex'])for(const [axis,distance] of grid?
    [['z',12],['z',6],['x',8],['x',-4]]:[['z',12]])for(const delay of [.1,.2,.3]){
  const design=airframePreset(frame);
  const program={...TEST_PLANS.survey,z:0,[axis]:distance};
  const session=new RangeRecording({design,program}),q=session.trial;
  let release=null,land=null,forecast=null,ready=null;
  while(!session.done){
    if(q.time>=0&&q.steps%6===0){
      const pre=JSON.stringify(q.t),before=structuredClone(q.setpoint);
      const cue=releaseCue(q);
      assert.deepEqual(before,q.setpoint);assert.equal(JSON.stringify(q.t),pre);
      if(cue?.brake&&release===null){release=q.time+delay;forecast=cue.projected;}
      if(release&&cue?.ready&&!land){ready=q.time;land=q.time+.3;}
    }
    const drive=q.time>1.5&&(release===null||q.time<release);
    session.tick({...IDLE,[axis]:drive?Math.sign(distance):0,land:!!land&&q.time>=land});
    assert.ok(q.time<15,'no touchdown after 15 s');
  }
  const record=session.pack();
  const {reason,targetOffsetM,farthestFootM}=record.summary;
  assert.equal(reason,'landed');
  if(frame==='hex'&&delay===.2)assert.equal(calculateRange(null,record).verdict,'matched');
  trials.push({frame,axis,distance,delay,release,forecast,ready,land,reason,targetOffsetM,farthestFootM});
}

const q=new RangeTrial(airframePreset(),TEST_PLANS.survey);
q.start();
while(q.time<8)q.step({...IDLE,z:q.time>.7&&q.time<3.6?1:0});
const z=q.t.position.z;
assert.ok(Math.abs(q.t.velocity.z)<.1);
while(q.time<11)q.step();
assert.ok(Math.abs(q.t.position.z-z)<.07,'coast to rest, avoid chasing the key-release point');
const limit=new RangeTrial(airframePreset(),{...TEST_PLANS.survey,mode:'finite'});
limit.start();
while(limit.time<.7)limit.step();
assert.ok(limit.lift);
assert.equal(releaseCue(limit).projected,null);
if(grid){
  mkdirSync('qa/release-2.0',{recursive:true});
  writeFileSync('qa/release-2.0/range-pilot.json',JSON.stringify({modelBuildId:MODEL_BUILD_ID,modelVersion:MODEL_VERSION,
    scope:'Pilot assist, symmetric presets, external gas, calm air, truth feedback, 20 Hz cue checks. Step a single axis after t=1.5 s, release after the listed delay and request landing 300 ms after a ready cue. First projected stop uses a nominal 200 ms delay. Not human test data.',
    status:'passed',trials},null,2)+'\n');
}
console.log('PASS flight range pilot, release and land',trials.length,'max offset',Math.max(...trials.map(t=>t.targetOffsetM)));
