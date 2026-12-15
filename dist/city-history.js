// Only used on explicit re-computation of a pre-2.0 experiment. Rebuild
// its geometry descriptor from the published street survey, retaining
// shape order, filters and local offsets. Never mutate a running world.
import {CITY_BUILDINGS,buildingMassing,referenceMassing} from './city-data.js';
import {canonicalGeometryJSON} from './geometry-identity.js';

const equal=(a,b)=>canonicalGeometryJSON(a)===canonicalGeometryJSON(b);
function describe(b,t){
  return {
    size:[t.w,t.top-t.bottom,t.d],
    position:[b.x+t.x,b.baseY+(t.top+t.bottom)*.5,b.z+t.z],
    quaternion:[0,Math.sin(t.yaw*.5),0,Math.cos(t.yaw*.5)]
  };
}
function transitions(){
  const changes=new Map();
  for(const b of CITY_BUILDINGS){
    const current=buildingMassing(b),old=referenceMassing(b);
    if(current.length!==old.length)throw Error('场景几何的层数发生变化');
    for(const [i,value] of old.entries()){
      const prior=describe(b,value),target=describe(b,current[i]);
      if(!equal(prior,target))changes.set(i?b.id+'-tier-'+i:b.id,{prior,target});
    }
  }
  // In the archived watercourt the anchors began 1.6 m above grade
  // and the central one crossed the approach lane. Keep that geometry
  // only for verifying the original record and checking its clearance.
  for(const [i,x] of [-495,-438,-369].entries())changes.set('landmark-sail-anchor-'+i,{
    kind:'landmark',
    prior:{size:[.2,7.1,.2],position:[-495+i*63,5.15,-464],quaternion:[0,0,0,1]},
    target:{size:[.2,8.7,.2],position:[x,4.35,-464],quaternion:[0,0,0,1]}
  });
  // Four carts were positioned for a 120 mm kerb not present in the
  // civic courtyard. The wheel clearance there is now 100 mm.
  for(const [id,x,z,w] of [['0-a',308,267.1,3.65],['0-b',315,267.1,3.65],
      ['1-a',495,272.1,3.45],['1-b',502,272.1,3.65]]){
    const box=y=>({size:[w,.9,.78],position:[x,y,z],quaternion:[0,0,0,1]});
    changes.set('street-courtyard-'+id,{kind:'street-prop',prior:box(8.67),target:box(8.55)});
  }
  // The two 30 m court screens kept their upper edge. Carry their
  // bases down to the same 8.12 m platform under both whole runs.
  for(const z of [340,390]){
    const wall=(h,y)=>({size:[30,h,.3],position:[538,y,z],quaternion:[0,0,0,1]});
    changes.set('plan-forum-side-screen-'+z,{kind:'plan-structure',prior:wall(7,12.02),target:wall(7.4,11.82)});
  }
  return changes;
}
// Conservative guard for an imported car overhanging, touching, or inside
// a changed wall or roof. Both old and new envelopes must be clear at t0.
const guardM=3.2;
function gap(position,{position:center,size,quaternion:q}){
  const [dx,dy,dz]=position.map((v,i)=>v-center[i]);
  const c=1-2*q[1]*q[1],s=2*q[1]*q[3];
  return Math.hypot(...[dx*c-dz*s,dy,dx*s+dz*c].map((v,i)=>Math.max(0,Math.abs(v)-size[i]/2)));
}
function matches(desc,expected){
  return equal(desc.position,expected.position)&&equal(desc.quaternion,expected.quaternion)&&equal(desc.size,expected.size);
}

export function historicalCity(sim,snapshot){
  const changes=transitions(),checked=new Set();
  const position=snapshot.body?.position;
  if(position?.$type!=='Vec3'||position.values?.length!==3)throw Error('历史场景几何缺少车辆位置');
  const p=position.values.map(v=>v?.$type==='NegativeZero'?0:v);
  if(!p.every(Number.isFinite))throw Error('历史场景几何的初始位置无效');
  const geometry=sim.geometry.map(g=>{
    const change=changes.get(g.id);
    if(!change)return g;
    const {prior,target}=change;
    if(g.kind!==(change.kind??'building')||g.type!=='box'||!matches(g,target))throw Error('目标楼体场景几何与已知版本不符');
    if(Math.min(gap(p,prior),gap(p,target))<=guardM)
      throw Error('旧实验初态距离改建处不足 3.2 m，无法迁移场景几何 / Initial state near changed geometry');
    checked.add(g.id);
    return {...g,...prior};
  });
  if(checked.size!==changes.size)throw Error('目标场景几何缺少楼体');
  const bodies=sim.world.bodies.map(body=>{
    const id=body.userData?.id;
    if(!changes.has(id))return body;
    const {prior,target}=changes.get(id),shape=body.shapes[0];
    if(!checked.delete(id)||body.shapes.length!==1||!shape?.halfExtents||
        !matches({size:shape.halfExtents.toArray().map(v=>2*v),position:body.position.toArray(),
          quaternion:body.quaternion.toArray()},target))
      throw Error('运行场景几何与已知版本不符');
    // A read-only view for the signature encoder. Only the three declared
    // fields differ. The physics engine never receives these stand-ins.
    return {...body,position:{toArray:()=>prior.position},quaternion:{toArray:()=>prior.quaternion},
      shapes:[{type:shape.type,halfExtents:{toArray:()=>prior.size.map(v=>v/2)}}]};
  });
  if(checked.size)throw Error('运行场景几何缺少楼体');
  return {bodies,geometry,migration:{
    survey:'4028dc8',changedStaticBoxes:changes.size,initialExclusionM:guardM,
    scope:'Vesper upper floors, three quay anchors and four market carts. A city recomputation uses new collision volumes and can diverge even with identical input.'
  }};
}
