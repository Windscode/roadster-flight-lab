// Modular airframe presentation. The host owns the world transform. This
// module never sets a centre of mass, a force, or a simulated component.
import * as T from './vendor/three.module.js';
import {AIRFRAME_PARTS as spec,validateAirframe} from './airframe-design.js';
import {frameMaterials,makeCore,makeCrate,makeNozzle,makeRail} from './frame-model-parts.js';
import {driveValve,plumeVolume} from './frame-model-jet.js';

const up=new T.Vector3(0,1,0);
const {x:width,y:height,z:length}=spec.core.size;

function corners(){
  const edges=[];
  for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
    const p=[x,y,z];
    for(let i=0;i<3;i++){
      const q=p.slice();q[i]*=.65;
      edges.push(...p,...q);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(edges,3));
  const bracket=new T.LineSegments(g,new T.LineBasicMaterial({
    color:0x60fcff,transparent:true,opacity:.95,depthWrite:false,toneMapped:false
  }));
  bracket.name='Selected bounds';bracket.visible=false;bracket.raycast=()=>{};
  bracket.userData.visualOnly=true;
  // A second, faint pass locates the selected centre behind the core or
  // the upper nozzle at a shared XZ station in an orthographic view.
  const hidden=new T.LineSegments(g,bracket.material.clone());
  hidden.material.opacity=.33;hidden.material.depthFunc=T.GreaterDepth;
  hidden.raycast=()=>{};hidden.userData.visualOnly=true;bracket.add(hidden);
  return bracket;
}

function visibleRail(rail,visible){
  // Three's Raycaster visits children even when a parent is hidden.
  // The editor tests each individual hit's visible flag.
  if(rail.visible===visible)return;
  rail.visible=visible;
  for(const mesh of rail.children)mesh.visible=visible;
}

// Seat each end just inside the bay and the sleeve or cargo face.
// This illustrative routing does not solve collisions with other parts.
function routeRail({rail,body,part,kind}){
  const inv=part.quaternion.clone().invert(),from=new T.Vector3();
  const to=new T.Vector3(),p=part.position;
  if(kind!=='payload')to.y=.185*spec[kind].lengthM;
  const bay=to.clone().applyQuaternion(part.quaternion).add(p);
  const k=(Math.abs(bay.x/.738)**6+Math.abs(bay.y/.302)**6+Math.abs(bay.z/1.035)**6)**(1/6);
  if(k<=1){visibleRail(rail,false);return;}
  from.copy(bay).divideScalar(k).sub(p).applyQuaternion(inv);
  if(kind==='payload'){
    const face=Math.max(Math.abs(from.x),Math.abs(from.y),Math.abs(from.z));
    if(face<=.412*body.scale.x){visibleRail(rail,false);return;}
    to.copy(from).multiplyScalar(.412*body.scale.x/face);
  }
  const span=from.distanceTo(to);
  visibleRail(rail,span>.015);
  if(!rail.visible)return;
  const axis=to.sub(from).divideScalar(span);
  rail.position.copy(from);rail.quaternion.setFromUnitVectors(up,axis);
  const socket=kind==='trim' ? .74 : kind==='payload' ? Math.min(1,body.scale.x/.25) : 1;
  const gauge=Math.min(1,span/.29)*socket;
  rail.scale.set(gauge,span,gauge);
}

function mount(entry,s){
  const {kind,part,body,extent}=entry;
  part.position.copy(s.position);
  if(kind==='payload'){
    const edge=Math.cbrt(s.massKg/spec.payload.densityKgM3);
    body.scale.setScalar(edge);extent.setScalar(edge);
  }else{
    const {radiusM:r,lengthM:h}=spec[kind];
    part.quaternion.setFromUnitVectors(up,new T.Vector3().copy(s.direction));
    extent.set(2*r,h,2*r);
  }
  routeRail(entry);
}

