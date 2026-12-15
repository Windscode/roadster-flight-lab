// Original vehicle tooling. Curves, tensor patches and turned parts are all
// authored in metres. Patches are indexed independently, so a hard break in
// paint highlights remains deliberate even after static materials are batched.
import * as T from './vendor/three.module.js';

export const {PI,cos,sin,sqrt,hypot,abs,min,max,pow,exp}=Math;
export const tau=PI*2;
export const clamp=(x,a=0,b=1)=>max(a,min(b,x));
export const mix=(a,b,t)=>a+(b-a)*t;
export const blend=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
export const move=(p,x,y,z)=>[p[0]+x,p[1]+y,p[2]+z];
export const ease=t=>t*t*(3-2*t);
export const ramp=(a,b,x)=>ease(clamp((x-a)/(b-a)));
export const bez=(a,b,c,d,t)=>blend(blend(blend(a,b,t),blend(b,c,t),t),blend(blend(b,c,t),blend(c,d,t),t),t);
export const steps=(length,fn)=>Array.from({length:length+1},(_,i)=>fn(i/length,i));
export function node(parent,name,p=[0,0,0]){
  const o=new T.Group();o.name=name;o.position.set(...p);parent?.add(o);return o;
}

// Natural cubic interpolation through a small set of body stations, with
// continuous second derivatives along each rail. Precompute the tridiagonal
// solve once. Extrapolate only the end tangent for differential sampling.
export function spline(keys){
  const x=keys.map(k=>k[0]),y=keys.map(k=>k[1]),n=x.length-1;
  const h=keys.slice(1).map((k,i)=>k[0]-x[i]),s=h.map((v,i)=>(y[i+1]-y[i])/v);
  const upper=Array(n+1).fill(0),p=Array(n+1).fill(0);
  for(let i=1;i<n;i++){
    const d=2*(h[i-1]+h[i])-h[i-1]*upper[i-1];
    upper[i]=h[i]/d;p[i]=(6*(s[i]-s[i-1])-h[i-1]*p[i-1])/d;
  }
  for(let i=n-1;i>0;i--)p[i]-=upper[i]*p[i+1];
  const b=h.map((v,i)=>s[i]-v*(2*p[i]+p[i+1])/6);
  const d=h.map((v,i)=>(p[i+1]-p[i])/(6*v));
  const lastSlope=s[n-1]+h[n-1]*(p[n-1]+2*p[n])/6;
  return z=>{
    if(z<x[0])return y[0]+(z-x[0])*b[0];
    if(z>x[n])return y[n]+(z-x[n])*lastSlope;
    let i=0;
    while(i<n-1&&z>x[i+1])i++;
    const t=z-x[i];
    return y[i]+t*(b[i]+t*(p[i]*.5+t*d[i]));
  };
}

