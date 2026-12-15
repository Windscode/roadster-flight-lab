// Closest geometric witnesses in the vehicle frame, in metres. Capsules
// represent nominal rods with rounded ends, not the stepped collars.
// Return the deepest point in a reserved shape, or the nearest point
// outside. Negative gaps are not minimum translation distances.
import {SEAL_OUTLINE} from './vehicle-layout.js';

const clamp=t=>t<0?0:t>1?1:t;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(p,d,r)=>[p[0]+d[0]*r,p[1]+d[1]*r,p[2]+d[2]*r];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

function segment(a,b){
  const d=sub(b,a);
  return {a,d,dd:dot(d,d)};
}

// Minimise the quadratic over two segment parameters in [0,1]. Clamp the
// second optimum, then re-solve the first on its active boundary.
function segments(line,edge,best){
  const {a:p,d:u,dd:uu}=line,{a:q,d:v,dd:vv}=edge;
  const x=p[0]-q[0],y=p[1]-q[1],z=p[2]-q[2];
  const uv=dot(u,v),up=u[0]*x+u[1]*y+u[2]*z,vp=v[0]*x+v[1]*y+v[2]*z;
  const det=uu*vv-uv*uv;
  let s=det>1e-14*uu*vv?clamp((uv*vp-up*vv)/det):0;
  const t=vv===0?0:clamp((uv*s+vp)/vv);
  if(uu!==0)s=clamp((uv*t-up)/uu);
  const d2=(x+u[0]*s-v[0]*t)**2+(y+u[1]*s-v[1]*t)**2+(z+u[2]*s-v[2]*t)**2;
  if(d2<best.d2){
    best.d2=d2;
    best.axis=add(p,u,s);
    best.point=add(q,v,t);
  }
}

function witness(best,ra,rb,line,other){
  const d=Math.sqrt(best.d2);
  let n=sub(best.point,best.axis);
  if(d<1e-10){
    // The two centre lines met, or the rod axis pierced a face. The
    // radial witness has no unique direction in this case.
    if(other)n=cross(line.d,other.d);
    if(!other||dot(n,n)<1e-24)n=cross(line.d,Math.abs(line.d[0])>Math.abs(line.d[2])?[0,0,1]:[1,0,0]);
  }
  const scale=Math.sqrt(dot(n,n));
  if(!scale)n=[1,0,0];
  return {gapM:d-ra-rb,a:add(best.point,n,-ra/(scale||1)),b:add(best.axis,n,rb/(scale||1))};
}

export function capsulePair(a,b){
  const best={d2:Infinity},line=segment(b.a,b.b),other=segment(a.a,a.b);
  segments(line,other,best);
  return witness(best,a.radius,b.radius,line,other);
}

function testFace(line,tri,best){
  const {p,n,nn,edges}=tri;
  if(nn>1e-26){
    // Project the point on the rod nearest the plane, including a possible
    // piercing point. Any closer constrained solution is on a face edge.
    const height=dot(n,sub(line.a,p)),slope=dot(n,line.d);
    const t=slope?clamp(-height/slope):0,h=height+slope*t,d2=h*h/nn;
    if(d2>=best.d2)return;
    const axis=add(line.a,line.d,t),point=add(axis,n,-h/nn);
    let inside=true;
    for(const edge of edges){
      if(dot(sub(point,edge.a),edge.inward)<-1e-23){inside=false;break;}
    }
    if(inside){
      best.d2=d2;best.point=point;best.axis=axis;
      return;
    }
  }
  for(const edge of edges)segments(line,edge,best);
}

