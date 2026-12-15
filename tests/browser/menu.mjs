import assert from 'node:assert/strict';
import {session} from './session.mjs';

// An element that exists below another panel is not a usable control.
// Check the real hit targets, including the same header after a city visit.
const sizes=[[320,640],[360,740],[390,844],[480,320],[568,320],[640,375],[720,500],[740,540],
  [768,1024],[844,390],[1024,600],[1140,720],[1366,768],[1440,900]];
await session('menu',import.meta.url,async({p,wait,launch,shot,state,check})=>{
  await launch();
  await p.evaluate(()=>document.fonts.ready);
  const defects=[];
  const measure=async(lang,mode,sets)=>{
    for(const [width,height] of sets){
      await p.setViewportSize({width,height});await wait(145);
      const issues=await p.evaluate(()=>{
        const failures=[],menu=document.querySelector('#game-menu');
        if(menu.scrollWidth>innerWidth+1)failures.push('menu width +'+(menu.scrollWidth-innerWidth));
        if(menu.scrollHeight>innerHeight+1)failures.push('menu height +'+(menu.scrollHeight-innerHeight));
        for(const el of document.querySelectorAll('#language-select,#game-menu :is(select,button,a)')){
          const {width:w,height:h,top,left,right,bottom}=el.getBoundingClientRect();
          if(!w||!h)continue;
          const label=el.id||el.textContent.trim().replace(/\s+/g,' ').slice(0,26);
          if(top<-.5||left<-.5||right>innerWidth+.5||bottom>innerHeight+.5)failures.push('outside '+label);
          if(el.tagName!=='SELECT'&&el.scrollWidth>el.clientWidth+1)failures.push('overflow '+label);
          for(const u of [.21,.5,.79]){
            const hit=document.elementFromPoint(left+u*w,top+h/2);
            if(!el.contains(hit)){failures.push(label+' under '+(hit?.id||hit?.className||hit?.tagName));break;}
          }
        }
        return failures;
      });
      if(issues.length){
        defects.push({lang,mode,width,height,issues});
        console.log(JSON.stringify(defects.at(-1)));
      }
      if(issues.length||mode==='fresh'&&[320,568,844,1440].includes(width))
        await shot(lang+'-'+mode+'-'+width);
    }
  };
  for(const mode of ['fresh','resume']){
    if(mode==='resume'){
      await p.tap('#play-city');await wait(490);assert.equal((await state()).paused,false);
      await p.tap('#menu-btn');await p.locator('#menu-resume').waitFor();
    }
    for(const lang of ['zh','en']){
      await p.selectOption('#language-select',lang);await wait(220);
      await measure(lang,mode,sizes);
      if(mode==='fresh')continue;
      await p.setViewportSize({width:568,height:320});
      for(const page of ['tools','experiments']){
        await p.tap('[data-menu-page='+page+']');await wait(230);await shot(lang+'-'+page);
        const last=p.locator('#menu-'+page+' :is(button,a):visible').last();
        await last.scrollIntoViewIfNeeded();
        await last.click({trial:true,timeout:3000});
        assert.equal(await p.locator('#game-menu .menu-main').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      }
      await p.tap('[data-menu-page=home]');
    }
  }
  check('Fresh and paused menu controls, usable hit areas, scrolling tool and training lists',
    {sizes,locales:['zh','en'],defects});
  assert.deepEqual(defects,[]);
  await p.tap('#menu-resume');
  await p.waitForFunction(()=>!roadsterLab.getState().paused);
},{width:568,height:320,touch:true});
