// Alternating cold profiles on an identical in-memory loopback host.
// Do not use the in-game HUD for cross-release comparisons. Its exclusions
// and averaging rules changed. Keep every requestAnimationFrame interval.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {extname,join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {files,verifyBuild} from '../../scripts/publication.mjs';
import {channel,hash,results} from './session.mjs';

const source=verifyBuild(),prior={
  modelVersion:'1.4.0',modelBuildId:'c8807307951504b72df39d5f0a2ea34b3f5b059149633b5b23adc6702dc57fe7',
  sourceCommit:'4028dc8f579184637baf224d9b8a1428c2496457'
};
const profiles={A:prior,B:{...source,sourceCommit:null}};
const folder=join(results,'compare');
mkdirSync(folder,{recursive:true});
const save=(file,data)=>writeFileSync(join(folder,file),data);
const git=(args,input)=>{
  const r=spawnSync('git',args,{input,windowsHide:true,maxBuffer:200*1024*1024});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error('Historical Git data unavailable. Fetch v1.4.0. '+r.stderr);
  return r.stdout;
};
function baseline(){
  const list=git(['ls-tree','--full-tree','-r','-z',prior.sourceCommit,'--','dist/']).toString().split('\0').filter(Boolean);
  const items=list.map(row=>row.match(/^100\d+ blob ([a-f0-9]{40})\tdist\/(.+)$/)).filter(Boolean);
  assert.equal(items.length,list.length);
  const raw=git(['cat-file','--batch'],items.map(([,sha])=>sha+'\n').join(''));
  const store=new Map();let pos=0;
  for(const [,sha,name] of items){
    const end=raw.indexOf(10,pos);
    const [id,type,size]=raw.subarray(pos,end).toString().split(' ');
    assert.equal(id,sha);assert.equal(type,'blob');
    const bytes=raw.subarray(end+1,end+1+Number(size));
    store.set('/'+name,bytes);pos=end+Number(size)+2;
  }
  assert.equal(pos,raw.length);
  assert.ok(store.get('/model-build.js').includes(prior.modelBuildId));
  return store;
}
const data={A:baseline(),B:new Map(files('dist').map(path=>[path.slice(4),readFileSync(path)]))};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml',
  '.woff2':'font/woff2','.webp':'image/webp','.glb':'model/gltf-binary','.m4a':'audio/mp4','.mp3':'audio/mpeg','.jpg':'image/jpeg','.png':'image/png','.md':'text/plain'};
