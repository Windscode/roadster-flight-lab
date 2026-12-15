// Orthographic silhouette of the authored meshes in vehicle coordinates.
// No browser, renderer, depth order or triangle-area summation.
import assert from 'node:assert/strict';
import {createRoadster} from '../dist/vehicle.js';
import {RoadsterSim} from '../dist/physics.js';
import {rearWingPose} from '../dist/vehicle-models.js';
import {buildDesign,STOCK} from '../dist/design-study.js';

export const PLANES={front:[1,0,0,0,1,0],side:[0,0,1,0,1,0],top:[0,0,1,1,0,0]};

function project(meshes,[ax,ay,az,bx,by,bz]){
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
  const faces=meshes.map(o=>{
    const g=o.geometry,p=g.attributes.position,e=o.matrixWorld.elements;
    const x=new Float64Array(p.count),y=new Float64Array(p.count);
    for(let i=0;i<p.count;i++){
      const X=p.getX(i),Y=p.getY(i),Z=p.getZ(i);
      const a=e[0]*X+e[4]*Y+e[8]*Z+e[12];
      const b=e[1]*X+e[5]*Y+e[9]*Z+e[13];
      const c=e[2]*X+e[6]*Y+e[10]*Z+e[14];
      const u=ax*a+ay*b+az*c,v=bx*a+by*b+bz*c;
      left=Math.min(left,u);right=Math.max(right,u);
      bottom=Math.min(bottom,v);top=Math.max(top,v);
      x[i]=u;y[i]=v;
    }
    return {x,y,index:g.index?.array};
  });
  return {faces,left,right,bottom,top};
}

// Sample square-cell centres. Half-open edge rules include each shared
// boundary once. Overlapping bodywork, glass and wheels share one mask.
function triangle(mask,w,x0,y0,x1,y1,x2,y2){
  let x,y;
  if(y1<y0){x=x1;y=y1;x1=x0;y1=y0;x0=x;y0=y;}
  if(y2<y1){x=x2;y=y2;x2=x1;y2=y1;x1=x;y1=y;}
  if(y1<y0){x=x1;y=y1;x1=x0;y1=y0;x0=x;y0=y;}
  const start=Math.ceil(y0),stop=Math.ceil(y2);
  if(start>=stop)return;
  const a=(x2-x0)/(y2-y0),b=y1>y0?(x1-x0)/(y1-y0):0,c=y2>y1?(x2-x1)/(y2-y1):0;
  for(let j=start;j<stop;j++){
    const p=x0+(j-y0)*a,q=j<y1?x0+(j-y0)*b:x1+(j-y1)*c;
    const lo=Math.ceil(Math.min(p,q)),hi=Math.ceil(Math.max(p,q));
    if(hi>lo)mask.fill(1,j*w+lo,j*w+hi);
  }
}

export function silhouette(view,resolution,phase=0){
  const {faces,left,right,bottom,top}=view;
  const u=Math.floor(left*resolution)-2,v=Math.floor(bottom*resolution)-2;
  const width=Math.ceil(right*resolution)+2-u,height=Math.ceil(top*resolution)+2-v;
  const mask=new Uint8Array(width*height);
  const ox=u+.5+phase,oy=v+.5+phase;
  for(const {x,y,index} of faces){
    const n=index?.length??x.length;
    for(let i=0;i<n;i+=3){
      const a=index?index[i]:i,b=index?index[i+1]:i+1,c=index?index[i+2]:i+2;
      triangle(mask,width,x[a]*resolution-ox,y[a]*resolution-oy,
        x[b]*resolution-ox,y[b]*resolution-oy,x[c]*resolution-ox,y[c]*resolution-oy);
    }
  }
  return {mask,width,height,ox,oy,resolution};
}

export function measure({mask,width,height,ox,oy,resolution}){
  let count=0,x=0,y=0,xx=0,yy=0;
  for(let j=0;j<height;j++){
    let cols=0;
    for(let i=0;i<width;i++)if(mask[j*width+i]){
      const u=(i+ox)/resolution;
      cols++;x+=u;xx+=u*u;
    }
    const v=(j+oy)/resolution;
    count+=cols;y+=v*cols;yy+=v*v*cols;
  }
  assert.ok(count>0);
  return {areaM2:count/resolution**2,centroidM:[x/count,y/count],
    rmsM:[Math.sqrt(xx/count),Math.sqrt(yy/count)]};
}

export function setupProjection(){
  const sim=new RoadsterSim({...buildDesign(STOCK).params,wingMode:'fixed',wingDeployment:0},{world:'windlab'});
  for(let i=0;i<240;i++)sim.advanceFixed({brake:1});
  assert.equal(sim._contactCount,4);
  const t=sim.telemetry(),car=createRoadster({quality:'ultra',inspection:true});
  const meshes=[];
  car.update(t,0);
  car.group.traverseVisible(o=>{
    if(!o.isMesh||o.material.visible===false||o.material.opacity===0)return;
    assert.ok(!o.isInstancedMesh&&!o.geometry.isInstancedBufferGeometry&&!o.isSkinnedMesh&&
      !o.geometry.morphAttributes.position&&!Array.isArray(o.material)&&o.geometry.drawRange.count===Infinity,
      'Projection requires complete rigid triangle meshes');
    meshes.push(o);
  });
  const wing=meshes.filter(o=>o.parent===car.wing);
  const foil=wing.filter(o=>o.material===car.materials.carbon);
  assert.equal(foil.length,1);
  function pose(deployment){
    t.wing={deployment,...rearWingPose(deployment)};
    car.update(t,0);car.group.updateMatrixWorld(true);
    return t.wing;
  }
  pose(0);
  return {pose,car,t,sim,meshes,wing,foil,
    view:(axis,parts=meshes)=>project(parts,axis),dispose:()=>car.dispose()};
}

export function centreSection(foil){
  const side=project(foil,PLANES.side).faces[0];
  const p=foil[0].geometry.attributes.position,zones=new Map();
  for(let i=0;i<p.count;i++){
    if(Math.abs(p.getX(i))>1e-6)continue;
    const z=p.getZ(i);
    if(!zones.has(z))zones.set(z,[]);
    zones.get(z).push([side.x[i],side.y[i]]);
  }
  const pairs=[...zones.entries()].sort((a,b)=>a[0]-b[0]).map(([,pts])=>pts.sort((a,b)=>a[1]-b[1]));
  const outline=pairs.map(p=>p[0]).concat(pairs.map(p=>p[1]).reverse());
  const points=pairs.map(pts=>{
    assert.equal(pts.length,2);
    const [[u,v],[x,y]]=pts;
    return [(u+x)/2,(v+y)/2];
  });
  const [z0,y0]=points[0],[z1,y1]=points.at(-1),[zm,ym]=points[points.length>>1];
  const dz=z1-z0,dy=y1-y0,chordM=Math.hypot(dz,dy);
  return {chordM,frontMinusRearM:dy,chordAngleDeg:Math.atan2(dy,dz)*180/Math.PI,
    camberM:((ym-y0)*dz-(zm-z0)*dy)/chordM,points,outline};
}
