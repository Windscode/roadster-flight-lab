import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {session,root} from './session.mjs';
import {recomputeFrame} from '../../dist/frame-protocol.js';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';

const frame=async p=>{
  await p.waitForFunction(()=>!!window.frameLab,null,{timeout:30000});
  assert.equal(await p.evaluate(async()=>(await import('./model-build.js')).MODEL_BUILD_ID),MODEL_BUILD_ID);
  return ()=>p.evaluate(()=>window.frameLab.getState());
};
const at=(p,key,value)=>p.waitForFunction(([k,v])=>window.frameLab.getState()?.[k]===v,[key,value]);
await session('airframe',import.meta.url,async({p,launch,wait,shot,check,download,packed,path})=>{
  await launch();await p.click('[data-menu-page=tools]');
  const link=p.locator('#menu-tools [href="./frame-studio.html"]');
  assert.ok(await link.isVisible());
  await p.goto(new URL(await link.getAttribute('href'),root).href);
  const state=await frame(p);
  const click=act=>p.click('[data-act="'+act+'"]');
  const mode=name=>p.click('[data-mode="'+name+'"]');
  const input=async(key,value)=>{await p.fill('#'+key,String(value));await p.press('#'+key,'Tab');await wait(80);};
  const file=async kind=>{
    await p.click('#save');const out=await download('[data-export-frame='+kind+']');
    await p.click('[data-export=close]');return out;
  };
  const send=async bytes=>p.setInputFiles('#open-file',{name:'frame.json',mimeType:'application/json',buffer:bytes});
  await shot('assembly');const start=await state();
  assert.ok(start.analysis.trim.feasible&&start.view.triangles>50000);
  await p.click('[data-item="load-2"]');await wait(170);
  const hit=await p.locator('[data-axis=x] .handle-hit').boundingBox();
  assert.ok(hit);
  await p.mouse.move(hit.x+hit.width/2,hit.y+hit.height/2);await p.mouse.down();
  await p.mouse.move(hit.x+hit.width/2+62,hit.y+hit.height/2,{steps:9});await p.mouse.up();
  const moved=await state();assert.ok(moved.recipe.design.payloads[1].position.x>1.85);
  await shot('dragged-load');
  await p.click('#undo');assert.deepEqual((await state()).recipe,start.recipe);
  await p.click('#redo');assert.deepEqual((await state()).recipe,moved.recipe);
  await input('payload-kg',335);await click('mirror-z');
  assert.equal((await state()).recipe.design.payloads.length,3);
  await click('remove');await p.click('[data-add=trim]');
  const added=(await state()).selected;
  await input('elevation',24);await input('azimuth',33);
  const custom=await state();
  await p.click('[data-flag=mass]');await p.click('[data-flag=axes]');
  await shot('inertia-diagram');
  const mass=await state();assert.ok(mass.view.mass&&mass.view.webgl&&mass.view.triangles===0);
  assert.deepEqual(mass.recipe,custom.recipe);
  assert.ok(mass.view.parts.length===custom.view.parts.length);
  await p.click('[data-flag=mass]');await p.click('[data-flag=axes]');await wait(160);
  assert.ok((await state()).view.triangles>50000);
  const actual=custom.recipe.design.nozzles.at(-1);
  assert.ok(actual.id===added&&Math.abs(actual.direction.y-Math.sin(24*Math.PI/180))<1e-8);
  check('Move by screen handle, undo/redo, payload edit, mirror, remove, add and aim jet',{
    from:start.recipe.design.payloads[1],to:custom.recipe.design.payloads[1],added:actual});
  const design=await file('design'),glb=await file('model');
  const saved=JSON.parse(design.bytes);assert.deepEqual(saved.design,custom.recipe.design);
  assert.equal(glb.bytes.readUInt32LE(0),0x46546c67);
  const manifest=JSON.parse(glb.bytes.subarray(20,20+glb.bytes.readUInt32LE(12)));
  assert.ok(manifest.nodes.some(n=>n.name===added)&&manifest.meshes.length>20);
  const project=manifest.nodes.find(n=>n.extras?.project)?.extras.project;
  assert.deepEqual(project.design,saved.design);
  writeFileSync(path('custom-frame.glb'),glb.bytes);
  check('Exported GLB contains the active geometry and the same design as the project',{
    glbBytes:glb.bytes.length,meshCount:manifest.meshes.length,project:packed('custom-frame',saved)});
  await p.selectOption('#layouts','balanced');
  await send(design.bytes);await p.waitForFunction(()=>window.frameLab.getState().recipe.design.nozzles.length===11);
  assert.deepEqual((await state()).recipe.design,saved.design);
  await p.selectOption('#layouts','balanced');await mode('fly');
  await p.selectOption('#failed','lift-FR');await click('start');
  await p.waitForFunction(()=>window.frameLab.getState().status?.step>274);
  await click('pause');const paused=await state();
  assert.ok(paused.paused&&paused.status.nozzles[0].health===0&&paused.status.nozzles[0].forceN===0);
  await shot('jet-fault');assert.equal((await state()).status.step,paused.status.step);
  await click('pause');await at(p,'mode','review');await shot('loss-report');
  const recordFile=await file('trial'),csv=await file('samples');
  const experiment=JSON.parse(recordFile.bytes);
  assert.equal(experiment.summary.steps,720);assert.ok(experiment.summary.finalPositionErrorM>12);
  assert.equal(csv.bytes.toString().trim().split('\n').length,122);
  assert.equal(recomputeFrame(experiment).verdict.status,'matched');
  check('Live feedback loss after 2 s, pause, resume, 120 Hz record and CSV download',{
    paused:paused.status.step,record:packed('lift-loss',experiment),terminalErrorM:experiment.summary.finalPositionErrorM});
  await click('verify');await p.waitForFunction(()=>window.frameLab.getState().verified?.status==='matched');
  const verdict=(await state()).verified;
  await click('demo');await at(p,'records',3);
  await wait(420);const pair=await state();
  assert.ok(pair.a.finalPositionErrorM<.001&&pair.b.finalPositionErrorM>20);
  await p.click('#metric');await p.selectOption('#metric','attitudeErrorDeg');await p.keyboard.press('Escape');
  await p.focus('#seek');await p.keyboard.press('Home');
  assert.equal(await p.inputValue('#seek'),'0');
  await p.click('#scrub-play');await wait(630);await p.click('#scrub-play');
  assert.ok(+(await p.inputValue('#seek'))>=24);
  await p.selectOption('#metric','altitude');await shot('placement-comparison');
  check('Worker verdict, placement study, synchronized timeline and altitude traces',{
    verdict,steps:pair.a.steps,errorA:pair.a.finalPositionErrorM,errorB:pair.b.finalPositionErrorM});
  await p.reload();await frame(p);assert.equal((await state()).records,3);
  await send(recordFile.bytes);await at(p,'records',4);await at(p,'mode','review');
  assert.equal((await state()).verified.status,'matched');
  const corrupted=structuredClone(experiment);corrupted.samples[2].position.z+=.01;
  await send(Buffer.from(JSON.stringify(corrupted)));
  await p.waitForSelector('#alert[data-error=true]:visible');
  assert.equal((await state()).records,4);
  check('IndexedDB reload and replay before accepting an imported recording',{records:4,rejected:'altered z sample'});
  await mode('build');await p.selectOption('#layouts','hex');await mode('fly');
  await p.selectOption('#failed','lift-1');await click('solve');await at(p,'records',5);
  assert.ok((await state()).b.finalPositionErrorM<.001);
  await mode('fly');await p.selectOption('#control','direct');
  await p.selectOption('#failed','');await click('feedforward');await click('start');
  await p.waitForFunction(()=>window.frameLab.getState().status?.step>43);
  await click('end');await at(p,'records',6);
  assert.ok((await state()).b.steps>0&&(await state()).b.steps<720);
  check('Hex fault recovery, direct-valve trim and early stop',{steps:(await state()).b.steps});
});

