import assert from 'node:assert/strict';
import {session} from './session.mjs';

await session('soundscape',import.meta.url,async({p,launch,state,check,wait,shot})=>{
  // Parallel meters attached only to the game's Web Audio output. They never
  // access a microphone, change the destination or touch system volume.
  await p.addInitScript(()=>{
    const connect=AudioNode.prototype.connect,channels=[];
    AudioNode.prototype.connect=function(...args){
      const out=connect.apply(this,args);
      if(args[0]===this.context.destination&&!channels.length){
        const stereo=this.context.createChannelSplitter(2);
        connect.call(this,stereo);
        for(let i=0;i<2;i++){
          const analyser=this.context.createAnalyser();analyser.fftSize=4096;
          connect.call(stereo,analyser,i);channels.push(analyser);
        }
      }
      return out;
    };
    window.stereoLevel=()=>{
      const [a,b]=channels.map(m=>{const data=new Float32Array(m.fftSize);m.getFloatTimeDomainData(data);return data;});
      if(!a||!b)return null;
      let left=0,right=0,difference=0,peak=0;
      for(let i=0;i<a.length;i++){
        left+=a[i]**2;right+=b[i]**2;difference+=(a[i]-b[i])**2;
        peak=Math.max(peak,Math.abs(a[i]),Math.abs(b[i]));
      }
      const rms=q=>Math.sqrt(q/a.length);
      return {left:rms(left),right:rms(right),difference:rms(difference),peak};
    };
  });
  await launch();assert.equal(await p.evaluate(()=>window.stereoLevel()),null);
  await p.selectOption('#launch-district','traffic');
  await p.selectOption('#launch-weather','rain-dusk');
  await p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
  await p.click('#play-city');await p.click('#drive-sound');
  const sample=async()=>p.evaluate(()=>({level:window.stereoLevel(),mix:window.roadsterLab.getSoundscape()}));
  await p.waitForFunction(()=>window.roadsterLab.getSoundscape()?.passing.length>0);
  await wait(900);
  const outdoor=await sample();assert.ok(outdoor.mix.dropsGain>0&&outdoor.level.difference>1e-4);
  assert.ok(outdoor.mix.passing[0].ratio<1);
  check('Stereo street rain and receding traffic',outdoor);
  for(let i=0;i<5&&(await state()).cameraMode!=='cockpit';i++)await p.keyboard.press('c');
  await p.waitForFunction(()=>window.roadsterLab.getSoundscape()?.cabin);
  await wait(750);
  const cabin=await sample();
  assert.ok(cabin.mix.dropsGain>outdoor.mix.dropsGain&&cabin.mix.rainHz<outdoor.mix.rainHz);
  assert.ok(cabin.level.difference>1e-4&&cabin.level.peak<1);
  check('Interior filters and separate two-channel rain on glass',cabin);
  await shot('rain-cabin');
  await p.waitForFunction(()=>window.roadsterLab.getSoundscape()?.passing.some(x=>x.ratio>1.012&&x.distanceM<22));
  const oncoming=await sample();
  await p.keyboard.press('Escape');await wait(820);
  const silence=await sample();assert.equal(silence.mix,null);
  assert.ok(silence.level.peak<1e-6);
  check('Approach and pause',{oncoming,pausedLevels:silence.level});
  await p.click('#menu-resume');await wait(800);
  const resumed=await sample();
  assert.ok(resumed.level.left>1e-4&&resumed.level.right>1e-4);
  await p.click('#drive-sound');await wait(740);
  const off=await sample();assert.ok(off.level.peak<1e-6&&off.mix===null);
  check('Resume and mute',{resumed:resumed.level,off:off.level});
});
