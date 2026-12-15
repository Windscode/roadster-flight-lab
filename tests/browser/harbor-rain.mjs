// Browser-only shader test. Render the production rain layer against black,
// without drawing the city, so that even a rain streak behind a roof is seen.
// Measured times include the clear and the isolated draw, not a driving frame.
import assert from 'node:assert/strict';
import {session} from './session.mjs';

const host=process.argv[2]||process.env.HOST_URL||'http://127.0.0.1:8210/';
await session('harbor-rain',import.meta.url,async({p:page,report:run,check})=>{
  const errors=run.errors;
  const testPage=new URL('rain-layer-observation.html',host).href;
  await page.route(testPage,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Rain test</title>'}));
  await page.goto(testPage);
  assert.equal(await page.evaluate(async()=>(await import('./model-build.js')).MODEL_BUILD_ID),run.modelBuildId);
  const report=await page.evaluate(async()=>{
    const T=await import('./vendor/three.module.js');
    const {createPrecipitation}=await import('./harbor/rain.js');
    const {RoadsterSim}=await import('./physics.js');
    const renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
    renderer.setSize(1280,720);
    const gl=renderer.getContext(),timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const gpu=gl.getExtension('WEBGL_debug_renderer_info');
    const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,1280/720,.04,2000);
    const field=new T.DataTexture(new Uint8Array([44,44,44,255]),1,1);field.needsUpdate=true;
    const shared={harborField:{value:field},harborNight:{value:0},harborSize:{value:new T.Vector2(1280,720)},
      harborBody:{value:new T.Matrix4().makeTranslation(0,10000,0)}};
    const rain=createPrecipitation(scene,new RoadsterSim().getWorldGeometry(),shared);
    const result={gpu:gpu?gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL):null,profiles:[],pixels:{}};
    rain.setPrecipitation(true);
    result.stats={...rain.stats};
    function draw(t) {
      rain.update(t,camera.position);renderer.render(scene,camera);
    }
    function observe(x,y,z,far=100,fov=48) {
      camera.position.set(x,y,z);camera.lookAt(x,y,z+10);
      camera.far=far;camera.fov=fov;camera.updateProjectionMatrix();
    }
    observe(-200,2.56,-347);
    for(let i=0;i<16;i++)draw(i/60);
    for(const q of ['balanced','high','ultra']){
      rain.configure(q);draw(0);
      const samples=[],reps=20;
      for(let i=0;i<36&&timer;i++){
        await nextFrame();
        const query=gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
        for(let j=0;j<reps;j++)draw((j+i*reps)/120);
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        for(let tries=0;!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE);tries++){
          if(tries>300||gl.isContextLost())throw new Error('GPU timer unavailable');
          await nextFrame();
        }
        if(!gl.getParameter(timer.GPU_DISJOINT_EXT))samples.push(gl.getQueryParameter(query,gl.QUERY_RESULT)*1e-6/reps);
        gl.deleteQuery(query);
      }
      samples.sort((a,b)=>a-b);
      const pct=p=>Number(samples[Math.floor(samples.length*p)].toFixed(4));
      const {calls,triangles}=renderer.info.render;
      result.profiles.push({q,calls,triangles,reps,samples:samples.length,
        gpuMs:samples.length?{median:pct(.5),p95:pct(.95)}:null});
    }
    renderer.setSize(320,180);shared.harborSize.value.set(320,180);
    const pixels=new Uint8Array(320*180*4);
    function sample(t) {
      draw(t);gl.readPixels(0,0,320,180,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      let count=0;
      for(let j=2;j<pixels.length;j+=4)if(pixels[j]>1)count++;
      return count;
    }
    for(const [id,params] of Object.entries({
      underBridge:[200,2,-35,24,8],aboveBridge:[200,16,-35,24,8],
      inBuilding:[-550,1.66,-350,7,24],underBay:[36,2,8,8,27],
      inOpen:[-200,2,-347,8,27],atAltitude:[28,270,-546,100,48]
    })){
      observe(...params);let total=0;
      for(let j=0;j<16;j++)total+=sample(1.25+j*.093);
      result.pixels[id]=total;
    }
    // Limit the view to a short frustum inside the same moving vehicle box
    // that protects the driver, once level and once rotated by ninety degrees.
    const y=1.06;observe(-200,y,-345,1.73,19);
    for(const id of ['uncovered','cabin','rolled']){
      if(id==='cabin')shared.harborBody.value.makeTranslation(200,-.6,345);
      if(id==='rolled')shared.harborBody.value.makeRotationZ(Math.PI/2).setPosition(-200,y,-345).invert();
      let total=0;
      for(let i=0;i<48;i++)total+=sample(i*.04);
      result.pixels[id]=total;
    }
    observe(-200,2.5,-348);
    result.wrapped=[sample(0),sample(512)];
    rain.setPrecipitation(false);renderer.render(scene,camera);
    result.released={...renderer.info.memory};
    for(let i=0;i<5;i++){rain.setPrecipitation(true);draw(i);rain.setPrecipitation(false);}
    rain.dispose();renderer.render(scene,camera);
    result.toggled={...renderer.info.memory};field.dispose();
    result.finalMemory={...renderer.info.memory};
    result.error=gl.getError();renderer.dispose();return result;
  });
  console.log(JSON.stringify(report,null,2));
  assert.deepEqual(errors,[]);assert.equal(report.error,0);
  for(const profile of report.profiles)assert.equal(profile.calls,1);
  for(const id of ['underBridge','underBay','inBuilding','cabin','rolled'])assert.equal(report.pixels[id],0,id);
  for(const id of ['aboveBridge','inOpen','atAltitude','uncovered'])assert.ok(report.pixels[id]>0,id);
  assert.equal(report.wrapped[0],report.wrapped[1]);
  assert.deepEqual(report.released,report.toggled);
  assert.deepEqual(report.finalMemory,{geometries:0,textures:0});
  check('Single-pass rain, bridge masks, cabin occlusion and resource release',report);
},{width:1280,height:720});