await session('airframe-touch',import.meta.url,async({p,wait,launch,check,shot})=>{
  await launch();
  await p.tap('[data-menu-page=tools]');
  const link=p.locator('#menu-tools [href="./frame-studio.html"]');
  await link.scrollIntoViewIfNeeded();await shot('mobile-tools');
  await p.goto(new URL(await link.getAttribute('href'),root).href);
  const state=await frame(p);
  await p.tap('[data-item=load-2]');await wait(240);
  const client=await p.context().newCDPSession(p);
  const box=await p.locator('[data-axis=x] .handle-hit').boundingBox();
  const anchor={id:1,x:box.x+box.width/2,y:box.y+box.height/2};
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[anchor]});
  for(let i=0;i<12;i++){
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...anchor,x:anchor.x-4*(i+1)}]});
    await wait(12);
  }
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const drag=await state();
  assert.ok(drag.recipe.design.payloads[1].position.x<1.4);
  await shot('touch-drag');
  await p.tap('[data-choose=list]');await p.tap('#undo');await wait(180);
  assert.equal((await state()).recipe.design.payloads[1].position.x,1.55);
  const sizes=[];
  for(const [width,height] of [[768,1024],[320,690],[568,320],[412,522],[844,390],[390,844]]){
    await p.setViewportSize({width,height});await wait(350);
    if(!await p.locator('#tree').isVisible())await p.tap('[data-choose=list]');
    await p.tap('[data-item=load-2]');await wait(180);
    const metrics=await p.evaluate(()=>{
      const rect=document.getElementById('stage').getBoundingClientRect();
      const parts=window.frameLab.getState().view.parts;
      const buttons=[...document.querySelectorAll('.handle-hit')];
      return {allCentresVisible:parts.every(({screen:s})=>s&&s.x>0&&s.x<rect.width&&s.y>0&&s.y<rect.height),
        width:document.documentElement.scrollWidth,
        reachable:buttons.filter(button=>{
          const r=button.getBoundingClientRect();
          return button===document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        }).length};
    });
    assert.equal(metrics.width,width);assert.equal(metrics.reachable,3);
    assert.ok(metrics.allCentresVisible);
    sizes.push({width,height,handles:metrics.reachable});
    if(width===568||width===390)await shot('assembly-'+width);
  }
  check('Physical touch events, undo and axis reachability on rotation',{sizes,xM:drag.recipe.design.payloads[1].position.x});
  await p.tap('[data-mode=fly]');
  await p.selectOption('#supply','finite');
  await p.tap('[data-choose=details]');await p.tap('[data-act=solve]');await at(p,'mode','review');
  assert.ok((await state()).b.onboardKg>0);
  const ui=await p.locator('body').innerText();
  assert.equal(await p.locator('#language option[value=zh]').textContent(),'中文');
  assert.doesNotMatch(ui.replace(/^中文$/m,''),/[\u3400-\u9fff]/);
  await shot('finite-mobile');
  check('Finite supply worker trial in English touch layout',{summary:(await state()).b});
},{width:390,height:844,locale:'en-US',touch:true});

