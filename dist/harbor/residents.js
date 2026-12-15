import * as T from '../vendor/three.module.js';
import {bodyMesh} from './residents-mesh.js';
import {pose} from './resident-pose.js';
export {walkCycle} from './resident-pose.js';

const joints=17;
export const residentBudgets={
  balanced:{reach:66,close:16,people:55,vertices:24000,hz:30},
  high:{reach:93,close:24,people:82,vertices:38000,hz:48},
  ultra:{reach:126,close:33,people:120,vertices:59000,hz:60}
};

// Use the existing indexed PBR panel program. CPU posing keeps the node and
// draw-call count independent of clothing detail. Upload colours and topology
// only when the set of nearby rooms changes.
export function createResidents(root,material,plan){
  const geometry=new T.BufferGeometry(),limit=residentBudgets.ultra.vertices;
  function attribute(key,n,Type=T.Float32BufferAttribute) {
    const a=new Type(limit*n,n).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute(key,a);return a;
  }
  const position=attribute('position',3),normal=attribute('normal',3);
  const colors=attribute('color',3,T.Float16BufferAttribute);
  const surface=attribute('harborSurface',4,T.Float16BufferAttribute);
  geometry.setAttribute('uv',new T.Uint8BufferAttribute(limit*2,2,true));
  const index=new T.BufferAttribute(new Uint16Array(limit*6),1).setUsage(T.DynamicDrawUsage);
  geometry.setIndex(index);geometry.setDrawRange(0,0);
  const mesh=new T.Mesh(geometry,material);
  mesh.name='Harbor / behind glass';mesh.visible=false;
  // Match the actual room floor's shadow state. Otherwise the contact
  // ellipses can be brighter than the shaded floor in a sunlit doorway.
  mesh.receiveShadow=true;
  mesh.userData.skipContactAO=true;mesh.frustumCulled=false;
  root.add(mesh);
  const locals=new Map(),viewpoint=new T.Vector3(Infinity,0,0);
  const palette=new Float32Array(joints*12);
  const frustum=new T.Frustum(),clip=new T.Matrix4();
  const previousLens=new T.Matrix4(),heading=new T.Quaternion();
  let active=[],previousQuality,previousTick=-1;
  const stats={planned:plan.length,candidates:0,active:0,near:0,vertices:0,triangles:0};
  function dirty(attr,length){
    attr.clearUpdateRanges();
    attr.addUpdateRange(0,length*attr.itemSize);
    attr.needsUpdate=true;
  }
  // Fixed ordering makes the same shot stable after a cut away and back.
  const slots=plan.map((person,order)=>{
    const {yaw,look,role,floor}=person,key=role+'/'+look;
    if(!locals.has(key))locals.set(key,[]);
    const sn=Math.sin(yaw),cs=Math.cos(yaw);
    return {order,person,floor:new T.Color(floor),sn,cs,
      halfX:Math.abs(cs)*person.walk+.66,halfZ:Math.abs(sn)*person.walk+.66,
      r2:0,variants:locals.get(key)};
  });
  function outfit({person,variants},close){
    const i=close?1:0;
    return variants[i]??=bodyMesh(person.role,person.look,close,0xffffff);
  }
  const movement=.78;
  // Bound an opening by projecting the occupied lane's nearest extent onto
  // its screen. A corner unit may be seen through either of two real panes.
  function aperture(distance,depth,x,along,width,lateral,axial,y,height){
    if(distance< -movement)return false;
    const from=Math.max(0,depth-axial-.67);
    const t=from/(from+Math.max(0,distance)+movement);
    if(Math.abs(x+along*t)>width*.5+(lateral+.67)*(1-t)+movement*t)return false;
    return (y-movement)*t<=height&&(y+movement)*t+1.98*(1-t)>=0;
  }
  function build(view,quality){
    const camera=view.position,budget=residentBudgets[quality],available=[];
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse));
    // Include the whole walking lane and a buffer for movement between two
    // roster updates. Reject rooms seen behind their jamb or ceiling before
    // assigning a high-resolution body to an invisible customer.
    for(const slot of slots){
      const {person,sn,cs}=slot,{origin,walk,opening}=person;
      const dx=camera.x-origin[0],dy=camera.y-origin[1]-.9,dz=camera.z-origin[2];
      if(Math.abs(dy)>budget.reach)continue;
      const front=dx*sn+dz*cs,along=dx*cs-dz*sn;
      const span=Math.max(0,Math.abs(along)-walk);
      const r2=front*front+span*span+dy*dy;
      if(r2>budget.reach**2)continue;
      if(opening){
        const {side,x,width,height,depth,roomDepth}=opening;
        if(!aperture(front-depth,depth,x,along,width,walk,0,dy+.9,height)){
          if(!side)continue;
          const inset=width*.5-side*x;
          if(!aperture(side*along-inset,inset,roomDepth*.5-depth,front,roomDepth,0,walk,dy+.9,height))continue;
        }
      }else if(front<=0)continue;
      // Enclose a complete walk in its long, narrow box. A sphere around
      // a 40 m hall would reserve many bodies outside the lens.
      const margin=movement+.056*(Math.sqrt(dx*dx+dy*dy+dz*dz)+walk);
      let hidden=false;
      for(const plane of frustum.planes){
        const n=plane.normal;
        const d=origin[0]*n.x+(origin[1]+.962)*n.y+origin[2]*n.z+plane.constant;
        if(d+margin+Math.abs(n.x)*slot.halfX+Math.abs(n.y)+Math.abs(n.z)*slot.halfZ<0){
          hidden=true;break;
        }
      }
      if(hidden)continue;
      slot.r2=r2;available.push(slot);
    }
    available.sort((a,b)=>a.r2-b.r2);
    const qualified=available.slice(0,budget.people),chosen=[];
    let vertices=0,near=0;
    // Reserve the smaller silhouettes first. Otherwise several close groups
    // can cause an entire active storefront across the road to disappear.
    for(const slot of qualified){
      const asset=outfit(slot,false);
      if(vertices+asset.vertices<=budget.vertices){
        chosen.push({slot,asset});vertices+=asset.vertices;
      }
    }
    for(const entry of chosen){
      if(entry.slot.r2>=budget.close**2)break;
      const asset=outfit(entry.slot,true);
      const delta=asset.vertices-entry.asset.vertices;
      // Prioritize the closest visitors. Stop at the cap to avoid
      // generating unused detailed outfits on a cold frame.
      if(vertices+delta>budget.vertices)break;
      vertices+=delta;entry.asset=asset;near++;
    }
    stats.candidates=available.length;
    chosen.sort((a,b)=>a.slot.order-b.slot.order);
    if(quality===previousQuality&&chosen.length===active.length&&
       chosen.every(({slot,asset},i)=>slot===active[i].slot&&asset===active[i].asset))return;
    active=chosen;mesh.visible=active.length>0;
    let first=0,at=0;
    for(const {slot,asset} of active){
      colors.array.set(slot.person.dyed?asset.secondary:asset.c,first*3);
      surface.array.set(asset.fx,first*4);
      // Room floors have different colours. Only tint the footprint rims.
      for(let l=asset.contact;l<asset.vertices;l++){
        const i=first+l,v=colors.getX(i),tint=slot.floor;
        colors.setXYZ(i,tint.r*v,tint.g*v,tint.b*v);
      }
      for(let l=0;l<asset.i.length;l++)index.array[at++]=first+asset.i[l];
      first+=asset.vertices;
    }
    geometry.setDrawRange(0,at);
    Object.assign(stats,{active:active.length,near,vertices:first,triangles:at/3});
    dirty(colors,first);dirty(surface,first);dirty(index,at);
    previousTick=-1;
  }
  function update(time,camera,quality) {
    if(previousQuality!==quality||viewpoint.distanceToSquared(camera.position)>movement*movement||
       Math.abs(heading.dot(camera.quaternion))<.99964||!previousLens.equals(camera.projectionMatrix)){
      build(camera,quality);viewpoint.copy(camera.position);heading.copy(camera.quaternion);
      previousLens.copy(camera.projectionMatrix);previousQuality=quality;
    }
    const hz=residentBudgets[quality].hz,tick=Math.floor(time*hz);
    if(!mesh.visible||tick===previousTick)return;
    previousTick=tick;
    // Cut away and back during a frozen photograph without changing
    // the sub-frame that happened to enter this tick first.
    const at=tick/hz;
    let first=0;
    for(const {slot,asset} of active){
      writeResident(slot.person,asset,at,palette,position.array,normal.array,first);
      first+=asset.vertices;
    }
    dirty(position,first);dirty(normal,first);
  }
  function dispose(){
    geometry.dispose();mesh.removeFromParent();mesh.visible=false;
    active.length=0;slots.length=0;locals.clear();
    Object.assign(stats,{active:0,candidates:0,vertices:0,near:0,triangles:0});
  }
  return {update,stats,dispose};
}

export function writeResident(person,asset,time,palette,positions,normals,first=0) {
  const scale=pose(palette,person,time,asset.seat,asset.handDepth);
  const {p,n,j}=asset,m=palette;
  let d=first*3;
  for(let i=0;i<j.length;i++){
    const a=i*3,b=j[i]*12;
    const x=p[a]*scale,y=p[a+1]*scale,z=p[a+2]*scale;
    const nx=n[a],ny=n[a+1],nz=n[a+2];
    positions[d]=m[b]*x+m[b+1]*y+m[b+2]*z+m[b+3];
    positions[d+1]=m[b+4]*x+m[b+5]*y+m[b+6]*z+m[b+7];
    positions[d+2]=m[b+8]*x+m[b+9]*y+m[b+10]*z+m[b+11];
    normals[d]=m[b]*nx+m[b+1]*ny+m[b+2]*nz;
    normals[d+1]=m[b+4]*nx+m[b+5]*ny+m[b+6]*nz;
    normals[d+2]=m[b+8]*nx+m[b+9]*ny+m[b+10]*nz;
    d+=3;
  }
}
