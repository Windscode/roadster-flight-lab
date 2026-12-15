import {CITY_STREET_TREES} from './city-plan.js';
// Original, metre-scale destinations. This module is also imported by the
// headless physics runner: authoring data below never touches THREE or the DOM.
export const LANDMARK_RESERVATIONS = [
  {id:'botanical',minX:-570,maxX:-310,minZ:160,maxZ:390},
  {id:'waterfront',minX:-570,maxX:-310,minZ:-590,maxZ:-430},
  {id:'sculpture',minX:-85,maxX:85,minZ:150,maxZ:290},
];
export const LANDMARK_LOCATIONS = [
  {id:'garden',label:'穹顶植物园',subtitle:'曲面温室 · 林荫环路 · 树冠栈道',position:[-400,.62,174],yaw:-.50},
  {id:'waterfront',label:'南岸水庭',subtitle:'城市运河 · 工业遗构 · 滨水长廊',position:[-430,.62,-424],yaw:Math.PI},
  {id:'sculpture',label:'潮汐广场',subtitle:'双螺旋雕塑 · 水景 · 露天剧场',position:[-52,.62,166]},
];
export const LANDMARK_WATER_VOLUMES = [
  {id:'botanical-water',minX:-418,maxX:-386,minZ:247,maxZ:343,surfaceY:.72,bottomY:.02},
  {id:'south-canal',minX:-536,maxX:-332,minZ:-573,maxZ:-481,surfaceY:1.35,bottomY:.02},
  {id:'sculpture-water',minX:-26,maxX:26,minZ:204,maxZ:244,surfaceY:.72,bottomY:.02},
];
const solids=[],trees=[];
function solid(id,size,position,material='limestone',rotation=[0,0,0],extra={}){
  const g={id:'landmark-'+id,kind:'landmark',size,position,rotation,data:{material,...extra}};solids.push(g);return g;
}
// Preserve the seeded trunk schedule and one variation draw per tree.
let randomState=718391;
const random=()=>{randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;return randomState/4294967296;};
const tree=(x,z,height=9,spread=5,y=0)=>trees.push({x,z,height,spread,y,seed:random()});
function pool(id,minX,maxX,minZ,maxZ,surfaceY){
  const h=surfaceY+.35,cx=(minX+maxX)/2,cz=(minZ+maxZ)/2,w=maxX-minX,d=maxZ-minZ;
  solid(id+'-west',[.8,h,d+1.6],[minX-.4,h/2,cz],'poolRim');
  solid(id+'-east',[.8,h,d+1.6],[maxX+.4,h/2,cz],'poolRim');
  solid(id+'-north',[w,h,.8],[cx,h/2,minZ-.4],'poolRim');
  solid(id+'-south',[w,h,.8],[cx,h/2,maxZ+.4],'poolRim');
}
function bench(id,x,z,ry=0){
  solid(id+'-seat',[2.8,.12,.72],[x,.55,z],'timber',[0,ry,0]);
}
function planter(id,x,z,w,d){
  solid(id,[w,.44,d],[x,.22,z],'limestone');
}
function rail(id,a,b,height=1.1,baseY=0){
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]),yaw=Math.atan2(b[0]-a[0],b[1]-a[1]),x=(a[0]+b[0])/2,z=(a[1]+b[1])/2;
  solid(id+'-barrier',[.07,height,length],[x,baseY+height/2,z],'steel',[0,yaw,0],{hidden:true,structure:'pedestrian railing'});
}
function deckSegment(id,a,b,width,thickness=.28,material='timber'){
  const dx=b[0]-a[0],dz=b[2]-a[2],dy=b[1]-a[1],h=Math.hypot(dx,dz),len=Math.hypot(h,dy),yaw=Math.atan2(dx,dz),pitch=-Math.atan2(dy,h);
  // Same XYZ Euler convention as city-data routeSlab; a/b are TOP centres.
  const sp=Math.sin(pitch),cp=Math.cos(pitch),sy=Math.sin(yaw),cy=Math.cos(yaw),normal=[sy*sp,cp,cy*sp];
  return solid(id,[width,thickness,len+.015],a.map((v,k)=>(v+b[k])/2-normal[k]*thickness/2),material,[Math.atan2(sp,cy*cp),Math.asin(Math.max(-1,Math.min(1,sy*cp))),Math.atan2(-sy*sp,cy)]);
}

