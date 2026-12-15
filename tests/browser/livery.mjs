import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {session,root,hash} from './session.mjs';

function readCar(bytes){
  assert.equal(bytes.toString('ascii',0,4),'glTF');
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  const end=20+bytes.readUInt32LE(12);
  const doc=JSON.parse(bytes.toString('utf8',20,end));
  const metadata=doc.nodes.find(o=>o.extras?.workshop).extras.workshop;
  const primitive=node=>doc.meshes[node.mesh].primitives[0];
  const shell=doc.nodes.find(n=>n.name?.startsWith('Shell · Flight Lab'));
  const surface=primitive(shell).material,mat=doc.materials[surface];
  const paint=mat.pbrMetallicRoughness;
  const rims=doc.nodes.filter(o=>o.name?.includes('Rim · diamond cut'));
  assert.equal(rims.length,4);
  for(const rim of rims)assert.equal(Number.isInteger(primitive(rim).attributes.COLOR_0),metadata.livery?.wheels==='ring');
  if(!metadata.livery||metadata.livery.scheme==='factory'){
    assert.equal(paint.baseColorTexture,undefined);
    return {metadata};
  }
  const embedded=map=>{
    const texture=doc.textures[map.index],image=doc.images[texture.source];
    const view=doc.bufferViews[image.bufferView],offset=end+8+(view.byteOffset??0);
    assert.equal(image.mimeType,'image/png');assert.equal(image.uri,undefined);
    assert.ok(view.byteLength>10000);assert.equal(view.buffer,0);
    const data=bytes.subarray(offset,offset+view.byteLength);
    assert.equal(data.toString('hex',0,8),'89504e470d0a1a0a');
    return {hash:hash(data),width:data.readUInt32BE(16),height:data.readUInt32BE(20)};
  };
  const coat=mat.extensions.KHR_materials_clearcoat;
  assert.equal(coat.clearcoatTexture.index,paint.metallicRoughnessTexture.index);
  const ink=embedded(paint.baseColorTexture),finish=embedded(paint.metallicRoughnessTexture);
  assert.ok(ink.width>=2048);assert.equal(ink.width/finish.width,2);
  assert.equal(ink.height/finish.height,2);assert.notEqual(ink.hash,finish.hash);
  const members=doc.nodes.filter(n=>n.mesh!==undefined&&primitive(n).material===surface);
  assert.equal(members.length,3);
  assert.equal(members.filter(n=>n.name.startsWith('Airfoil')).length,2);
  for(const member of members)assert.ok(Number.isInteger(primitive(member).attributes.TEXCOORD_0));
  return {metadata,ink,finish};
}

