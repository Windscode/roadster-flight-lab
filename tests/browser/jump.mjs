import assert from 'node:assert/strict';
import {session} from './session.mjs';
import {buildTape} from '../../dist/review-solver.js';
import {parseExperimentArchive} from '../../dist/experiment-records.js';

const names={forward:'w',brake:'Space',flight:'h',land:'l',pause:'p',reset:'r',exit:'Escape'};
const selector=id=>'.jump-run [data-j="'+id+'"]';
for(const touch of process.argv.includes('--touch')?[true]:[false,true]){
  await session(touch?'jump-touch':'jump',import.meta.url,async({launch,p,state,check,shot,raw,wait,download,packed})=>{
    const read=()=>p.evaluate(()=>window.roadsterLab.getSchool());
    const client=touch?await p.context().newCDPSession(p):null;
    const down=async key=>{
      if(!touch)return p.keyboard.down(names[key]);
      const box=await p.locator(selector(key)).boundingBox();
      assert.ok(box);
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width*.5,y:box.y+box.height*.5,id:5}]});
    };
    const up=key=>touch?client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}):p.keyboard.up(names[key]);
    const press=key=>touch?p.tap(selector(key)):p.keyboard.press(names[key]);
    const ready=async()=>{
      await wait(180);
      await p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
      await wait(250);
    };
    const live=async()=>{
      const {scenario,context,position,quaternion,velocity,energyKWh,pressureBar,simTime,roadSurface}=await state();
      return {scenario,context,position,quaternion,velocity,energyKWh,pressureBar,simTime,roadSurface};
    };
    const checkView=async()=>{
      const issues=await p.evaluate(()=>{
        const root=document.querySelector('.jump-run'),issues=[];
        for(const el of root.querySelectorAll('button:not([disabled]),.jump-card,.jump-instruments,.jump-flight,.jump-drive')){
          if(!el.offsetWidth)continue;
          const {left,right,top,bottom,width,height}=el.getBoundingClientRect();
          const name=el.dataset.j??el.className;
          if(left< -1||top< -1||right>innerWidth+1||bottom>innerHeight+1||el.scrollWidth>el.clientWidth+2)issues.push([name,'bounds']);
          if(el.matches('button')&&!el.contains(document.elementFromPoint(left+width*.5,top+height*.5)))issues.push([name,'covered']);
        }
        return issues;
      });
      assert.deepEqual(issues,[]);
    };
    const goal=async d=>p.waitForFunction(dist=>{
      const s=window.roadsterLab.getSchool();return s.distanceM>=dist||s.status!=='running';
    },d,{timeout:40000});
    const replay=async dual=>{
      await p.click(selector('review'));
      await p.waitForFunction(b=>{
        const d=document.querySelector('#review');
        return d.open&&d.querySelector('[data-rv=flag0]')?.dataset.status==='matched'&&
         (!b||d.querySelector('[data-rv=flag1]')?.dataset.status==='matched')&&
         d.querySelector('[data-rv=world]')?.width>300;
      },dual,{timeout:45000});
      assert.equal(await p.inputValue('#review [data-rv=align]'),'entry');
      await shot(dual?'aligned':'replay');
      if(touch)await p.tap('#review [data-rv=close]');else await p.keyboard.press('Escape');
      await p.locator('#review').waitFor({state:'hidden'});
      assert.ok((await state()).paused);
    };
    async function drive(id){
      const sequence=[];
      await down('forward');
      await goal(15);await raw(id+'-drive');
      // Follow the visible hints with 16 ticks of reaction time in simulation.
      // No solver state, advance, camera or event injection hooks.
      let last='forward',held='forward',s;
      for(let i=0;i<18;i++){
        await p.waitForFunction(last=>{
          const s=window.roadsterLab.getSchool();
          return s.status!=='running'||document.querySelector('.jump-run').dataset.cue!==last;
        },last,{timeout:45000});
        const cue=await p.locator('.jump-run').getAttribute('data-cue');
        s=await read();if(s.status!=='running')break;
        last=cue;
        sequence.push([cue,s.steps,s.distanceM]);
        await p.waitForFunction(k=>{
          const s=window.roadsterLab.getSchool();return s.steps>=k||s.status!=='running';
        },s.steps+16);
        if(held){await up(held);held=null;}
        if(cue==='flight'||cue==='land')await press(cue);
        else if(cue==='forward'||cue==='brake'){await down(cue);held=cue;}
        if(cue==='flight'){await goal(66);await raw(id+'-gate');}
        if(cue==='land'){await goal(104);await raw(id+'-descent');}
      }
      if(held)await up(held);
      s=await read();
      await shot(id+'-score');
      assert.equal(s.status,'completed',JSON.stringify({s,sequence}));
      assert.ok(s.pressureBar>50&&s.usedWh<320&&s.externalKg===0);
      assert.ok(s.steps>1000&&s.exit&&s.rollout);
      assert.equal(s.id,id);
      await checkView();
      const file=await download(selector('save'));
      const [record]=parseExperimentArchive(file.bytes.toString());
      assert.equal(record.stepCount,s.steps);
      const tape=buildTape(record);
      assert.equal(tape.verdict.status,'matched');
      const close=p.locator('[data-export=close]:visible');
      if(await close.count())await close.last().click();
      check('Driver followed the visual cues, rolled out and stopped. Matched the saved fixed-step run.',
        {id,sequence,steps:s.steps,timeS:s.timeS,missM:s.errorM,usedWh:s.usedWh,usedKg:s.usedKg,
          pressureBar:s.pressureBar,contact:s.touchdown,record:packed(id,record)});
    }

    await launch(touch?'?view=jump&surface=wet':'');
    let original;
    if(touch){
      await ready();
      for(const [width,height] of [[320,640],[568,320],[390,844]]){
        await p.setViewportSize({width,height});await wait(250);
        await shot('screen-'+width);await checkView();
      }
      assert.equal((await read()).id,'wet');
      check('Direct wet link and unobstructed compact controls');
      await drive('wet');await replay(false);
    }else{
      original=await live();
      await p.click('[data-menu-page=experiments]');await shot('training');
      await p.click('#start-jump');await ready();await shot('grid');await checkView();
      await down('forward');await goal(6);await press('pause');await up('forward');
      const step=(await read()).steps;
      await wait(400);assert.equal((await read()).steps,step);
      await press('pause');await down('forward');await goal(71);await up('forward');
      const miss=await read();
      assert.equal(miss.status,'failed');assert.equal(miss.reason,'low');
      await shot('miss');await press('reset');
      assert.equal((await read()).steps,0);
      check('Pause, deliberate missed gate and clean retry',{step,miss:miss.reason});
      await drive('dry');
      await press('reset');await p.click(selector('wet'));await ready();
      await shot('night');await drive('wet');await replay(true);
      check('Compared dry and wet at the first gate after both tracks matched');
    }
    await press('exit');await p.waitForSelector('#game-menu:visible');
    assert.equal(await read(),null);
    if(original)assert.deepEqual(await live(),original);
    check('Left practice and returned to the original car');
  },touch?{width:390,height:844,touch,locale:'en-US'}:{});
}
