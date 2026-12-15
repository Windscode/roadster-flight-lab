import * as T from '../vendor/three.module.js';
import {LANDMARK_WATER_VOLUMES} from '../city-landmarks.js';
import {projectEnvelope} from './horizon-shadow.js';
import {rng} from './mesh-kit.js';

// Rain travels on rays xz = intercept + y * slope. Work in the intercept
// plane rather than sampling an upright height map through slanted rain.
// R16UI preserves crown, pavement and bridge elevations without interpolating
// across a cliff into a phantom surface. The harbor starts at -5 m.
const slopeX=-.104,slopeZ=.045,offset=8,scale=256;
export function rainEnvelope(geometry,n=2048,span=1536) {
  const data=new Uint16Array(n*n).fill((-5+offset)*scale);
  const water=LANDMARK_WATER_VOLUMES.map(({minX,maxX,minZ,maxZ,surfaceY})=>({
    position:[(minX+maxX)/2,surfaceY-.01,(minZ+maxZ)/2],
    size:[maxX-minX,.02,maxZ-minZ]
  }));
  projectEnvelope([...geometry,...water],slopeX,slopeZ,n,span,data,scale,offset);
  const map=new T.DataTexture(data,n,n,T.RedIntegerFormat,T.UnsignedShortType);
  map.name='Harbor / windward rain shelter';map.needsUpdate=true;
  return {map,shear:new T.Vector4(slopeX,slopeZ,1/span,1/n)};
}