// The shell is fixed in a scan. Build one bounding sphere hierarchy per
// nozzle. Closest distances are to actual triangle faces, edges and points.
function tree(faces){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const f of faces)for(const {a} of f.edges)for(let i=0;i<3;i++){
    lo[i]=Math.min(lo[i],a[i]);hi[i]=Math.max(hi[i],a[i]);
  }
  const span=sub(hi,lo),c=add(lo,span,.5),r=.5*Math.sqrt(dot(span,span));
  const node={c,r};
  if(faces.length<=8)node.faces=faces;
  else{
    const k=span.indexOf(Math.max(...span));
    faces.sort((a,b)=>a.p[k]-b.p[k]);
    const m=faces.length>>1;
    node.left=tree(faces.slice(0,m));node.right=tree(faces.slice(m));
  }
  return node;
}
function distanceBound(line,node){
  const {a,d,dd}=line,{c,r}=node;
  const x=c[0]-a[0],y=c[1]-a[1],z=c[2]-a[2];
  const t=dd?clamp((x*d[0]+y*d[1]+z*d[2])/dd):0;
  const gap=Math.sqrt((x-t*d[0])**2+(y-t*d[1])**2+(z-t*d[2])**2)-r;
  return gap<=0?0:gap*gap;
}
function descend(line,node,best){
  if(node.faces){
    for(const face of node.faces)testFace(line,face,best);
  }else{
    const {left,right}=node,l=distanceBound(line,left),r=distanceBound(line,right);
    if(l<r){
      if(l<best.d2)descend(line,left,best);
      if(r<best.d2)descend(line,right,best);
    }else{
      if(r<best.d2)descend(line,right,best);
      if(l<best.d2)descend(line,left,best);
    }
  }
}

export function meshQuery({points,faces}){
  const vertices=[];
  for(let i=0;i<points.length;i+=3)vertices.push([points[i],points[i+1],points[i+2]]);
  const triangles=[];
  for(let i=0;i<faces.length;i+=3){
    const p=vertices[faces[i]],q=vertices[faces[i+1]],r=vertices[faces[i+2]];
    const edges=[segment(p,q),segment(q,r),segment(r,p)];
    const n=cross(edges[0].d,edges[1].d);
    for(const e of edges)e.inward=cross(n,e.d);
    triangles.push({p,n,nn:dot(n,n),edges});
  }
  const root=tree(triangles);
  return link=>{
    const line=segment(link.a,link.b),best={d2:Infinity};
    descend(line,root,best);
    return witness(best,0,link.radius,line);
  };
}

export function wheelGap(points,centre,angle,tyre){
  // The whole wheel cylinder is reserved, including the hollow rim.
  const c=Math.cos(angle),s=Math.sin(angle),[cx,cy,cz]=centre;
  const {halfWidth,radius}=tyre;
  let gapM=Infinity,best;
  for(let i=0;i<points.length;i+=3){
    const x=points[i]-cx,y=points[i+1]-cy,z=points[i+2]-cz;
    const l=x*c-z*s,h=Math.abs(l)-halfWidth;
    if(h>=gapM)continue;
    const t=x*s+z*c,r=Math.sqrt(t*t+y*y),k=r-radius;
    const d=h>0&&k>0?Math.sqrt(h*h+k*k):Math.max(h,k);
    if(d<gapM){gapM=d;best={i,l,t,y,r,h,k};}
  }
  const {i,l,t,y,r,h,k}=best;
  const v=h>0||h>=k?(l<0?-halfWidth:halfWidth):l;
  const scale=k>0||k>h?radius/(r||1):1;
  const w=!r&&k>h?radius:t*scale;
  return {gapM,a:[points[i],points[i+1],points[i+2]],b:[cx+c*v+s*w,cy+y*scale,cz-s*v+c*w]};
}

export function trayGap(section,y){
  // This is a lateral distance in the nominal uncut tray plane, not a
  // three-dimensional distance to a pressure vessel or a cut-out.
  let best=null;
  for(let k=0;k<section.length;k+=2){
    const x=section[k],z=section[k+1];
    let inside=false,nearest=Infinity,b;
    for(let i=0,j=SEAL_OUTLINE.length-1;i<SEAL_OUTLINE.length;j=i++){
      const [u,v]=SEAL_OUTLINE[j],[xx,zz]=SEAL_OUTLINE[i],dx=xx-u,dz=zz-v;
      if((v>z)!==(zz>z)&&x<u+(z-v)*dx/dz)inside=!inside;
      const t=clamp(((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz));
      const tx=u+dx*t,tz=v+dz*t,d2=(tx-x)**2+(tz-z)**2;
      if(d2<nearest){nearest=d2;b=[tx,y,tz];}
    }
    const gapM=(inside?-1:1)*Math.sqrt(nearest);
    if(!best||gapM<best.gapM)best={gapM,a:[x,y,z],b};
  }
  return best;
}
