// Real WebGL 2, a fresh browser profile and the game's 5 + 150 s recorder.
// Only the public menus, keyboard, and read-only telemetry are used.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const url=process.env.HOST_URL||'http://127.0.0.1:8210/';
const channel=process.env.BROWSER_CHANNEL||'msedge';
const quality=process.env.HARBOR_QUALITY||'balanced';
const weather=process.env.HARBOR_WEATHER||'wet-night';
const out=process.env.HARBOR_OUTPUT||'.runtime/harbor-drive';
mkdirSync(out,{recursive:true});
const hash=data=>createHash('sha256').update(data).digest('hex');
const driverSha256=hash(readFileSync(new URL(import.meta.url)));
const file=name=>join(out,name);
const save=(name,value,spacing=0)=>writeFileSync(file(name),JSON.stringify(value,null,spacing)+'\n');
const round=(value,places=3)=>Number(value.toFixed(places));

// A continuous reference line through the four left bends. The target is
// sampled at roughly 0.5 m, independently of the browser's simulation clock.
function route(){
  const points=[],turns=[];
  function leg(x,z,quarter,metres,centerX,centerZ){
    const heading=quarter*Math.PI/2;
    for(let d=0;d<metres;d+=.5)points.push({
      x:x+d*Math.sin(heading),z:z+d*Math.cos(heading),
      speed:5.3+.5*Math.min(6,Math.max(0,metres-d-4))
    });
    for(let i=0;i<32;i++){
      const a=heading+i*Math.PI/64;
      points.push({x:centerX-10*Math.cos(a),z:centerZ+10*Math.sin(a),speed:5.3});
    }
    turns.push(points.length);
  }
  leg(-200,-390,0,247.5,-190,-142.5);
  leg(-190,-132.5,1,280,90,-142.5);
  leg(100,-142.5,2,247.5,90,-390);
  leg(90,-400,3,280,-190,-390);
  // The first loop takes about 140 s. Keep driving until capture completes.
  points.push(...points.slice(0,560));
  return {points,turns};
}
const path=route();
const keys=new Set(),samples=[],errors=[],scripts=[];
const browser=await chromium.launch({channel,headless:true,args:['--enable-gpu']});
const page=await browser.newPage({viewport:{width:1280,height:720},locale:'zh-CN',deviceScaleFactor:1});
page.setDefaultTimeout(45000);
page.on('pageerror',err=>errors.push(err.message));
page.on('console',message=>{if(message.type()==='error')errors.push(message.text().slice(0,800));});
page.on('response',response=>{
  const resource=new URL(response.url());
  if(resource.origin!==new URL(url).origin||response.request().resourceType()!=='script'||!response.ok())return;
  const name=resource.pathname;
  // Retain the identity of the bytes actually served, even for a local tree
  // that is changing while a three-minute test is in progress.
  scripts.push(response.body().then(data=>[name,hash(data)]).catch(()=>[name,null]));
});
const wait=ms=>page.waitForTimeout(ms);
const screenshot=tag=>page.screenshot({path:file(tag+'.png')});
async function enter(){
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.roadsterReady||window.roadsterApp?.getState().graphics.status==='unavailable',null,{timeout:120000});
  const status=await page.evaluate(()=>window.roadsterApp.getState().graphics);
  assert.equal(status.status,'available',status.reason||'WebGL 2 unavailable');
  await page.selectOption('#launch-weather',weather);
  await page.click('[data-game-panel="render"]');
  if(await page.inputValue('#quality')!==quality)await page.selectOption('#quality',quality);
  await page.keyboard.press('Escape');
  await page.click('#play-city');
  await page.waitForFunction(()=>window.roadsterLab?.getState().paused===false,null,{timeout:120000});
  await page.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:120000});
  await page.keyboard.press('Escape');
  await page.click('[data-game-panel="render"]');
  const diagnostics=page.locator('#render-diagnostics');
  if(!await diagnostics.evaluate(el=>el.open))await diagnostics.locator(':scope > summary').click();
  await page.click('#benchmark-route-start');
  await page.waitForFunction(()=>window.roadsterLab.getState().paused);
  await wait(400);
  await screenshot('start');
  await page.keyboard.press('Escape');
  await page.click('[data-game-panel="render"]');
  if(!await diagnostics.evaluate(el=>el.open))await diagnostics.locator(':scope > summary').click();
  await page.click('#performance-route-capture');
  await page.waitForFunction(()=>window.roadsterLab.getState().paused===false);
}
async function controls(desired){
  for(const key of keys)if(!desired.includes(key)){
    await page.keyboard.up(key);keys.delete(key);
  }
  for(const key of desired)if(!keys.has(key)){
    await page.keyboard.down(key);keys.add(key);
  }
}
function readCar(){
  const d=window.roadsterLab.getState();
  return {t:d.simTime,x:d.position.x,z:d.position.z,y:d.position.y,
    speed:Math.hypot(d.velocity.x,d.velocity.z),yaw:d.headingDeg,
    steer:d.steeringCentreDeg,contacts:d.contactCount,paused:d.paused,
    rigid:d.rigidContactCount,fault:d.fault};
}
async function drive(){
  let i=0,previous=0;
  const started=Date.now();
  while(Date.now()-started<240000){
    const sample=await page.evaluate(readCar);
    samples.push(sample);
    const {t,x,z,speed,yaw,steer}=sample;
    if(t>=158||sample.paused||sample.fault||sample.rigid)break;
    // Pursue a point 4.4 m ahead with the vehicle's positive-left convention.
    while(i<path.points.length-1&&Math.hypot(x-path.points[i].x,z-path.points[i].z)<4.4)i++;
    const target=path.points[i],angle=Math.atan2(target.x-x,target.z-z)-yaw*Math.PI/180;
    const distance=Math.max(2,Math.hypot(target.x-x,target.z-z));
    const request=Math.atan2(2*2.84*Math.sin(angle),distance)*180/Math.PI;
    const desired=[];
    if(speed>target.speed+1.1)desired.push('Space');
    else if(speed<target.speed-.07)desired.push('w');
    if(Math.abs(request)>.42&&Math.abs(steer)<Math.abs(request)*1.06)desired.push(request>0?'a':'d');
    Object.assign(sample,{keys:desired,goal:i,requestedSteering:request});
    await controls(desired);
    if(t>=previous+10){
      console.log('sim',round(t,1),'s, x/z',round(x,2),round(z,2),'m,',round(speed*3.6,1),'km/h');
      previous=t;
    }
    await wait(28);
  }
  await controls([]);
}
function summary(capture,resources){
  const {metadata:m,summary:s,warmup}=capture;
  const trace=samples.filter(sample=>sample.goal!==undefined);
  const turns=path.turns.map((goal,index)=>{
    const crossing=trace.find(sample=>sample.goal>=goal&&
      Math.abs(Math.sin((sample.yaw-(index+1)*90)*Math.PI/360))<.035);
    return crossing?[round(crossing.t),round(crossing.x),round(crossing.z),round(crossing.yaw,1)]:null;
  });
  let length=0,lastKeys='',previousTime=-1;
  const trajectory=[],changes=[];
  for(const [index,sample] of trace.entries()){
    const {t,x,z,yaw,speed}=sample;
    if(index)length+=Math.hypot(x-trace[index-1].x,z-trace[index-1].z);
    const nextKeys=sample.keys.join('+');
    if(nextKeys!==lastKeys){changes.push([round(t),nextKeys]);lastKeys=nextKeys;}
    if(t-previousTime>=.25){
      trajectory.push([round(t),round(x,2),round(z,2),round(yaw,1),round(speed,2)]);
      previousTime=t;
    }
  }
  const noFaults=samples.every(row=>!row.rigid&&!row.fault&&!row.paused);
  const lastTime=capture.frames.at(-1)?.simTime;
  const onRoute=turns.every(turn=>turn&&turn[0]<=lastTime);
  const passed=!!(capture.complete&&warmup.elapsedMs>=5000&&capture.elapsedMs>=150000&&
    s.activeDriving&&s.samples&&onRoute&&noFaults&&
    !capture.comparisonConditionsChanged&&!errors.length&&m.route==='weave-canal-loop-38'&&
    m.quality===quality&&m.weatherPreset===weather&&m.context==='city'&&
    resources.some(([name])=>name.endsWith('/harbor/scene.js'))&&resources.every(([,id])=>id));
  return {
    status:passed?'passed':'failed',protocol:'roadster.harbor-drive.v1',
    scope:'One active headless browser run. Keyboard pursuit of the Weave and South Quay loop, including four corners and a final partial straight. Results depend on device, browser and other workloads.',
    driverSha256,
    servedScriptsSha256:hash(JSON.stringify(resources)),scripts:resources.length,
    runtime:{modelVersion:m.modelVersion,modelBuildId:m.modelBuildId,sourceIdentityStatus:m.sourceIdentityStatus,
      sourceCommit:m.sourceCommit,sourceTree:m.sourceTree},
    channel,device:m.device,quality:m.quality,weather:m.weatherPreset,route:m.route,
    resolution:m.resolution,view:m.camera.mode,graphicsStartup:m.graphicsStartup,
    startedAt:capture.startedAt,endedAt:capture.endedAt,complete:capture.complete,
    changed:capture.comparisonConditionsChanged,
    warmup:{elapsedMs:warmup.elapsedMs,raf:warmup.summary.rafFrameTime},
    steady:{elapsedMs:capture.elapsedMs,raf:s.rafFrameTime,gpu:s.gpuExecution,
      discardedGpuQueries:capture.gpuDisjointDiscarded,longFrames:s.longFrames,
      population:s.population,renderPixels:s.renderPixels},
    sampledPoses:samples.length,sampledDistanceM:round(length,2),noFaults,
    turns:{columns:['simTimeS','xM','zM','headingDeg'],rows:turns},
    trajectory:{columns:['simTimeS','xM','zM','headingDeg','speedMps'],rows:trajectory},
    requests:{columns:['observedSimTimeS','desiredKeys'],rows:changes,
      scope:'Changed keyboard requests immediately after each listed telemetry sample. Browser event delivery is asynchronous.'},
    errors
  };
}

try{
  await enter();
  await drive();
  const raw=await page.evaluate(()=>JSON.stringify(window.roadsterLab.getPerformance()));
  writeFileSync(file('performance.json'),raw);
  const capture=JSON.parse(raw).capture;
  assert.ok(capture,'Missing performance capture');
  await page.keyboard.down('Space');await wait(1400);await page.keyboard.up('Space');
  await screenshot('end');
  const resources=(await Promise.all(scripts)).sort(([a],[b])=>a.localeCompare(b,'en'));
  save('scripts.json',resources,2);
  const report=summary(capture,resources);
  save('harbor-drive.json',report);
  console.log(report.status,report.steady,report.turns.rows,out);
  assert.equal(report.status,'passed','See saved route samples and performance export');
}catch(error){
  await screenshot('error').catch(()=>{});
  throw error;
}finally{
  save('samples.json',samples);
  save('errors.json',errors,2);
  await browser.close();
}
