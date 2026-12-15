import {halfPi,frame,pose,light,nightStrip,steel,timber,rng,TAU} from './mesh-kit.js';
import {stripe} from './streets.js';
import {band} from './inlay.js';
import {flora} from './canopy.js';
import {tuft,seedFor} from './understory.js';

const brass=0xb67d49,oak=0xa27251,paint=0xd65731,graphite=0x22323d;
const glass=0x3a5d68,aluminium=0x9da8a2,pilot=0xffbc5a,mist=0x8ae6e1;
const mount={...steel,layer:'street'},small={...steel,layer:'detail'};

// Recessed salt beds are planted into the slab. They do not add a lip to
// the driving surface. Leave open breaks in front of the access ramp.
function rushes(k,f,u,v,l,seed){
  const r=rng(seed),soil=0x454532;
  const depth=1.39;
  stripe(k,f,u,v,l,depth,soil,'street');
  for(const s of [-1,1]){
    stripe(k,f,u,v+s*depth*.5,l+.1,.071,brass,'street',0,.018);
    stripe(k,f,u+s*l*.5,v,.061,depth,brass,'street',0,.018);
  }
  for(let i=0;i<l*5.57;i++){
    const t=r(),x=u+(t-.5)*(l-.21),z=v+(r()-.5)*(depth-.12);
    const lean=Math.sin(x*.81),height=.33+r()*.284+lean*.09;
    const head=lean>.13?flora.reed:i%4===1?flora.meadow:flora.grass;
    tuft(k,f(x,.009,z),r,height,head,i%2?0x60764e:0x657b5f,2,i%3===1);
  }
}

// The four quays are independent solids. Local negative Z always points to
// water. The service footways beside the short walls end before the corners.
export function quay(k,g){
  const {id,position:p,size:[w,h,d]}=g,short=w<d;
  const side=id.endsWith('north')?0:id.endsWith('south')?Math.PI:id.endsWith('west')?-halfPi:halfPi;
  const f=frame([p[0],p[1]+h/2,p[2]],side),edge=Math.min(w,d)/2;
  const length=(short?d-21:w-.16),walk=2.99,start=-edge+.352;
  const top=(x,z,a,b,color,layer='structure',glow=0,level=.017)=>stripe(k,f,x,z,a,b,color,layer,glow,level);
  const span=length/Math.round(length/4.35),n=Math.round(length/span);
  const plank=(x,width,color)=>{
    const panel=(s,v)=>f(x+s*width*.5,.006,start+v);
    k.panel([panel(-1,walk),panel(1,walk),panel(1,0),panel(-1,0)],color,{...timber,layer:'structure'});
  };
  for(let i=0;i<n;i++){
    const x=((i+.5)/n-.5)*length,z=start+walk+.53;
    plank(x,span-.009,i%4===0?0xa57552:i%3?oak:0x926349);
    top(x-span*.488,start+walk*.5,.062,walk+.096,graphite,'street');
    top(x-span*.259,start+.067,.39,.086,i%2?brass:aluminium,'street');
    top(x-span*.259,start+walk-.067,.39,.086,i%2?brass:aluminium,'street');
    const north=id.endsWith('north'),at=f(x,0,0)[0];
    const reserved=north&&[[-499,5],[-411,5],[-430,7]].some(([x,w])=>Math.abs(x-at)<w);
    if(i%3===1&&!reserved){
      // Flush inspection hatch with paired pulls and a slotted drain.
      top(x,z,1.83,.597,graphite,'street');
      top(x,z,1.71,.461,0x696b62,'street',0,.022);
      for(const s of [-1,1])top(x+s*.69,z,.16,.247,graphite,'detail',0,.029);
      for(let j=-5;j<=5;j++)top(x+j*.093,z,.053,.337,graphite,'detail',0,.029);
      top(x-1.28,z,.571,.15,pilot,'street',1.91);
      k.emit(f(x,0,z),pilot,4.86,.46);
    }
  }
  for(const z of [start,start+walk]){
    top(0,z,length,.074,graphite);
    top(0,z+.094,length,.029,brass,'street');
  }
  top(0,start-.188,length,.097,0xecac65);
  const m=Math.floor(length/12);
  for(let i=0;i<m;i++){
    const x=length*((i+.5)/m-.5);
    top(x,start-.189,.89,.111,graphite,'street',0,.021);
    top(x,start-.099,3.09,.054,i%4===0?mist:pilot,'structure',1.91,.027);
    k.emit(f(x,0,start),i%4===0?mist:pilot,6.43,.736);
    for(let j=-2;j<=2;j++)top(x+j*.152,start-.189,.062,.11,mist,'detail',1.1,.03);
  }
  if(id.endsWith('north')){
    // Two gangways and the clear path through the ramp all remain flush.
    for(const x of [-499,-411])for(const s of [-1,1]){
      top(x-p[0]+1.86*s,-2.81,.107,6.19,graphite,'structure',0,.023);
      top(x-p[0]+1.86*s,-2.81,.058,5.91,mist,'street',1.45,.029);
      for(let i=0;i<8;i++)top(x-p[0]+s*2.24,-.06-i*.66,.403,.125,brass,'street',0,.024);
    }
    for(const [a,b] of [[-540,-532],[-519,-503],[-488,-467],[-456,-441],[-419,-403],[-392,-371],[-360,-350]]){
      rushes(k,f,(a+b)*.5-p[0],4.94,b-a,seedFor(p)+a);
    }
  }else{
    const count=short?5:11;
    for(let i=0;i<count;i++){
      const x=(i+.5)*length/count-length*.5;
      rushes(k,f,x,edge-1.422,(length/count)*(i%3===0?.48:.72),seedFor(p)+i*717);
    }
  }
  // Low external cutwater and datum strips stay on the quay front.
  const outer=(u,y,a,b,c,tint,opts=mount)=>k.block(f(u,y-h,edge+.02),[a,b,c],tint,side,opts);
  outer(0,.167,length,.263,.062,graphite,steel);
  outer(0,h-.141,length,.093,.052,brass,steel);
  for(let i=0;i<n;i++){
    const x=(i+.5)*span-length/2;
    if(id.endsWith('north')&&Math.abs(x-4)<7)continue;
    outer(x,.867,.88,.318,.086,graphite);
    for(let j=0;j<4;j++)outer(x+(j-1.5)*.176,.864,.069,.217,.132,aluminium,small);
    outer(x-1.7,.82,.23,1.36,.088,glass);
  }
}

