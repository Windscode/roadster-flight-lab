import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {LANES} from '../dist/traffic-path.js';
import {TRAFFIC_SPEC} from '../dist/traffic-spec.js';
import {CITY_STREETS} from '../dist/city-plan.js';
import {footwayLayout} from '../dist/harbor/footways.js';
import {laneWear} from '../dist/harbor/road-wear.js';
import {pose} from '../dist/harbor/mesh-kit.js';
import {printAtlas} from '../dist/harbor/print.js';
import {buildRoads} from '../dist/harbor/streets.js';

const eps=1e-5;
const near=(a,b)=>Math.abs(a-b)<eps;
// Test both wheel paths against station samples including each corner, not
// only points that happen to land on an axis-aligned straight.
for(const lane of LANES){
  const {bounds:[x,z,w,d],radii,level}=laneWear(lane.name);
  assert.equal(level,lane.y);
  assert.ok(radii.includes(lane.radius));
  for(let i=0;i<240;i++){
    const p=lane.sample(i*lane.length/240);
    for(const {track} of Object.values(TRAFFIC_SPEC))for(const delta of [-track/2,track/2]){
      const dx=Math.abs(p.x+delta*p.fz-x)-w,dz=Math.abs(p.z-delta*p.fx-z)-d;
      const radius=Math.hypot(Math.max(0,dx),Math.max(0,dz));
      assert.ok(near(Math.abs(radius-lane.radius),Math.abs(delta)),lane.name+' tyre band');
    }
  }
}

const geometry=new RoadsterSim().getWorldGeometry(),layout=footwayLayout(geometry);
function rect(g) {
  const [x,y,z]=g.position,[w,h,d]=g.size,[u,,v]=pose(g)(w/2,0,d/2);
  return {x0:x-Math.abs(u-x),x1:x+Math.abs(u-x),z0:z-Math.abs(v-z),z1:z+Math.abs(v-z),y,h};
}
function overlaps(a,b){
  return near(a.y,b.y)&&Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>eps&&
    Math.min(a.z1,b.z1)-Math.max(a.z0,b.z0)>eps;
}
const drawn=[],supports=[],styles=new Set();
for(const g of geometry){
  if(!layout.has(g.id)&&!['sidewalk','continuity-kerb'].includes(g.kind))continue;
  const original=rect(g);
  const parts=layout.get(g.id);
  if(!parts){drawn.push(original);continue;}
  supports.push(original);
  for(const p of parts){
    const tile={...p,rotation:p.yaw},r=rect(tile);
    assert.ok(r.x0>=original.x0-eps&&r.z0>=original.z0-eps&&r.x1<=original.x1+eps&&r.z1<=original.z1+eps);
    assert.ok(near(r.h,original.h)&&near(r.y,original.y));
    drawn.push(r);
    if(p.texture===2)continue;
    styles.add(p.texture);
    const point=pose(tile),side=point(0,0,p.size[2]/2);
    assert.ok(CITY_STREETS.some(s=>s.points.slice(1).some((b,j)=>{
      const a=s.points[j],axis=a[0]===b[0]?0:2,station=2-axis;
      const gap=Math.abs(side[axis]-a[axis])-s.width/2;
      return near(a[1],r.y-r.h/2)&&gap>=-eps&&gap<=.5+eps&&
        side[station]>=Math.min(a[station],b[station])&&side[station]<=Math.max(a[station],b[station]);
    })),g.id+' kerb orientation');
  }
}
assert.equal(styles.size,4);
// Split each supported area at every draw-box edge. Each open rectangle has
// constant coverage, including slender returns on the 8 m high Forum.
for(const support of supports){
  const tiles=drawn.filter(t=>overlaps(t,support));
  const marks=axis=>{
    const lo=support[axis+'0'],hi=support[axis+'1'];
    const cuts=tiles.flatMap(t=>[t[axis+'0'],t[axis+'1']]).filter(v=>v>lo&&v<hi);
    const sorted=[lo,...cuts,hi].sort((a,b)=>a-b);
    return sorted.slice(1).flatMap((v,j)=>v-sorted[j]>eps?[(v+sorted[j])/2]:[]);
  };
  for(const x of marks('x'))for(const z of marks('z')){
    const owners=tiles.filter(t=>t.x0<x&&t.x1>x&&t.z0<z&&t.z1>z);
    assert.equal(owners.length,1,'Pavement coverage at '+[x,z]);
  }
}

// Check actual flat painted polygons, including diagonal strips. Coplanar
// paint of different finishes must not rely on batch order or polygon offset.
const paint=[];
function collect(kind,points,color,texture=0,glow=0){
  if(kind!=='marking'||points.some(p=>!near(p[1],points[0][1])))return;
  const xs=points.map(p=>p[0]),zs=points.map(p=>p[2]);
  paint.push({points,finish:[color,texture,glow].join('/'),x0:Math.min(...xs),x1:Math.max(...xs),z0:Math.min(...zs),z1:Math.max(...zs),y:points[0][1]});
}
buildRoads({
  block(){},cover(){},shade(){},lamp(){},emit(){},sign(){},
  panel:(p,c,opts)=>collect(opts.material,p,c,opts.texture,opts.glow),
  mesh(kind,p,uv,c,fx){
    if(kind==='asphalt'&&fx[3]<0){
      const length=Math.hypot(...p[0].map((x,i)=>x-p[3][i]));
      assert.ok(Number.isInteger(fx[0])&&fx[0]>0);
      assert.ok(near(fx[1]*fx[2],length)&&near(uv[0][1]-uv[3][1],fx[1]));
    }
    collect(kind,p,c,fx[3],fx[0]);
  }
},geometry,printAtlas());
function separated(a,b){
  return a.points.some(([x,,z],i)=>{
    const [u,,v]=a.points[(i+1)%a.points.length];
    const project=([px,,pz])=>px*(z-v)+pz*(u-x);
    const s=a.points.map(project),t=b.points.map(project);
    return Math.min(Math.max(...s),Math.max(...t))<=Math.max(Math.min(...s),Math.min(...t))+eps;
  });
}
paint.sort((a,b)=>a.x0-b.x0);
assert.ok(paint.length>1000);
for(let i=0;i<paint.length;i++){
  const a=paint[i];
  for(let j=i+1;j<paint.length&&paint[j].x0<a.x1;j++){
    const b=paint[j];
    if(a.finish!==b.finish&&overlaps(a,b)){
      assert.ok(separated(a,b)||separated(b,a),'Overlapping ground paint near '+[a.x0,a.z0]);
    }
  }
}
console.log('PASS Tyre paths, public footway orientation and coverage, '+paint.length+' flat street markings');
