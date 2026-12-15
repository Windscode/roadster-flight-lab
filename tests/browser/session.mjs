import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';
import {MODEL_VERSION} from '../../dist/vehicle-models.js';

export const root=new URL(process.env.HOST_URL||'http://127.0.0.1:8210/');
export const channel=process.env.BROWSER_CHANNEL||'msedge';
export const results=process.env.RFL_QA_ROOT||'.runtime/browser-acceptance';
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

// No setter hooks, scripted poses or alternate renderer. Every case starts
// with a fresh profile. Inputs go through the same UI as a player's actions.
export async function session(name,script,work,{width=1440,height=900,locale='zh-CN',touch=false,webgl=true}={}){
 const folder=join(results,name);
 mkdirSync(folder,{recursive:true});
 const path=file=>join(folder,file);
 const write=(file,value)=>writeFileSync(path(file),JSON.stringify(value,null,2)+'\n');
 const report={name,status:'running',modelBuildId:MODEL_BUILD_ID,modelVersion:MODEL_VERSION,
   driver:script.split('/').at(-1),driverSha256:hash(readFileSync(new URL(script))),
   supportSha256:hash(readFileSync(new URL(import.meta.url))),startedAt:new Date().toISOString(),
   channel,width,height,locale,touch,webgl,baseURL:root.href,checks:[],errors:[],evidence:[]};
 write('report.json',report);
 const b=await chromium.launch({channel,headless:true,args:webgl?['--enable-gpu']:['--disable-webgl','--disable-gpu']});
 const p=await b.newPage({viewport:{width,height},locale,hasTouch:touch,acceptDownloads:true});
 p.setDefaultTimeout(25000);
 p.on('pageerror',e=>report.errors.push(String(e)));
 p.on('response',r=>{if(r.status()>=400)report.errors.push(r.status()+' '+r.url());});
 p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1800));});
 const wait=ms=>p.waitForTimeout(ms);
 const raw=async(label,quality=92,page=p)=>{
   const file=label+'.jpg';
   await page.screenshot({path:path(file),quality});
   report.evidence.push(file);
 };
 const shot=async label=>{await wait(250);await raw(label);};
 const packed=(label,data)=>{
   const file=label+'.json.gz',bytes=Buffer.from(JSON.stringify(data));
   writeFileSync(path(file),gzipSync(bytes,{level:8}));report.evidence.push(file);
   return {file,jsonSHA256:hash(bytes),bytes:bytes.length};
 };
 const check=(activity,metrics={})=>{
   const entry={activity,...metrics};
   report.checks.push(entry);console.log(JSON.stringify(entry).slice(0,380));
 };
 const download=async (selector,page=p)=>{
   const pending=page.waitForEvent('download');
   await page.locator(selector).first().click();
   const d=await pending;
   assert.equal(await d.failure(),null);
   const bytes=readFileSync(await d.path());
   assert.ok(bytes.length>0);
   return {name:d.suggestedFilename(),bytes,sha256:hash(bytes)};
 };
 const hold=async(k,ms)=>{await p.keyboard.down(k);try{await wait(ms);}finally{await p.keyboard.up(k);}};
 const keys=new Set();
 async function set(...desired){
   for(const k of [...keys])if(!desired.includes(k)){await p.keyboard.up(k);keys.delete(k);}
   for(const k of desired)if(!keys.has(k)){await p.keyboard.down(k);keys.add(k);}
 }
 const state=()=>p.evaluate(()=>window.roadsterLab.getState());
 const launch=async(destination='')=>{
   await p.goto(new URL(destination,root).href,{waitUntil:'domcontentloaded'});
   await p.waitForFunction(()=>window.roadsterReady||window.roadsterApp?.getState().graphics.status==='unavailable',null,{timeout:90000});
   report.runtime=await p.evaluate(async()=>{
     const gl=document.querySelector('#viewport canvas')?.getContext('webgl2');
     const ext=gl?.getExtension('WEBGL_debug_renderer_info');
     return {...window.roadsterApp.getState().graphics,modelBuildId:(await import('./model-build.js')).MODEL_BUILD_ID,
       renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null,
       viewport:[innerWidth,innerHeight],devicePixelRatio,agent:navigator.userAgent};
   });
   assert.equal(report.runtime.status,webgl?'available':'unavailable');
   assert.equal(report.runtime.modelBuildId,MODEL_BUILD_ID,'Unexpected model build served');
   await wait(650);
 };
 try{
   report.browserVersion=b.version();
   await work({p,wait,state,hold,set,raw,shot,launch,check,packed,download,report,path,write});
   assert.ok(report.checks.length>0,'No checks were run');
   assert.deepEqual(report.errors,[],'Page or resource errors');
   report.status='passed';
 }catch(error){
   report.status='failed';report.failure=error.message;
   try{await raw('error');}catch{}
   throw error;
 }finally{
   report.finishedAt=new Date().toISOString();
   write('report.json',report);await b.close();
 }
}
