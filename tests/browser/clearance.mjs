import assert from 'node:assert/strict';
import {session,root} from './session.mjs';

await session('clearance',import.meta.url,async({p,launch,download,wait,shot,check,packed})=>{
  // Save through the actual setup screen. Workshop experiments must leave
  // these bytes intact, including the non-default supply and gas settings.
  await launch('?view=design');
  await p.click('[data-design=compact]');
  await p.selectOption('#rig-gas-model','heos');
  await p.selectOption('#rig-supply','bench');
  await p.click('#rig-save');
  const saved=()=>p.evaluate(()=>localStorage.getItem('rfl.assembly.v1'));
  const source=await saved();
  assert.equal(JSON.parse(source).draft.liftArmX,.4);
  await p.goto(new URL('vehicle-inspection.html?layout=draft',root).href);
  await p.waitForSelector('#inspection-stage[data-graphics=ready]');
  const ready=async()=>{
    await p.waitForFunction(()=>!document.getElementById('motion-results').hidden);
    await p.waitForFunction(()=>!document.getElementById('motion-hud').hidden);
    await wait(90);
  };
  const metadata=async()=>{
    await p.click('#capture-tab');
    const data=JSON.parse((await download('#capture-meta')).bytes.toString());
    await p.click('[data-export=close]');
    await p.click('#space-tab');await ready();
    return data;
  };
  const select=async key=>{
    const item=p.locator('#motion-list [data-pair="'+key+'"]');
    if(!await item.count())await p.click('#motion-all');
    await item.click();await wait(100);
  };
  const grid=()=>p.locator('#motion-grid');
  const gridSample=async(i,j)=>{
    await grid().scrollIntoViewIfNeeded();
    const box=await grid().boundingBox();
    await p.mouse.click(box.x+(i+.5)*box.width/15,box.y+(j+.5)*box.height/18);
    await wait(110);
  };
  const blip=async()=>p.innerText('#motion-gap');
  await p.click('#motion-open');await ready();
  let info=await metadata();
  assert.equal(info.design,'draft');
  assert.equal(info.clearanceStudy.pairs.length,52);
  assert.equal(info.clearanceStudy.selected.key,'tray');
  assert.ok(info.clearanceStudy.selected.gapM<-.15);
  await shot('tray');
  await p.click('#stock');await ready();
  info=await metadata();
  assert.equal(info.design,'stock');
  const stock=info.clearanceStudy;
  assert.ok(stock.pairs.every(r=>r.best.gapM>0));
  assert.equal(stock.selected.key,'upper-aft/pushrod');
  assert.ok(stock.current.gapM>.003&&stock.current.gapM<.004);
  await shot('rocker-clearance');
  check('Saved compact setup, static tray section and stock linkage minimum',{
    stockMinimumM:stock.current.gapM,cornerPoses:stock.poseCount,stock:packed('stock',stock)});
  await p.click('#motion-fit summary');
  await p.click('#motion-example');await ready();
  info=await metadata();
  assert.equal(info.design,'trial');assert.equal(info.trialBase,'stock');
  assert.equal(info.model.liftArmZ,1.07);
  const trial=info.clearanceStudy,contact=trial.selected;
  assert.equal(contact.key,'wheel');assert.equal(contact.id,'FR');
  assert.equal(trial.pairs.filter(row=>row.best.gapM<0).length,6);
  const wheel=trial.pairs.find(row=>row.id==='FR'&&row.pair==='wheel');
  assert.ok(wheel.referenceM>.085&&contact.gapM<-.01);
  assert.ok(contact.gapM<wheel.coarseM-1e-5);
  assert.ok(Math.abs(contact.steerRad+.34)<1e-7);
  assert.equal(contact.lengthM,.366);
  assert.equal(wheel.gridM.length,15*18);
  assert.ok(wheel.gridM.every((v,i)=>i%15!==0||v>0));
  assert.ok(wheel.gridM.every((v,i)=>i%15!==14||v>0));
  assert.equal(info.pose.wheelStates[0].steer,contact.wheelAngleRad);
  assert.equal(info.pose.wheelStates[0].suspensionLength,contact.lengthM);
  await shot('intermediate-contact');
  const band=wheel.contactSlice.bands[0];
  for(const side of ['before','first','last','after']){
    await p.click('#motion-bands [data-edge='+side+']');await wait(70);
    assert.ok(Math.abs(+await p.inputValue('#steer')-band[side].steerRad)<1e-7);
    assert.equal((await blip()).startsWith('−'),band[side].gapM<0);
  }
  await p.click('#motion-reference');await wait(100);
  assert.equal(await blip(),'+85.3 mm');
  await gridSample(0,14);
  assert.match(await blip(),/^\+/);
  await grid().press('ArrowRight');await wait(100);
  assert.equal(+await p.inputValue('#steer'),-.42);
  await grid().press('ArrowRight');await grid().press('ArrowUp');await wait(100);
  assert.equal(+await p.inputValue('#suspension'),.37);
  assert.match(await blip(),/^−/);
  await p.click('#motion-minimum');await p.click('#motion-solo');await shot('isolated');
  assert.equal(await blip(),'−11.0 mm');
  await p.click('#capture-tab');
  const glb=await download('#capture-glb');
  await p.click('[data-export=close]');
  assert.equal(glb.bytes.toString('ascii',0,4),'glTF');
  const doc=JSON.parse(glb.bytes.toString('utf8',20,20+glb.bytes.readUInt32LE(12)));
  const node=doc.nodes.find(n=>n.extras?.workshop);
  assert.ok(node.extras.workshop.clearanceStudy.isolated);
  assert.equal(node.extras.workshop.clearanceStudy.current.gapM,contact.gapM);
  assert.ok(doc.nodes.filter(n=>n.name?.startsWith('lift-')).length>=4);
  assert.ok(!doc.nodes.some(n=>n.name?.includes('closest pair')));
  await p.click('#space-tab');await ready();
  await p.click('#motion-solo');
  await p.click('[data-corner=FL]');await wait(100);
  assert.equal(+await p.inputValue('#steer'),.34);
  await p.click('[data-corner=RR]');await wait(100);
  assert.equal(+await p.inputValue('#steer'),0);
  assert.match(await blip(),/^\+/);
  await p.click('[data-corner=FR]');await p.click('#motion-restore');await ready();
  assert.equal(await blip(),'+38.0 mm');
  assert.ok((await p.innerText('#motion-comparison')).includes('−11.0'));
  assert.equal(await saved(),source);
  check('Intermediate-only wheel clash, keyboard probe, isolated GLB and restoration',{
    gridMinimumM:wheel.coarseM,refinedMinimumM:contact.gapM,glbBytes:glb.bytes.length,trial:packed('trial',trial)});
  await p.click('#motion-fit summary');
  for(const [k,v] of Object.entries({liftArmX:.65,liftArmZ:1.55,liftCantXDeg:-10,liftCantZDeg:10})){
    await p.selectOption('#motion-'+k,String(v));
  }
  await p.click('#motion-apply');await ready();
  assert.equal(await blip(),'−49.8 mm');
  await shot('inclined');
  await select('halfshaft');await shot('halfshaft');
  await select('lower-fore');await shot('lower-fore');
  await select('wheel');
  if(await p.getAttribute('#motion-all','aria-expanded')==='true')await p.click('#motion-all');
  await p.click('#hardware-tab');await p.locator('#steer').press('Home');await wait(120);
  assert.equal(+await p.inputValue('#steer'),-.49);
  const manual=await metadata();
  assert.equal(manual.clearanceStudy.current.steerRad,-.49);
  assert.equal(manual.clearanceStudy.selected.steerRad,.49);
  await p.click('#motion-minimum');await wait(100);
  assert.equal(+await p.inputValue('#steer'),.49);
  // Replace an in-flight scan and verify the accepted mesh/detail label
  // belongs to the new job. Never retain a previous outlet or rod clone.
  await p.click('#motion-retry');await p.click('#capture-tab');
  await p.selectOption('#inspection-quality','balanced');await p.selectOption('#inspection-quality','high');
  await p.click('#space-tab');await ready();
  const high=await metadata();
  assert.equal(high.clearanceStudy.quality,'high');assert.equal(high.model.liftArmX,.65);
  await p.selectOption('[data-language-select]','en');
  await p.setViewportSize({width:390,height:844});await shot('portrait');
  assert.equal((await p.innerText('#open-design')).trim(),'Car setup');
  for(const size of [[390,844],[640,375],[320,640]]){
    await p.setViewportSize({width:size[0],height:size[1]});await wait(140);
    assert.ok(await p.evaluate(()=>['sheets','motion-results','motion-list'].every(id=>{
      const element=document.getElementById(id);
      return element.scrollWidth<=element.clientWidth+1;
    })));
  }
  await p.setViewportSize({width:640,height:375});await shot('landscape');
  await p.setViewportSize({width:1440,height:900});await p.click('#design');await ready();
  await p.click('#motion-open');await shot('bays');
  assert.ok(await p.isHidden('#motion-hud'));
  assert.equal(await saved(),source);
  assert.equal(await p.evaluate(()=>document.querySelector('#inspection-stage canvas').getContext('webgl2').getError()),0);
  check('Four mount fields, manual linkage state, mesh replacement, EN mobile layout and read-only draft');
});