export function accessRamp(k,g){
  const f=pose(g),[w,h,d]=g.size;
  const mark=(x,z,a,b,c,layer='street',glow=0,dh=.012)=>stripe(k,f,x,z,a,b,c,layer,glow,h/2+dh);
  for(const s of [-1,1]){
    const x=s*(w/2-.72);
    mark(x,0,.36,d-.036,graphite,'structure');
    mark(x-s*.346,0,.097,d-.04,0xe4cf96,'structure');
    mark(x+s*.279,0,.044,d-.04,brass);
    for(let j=0;j<15;j++){
      const z=((j+.5)/15-.5)*d;
      mark(x,z,.091,1.81,j%3?mist:pilot,'street',1.36,.018);
      for(let i=-2;i<=2;i++)mark(x+s*.116,z+i*.44,.07,.234,aluminium,'detail',0,.018);
    }
  }
  for(let j=0;j<7;j++){
    const z=((j+.5)/7-.5)*d;
    for(const s of [-1,1])mark(s*.12,z,.069,2.61,0xe9bf79,'structure');
  }
}

export function pontoons(k,g){
  const {id,size:[w,h,d],position:p}=g,f=pose(g),t=h/2,q=g.quaternion;
  if(id.includes('pile-')||id.includes('bollard-')){
    for(const y of [t-.096,t-.241]){
      k.block(f(0,y,0),[w+.047,.074,d+.047],graphite,q,mount);
      k.block(f(0,y+.008,0),[w+.061,.031,d+.061],pilot,q,nightStrip(2.1,'street'));
    }
    k.block(f(0,t,0),[w+.073,.073,d+.073],aluminium,q,mount);
    if(id.includes('bollard-')){
      const c=[p[0],1.55,p[2]];
      band(k,c,.53,.71,0xd99d50,0,Math.PI*2,24);
      band(k,c,.441,.522,graphite,0,Math.PI*2,24);
    }
    return;
  }
  const long=w>d,n=Math.ceil(Math.max(w,d)/3.3);
  for(const s of [-1,1]){
    const where=long?[0,-.01,s*d*.5]:[s*w*.5,-.01,0];
    k.block(f(...where),long?[w,.22,.074]:[.074,.22,d],graphite,q,steel);
    for(let i=0;i<n;i++){
      const a=((i+.5)/n-.5)*Math.max(w,d);
      stripe(k,f,long?a:s*(w*.5-.17),long?s*(d*.5-.17):a,long?2.18:.073,long?.073:2.18,
        i%2?pilot:mist,'street',1.13,t+.012);
    }
  }
}

