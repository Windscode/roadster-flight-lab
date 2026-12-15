import * as T from './vendor/three.module.js';
import {CITY_FLIGHT_ROUTE as route} from './city-flight-challenge.js';

// Virtual, depth-tested task paint. Geometry is expressed in metres with the
// inside edge of every gate trim exactly on the scored aperture. No lights,
// bodies or scene queries are added. All stages share one vertex buffer.
export function createTaskMarkers(scene) {
  const xyz=[],rgba=[],indices=[],stages=[];
  const night=new T.Color(0x092235),white=new T.Color(0xf0fffe);
  const cyan=new T.Color(0x44fff0),gold=new T.Color(0xffad38),green=new T.Color(0x70ff9a);
  const y=route.surfaceY+.037;
  const floor=(x,z)=>[x,y,z];
  let phase=0;
  function quad(a,b,c,d,color,opacity=1){
    const i=xyz.length/3;
    for(const point of [a,b,c,d]){
      xyz.push(...point);rgba.push(color.r,color.g,color.b,opacity);
      stages.push(phase);
    }
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  function stripe(x,z,u,v,w,color,opacity=1){
    const r=w*.5/Math.hypot(u-x,v-z),nx=(v-z)*r,nz=(x-u)*r;
    quad(floor(x+nx,z+nz),floor(u+nx,v+nz),floor(u-nx,v-nz),floor(x-nx,z-nz),color,opacity);
  }
  function arrow(x,z,size,color){
    for(const side of [-1,1])stripe(x+size*side,z-size*.58,x,z,.16*size,color);
  }
  function dial({center:[x,,z],radiusM:r},color){
    const n=96;
    for(let i=0;i<n;i++){
      const p=(rad,j)=>floor(x+Math.cos(j*Math.PI*2/n)*rad,z+Math.sin(j*Math.PI*2/n)*rad);
      quad(p(r-.17,i),p(r,i),p(r,i+1),p(r-.17,i+1),color);
      if(i%4===0){
        const long=i%24===0;
        quad(p(r+.05,i-.38),p(r+(long ? .67 : .28),i-.38),p(r+(long ? .67 : .28),i+.38),p(r+.05,i+.38),long?white:color);
      }
    }
  }
  const {start,takeoff:b,gate:g,landing:pad}=route;
  const [cx,cy,cz]=g.center,[px,,pz]=pad.center;
  dial(start,cyan);
  for(let z=start.center[2]+5;z<b.minZ-1;z+=5)arrow(cx,z,1.2,cyan);
  phase=1;
  for(const x of [b.minX,b.maxX])stripe(x,b.minZ,x,b.maxZ,.23,gold);
  for(const z of [b.minZ,b.maxZ]){
    for(let j=0;j<24;j++){
      const x=i=>b.minX+(b.maxX-b.minX)*i/24;
      stripe(x(j),z,x(j+1),z,.52,j%2?gold:night);
    }
  }
  for(const side of [-1,1])for(let z=b.minZ+1.4;z<b.maxZ;z+=1.8){
    const x=side===1?b.maxX:b.minX;
    stripe(x-side*.42,z-.56,x-side*1.44,z,.2,gold,.72);
  }
  for(let i=0;i<3;i++)arrow(cx,(b.minZ+b.maxZ)/2+i*1.6,1.75,gold);

  phase=2;
  const {halfWidthM:w,halfHeightM:h}=g;
  const gateRect=(x1,y1,x2,y2,color,a=1)=>{
    const p=(x,y)=>[cx+x,cy+y,cz];
    quad(p(x1,y1),p(x2,y1),p(x2,y2),p(x1,y2),color,a);
  };
  for(const side of [-1,1]){
    gateRect(side*w,-h,side*(w+.09),h,cyan);
    gateRect(-w-.09,side*h,w+.09,side*(h+.09),cyan);
    gateRect(side*(w+.09),-h,side*(w+.35),h,cyan,.12);
    gateRect(-w,side*(h+.09),w,side*(h+.35),cyan,.11);
    gateRect(side*(w+.1),-.07,side*(w+.65),.07,white);
    for(const end of [-1,1]){
      gateRect(side*(w+.12),end*(h-1.04),side*(w+.31),end*(h+.31),white);
      gateRect(side*(w-1.16),end*(h+.12),side*(w+.12),end*(h+.31),white);
      for(let i=1;i<=4;i++)gateRect(side*(w+.13),end*(.37+i*.23),side*(w+.28),end*(.45+i*.23),cyan);
    }
    for(let z=b.maxZ+1;z<cz;z+=2.5)stripe(cx+w*side,z,cx+w*side,z+1.5,.17,cyan);
    const x=cx+w*side;
    stripe(x-.72,cz,x+.72,cz,.16,white);
  }
  for(let z=b.maxZ+4;z<cz;z+=5)arrow(cx,z,1.4,cyan);

  phase=3;
  dial(pad,green);
  for(const side of [-1,1]){
    stripe(px+side*.6,pz,px+side*3,pz,.14,white);
    stripe(px,pz+side*.6,px,pz+side*3,.14,white);
    for(const x of [pad.bounds.minX,pad.bounds.maxX]){
      const z=side>0?pad.bounds.maxZ:pad.bounds.minZ;
      stripe(x,z,px+(x-px)*.63,z,.24,green);
      stripe(x,z,x,z-side*2.4,.24,green);
    }
  }
  for(let z=cz+4;z<pad.bounds.minZ-2;z+=4)arrow(px,z,.92,green);

  const geometry=new T.BufferGeometry(),tint=new T.Float32BufferAttribute(rgba,4);
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('color',tint);geometry.setIndex(indices);geometry.computeBoundingSphere();
  const material=new T.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthTest:true,depthWrite:false,
    toneMapped:false,side:T.DoubleSide,forceSinglePass:true
  });
  const root=new T.Mesh(geometry,material);
  root.name='Forum flight markings · observer';
  root.visible=false;root.renderOrder=3;scene?.add(root);
  let active=-2;
  return {
    root,
    update(visible,state){
      root.visible=!!visible;
      if(!root.visible)return;
      const next=state?.running?['drive','takeoff','gate','landing'].indexOf(state.phase):-1;
      if(next===active)return;
      active=next;
      for(let i=0;i<stages.length;i++){
        const muted=active>stages[i];
        const alpha=muted ? .2 : active>=0&&stages[i]>active+1 ? .62 : 1;
        tint.setW(i,rgba[i*4+3]*alpha);
      }
      tint.needsUpdate=true;
    },
    dispose(){root.removeFromParent();geometry.dispose();material.dispose();}
  };
}

