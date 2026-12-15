import * as T from '../vendor/three.module.js';
import {pose} from './mesh-kit.js';

// Directional shadow map for receivers beyond the last live camera cascade.
// A shear projects each point down the solar ray to y=0. All points on that
// ray therefore have the same UV. The largest y is its first sunward blocker.
// Rasterising physical solids once keeps distant road shade during high flight
// without re-submitting the entire city into live shadow passes.
export function horizonShadow(geometry,sun,n=2048,span=1800,skyline=null) {
  const heights=new Uint8Array(n*n),dx=sun[0]/sun[1],dz=sun[2]/sun[1];
  const casting=geometry.filter(g=>g.kind!=='floor'&&g.position[1]+g.size[1]/2>=1.5&&!g.id.includes('glasshouse-glass'));
  projectEnvelope(casting,dx,dz,n,span,heights);
  // Dusk rays can travel over a kilometre from the offshore towers. Rasterise
  // their actual indexed façades once, not every frame in every live cascade.
  // G stores twice the height range of R, at 2 metres per code.
  const hasCoast=!!skyline;
  let data=heights;
  if(hasCoast) {
    const coast=new Uint8Array(n*n);
    const {project,triangle}=rasterizer(dx,dz,n,span,coast,.5,0);
    for(const mesh of skyline){
      const {position}=mesh.attributes,idx=mesh.index.array;
      const points=Array.from({length:position.count},(_,i)=>project([position.getX(i),position.getY(i),position.getZ(i)]));
      for(let i=0;i<idx.length;i+=3)triangle(points[idx[i]],points[idx[i+1]],points[idx[i+2]],0);
    }
    data=new Uint8Array(2*n*n);
    for(let i=0;i<n*n;i++){data[2*i]=heights[i];data[2*i+1]=coast[i];}
  }
  const map=new T.DataTexture(data,n,n,hasCoast?T.RGFormat:T.RedFormat,T.UnsignedByteType);
  map.name='Harbor / sunward static envelope';
  map.minFilter=map.magFilter=T.LinearFilter;map.generateMipmaps=false;map.needsUpdate=true;
  function offshoreShade(p) {
    const x=Math.floor((.5+(p.x-dx*p.y)/span)*n),z=Math.floor((.5+(p.z-dz*p.y)/span)*n);
    return hasCoast&&x>=0&&x<n&&z>=0&&z<n&&2*data[2*(z*n+x)+1]>Math.max(0,p.y+4);
  }
  return {map,shear:new T.Vector4(dx,dz,1/span,1/n),offshoreShade};
}

