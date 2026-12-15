import * as T from '../vendor/three.module.js';
import {rng} from './mesh-kit.js';
import {marineHaze} from './sea-haze.js';

function signal(name,data,n,wrap) {
  const t=new T.DataTexture(data,n,n,T.RGBAFormat,T.UnsignedByteType);
  t.name=name;t.wrapS=t.wrapT=wrap;
  t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;
  t.generateMipmaps=true;t.needsUpdate=true;
  return t;
}

// Periodic octave sum plus independent micro-grit and normal perturbations.
// G and B store high-frequency components. A stores the smoothed aggregate.
export function aggregateTexture(n=512) {
  const r=rng(5305),data=new Uint8Array(n*n*4),acc=new Float32Array(n*n);
  for(let step=n/8;step>=1;step/=2) {
    const size=n/step,samples=Float32Array.from({length:size*size},()=>r()-.5);
    const weight=step**.35;
    for(let y=0;y<n;y++){
      const row=(y/step|0)*size,next=(row+size)%(size*size);
      const g=y/step%1,v=g*g*(3-2*g);
      for(let x=0;x<n;x++) {
        const col=x/step|0,adj=(col+1)%size,f=x/step%1,u=f*f*(3-2*f);
        const a=samples[row+col]*(1-u)+samples[row+adj]*u,b=samples[next+col]*(1-u)+samples[next+adj]*u;
        acc[x+n*y]+=weight*(a*(1-v)+b*v);
      }
    }
  }
  for(let i=0;i<n*n;i++){
    data[i*4]=r()*256;
    data[i*4+1]=r()*256;data[i*4+2]=r()*256;
    data[i*4+3]=Math.max(0,Math.min(255,128+acc[i]*22));
  }
  return signal('Harbor / aggregate and cloud octaves',data,n,T.RepeatWrapping);
}

/**
 * Store a low-frequency incident-colour estimate (RGB) and built-edge shade
 * (A) in plan. Radii and powers are art direction, not lux measurements.
 * This field deliberately carries no grip, navigation or collision state.
 */
export function streetField({emitters,occluders},resolution=1536) {
  const n=resolution,span=1280,d=n/span,buffer=new Uint8Array(n*n*4);
  const left=x=>Math.max(0,Math.floor((x+640)*d)),right=x=>Math.min(n,Math.ceil((x+640)*d));
  for(const {p,width,depth,power,falloff:f} of occluders) {
    const x0=left(p[0]-width/2-f),x1=right(p[0]+width/2+f);
    const z0=left(p[2]-depth/2-f),z1=right(p[2]+depth/2+f);
    for(let j=z0;j<z1;j++) {
      const z=Math.max(0,Math.abs((j+.5)/d-640-p[2])-depth/2);
      for(let i=x0;i<x1;i++) {
        const x=Math.max(0,Math.abs((i+.5)/d-640-p[0])-width/2);
        const g=Math.max(0,1-Math.sqrt(x*x+z*z)/f),index=4*(j*n+i)+3;
        buffer[index]=Math.max(buffer[index],Math.min(244,power*g*g*255));
      }
    }
  }
  for(const {p,color,radius:r,power} of emitters) {
    const x0=left(p[0]-r),x1=right(p[0]+r),z0=left(p[2]-r),z1=right(p[2]+r);
    const c=new T.Color(color).multiplyScalar(power*80);
    for(let j=z0;j<z1;j++) {
      const z=((j+.5)/d-640-p[2])/r;
      for(let i=x0;i<x1;i++) {
        const x=((i+.5)/d-640-p[0])/r,rad=x*x+z*z;
        if(rad>=1)continue;
        const v=(1-rad)**2/(1+rad*4),index=4*(j*n+i);
        buffer[index]=Math.min(255,buffer[index]+c.r*v);
        buffer[index+1]=Math.min(255,buffer[index+1]+c.g*v);
        buffer[index+2]=Math.min(255,buffer[index+2]+c.b*v);
      }
    }
  }
  return signal('Harbor / projected fixture colour and ground shade',buffer,n,T.ClampToEdgeWrapping);
}