await session('livery',import.meta.url,async({p,launch,state,wait,shot,check,hold,download,path,report})=>{
  const close=async page=>{
    const closeButton=page.locator('[data-export=close]').first();
    if(await closeButton.isVisible())await closeButton.click();
  };
  const model=async(button,page=p)=>{
    const artifact=await download(button,page);
    const glb=readCar(artifact.bytes);await close(page);
    return glb;
  };
  const ready=async page=>page.waitForSelector('#inspection-stage[data-graphics=ready]');
  const finish=async(page,id,wheels,number)=>{
    await page.click('[data-scheme='+id+']');
    await page.waitForSelector('[data-scheme='+id+'][aria-pressed=true]');
    await page.selectOption('#wheel-finish',wheels);
    if(number!==undefined)await page.fill('#car-number',number);
    await page.waitForSelector('#liveries[aria-busy=false]');
  };
  const colour=async(page,index)=>{
    const paint=page.locator('[data-paint]').nth(index);await paint.click();
    return paint.getAttribute('data-paint');
  };
  const keys=page=>page.evaluate(()=>({paint:localStorage.getItem('rfl.paint.v1'),style:JSON.parse(localStorage.getItem('rfl.livery.v1'))}));
  const workshop=new URL('vehicle-inspection.html',root).href;
  await p.goto(workshop);await ready(p);
  const original=await colour(p,3);await p.click('#save-paint');
  assert.deepEqual(await keys(p),{paint:original,style:null});
  await p.reload();await ready(p);
  assert.equal(await p.locator('[data-paint][aria-pressed=true]').getAttribute('data-paint'),original);
  assert.ok(await p.isDisabled('#car-number'));
  assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('roadster-livery')).length),0);
  await shot('factory');
  check('Original paint restores without fetching the artist or allocating a custom preference',{original});

  await finish(p,'apex','bronze','1');
  await p.locator('#car-number').press('Enter');assert.equal(await p.inputValue('#car-number'),'01');
  await p.click('[data-view=side]');await shot('apex');
  await finish(p,'tide','graphite','');await colour(p,1);
  await p.click('[data-view=front-quarter]');await shot('tide');
  await p.click('#capture-tab');
  const preview=await model('#capture-glb');
  assert.equal(preview.metadata.livery.number,'');
  assert.deepEqual(await keys(p),{paint:original,style:null});
  check('One digit is zero-padded, blank hides the number, unsaved edits stay local');

  await p.click('#appearance-tab');await finish(p,'datum','ring','87');
  const selected=await colour(p,0);
  const style={scheme:'datum',number:'87',wheels:'ring'};
  await p.click('#save-paint');assert.deepEqual(await keys(p),{paint:selected,style});
  await p.click('#hardware-tab');await p.locator('#wing-deployment').press('End');
  await p.click('[data-view=top]');await shot('foil');
  await p.click('#capture-tab');
  const full=await model('#capture-glb');assert.deepEqual(full.metadata.livery,style);
  assert.equal(full.metadata.pose.wing.deployment,1);
  assert.notEqual(preview.ink.hash,full.ink.hash);
  for(const quality of ['balanced','high']){
    await p.selectOption('#inspection-quality',quality);
    await p.click('[data-view=rear-quarter]');await shot('detail-'+quality);
  }
  await p.selectOption('#surface-mode','normals');
  const inspected=await model('#capture-glb');
  assert.deepEqual(inspected.ink,full.ink);assert.deepEqual(inspected.finish,full.finish);
  assert.ok(inspected.metadata.cost.triangles<full.metadata.cost.triangles);
  check('All detail levels share the finish. GLB retains the painted wing, rim colour and linear PBR map under diagnostics',{ink:full.ink,finish:full.finish});

  await p.reload();await ready(p);await p.selectOption('[data-language-select]','en');
  assert.equal(await p.inputValue('#car-number'),'87');
  assert.equal(await p.inputValue('#wheel-finish'),'ring');
  assert.match(await p.textContent('[data-scheme=datum]'),/Datum/);
  for(const [width,height] of [[390,844],[640,375]]){
    await p.setViewportSize({width,height});await shot('workshop-'+width);
    const spill=await p.locator('#sheets').evaluate(el=>el.scrollWidth-el.clientWidth);
    assert.ok(spill<=1,'Workshop overflows by '+spill+'px at '+width);
  }
  await p.setViewportSize({width:1440,height:900});
  check('English layout, portrait and landscape restore the chosen number and wheels');

  await launch();
  const settled=async()=>{await wait(420);await p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});};
  await p.click('[data-game-panel=render]');await p.selectOption('#quality','balanced');await settled();
  await p.keyboard.press('Escape');await shot('landing');
  await p.click('#play-city');await settled();
  await p.waitForFunction(()=>!window.roadsterLab.getState().paused);
  const start=await state();await hold('w',1400);const driving=await state();
  assert.ok(driving.simTime>start.simTime);
  await shot('driving');
  await p.keyboard.press('F8');await p.waitForSelector('#photo-mode[open]');
  await p.selectOption('#shot-preset','low');await wait(570);
  const parked=await state();await shot('photo');
  const photo=await download('#shot-save');
  assert.ok(photo.bytes.length>120000);
  assert.equal((await state()).simTime,parked.simTime);
  writeFileSync(path('low.png'),photo.bytes);report.evidence.push('low.png');
  await p.keyboard.press('Escape');await wait(520);
  if(!await p.isVisible('#game-menu'))await p.keyboard.press('Escape');
  await p.waitForSelector('#game-menu:visible');
  await p.click('[data-game-panel=render]');
  const before=await state();
  const drivingCar=await model('#export-model-btn');
  assert.equal(drivingCar.metadata.source,'simulation');
  assert.equal(drivingCar.metadata.colour,selected);
  assert.deepEqual(drivingCar.metadata.livery,style);
  assert.deepEqual(drivingCar.ink,full.ink);assert.deepEqual(drivingCar.finish,full.finish);
  assert.equal((await state()).physicalStep,before.physicalStep);
  check('Balanced driving, frozen photograph and separate ultra export retain the saved print',{step:before.physicalStep,photo:photo.sha256});

  const paint=p.locator('#paint-swatches button').nth(4);
  await paint.click();
  const repainted=await model('#export-model-btn');
  assert.equal(repainted.metadata.colour,await paint.getAttribute('data-color'));
  assert.deepEqual(repainted.metadata.livery,style);
  assert.notEqual(repainted.ink.hash,full.ink.hash);
  await p.keyboard.press('Escape');await p.click('[data-menu-page=tools]');
  const pending=p.context().waitForEvent('page');
  await p.click('#menu-tools a[href*="vehicle-inspection"]');
  const studio=await pending;
  studio.on('pageerror',e=>report.errors.push(String(e)));
  await ready(studio);
  await finish(studio,'factory','alloy');await studio.click('#save-paint');
  assert.equal((await keys(studio)).style,null);
  await studio.close();await p.bringToFront();await wait(500);
  await p.click('[data-game-panel=render]');
  const restored=await model('#export-model-btn');
  assert.equal(restored.metadata.livery,undefined);
  assert.equal(restored.metadata.colour,repainted.metadata.colour);
  check('Driving swatches change the pigment. Returning to factory in another tab removes only the livery');
});

