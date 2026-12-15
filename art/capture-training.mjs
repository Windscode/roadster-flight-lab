// Four real in-game views used in the training menu. Does not set physics
// state or invoke a special renderer. Review the unretouched JPEGs before use.
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';

const {chromium}=createRequire(new URL('../tests/browser/package.json',import.meta.url))('playwright-core');
const base=process.env.HOST_URL||'http://127.0.0.1:8210/';
const out=resolve('.runtime/training-covers');
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge',args:['--enable-gpu']});
const p=await browser.newPage({viewport:{width:864,height:486},locale:'zh-CN'});
await p.addInitScript(()=>localStorage.setItem('roadster-quality','high'));
const ready=()=>p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
const wait=ms=>p.waitForTimeout(ms);
async function load(view=''){
  await p.goto(base+view,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.roadsterReady,null,{timeout:90000});
  await ready();await wait(900);
}
async function begin(district,weather){
  await load();
  await p.selectOption('#launch-district',district);
  await p.selectOption('#launch-weather',weather);
  await wait(200);await ready();await p.click('#play-city');await ready();await wait(650);
}
async function capture(label){
  const file=resolve(out,label+'.jpg');
  await p.screenshot({type:'jpeg',quality:91,path:file,style:'#app>:not(#viewport),body>:not(#app){visibility:hidden!important}'});
  console.log(file,await p.evaluate(()=>{const {position,scenario}=window.roadsterLab.getState();return {scenario,position};}));
}
try{
  if(!process.argv.includes('--jump-only')){
  await load();
  await p.selectOption('#launch-weather','dusk');await wait(200);await ready();
  await p.click('[data-menu-page=experiments]');await p.click('[data-scenario=free]');
  await ready();await wait(530);
  await p.keyboard.press('h');await p.keyboard.down('e');
  await p.waitForFunction(()=>window.roadsterLab.getState().position.y>16);
  await p.keyboard.up('e');await wait(350);await capture('lift');
  if(process.argv.includes('--lift-only'))process.exitCode=0;
  else {
  await load('?view=tower');
  await capture('gate');
  await p.keyboard.press('h');await wait(120);await p.keyboard.down('e');
  await p.waitForFunction(()=>window.roadsterLab.getState().position.y>36.6);
  await p.keyboard.up('e');await wait(600);
  await capture('tower');
  await begin('city','wet-night');await p.keyboard.down('w');
  await p.waitForFunction(()=>window.roadsterLab.getState().forwardSpeedKmh>70);
  await p.keyboard.up('w');await capture('route');
  }
  }
  if(!process.argv.includes('--lift-only')){
    await load('?view=jump');
    const at=d=>p.waitForFunction(x=>window.roadsterLab.getSchool().distanceM>=x,d);
    await p.keyboard.down('w');await at(41);await p.keyboard.press('h');await p.keyboard.up('w');
    await at(68);await p.keyboard.press('p');await wait(200);await capture('jump');
  }
}finally{await browser.close();}