export function createFrameModel(input){
  const design=validateAirframe(input),m=frameMaterials(),group=new T.Group();
  group.name='Flight Lab / modular airframe';
  const parts=new Map(),records=new Map(),valves=[],prototypes=new Map();
  const bright=new Map(),normal=new Map();
  const focus=corners();
  let selected=null,disposed=false;

  // Repeated hardware shares all buffers. Keep per-module transforms
  // and per-valve light/stream materials independent.
  function duplicate(key,make){
    if(!prototypes.has(key))prototypes.set(key,make());
    return prototypes.get(key).clone(true);
  }
  function install(s,kind){
    const part=new T.Group();part.name=s.id;
    const body=duplicate(kind,()=>kind==='core'?makeCore(m):
      kind==='payload'?makeCrate(m):makeNozzle(m,kind));
    const entry={kind,part,body,extent:new T.Vector3(width,height,length)};
    part.add(body);group.add(part);parts.set(s.id,part);records.set(s.id,entry);
    if(kind!=='core'){
      entry.rail=duplicate('rail',()=>makeRail(m));part.add(entry.rail);
      mount(entry,s);
    }
    part.traverse(child=>{child.userData.partId=s.id;child.userData.partKind=kind;});
    if(kind==='lift'||kind==='trim'){
      const stream=duplicate('stream',plumeVolume);
      stream.material=stream.material.clone();
      stream.position.y=-.5*spec[kind].lengthM;stream.raycast=()=>{};
      entry.stream=stream;entry.lamp=m.lamp.clone();
      for(const mesh of body.children)if(mesh.material===m.lamp)mesh.material=entry.lamp;
      part.add(stream);valves.push(entry);
    }
  }
  install({id:'core'},'core');
  for(const s of design.payloads)install(s,'payload');
  for(const s of design.nozzles)install(s,s.kind);
  group.add(focus);

  function showBounds(){
    focus.visible=!!selected;if(!selected)return;
    const {part,extent}=selected;
    focus.position.copy(part.position);focus.quaternion.copy(part.quaternion);
    focus.scale.copy(extent).multiplyScalar(.53).addScalar(.016);
  }
  function highlight(entry,enabled){
    entry.part.traverse(mesh=>{
      const mat=mesh.material;
      if(!mesh.isMesh||mesh===entry.stream||mat===entry.lamp||mat===m.power||mat===m.rear)return;
      if(!enabled){mesh.material=normal.get(mat)??mat;return;}
      if(!bright.has(mat)){
        const active=mat.clone();
        active.emissive.setHex(0x16879d);active.emissiveIntensity=.46;
        bright.set(mat,active);normal.set(active,mat);
      }
      mesh.material=bright.get(mat);
    });
  }
  function select(id){
    const next=records.get(id)??null;
    if(next===selected)return;
    if(selected)highlight(selected,false);
    selected=next;if(next)highlight(next,true);
    showBounds();
  }

  function reconfigure(input){
    const d=validateAirframe(input);
    if(records.size!==1+d.payloads.length+d.nozzles.length||
      d.payloads.some(s=>records.get(s.id)?.kind!=='payload')||
      d.nozzles.some(s=>records.get(s.id)?.kind!==s.kind))return false;
    for(const s of d.payloads)mount(records.get(s.id),s);
    for(const s of d.nozzles)mount(records.get(s.id),s);
    showBounds();
    return true;
  }
  function update(t){
    const powered=t?.powered!==false,time=t?.simTime??0;
    m.power.emissive.setHex(t?.status==='pressure-exhausted'?0xff9c16:0x48faff);
    m.power.emissiveIntensity=powered?1.3:0;
    m.rear.emissiveIntensity=powered?1.1:0;
    for(const valve of valves)valve.reading=null;
    if(t?.nozzles)for(const n of t.nozzles){
      const entry=records.get(n.id);
      if(entry?.lamp)entry.reading=n;
    }
    for(const valve of valves)driveValve(valve,spec[valve.kind],valve.reading,time,powered);
  }

  function dispose(){
    if(disposed)return;disposed=true;
    const materials=new Set([...Object.values(m),...bright.values()]),geos=new Set();
    function collect(o){
      if(o.geometry)geos.add(o.geometry);
      if(o.material)materials.add(o.material);
    }
    group.traverse(collect);
    for(const obj of prototypes.values())obj.traverse(collect);
    for(const g of geos)g.dispose();
    m.tag.map?.dispose();
    for(const mat of materials)mat.dispose();
    group.clear();parts.clear();records.clear();valves.length=0;
    prototypes.clear();bright.clear();normal.clear();selected=null;
  }
  update(null);
  return {group,parts,select,update,reconfigure,dispose};
}
