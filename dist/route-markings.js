import * as T from './vendor/three.module.js';
import {prepareRouteSurface,routeSurfaceHash} from './route-surface.js';
import {weaveTimingMarks,WEAVE_STOP_RADIUS_M} from './route-sectors.js';

// All distances are metres. These paint marks are observers. The timing and
// contact rules live in route-sectors and never read rendered geometry.
export function weaveMarkPlan(descriptor){
  const d=prepareRouteSurface(descriptor);
  const [a,corner,end]=d.route.waypoints;
  if(d.id!=='weave-learning-route'||!end)return null;
  const unit=(x,z)=>{const length=Math.hypot(x,z);return {x:x/length,z:z/length};};
  const incoming=unit(corner.x-a.x,corner.z-a.z);
  const outgoing=unit(end.x-corner.x,end.z-corner.z);
  return {gates:weaveTimingMarks(d),width:d.route.widthM,ground:d.groundY,
    turn:{...corner,dx:outgoing.x,dz:outgoing.z},incoming,
    stop:{...end,radius:WEAVE_STOP_RADIUS_M},start:a};
}

function paintGeometry(plan){
  const pos=[],colors=[],indices=[],height=plan.ground+.032;
  const cyan=new T.Color(0x48e3da),gold=new T.Color(0xff9d49),white=new T.Color(0xf1fafa),ink=new T.Color(0x0d2130);
  function quad(a,b,c,d,color){
    const offset=pos.length/3;
    for(const [x,z] of [a,b,c,d]){pos.push(x,height,z);colors.push(color.r,color.g,color.b);}
    indices.push(offset,offset+1,offset+2,offset,offset+2,offset+3);
  }
  function line(x,z,u,v,w,color){
    const r=w*.5/Math.hypot(u-x,v-z),nx=(v-z)*r,nz=(x-u)*r;
    quad([x+nx,z+nz],[u+nx,v+nz],[u-nx,v-nz],[x-nx,z-nz],color);
  }
  function chevron(x,z,dx,dz,size,color){
    const a=size*.67;
    for(const s of [-1,1])line(x-dx*a+dz*size*s,z-dz*a-dx*size*s,x,z,.2*size,color);
  }
  const {turn,stop,gates,width,incoming}=plan;
  const half=width/2;
  for(const [i,g]of gates.entries()){
    const color=i===gates.length-1?gold:cyan;
    const point=(across,along)=>[g.x+g.dz*across+g.dx*along,g.z-g.dx*across+g.dz*along];
    for(let j=0;j<20;j++){
      const x=width*j/20-half,y=width*(j+1)/20-half;
      quad(point(x,-.26),point(y,-.26),point(y,.26),point(x,.26),j%2?ink:color);
    }
    line(...point(-half,-.45),...point(half,-.45),.08,white);
    for(const side of [-1,1])for(let m=0;m<=i;m++){
      const x=side*(half-.33);
      line(...point(x,-1.3-m*1.6),...point(x,-2.2-m*1.6),.48,color);
    }
  }
  // Two early cues and one through the rounded corner tell the driver which
  // of several open roads at the crossing leads to the stopping box.
  const {x:ix,z:iz}=incoming,{x:cx,z:cz,dx:ox,dz:oz}=turn;
  for(const lead of [47,26]){
    const x=cx-ix*lead,z=cz-iz*lead;
    line(x-ix*4,z-iz*4,x,z,.32,gold);
    line(x,z,x+ox*1.85,z+oz*1.85,.32,gold);
    chevron(x+ox*2,z+oz*2,ox,oz,1.32,gold);
  }
  for(let i=0;i<5;i++){
    const theta=i*Math.PI/8,s=Math.sin(theta),c=Math.cos(theta);
    chevron(cx+11*(ix*(s-1)+ox*(1-c)),cz+11*(iz*(s-1)+oz*(1-c)),ix*c+ox*s,iz*c+oz*s,1.15,gold);
  }
  for(let lead=17;lead<45;lead+=7)chevron(cx+ox*lead,cz+oz*lead,ox,oz,1.1,cyan);
  const polar=(angle,r)=>[stop.x+r*Math.sin(angle),stop.z+r*Math.cos(angle)];
  for(let i=0;i<96;i++){
    const a=Math.PI*i/48,b=Math.PI*(i+1)/48;
    quad(polar(a,stop.radius-.24),polar(b,stop.radius-.24),polar(b,stop.radius),polar(a,stop.radius),cyan);
    if(i%4===0)quad(polar(a,stop.radius-.31),polar(b,stop.radius-.31),polar(b,stop.radius-.89),polar(a,stop.radius-.89),white);
  }
  for(const s of [-1,1]){
    line(stop.x+oz*.56*s,stop.z-ox*.56*s,stop.x+oz*2.2*s,stop.z-ox*2.2*s,.26,white);
    line(stop.x+ox*.56*s,stop.z+oz*.56*s,stop.x+ox*2.2*s,stop.z+oz*2.2*s,.26,white);
  }
  const mesh=new T.BufferGeometry();
  mesh.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  mesh.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  mesh.setIndex(indices);mesh.computeBoundingSphere();
  return mesh;
}

export function createRouteMarkings(root) {
  let key=null,paint=null,disposed=false;
  const material=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  function remove(){
    if(!paint)return;
    paint.removeFromParent();paint.geometry.dispose();paint=null;
  }
  function setRouteSurfaceDescription(value){
    if(disposed)return;
    const next=value?routeSurfaceHash(value):null;
    if(next===key)return;
    const plan=value?weaveMarkPlan(value):null;
    remove();key=next;
    if(plan){
      paint=new T.Mesh(paintGeometry(plan),material);
      paint.name='Weave / splits, turn and stop';
      paint.userData.markPlan=plan;
      root.add(paint);
    }
  }
  return {setRouteSurfaceDescription,get plan(){return paint?.userData.markPlan??null;},
    dispose(){if(disposed)return;disposed=true;remove();material.dispose();}};
}