for(const key of ['A','B'])data[key].set('/deployment.json',Buffer.from(JSON.stringify({application:'roadster-flight-lab',...profiles[key]})));
let active,startup;
const server=createServer((req,res)=>{
  let path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(path==='/')path='/index.html';
  const body=data[active]?.get(path);
  if(!body){res.writeHead(404);res.end();return;}
  if(startup&&req.method==='GET'){
    startup.requests++;
    startup.bodyBytes+=body.length;
    if(!startup.paths.has(path))startup.uniqueBytes+=body.length;
    startup.paths.add(path);
  }
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-cache','Content-Length':body.length});
  res.end(req.method==='HEAD'?undefined:body);
});
await new Promise((resolve,reject)=>server.on('error',reject).listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/';
const dims={width:1440,height:900},round=x=>Number(x.toFixed(3));
const pct=(data,q)=>data.slice().sort((a,b)=>a-b)[Math.max(0,Math.ceil(q*data.length)-1)];
const count=Number(process.env.RFL_COMPARISON_PAIRS??2);
assert.ok(Number.isInteger(count)&&count>=1&&count<=10);
const report={name:'compare',status:'running',...source,channel,...dims,driver:'compare.mjs',
  driverSha256:hash(readFileSync(new URL(import.meta.url))),supportSha256:hash(readFileSync(new URL('./session.mjs',import.meta.url))),
  startedAt:new Date().toISOString(),profiles,checks:[],errors:[],evidence:[],
  protocol:'Alternating fresh browser processes, loopback in-memory assets, visible document. Default city, balanced, DPR 1. Start after 1.8 s driving warm-up. W 1050 ms, brake to a stop for 2300 ms, H, E 2900 ms, coast 1000 ms, L then 7600 ms. Unfiltered rAF timestamps. Input and GPU scheduling are asynchronous. hostAtReady counts all successful uncompressed GET bodies dispatched by the loopback host up to observed readiness, including main HTML and worker fetches. resourceBodyBytes covers completed document resource entries. Initialization excludes WAN. GPU driver caches persist across runs.'};
const persist=()=>save('report.json',JSON.stringify(report,null,2)+'\n');
async function measure(key,run){
  active=key;
  startup={requests:0,bodyBytes:0,uniqueBytes:0,paths:new Set()};
  const b=await chromium.launch({channel,headless:true,args:['--enable-gpu']});
  try{
    const p=await b.newPage({viewport:dims,locale:'zh-CN'});
    p.on('pageerror',e=>report.errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400)report.errors.push(r.status()+' '+r.url());});
    p.on('console',msg=>{if(msg.type()==='error')report.errors.push(msg.text().slice(0,300));});
    p.setDefaultTimeout(90000);
    // Module graphs can exceed the document resource timeline capacity.
    // Count responses on the host too, including workers and the document.
    await p.addInitScript(()=>{
      performance.setResourceTimingBufferSize(4096);
      window.capacityExceeded=false;
      performance.addEventListener('resourcetimingbufferfull',()=>{window.capacityExceeded=true;});
    });
    await p.goto(url,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.roadsterReady===true);
    const {paths,...counts}=startup;startup=null;
    const start=await p.evaluate(async()=>{
      const observedReadyMs=performance.now(),entries=performance.getEntriesByType('resource');
      const gl=document.querySelector('#viewport canvas').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
      return {readyAfterMs:window.roadsterApp.getState().graphics.readyAfterMs,observedReadyMs,
        renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null,modelBuildId:(await import('./model-build.js')).MODEL_BUILD_ID,
        resourceEntries:entries.length,capacityExceeded:window.capacityExceeded,
        resourceBodyBytes:entries.reduce((s,e)=>s+e.encodedBodySize,0)};
    });
    start.hostAtReady={...counts,uniquePaths:paths.size};
    assert.equal(start.capacityExceeded,false);
    assert.ok(start.resourceEntries>0&&counts.bodyBytes>=counts.uniqueBytes&&counts.uniqueBytes>0);
    assert.equal(start.modelBuildId,profiles[key].modelBuildId);
    const wait=t=>p.waitForTimeout(t);
    await wait(1100);
    if(run===0){
      const file=key+'-menu.jpg';
      save(file,await p.screenshot({type:'jpeg',quality:92}));report.evidence.push(file);
    }
    await p.click('#play-city');await wait(1800);
    const sample=()=>p.evaluate(()=>{
      const {position,velocity,mode,simTime,contactCount,paused,fault,quality}=window.roadsterLab.getState();
      return {position,speedMps:Math.hypot(velocity.x,velocity.y,velocity.z),mode,simTime,contactCount,paused,fault,quality};
    });
    const ground=await sample();
    assert.equal(ground.quality,'balanced');assert.ok(!ground.paused&&!ground.fault);
    await p.evaluate(()=>{
      const times=[];let frame;
      function tick(t){times.push(t);frame=requestAnimationFrame(tick);}
      frame=requestAnimationFrame(tick);
      window.endFrameLog=()=>{cancelAnimationFrame(frame);return times;};
    });
    const hold=async(k,t)=>{await p.keyboard.down(k);await wait(t);await p.keyboard.up(k);};
    await hold('w',1050);await hold('Space',2300);const takeoff=await sample();
    assert.ok(takeoff.contactCount===4&&Math.abs(takeoff.speedMps)<.2&&takeoff.position.z<-327,'Brake before the bridge');
    await p.keyboard.press('h');await hold('e',2900);
    await wait(1000);const air=await sample();await p.keyboard.press('l');await wait(7600);
    const stamps=await p.evaluate(()=>window.endFrameLog());
    const end=await sample();
    const dt=stamps.slice(1).map((t,i)=>round(t-stamps[i]));
    assert.ok(dt.length>100&&dt.every(v=>Number.isFinite(v)&&v>=0));
    assert.ok(air.mode==='hover'&&air.position.y>12&&air.position.z<-326&&!air.fault,'Did not leave ground');
    assert.ok(end.contactCount>=3&&!end.fault,'Landing did not finish');
    const intervals=key+'-'+(run+1)+'.json.gz';
    save(intervals,gzipSync(JSON.stringify(dt),{level:8}));report.evidence.push(intervals);
    const measure={key,run:run+1,browserVersion:b.version(),...start,ground,takeoff,air,end,intervals,
      frames:dt.length,durationMs:round(stamps.at(-1)-stamps[0]),medianMs:pct(dt,.5),p95Ms:pct(dt,.95),p99Ms:pct(dt,.99),
      longestMs:Math.max(...dt),over16ms:dt.filter(v=>v>1000/60).length,over50ms:dt.filter(v=>v>50).length};
    report.checks.push(measure);persist();
    console.log(key,run+1,measure.frames,measure.medianMs,measure.p95Ms,measure.longestMs,round(start.readyAfterMs));
  }finally{await b.close();}
}
try{
  persist();
  for(let run=0;run<count;run++)for(const key of (run%2?'BA':'AB'))await measure(key,run);
  assert.deepEqual(report.errors,[]);
  assert.equal(new Set(report.checks.map(t=>t.renderer)).size,1);
  assert.deepEqual(verifyBuild(),source);
  report.status='passed';
}catch(error){report.status='failed';report.failure=error.message;throw error;}
finally{server.close();report.finishedAt=new Date().toISOString();persist();}