// Build a triangle grid from continuous or nonuniform parameters. Derivatives
// can be supplied independently of the trimming domain, so wheel and lamp
// openings cannot pinch the normals of a previously smooth wing.
export function patch(nu,nv,point,orient=false,normal=null){
  const cols=nu+1,count=cols*(nv+1);
  const positions=new Float32Array(count*3),uv=new Float32Array(count*2);
  const normals=normal?new Float32Array(count*3):null;
  const index=count>65535?new Uint32Array(nu*nv*6):new Uint16Array(nu*nv*6);
  for(let j=0,k=0;j<=nv;j++)for(let i=0;i<=nu;i++,k++){
    const u=i/nu,v=j/nv,p=point(u,v,i,j);
    positions[k*3]=p[0];positions[k*3+1]=p[1];positions[k*3+2]=p[2];
    uv[k*2]=p[3]??u;uv[k*2+1]=p[4]??v;
    if(normals)normals.set(normal(u,v,i,j),k*3);
  }
  let reverse=orient===true;
  if(Array.isArray(orient)){
    const i=3*(Math.floor(nv*.45)*cols+Math.floor(nu*.45));
    const centre=new T.Vector3().fromArray(positions,i);
    const a=new T.Vector3().fromArray(positions,i+3).sub(centre);
    const b=new T.Vector3().fromArray(positions,i+3*cols).sub(centre);
    reverse=a.cross(b).dot(new T.Vector3(...orient))<0;
  }
  for(let j=0,k=0;j<nv;j++)for(let i=0;i<nu;i++){
    const a=j*cols+i,b=a+(reverse?cols:1),c=a+(reverse?1:cols),d=a+cols+1;
    index[k++]=a;index[k++]=b;index[k++]=d;
    index[k++]=a;index[k++]=d;index[k++]=c;
  }
  const g=new T.BufferGeometry();
  g.setIndex(new T.BufferAttribute(index,1));
  g.setAttribute('position',new T.BufferAttribute(positions,3));
  g.setAttribute('uv',new T.BufferAttribute(uv,2));
  if(normals)g.setAttribute('normal',new T.BufferAttribute(normals,3));
  else g.computeVertexNormals();
  // Collapsed patch corners intentionally cap tapered tips. Borrow the
  // adjacent derivative, avoiding a NaN in WebGL or the GLB tangent basis.
  const n=g.attributes.normal.array;
  for(let i=0;i<count*3;i+=3){
    if(n[i]*n[i]+n[i+1]*n[i+1]+n[i+2]*n[i+2]>.5)continue;
    const source=i?i-3:3;
    n[i]=n[source];n[i+1]=n[source+1];n[i+2]=n[source+2];
    if(n[i]*n[i]+n[i+1]*n[i+1]+n[i+2]*n[i+2]<.5)n[i+1]=1;
  }
  return g;
}

export function differential(fn,u,v,sign=1){
  const d=.00012,a=fn(u-d,v),b=fn(u+d,v),c=fn(u,v-d),e=fn(u,v+d);
  const ax=b[0]-a[0],ay=b[1]-a[1],az=b[2]-a[2],bx=e[0]-c[0],by=e[1]-c[1],bz=e[2]-c[2];
  const x=ay*bz-az*by,y=az*bx-ax*bz,z=ax*by-ay*bx,k=sign/(hypot(x,y,z)||1);
  return [x*k,y*k,z*k];
}

export function path(points,radius,segments=8,smooth=0,closed=false){
  const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)),closed);
  return new T.TubeGeometry(curve,smooth||max(1,points.length-1),radius,segments,closed);
}

export function rounded(w,h,d,r=.008,segments=2){
  if(!r)return new T.BoxGeometry(w,h,d);
  const half=[w/2,h/2,d/2],R=min(r,...half),n=segments*2+1;
  const g=new T.BoxGeometry(1,1,1,n,n,n);
  const p=g.attributes.position,m=g.attributes.normal;
  const dir=new T.Vector3(),base=new T.Vector3();
  for(let i=0;i<p.count;i++){
    dir.fromBufferAttribute(p,i);
    for(let k=0;k<3;k++){
      const f=dir.getComponent(k)*n,sign=Math.sign(f);
      base.setComponent(k,(half[k]-R)*sign);
      dir.setComponent(k,sign*max(0,abs(f)-1));
    }
    dir.normalize();base.addScaledVector(dir,R);
    p.setXYZ(i,base.x,base.y,base.z);m.setXYZ(i,dir.x,dir.y,dir.z);
  }
  return g;
}

export function oriented(g,axis){
  if(axis==='x')g.rotateZ(-PI/2);
  if(axis==='z')g.rotateX(PI/2);
  return g;
}
export function turn(profile,axis='y',segments=48){
  const g=new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),segments);
  // LatheGeometry averages adjacent cross-section normals but leaves the
  // length below one on corners. Always emit a unit basis for export.
  g.normalizeNormals();
  return oriented(g,axis);
}
export function pivot(o,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],length=hypot(dx,dy,dz);
  o.position.set(a[0]+dx*.5,a[1]+dy*.5,a[2]+dz*.5);
  o.quaternion.setFromUnitVectors(yAxis,linkDir.set(dx,dy,dz).normalize());
  o.scale.y=length;
}
const yAxis=new T.Vector3(0,1,0),linkDir=new T.Vector3();