await session('livery-touch',import.meta.url,async({p,shot,download,check})=>{
  await p.goto(new URL('vehicle-inspection.html?surface=normals&cutaway=1&view=cockpit',root).href);
  await p.waitForSelector('#inspection-stage[data-graphics=ready]');
  await p.selectOption('[data-language-select]','en');
  await p.mouse.move(135,126);await p.mouse.down();await p.mouse.move(195,133,{steps:7});await p.mouse.up();
  await p.tap('[data-scheme=tide]');await p.waitForSelector('[data-scheme=tide][aria-pressed=true]');
  assert.equal(await p.inputValue('#surface-mode'),'surface');
  assert.equal(await p.getAttribute('#cutaway','aria-pressed'),'false');
  assert.equal(await p.getAttribute('[data-view=front-quarter]','aria-pressed'),'true');
  await p.tap('#car-number');await p.fill('#car-number','３');await p.locator('#car-number').press('Enter');
  assert.equal(await p.inputValue('#car-number'),'03');
  await p.selectOption('#wheel-finish','ring');await p.locator('#paints button').nth(1).tap();
  await shot('portrait');
  assert.ok(await p.locator('#sheets').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await p.setViewportSize({width:568,height:320});await shot('landscape');
  await p.tap('[data-scheme=apex]');await p.selectOption('#wheel-finish','bronze');
  await p.tap('#car-number');await p.fill('#car-number','45');await p.locator('#car-number').press('Enter');
  await shot('edit');await p.tap('#save-paint');
  check('Touch edits reveal the shell, accept a full-width numeral and fit both narrow viewports');

  await p.tap('#capture-tab');await p.selectOption('#surface-mode','no-environment');
  await p.tap('#appearance-tab');await p.tap('[data-scheme=factory]');await p.tap('[data-scheme=datum]');
  await p.waitForSelector('[data-scheme=datum][aria-pressed=true]');
  assert.equal(await p.inputValue('#surface-mode'),'no-environment');
  assert.equal(await p.isVisible('#notice'),false);
  await p.selectOption('[data-language-select]','zh');await p.setViewportSize({width:360,height:740});
  await shot('no-reflections');
  await p.tap('#capture-tab');await p.tap('#finish-link');
  const link=await p.inputValue('#finish-url');
  assert.equal(link,new URL('vehicle-inspection.html?livery=datum&paint=edf0ed&number=45&wheels=bronze',root).href);
  await shot('preview-link');
  assert.ok(await p.locator('#sheets').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await p.tap('#finish-link');
  const asset=readCar((await download('#capture-glb')).bytes);
  assert.deepEqual(asset.metadata.livery,{scheme:'datum',wheels:'bronze',number:'45'});
  check('Light-only diagnostics preserve the new finish. The exported bronze rims omit old lip colours');

  await p.goto(link);await p.waitForSelector('#inspection-stage[data-graphics=ready]');
  assert.equal(await p.getAttribute('[data-scheme=datum]','aria-pressed'),'true');
  assert.equal(await p.inputValue('#car-number'),'45');
  assert.equal(await p.inputValue('#surface-mode'),'surface');
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('rfl.livery.v1')).scheme),'apex');
  await p.goto(new URL('vehicle-inspection.html',root).href);
  await p.waitForSelector('#inspection-stage[data-graphics=ready]');
  assert.equal(await p.getAttribute('[data-scheme=apex]','aria-pressed'),'true');
  check('Opening a finish link preserves the previous selection and shares no diagnostics or cutaways');
},{width:320,height:640,touch:true,locale:'en-US'});