// Paired dashed edge lights at the height of a recorded CG path. The
// reference has no mass, collision path, raycast or pilot authority.
// Construct it only when an eligible coached practice is prepared.
export function createReferencePath(scene,samples){
  if(!scene||!Array.isArray(samples)||samples.length<2)return null;
  const positions=[],index=[];
  let travelled=0;
  for(let i=1;i<samples.length;i++){
    const a=samples[i-1].position,b=samples[i].position;
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,d=Math.hypot(dx,dy,dz);
    if(d<1e-6)continue;
    const end=travelled+d;
    const at=(s,x,y)=>{
      const f=(s-travelled)/d;
      positions.push(a.x+x+f*dx,a.y+y+f*dy,a.z+f*dz);
    };
    for(let start=Math.floor(travelled/2)*2;start<end;start+=2){
      const from=Math.max(start,travelled),to=Math.min(start+.91,end);
      if(to<=from)continue;
      for(const side of [-1,1]){
        const x=side*1.43,k=positions.length/3;
        at(from,x-side*.045,-.034);at(from,x+side*.045,.034);
        at(to,x-side*.045,-.034);at(to,x+side*.045,.034);
        index.push(k,k+1,k+2,k+2,k+1,k+3);
      }
    }
    travelled=end;
  }
  const path=new T.BufferGeometry();
  path.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  path.setIndex(index);path.computeBoundingSphere();
  const material=new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.8,depthTest:true,
    depthWrite:false,toneMapped:false,side:T.DoubleSide,forceSinglePass:true});
  const mesh=new T.Mesh(path,material);
  mesh.raycast=()=>{};
  mesh.name='Forum practice · reference CG height';mesh.renderOrder=4;scene.add(mesh);
  return {mesh,dispose(){mesh.removeFromParent();material.dispose();path.dispose();}};
}