export function part(parent,name,g,m,p=[0,0,0],shadow=true){
  const mesh=new T.Mesh(g,m);mesh.name=name;mesh.position.set(...p);parent.add(mesh);
  mesh.castShadow=shadow&&!m.transparent;mesh.receiveShadow=true;
  return mesh;
}

function join(input){
  if(input.length===1)return input[0];
  const count=input.reduce((n,g)=>n+g.attributes.position.count,0);
  const length=input.reduce((n,g)=>n+(g.index?.count??g.attributes.position.count),0);
  const p=new Float32Array(count*3),n=new Float32Array(count*3),uv=new Float32Array(count*2);
  const index=count>65535?new Uint32Array(length):new Uint16Array(length);
  let i=0,k=0;
  for(const g of input){
    p.set(g.attributes.position.array,i*3);n.set(g.attributes.normal.array,i*3);uv.set(g.attributes.uv.array,i*2);
    if(g.index){for(const j of g.index.array)index[k++]=i+j;}
    else for(let j=0;j<g.attributes.position.count;j++)index[k++]=i+j;
    i+=g.attributes.position.count;
  }
  const g=new T.BufferGeometry();
  g.setIndex(new T.BufferAttribute(index,1));g.setAttribute('position',new T.BufferAttribute(p,3));
  g.setAttribute('normal',new T.BufferAttribute(n,3));g.setAttribute('uv',new T.BufferAttribute(uv,2));
  return g;
}

// Tapered tips and the centres of drilled marks may collapse a grid edge.
// Keep the UV seam and the independently authored normals, but never export
// an indexed triangle with effectively zero area.
function trimTips(g){
  const p=g.attributes.position.array,index=g.index?.array;
  if(!index)return g;
  let k=0;
  for(let j=0;j<index.length;j+=3){
    const a=3*index[j],b=3*index[j+1],c=3*index[j+2];
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
    if(nx*nx+ny*ny+nz*nz<=1e-20)continue;
    index[k++]=index[j];index[k++]=index[j+1];index[k++]=index[j+2];
  }
  if(k<index.length)g.setIndex(new T.BufferAttribute(index.slice(0,k),1));
  return g;
}

// The batch boundary is also the pivot boundary. No articulated mesh is
// merged with its parent. No material array or draw group survives batching.
export class Batch {
  constructor(parent,name,shadow=false){
    this.parent=parent;this.name=name;this.shadow=shadow;this.byMaterial=new Map();
  }
  add(m,g,p,rot){
    if(rot)g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rot)));
    if(p)g.translate(...p);
    if(!this.byMaterial.has(m))this.byMaterial.set(m,[]);
    this.byMaterial.get(m).push(g);
    return g;
  }
  grid(m,...args){return this.add(m,patch(...args));}
  pipe(m,points,r,n=6,smooth=0,closed=false){return this.add(m,path(points,r,n,smooth,closed));}
  block(m,p,w,h,d,r,rot,segments=1){return this.add(m,rounded(w,h,d,r,segments),p,rot);}
  cylinder(m,p,r,h,axis='y',n=24,rt=r){
    return this.add(m,oriented(new T.CylinderGeometry(rt,r,h,n),axis),p);
  }
  ring(m,p,r,r2,axis='z',n=36,section=6){
    const g=new T.TorusGeometry(r,r2,section,n);
    if(axis==='x')g.rotateY(PI/2);if(axis==='y')g.rotateX(PI/2);
    return this.add(m,g,p);
  }
  rail(m,p,q,r=.012,n=8){
    const dir=new T.Vector3(...q).sub(new T.Vector3(...p));
    return this.add(m,new T.CylinderGeometry(r,r,dir.length(),n)
      .applyQuaternion(new T.Quaternion().setFromUnitVectors(yAxis,dir.normalize())),blend(p,q,.5));
  }
  finish(){
    for(const [m,geos] of this.byMaterial){
      const shadow=typeof this.shadow==='function'?this.shadow(m):this.shadow;
      const g=trimTips(join(geos));g.name=this.name+' · '+m.name;
      part(this.parent,g.name,g,m,undefined,shadow);
    }
    this.byMaterial.clear();return this.parent;
  }
}
