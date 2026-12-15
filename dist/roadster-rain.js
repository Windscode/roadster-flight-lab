import * as T from './vendor/three.module.js';
import {createWaterFilm,WATER_BUDGET,WIPER} from './roadster-water.js';

// Every quad lies in the tangent plane of a particular moving window.
// A cap normal refracts the local lighting probe instead of re-rendering
// the city. This is an optical approximation, especially near the glass.
const vertexShader=`
  attribute vec4 seat;
  attribute vec4 normalFade;
  attribute vec4 slide;
  varying vec2 local;
  varying vec3 across,along,surface,sight;
  varying float fade,stretch;
  void main(){
    surface=normalize(mat3(modelMatrix)*normalFade.xyz);
    along=normalize(mat3(modelMatrix)*slide.xyz);
    across=normalize(cross(along,surface));
    vec3 centre=(modelMatrix*vec4(seat.xyz,1.)).xyz;
    sight=centre-cameraPosition;
    // Distant beads become subpixel highlights. Spread their coverage
    // across a small footprint instead of flashing individual pixels.
    float radius=clamp(length(sight)*.00138,seat.w,seat.w*2.2);
    fade=normalFade.w*sqrt(seat.w/radius);
    stretch=slide.w;
    local=position.xy*1.2;
    // A moving bead leaves a short, narrowing tail against its slip.
    local.y+=min(0.,local.y)*(stretch-1.);
    vec3 q=across*local.x+along*local.y;
    vec3 direction=normalize(sight);
    // Rounded menisci have nonzero silhouettes even at grazing angles.
    q-=surface*dot(q,direction)*sign(dot(surface,direction))*.44;
    vec3 p=centre+surface*.00055+radius*q;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;
const fragmentShader=`
  uniform samplerCube probe;
  uniform bool hasProbe,inside;
  varying vec2 local;
  varying vec3 across,along,surface,sight;
  varying float fade,stretch;
  vec3 lightAt(vec3 d,float lod){
    vec3 base=mix(vec3(.024,.032,.043),vec3(.38,.48,.69),smoothstep(-.36,.78,d.y));
    return hasProbe?textureLod(probe,d,lod).rgb:base;
  }
  void main(){
    vec3 incident=normalize(sight);
    float face=dot(incident,surface);
    if((inside?face:-face)<.015)discard;
    vec2 q=local;
    float streak=clamp((stretch-1.)*.71,0.,1.);
    q.y/=q.y<0.?stretch:1.;
    float tail=streak*smoothstep(.1,.85,-q.y);
    q.x*=1.-q.y*.058+tail*2.3;
    float r=length(q);
    float aa=clamp(fwidth(r)*.75,.028,.58);
    float mask=1.-smoothstep(1.-aa,1.+aa,r);
    if(mask<.006)discard;
    float height=sqrt(max(.01,1.-r*r));
    vec3 n=normalize((height+.19)*surface+across*q.x+along*q.y*(1.-.78*tail));
    vec3 reflectDir=reflect(incident,n);
    // Flat entry at the pane, curved water-air exit. The index is
    // an approximation for visible light. Ignore glass thickness.
    vec3 inner=refract(incident,-surface,1./1.333);
    vec3 bend=refract(inner,-n,1.333);
    bool tir=dot(bend,bend)<.01;
    if(tir)bend=reflect(inner,-n);
    vec3 reflected=lightAt(reflectDir,1.45);
    vec3 transmitted=lightAt(bend,1.1);
    float fresnel=.023+.977*pow(1.-clamp(abs(dot(incident,n)),0.,1.),5.);
    float edge=smoothstep(.59,.95,r);
    vec3 lit=inside?transmitted*mix(.67,.14,edge)+reflected*(.38+fresnel):reflected*(.78+fresnel);
    // A bright crescent opposite the skylight and a softer upper edge.
    vec3 bulge=across*q.x+along*q.y;
    vec3 light=vec3(-.1,1.,.2);
    vec3 horizon=light-surface*dot(light,surface);
    float vertical=dot(bulge,horizon)/max(.05,length(horizon));
    float caustic=smoothstep(.46,.79,-vertical)*(1.-smoothstep(.79,1.03,r));
    float edgeLight=caustic+.29*smoothstep(.25,.84,vertical)*smoothstep(.57,.85,r);
    vec3 sky=lightAt(normalize(surface*.38+vec3(-.22,1.,.14)),2.75);
    lit+=edgeLight*(vec3(.48,.58,.68)+sky*.51)*(inside?1.:.32);
    float peak=max(lit.r,max(lit.g,lit.b));
    float glint=smoothstep(.21,.89,peak);
    float rim=smoothstep(.8,.96,r);
    lit=mix(lit,lit*.12,rim*(1.-glint));
    float opacity=((inside?.41:.38)+edge*.26+glint*.22)*(1.-.58*tail);
    gl_FragColor=vec4(lit,min(.89,opacity*mask*fade));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function makeBeads(parent,glass){
  const g=new T.InstancedBufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  g.setIndex([0,1,2,0,2,3]);g.instanceCount=0;
  const data=new T.InstancedInterleavedBuffer(new Float32Array(12*WATER_BUDGET),12);
  data.setUsage(T.DynamicDrawUsage);
  for(const [i,key] of ['seat','normalFade','slide'].entries()){
    g.setAttribute(key,new T.InterleavedBufferAttribute(data,4,4*i));
  }
  const uniforms={probe:{value:null},hasProbe:{value:false},inside:{value:false}};
  const m=new T.ShaderMaterial({name:'Moving glass / water',vertexShader,fragmentShader,uniforms,
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
  const mesh=new T.Mesh(g,m);mesh.name='Exterior beads';mesh.frustumCulled=false;
  mesh.userData.skipContactAO=true;
  mesh.renderOrder=4;parent.add(mesh);
  mesh.onBeforeRender=()=>{
    const texture=glass.envMap;
    uniforms.hasProbe.value=!!texture?.isCubeTexture;
    uniforms.probe.value=uniforms.hasProbe.value?texture:null;
  };
  const dir=new T.Vector3();
  function upload(panes){
    let k=0;
    const a=data.array;
    for(const pane of panes)for(const {p,n,du,dv,vx,vy,age,life,r} of pane.drops){
      dir.copy(du).multiplyScalar(vx).addScaledVector(dv,vy);
      const velocity=dir.length();
      if(velocity<1e-6)dir.copy(dv).normalize().negate();
      else dir.multiplyScalar(1/velocity);
      const fade=Math.min(1,age*15,life*1.72);
      p.toArray(a,k);a[k+3]=r*Math.sqrt(fade);
      n.toArray(a,k+4);a[k+7]=fade;
      dir.toArray(a,k+8);a[k+11]=1+Math.min(3.9,velocity*9.5);
      k+=12;
    }
    g.instanceCount=k/12;mesh.visible=!!k;
    if(k){
      data.clearUpdateRanges();data.addUpdateRange(0,k);data.needsUpdate=true;
    }
  }
  function dispose(){
    uniforms.probe.value=null;g.dispose();m.dispose();
  }
  return {upload,dispose,interior:value=>{
    uniforms.inside.value=value;
    // In the cabin, airborne streaks outside the glass are behind beads.
    mesh.renderOrder=value?46:4;
  }};
}

// Sweep two rounded profiles along the windscreen. The rubber edge follows
// the pane. The arm bows above it and drops onto the centre of the blade.
function makeWiper(parent,film,materials){
  const root=new T.Group();root.name='Single arm wiper';parent.add(root);
  const g=new T.BufferGeometry(),spans=[],indices=[];
  let vertices=0;
  const add=(r0,r1,steps,section)=>{
    const base=vertices,profiles=[];
    for(let i=0;i<=steps;i++){
      const [width,bottom,top]=section(i/steps);
      const h=(top-bottom)/2;
      profiles.push({r:r0+(r1-r0)*i/steps,point:film.surface(WIPER.park,r0),width,h,y:bottom+h});
      if(i<steps)for(let j=0;j<8;j++){
        const a=vertices+j,b=vertices+(j+1)%8;
        indices.push(a,b,b+8,a,b+8,a+8);
      }
      vertices+=8;
    }
    for(let i=1;i<7;i++)indices.push(base,base+i+1,base+i,vertices-8,vertices-8+i,vertices-8+i+1);
    spans.push(profiles);
  };
  add(WIPER.inner,WIPER.outer,30,t=>[.0042+.0015*Math.sin(Math.PI*t),.001,.008+.004*Math.sin(Math.PI*t)]);
  add(0,.575,18,t=>[.0055+.005*(1-t),.011+.009*Math.sin(Math.PI*t),.02+.01*Math.sin(Math.PI*t)]);
  add(.54,.61,5,t=>[.009,.003,.022+.002*Math.sin(Math.PI*t)]);
  const p=new T.BufferAttribute(new Float32Array(vertices*3),3).setUsage(T.DynamicDrawUsage);
  const n=new T.BufferAttribute(new Float32Array(vertices*3),3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',p);g.setAttribute('normal',n);g.setIndex(indices);
  const arm=new T.Mesh(g,materials.graphite);arm.name='Curved squeegee and drive link';arm.frustumCulled=false;
  root.add(arm);
  const hub=new T.Mesh(new T.CylinderGeometry(.017,.024,.024,16),materials.piano);
  const hinge=film.surface(WIPER.park,0);
  hub.name='Blade pivot';hub.position.copy(hinge.p).addScaledVector(hinge.n,.01);
  hub.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),hinge.n);root.add(hub);
  const tangent=new T.Vector3(),side=new T.Vector3(),tmp=new T.Vector3();
  let previous;
  function update(){
    root.visible=film.panes[0].drops.length>0||film.angle!==WIPER.park;
    if(!root.visible||previous===film.angle)return;
    const angle=previous=film.angle;
    let k=0;
    for(const span of spans){
      for(const row of span)film.surface(angle,row.r,row.point);
      for(const [i,{point,width,h,y}] of span.entries()){
        const a=span[Math.max(i-1,0)],b=span[Math.min(i+1,span.length-1)];
        tangent.subVectors(b.point.p,a.point.p).normalize();
        side.crossVectors(point.n,tangent).normalize();
        for(let j=0;j<8;j++,k++){
          const c=Math.cos(j*Math.PI/4),s=Math.sin(j*Math.PI/4);
          tmp.copy(point.p).addScaledVector(point.n,y+s*h).addScaledVector(side,c*width);
          tmp.toArray(p.array,k*3);
          tmp.copy(point.n).multiplyScalar(s*width).addScaledVector(side,c*h).normalize();
          tmp.toArray(n.array,k*3);
        }
      }
    }
    p.needsUpdate=n.needsUpdate=true;
  }
  return {update,dispose(){g.dispose();hub.geometry.dispose();}};
}

export function createGlassRain(materials){
  const root=new T.Group();root.name='Wet glass';root.userData.weatherOnly=true;root.visible=false;
  const film=createWaterFilm(),beads=makeBeads(root,materials.glass),wiper=makeWiper(root,film,materials);
  function update(t,dt,exposure){
    const changed=film.update(t,dt,exposure);
    root.visible=film.active;
    if(!root.visible)return;
    if(changed)beads.upload(film.panes);
    wiper.update();
  }
  return {root,update,interior:beads.interior,snapshot:film.snapshot,
    reset(){root.visible=false;film.reset();},
    dispose(){root.removeFromParent();beads.dispose();wiper.dispose();}};
}