const skyVertex=`
  varying vec3 skyRay;
  void main() {
    skyRay=position;
    vec4 pos=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);
    gl_Position=pos.xyww;
  }`;
const skyFragment=`
  varying vec3 skyRay;
  uniform sampler2D weatherNoise;
  uniform vec3 sun;
  uniform float night,dusk,time,rain;
  ${marineHaze}
  float hash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float puff(vec2 uv){return texture2D(weatherNoise,uv).a;}
  // An illuminated underside and a much cooler cloud top. The forward lobe,
  // cloud rims, solar disc and direct lighting all track the same sun vector.
  vec3 sunset(float y,float mu,float ang,float cloud,float edge){
    float fronts=pow(mu,3.);
    vec3 horizon=mix(vec3(.68,.26,.22),vec3(2.34,.68,.11),fronts);
    vec3 sky=mix(vec3(.011,.064,.199),vec3(.336,.309,.492),exp(-y*4.2));
    sky=mix(sky,horizon,exp(-y*8.3));
    sky+=vec3(1.07,.31,.044)*pow(mu,18.)+vec3(2.87,1.01,.127)*pow(mu,820.);
    float rim=clamp(.5+edge*3.2+.52*(1.-cloud),.0,1.);
    vec3 base=mix(vec3(.049,.072,.159),vec3(.178,.112,.158),fronts*exp(-y*1.9));
    vec3 lit=mix(vec3(.85,.32,.23),vec3(3.15,.81,.149),fronts);
    vec3 vapor=mix(base,lit,rim*exp(-y*1.05));
    float opacity=cloud*smoothstep(.0,.14,y);
    sky=mix(sky,vapor+vec3(.92,.33,.072)*pow(mu,50.),opacity*.82);
    float disc=1.-smoothstep(.0093,.0109,ang);
    return sky+vec3(23.,13.,4.)*disc*(1.-opacity*.79);
  }
  void main(){
    vec3 ray=normalize(skyRay);
    float y=max(.0,ray.y);
    vec3 light=seaLight(sun,night);
    float mu=clamp(dot(ray,light),0.,1.);
    float haze=pow(1.-y,5.);
    vec3 day=mix(vec3(.075,.281,.57),vec3(1.22,1.39,1.53),haze);
    day+=vec3(.17,.21,.27)*pow(1.-y,1.6);
    day+=vec3(1.,.57,.235)*(.34*pow(mu,7.)+.64*pow(mu,56.)+4.*pow(mu,1080.));
    vec3 dark=mix(vec3(.003,.007,.028),vec3(.081,.086,.188),haze);
    dark+=vec3(.085,.16,.33)*(.24*pow(mu,12.)+.91*pow(mu,380.));
    vec2 coord=ray.xz/(y+.06+.051*rain)*vec2(.066,.107)+vec2(time*.00021,-time*.00007);
    float p=puff(coord),u=puff(coord*2.1+p*.073);
    float cloud=smoothstep(.458,.715,.62*p+.29*u+.09*puff(coord*5.7));
    float shadow=puff(coord+vec2(.021,.017));
    vec3 vapor=mix(vec3(.72,.81,.95),vec3(2.47,2.28,1.98),clamp(1.2-shadow*1.15,.0,1.));
    float opacity=cloud*smoothstep(0.,.12,y);
    day=mix(day,vapor+pow(mu,32.)*.8,opacity*.83);
    dark=mix(dark,vec3(.030,.040,.080)+.09*pow(mu,6.)*(1.-shadow),opacity*.88);
    vec2 screen=ray.xy/(abs(ray.z)+.38)*340.;
    float stars=hash(floor(screen));
    dark+=smoothstep(.997,1.,stars)*(1.-smoothstep(.0,.4,length(fract(screen)-.5)))*smoothstep(.12,.48,y)*(1.-cloud);
    float ang=length(ray-light);
    float radius=mix(.009,.021,night);
    vec3 disc=mix(vec3(15.,12.,9.),vec3(2.,2.3,3.4),night)*(1.-smoothstep(radius-.00065,radius+.00065,ang));
    vec3 clearSky=mix(day,dark,night)+disc*(1.-opacity*.83);
    if(dusk>.5){
      vec2 band=coord*vec2(.67,1.42)+vec2(.32,.57);
      float billow=puff(band);
      float edge=puff(band+sun.xz*.025);
      float strata=.52*billow+.21*p+.17*u+.10*puff(band*4.13);
      clearSky=sunset(y,mu,ang,smoothstep(.433,.663,strata),billow-edge);
    }
    if(rain>.0) {
      // Moisture flattens the horizon and softens the celestial discs.
      // Use the existing cloud octaves for the lower deck.
      float shade=clamp(.43+1.12*(p-shadow)+.57*(u-.4),.0,1.);
      vec3 overcast=mix(vec3(.20,.28,.39),vec3(.85,1.02,1.18),shade+.23*haze);
      if(dusk>.5){
        overcast=mix(vec3(.085,.087,.182),vec3(.61,.38,.36),shade+.18*haze);
        overcast+=vec3(.75,.23,.048)*pow(mu,7.);
      }
      vec3 portGlow=mix(vec3(.006,.01,.032),vec3(.057,.08,.157),shade);
      portGlow+=vec3(.033,.021,.018)*haze+vec3(.037,.073,.14)*pow(mu,18.)*(1.-.4*cloud);
      clearSky=mix(clearSky,mix(overcast,portGlow,night),rain*.978);
    }
    if(ray.y<.0){
      clearSky=offshore(ray,light,night,dusk,rain,weatherNoise,time);
    }else if(y<.11){
      clearSky=mix(seaRim(ray,light,night,dusk,rain),clearSky,smoothstep(.0,.11,y));
    }
    gl_FragColor=vec4(clearSky,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createSky(scene,renderer,shared) {
  const uniforms={rain:shared.harborRain,weatherNoise:shared.harborGrain,sun:shared.harborSun,dusk:shared.harborDusk,night:shared.harborNight,time:shared.harborTime};
  const sky=new T.Mesh(new T.SphereGeometry(1200,32,16),new T.ShaderMaterial({
    name:'Harbor / marine atmosphere',side:T.BackSide,depthWrite:false,depthTest:true,
    uniforms,vertexShader:skyVertex,fragmentShader:skyFragment
  }));
  sky.name='Harbor / marine atmosphere';
  sky.renderOrder=5000;sky.frustumCulled=false;sky.userData.skipContactAO=true;scene.add(sky);
  // The reflection rig uses the same sky with an abstract ground bounce card.
  // Live street and car reflections replace it locally.
  const targets=new Map();
  function environment(night,dusk) {
    const key=night?'night':dusk?'dusk':'day';
    if(targets.has(key))return targets.get(key).texture;
    if(!renderer?.isWebGLRenderer)return null;
    const rig=new T.Scene();
    const dome=sky.clone(),ground=new T.Mesh(new T.PlaneGeometry(2000,2000),new T.MeshBasicMaterial({color:night?0x071423:dusk?0x493a40:0x514e4d}));
    ground.rotation.x=-Math.PI/2;ground.position.y=-4;rig.add(ground,dome);
    const generator=new T.PMREMGenerator(renderer);
    const rain=uniforms.rain.value,time=uniforms.time.value;
    try {
      uniforms.rain.value=0; // Underlying sky; live reflections still see the rain.
      if(dusk)uniforms.time.value=0; // Reproducible even when enabled late.
      const target=generator.fromScene(rig,.02,.1,1800);
      target.texture.name='Harbor / '+key+' sky PMREM';
      targets.set(key,target);return target.texture;
    } finally {
      uniforms.rain.value=rain;uniforms.time.value=time;
      generator.dispose();ground.geometry.dispose();ground.material.dispose();
    }
  }
  return {sky,environment,rain:uniforms.rain,dispose(){
    sky.removeFromParent();sky.geometry.dispose();sky.material.dispose();
    for(const target of targets.values())target.dispose();targets.clear();
  }};
}
