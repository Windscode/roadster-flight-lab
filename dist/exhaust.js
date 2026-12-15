import * as T from './vendor/three.module.js';
import {visualJetOutlets} from './jet-outlets.js';

const v=p=>new T.Vector3().copy(p),clamp=T.MathUtils.clamp;

export function plumeOutlets(nozzles=[],state={}){
  return nozzles.flatMap(n=>{
    const exits=visualJetOutlets(n,state);
    return exits.map((exit,i)=>({
      id:exits.length>1?n.id+'-'+i:n.id,
      position:v(exit.position),direction:v(exit.direction).normalize().negate(),
      force:n.force/exits.length
    }));
  });
}

// A world-space model of visible entrained air. Speed/diameter govern the
// appearance of condensation, independent of the gas momentum in the solver.
const vertexShader=`
attribute vec3 aWorld;
attribute vec3 aShape;
attribute vec3 aLife;
varying vec2 coord;
varying vec3 life;
varying float eyeZ;
varying vec3 center;
void main(){
  vec4 at=viewMatrix*vec4(aWorld,1.);
  float c=cos(aShape.z),s=sin(aShape.z);
  at.xy+=mat2(c,s,-s,c)*(position.xy*aShape.xy);
  coord=uv*2.-1.;life=aLife;eyeZ=-at.z;center=aWorld;
  gl_Position=projectionMatrix*at;
}`;
const fragmentShader=`
uniform sampler2D depthTex;
uniform vec4 projectionInfo;
uniform float soft;
uniform vec3 lightTint;
uniform vec4 lamps[4];
uniform vec3 radiance[4];
varying vec2 coord;
varying vec3 life;
varying float eyeZ;
varying vec3 center;
float random2d(vec2 p){
  vec3 v=fract(vec3(p.xyx)*vec3(.1031,.1173,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.z)*v.y);
}
float cloud(vec2 uv){
  vec2 p=floor(uv),f=fract(uv);f=f*f*(3.-2.*f);
  return mix(mix(random2d(p),random2d(p+vec2(1,0)),f.x),
             mix(random2d(p+vec2(0,1)),random2d(p+vec2(1)),f.x),f.y);
}
void main(){
  float r2=dot(coord,coord);
  if(r2>=1.)discard;
  float wisps=cloud(coord*2.2+life.y*56.);
  float profile=exp(-r2*4.)*(1.-smoothstep(.62,1.,r2));
  float alpha=life.x*profile*mix(.34+.94*wisps,1.,life.z);
  if(soft>.5){
    float depth=texture2D(depthTex,gl_FragCoord.xy/projectionInfo.xy).x;
    float z=projectionInfo.z*projectionInfo.w/(projectionInfo.w-depth*(projectionInfo.w-projectionInfo.z));
    alpha*=smoothstep(0.,.18,z-eyeZ);
  }
  if(alpha<.002)discard;
  vec3 light=lightTint;
  for(int i=0;i<4;i++){
    vec3 r=lamps[i].xyz-center;
    float d2=dot(r,r);
    light+=radiance[i]*max(0.,1.-d2/lamps[i].w)/max(.35,d2);
  }
  gl_FragColor=vec4(light*mix(vec3(.78,.87,.92),vec3(1.07,1.17,1.22),life.z),alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeMist(capacity){
  const plane=new T.PlaneGeometry(),geo=new T.InstancedBufferGeometry();
  geo.index=plane.index;geo.setAttribute('position',plane.attributes.position);
  geo.setAttribute('uv',plane.attributes.uv);
  for(const name of ['aWorld','aLife','aShape']){
    geo.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage));
  }
  geo.instanceCount=0;
  const mat=new T.ShaderMaterial({vertexShader,fragmentShader,depthWrite:false,transparent:true,uniforms:{
    depthTex:{value:null},soft:{value:0},projectionInfo:{value:new T.Vector4(1,1,.07,2300)},
    lightTint:{value:new T.Color(.75,.8,.85)},
    lamps:{value:Array.from({length:4},()=>new T.Vector4(0,0,0,1))},
    radiance:{value:Array.from({length:4},()=>new T.Color(0,0,0))}
  }});
  const mesh=new T.Mesh(geo,mat);mesh.name='Jet condensation • entrained air';
  mesh.frustumCulled=false;mesh.renderOrder=5;mesh.userData.skipContactAO=true;
  return mesh;
}
export class ColdGasExhaust{
  constructor(scene,sim,{capacity=6200,seed=3721}={}){
    this.sim=sim;this.capacity=capacity;this.initialSeed=seed;this.mesh=makeMist(capacity);
    scene.add(this.mesh);this.setQuality('balanced');this.reset();
  }
  setQuality(name,profile={}){
    this.limit=Math.min(this.capacity,profile.particleLimit??this.capacity);
    this.rate=profile.particleRate??1;this.lifeScale=profile.particleLife??1;
    if(this.particles?.length>this.limit)this.particles.length=this.limit;
  }
  setLighting(ambient,lights=[]){
    const u=this.mesh.material.uniforms;
    u.lightTint.value.copy(ambient);
    u.lamps.value.forEach((lamp,i)=>{
      const l=lights[i],color=u.radiance.value[i];color.setRGB(0,0,0);
      if(l?.position&&l.color){
        lamp.set(l.position.x,l.position.y,l.position.z,Math.max(1,(l.distance||30)**2));
        color.copy(l.color).multiplyScalar(.035*(l.intensity||0));
      }
    });
  }
  setDepth(texture,w,h,near,far,enabled=true){
    const u=this.mesh.material.uniforms;
    u.soft.value=enabled&&texture?1:0;u.depthTex.value=enabled?texture:null;
    u.projectionInfo.value.set(w,h,near,far);
  }
  reset(){
    this.particles=[];this.emitters=new Map();this.emitted=0;this.seed=this.initialSeed;
    this.mesh.geometry.instanceCount=0;
  }
  random(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;
    return this.seed/4294967296;
  }
  advect(p,dt,wind){
    const k=p.impact?5:3.75,slip=(1-Math.exp(-k*dt))/k;
    p.position.addScaledVector(p.velocity,slip).addScaledVector(wind,dt-slip);
    p.velocity.lerp(wind,k*slip);p.age+=dt;
    if(!p.surface)return;
    const {point,normal}=p.surface,gap=normal.dot(p.position)-normal.dot(point);
    if(gap>.03)return;
    p.position.addScaledVector(normal,.03-gap);
    const vn=p.velocity.dot(normal);
    if(vn<0)p.velocity.addScaledVector(normal,-vn);
    if(!p.impact){
      // Deflect at the sampled surface, including ceilings and ramps.
      p.velocity.addScaledVector(p.radial,Math.min(8,-vn*.4)).addScaledVector(normal,.42);
      p.impact=true;
    }
  }
  spawn(t,dt,wind){
    const q=new T.Quaternion().copy(t.quaternion);
    for(const o of plumeOutlets(t.nozzles,t)){
      const offset=o.position.applyQuaternion(q),dir=o.direction.applyQuaternion(q);
      const at=offset.clone().add(t.position);
      const s=this.emitters.get(o.id)??{last:at,phase:0,at:null,hit:null};
      this.emitters.set(o.id,s);
      if(o.force>6){
        const flow=o.force/Math.max(1,t.effectiveExhaustVelocity||this.sim?.params.exhaustVelocity||570);
        const rate=this.rate*Math.min(1500,32+38*flow),accum=s.phase+dt*rate;
        if(this.sim?.traceSurface&&(!s.at||t.simTime-s.time>.08||s.at.distanceToSquared(at)>.08||s.dir.dot(dir)<.995)){
          const hit=this.sim.traceSurface(at,dir,10);
          s.hit=hit?{point:v(hit.point),normal:v(hit.normal).normalize()}:null;
          s.at=at.clone();s.dir=dir.clone();s.time=t.simTime;
        }
        const u=new T.Vector3(0,1,0);
        if(Math.abs(dir.y)>.8)u.set(1,0,0);
        u.cross(dir).normalize();
        const bodyVelocity=v(t.angularVelocity).cross(offset).add(t.velocity);
        for(let i=1;i<=Math.floor(accum)&&this.particles.length<this.limit;i++){
          const f=clamp((i-s.phase)/(dt*rate),0,1),spin=this.random()*2*Math.PI;
          const radial=u.clone().applyAxisAngle(dir,spin),seed=this.random(),core=seed<.30;
          const speed=22+clamp(Math.sqrt(flow)*3,0,18);
          const p={age:0,life:core?.13:(.82+.52*this.random())*this.lifeScale,core,seed,radial,surface:s.hit,
            position:s.last.clone().lerp(at,f).addScaledVector(dir,.027).addScaledVector(radial,core?.012:.043),
            velocity:bodyVelocity.clone().addScaledVector(dir,speed*(.8+.4*this.random())).addScaledVector(radial,core?.32:1.75+this.random()*2.1),
            strength:Math.min(1,Math.sqrt(flow/4))};
          this.advect(p,dt*(1-f),wind);this.particles.push(p);this.emitted++;
        }
        s.phase=accum-Math.floor(accum);
      }
      s.last=at;
    }
  }
  update(t,delta,camera){
    const dt=clamp(delta||0,0,.1),particles=this.particles,view=camera?.matrixWorldInverse;
    if(dt>0){
      const wind=t.windVelocity? v(t.windVelocity):new T.Vector3();
      let remaining=0;
      for(const p of particles){
        this.advect(p,dt,wind);
        if(p.age<p.life)particles[remaining++]=p;
      }
      particles.length=remaining;this.spawn(t,dt,wind);
    }
    const g=this.mesh.geometry,{aWorld,aShape,aLife}=g.attributes;
    if(view){
      for(const p of particles)p.depth=p.position.x*view.elements[2]+p.position.y*view.elements[6]+p.position.z*view.elements[10];
      particles.sort((a,b)=>a.depth-b.depth);
    }
    const direction=new T.Vector3();
    particles.forEach((p,i)=>{
      const age=p.age/p.life,core=p.core&&!p.impact;
      const size=core?.085+.65*p.age:.19+(1.85+p.seed)*p.age;
      let angle=p.seed*6.28+p.age;
      if(core&&view){
        direction.copy(p.velocity).transformDirection(view);
        angle=Math.atan2(-direction.x,direction.y);
      }
      const opacity=p.strength*Math.min(1,p.age/.012)*(1-age)**2/Math.sqrt(this.rate);
      aWorld.setXYZ(i,p.position.x,p.position.y,p.position.z);
      aShape.setXYZ(i,size,core?size*5:p.impact?size*.62:size,angle);
      aLife.setXYZ(i,clamp(opacity*(core?.87:.31),0,1),p.seed,core?1:0);
    });
    g.instanceCount=particles.length;
    if(particles.length)for(const a of [aWorld,aShape,aLife]){
      a.clearUpdateRanges();a.addUpdateRange(0,particles.length*3);a.needsUpdate=true;
    }
  }
  dispose(){this.reset();this.mesh.removeFromParent();this.mesh.geometry.dispose();this.mesh.material.dispose();}
}
