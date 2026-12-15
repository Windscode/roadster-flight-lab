import assert from 'node:assert/strict';
import {session} from './session.mjs';

await session('touch-route',import.meta.url,async({p,wait,launch,check,state,shot})=>{
  await launch();
  await p.tap('[data-game-panel=map]');
  await p.selectOption('[data-route=throttle]','coast');
  await p.tap('[data-route-action=prepare]');
  await p.tap('[data-route-action=start]');
  await wait(700);
  const sizes=[];
  for(const [width,height] of [[320,690],[390,844],[440,320],[470,854],[471,510],[471,511],[471,560],[471,561],[471,854],[475,852],[568,320],[667,375],[680,890],[710,405],[720,400],[721,400],[844,390],[850,1080]]){
    await p.setViewportSize({width,height});await wait(310);
    const result=await p.evaluate(()=>{
      const controls=[...document.querySelectorAll('#touch-controls button,.game-tools button,.rc-running-chip button,[data-operation=pause]')];
      const buttons=controls.filter(el=>el.offsetWidth&&el.offsetHeight).map(el=>{
        const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return {name:el.id||el.textContent.slice(0,32),usable:el.contains(hit),conflict:hit?.outerHTML.slice(0,95)};
      });
      const chip=document.querySelector('.rc-running-chip').getBoundingClientRect();
      const overlap=[...document.querySelectorAll('.game-tools button')].filter(el=>{
        const b=el.getBoundingClientRect();
        return b.width&&b.height&&b.left<chip.right&&b.right>chip.left&&b.top<chip.bottom&&b.bottom>chip.top;
      }).map(el=>el.id||el.className);
      return {count:buttons.length,overlap,blocked:buttons.filter(x=>!x.usable),scrollWidth:document.documentElement.scrollWidth};
    });
    assert.equal(result.scrollWidth,width);
    assert.ok(result.count>=17);
    assert.deepEqual(result.blocked,[],'inaccessible touch input '+width+' '+JSON.stringify(result.blocked));
    assert.deepEqual(result.overlap,[],'Partially obscured tools '+width+' '+result.overlap);
    sizes.push({width,height,buttons:result.count});
    if([390,568,844].includes(width))await shot('route-'+width);
  }
  check('Recording and route instructions leave pedals, pause and app controls reachable',{sizes});
  await p.setViewportSize({width:568,height:320});await wait(400);
  await p.tap('#operation-pause');await wait(300);
  const paused=await state();assert.ok(paused.paused&&paused.research.experiment.recording);
  await wait(300);assert.equal((await state()).physicalStep,paused.physicalStep);
  await p.tap('#operation-pause');
  await p.waitForFunction(()=>!window.roadsterLab.getState().paused);
  await p.tap('.rc-running-chip [data-rc-action=stop]');
  await p.waitForFunction(()=>!window.roadsterLab.getState().research.experiment.recording);
  await p.waitForFunction(()=>window.roadsterLab.getRouteExperience().lastResult?.reason==='recording-ended-externally');
  await p.waitForFunction(()=>document.querySelector('#drive-photo').offsetWidth>0);
  const after=await state();
  assert.equal(after.research.experiment.recordCount,1);
  assert.ok(after.physicalStep>paused.physicalStep&&!after.fault);
  check('568 px landscape pause, resume and close recording',{pausedStep:paused.physicalStep,after:after.physicalStep,
    records:after.research.experiment.recordCount});
},{width:390,height:844,touch:true,locale:'en-US'});
