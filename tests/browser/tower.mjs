import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {RoadsterSim} from '../../dist/physics.js';
import {parseExperimentArchive,executeExperiment} from '../../dist/experiment-records.js';

const keys={forward:'w',reverse:'s',liftUp:'e',liftDown:'q',rollLeft:'z',rollRight:'b',brake:'Space'};
const selector=k=>'[data-tower="'+k+'"]';
for(const touch of [false,true]){
  await session(touch?'tower-touch':'tower',import.meta.url,async({launch,p,state,check,shot,raw,wait,download,packed})=>{
    const read=()=>p.evaluate(()=>({s:window.roadsterLab.getSchool(),cue:document.querySelector('.tower-run').dataset.cue}));
    const press=async(k,key)=>touch?p.tap(selector(k)):p.keyboard.press(key);
    const client=touch?await p.context().newCDPSession(p):null;
    async function keydown(k){
      if(!touch)return p.keyboard.down(keys[k]);
      const box=await p.locator(selector(k)).boundingBox();
      assert.ok(box);
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',
        touchPoints:[{x:box.x+box.width*.5,y:box.y+box.height*.5,id:15}]});
    }
    const keyup=k=>touch?client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}):p.keyboard.up(keys[k]);
    const live=async()=>{
      const {position,quaternion,gasMass,energyKWh,simTime,scenario,context,velocity}=await state();
      return {position,quaternion,gasMass,energyKWh,simTime,scenario,context,velocity};
    };
    await launch(touch?'?view=tower':'');
    let initial;
    if(touch){
      for(const [width,height] of [[320,640],[568,320],[390,844]]){
        await p.setViewportSize({width,height});await wait(200);
        assert.ok(await p.locator(selector('flight')).evaluate(button=>{
          const r=button.getBoundingClientRect();
          return r.bottom<innerHeight&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button;
        }));
        if(width===568)await shot('landscape');
      }
      await p.selectOption(selector('gate'),'G02');await p.tap(selector('flip'));
      await p.selectOption(selector('wind'),'squall');
      assert.equal((await read()).s.id,'tower-G02-back');
    }else{
      initial=await live();
      await p.click('[data-menu-page=experiments]');await p.click('#start-tower');
      await p.keyboard.press('h');await wait(1800);await p.keyboard.press('p');
      const before=(await read()).s.steps;await wait(200);assert.equal((await read()).s.steps,before);
      await p.keyboard.press('p');await p.keyboard.press('l');
      await p.waitForFunction(()=>window.roadsterLab.getSchool()?.status==='failed');
      assert.equal((await read()).s.reason,'gate-missed');
      await shot('abort');await p.keyboard.press('r');
      check('Training shortcut, pause, premature landing, clean restart',{pausedStep:before});
    }
    const ready=(await read()).s;
    assert.equal(ready.status,'ready');assert.equal(ready.steps,0);
    await shot('survey');await press('flight','h');
    let cue='',captured=false,landed=false,changes=0;
    const started=Date.now();
    while(Date.now()-started<95000){
      const {s,cue:next}=await read();
      assert.ok(s);
      if(s.status!=='running')break;
      if(next!==cue){
        await wait(150);
        if(keys[cue])await keyup(cue);
        if(keys[next])await keydown(next);
        else if(next==='land')await press('land','l');
        cue=next;changes++;
      }
      if(!captured&&s.pass.entry){
        await raw('crossing');captured=true;
      }
      if(!landed&&s.pass.exit&&s.guidance.padM<2.5&&s.position.y>15){
        await raw('descent');landed=true;
      }
      await wait(25);
    }
    if(keys[cue])await keyup(cue);
    const {s}=await read();
    assert.equal(s.status,'completed',JSON.stringify(s));
    assert.ok(s.pass.minMarginM>0&&s.pass.exit&&s.touchdown.errorM<=3&&s.touchdown.normalMps>=-1.4);
    assert.ok((await state()).paused&&!((await state()).fault));
    await shot('landed');
    const [record]=parseExperimentArchive((await download(selector('save'))).bytes.toString());
    const result=await executeExperiment(record,{createSim:s=>new RoadsterSim(s.params,{world:s.worldType}),yieldEvery:0});
    assert.equal(result.reproduction.status,'matched');
    assert.equal(record.stepCount,s.steps);
    check('Followed visible flight director with delayed real input, landed and replayed the downloaded experiment',
      {run:s.id,wind:s.wind,changes,steps:s.steps,precise:s.precise,pass:s.pass.center.offsetM,
        clearance:s.pass.minMarginM,touchdown:s.touchdown,record:packed('run',record)});
    await p.locator(selector('next')).click();assert.notEqual((await read()).s.id,s.id);
    await press('leave','Escape');await p.waitForSelector('#game-menu:visible');
    assert.equal((await read()).s,null);
    if(initial)assert.deepEqual(await live(),initial);
    check('Switched course and restored original scene');
  },touch?{width:390,height:844,touch,locale:'en-US'}:{});
}
