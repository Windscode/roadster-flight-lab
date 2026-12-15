import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {validateBytes,version} from 'gltf-validator';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';
import {RoadsterSim} from '../../dist/physics.js';
import {ExperimentRecorder} from '../../dist/experiment-records.js';
import {session,root} from './session.mjs';

async function audit(api,file,label){
  const {bytes,sha256}=file;
  const json=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
  assert.ok([...json.buffers,...(json.images||[])].every(e=>!e.uri));
  const scene=json.scenes[json.scene],root=json.nodes[scene.nodes[0]];
  const data=root.extras.motion;
  assert.equal(data.modelBuildId,MODEL_BUILD_ID);
  assert.equal(data.frequencyHz,120);
  assert.equal(data.states,data.last-data.first+1);
  assert.equal(json.animations.length,1);
  const {channels,samplers}=json.animations[0];
  assert.equal(channels.length,data.channels);
  const names=channels.map(c=>json.nodes[c.target.node].extras?.mechanism);
  for(const c of channels){
    const time=json.accessors[samplers[c.sampler].input];
    assert.ok(time.min[0]===0&&Math.abs(time.max[0]-data.durationS)<1e-5);
  }
  const {issues}=await validateBytes(new Uint8Array(bytes),{uri:file.name,maxIssues:2000});
  assert.equal(issues.numErrors,0,JSON.stringify(issues.messages.slice(0,3)));
  assert.equal(issues.numWarnings,0,JSON.stringify(issues.messages.slice(0,3)));
  writeFileSync(api.path(label+'.glb'),bytes);
  api.check(label,{sha256,bytes:bytes.length,states:data.states,channels:channels.length,
    first:data.first,last:data.last,validator:version(),errors:issues.numErrors,warnings:issues.numWarnings});
  return {data,names};
}
function activeAero(){
  const sim=new RoadsterSim();
  sim.reset('free');
  const rec=new ExperimentRecorder({getSim:()=>sim});
  rec.start({name:'Seal and wing'});
  for(let i=0;i<560;i++){
    if(i===30)sim.setSuction(true);
    if(i===290)sim.setSuction(false);
    const input=i<350?{throttle:.76,steer:Math.sin(i/52)*.28}:{brake:1};
    rec.beforeStep(input);
    const t=sim.advanceFixed(input,1/120);
    rec.afterStep(t,t.driverInput,1/120);
  }
  return rec.finish();
}
const key=x=>'#review [data-rv="'+x+'"]';
await session('motion',import.meta.url,async api=>{
  const {p,launch,shot,download,check,packed}=api;
  const button=id=>p.locator(key(id));
  const details=async()=>{
    await button('details').click();
    if(!await button('bake').isVisible())await button('motion').locator('summary').click();
  };
  const save=async label=>{
    const dl=await download(key('bake'));
    // Control must still be clickable when a disabled submit lost focus in a nested modal.
    await p.locator('.rv-drawer [data-export=close]').click();
    return audit(api,dl,label);
  };
  await launch('?view=review');
  await details();
  await shot('drawer');
  const roll=await save('roll');
  assert.deepEqual([roll.data.first,roll.data.last],[0,900]);
  assert.ok(roll.names.includes('body'));
  assert.ok(roll.data.events.some(e=>e.kind==='touch'&&e.step===528));
  await button('take').selectOption('1');
  await button('takeIn').fill('500');await button('takeOut').fill('12');
  assert.ok(await button('bake').isDisabled());
  await button('takeIn').fill('120');await button('takeOut').fill('667');
  await button('travel').uncheck();await button('mesh').selectOption('balanced');
  const pitch=await save('backflip');
  assert.deepEqual([pitch.data.first,pitch.data.last,pitch.data.travel],[120,667,false]);
  assert.ok(pitch.data.events.some(e=>e.kind==='touch'&&e.step===649));
  await button('done').click();
  const record=activeAero();
  await button('file').setInputFiles({name:'drive.json',buffer:Buffer.from(JSON.stringify(record)),mimeType:'application/json'});
  await details();
  await button('mesh').selectOption('ultra');await button('travel').check();
  const motion=await save('braking');
  for(const id of ['wheel-RL','coil-FR','wing','seal','steering','fan-0'])assert.ok(motion.names.includes(id),id);
  assert.equal(motion.data.source.verdict,'matched');
  assert.equal(motion.data.source.id,record.id);
  check('Moving mechanisms from an actual record',{record:packed('braking',record)});
  await p.setViewportSize({width:360,height:780});await shot('narrow');
  assert.ok(await button('drawer').evaluate(d=>d.scrollWidth<=d.clientWidth));
  await button('done').click();
  await p.goto(new URL('flight-range.html?frame=offset&mission=drop',root).href);
  await p.waitForFunction(()=>window.roadsterRange?.inspect().ready,null,{timeout:75000});
  for(const [key,v] of Object.entries({height:.18,pitch:-6,vx:1.2,vz:1.5})){
    await p.fill('#cfg-'+key,String(v));await p.press('#cfg-'+key,'Tab');
  }
  await p.click('#quick');
  await p.waitForFunction(()=>window.roadsterRange.inspect().page==='results');
  await p.click('#export');await shot('field-export');
  const impact=await audit(api,await download('[data-save=motion]'),'strike');
  assert.equal(impact.data.source.reason,'strike');
  assert.equal(impact.data.source.failure.id,'load-2');
  for(const id of ['FL','RL'])for(const label of ['Tread','Coils','Knee pins'])
    assert.ok(impact.names.includes(id+'-'+label),id+' '+label);
});
