import * as T from '../vendor/three.module.js';

// Each opaque patch carries linear colour and four material channels:
// roughness, metalness, amount of the individual vehicle tint, lamp circuit.
const axis=(i,s)=>[i===0?s:0,i===1?s:0,i===2?s:0];
const difference=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=v=>{const n=Math.hypot(...v)||1;return [v[0]/n,v[1]/n,v[2]/n];};
export const samples=(n,from=0,to=1)=>Array.from({length:n+1},(_,i)=>from+(to-from)*i/n);

// An indexed grid carries continuous normals within a patch. Adjacent pieces
// can meet at a deliberate crease, e.g. the outer folds of a wheel arch.
export function bodyBuilder() {
  const positions=[],normals=[],colours=[],surface=[],indices=[],colour=new T.Color();
  function grid(us,vs,point,outwards,finish) {
    const stride=us.length,start=positions.length/3,pts=vs.flatMap(v=>us.map(u=>point(u,v)));
    const [hex,roughness,metalness,paint=0,light=0]=finish;
    colour.setHex(hex);
    function triangle(a,b,c,hint) {
      const n=cross(difference(pts[b],pts[a]),difference(pts[c],pts[a]));
      if(dot(n,n)<1e-18)return;
      if(dot(n,hint)<0)indices.push(start+a,start+c,start+b);
      else indices.push(start+a,start+b,start+c);
    }
    for(let j=0;j<vs.length;j++)for(let i=0;i<stride;i++){
      const k=j*stride+i,p=pts[k];
      const hint=typeof outwards==='function'?outwards(us[i],vs[j]):outwards;
      const du=difference(pts[i<stride-1?k+1:k],pts[i?k-1:k]);
      const dv=difference(pts[j<vs.length-1?k+stride:k],pts[j?k-stride:k]);
      let normal=unit(cross(du,dv));
      if(dot(normal,normal)<.5)normal=unit(hint);
      if(dot(normal,hint)<0)normal=normal.map(v=>-v);
      positions.push(...p);normals.push(...normal);
      surface.push(roughness,metalness,paint,light);colours.push(colour.r,colour.g,colour.b);
      if(i<stride-1&&j<vs.length-1){
        triangle(k,k+1,k+stride,hint);
        triangle(k+1,k+stride+1,k+stride,hint);
      }
    }
  }
  function box(center,size,finish) {
    for(let side=0;side<3;side++)for(const s of [-1,1]){
      grid([-1,1],[-1,1],(u,v)=>{
        const p=center.slice();
        for(let k=0;k<3;k++){
          const a=(k+side)%3;
          p[a]+=.5*size[a]*[s,u,v][k];
        }
        return p;
      },axis(side,s),finish);
    }
  }
  // A short moulding follows the surface in both elevation and plan.
  function strip(points,normal,width,finish) {
    const line=points.map((p,i)=>{
      const tangent=difference(points[Math.min(points.length-1,i+1)],points[Math.max(0,i-1)]);
      const side=unit(cross(tangent,normal));
      return [-1,1].map(s=>p.map((c,j)=>c+side[j]*s*width*.5));
    });
    grid(line,[0,1],(pair,j)=>pair[j],normal,finish);
  }
  function finish() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colours,3));
    g.setAttribute('trafficFinish',new T.Float32BufferAttribute(surface,4));
    g.setIndex(indices);g.computeBoundingBox();g.computeBoundingSphere();
    return g;
  }
  return {grid,strip,box,finish};
}

// Normalised half-width and radius, axle +X. The right assembly is turned
// around local Y after applying the common spin. No reflected scale matrix.
export function trafficWheel(kind) {
  const b=bodyBuilder(),near=!!kind,bus=kind==='shuttle';
  const rubber=[0x24252a,.84,.025],inner=[0x15181c,.78,.1],alloy=[0xc3c9ce,.25,.64];
  const dark=[0x3c434b,.42,.54],face=[1,0,0],tau=2*Math.PI;
  const ring=(angle,[x,r])=>[x,r*Math.cos(angle),r*Math.sin(angle)];
  const radial=a=>[0,Math.cos(a),Math.sin(a)];
  const angles=samples(near?28:12,0,tau);
  const revolve=(profile,normal,finish)=>b.grid(angles,profile,ring,normal,finish);
  if(near){
    revolve([[-.91,.72],[-.98,.86]],[-1,0,0],rubber);
    revolve([[-.98,.86],[-.84,.97],[-.65,.995],[.65,.995],[.84,.97],[.98,.86]],radial,rubber);
    revolve([[.98,.86],[1,.77],[.923,.684]],face,rubber);
    for(const x of [-.45,.05,.53])revolve([[x-.065,1],[x+.065,1]],radial,inner);
    revolve([[.997,.828],[.999,.817]],face,inner);
    revolve([[.925,.694],[.991,.651],[.892,.615]],face,alloy);
    revolve([[.894,.616],[.62,.604],[.62,0]],face,inner);
    revolve([[.67,.508],[.67,.22]],face,dark);
    revolve([[.95,bus?.351:.202],[.98,0]],face,bus?alloy:dark);
    revolve([[.99,.106],[.99,0]],face,bus?dark:alloy);
    const screws=bus?8:5;
    for(let j=0;j<screws;j++){
      const [,y,z]=ring(j*tau/screws,[1,bus?.24:.157]);
      b.grid(samples(6,0,tau),[0,.027],(a,r)=>[.992,y+r*Math.sin(a),z+r*Math.cos(a)],face,bus?dark:alloy);
    }
    if(bus){
      // Ventilation slots between the swept faces of a smooth wheel cover.
      for(let j=0;j<12;j++)b.grid([-1,-.82,.74,1],[0,.53,1],(u,t)=>
        ring(tau*j/12+.28*t+u*(.27-.126*t),[.99-.079*u*u,.293+.373*t]),face,alloy);
    }else{
      // Paired tapered vanes on a recessed dark brake disc.
      for(let j=0;j<7;j++)for(const side of [-1,1]){
        b.grid([-1,-.67,.78,1],[0,.54,1],(u,t)=>ring(tau*j/7+(.042+.117*t)*side+.21*t+u*(.097-.039*t),
          [.963+.036*t-.069*u**4,.157+.495*t]),face,side===1?alloy:[0x7b8794,.29,.63]);
      }
    }
  }else{
    revolve([[-.9,1],[.91,1]],radial,rubber);
    revolve([[.91,1],[.975,.661]],face,rubber);
    revolve([[.975,.661],[.96,0]],face,[0x787d86,.42,.57]);
    for(let j=0;j<6;j++)b.grid([-1,1],[0,1],(u,t)=>
      ring(j*tau/6+.18*t+u*(.23-.114*t),[.992,.065+.59*t]),face,alloy);
  }
  const back=near?-.91:-.9;
  revolve([[back,0],[back,near?.72:1]],[-1,0,0],inner);
  return b.finish();
}
