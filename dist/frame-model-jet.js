import * as T from './vendor/three.module.js';

// A finite, optically thin column. Integrate a soft radial profile over
// the view ray's chord through the cylinder. This avoids star-shaped
// intersections and vanishing plumes along the nozzle axis. There is no
// combustion colour. This is a force cue, not a gas or visibility solver.
export function plumeVolume(){
  const mesh=new T.Mesh(new T.CylinderGeometry(1,1,1,24).translate(0,-.5,0),
    new T.ShaderMaterial({
      name:'Air stream',transparent:true,depthWrite:false,
      uniforms:{load:{value:0},phase:{value:0}},
      vertexShader:`
        varying vec3 entry, direction;
        void main(){
          entry=position;
          mat4 viewToLocal=inverse(modelViewMatrix);
          direction=isOrthographic ? -viewToLocal[2].xyz : position-viewToLocal[3].xyz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
      fragmentShader:`
        varying vec3 entry, direction;
        uniform float load, phase;
        void main(){
          vec3 ray=normalize(direction);
          float a=dot(ray.xz,ray.xz),b=dot(entry.xz,ray.xz);
          float c=dot(entry.xz,entry.xz)-1.;
          float side=a<1e-7 ? 4. : (sqrt(max(0.,b*b-a*c))-b)/a;
          float cap=abs(ray.y)<1e-6 ? 4. : ((ray.y<0.?-1.:0.)-entry.y)/ray.y;
          float path=clamp(min(side,cap),0.,2.24);
          float lum=0.;
          for(int i=0;i<10;i++){
            vec3 p=entry+ray*((float(i)+.5)*.1*path);
            float v=clamp(-p.y,0.,1.);
            float wave=6.283185*(v*3.-phase);
            vec2 drift=vec2(cos(wave),sin(wave-3.1*v))*v*.043;
            float d=length(p.xz+drift)/(.425+.539*v);
            float vapor=(1.-smoothstep(.15,1.,d))*(1.-smoothstep(.0,1.,v));
            float cell=.86+.14*sin(wave-2.2*d);
            float core=.75*(1.-smoothstep(.1,.77,d))*(1.-v);
            lum+=vapor*cell+core;
          }
          float alpha=1.-exp(-lum*path*.168*load);
          vec3 tint=mix(vec3(.018,.44,1.06),vec3(.411,1.91,3.4),smoothstep(.09,.72,alpha));
          gl_FragColor=vec4(tint,alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    }));
  mesh.name='Cold gas plume';mesh.visible=false;mesh.raycast=()=>{};
  mesh.userData.visualOnly=true;
  return mesh;
}

// Force is measured after the valve and supply limits. Normalize by
// nominal thrust, not current available thrust, so pressure loss is visible.
export function driveValve(valve,spec,reading,time,powered){
  const {stream,lamp}=valve;
  const force=reading?.forceN??0,health=reading?.health??1;
  const load=Math.sqrt(T.MathUtils.clamp(force/spec.thrustN,0,1));
  lamp.emissive.setHex(health<=0?0xff2410:health<1?0xff930d:0x66edf8);
  lamp.emissiveIntensity=powered?(health<1?2.24:.29+load*2.7):0;
  // A closing valve can leave a positive tail below 1e-100 N. Its
  // axial scale underflows in the GPU's float32 inverse. Cull streams
  // shorter than one micrometre without changing the measured force.
  const length=load*spec.lengthM*2.84;
  stream.visible=length>1e-6;
  const radius=spec.radiusM*(1.54+.28*load);
  stream.scale.set(radius,Math.max(1e-6,length),radius);
  stream.material.uniforms.load.value=load;
  stream.material.uniforms.phase.value=time*3%1;
}
