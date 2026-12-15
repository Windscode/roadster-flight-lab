import {CITY_BUILDINGS} from './city-data.js';

// Shared placement plan is deliberately independent of Three, Canvas and the
// browser. The physics world and the asset factory consume identical records.
const sections=[];
CITY_BUILDINGS.filter(b=>/^market-(front|gate)-/.test(b.id)).sort((a,b)=>a.z-b.z||a.x-b.x).forEach((b,bi)=>{
  const side=Math.sign(b.x+200);sections.push({b,bi,district:'lower',x:b.x-side*b.w/2,z:b.z,y:b.baseY+.12,yaw:-side*Math.PI/2,count:['market-front--1-0','market-front-1-1','market-front--1-2','market-gate-1-2'].includes(b.id)?2:0,spacing:5.8});
});
CITY_BUILDINGS.filter(b=>b.id.startsWith('terrace-')).forEach((b,bi)=>{
  for(const dir of [-1,1]){const face=b.z+dir*b.d/2;if(face>=229&&face<=338)sections.push({b,bi,dir,district:'upper',x:b.x,z:face,y:b.baseY+.12,yaw:dir>0?0:Math.PI,count:(b.id==='terrace-365-200'&&dir===1)||(b.id==='terrace-435-280'&&dir===1)?2:0,spacing:8.2});}
});
const courts=[[0,312,280],[1,499,285]];
// Three pause points continue the existing narrow-street furniture language
// along Central Cross Street. Every support stays behind its 3 m footway;
// the inherited crossings at x=-100 and x=0 retain their full 28 m width.
export const CITY_CONNECTOR_GARDENS=Object.freeze([-158,-51,37].flatMap(x=>[-1,1].map(side=>Object.freeze({x,z:-132.5+side*14,baseY:.05,yaw:side<0?0:Math.PI,size:1.45}))));
const colliderDefinition=(id,size,x,z,baseY,yaw,u,y,v)=>({id:'street-'+id,kind:'street-prop',size,position:[x+Math.cos(yaw)*u+Math.sin(yaw)*v,baseY+y,z-Math.sin(yaw)*u+Math.cos(yaw)*v],rotation:[0,yaw,0]});
export const STREET_COLLIDERS=[];
for(const [i,g]of CITY_CONNECTOR_GARDENS.entries()){
  STREET_COLLIDERS.push(colliderDefinition('connector-planter-'+i,[1.6,.44,1.2],g.x,g.z,g.baseY,g.yaw,0,.28,0));
  STREET_COLLIDERS.push(colliderDefinition('connector-trunk-'+i,[.17,3.3*g.size,.17],g.x,g.z,g.baseY,g.yaw,0,1.8*g.size,0));
  STREET_COLLIDERS.push(colliderDefinition('connector-seat-'+i,[1.7,1.1,.52],g.x,g.z,g.baseY,g.yaw,3,.61,0));
}
for(const s of sections.filter(s=>s.district==='lower')){
  STREET_COLLIDERS.push(colliderDefinition(s.b.id+'-pavement',[s.b.d+3,.12,5],s.x,s.z,s.y,s.yaw,0,-.06,2.5));
  if(s.b.d>35&&s.count>0)for(const edge of [-1,1]){
    const u=edge*(s.b.d/2-2.5);
    STREET_COLLIDERS.push(colliderDefinition(s.b.id+'-table-'+edge,[.80,.86,.80],s.x,s.z,s.y,s.yaw,u,.46,3.25));
    for(const side of [-1,1])STREET_COLLIDERS.push(colliderDefinition(s.b.id+'-chair-'+edge+'-'+side,[.45,.99,.45],s.x,s.z,s.y,s.yaw,u+side*.91,.52,3.25));
  }
}
for(const s of sections)for(let k=0;k<s.count;k++){
  const type=s.district==='lower'?(s.bi*3+k)%8:[5,3,2,0,3][(s.bi+k)%5],w=type===2||type===5?3.45:3.65;
  const id=s.b.id+'-'+(s.dir?s.dir+'-':'')+k;
  STREET_COLLIDERS.push(colliderDefinition(id,[w,.90,.78],s.x,s.z,s.y,s.yaw,(k-(s.count-1)/2)*s.spacing,.55,s.district==='lower'?2.30:.60));
}
for(const [ci,x,z]of courts){
  STREET_COLLIDERS.push(colliderDefinition('courtyard-'+ci+'-a',[ci===0?3.65:3.45,.90,.78],x,z-13.5,8,0,-4,.55,.60),colliderDefinition('courtyard-'+ci+'-b',[3.65,.90,.78],x,z-13.5,8,0,3,.55,.60));
  for(const side of [-1,1])for(const vv of [-9,9])STREET_COLLIDERS.push(colliderDefinition('court-bench-'+ci+'-'+side+'-'+vv,[1.7,1.10,.52],x,z,8.05,0,side*3.4,.61,vv));
  for(const side of [-1,1])for(const vv of [-9,9]){
    STREET_COLLIDERS.push(colliderDefinition('court-planter-'+ci+'-'+side+'-'+vv,[1.6,.44,1.2],x,z,8.05,0,side*7.6,.28,vv));
    STREET_COLLIDERS.push(colliderDefinition('court-trunk-'+ci+'-'+side+'-'+vv,[.17,4.1,.17],x,z,8.05,0,side*7.6,2.2,vv));
  }
  for(let i=0;i<6;i++){
    const u=(i%3-1)*4.4,v=(Math.floor(i/3)-.5)*7;
    STREET_COLLIDERS.push(colliderDefinition('court-table-'+ci+'-'+i,[.80,.86,.80],x,z,8.05,0,u,.46,v));
    for(const side of [-1,1])STREET_COLLIDERS.push(colliderDefinition('court-chair-'+ci+'-'+i+'-'+side,[.45,.99,.45],x,z,8.05,0,u+side*.91,.52,v));
  }
}
