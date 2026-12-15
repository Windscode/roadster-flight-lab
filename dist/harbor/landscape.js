import {frame,mix,rng,TAU} from './mesh-kit.js';
import {flora,foliageUV} from './canopy.js';
import {shoot,tuft} from './understory.js';
import {stripe} from './streets.js';

// Traces run across the grass parcels of the planting plan. Each terminates
// before the next crossing. Low flowers tolerate a tyre crossing the lawn.
const drifts=[
  [-547,201,-546,229,1.9,3.3],[-547,239,-545,318,2.28,4.82],[-547,327,-546,359,1.6,3.21],
  [-335,200,-335,229,1.5,2.21],[-335,239,-335,318,1.68,3.31],[-335,326,-335,358,1.58,3.18],
  [-520,241,-520,317,2.11,3.32],[-465,241,-465,318,2.74,4.43],
  [-452,241,-451,318,3.26,4.14],[-367,241,-365,318,3.39,4.6],
  [-542,217,-499,212,5,3.87],[-485,220,-448,205,4.46,5.12],
  [-419,207,-374,208,4.4,3.7],[-418,201,-388,204,.9,1.51],
  [-534,338,-481,349,4.51,4.36],[-466,337,-448,339,5.7,5.19]
];
function swale(k,r,x,z,X,Z,curve,width){
  const length=Math.hypot(X-x,Z-z),dx=(X-x)/length,dz=(Z-z)/length;
  const phase=r()*TAU,count=Math.floor(length*5.26);
  const basis=r()>.5?0x496a38:0x667838;
  for(let j=0;j<count;j++){
    const t=(j+r())/count,u=t*length;
    const wave=Math.sin(phase+u*.24)*.68+Math.sin(phase*2+u*.053)*.32;
    const cross=(r()+r()-1)*.5,offset=curve*wave+width*cross;
    const p=[x+dx*u+dz*offset,0,z+dz*u-dx*offset];
    const band=Math.sin(u*.23+phase),height=.36+r()*.28;
    const tone=mix(basis,band>.31?0xcdb257:0x3b6953,r()*.44);
    const head=band>.4?flora.reed:band<-.35?flora.iris:flora.meadow;
    const size=height*(1-Math.abs(cross)*.66),angle=r()*TAU;
    shoot(k,p,angle,size*1.69,size,size*.27,tone,j%3?head:flora.grass,j%3===2?'leaves':'trees',1.08);
    shoot(k,p,angle+1.48,size*1.89,size*.72,size*.42,tone,flora.grass);
    k.shade(p,size*1.24,size*1.24,.909,.97);
  }
}
function flowerBed(k,r,x,z){
  for(const side of [-1,1]){
    swale(k,r,x+side*5.79,z-8.6,x+side*5.79,z+8.6,.41,1.16);
    swale(k,r,x-5.27,z+side*6.77,x+5.27,z+side*6.77,.97,1.68);
  }
}

function lilies(k,r,x,y,z,scale){
  const spin=r()*TAU;
  for(let i=0;i<12;i++){
    const angle=spin+i*2.39996323,l=.67*scale*Math.sqrt(i);
    const p=[x+l*Math.cos(angle),y+.018+r()*.022,z+l*Math.sin(angle)];
    const f=frame(p,angle),w=(.291+r()*.217)*scale,h=w*.89;
    const ink=mix(0x2d644d,0x92b245,r());
    k.mesh('leaves',[f(-w,0,-h),f(w,.006,-h),f(w,.024,h),f(-w,.037,h)],foliageUV(flora.pad),
      ink,[flora.pad,1.18,0,.15],'leaves',[0,1,0]);
    if(i%3===0)for(let j=0;j<4;j++){
      const a=angle+TAU*j/4,s=w*(.91+r()*.33);
      shoot(k,p,a,s,s*.83,s*.56,0xffd5c1,flora.lotus,'leaves',1.16);
    }
  }
}
function pond(k,r,water){
  const {minX,maxX,minZ,maxZ,surfaceY:y}=water,x=(minX+maxX)*.5;
  for(let i=0;i<5;i++){
    const z=minZ+10+i*18,f=frame([x,y+.1,z]);
    stripe(k,f,0,0,3.79,3.79,0x34492b,'structure');
    for(let j=0;j<59;j++){
      const p=f((r()-.5)*3.57,.011,(r()-.5)*3.56);
      const leaf=j%4===2?flora.iris:flora.reed;
      tuft(k,p,r,.38+r()*.61,leaf,0x7d9c48,3,j%3===1);
    }
    for(const sign of [-1,1])lilies(k,r,x+sign*(4.78+r()*3),y,z-3.6+r()*7.2,.68+r()*.44);
  }
  // Leave gaps at the short sides for a clear view down the entire pool.
  for(const s of [-1,1])for(let i=0;i<9;i++){
    const z=minZ+5+i*(maxZ-minZ-10)/8;
    const edge=s<0?minX:maxX;
    lilies(k,r,edge-s*2.69,y,z,.72+r()*.32);
    for(let j=0;j<28;j++){
      const u=r()-.5,x=edge-s*(.953+r()*.452);
      const leaf=j%3===1?flora.iris:flora.reed;
      tuft(k,[x,y-.053,z+u*(3.53+r()*2.71)],r,.36+r()*.49,leaf,0x799346,2,j%8===1);
    }
  }
  for(const s of [-1,1]){
    lilies(k,r,x+s*5.74,y,minZ+2.47,.82);
    lilies(k,r,x+s*7.37,y,maxZ-2.81,.95);
  }
}

export function buildLandscape(k,waters){
  const r=rng(385412);
  for(const line of drifts)swale(k,r,...line);
  for(const x of [-70,70])for(const z of [179,206,235,263])flowerBed(k,r,x,z);
  pond(k,r,waters.find(w=>w.id==='botanical-water'));
}
