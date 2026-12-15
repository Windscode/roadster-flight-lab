import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';
import {validateExperimentRecord} from '../../dist/experiment-records.js';

const key=name=>`#review [data-rv="${name}"]`;
const field=(p,name)=>p.locator(key(name));
const read=(p,name)=>field(p,name).innerText();
async function ready(p){
  await p.waitForFunction(()=>{
    const r=document.querySelector('#review');
    return r?.open&&!r.querySelector('.rv-busy')&&r.querySelector('[data-rv=flag0]')?.textContent;
  },null,{timeout:45000});
  await p.waitForFunction(()=>{
    const view=document.querySelector('#review [data-rv=view]');
    const canvas=document.querySelector('#review [data-rv='+(view?.value==='plan'?'plan':'world')+']');
    return canvas&&canvas.width>0&&canvas.width!==300;
  });
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function closeDownload(p){
  const close=p.locator('[data-export=close]:visible');
  if(await close.count())await close.last().click();
}
async function screens(p,check){
  const original=p.viewportSize();
  for(const [width,height] of [[320,640],[390,844],[568,320],[760,600],[900,660],[1280,720],[1440,900]]){
    await p.setViewportSize({width,height});await pause(95);
    const issues=await p.evaluate(()=>{
      const defects=[],root=document.querySelector('#review');
      if(root.scrollWidth>innerWidth+1)defects.push('dialog overflow');
      if(innerWidth>880&&innerHeight>=650&&root.scrollHeight>innerHeight+1)defects.push('vertical overflow');
      for(const el of root.querySelectorAll('button,.rv-dials,.rv-head,.rv-values,.rv-zero,.rv-toolbar,.rv-stage,.rv-time,.rv-content,.rv-plot,.rv-source,.rv-foot,.rv-nav')){
        if(!el.clientWidth)continue;
        if(el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+4)defects.push(el.dataset.rv||el.className);
      }
      return defects;
    });
    assert.deepEqual(issues,[],width+'×'+height+' '+issues);
  }
  await p.setViewportSize(original);
  check('Controls and traces fit across seven viewport sizes');
}
await session('review',import.meta.url,async({p,wait,state,launch,check,shot,packed,download})=>{
  await launch('?view=review');
  await ready(p);
  const hit=name=>field(p,name).click(),val=name=>field(p,name).inputValue(),sel=(name,value)=>field(p,name).selectOption(value);
  const readout=name=>read(p,name);
  assert.equal(await val('view'),'orbit');
  assert.equal(await readout('flag0'),'复算一致');assert.equal(await readout('flag1'),'复算一致');
  await shot('roll-pitch');
  await hit('play');await wait(480);await hit('play');
  assert.ok(+(await readout('sA'))>264);
  await sel('align','touch');
  await p.waitForFunction(()=>document.querySelector('[data-rv=time]').textContent==='0.000 s');
  const a=+(await readout('sA')),b=+(await readout('sB'));
  assert.ok(a>400&&b>a);
  await hit('next');await wait(100);assert.equal(+(await readout('sB')),b+1);
  await p.keyboard.press('ArrowLeft');await wait(100);assert.equal(+(await readout('sA')),a);
  await hit('pin');await sel('markA','81');await field(p,'tickB').fill(String(b));
  await hit('apply');await wait(120);
  assert.equal(await readout('sA'),'81');assert.equal(+await readout('sB'),b);
  assert.equal(await val('align'),'pins');
  await hit('start');await wait(120);assert.equal(await readout('sA'),'—');
  await hit('end');await wait(120);assert.equal(await readout('sB'),'—');
  await sel('align','touch');await sel('view','side');
  await hit('zoomIn');await wait(120);await shot('touch');
  const csv=await download(key('csv')),lines=csv.bytes.toString().trim().split(/\r?\n/);
  assert.match(lines[0],/alignedSeconds,A_step,B_step,A_y \[m\]/);
  assert.ok(lines.length>300&&lines.length<800);
  const zero=lines.find(row=>row.startsWith('0,0,')).split(',');
  assert.deepEqual(zero.slice(2,4),[String(a),String(b)]);
  await closeDownload(p);
  check('Aligned touchdown and independent ticks. Missing intervals stay blank',{touch:[a,b],csvRows:lines.length-1,sha256:csv.sha256});
  const preset=await val('bundle');
  for(const [i,k] of ['cmd_lift-FR','j0','valve_lift-FR'].entries())await sel('key'+i,k);
  const nozzleExport=await download(key('csv'));
  const [names,...ticks]=nozzleExport.bytes.toString().trim().split(/\r?\n/).map(s=>s.split(','));
  assert.deepEqual([names[4],names[7],names[10]],
    ['A_cmd_lift-FR [kN]','A_delivered_lift-FR [kN]','A_valve_lift-FR [kN]']);
  const touchdown=ticks.find(row=>row[0]==='0');
  assert.ok(touchdown.slice(4).every(x=>x!==''&&Number.isFinite(+x)));
  for(const j of [4,7,10])assert.ok(Math.abs(touchdown[j+1]-touchdown[j]-touchdown[j+2])<1e-7);
  await closeDownload(p);
  await sel('bundle',preset);
  check('Independent jet command, mean force and terminal valve in the user CSV',
    {channels:names.slice(4),values:touchdown.slice(4).map(Number),sha256:nozzleExport.sha256});
  await sel('example','brake');await ready(p);await sel('view','orbit');
  assert.equal(await val('align'),'brake');
  await shot('brake');
  await hit('details');
  const analyzed=await download(key('json')),report=JSON.parse(analyzed.bytes.toString());
  assert.equal(report.currentBuild,MODEL_BUILD_ID);
  assert.deepEqual(report.clock.offsets,[360,360]);
  assert.equal(report.statistics[2].key,'distance');
  assert.ok(report.statistics[2].maxDelta>25);
  assert.ok(await p.isVisible('#review .rv-drawer [data-export=close]'));
  await closeDownload(p);
  const source=await download(key('saveB')),record=JSON.parse(source.bytes.toString());
  validateExperimentRecord(record);await closeDownload(p);
  check('Brake source and measured paired range',{sources:report.sources.map(s=>[s.name,s.steps]),distanceDelta:report.statistics[2].maxDelta,archive:packed('review-study',report)});
  await p.locator('#review [data-seek]').first().click();
  await closeDownload(p);
  await wait(150);assert.equal(+(await val('seek')),report.statistics[0].maxStep);
  const openFile=async r=>field(p,'file').setInputFiles({name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(r))});
  const tamper=structuredClone(record);
  tamper.samples[3].position.x+=1;tamper.name='<img src="./bad" onerror=alert(1)>';
  await openFile(tamper);await ready(p);
  assert.equal(await readout('flag0'),'有偏差');
  await hit('details');assert.equal(await p.locator('#review [data-rv=report] img').count(),0);await hit('done');
  const old=structuredClone(record);
  for(const row of [old,old.initialSnapshot,old.finalSnapshot])row.identity.modelBuildId='f'.repeat(64);
  await openFile(old);await field(p,'recompute').waitFor();await hit('recompute');await ready(p);
  assert.equal(await readout('flag0'),'按现版重算');
  await openFile({bad:true});await p.waitForFunction(()=>!document.querySelector('#review .rv-busy'));
  assert.ok(await field(p,'message').isVisible());
  check('Tampered reference detected, imported text escaped, older builds need explicit recomputation');
  await sel('example','wind');await ready(p);await sel('view','top');
  await wait(180);await shot('gust');await hit('open');await hit('open');
  await screens(p,check);
  await hit('close');await wait(220);
  assert.equal((await state()).research.experiment.recordCount,0);
  await launch('?view=lab');
  const tab=id=>p.click('[data-rc-tab="'+id+'"]');
  const act=id=>p.click('[data-ex-action="'+id+'"]');
  await tab('experiments');await act('record');
  await p.waitForFunction(()=>roadsterLab.getState().research.experiment.stepCount>=168);
  await act('stop-record');
  await p.click('.research-console [data-open-review]');
  await ready(p);
  const before=await state();
  await hit('play');await wait(500);await hit('play');await wait(250);
  const after=await state();
  assert.equal(await readout('flag0'),'复算一致');
  assert.equal(before.simTime,after.simTime);assert.deepEqual(before.position,after.position);
  await shot('live');await p.keyboard.press('Escape');await p.waitForSelector('#review:not([open])',{state:'attached'});
  const restored=await state();
  assert.equal(restored.research.experiment.recordCount,1);
  check('Live wind lab resumes after isolated review',{time:after.simTime,entries:restored.research.experiment.recordCount});
});
for(const webgl of [true,false])await session(webgl?'review-touch':'review-plan',import.meta.url,async({p,launch,check,shot,wait})=>{
  await launch('?view=review');await ready(p);
  const view=field(p,'view');
  assert.equal(await view.inputValue(),webgl?'orbit':'plan');
  await shot('start');await field(p,'pin').tap();await shot('pins');
  await field(p,'apply').tap();await field(p,'play').tap();await wait(360);await field(p,'play').tap();
  assert.ok(+await read(p,'sA')>264);
  if(webgl)await view.selectOption('plan');
  await shot('plan');await field(p,'bundle').selectOption('gas');
  await field(p,'plot1').tap();await wait(120);await shot('signals');
  await screens(p,check);
  await field(p,'close').tap();
  check('Touch controls, plan projection and keyboard-free alignment',{webgl});
},{width:390,height:844,touch:true,webgl,locale:'en-US'});