await session('airframe-numerical',import.meta.url,async({p,launch,wait,shot,check})=>{
  await launch();
  await p.goto(new URL('frame-studio.html?layout=offset',root).href);
  const state=await frame(p);
  const first=(await state()).view;
  assert.ok(first.mass&&!first.webgl&&first.parts.length===13&&first.triangles===0);
  assert.ok(await p.locator('#mass-view').isVisible());
  await p.click('[data-view=top]');await wait(240);
  const part=(await state()).view.parts.find(v=>v.id==='load-2');
  const bounds=await p.locator('#model').boundingBox();
  await p.mouse.click(bounds.x+part.screen.x,bounds.y+part.screen.y);
  assert.equal((await state()).selected,'load-2');
  await p.fill('#mount-x','1.83');await p.click('#mount-y');
  assert.ok(await p.evaluate(()=>document.activeElement.id==='mount-y'));
  assert.equal((await state()).recipe.design.payloads[1].position.x,1.83);
  await p.fill('#mount-y','0.2');await p.press('#mount-y','Tab');
  assert.equal((await state()).recipe.design.payloads[1].position.y,.2);
  await shot('numerical-assembly');
  const draft=(await state()).recipe;
  await p.click('[data-mode=review]');
  await p.click('[data-act=loss-demo]');await at(p,'records',2);
  const loss=await state();
  assert.ok(loss.a.finalPositionErrorM>13&&loss.b.finalPositionErrorM<.001);
  await p.click('[data-act=trim-demo]');await at(p,'records',4);
  const loop=await state();
  assert.ok(loop.a.finalPositionErrorM>2.6&&loop.b.finalPositionErrorM<.001);
  assert.deepEqual(loop.recipe,draft);
  check('Numerical editing, focus transfer and four independent trials without WebGL',{
    lossErrorM:[loss.a.finalPositionErrorM,loss.b.finalPositionErrorM],
    trimErrorM:[loop.a.finalPositionErrorM,loop.b.finalPositionErrorM]});
  await p.click('[data-mode=fly]');
  await p.fill('#duration','2.3');await p.press('#duration','Tab');
  await p.click('[data-act=solve]');await at(p,'records',5);
  const pair=await state();
  assert.equal(pair.b.steps,276);
  await p.focus('#seek');await p.keyboard.press('End');await wait(120);
  assert.equal(await p.inputValue('#seek'),'720');
  assert.match(await p.innerText('#stage-state'),/B 已结束/);
  assert.doesNotMatch(await p.textContent('#trace-values'),/B/);
  await shot('after-stop');
  check('A reference remains inspectable after B ends, without extrapolation',{steps:[pair.a.steps,pair.b.steps]});
},{webgl:false});
