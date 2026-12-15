import {frame,pose,TAU,steel,timber,nightStrip,rng} from './mesh-kit.js';
import {stripe} from './streets.js';
import {band} from './inlay.js';
import {tuft} from './understory.js';
import {flora} from './canopy.js';

const navy=0x234250,slate=0x516e72,turquoise=0x478993,sand=0xceab73;
const copper=0xb36d48,coral=0xbf5738,tide=0x74dce2,lens=0xffba63;
const metal={...steel,layer:'street'},fine={...steel,layer:'detail'};

// The paving mirrors the two colours of the double helix. The half-disc
// spreads away from the pool and stops short of both entrance courts.
function tidalFan(k){
  const p=[0,0,202],pi=Math.PI;
  const arc=(r,w,color,start=pi,end=TAU,glow=0)=>{
    const span=end-start,n=Math.ceil((r+w)*span/1.013)+(r?6:14);
    band(k,p,r,r+w,color,start,end,n,'structure',glow);
  };
  arc(0,3.09,navy);arc(3.14,.19,copper);arc(3.44,.11,slate);
  arc(6.29,.14,copper);arc(6.57,.061,sand);
  arc(10.61,.192,navy);arc(11.13,.077,copper);
  arc(17.32,.234,slate);arc(17.66,.086,copper);
  arc(24.38,.102,copper);arc(24.71,.22,navy);
  arc(28.41,.069,sand);arc(28.67,.14,slate);
  for(let j=0;j<24;j++){
    const a=pi+pi*j/24,b=a+pi/24;
    const warm=j<12,ink=warm?coral:turquoise;
    const height=.4+.76*(1+Math.sin(j*.58));
    const z=j%4===0?lens:tide;
    arc(24.98,.54,j%3===0?navy:slate,a+.002,b-.002);
    arc(25.53,height,j%4?ink:navy,a+.011,b-.011);
    arc(27.74,.105,z,a+.018,b-.018,1.14);
    arc(16.85,.32,ink,a+.003,b-.003);
    arc(11.41,.94,warm?copper:slate,a+.009,b-.011);
    arc(3.83,.49,j%2?sand:ink,a+.022,b-.021);
    if(j%3===0)arc(6.72,3.53,ink,a+.001,a+.033);
  }
  // The two interleaved sweeps deliberately leave quiet gaps between them.
  for(let i=0;i<6;i++){
    const s=pi+i*pi/6;
    arc(13.01,.13,i%2?slate:copper,s+.016,s+pi/6-.016);
    arc(20.18,.066,i%2?copper:slate,s+.008,s+pi/6-.008);
    arc(20.37,.097,i%2?coral:turquoise,s+.026,s+pi/6-.087);
    const p=[20.4*Math.cos(s+.24),0,202+20.4*Math.sin(s+.24)];
    k.emit(p,i%2?lens:tide,6.41,.42);
  }
}

// A garden crescent faces the actual tiered theatre across the plaza.
// Rushes grow from a flush dark bed. The three stone tiers opposite are
// the only raised arcs and retain their exact collidable chord lengths.
function court(k,x,z,plant){
  const p=[x,0,z],start=.113,end=Math.PI-start;
  for(const [r,w,c] of [[1.96,.107,copper],[2.23,.182,slate],[5.71,.071,copper],[5.91,.223,navy],[6.24,.102,turquoise]]){
    band(k,p,r,r+w,c,0,TAU,64,'structure');
  }
  for(let i=0;i<16;i++){
    const a=i*TAU/16,b=a+TAU/16;
    band(k,p,4.88,5.508,i%2?slate:copper,a+.014,b-.014,5);
    band(k,p,4.71,4.79,i%2?lens:tide,a+.011,b-.011,5,'street',1.14);
  }
  if(!plant)return;
  band(k,p,6.96,8.69,0x4e392f,start,end,36,'street');
  for(const r of [6.94,8.69])band(k,p,r,r+.094,copper,start,end,36,'street');
  const random=rng(77801);
  for(let j=0;j<222;j++){
    const a=start+(end-start)*random(),r=7.14+random()*1.364;
    const p=[x+r*Math.cos(a),.01,z+r*Math.sin(a)];
    const id=Math.sin(a*7)>.17?flora.iris:j%2===0?flora.reed:flora.meadow;
    tuft(k,p,random,.28+random()*.338,id,0x607544,3,j%2===0);
    k.shade(p,.379,.387,.726,.82);
  }
}

