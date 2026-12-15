import assert from 'node:assert/strict';
import {session,root} from './session.mjs';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';

for(const touch of [false,true]){
  const locale=touch?'en-US':'zh-CN';
  await session(touch?'manual-touch':'manual',import.meta.url,async({p,wait,launch,check,shot})=>{
    await launch();
    if(!touch)await p.click('[data-menu-page=tools]');
    const entry=p.locator((touch?'#graphics-status':'#menu-tools')+' a[href="./handbook.html"]');
    await entry.click({trial:true});
    assert.equal(await entry.getAttribute('target'),'_blank');
    await p.goto(new URL(await entry.getAttribute('href'),root).href);
    await p.waitForSelector('.steps');
    const nav=async id=>{
      await p.click(`nav a[href="#${id}"]`);
      await p.waitForSelector(`nav a[href="#${id}"][aria-current=page]`);
      if(['brakes','wing','trim','air'].includes(id))await p.waitForSelector('.demo[aria-busy=false] tbody');
      await p.evaluate(()=>document.fonts.ready);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('img')].filter(i=>i.complete&&!i.naturalWidth).map(i=>i.src)),[]);
    };
    const value=selector=>p.locator(selector).innerText();
    const row=k=>value(`tbody tr:nth-child(${k})`);
    const see=async name=>{
      await p.evaluate(()=>{window.scrollTo(0,document.querySelector('.demo').getBoundingClientRect().top+scrollY-(innerWidth<=970?116:92));});
      await shot(name);
    };
    await shot('intro');
    await p.click('summary');
    assert.ok(await p.locator('.bindings kbd').count()>=28);
    assert.equal((await value('.bindings')).includes('F8'),true);
    check('Control list and localized entry',{locale,entry:touch?'numerical':'engineering'});
    await nav('streets');await nav('brakes');
    const base=await row(4);
    assert.match(base,/32\.13.*60\.88/);
    await see('braking');
    await p.focus('#speed');await p.keyboard.press('End');
    await wait(185); // interrupt an in-flight dry/wet pair
    await p.keyboard.press('Home');await p.keyboard.press('ArrowRight');
    await p.focus('#soc');await p.keyboard.press('End');
    await p.waitForSelector('.demo[aria-busy=false] tbody');
    assert.equal(await p.inputValue('#speed'),'30');
    const entrySpeeds=(await row(2)).split('\t').slice(1).map(Number);
    assert.equal(entrySpeeds.length,2);assert.ok(entrySpeeds.every(v=>v>29&&v<=30.01));
    check('Dry/wet solver cancels obsolete results',{base,entrySpeeds,charge:await p.inputValue('#soc'),distance:await row(4)});
    await nav('wing');
    await p.focus('#speed');await p.keyboard.press('Home');
    assert.match(await row(4),/\t0\.0 N$/);
    assert.doesNotMatch(await row(3),/\t0\.0 N$/);
    await nav('air');
    await p.focus('#pressure');await p.keyboard.press('End');
    await p.focus('#tank');await p.keyboard.press('End');
    assert.match(await row(5),/17\.802.*9\.242/);
    await see('gas');
    check('Reverse flow and isolation pressure',{gas:await row(5)});
    await nav('trim');
    assert.ok(await p.isVisible('.status.good'));
    await p.focus('#capacity');await p.keyboard.press('Home');
    assert.ok(await p.isVisible('.status.warn'));await see('infeasible');
    await p.selectOption('#car','stock');
    assert.ok(await p.isVisible('.status.good'));
    check('Failed corner with two configurations',{recovered:await row(1)});
    await nav('control');await nav('sources');
    await p.waitForSelector('#references a');
    assert.ok(await p.locator('#references a').count()>=5);
    assert.ok((await value('.version')).includes(MODEL_BUILD_ID));
    await p.selectOption('#language',touch?'zh':'en');
    await p.waitForSelector('#references a');
    assert.equal(await p.getAttribute('html','lang'),touch?'zh-CN':'en');
    check('Sources, version and locale switch',{version:await value('.version')});
    for(const width of [320,568,820,1280]){
      await p.setViewportSize({width,height:width<700?640:815});
      for(const id of ['air','wing','trim','start']){
        await nav(id);
        const issues=await p.evaluate(()=>[...document.querySelectorAll('article table,article .links,article svg,article label')]
          .filter(e=>e.getBoundingClientRect().right>innerWidth+1||e.scrollWidth>e.clientWidth+1).map(e=>e.tagName));
        assert.deepEqual(issues,[]);
      }
    }
    check('Responsive illustrations, tables and inputs',{widths:[320,568,820,1280]});
  },{touch,locale,webgl:!touch,width:touch?390:1440,height:touch?844:900});
}
