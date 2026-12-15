// Presentation only. Distances are in metres, +1 is screen right. There are
// no hidden physical inputs, microphone, external files or hardware changes.
const cap=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,Number.isFinite(x)?x:0));
const still={x:0,y:0,z:0};
const project=(a,x,y,z)=>a.x*x+a.y*y+a.z*z;
const VOICES=4;
export function soundscape(t,{camera,cameraMode,rain,traffic=[]}={}){
  const p=camera?.position??t.position??still;
  const m=camera?.matrixWorld?.elements;
  const right=m?{x:m[0],y:m[1],z:m[2]}:{x:-1,y:0,z:0};
  const cabin=cameraMode==='cockpit',v=cameraMode==='fixed'?still:t.velocity??still;
  const air=cap(t.relativeAirSpeedMps/47),exposure=cap(rain?.exposure);
  const passing=[];
  for(const src of traffic){
    const dx=src.position.x-p.x,dy=src.position.y-p.y,dz=src.position.z-p.z;
    const d=Math.hypot(dx,dy,dz);
    if(d>=64)continue;
    const velocity=src.velocity,speed=Math.hypot(velocity.x,velocity.z);
    if(speed<.12)continue;
    // Soft near field. Use physical velocities instead of camera cuts for
    // Doppler. The scene is not a propagation or diffraction simulation.
    const scale=1/Math.max(d,1);
    const radial=u=>cap(project(u,dx,dy,dz)*scale,-100,100);
    const ratio=cap((343+radial(v))/(343+radial(velocity)),.72,1.35);
    const near=1/(1+(d/8)**2),roll=cap(speed/12);
    const fade=cap((64-d)/18),bus=src.kind==='shuttle';
    const gain=.059*near*fade*(cabin?.44:1)*roll*(bus?1.26:1);
    passing.push({id:src.id,distanceM:d,pan:cap(project(right,dx,dy,dz)*scale,-.97,.97),
      ratio,gain,whineHz:ratio*((bus?61:84)+speed*(bus?6.6:9.2)),
      cutoffHz:ratio*((cabin?360:540)+roll*620)});
  }
  passing.sort((a,b)=>b.gain-a.gain);
  return {cabin,airGain:air**1.45*(cabin?.036:.061),airHz:140+(cabin?370:750)*air,
    rainGain:exposure*(cabin?.034:.045),dropsGain:exposure*(cabin?.055:.019),
    rainHz:cabin?1050:2450,passing:passing.slice(0,VOICES)};
}

// A loop of short band-limited rain ticks. Seed and envelope lengths are
// fixed. The two channels have independent strike times, timbres and levels.
function droplets(context,seed){
  const hz=context.sampleRate,buffer=context.createBuffer(1,Math.floor(hz*4),hz);
  const data=buffer.getChannelData(0);
  const rand=()=>((seed=(seed*16807)%2147483647)-1)/2147483646;
  for(let i=0;i<455;i++){
    const at=Math.floor(rand()*data.length),peak=.08+.62*rand()**3;
    const pitch=(740+rand()**2*4850)*2*Math.PI/hz,life=(.003+.009*rand())*hz;
    for(let j=1;j<6*life;j++){
      const env=Math.min(1,j/(hz*.0006))*Math.exp(-j/life);
      const s=.5*Math.sin(pitch*j)+.5*(2*rand()-1);
      data[(at+j)%data.length]+=peak*env*s;
    }
  }
  return buffer;
}

export function createCityAudio({context,master,noise,tone,target,gains}){
  function pan(value){
    const p=context.createStereoPanner();
    p.pan.value=value;p.connect(master);return p;
  }
  const sides=[-1,1].map((sign,i)=>{
    const wide=pan(.73*sign);
    const wind=noise(210,'lowpass',wide,.73+i*3.27);
    const rain=noise(1520,'bandpass',wide,1.37+i*3.93);
    const drops=context.createBufferSource(),mix=context.createGain();
    mix.gain.value=0;gains.push(mix);
    drops.buffer=droplets(context,4591+i*11003);
    drops.loop=true;drops.connect(mix);mix.connect(wide);drops.start();
    return {wind,rain,mix};
  });
  const cars=Array.from({length:VOICES},(_,i)=>{
    const position=pan(0);
    return {position,id:null,tyres:noise(800,'bandpass',position,.39+1.62*i),drive:tone(94,position)};
  });
  return scene=>{
    for(const {wind,rain,mix} of sides){
      target(wind.gain.gain,scene.airGain,.18);
      target(wind.filter.frequency,scene.airHz,.16);
      target(rain.gain.gain,scene.rainGain,.12);
      target(rain.filter.frequency,scene.rainHz,.15);
      target(mix.gain,scene.dropsGain,.09);
    }
    // Preserve voice identity as two cars change their distance ordering.
    for(const voice of cars)if(!scene.passing.some(c=>c.id===voice.id))voice.id=null;
    for(const src of scene.passing){
      const voice=cars.find(c=>c.id===src.id)??cars.find(c=>c.id===null);
      voice.id=src.id;
      target(voice.position.pan,src.pan,.045);
      target(voice.drive.o.frequency,src.whineHz,.05);
      target(voice.drive.gain.gain,src.gain*.12,.065);
      target(voice.tyres.filter.frequency,src.cutoffHz,.05);
      target(voice.tyres.gain.gain,src.gain,.055);
    }
    for(const c of cars)if(c.id===null){
      target(c.drive.gain.gain,0,.075);
      target(c.tyres.gain.gain,0,.075);
    }
  };
}