// Conservatory, elevated walkway and water garden.
for(const x of [-416,-384])solid('garden-entry-pier-'+x,[1.6,7,1.8],[x,3.5,174],'limestone');
for(const z of [207,232,258,284,311,339,360])for(const x of [-547,-334])tree(x+(random()-.5)*4,z,8+random()*6,4+random()*2);
for(let i=0;i<11;i++)tree(-459+(random()-.5)*24,250+i*8,8+random()*8,4+random()*2);
for(const z of [213,352])for(const x of [-512,-477,-380,-354])tree(x,z,7+random()*4,4.5);
for(const z of [212,235,263,291,320,345])for(const x of [-425,-374])bench('garden-bench-'+x+'-'+z,x,z,Math.PI/2);
pool('garden-pool',-418,-386,247,343,.72);
for(let i=0;i<5;i++)solid('garden-water-island-'+i,[4,.82,4],[-402,.41,257+i*18],'limestone');
const gx=-493,gz=278,gr=22,gl=82;
for(const side of [-1,1])for(let k=0;k<11;k++)solid('glasshouse-column-'+side+'-'+k,[.30,3,.30],[gx+side*gr,1.5,gz-gl/2+k*gl/10],'copper');
for(let i=0;i<24;i++){
  const a=i*Math.PI/24,b=(i+1)*Math.PI/24,ax=gx+gr*Math.cos(a),ay=3+gr*Math.sin(a),bx=gx+gr*Math.cos(b),by=3+gr*Math.sin(b);
  solid('glasshouse-glass-'+i,[Math.hypot(bx-ax,by-ay),.15,gl],[(ax+bx)/2,(ay+by)/2,gz],'glass',[0,0,Math.atan2(by-ay,bx-ax)],{hidden:true,structure:'curved glazing'});
}
for(const x of [gx-15,gx+15])for(const z of [250,278,305]){planter('glasshouse-bed-'+x+'-'+z,x,z,9,15);tree(x,z,10+random()*5,5,.45);}
// Gently bending elevated timber path, reachable by physical 0.16 m steps.
const skywalk=[[-424,4.8,224],[-423,4.8,248],[-430,4.8,275],[-424,4.8,306],[-420,4.8,339]];
for(let i=0;i<skywalk.length-1;i++){
  const a=skywalk[i],b=skywalk[i+1];deckSegment('garden-skywalk-'+i,a,b,4.5);
  const dx=b[0]-a[0],dz=b[2]-a[2],l=Math.hypot(dx,dz),rx=dz/l*2.2,rz=-dx/l*2.2;
  for(const s of [-1,1])rail('garden-skywalk-rail-'+i+'-'+s,[a[0]+rx*s,a[2]+rz*s],[b[0]+rx*s,b[2]+rz*s],1.1,4.8);
  solid('garden-skywalk-pier-'+i,[.65,4.52,.65],[a[0],2.26,a[2]],'copper');
}
for(let k=0;k<30;k++)solid('garden-stair-'+k,[.4,.16*(k+1),4.4],[-410.2-k*.4,.08*(k+1),224],'timber');
for(const z of [216,350])planter('garden-corner-'+z,-363,z,15,16);

// Quay, access ramp, sheltered arrival and moored launches.
pool('canal',-536,-332,-573,-481,1.35);
for(const [z,tag] of [[-474,'north'],[-580,'south']])solid('quay-'+tag,[222,1.6,12],[-434,.8,z],'limestone');
for(const [x,tag] of [[-546,'west'],[-322,'east']])solid('quay-'+tag,[11,1.6,114],[x,.8,-527],'limestone');
for(const [i,a,b] of [[0,[-536,-480.6],[-501,-480.6]],[1,[-497,-480.6],[-413,-480.6]],[2,[-409,-480.6],[-332,-480.6]],[3,[-536.4,-481],[-536.4,-573]],[4,[-331.6,-481],[-331.6,-573]],[5,[-536,-573.4],[-332,-573.4]]])rail('quay-water-rail-'+i,a,b,1.1,1.7);
deckSegment('quay-access-ramp',[-430,0,-431],[-430,1.6,-468],12,.30,'limestone');
const entrySolid=(id,size,position,material)=>solid('quay-entry-'+id,size,position,material,[0,0,0],{project:'south-quay-entry-3.13'});
for(const side of [-1,1]){
  entrySolid('pier-'+side,[.60,6.40,1.0],[-430+side*9.6,3.20,-438],'steel');
  entrySolid('seat-plinth-'+side,[1.4,.64,4.6],[-430+side*11,.32,-438.8],'limestone');
}
entrySolid('crossbeam',[20.4,.60,1.0],[-430,6.10,-438],'steel');
entrySolid('roof',[20.6,.16,6.8],[-430,6.48,-438],'copper');
entrySolid('front-fascia',[20.6,.52,.16],[-430,6.14,-434.58],'steel');
entrySolid('wayfinding-fin',[1.20,8.60,.65],[-443,4.30,-433],'limestone');
for(const side of [-1,1]){
  const x=-430+side*5.9,a=[x,.043,-432],b=[x,1.47,-465];
  const proxy=deckSegment('quay-approach-'+side,a.map((n,k)=>k===1?n+.9:n),b.map((n,k)=>k===1?n+.9:n),.07,.9,'steel');proxy.data.hidden=true;proxy.data.structure='sloping railing';
}
for(const x of [-499,-411]){
  solid('pontoon-stem-'+x,[3,.35,25.5],[x,1.375,-492.9],'timber');
  solid('pontoon-float-'+x,[21,.35,4],[x,1.375,-505.5],'timber');
  for(const z of [-486,-500])solid('pontoon-pile-'+x+'-'+z,[.32,2.8,.32],[x-2,1.4,z],'steel');
  // A bollard closes each narrow pedestrian approach to road traffic.
  solid('pontoon-bollard-'+x,[.4,.85,.4],[x,1.775,-482.2],'steel');
  solid('electric-launch-'+x,[3.0,1.1,12],[x,1.5,-511.5],'steel',[0,Math.PI/2,0],{hidden:true,structure:'moored boat hull'});
}
for(const z of [-469,-580])for(let x=-530;x<-340;x+=16){
  if(z===-469&&Math.abs(x+430)<8)continue; // full 12 m ramp approach stays open
  bench('quay-bench-'+x+'-'+z,x,z,z===-469?0:Math.PI);
  if((x+530)%32===0){planter('quay-pot-'+x+'-'+z,x+5,z,2.6,3);tree(x+5,z,6+random()*4,3.8,.44);}
}
for(let k=0;k<3;k++){
  const x=-495+k*63;
  for(const dx of [-14,14])solid('sail-pole-'+k+'-'+dx,[.2,9,.2],[x+dx,6.1,-472],'steel');
  // Ground the anchors on the apron. Keep the full 12 m ramp open.
  solid('sail-anchor-'+k,[.2,8.7,.2],[k===1?-438:x,4.35,-464],'steel');
}
solid('pump-station',[14,7,10],[-553,3.5,-450],'concrete');
for(const side of [-1,1])solid('crane-leg-'+side,[1.1,18,1.3],[-523+side*4,10.6,-472],'ochre');
solid('crane-top',[12,1.3,2.4],[-523,20.25,-472],'ochre');
solid('crane-boom',[1.2,1.6,30],[-523,21,-485],'ochre',[.12,0,0]);
for(const x of [-558,-311])for(const z of [-446,-464,-490,-516,-542,-570])tree(x,z,7+random()*3,3.8);

