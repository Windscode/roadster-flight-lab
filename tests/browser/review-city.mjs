import assert from 'node:assert/strict';
import {RoadsterSim} from '../../dist/physics.js';
import {ExperimentRecorder} from '../../dist/experiment-records.js';
import {session} from './session.mjs';

function rush(){
  const sim=new RoadsterSim();
  sim.reset('traffic');
  const recorder=new ExperimentRecorder({getSim:()=>sim});
  recorder.start({name:'Traffic A'});
  for(let k=0;k<480;k++){
    if(k===410)sim.reset('free');
    const input={throttle:k<300?.46:0,brake:k>=300?.52:0};
    recorder.beforeStep(input);
    const t=sim.advanceFixed(input,1/120);
    recorder.afterStep(t,t.driverInput,1/120);
  }
  return recorder.finish();
}

await session('review-city',import.meta.url,async({launch,p,state,shot,wait,check,download,packed})=>{
  await launch('?view=review');
  const key=name=>'#review [data-rv="'+name+'"]';
  const ui=name=>p.locator(key(name));
  const pick=(name,value)=>ui(name).selectOption(value);
  const focus=key=>p.locator('#review [data-mode="'+key+'"]').click();
  const ready=()=>p.waitForFunction(()=>{
    const d=document.querySelector('#review');
    return d?.open&&!d.querySelector('.rv-busy')&&d.querySelector('[data-rv=world]')?.width>302;
  },null,{timeout:60000});
  const seek=async k=>ui('seek').evaluate((el,value)=>{
    el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
  },k);
  const pose=async(tick,index=0,sky='day')=>{
    await p.waitForFunction(({tick,index,sky})=>{
      const frame=JSON.parse(document.querySelector('[data-rv=world]').dataset.shot||'null');
      return frame?.tick===tick&&frame.index===index&&frame.sky===sky&&frame.complete;
    },{tick,index,sky},{timeout:42000});
    return JSON.parse(await ui('world').getAttribute('data-shot'));
  };
  const near=(a,b)=>assert.ok(Math.hypot(...a.map((x,i)=>x-b[i]))<1e-6,'Position drift');
  await ready();
  const before=await state();
  await ui('open').click();await focus('A');await seek(210);
  await pick('view','city');
  const chase=await pose(210);
  await seek(50);await pose(50);
  await seek(210);near((await pose(210)).camera,chase.camera);
  assert.ok(chase.camera[1]>chase.target[1]&&chase.target[1]>4);
  await pick('sky','dusk');await pick('rig','orbit');await seek(0);
  const tripod=await pose(0,0,'dusk');
  await pick('rig','pin');await wait(160);await seek(214);
  const high=await pose(214,0,'dusk');
  near(high.camera,tripod.camera);
  await shot('tripod');
  await focus('B');
  near((await pose(214,1,'dusk')).pin,tripod.camera);
  await focus('A');await pose(214,0,'dusk');
  const file=await download(key('photo'));
  assert.equal(file.name,'Roadster-Harbor-A-214.png');
  assert.equal(file.bytes.subarray(1,4).toString(),'PNG');
  const dimensions=await ui('world').evaluate(canvas=>[canvas.width,canvas.height]);
  assert.deepEqual([file.bytes.readUInt32BE(16),file.bytes.readUInt32BE(20)],dimensions);
  assert.ok(file.bytes.length>50000);
  check('Reverse seek, inverted chase, locked comparison tripod and rendered PNG',{chase,high,dimensions,sha256:file.sha256});
  const dismiss=p.locator('[data-export=close]:visible');
  if(await dismiss.count())await dismiss.last().click();
  await ui('reset').click();await pick('sky','auto');await pick('example','brake');
  await ready();await focus('B');
  await seek(0);await pose(360,1);await seek(1);await pose(361,1,'night');
  await seek(437);await pose(797,1,'night');await shot('wet');
  await focus('both');await pick('sky','rain');await pose(797,0,'rain');
  await ui('open').click();await wait(300);await pose(797,0,'rain');await shot('delta');
  check('Surface change applies at next solved step, manual light and overlaid run',{offset:360});
  const record=rush();
  await ui('file').setInputFiles({name:'traffic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(record))});
  await ready();await focus('A');await pick('sky','day');await seek(284);
  const traffic=await pose(284);
  assert.equal(traffic.traffic,18);await shot('fleet');
  await seek(412);assert.equal((await pose(412)).traffic,0);
  await seek(284);near((await pose(284)).camera,traffic.camera);
  await ui('play').click();await wait(450);await ui('play').click();
  assert.ok(Number(await ui('sA').textContent())>284);
  await pick('view','side');await wait(160);
  assert.ok(await ui('forces').isVisible());assert.ok(await ui('photo').isHidden());
  for(const [width,height] of [[390,844],[568,320],[1280,720]]){
    await p.setViewportSize({width,height});
    await pick('view','city');await seek(284);await pose(284);
    assert.ok(await ui('scene').evaluate(el=>el.parentNode.scrollWidth<=el.parentNode.clientWidth+1));
    if(width===390)await shot('portrait');
  }
  await pick('view','plan');await wait(140);
  assert.ok(await ui('plan').isVisible());
  await pick('view','orbit');await wait(300);
  assert.equal(await ui('world').getAttribute('data-shot'),null);
  assert.deepEqual((await state()).position,before.position);
  assert.equal((await state()).simTime,before.simTime);
  await ui('close').click();await wait(300);
  check('18-vehicle playback, reset, reverse, resize, context reuse and live-state isolation',
    {traffic,run:packed('fleet',record)});
});
