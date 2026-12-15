import assert from 'node:assert/strict';
import {session} from './session.mjs';

await session('audio',import.meta.url,async({p,wait,launch,check,shot})=>{
 // Observe the two WebAudio buses *before* hardware mute/volume. A parallel
 // analyser never replaces an audio destination or alters the user's mixer.
 await p.addInitScript(()=>{
   const meters=[],connect=AudioNode.prototype.connect;
   AudioNode.prototype.connect=function(...args){
     const result=connect.apply(this,args);
     if(args[0]===this.context.destination){
       const analyser=this.context.createAnalyser();
       analyser.fftSize=4096;connect.call(this,analyser);meters.push(analyser);
     }
     return result;
   };
   window.testLevels=()=>meters.map(m=>{
     const data=new Float32Array(m.fftSize);m.getFloatTimeDomainData(data);
     let sum=0,peak=0;
     for(const x of data){sum+=x*x;peak=Math.max(peak,Math.abs(x));}
     return {state:m.context.state,rms:Math.sqrt(sum/data.length),peak};
   });
 });
 await launch();
 assert.equal(await p.evaluate(()=>window.testLevels().length),0);
 await p.click('[data-game-panel=render]');await shot('settings');
 await p.click('#sound-btn');
 await p.waitForSelector('#sound-btn[aria-checked=true]');
 await p.focus('#sound-volume');await p.keyboard.press('ArrowRight');
 assert.equal(await p.inputValue('#sound-volume'),'26');
 await p.keyboard.press('Escape');await p.click('#play-city');
 await p.waitForSelector('#drive-sound[aria-checked=true]');
 const sample=async(ms,index=0)=>{
   const rows=[],end=performance.now()+ms;
   do{rows.push(await p.evaluate(i=>window.testLevels()[i],index));await wait(35);}while(performance.now()<end);
   assert.ok(rows.every(v=>v?.state==='running'&&Number.isFinite(v.rms)&&v.peak<=1.001));
   return {maxRms:Math.max(...rows.map(r=>r.rms)),peak:Math.max(...rows.map(r=>r.peak)),windows:rows.length};
 };
 await wait(600);const still=await sample(300);
 await p.keyboard.down('w');const motor=await sample(1350);await p.keyboard.up('w');
 await p.keyboard.down('Space');const braking=await sample(1250);await p.keyboard.up('Space');
 await wait(1200);await p.keyboard.press('h');const jets=await sample(1600);
 await p.click('#drive-sound');await wait(600);const muted=await sample(500);
 assert.equal(await p.getAttribute('#drive-sound','aria-checked'),'false');
 console.log({still,motor,braking,jets,muted});
 assert.ok(motor.maxRms>1e-4&&jets.maxRms>1e-4&&braking.maxRms>1e-5);
 assert.ok(muted.maxRms<1e-6&&still.maxRms<motor.maxRms*.25);
 check('Synth buses before system output',{still,motor,braking,jets,muted});
 await p.keyboard.press('Escape');await p.click('[data-game-panel=render]');
 assert.equal(await p.getAttribute('#sound-btn','aria-checked'),'false');
 await p.click('#engineering-render [data-game-panel=radio]');
 await p.click('#radio-play');
 await p.waitForFunction(()=>document.querySelector('#car-radio-audio')?.currentTime>.5);
 const first=await p.inputValue('#radio-track');
 await p.click('#radio-next');
 await p.waitForFunction(()=>document.querySelector('#car-radio-audio')?.currentTime>.6);
 const next=await p.inputValue('#radio-track');
 assert.notEqual(next,first);
 const radio=await sample(1300,1);
 await p.check('#radio-muted');await wait(500);const silence=await sample(380,1);
 assert.ok(radio.maxRms>1e-6&&silence.maxRms<1e-7);
 await p.click('#radio-play');
 await p.waitForFunction(()=>document.querySelector('#car-radio-audio').paused);
 check('Bundled music playback, track selection and mute',{first,next,radio,silence});
});