// Sunlight and wind-driven rain each see a different top surface. Use the
// same triangle coverage for both. Values are encoded in the caller's units.
function rasterizer(dx,dz,n,span,data,scale,offset) {
  const texel=n/span,limit=2**(8*data.BYTES_PER_ELEMENT)-1;
  const project=([x,y,z])=>[(x-y*dx)*texel+n*.5,(z-y*dz)*texel+n*.5,(y+offset)*scale];
  function triangle(p,q,r,side) {
    const ax=q[0]-p[0],az=q[1]-p[1],bx=r[0]-p[0],bz=r[1]-p[1];
    const det=ax*bz-bx*az;
    // Box faces at negative and positive extents have opposite winding.
    if((side?det*side:Math.abs(det))<.0001)return;
    const minX=Math.max(0,Math.floor(Math.min(p[0],q[0],r[0]))),maxX=Math.min(n,Math.ceil(Math.max(p[0],q[0],r[0])));
    const minZ=Math.max(0,Math.floor(Math.min(p[1],q[1],r[1]))),maxZ=Math.min(n,Math.ceil(Math.max(p[1],q[1],r[1])));
    for(let z=minZ;z<maxZ;z++){
      const v=z+.5-p[1];
      for(let x=minX;x<maxX;x++){
        const u=x+.5-p[0],a=(u*bz-v*bx)/det,b=(v*ax-u*az)/det;
        if(a<0||b<0||a+b>1)continue;
        const y=p[2]+a*(q[2]-p[2])+b*(r[2]-p[2]);
        const index=z*n+x;
        if(y>data[index])data[index]=Math.min(limit,Math.round(y));
      }
    }
  }
  return {project,triangle};
}
export function projectEnvelope(geometry,dx,dz,n,span,data,scale=1,offset=0) {
  const {project,triangle}=rasterizer(dx,dz,n,span,data,scale,offset);
  const limit=2**(8*data.BYTES_PER_ELEMENT)-1;
  const faces=[[0,1,3,2,1],[4,5,7,6,-1],[0,1,5,4,-1],[2,3,7,6,1],[0,2,6,4,1],[1,3,7,5,-1]];
  for(const g of geometry){
    const f=pose(g),[w,h,d]=g.size,vertices=[];
    for(let i=0;i<8;i++)vertices.push(project(f(i&1?w/2:-w/2,i&2?h/2:-h/2,i&4?d/2:-d/2)));
    for(const [a,b,c,d,side] of faces){
      // Axis-aligned tops cover most of the map, particularly the floor.
      // Pixel centres exactly on a box boundary count as covered.
      const p=vertices[a],q=vertices[b],r=vertices[c];
      if(side>0&&p[1]===q[1]&&q[0]===r[0]&&r[0]>p[0]&&r[1]>p[1]&&p[2]===q[2]&&p[2]===r[2]){
        const x0=Math.max(0,Math.ceil(p[0]-.5)),x1=Math.min(n,Math.floor(r[0]+.5));
        const z0=Math.max(0,Math.ceil(p[1]-.5)),z1=Math.min(n,Math.floor(r[1]+.5));
        const y=Math.min(limit,Math.round(p[2]));
        for(let z=z0;z<z1;z++)for(let i=z*n+x0,end=z*n+x1;i<end;i++)if(y>data[i])data[i]=y;
        continue;
      }
      triangle(vertices[a],vertices[b],vertices[c],side);triangle(vertices[a],vertices[c],vertices[d],side);
    }
  }
}
export const distantSunParameters=`
  uniform sampler2D harborHorizon;
  uniform vec4 harborShear;
  uniform float harborShadowDistance;
  float harborVisibility(vec2 coord,float h) {
    float blocker=texture2D(harborHorizon,coord).r*255.;
    return 1.-smoothstep(h+1.2,h+3.6,blocker);
  }
  float harborTwilight(vec2 uv,float h,float fade) {
    vec2 depths=textureLod(harborHorizon,uv,0.).rg*255.;
    // Zero encodes an empty ray even over the sea, whose level is negative.
    float local=smoothstep(h+1.2,h+3.6,depths.r)*step(.5,depths.r);
    float coast=smoothstep(max(.0,h+2.5),max(3.,h+6.5),depths.g*2.);
    return 1.-max(coast,local*fade);
  }
`;
export const distantSun=`
  float altitudeFade=smoothstep(.87,1.1,vViewPosition.z/harborShadowDistance);
  if(harborDusk>.5||altitudeFade>.0) {
    vec2 coord=(harborPoint.xz-harborPoint.y*harborShear.xy)*harborShear.z+.5;
    float inner=1.-smoothstep(.48,.5,max(abs(coord.x-.5),abs(coord.y-.5)));
    float lit;
    if(harborDusk>.5) {
      // Compare heights before interpolation to avoid stair steps at the
      // silhouette of towers over a kilometre away. One texel spans 2 m.
      vec2 pixel=coord/harborShear.w-.5;
      vec2 uv=(floor(pixel)+.5)*harborShear.w;
      vec2 stepUV=vec2(harborShear.w,.0),f=fract(pixel);
      f=f*f*(3.-2.*f);
      float a=harborTwilight(uv,harborPoint.y,altitudeFade);
      float b=harborTwilight(uv+stepUV.xy,harborPoint.y,altitudeFade);
      float c=harborTwilight(uv+stepUV.yx,harborPoint.y,altitudeFade);
      float d=harborTwilight(uv+stepUV.xx,harborPoint.y,altitudeFade);
      lit=mix(1.,mix(mix(a,b,f.x),mix(c,d,f.x),f.y),inner);
    }else{
      vec2 tap=vec2(harborShear.w*.73,.0);
      float factor=.25*(harborVisibility(coord+tap.xy,harborPoint.y)+harborVisibility(coord-tap.xy,harborPoint.y)
        +harborVisibility(coord+tap.yx,harborPoint.y)+harborVisibility(coord-tap.yx,harborPoint.y));
      lit=mix(1.,factor,altitudeFade*inner);
    }
    reflectedLight.directDiffuse*=lit;
    reflectedLight.directSpecular*=lit;
  }
`;
