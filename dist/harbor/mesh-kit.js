import * as T from '../vendor/three.module.js';

/** Metres, Y up. Local +Z is the outward face of a module. */
export const TAU = Math.PI * 2;
export const halfPi = Math.PI / 2;
export const add = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const scale = (a,s) => [a[0]*s,a[1]*s,a[2]*s];
export const lerp = (a,b,t) => add(a,scale(sub(b,a),t));
export const unit = a => scale(a,1/(Math.hypot(...a)||1));
export const cross = (a,b) => [a[1]*b[2]-b[1]*a[2],a[2]*b[0]-b[2]*a[0],a[0]*b[1]-b[0]*a[1]];
export function rng(seed) {
  return () => ((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
}
export function frame(origin,yaw=0) {
  const c=Math.cos(yaw),s=Math.sin(yaw);
  return (x,y,z)=>[origin[0]+c*x+s*z,origin[1]+y,origin[2]-s*x+c*z];
}
export function pose(geometry) {
  const rotation=quaternion(geometry.quaternion||geometry.rotation||0);
  const v=new T.Vector3();
  return (x,y,z)=>add(geometry.position,v.set(x,y,z).applyQuaternion(rotation).toArray());
}
const v=new T.Vector3(),euler=new T.Euler(),axisY=new T.Vector3(0,1,0);
const quaternion = r => r?.isQuaternion?r:Array.isArray(r)&&r.length===4?
  new T.Quaternion(...r):new T.Quaternion().setFromEuler(Array.isArray(r)?euler.set(...r):euler.set(0,r,0));

const palette = new Map();
function rgb(color) {
  if(!palette.has(color))palette.set(color,new T.Color(color));
  return palette.get(color);
}
export const mix = (a,b,t)=>rgb(a).clone().lerp(rgb(b),t).getHex();

export const steel={rough:.36,metal:.64};
export const paint={rough:.48,metal:.18};
export const stone={rough:.86,metal:.04,texture:1};
export const deck={rough:.82,metal:.03,texture:2};
export const timber={rough:.73,metal:.06,texture:3};
export const street={layer:'street'};
export const light=(glow,layer='street')=>({glow,layer,rough:.36});
export const nightStrip=(glow,layer='structure')=>({glow:-glow,layer,rough:.32,metal:.15});

const levelSize={vista:880,mass:430,structure:210,street:104,detail:62,trees:122,leaves:92};
const viewRanges={
  balanced:{vista:3600,mass:2150,structure:410,street:124,detail:48,trees:360,leaves:134},
  high:{vista:3600,mass:2150,structure:590,street:193,detail:92,trees:600,leaves:199},
  ultra:{vista:3600,mass:2150,structure:810,street:290,detail:144,trees:880,leaves:265}
};
function bucketKey(kind,layer,p) {
  const s=levelSize[layer];
  if(!s)throw new Error('Unknown scenery layer '+layer);
  return kind+'/'+layer+'/'+Math.round(p[0]/s)+'/'+Math.round(p[2]/s);
}
function values(opts) {return [opts.glow||0,opts.rough??.73,opts.metal??.11,opts.texture||0];}

// The cutout batches contain many small leaves with unit normals, bounded
// linear colours and atlas UVs. Normalized bytes and shorts are ordinary
// vertex attributes. Keep metre positions and the motion controls in floats.
// Fall back to float for any batch with HDR colour or tiled UV coordinates.
function foliageAttribute(key,values,stride){
  const signed=key==='normal',wide=key==='uv';
  if(!signed&&!wide&&key!=='color')return new T.Float32BufferAttribute(values,stride);
  const format=wide?Uint16Array:signed?Int8Array:Uint8Array;
  const out=new format(values.length),maximum=wide?65535:signed?127:255,min=signed?-1:0;
  for(let j=0;j<values.length;j++){
    const v=values[j];
    if(!(v>=min&&v<=1))return new T.Float32BufferAttribute(values,stride);
    out[j]=Math.round(maximum*v);
  }
  return new T.BufferAttribute(out,stride,true);
}

/**
 * Solid primitives share instance geometry. Sheets are indexed mesh batches for
 * authored contours, surface UVs, parallax façades and printed artwork.
 * Road co-ordinates are never reconstructed from neighbouring street props.
 */
export function cityMeshKit() {
  const cells=new Map(),emitters=[],occluders=[],lights=[],parts=new Set();
  const matrix=new T.Matrix4(),translation=new T.Vector3(),extent=new T.Vector3();
  function batch(kind,layer,center,instanced=false) {
    const key=bucketKey(kind,layer,center);
    let b=cells.get(key);
    if(!b) {
      b={kind,layer,key,instanced,positions:[],colors:[],effects:[],uvs:[],normals:[],indices:[],surfaces:0};
      cells.set(key,b);
    }
    return b;
  }
  function block(p,d,color,rotation=0,options={}) {
    const b=batch(options.shape||'block',options.layer||'structure',p,true);
    matrix.compose(translation.fromArray(p),quaternion(rotation),extent.fromArray(d));
    b.positions.push(...matrix.elements);
    b.effects.push(...values(options));
    b.colors.push(...rgb(color).toArray());
  }
  function beam(a,b,width,color,options={}) {
    const length=Math.hypot(...sub(b,a));
    if(length<.0001)return;
    const rotation=new T.Quaternion().setFromUnitVectors(axisY,v.fromArray(sub(b,a)).normalize());
    block(lerp(a,b,.5),[width,length,options.depth||width],color,rotation,options);
  }
  function tube(a,b,diameter,color,options={}) {
    beam(a,b,diameter,color,{...options,shape:'rod'});
  }
  function polyline(points,diameter,color,options={}) {
    for(let i=1;i<points.length;i++)tube(points[i-1],points[i],diameter,color,options);
  }
  function mesh(kind,points,uvs,color,properties,layer='mass',normal=null) {
    const b=batch(kind,layer,points[0]),idx=b.positions.length/3;
    const n=normal||unit(cross(sub(points[1],points[0]),sub(points[2],points[0])));
    b.surfaces++;
    const c=rgb(color).toArray();
    for(let j=0;j<points.length;j++) {
      b.positions.push(...points[j]);
      b.effects.push(...properties);
      b.uvs.push(...uvs[j]);
      b.normals.push(...n);
      b.colors.push(...c);
      if(j>=2)b.indices.push(idx,idx+j-1,idx+j);
    }
  }
  // The coast reuses grid vertices. Central differences preserve a continuous
  // normal over shared edges. Return a sampler on the same triangle diagonal
  // so a tree root or building footprint can be tied to an exact point.
  function terrain({x,z,w,d,n,m,height,tint}){
    const batchData=batch('panel','vista',[x+w*.5,0,z+d*.5]);
    const {positions,normals,uvs,colors,effects,indices}=batchData;
    const start=positions.length/3,dx=w/n,dz=d/m;
    const vertex=(i,j)=>start+i+j*(n+1);
    const y=(i,j)=>positions[vertex(i,j)*3+1];
    const color=rgb(tint).toArray();
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
      const px=x+i*dx,pz=z+j*dz,index=vertex(i,j);
      positions.push(px,height(px,pz),pz);uvs.push(i/n,j/m);colors.push(...color);effects.push(0,.936,0,9);
      if(i&&j)indices.push(index-n-2,index-1,index-n-1,index-n-1,index-1,index);
    }
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
      const px=x+i*dx,pz=z+j*dz;
      const gx=((i<n?y(i+1,j):height(px+dx,pz))-(i>0?y(i-1,j):height(px-dx,pz)))/(2*dx);
      const gz=((j<m?y(i,j+1):height(px,pz+dz))-(j>0?y(i,j-1):height(px,pz-dz)))/(2*dz);
      normals.push(...unit([-gx,1,-gz]));
    }
    batchData.surfaces++;
    return (px,pz)=>{
      const u=(px-x)/dx,v=(pz-z)/dz,i=Math.floor(u),j=Math.floor(v);
      if(i<0||i>=n||j<0||j>=m)return -Infinity;
      const a=u-i,b=v-j;
      return a+b<1?y(i,j)*(1-a-b)+y(i+1,j)*a+y(i,j+1)*b:
        y(i+1,j+1)*(a+b-1)+y(i+1,j)*(1-b)+y(i,j+1)*(1-a);
    };
  }
  function panel(pts,color,opts={}) {
    mesh(opts.material||'panel',pts,[[0,0],[1,0],[1,1],[0,1]],color,values(opts),opts.layer||'structure');
  }
  function sign(p,width,height,yaw,tile,opts={}) {
    const f=frame(p,yaw),w=width/2,h=height/2;
    const uv=tile.uv;
    mesh('print',[f(-w,-h,0),f(w,-h,0),f(w,h,0),f(-w,h,0)],uv,
      0xffffff,[opts.glow??1,.42,.12,opts.motion||0],opts.layer||'street');
    if(opts.halo)emit(f(0,-h*.7,.3),opts.halo,opts.radius||6,opts.power??.75);
  }
  function emit(p,color,radius=10,power=1) {emitters.push({p,color,radius,power});}
  function lamp(id,position,target,color,intensity,angle=.97,role='street') {
    // A close underpass lens can be only a few metres above the body. Limit
    // its direct pool in working-camera exposure while retaining broad spill.
    const clearance=Math.max(.75,position[1]-target[1]-1.15);
    const setback=Math.hypot(position[0]-target[0],position[2]-target[2]);
    const power=Math.min(intensity,4.1*clearance**2+.91*setback**2);
    lights.push({id,position,target,color,intensity:power,angle,role,range:30,penumbra:.58,surfaceY:target[1]>.9?target[1]:0,practical:true});
    emit(target,color,Math.sqrt(intensity)*.44,intensity/2050);
  }
  function shade(p,width,depth,power=.6,falloff=3) {occluders.push({p,width,depth,power,falloff});}
  function cover(g) {parts.add(g.id);}
  const kit={residents:[],terrain,block,beam,tube,polyline,mesh,panel,sign,emit,lamp,shade,cover,emitters,occluders,lights,parts};
  function compile(root,materials) {
    const groups=[],byKind={},bounds=new T.Box3();
    let triangles=0,objects=0;
    for(const b of cells.values()) {
      let object;
      const name=['rod','block','crown','pot'].includes(b.kind)?'structure':b.kind;
      if(!materials[name])throw new Error('Missing city material '+name);
      const material=materials[name];
      if(b.instanced) {
        const g=b.kind==='rod'?new T.CylinderGeometry(.5,.5,1,8):
          b.kind==='crown'?new T.SphereGeometry(.5,9,6):
          b.kind==='pot'?new T.CylinderGeometry(.5,.39,1,12):new T.BoxGeometry();
        g.setAttribute('harborSurface',new T.InstancedBufferAttribute(new Float32Array(b.effects),4));
        object=new T.InstancedMesh(g,material,b.positions.length/16);
        object.instanceMatrix.array.set(b.positions);
        object.instanceColor=new T.InstancedBufferAttribute(new Float32Array(b.colors),3);
        object.computeBoundingBox();
        object.computeBoundingSphere();
        bounds.copy(object.boundingBox);
        // Repeated sphere unions can drift towards the first emitted lamp
        // or girder. The world AABB supplies a conservative tighter bound.
        if(bounds.getSize(extent).length()<2*object.boundingSphere.radius)
          bounds.getBoundingSphere(object.boundingSphere);
      } else {
        const g=new T.BufferGeometry();
        for (const [key,list,stride] of [['position',b.positions,3],['normal',b.normals,3],['color',b.colors,3],['uv',b.uvs,2],['harborSurface',b.effects,4]]) {
          g.setAttribute(key,b.kind==='leaves'?foliageAttribute(key,list,stride):new T.Float32BufferAttribute(list,stride));
        }
        g.setIndex(b.indices);
        g.computeBoundingBox();
        g.computeBoundingSphere();
        bounds.copy(g.boundingBox);
        object=new T.Mesh(g,material);
      }
      object.name='Harbor / '+b.key;
      // Distant coastal batches are opaque. Submit them after streets and
      // buildings so a closed façade can reject the whole background in depth.
      if(b.layer==='vista'&&!material.transparent)object.renderOrder=100;
      object.receiveShadow=b.layer!=='vista';
      object.userData.renderDetail=b.layer;
      object.userData.skipContactAO=b.layer==='vista'||b.kind==='leaves';
      object.matrixAutoUpdate=false;
      root.add(object);
      const count=object.geometry.index.count/3*(b.instanced?object.count:1);
      triangles+=count;
      objects+=b.instanced?object.count:b.surfaces;
      byKind[b.kind]=(byKind[b.kind]||0)+count;
      const shadow=(!['vista','detail','leaves'].includes(b.layer)&&!['print','asphalt','water','leaves','marking','glass'].includes(b.kind))||
        (b.layer==='trees'&&b.kind==='leaves'&&material.alphaTest>0);
      groups.push({object,layer:b.layer,shadow,count,box:bounds.clone()});
    }
    cells.clear();
    const stats={triangles,objects,batches:groups.length,byKind,parts:parts.size,
      activeDistanceBatches:0,activeDistanceTriangles:0,shadowDistanceBatches:0,shadowDistanceTriangles:0};
    let previous=new T.Vector3(Infinity,Infinity,Infinity),lastQuality,lastReach;
    function update(p,quality,castDistance,massMargin=325) {
      const massReach=castDistance+massMargin;
      if(previous.distanceToSquared(p)<16&&lastQuality===quality&&lastReach===massReach)return;
      const t0=performance.now();
      const ranges=viewRanges[quality];
      previous.copy(p);lastQuality=quality;lastReach=massReach;
      let drawn=0,active=0,casters=0,shadows=0;
      for(const {object,box,layer,shadow,count} of groups) {
        const d=box.distanceToPoint(p);
        object.visible=d<ranges[layer]+(object.visible?12:0);
        const reach=layer==='mass'?massReach:layer==='structure'?castDistance+24:castDistance*.7;
        object.castShadow=shadow&&object.visible&&d<reach+(object.castShadow?6:0);
        if(object.visible){drawn+=count;active++;}
        if(object.castShadow){shadows+=count;casters++;}
      }
      Object.assign(stats,{activeDistanceBatches:active,activeDistanceTriangles:drawn,
        shadowDistanceBatches:casters,shadowDistanceTriangles:shadows,visibilityCpuMs:performance.now()-t0});
    }
    function dispose() {
      for(const {object} of groups){object.removeFromParent();object.dispose?.();object.geometry.dispose();}
      groups.length=0;
    }
    return {groups,stats,update,dispose};
  }
  return {...kit,compile};
}
