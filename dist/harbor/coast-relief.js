import {flora,foliageUV} from './canopy.js';
import {frame,mix,nightStrip,rng,TAU} from './mesh-kit.js';

const ramp=t=>t*t*(3-2*t);
function noise(x,z){
  const i=Math.floor(x),j=Math.floor(z),a=ramp(x-i),b=ramp(z-j);
  function value(u,v){
    let q=Math.imul(u+733,0x31848ba1)^Math.imul(v-7,0x39ae0187);
    q=Math.imul(q^q>>>16,0x43b0d7e5);
    return (q^q>>>15)/2147483648;
  }
  return (value(i,j)*(1-a)+value(i+1,j)*a)*(1-b)+(value(i,j+1)*(1-a)+value(i+1,j+1)*a)*b;
}
function ridges(x,z) {
  let relief=0,weight=1;
  for(let i=0;i<5;i++){
    relief+=weight*(.49-Math.abs(noise(x,z)));
    const next=x*1.91+z*.8;
    z=z*1.91-x*.8;x=next;
    weight*=.56;
  }
  return relief;
}

function mainland(x,z){
  const shore=Math.abs(x)-1458-48*noise(z*.009,.1)-27*noise(z*.017,.3);
  const summit=414+133*noise(z*.0031,3.49);
  const u=shore/summit;
  const shoulder=u<0?-12:Math.max(0,1-Math.abs(u-1)**1.5);
  const cap=201+121*noise(z*.0035,x*.0008)+91*noise(x*.0044,z*.0056);
  const ridge=ridgedValley(x,z);
  const shelf=1-ramp(Math.max(0,Math.min(1,(Math.abs(z)-1200)/400)));
  return -21+Math.max(0,shoulder)*Math.max(30,cap+119*ridge)*shelf;
}
function ridgedValley(x,z) {
  const u=x+noise(x*.008,z*.004)*48;
  return ridges(u*.007,z*.008);
}

function westernIsland(x,z){
  function peak(px,pz,rx,rz,h) {
    const d=((x-px)/rx)**2+((z-pz)/rz)**2;
    return (1-d)*h;
  }
  const backbone=peak(-1122,176,198,269,58);
  const foot=Math.max(backbone,peak(-1026,4,138,74,27),peak(-1002,346,112,88,28));
  const detail=ridgedValley(x*3.14,z*3.14);
  const rim=Math.max(0,Math.min(1,(foot+12)/17));
  return Math.min(69,Math.max(-13,foot-3+rim*(16*detail+8*noise(x*.025,z*.019))));
}
function pine(k,x,y,z,h,seed){
  const r=rng(seed*0x7fffffff),tint=mix(0x17342f,0x566f44,seed);
  k.block([x,y+h*.183,z],[h*.073,h*.68,h*.073],0x473327,0,{layer:'vista'});
  for(let i=0;i<8;i++){
    const a=TAU*i/8+seed;
    const height=i<5?.47:.72,spread=(i<5?.153:.057)*h;
    const p=frame([x+spread*Math.sin(a),y+height*h,z+spread*Math.cos(a)],a);
    const w=h*(.19+r()*.153),v=h*(.24+r()*.15);
    const strip=[p(-w,-v,.046*h),p(w,-v,.046*h),p(w*.73,v,-h*.084),p(-w*.63,v,-h*.084)];
    k.mesh('leaves',strip,foliageUV(flora.acacia),mix(tint,0x8b9b5d,i<5?.028:r()*.183),
      [flora.acacia,1.04,0,.71],'vista');
  }
}

// Eroded ledges follow the waterline of the same triangulation as the
// island. Each stack widens under the sea and reaches into the seabed.
function outcrop(k,x,z,top,span,r){
  const n=5+Math.floor(r()*3),angle=TAU*r(),rings=[[],[],[]];
  const f=frame([x,top,z],angle),depth=top+13.22,tilt=span*(r()-.5)*.39;
  const tint=mix(0x39434c,0xac957b,r()*.74);
  const stone={layer:'vista',rough:.97,metal:.012};
  for(let j=0;j<n;j++){
    const a=TAU*(j+.47*r())/n,dx=span*(.84+.19*r())*Math.cos(a),dz=span*.684*Math.sin(a);
    rings[0].push(f(dx*1.17,-depth,dz*1.18));
    rings[1].push(f(dx,-depth*(.38+r()*.16),dz));
    rings[2].push(f(dx*.643+tilt,-span*(.071+.24*r()),dz*.69));
  }
  for(let j=0;j<n;j++){
    const a=(j+1)%n;
    for(let band=0;band<2;band++){
      const lo=rings[band],hi=rings[band+1];
      const shade=band?mix(tint,0x635154,r()*.37):0x334048;
      k.panel([lo[j],hi[j],hi[a],lo[a]],shade,stone);
    }
    k.panel([f(tilt,0,0),rings[2][a],rings[2][j]],mix(tint,0x9b9d71,r()*.34),stone);
  }
}

function tideLine(k,height){
  const r=rng(81465821);
  for(let z=-68;z<444;z+=3.15+r()*2.12){
    let x=-865;
    while(x>-1095&&height(x,z)<-4.26)x-=2.41;
    if(x<=-1095)continue;
    // The transfer station occupies the short sheltered reach.
    if(x>-924&&z>54&&z<277)continue;
    const cliff=.5+.5*Math.sin(.049*z+.97*Math.sin(z*.07));
    if(r()>.413+.62*cliff)continue;
    const span=3.21+cliff*6.31+r()*2.49;
    const y=height(x,z);
    outcrop(k,x,z,y+span*(.44+r()*.586),span,r);
    for(let j=0;j<2;j++){
      const offset=span*(.69+1.29*r());
      outcrop(k,x+offset,z+(r()-.5)*span*1.57,-4.7+r()*3.28,span*(.19+.358*r()),r);
    }
    if(y>-.71&&cliff>.6)pine(k,x-4.29,height(x-4.29,z),z,9.38+r()*4,r());
  }
}

export function coastRelief(k){
  // Separate strips share edge samples. A single 3 km bounding sphere would
  // send both ranges to all six sides of the vehicle's reflection probe.
  for(const sign of [-1,1])for(let j=0;j<5;j++){
    k.terrain({x:sign>0?1400:-2280,z:-1630+j*652,w:880,d:652,n:44,m:33,height:mainland,tint:0x526168});
  }
  const deck=k.terrain({x:-1350,z:-92,w:487,d:599,n:67,m:86,height:westernIsland,tint:0x506747});
  tideLine(k,deck);
  for(let i=0;i<24;i++){
    const z=i*15.5,x=-1006.6-41*Math.sin(z*.027),y=deck(x,z);
    if(y<8)continue;
    k.block([x,y+1,z],[.52,4.9,.52],0x334758,0,{layer:'vista'});
    k.block([x,y+3.41,z],[1.69,.83,.88],0xffc267,0,nightStrip(3.12,'vista'));
  }
  const r=rng(18965);
  for(let i=0;i<1200;i++){
    const x=-930-r()*308,z=-65+r()*493;
    const y=deck(x,z);
    if(y<5||Math.abs(x+1002+41*Math.sin(z*.027))<7.7||noise(x*.036,z*.023)<.034)continue;
    if(Math.hypot(x+1126,z-214)<23||Math.hypot(x+980,z-4)<22||Math.hypot(x+986,z-364)<22)continue;
    pine(k,x,y,z,7+r()*13,r());
  }
}
