// Loaded only for a custom finish. All LODs of a car share one set of PBR
// maps. Existing mesh and material identities are preserved for the city
// probes, workshop diagnostics, mirrored wheels and native glTF export.
import * as T from './vendor/three.module.js';
import {ORIGINAL} from './roadster-style.js';
import {WRAP} from './roadster-uv.js';
import {drawLivery} from './roadster-livery-art.js';

function atlas(inspection,packed){
  const image=document.createElement('canvas');
  const scale=packed ? .5 : 1;
  image.width=(inspection?2720:2048)*scale;image.height=(inspection?1728:1300)*scale;
  const ctx=image.getContext('2d',{alpha:false});
  if(!ctx)throw Error('2D paint surface unavailable');
  const map=new T.CanvasTexture(image);
  map.flipY=false;map.anisotropy=packed?4:8;
  map.colorSpace=packed?T.NoColorSpace:T.SRGBColorSpace;
  map.name=packed?'02 · clearcoat / roughness / metalness':'02 · livery';
  return {ctx,map,packed};
}

// Keep the stock carbon UVs. Both faces of the moving foil are mapped in
// its own local frame so the motif follows incidence and deployment.
function wrapWing(profile,materials){
  const mesh=profile.chassis.foil.wing.children.find(o=>o.material===materials.carbon);
  const {position,uv,normal}=mesh.geometry.attributes,original=uv.array.slice();
  for(let i=0;i<position.count;i++){
    const x=300-1000*position.getX(i),z=1000*position.getZ(i);
    const y=normal.getY(i)>0?-z:320+z;
    uv.setXY(i,(x+WRAP.cx)/WRAP.width,(y+WRAP.cy)/WRAP.height);
  }
  uv.needsUpdate=true;mesh.material=materials.paint;
  return ()=>{uv.array.set(original);uv.needsUpdate=true;mesh.material=materials.carbon;};
}

// Only the face of the bead is lacquered. Front and rear and their
// mirrored partners reference a single local rim geometry per level.
function rimLacquer(profile,materials,colour){
  const geometry=profile.wheels[0].spin.children[0].children.find(o=>o.material===materials.alloy).geometry;
  const p=geometry.attributes.position;
  if(!geometry.attributes.color)geometry.setAttribute('color',new T.BufferAttribute(new Float32Array(3*p.count),3));
  const c=geometry.attributes.color,dye=new T.Color(colour),spoke=new T.Color(0x747e8d),nut=new T.Color(0xdadddf);
  for(let i=0;i<p.count;i++){
    const r=Math.hypot(p.getY(i),p.getZ(i)),pigment=r>.275?dye:r<.082?nut:spoke;
    c.setXYZ(i,pigment.r,pigment.g,pigment.b);
  }
  c.needsUpdate=true;
}

const wheels={
  bronze:[0xf3b46e,.8,.29,0x6d4228,.71,.37],
  graphite:[0x383c47,.69,.28,0x161b25,.5,.39],
  ring:[0xffffff,.52,.245,0x1c232f,.71,.29]
};
export function createLivery(materials,profiles,inspection){
  const {paint,alloy,wheelBarrel}=materials;
  const surface=m=>[m.color.getHex(),m.metalness,m.roughness];
  const originalWheels=[...surface(alloy),...surface(wheelBarrel)];
  const originalPaint={metalness:paint.metalness,roughness:paint.roughness};
  const base=paint.color.clone(),wrapped=new Map();
  let style=ORIGINAL,maps;
  function include(profile){
    if(style.scheme!=='factory'&&!wrapped.has(profile))wrapped.set(profile,wrapWing(profile,materials));
    if(style.wheels==='ring')rimLacquer(profile,materials,base);
  }
  function configureWheels(){
    const ring=style.wheels==='ring';
    if(alloy.vertexColors!==ring){alloy.vertexColors=ring;alloy.needsUpdate=true;}
    const [a,b,c,d,e,f]=wheels[style.wheels]??originalWheels;
    alloy.color.setHex(a);alloy.metalness=b;alloy.roughness=c;
    wheelBarrel.color.setHex(d);wheelBarrel.metalness=e;wheelBarrel.roughness=f;
  }
  function restorePaint(){
    paint.color.copy(base);
    if(!maps)return;
    for(const restore of wrapped.values())restore();
    wrapped.clear();
    Object.assign(paint,originalPaint,{map:null,metalnessMap:null,roughnessMap:null,clearcoatMap:null});
    paint.needsUpdate=true;
    for(const {map} of maps)map.dispose();
    maps=null;
  }
  function print(){
    if(style.scheme==='factory'){restorePaint();return;}
    const first=!maps;
    if(first)maps=[atlas(inspection,false),atlas(inspection,true)];
    for(const {ctx,map,packed} of maps){
      drawLivery(ctx,style,'#'+base.getHexString(),packed);
      map.needsUpdate=true;
    }
    if(first){
      const data=maps[1].map;
      Object.assign(paint,{map:maps[0].map,metalnessMap:data,roughnessMap:data,clearcoatMap:data,metalness:1,roughness:1});
      paint.color.setHex(0xffffff);paint.needsUpdate=true;
    }
  }
  function apply(next){
    const reprint=next.scheme!==style.scheme||next.number!==style.number;
    const wheelsChanged=next.wheels!==style.wheels;
    const wrapAdded=style.scheme==='factory'&&next.scheme!=='factory';
    style=next;
    if(reprint)print();
    if(wheelsChanged)configureWheels();
    if(wheelsChanged||wrapAdded)for(const profile of profiles.values())include(profile);
  }
  function setColor(value){
    if(base.equals(new T.Color(value)))return;
    base.set(value);print();
    if(style.wheels==='ring')for(const profile of profiles.values())rimLacquer(profile,materials,base);
  }
  function dispose(){
    restorePaint();style=ORIGINAL;configureWheels();
  }
  return {apply,setColor,include,dispose,get colour(){return '#'+base.getHexString();},get style(){return style;}};
}