export function tidalPaving(k){
  tidalFan(k);
  court(k,-36,260,true);court(k,36,260,false);
  const r=rng(97231);
  for(const s of [-1,1]){
    for(const z of [212,241]){
      const p=[36*s,0,z];
      band(k,p,0,3.63,0x846f5e,0,TAU,36,'structure');
      k.emit(p,lens,7.4,.713);
      band(k,p,3.63,3.724,sand,0,TAU,36,'structure');
      band(k,p,3.74,4.063,navy,0,TAU,36,'structure');
      for(let j=0;j<12;j++){
        const a=j*TAU/12;
        band(k,p,4.21,4.41,j%3?turquoise:copper,a+.048,a+TAU/12-.048,4);
      }
    }
    for(const z of [179,206,235,263]){
      k.emit([s*65.63,.44,z],lens,12.5,.91);
      k.emit([s*72.56,.44,z],tide,9.1,.61);
    }
    const bay=frame([s*28.71,0,224]);
    stripe(k,bay,0,0,.084,41.59,slate,'structure');
    stripe(k,bay,.23*s,0,.107,41.59,copper,'structure');
    for(const z of [-14,0,14]){
      const x=s*1.31;
      k.emit(bay(x,0,z),tide,5.96,.517);
      stripe(k,bay,x,z,1.44,7.43,0x554533);
      for(const sign of [-1,1])stripe(k,bay,x+sign*.71,z,.062,7.48,copper,'street',0,.016);
      for(let i=0;i<56;i++){
        const u=(r()-.5)*1.29,v=z+(r()-.5)*7.28;
        tuft(k,bay(x+u,.008,v),r,.313+r()*.316,i%4?flora.reed:flora.iris,0x667845,3,i%3===0);
      }
    }
    const f=frame([0,0,s*21.92+224]);
    stripe(k,f,0,0,53.61,.18,navy,'structure',0,.021);
    stripe(k,f,0,s*.21,53.61,.094,copper,'structure',0,.021);
  }
}

export function theatreSeat(k,g){
  const f=pose(g),[w,h,d]=g.size,t=h/2,q=g.quaternion,idx=Number(g.id.split('-').at(-1));
  // Keep clear aisles between the short runs of oiled timber seats.
  if(idx%4!==0){
    for(let i=0;i<5;i++){
      const x=-.76+i*.152,b=.5*(d-.294);
      k.panel([f(x-.07,t+.017,b),f(x+.07,t+.017,b),f(x+.07,t+.017,-b),f(x-.07,t+.017,-b)],
        i%3?0x9d684d:0xb17450,{...timber,layer:'structure'});
    }
    for(const s of [-1,1])k.block(f(-.441,t+.025,(d*.5-.193)*s),[.72,.019,.068],copper,q,fine);
  }else{
    for(let j=-1;j<=1;j++)stripe(k,f,-.57,j*.317,.629,.13,sand,'street',0,t+.007);
  }
  k.block(f(-w*.5,t-.107,0),[.061,.159,d-.243],navy,q,metal);
  k.block(f(-w*.5-.038,t-.107,0),[.031,.051,d-.432],idx%4?tide:lens,q,nightStrip(1.87,'street'));
  if(h>.8){
    k.block(f(w*.5,0,0),[.055,h-.18,d-.14],slate,q,metal);
    k.block(f(w*.5+.028,-t+.159,0),[.037,.081,d-.14],navy,q,metal);
    for(let j=-4;j<=4;j++)k.block(f(w*.5+.038,.09,j*.259),[.034,.479,.079],copper,q,fine);
  }
}

export function monument(k,g){
  const f=pose(g),[w,h,d]=g.size,q=g.quaternion;
  for(const s of [-1,1]){
    k.block(f(s*w/2,.266,0),[.06,.148,d+.048],slate,q,metal);
    k.block(f(0,.266,s*d/2),[w+.048,.148,.06],slate,q,metal);
    for(const sign of [-1,1]){
      const lensColor=sign===s?tide:lens;
      k.block(f(s*w/2,.609,sign*d*.234),[.055,.082,d*.419],lensColor,q,nightStrip(2.03));
      k.block(f(sign*w*.234,.609,s*d/2),[w*.419,.082,.055],lensColor,q,nightStrip(2.03));
    }
    for(let j=-12;j<=12;j++){
      k.block(f(s*w/2,.189,j*.492),[.084,.502,.157],copper,q,metal);
      k.block(f(j*.492,.189,s*d/2),[.157,.502,.084],copper,q,metal);
    }
  }
  const p=f(0,h/2,0);
  band(k,p,5.39,5.69,copper,0,TAU,48,'structure');
  band(k,p,4.83,4.91,tide,0,TAU,48,'street',1.4);
}

export function courtPost(k,g){
  const f=pose(g),[w,h,d]=g.size,q=g.quaternion;
  k.block(f(0,-h/2+.219,0),[w+.115,.439,d+.115],navy,q,metal);
  k.block(f(0,-h/2+.376,0),[w+.147,.046,d+.147],lens,q,nightStrip(1.89,'street'));
  for(const s of [-1,1]){
    k.block(f(w*.608*s,.039,0),[.045,2.731,.142],navy,q,metal);
    k.block(f(w*.69*s,.68,0),[.027,1.32,.051],tide,q,nightStrip(1.68,'street'));
    for(let j=0;j<5;j++)k.block(f(0,-.682+j*.119,s*d*.592),[.214,.054,.031],sand,q,fine);
  }
  k.shade(g.position,w,d,.81,.934);
}