// A single instanced draw. Every eighth quad is a surface response. The
// rest occupy overlapping near and middle distance volumes. Camera motion
// selects the nearest periodic copy, never the trajectory of a drop.
const vertexShader=`
  uniform highp usampler2D rainShelter;
  uniform vec4 rainShear;
  uniform float rainTime,harborNight,harborDusk,rainGain,rainBeam;
  uniform vec3 harborSun;
  uniform vec3 eyeVelocity;
  uniform vec2 harborSize;
  uniform mat4 harborBody;
  uniform sampler2D harborField;
  attribute vec4 rainSeed;
  varying vec2 point;
  varying vec4 radiance;
  varying float wave;

  float heightAt(vec2 uv) {
    return float(texture(rainShelter,uv).r)*(1./${scale}.)-${offset}.;
  }

  vec2 nearestCopy(vec2 p,vec2 eye,float radius) {
    return mod(p-eye+radius,2.*radius)-radius;
  }

  // Clip the cabin in the moving vehicle frame, including during a roll.
  // Opaque depth then handles the full body contour and occluding scenery.
  vec3 localPoint(vec3 p) {
    return (harborBody*vec4(p,1.)).xyz;
  }
  bool inside(vec3 q) {
    return abs(q.x)<1.08 && abs(q.z)<2.4 && q.y>-.64 && q.y<.93;
  }

  vec3 colour(vec3 p,vec3 q) {
    vec3 incident=texture2D(harborField,p.xz/1280.+.5).rgb;
    float beam=1.-smoothstep(.42,1.07,length(vec2(abs(q.x)-.73,(q.y-.085)*1.7))/(.18+.24*max(0.,q.z-2.)));
    beam*=rainBeam*smoothstep(2.14,2.8,q.z)*(1.-smoothstep(6.,27.,q.z));
    vec3 glow=incident*(1.-smoothstep(3.,18.,p.y));
    if(harborDusk>.5){
      float backlit=pow(max(.0,dot(normalize(p-cameraPosition),harborSun)),6.);
      return vec3(.68,.78,1.08)+glow+backlit*vec3(.88,.33,.04);
    }
    return mix(vec3(1.14,1.35,1.64),vec3(.49,.65,.98)+glow*2.63+beam*vec3(.93,1.15,1.24),harborNight);
  }

  void streak(bool nearField) {
    float radius=nearField?11.:31.,period=nearField?16.:32.;
    float speed=6.5+floor(rainSeed.w*7.)*.5;
    float base=rainSeed.y*period-rainTime*speed;
    float cycle=floor((base-cameraPosition.y)/period+.5);
    float y=base-cycle*period;
    float fade=1.-smoothstep(.39,.49,abs(y-cameraPosition.y)/period);
    if(fade<=0.)return;
    vec2 origin=fract(rainSeed.xz+cycle*vec2(.375,.625))*2.*radius;
    float phase=rainTime*.78539816+rainSeed.x*6.283185;
    vec2 drift=vec2(.092,.043)*sin(phase);
    vec2 delta=nearestCopy(origin+y*rainShear.xy+drift,cameraPosition.xz,radius);
    vec3 p=vec3(cameraPosition.x+delta.x,y,cameraPosition.z+delta.y);
    float d=length(p-cameraPosition);
    fade*=smoothstep(nearField?.83:4.1,nearField?1.67:8.6,d)*(1.-smoothstep(.76,.99,d/radius));
    if(fade<=0.)return;
    vec4 view=viewMatrix*vec4(p,1.);
    if(view.z>-.45)return;
    vec4 clip=projectionMatrix*view;
    if(any(greaterThan(abs(clip.xy),vec2(clip.w*1.18))))return;
    vec2 uv=(p.xz-p.y*rainShear.xy)*rainShear.z+.5;
    // Conservative sampling keeps roof edges closed with a sub-metre grid.
    vec2 r=rainShear.ww*.44;
    vec2 s=vec2(r.x,-r.y);
    float top=max(max(heightAt(uv+r),heightAt(uv-r)),max(heightAt(uv+s),heightAt(uv-s)));
    float clearance=y-top;
    if(clearance<.025)return;
    vec3 local=localPoint(p);
    if(inside(local))return;
    vec3 velocity=-speed*vec3(rainShear.x,1.,rainShear.y);
    velocity.xz+=vec2(.092,.043)*.78539816*cos(phase);
    vec3 blur=(velocity-eyeVelocity)*(.023+.01*rainSeed.y);
    if(inside(localPoint(p-blur)))return;
    vec4 tail=clip-projectionMatrix*viewMatrix*vec4(blur,0.);
    if(tail.w<.3)return;
    vec2 line=(tail.xy/tail.w-clip.xy/clip.w)*.5*harborSize;
    float len=length(line);
    if(len<.02)return;
    vec2 axis=line/len;
    float pixels=clamp(harborSize.y/900.,.78,1.85);
    float width=(nearField?1.27:1.02)*pixels*(.84+.42*rainSeed.x);
    float amount=(point.y*.5+.5)*min(1.,43.*pixels/len);
    gl_Position=mix(clip,tail,amount);
    gl_Position.xy+=vec2(axis.y,-axis.x)*point.x*width*2.*gl_Position.w/harborSize;
    float intensity=(nearField?.424:.346)*(.33+.79*rainSeed.w)*rainGain;
    intensity*=smoothstep(.025,.15,clearance);
    radiance=vec4(colour(p,local),fade*intensity);
  }

  void impact() {
    float clock=rainTime*(17.+floor(12.*rainSeed.w))*.125+rainSeed.y;
    wave=fract(clock);
    vec2 centre=cameraPosition.xz-cameraPosition.y*rainShear.xy;
    vec2 origin=fract(rainSeed.xz+floor(clock)*vec2(.40625,.71875))*32.;
    vec2 ray=centre+nearestCopy(origin,centre,16.);
    vec2 uv=ray*rainShear.z+.5;
    float h=heightAt(uv);
    if(abs(h-cameraPosition.y)>12.)return;
    vec2 tick=vec2(rainShear.w,0.);
    vec2 lo=vec2(heightAt(uv-tick),heightAt(uv-tick.yx));
    vec2 hi=vec2(heightAt(uv+tick),heightAt(uv+tick.yx));
    // Reconstruct ramps in ray space. Skip ledges, walls and sharp joins
    // rather than interpolate a spurious shelf at a discontinuity.
    float pitch=rainShear.w/rainShear.z;
    vec2 slope=(hi-lo)*(.5/pitch);
    if(any(greaterThan(abs(hi+lo-2.*h),vec2(.026)))||length(slope)>.3)return;
    h+=dot(slope,(fract(uv/rainShear.w)-.5)*pitch);
    vec2 place=ray+h*rainShear.xy;
    vec3 p=vec3(place.x,h+.019,place.y);
    vec3 local=localPoint(p);
    if(inside(local))return;
    float d=length(p-cameraPosition);
    float fade=smoothstep(.68,1.85,d)*(1.-smoothstep(7.,14.5,d));
    if(fade<=0.)return;
    vec2 shift=point*(.024+wave*.103)*(.78+.41*rainSeed.z);
    p.xz+=shift;
    p.y+=dot(slope,shift)/(1.+dot(slope,rainShear.xy));
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    radiance=vec4(colour(p,local),fade*rainGain*(.21+.16*rainSeed.w));
  }

  void main() {
    point=position.xy;
    gl_Position=vec4(2.,2.,2.,1.);
    radiance=vec4(0.);wave=-1.;
    int kind=gl_InstanceID%8;
    if(kind==0)impact();else streak(kind<5);
  }
`;
const fragmentShader=`
  varying vec2 point;
  varying vec4 radiance;
  varying float wave;
  void main() {
    float coverage;
    if(wave<0.) {
      float core=1.-smoothstep(.0,1.,abs(point.x));
      coverage=core*smoothstep(-1.,-.73,point.y)*(1.-smoothstep(-.58,1.,point.y));
    } else {
      float r=length(point);
      float aa=clamp(fwidth(r)*.52,.066,.53);
      float arc=.57+.43*dot(point,vec2(.48,1.));
      float rippled=r-.69+sin(point.y*11.)*cos(point.x*8.)*.028;
      float ring=1.-smoothstep(.022,.069+aa,abs(rippled));
      float hit=(1.-smoothstep(.04,.77,r))*(1.-smoothstep(.02,.28,wave));
      coverage=(hit*.81+ring*arc*.39*(.085/aa))*(1.-wave);
    }
    gl_FragColor=vec4(radiance.rgb,radiance.a*coverage);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const budgets={balanced:12288,high:15360,ultra:18432};

function createRainMesh(geometry,shared) {
  const {map,shear}=rainEnvelope(geometry);
  const {harborBody,harborField,harborNight,harborSize}=shared;
  const material=new T.ShaderMaterial({
    name:'Harbor / wind-driven rain',
    vertexShader,fragmentShader,transparent:true,depthWrite:false,
    side:T.DoubleSide,forceSinglePass:true,
    uniforms:{
      rainShelter:{value:map},rainShear:{value:shear},rainTime:{value:0},
      eyeVelocity:{value:new T.Vector3()},rainGain:{value:1},rainBeam:{value:0},
      harborBody,harborField,harborNight,harborSize,
      harborDusk:shared.harborDusk??{value:0},harborSun:shared.harborSun??{value:new T.Vector3()}
    }
  });
  const group=new T.InstancedBufferGeometry();
  group.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  group.setIndex([0,1,2,0,2,3]);
  const seed=Float32Array.from({length:budgets.ultra*4},rng(701638));
  group.setAttribute('rainSeed',new T.InstancedBufferAttribute(seed,4));
  const mesh=new T.Mesh(group,material);
  mesh.name=material.name;mesh.userData.skipContactAO=true;mesh.frustumCulled=false;
  mesh.matrixAutoUpdate=false;mesh.renderOrder=43;
  return mesh;
}

export function createPrecipitation(root,geometry,shared) {
  let mesh=null,disposed=false,quality='balanced',lastTime=-Infinity;
  const lastEye=new T.Vector3();
  const stats={enabled:false,allocated:false,draws:0,dropCount:0,impactCount:0,shelterResolution:0,shelterBytes:0,buildCpuMs:0};
  function configure(q) {
    quality=q;
    if(!mesh)return;
    const count=mesh.geometry.instanceCount=budgets[q];
    mesh.material.uniforms.rainGain.value=Math.sqrt(budgets.balanced/count);
    stats.dropCount=count*7/8;stats.impactCount=count/8;
  }
  function release() {
    if(!mesh)return;
    mesh.removeFromParent();
    mesh.material.uniforms.rainShelter.value.dispose();
    mesh.material.dispose();mesh.geometry.dispose();
    mesh=null;lastTime=-Infinity;
    Object.assign(stats,{enabled:false,allocated:false,draws:0,dropCount:0,impactCount:0,shelterResolution:0,shelterBytes:0});
  }
  function setPrecipitation(value) {
    if(disposed||typeof value!=='boolean')return false;
    if(value===!!mesh)return true;
    if(!value){release();return true;}
    const start=performance.now();
    mesh=createRainMesh(geometry,shared);
    configure(quality);root.add(mesh);
    const {width,data}=mesh.material.uniforms.rainShelter.value.image;
    Object.assign(stats,{enabled:true,allocated:true,draws:1,shelterResolution:width,
      shelterBytes:data.byteLength,buildCpuMs:performance.now()-start});
    return true;
  }
  // The car position is its body centre. Sample roof level in the same
  // windward projection as the GPU. Quadratic B-spline weights average
  // adjacent rays over the cabin, so an eave does not flick the audio on/off.
  function rainExposure(position) {
    if(!mesh||!position)return 0;
    const {x,y,z}=position;
    if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))return 0;
    const u=mesh.material.uniforms,shear=u.rainShear.value;
    const {width:n,data}=u.rainShelter.value.image;
    const h=y+.72,px=((x-h*shear.x)*shear.z+.5)*n-.5,pz=((z-h*shear.y)*shear.z+.5)*n-.5;
    if(px< -2||pz< -2||px>n+1||pz>n+1)return T.MathUtils.smoothstep(h+5,.025,.15);
    const cx=Math.round(px),cz=Math.round(pz),rx=px-cx,rz=pz-cz;
    let visible=0;
    for(let j=-1;j<=1;j++){
      const wz=j===0?.75-rz*rz:.5*(.5+j*rz)**2;
      for(let i=-1;i<=1;i++){
        const wx=i===0?.75-rx*rx:.5*(.5+i*rx)**2;
        const a=cx+i,b=cz+j;
        const top=a<0||a>=n||b<0||b>=n?-5:data[b*n+a]/scale-offset;
        visible+=wx*wz*T.MathUtils.smoothstep(h-top,.025,.15);
      }
    }
    return visible>1-1e-8?1:visible;
  }
  function update(time,eye,headlights=0) {
    const u=mesh.material.uniforms,v=u.eyeVelocity.value,dt=time-lastTime;
    if(dt>0&&dt<.15)v.subVectors(eye,lastEye).multiplyScalar(1/dt);
    else v.set(0,0,0);
    if(v.lengthSq()>150**2)v.set(0,0,0); // cuts between review cameras
    lastTime=time;lastEye.copy(eye);
    // Every drop crosses a multiple of eight vertical cells in 512 s, and
    // the impact clocks repeat in multiples of 32. Wrapping preserves phase.
    u.rainTime.value=time%512;
    u.rainBeam.value=headlights>0?1:0;
  }
  return {stats,rainExposure,setPrecipitation,getPrecipitation:()=>!!mesh,get mesh(){return mesh;},
    update,configure,dispose(){disposed=true;release();}};
}