// Tidal Plaza, helices, cafe and tiered theatre.
pool('arts-pool',-26,26,204,244,.72);
solid('arts-monument-base',[13,1.7,13],[0,.85,224],'limestone');
function helixPoint(t,side){const a=t*Math.PI*2.0+side*Math.PI;return [Math.cos(a)*6.5,1.7+t*24,224+Math.sin(a)*6.5];}
for(const side of [0,1]){
  for(let i=0;i<32;i++){
    const a=helixPoint(i/32,side),b=helixPoint((i+1)/32,side),v=b.map((n,k)=>n-a[k]),len=Math.hypot(...v);
    solid('helix-'+side+'-'+i,[1.56,len+.025,1.56],a.map((n,k)=>(n+b[k])/2),'sculpture',[Math.atan2(v[2],v[1]),0,Math.atan2(-v[0],Math.hypot(v[1],v[2]))],{hidden:true,structure:'sculpture surface'});
  }
}
for(const x of [-70,70])for(const z of [179,206,235,263]){planter('arts-planter-'+x+'-'+z,x,z,9,10);tree(x,z,10+random()*3,5.3,.44);}
for(const x of [-36,36])for(const z of [183,260])bench('arts-bench-'+x+'-'+z,x,z,z===183?0:Math.PI);
for(const x of [-36,36])for(const z of [212,241]){
  solid('cafe-table-'+x+'-'+z,[1.45,.12,1.45],[x,.82,z],'timber',[0,0,0],{hidden:true,structure:'table'});
  solid('cafe-parasol-'+x+'-'+z,[.09,3.3,.09],[x,1.65,z],'steel');
  for(const side of [-1,1])for(const axis of [0,1]){
    const cx=x+(axis===0?side*1.75:0),cz=z+(axis===1?side*1.75:0);solid('cafe-seat-'+x+'-'+z+'-'+axis+'-'+side,[.52,.10,.52],[cx,.49,cz],'timber');
  }
}
for(const x of [-40,40]){
  for(const dx of [-6,6])for(const dz of [-7,7])solid('pergola-post-'+x+'-'+dx+'-'+dz,[.23,4.5,.23],[x+dx,2.25,183+dz],'steel');
}
// The theatre's seating consists of 3 real semicircular terraces. Sixteen
// contact wedges per tier approximate the curved visible steps at 2 m scale.
const theatre={x:36,z:260};
for(let tier=0;tier<3;tier++)for(let k=0;k<16;k++){
  const a=(k+.5)*Math.PI/16,r=9+tier*2.4,h=.32*(tier+1),length=2*r*Math.sin(Math.PI/32)+.06;
  solid('theatre-seat-'+tier+'-'+k,[2.4,h,length],[theatre.x+Math.cos(a)*r,h/2,theatre.z+Math.sin(a)*r],'limestone',[0,-a,0]);
}
for(const t of CITY_STREET_TREES)tree(t.x,t.z,t.height,t.spread,t.y);
// Tree trunks are the only vegetation collision proxies. Every proxy fits
// inside the visible trunk at vehicle height; distant branches remain visual.
trees.forEach((t,i)=>solid('tree-'+i,[.45,t.height*.46,.45],[t.x,t.y+t.height*.23,t.z],'bark',[0,0,0],{hidden:true,structure:'tree trunk'}));

export const LANDMARK_COLLIDERS=solids;