// A blue-green pump gallery occupies the existing east wall of the station.
// The intake vanes, pipe bends and access door never project over 12 cm.
export function pumpHouse(k,g){
  const [w,h,d]=g.size,p=g.position,f=pose(g),q=g.quaternion;
  const y=h/2;
  for(const s of [-1,1]){
    k.block(f(0,y-.31,s*d/2),[w,.376,.111],graphite,q,steel);
    k.block(f(0,-y+.24,s*d/2),[w,.42,.14],glass,q,steel);
    k.block(f(s*w/2,y-.31,0),[.111,.376,d],graphite,q,steel);
    k.block(f(s*w/2,-y+.24,0),[.14,.42,d],glass,q,steel);
  }
  for(let i=0;i<9;i++){
    const x=1.55*(i-4);
    k.block(f(x,y,0),[.97,.064,d-1.27],brass,q,steel);
    k.block(f(x,.45,d/2),[1.314,2.74,.106],graphite,q,steel);
    for(let j=0;j<11;j++)k.block(f(x,1.64-j*.235,d/2+.071),[1.175,.121,.053],j%3?glass:0x456770,q,mount);
    k.block(f(x,-1.807,d/2),[1.314,.083,.084],i%3?brass:paint,q,mount);
    if(i%3===1)k.block(f(x,-1.806,d/2+.043),[.816,.049,.034],pilot,q,nightStrip(1.9,'street'));
  }
  for(let i=0;i<6;i++){
    const x=-4+i*1.52,z=-d/2-.011;
    k.polyline([f(x,-3.13,z),f(x,2.33,z),f(x+.477,2.85,z),
      f(x+.977,2.85,z),f(x+1.18,2.71,z),f(x+1.18,-.99,z)],.169,brass,steel);
    for(const a of [-2.27,-.15,1.85])k.block(f(x,a,z),[.224,.081,.214],graphite,q,mount);
  }
  const wall=frame([p[0]+w/2,p[1],p[2]],halfPi);
  const panel=(x,z,a,b,t,c,depth=.03,opts=mount)=>k.block(wall(x,z,t),[a,b,depth],c,halfPi,opts);
  panel(0,.29,d-.27,5.049,.006,glass,.056,steel);
  panel(-2.77,-1.19,2.11,4.406,.041,graphite);
  panel(-2.77,-1.22,1.88,4.137,.065,0x4e6867);
  for(let i=0;i<6;i++)panel(-2.77,.393-i*.257,1.563,.158,.091,graphite);
  panel(-2.77,-1.593,1.563,.088,.092,pilot,.052,nightStrip(1.69,'street'));
  panel(1.47,-.045,5.697,3.893,.04,graphite);
  for(let i=0;i<18;i++)panel(1.47,1.656-i*.198,5.42,.087,.087,0x758f8d,.073);
  for(const x of [-4.34,-1.514,1.46,4.54])panel(x,.58,.085,4.265,.108,paint,.041);
  for(let i=0;i<5;i++)panel(.064+i*.918,-2.55,.69,.412,.031,i%2?paint:graphite);
  panel(0,2.36,9.03,.086,.046,mist,.06,light(1.46));
  k.emit(wall(0,.27,.32),mist,7.4,.81);
  k.shade(p,w,d,.87,1.29);
  const floor=frame([p[0],0,p[2]]);
  rushes(k,floor,0,d*.5+.831,w-.39,seedFor(p));
  const vent=frame([p[0]+w*.5,0,p[2]],halfPi);
  for(let i=-1;i<=1;i++)stripe(k,vent,-2.771+i*.73,.941,.23,1.78,0xca8749,'street');
  stripe(k,vent,-2.771,1.91,2.26,.121,0x29434b,'street');
}

// Lifebuoys sit on the dry face of the continuous rail collider. Even the
// rounded outer lip stays within 14 cm of that face. Leave gangways open.
export function quayRail(k,g){
  const f=pose(g),length=g.size[2],q=g.quaternion;
  const [x,,z]=g.position,a=f(1,0,0);
  const face=Math.sign((a[0]-x)*(x+434)+(a[2]-z)*(z+527));
  const n=Math.ceil(length/39),segments=20;
  const point=(z,a,r,x)=>f(face*x,r*Math.sin(a)+.01,z+r*Math.cos(a));
  const curve=[[.218,.072],[.224,.135],[.263,.168],[.355,.168],[.396,.128],[.396,.066],[.239,.061],[.218,.072]];
  for(let i=0;i<n;i++){
    const z=length*((i+.5)/n-.5);
    for(let j=0;j<segments;j++){
      const a=TAU*j/segments,b=TAU*(j+1)/segments;
      const color=j%5===1?0xfff4d2:0xff5824;
      for(let h=1;h<curve.length;h++){
        k.panel([point(z,a,...curve[h-1]),point(z,b,...curve[h-1]),point(z,b,...curve[h]),point(z,a,...curve[h])],
          color,{layer:'street',rough:.69,metal:.02,glow:j%5===1?.38:.16});
      }
    }
    for(const s of [-1,1]){
      k.block(f(face*.041,.083,z+.258*s),[.064,.836,.048],graphite,q,mount);
      k.block(f(face*.097,.256,z+.258*s),[.114,.082,.096],aluminium,q,mount);
    }
    k.block(f(0,.061,z-.764),[.065,.743,.311],graphite,q,mount);
    k.block(f(face*.046,.171,z-.764),[.043,.339,.211],mist,q,nightStrip(2.13,'street'));
    for(let j=0;j<3;j++)k.block(f(face*.042,-.217+j*.064,z-.764),[.038,.035,.186],pilot,q,small);
  }
}
