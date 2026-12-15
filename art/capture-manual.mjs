// Capture the game's composed WebGL view. A guide image is an ordinary
// camera preset, with no offscreen pose or material edits.
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
const {chromium}=createRequire(new URL('../tests/browser/package.json',import.meta.url))('playwright-core');
const base=process.env.HOST_URL||'http://127.0.0.1:8210/';
const out=resolve('.runtime/manual');
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge',args:['--enable-gpu']});
const p=await browser.newPage({viewport:{width:1946,height:784},locale:'en-US'});
await p.addInitScript(()=>localStorage.setItem('roadster-quality','ultra'));
async function shoot(district,weather,preset){
  await p.goto(base+`?view=photo&format=21:9&district=${district}&weather=${weather}&shot=${preset}`,{waitUntil:'domcontentloaded'});
  await p.waitForSelector('#photo-mode[open]',{timeout:90000});
  await p.waitForTimeout(1900);
  const canvas=p.locator('#viewport canvas').first();
  console.log(district,weather,preset,await canvas.boundingBox());
  await canvas.screenshot({path:resolve(out,district+'-'+weather+'-'+preset+'.jpg'),type:'jpeg',quality:94,
    style:'#photo-mode{visibility:hidden!important}'});
}
try{
  await shoot('city','rain-night','tail');
  await shoot('waterfront','dusk','front');
  await shoot('garden','dusk','tail');
  await shoot('harbor','clear-day','low');
}finally{await browser.close();}
