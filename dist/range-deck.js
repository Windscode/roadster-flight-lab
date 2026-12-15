import * as T from './vendor/three.module.js';
import {RANGE,targetAt} from './range-program.js';

export const SURFACE=.029;
const tau=2*Math.PI;
const dark='#152329',ice='#69fdee',white='#eff3dc',gold='#ffa052';
function ink(w,h,paint){
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const g=canvas.getContext('2d');
  paint(g,w,h);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  return map;
}
function deckTile(g,w,h){
  let seed=573;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const pixels=g.createImageData(w,h);
  for(let i=0;i<w*h;i++){
    const x=i%w,y=(i/w)|0;
    const brisk=.5*(Math.sin(.8*y)+Math.cos(x*.123+y*.376));
    const u=95+rand()*26-13+brisk*4+Math.cos(x*.025)*1.5;
    const k=i*4;
    pixels.data[k]=u-5;pixels.data[k+1]=u+1;pixels.data[k+2]=u+5;pixels.data[k+3]=255;
  }
  g.putImageData(pixels,0,0);
  for(let i=0;i<1250;i++){
    g.fillStyle=rand()>.57?'#00000013':'#cde3fa13';
    g.fillRect(rand()*w,rand()*h,1+rand()*12,1+rand()*1.2);
  }
  for(let k=0;k<4;k++){
    g.translate(w,0);g.rotate(Math.PI/2);
    g.fillStyle='#30353a';g.fillRect(0,0,w,1.35);
    g.fillStyle='#c6c7c174';g.fillRect(0,1.25,w,1.22);
    g.fillStyle='#00000019';g.fillRect(1,0,2,28);
    g.strokeStyle='#34393d';g.lineWidth=2;
    g.beginPath();g.arc(13,13,4,0,tau);g.stroke();
  }
}
function plane(map,width,depth,material){
  const mesh=new T.Mesh(new T.PlaneGeometry(width,depth),material(map));
  mesh.rotation.set(-Math.PI/2,Math.PI,0,'YXZ');
  return mesh;
}
function strip(g,w,h){
  // One decal at each side; labels advance with the surveyed +Z axis.
  const px=h/74;
  g.translate(0,58*px);
  g.fillStyle=white;g.fillRect(62,-58*px,3,h);
  g.fillStyle=gold;g.fillRect(54,-58*px,5,h);
  for(let s=-16;s<=58;s++){
    const y=-s*px;
    g.fillStyle=white;
    g.fillRect(66,y-1.5,s%5===0?34:14,3);
    if(s%5===0){
      g.font='800 30px Consolas, monospace';
      g.textBaseline='middle';g.fillText(String(s).padStart(2,'0'),107,y);
      g.fillStyle=gold;g.fillRect(29,y-27,12,54);
    }
  }
}
function stamp(g,w,h,landing){
  g.translate(w/2,h/2);g.scale(w/7,w/7);
  const color=landing?ice:gold;
  const r=RANGE.padM;
  const curve=(radius,a,b,width,c)=>{
    g.strokeStyle=c;g.lineWidth=width;g.beginPath();g.arc(0,0,radius,a,b);g.stroke();
  };
  curve(r,0,tau,.145,dark);
  curve(r,0,tau,.067,color);
  for(let i=0;i<4;i++){
    g.rotate(tau/4);
    curve(r+.145,.135,1.435,.032,white);
    curve(r+.226,.67,.901,.112,color);
    for(let n=-3;n<4;n++){
      g.save();g.rotate(n*.101);
      g.fillStyle=color;g.fillRect(-.012,r-.066,.024,n===0?-.32:-.1);
      g.restore();
    }
    g.fillStyle=color;g.fillRect(-.022,.10,.044,.31);
    g.fillStyle=white;g.fillRect(-.24,r+.33,.48,.057);
  }
  curve(.6,0,tau,.021,color);
  g.textAlign='center';
  g.scale(.01,.01);g.font='900 30px Arial';g.fillStyle=white;
  g.fillText(landing?'02   /   LAND':'01   /   LIFT',0,201);
  g.fillStyle=color;
  g.beginPath();g.moveTo(-17,-193);g.lineTo(0,-212);g.lineTo(17,-193);g.lineTo(0,-199);g.fill();
}
const linePaint=(color,opacity)=>new T.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false,toneMapped:false});
const point=p=>new T.Vector3(p.x,p.y+.016,p.z);
export function createDeck(){
  const root=new T.Group();root.name='Range 03 / instrumented deck';
  root.position.set(0,SURFACE,RANGE.originZ);
  const surface=ink(512,512,deckTile);
  surface.wrapS=surface.wrapT=T.RepeatWrapping;
  surface.repeat.set(9,19);
  const ground=plane(surface,36,76,map=>new T.MeshStandardMaterial({
    map,roughness:.79,metalness:.12,bumpMap:map,bumpScale:.018
  }));
  ground.receiveShadow=true;ground.position.z=21;root.add(ground);
  const decal=(map,w,d,glow=.28)=>{
    const p=plane(map,w,d,m=>new T.MeshStandardMaterial({
      map:m,roughness:.69,metalness:.16,transparent:true,depthWrite:false,
      emissiveMap:m,emissive:0xffffff,emissiveIntensity:glow,polygonOffset:true,polygonOffsetFactor:-1
    }));
    p.receiveShadow=true;p.position.y=.002;root.add(p);return p;
  };
  const side=ink(192,4096,strip);
  for(const sign of [-1,1]){
    const rail=decal(side,3.47,74);rail.position.set(15.4*sign,.003,21);
    if(sign===1)rail.position.x+=.91;
  }
  const edge=ink(256,128,(g,w,h)=>{
    g.fillStyle=gold;
    for(let i=-2;i<4;i++){
      const x=i*128;
      g.beginPath();g.moveTo(x,0);g.lineTo(x+70,0);g.lineTo(x+148,h);g.lineTo(x+78,h);g.fill();
    }
  });
  edge.wrapS=T.RepeatWrapping;edge.repeat.x=27;
  for(const s of [RANGE.zMin,RANGE.zMax]){
    decal(edge,34,.4).position.z=s;
  }
  const start=decal(ink(1024,1024,(...a)=>stamp(...a,false)),7,7);
  const goal=decal(ink(1024,1024,(...a)=>stamp(...a,true)),7,7,.50);
  start.renderOrder=1;goal.renderOrder=2;
  const graphic=ink(1024,512,(g,w,h)=>{
    g.fillStyle='#e5e6d7';g.font='900 242px Arial';g.fillText('03',5,282);
    g.fillStyle=gold;g.fillRect(328,98,20,184);
    g.fillStyle=white;g.font='800 105px Arial';g.fillText('VESPER',384,175);
    g.font='800 75px Arial';g.fillText('FLIGHT  LAB',384,275);
    g.fillRect(25,317,885,7);g.font='800 43px Consolas,monospace';
    g.fillText('LANDING    //    120 HZ    +Z   →',25,391);
  });
  for(const x of [-6,6]){
    const marker=decal(graphic,3.6,1.8,.14);
    marker.position.x=x;marker.rotation.y=-Math.PI/2;
  }

  const contact=ink(128,128,(g,w,h)=>{
    const a=g.createRadialGradient(64,64,0,64,64,64);
    a.addColorStop(0,'#030711');a.addColorStop(.21,'#020712da');
    a.addColorStop(.49,'#01051563');a.addColorStop(1,'#03081500');
    g.fillStyle=a;g.fillRect(0,0,w,h);
  });
  const shadows=Array.from({length:5},()=>{
    const shadow=plane(contact,1,1,map=>new T.MeshBasicMaterial({
      map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2
    }));
    shadow.renderOrder=3;root.add(shadow);return shadow;
  });
  const cues=new T.Group();root.add(cues);
  const paths=[];
  function clearPaths(){
    for(const child of paths){
      child.removeFromParent();child.geometry.dispose();child.material.dispose();
    }
    paths.length=0;
  }
  function path(points,material,dots=false){
    const line=new (dots?T.Points:T.Line)(new T.BufferGeometry().setFromPoints(points),material);
    paths.push(line);cues.add(line);
    if(material.isLineDashedMaterial)line.computeLineDistances();
  }
  function route(program,tracks,active){
    clearPaths();
    const {x,z,control,duration}=program;
    const far=Math.hypot(x,z);
    start.visible=far>5.94;
    goal.position.set(x,.003,z);
    if(control==='drop')return;
    if(control!=='manual'){
      const trace=Array.from({length:161},(_,i)=>point(targetAt(program,duration*i/160).position));
      path(trace,new T.LineDashedMaterial({color:0xfaffed,dashSize:.16,gapSize:.106,transparent:true,opacity:.73,depthWrite:false}));
    }
    for(const [i,track] of tracks.entries()){
      const points=track.frames.filter((f,j)=>f.time>=0&&j%2===0).map(f=>point(f.position));
      if(points.length<2)continue;
      path(points,linePaint(i?'#ff9651':'#5af8df',i===active?.98:.63));
      const stamps=points.filter((_,i)=>i%15===0);
      path(stamps,new T.PointsMaterial({color:i?'#ff9651':'#5af8df',size:.045,toneMapped:false}),true);
    }
  }
  function update(frame,q){
    const {position:p,legs}=frame;
    const body=shadows[4];
    body.position.set(p.x,.006,p.z);body.scale.set(4.85+p.y*.65,5.23+p.y*.65,1);
    body.material.opacity=.78*Math.exp(-Math.max(0,p.y-.8)*1.45);
    for(const [i,leg] of legs.entries()){
      const v=new T.Vector3(leg.x,leg.compressionM-1,leg.z).applyQuaternion(q);
      const spot=shadows[i],r=.32+Math.min(.7,leg.gapM)*2.1;
      spot.position.set(v.x+p.x,.007,v.z+p.z);spot.scale.set(r,r,1);
      spot.material.opacity=.96*Math.exp(-leg.gapM*8);
    }
  }
  function dispose(){
    clearPaths();
    const textures=new Set();
    root.traverse(obj=>{
      if(!obj.isMesh)return;
      textures.add(obj.material.map);obj.material.dispose();obj.geometry.dispose();
    });
    for(const t of textures)t.dispose();
    root.removeFromParent();
  }
  return {root,route,update,cues,dispose};
}
