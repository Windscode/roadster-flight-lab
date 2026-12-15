import assert from 'node:assert/strict';
import {session,root} from './session.mjs';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';
import {gridMatches,summarizePoint} from '../../dist/range-grid.js';

async function study(p,mission='hop'){
  await p.goto(new URL('flight-range.html?study=envelope&mission='+mission,root).href);
  await p.waitForSelector('.rg-map');
  assert.equal(await p.evaluate(async()=>(await import('./model-build.js')).MODEL_BUILD_ID),MODEL_BUILD_ID);
  return {
    get:key=>p.locator('[data-g="'+key+'"]'),
    result:async count=>{
      await p.waitForFunction(n=>{
        const s=window.roadsterRange.inspect();
        return s.page==='results'&&!s.solving&&s.tracks.length===n;
      },count);
      return p.evaluate(()=>window.roadsterRange.inspect().tracks);
    },
    done:count=>p.waitForFunction(n=>{
      const r=document.querySelector('[data-g=progress]');
      return r?.value===n&&r.max===n&&document.querySelector('[data-g=go]').offsetWidth;
    },count,{timeout:120000})
  };
}
const fit=()=> {
  const box=document.querySelector('dialog.range-grid');
  return {width:innerWidth,overflow:box.scrollWidth-box.clientWidth,
    clipped:[...box.querySelectorAll('button, .rg-map b, .rg-map>span, .rg-data span, input, select')]
      .filter(e=>e.offsetWidth&&e.scrollWidth>e.clientWidth+1)
      .map(e=>[e.dataset.g||e.tagName,e.scrollWidth,e.clientWidth,e.textContent.slice(0,28)])};
};
await session('range-grid',import.meta.url,async({p,shot,download,check,packed})=>{
  const {get,result,done}=await study(p);
  const save=async key=>{
    const file=await download('[data-g="'+key+'"]');
    await p.click('[data-export=close]');
    return file;
  };
  await done(25);await shot('envelope');
  const archive=JSON.parse((await save('json')).bytes);
  assert.equal(archive.modelBuildId,MODEL_BUILD_ID);
  const {pass,fail,boundaries}=archive.stats;
  assert.deepEqual([pass,fail,boundaries.length],[17,8,9]);
  assert.equal((await save('csv')).bytes.toString().trim().split(/\r?\n/).length,26);
  check('Independent finite supply trials and paired refinement',{pass,fail,boundaries,archive:packed('grid',archive)});
  for(const [width,height] of [[1280,720],[1024,768]]){
    await p.setViewportSize({width,height});
    const layout=await p.evaluate(fit);
    assert.deepEqual(layout,{width,overflow:0,clipped:[]});
    const rect=await get('pair').boundingBox();
    assert.ok(rect.y+rect.height<=height);
  }
  await get('pair').click();
  const tracks=await result(2);
  const pair=boundaries[0].map(i=>archive.points[i]);
  for(const [i,t] of tracks.entries())assert.ok(gridMatches(summarizePoint(t.summary),pair[i].result));
  await shot('replay');
  await p.click('#reopen-grid');await done(25);await get('edge').click();
  await get('metric').selectOption('slipMps');
  const selected=await p.locator('.rg-cell[data-pick=A]').getAttribute('data-index');
  assert.equal(+selected,boundaries[1][0]);
  await get('center').click();await done(25);await shot('detail');
  const detail=JSON.parse((await save('json')).bytes);
  for(const k of ['horizontal','vertical'])assert.ok(detail.plan[k].hi-detail.plan[k].lo<archive.plan[k].hi-archive.plan[k].lo);
  check('Recomputed adjacent landings and zoom',{reasons:tracks.map(t=>t.summary.reason),zoom:packed('detail',detail)});
  const read=async data=>{
    await get('file').setInputFiles({name:'grid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await p.waitForFunction(()=>document.querySelector('[data-g=status]').textContent.includes('等待独立重算'));
    assert.equal(await p.locator('.rg-cell[data-outcome]').count(),0);
    assert.ok(await get('pair').isDisabled());
    await get('go').click();await done(25);
    return get('status').textContent();
  };
  assert.match(await read(archive),/复算一致 25 \/ 25/);
  archive.points[0].result.airKg+=1;
  assert.match(await read(archive),/偏差 1 \/ 25/);
  await shot('difference');
  await get('x').selectOption('charge');
  await get('go').click();
  assert.equal(await get('status').getAttribute('data-tone'),'error');
  assert.ok(await get('json').isDisabled());
  await get('x').selectOption('duration');
  await get('size').selectOption('9');await get('go').click();
  await p.waitForFunction(()=>document.querySelector('[data-g=progress]').value>1);
  await get('stop').click();
  const partial=JSON.parse((await save('json')).bytes);
  assert.ok(partial.status==='partial'&&partial.points.length>0&&partial.points.length<81);
  await get('close').click();
  check('File replay, altered metrics, invalid axes and interrupted export',{matched:25,altered:1,partial:packed('partial',partial)});
},{webgl:false});

await session('grid-touch',import.meta.url,async({p,shot,check})=>{
  const {get,done,result}=await study(p,'drop');
  await done(25);
  await get('size').selectOption('9');
  await get('xLo').fill('0.12345');await get('xHi').fill('1.33136');
  await get('metric').selectOption('peakNormalN');
  await get('go').tap();await done(81);
  await shot('drop');
  const layouts=[];
  for(const [width,height] of [[390,844],[320,640],[844,390],[960,642]]){
    await p.setViewportSize({width,height});
    const layout=await p.evaluate(fit);
    assert.equal(layout.overflow,0);assert.deepEqual(layout.clipped,[]);
    layouts.push(layout);
  }
  await p.setViewportSize({width:320,height:680});
  await get('A').tap();await p.locator('[data-index="40"].rg-cell').tap();
  await get('one').tap();const [r]=await result(1);
  assert.equal(r.program.control,'drop');
  await shot('result');
  await p.locator('#reopen-grid').tap();await done(81);
  check('Touch drop map, scrolling axes, replay and return',{layouts,reason:r.summary.reason});
},{touch:true,webgl:false,width:390,height:844,locale:'en-US'});
