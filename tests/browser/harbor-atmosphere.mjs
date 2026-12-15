// Independent WebGL 2 regression for the deployed city modules. The in-memory
// HTML host gives the renderer a clean viewport without the game's HUD or bloom.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {session,channel} from './session.mjs';

const root=new URL(process.env.HOST_URL||'http://127.0.0.1:8210/');
root.search='';root.hash='';
if(root.pathname.endsWith('.html'))root.pathname=root.pathname.slice(0,root.pathname.lastIndexOf('/')+1);
if(!root.pathname.endsWith('/'))root.pathname+='/';
const host=new URL('harbor-light-test.html',root);
const out=process.env.HARBOR_OUTPUT||'.runtime/harbor-atmosphere';
await session('harbor-atmosphere',import.meta.url,async({p:page,report:run,check})=>{
  const errors=run.errors;
  await page.route(host.href,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Harbor optics</title>'}));
  await page.goto(host.href);
  assert.equal(await page.evaluate(async()=>(await import('./model-build.js')).MODEL_BUILD_ID),run.modelBuildId);
  const result=await page.evaluate(async()=>{
    const [T,{createEnvironment},{RoadsterSim}]=await Promise.all([
      import('./vendor/three.module.js'),import('./city-environment.js'),import('./physics.js')
    ]);
    const renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
    const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
    const gpu=gl.getParameter(info?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);
    renderer.setSize(1200,675);
    renderer.toneMapping=T.ACESFilmicToneMapping;
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,16/9,.07,2300);
    const city=createEnvironment(scene,renderer,new RoadsterSim().getWorldGeometry(),camera);
    await city.ready;
    city.setQuality('high');city.setWeatherPreset('wet-night');
    const position=(eye,target)=>{
      camera.position.fromArray(eye);camera.lookAt(...target);camera.updateMatrixWorld(true);
      city.update(0,camera.position,true);
    };

    // Near-parallel interior ray at pixel (896,167) on the original 1200x675
    // frame. A sign flip used to reach 65504 before bloom. Sweep every pixel
    // because subpixel rounding varies with the graphics driver.
    const eye=[-416,16,-616],target=[-457,1,-762];
    position(eye,target);
    city.updateReflections(0,camera.position);
    const reflection=city.stats.renderBudget.wetRoadReflection.plane;
    const hdr=new T.WebGLRenderTarget(1200,675,{type:T.HalfFloatType});
    const pixels=new Uint16Array(hdr.width*hdr.height*4);
    renderer.setRenderTarget(hdr);renderer.render(scene,camera);
    renderer.readRenderTargetPixels(hdr,0,0,hdr.width,hdr.height,pixels);
    let nonFinite=0,peak=0,idx=0;
    for(let i=0;i<pixels.length;i++){
      if((i&3)===3)continue;
      const magnitude=pixels[i]&0x7fff;
      if(magnitude>=0x7c00)nonFinite++;
      else if(magnitude>peak){peak=magnitude;idx=i>>2;}
    }
    const windows={eye,target,nonFinite,peak:T.DataUtils.fromHalfFloat(peak),
      peakAt:[idx%hdr.width,hdr.height-1-Math.floor(idx/hdr.width)],reflection};
    renderer.setRenderTarget(null);hdr.dispose();

    // Keep the original dome, lights, water geometry and material. Removing
    // the local city reveals both sides of the ocean-to-sky transition.
    const water=city.root.children.find(o=>o.material?.name==='Harbor / water'&&o.geometry.boundingSphere.radius>2000);
    if(!water)throw Error('Missing open harbor');
    const sea=water.clone();scene.add(sea);city.root.visible=false;
    const w=728,h=448;
    renderer.setSize(w,h);
    camera.fov=49;camera.aspect=w/h;camera.updateProjectionMatrix();city.resize();
    const sample=visible=>{
      sea.visible=visible;
      renderer.render(scene,camera);
      const rgba=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba;
    };
    const coast=[];
    for(const preset of ['wet-night','clear-day','dusk']){
      city.setWeatherPreset(preset==='wet-night'?'wet-night':'clear-day');
      city.setDusk(preset==='dusk');
      for(const rain of [false,true]){
        city.setPrecipitation(rain);
        for(const height of [55,216,359]){
          // A level lens looking due -Z makes camera depth a function of
          // pixel row. The chosen 1450..1700 m band is before the mesh edge
          // at 1723 m. A near-water control excludes a blank or missing pass.
          position([-534,height,-597],[-534,height,-1197]);
          const a=sample(true),b=sample(false);
          let count=0,maximum=0,sum=0,near=0;
          for(let y=0;y<h/2;y++){
            const depth=(height+5)*camera.projectionMatrix.elements[5]/(1-(2*y+1)/h);
            const control=height===55&&depth>=215&&depth<510;
            if(!control&&(depth<1450||depth>1700))continue;
            for(let i=4*y*w;i<4*(y+1)*w;i++){
              if((i&3)===3)continue;
              const delta=Math.abs(a[i]-b[i]);
              if(control)near=Math.max(near,delta);
              else{count++;maximum=Math.max(maximum,delta);sum+=delta;}
            }
          }
          coast.push({preset,rain,height,count,maximum,mean:+(sum/count).toFixed(6),control:height===55?near:null});
        }
      }
    }
    scene.remove(sea);city.dispose();renderer.dispose();
    return {gpu,windows,coast,glError:gl.getError()};
  });
  // Closed-night fixtures are single-digit in linear light. Allow generous
  // headroom for material changes and three display codes at the distant seam.
  const checks={
    clean:!errors.length&&result.glError===0,
    bounded:result.windows.nonFinite===0&&result.windows.peak>1&&result.windows.peak<32,
    water:result.windows.reflection?.water==='outer-harbor'&&result.windows.reflection.weight>.75,
    seam:result.coast.every(s=>s.count>0&&s.maximum<=3&&s.mean<.1),
    control:result.coast.every(s=>s.control===null||s.control>8)
  };
  const status=Object.values(checks).every(Boolean)?'passed':'failed';
  const driverSha256=createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex');
  const report={status,checks,url:root.origin+root.pathname,channel,version:run.browserVersion,modelBuildId:run.modelBuildId,driverSha256,...result,errors};
  mkdirSync(out,{recursive:true});
  writeFileSync(join(out,'harbor-atmosphere.json'),JSON.stringify(report,null,2)+'\n');
  console.log(status,checks,result.gpu,'HDR peak',result.windows.peak,'max seam',Math.max(...result.coast.map(x=>x.maximum)),out);
  assert.equal(status,'passed','See harbor-atmosphere.json for the measured channels');
  check('Linear HDR windows, outer harbor reflection, coastal edge continuity',{checks,...result});
},{width:1200,height:675});
