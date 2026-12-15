import {frame,pose,TAU,halfPi,steel,nightStrip,rng,timber} from './mesh-kit.js';
import {stripe,wayfinding} from './streets.js';
import {band,stationRegion} from './inlay.js';
import {plantedBed,seedFor} from './understory.js';

const bronze=0xac7447,gold=0xd6ad68,stone=0x928878,smoke=0x586570;
const ink=0x243642,teal=0x415a63,lens=0xffc870,ice=0x8ff2df;
const metal={...steel,layer:'street'},fine={...steel,layer:'detail'};

function arcadeWalk(k,g){
  const {size:[w,h,d],position:p}=g,side=p[0]<400?1:-1;
  const f=frame([p[0],p[1]+h/2,p[2]]);
  const track=(x,width,c)=>stripe(k,f,side*x,0,width,d-.052,c,'structure');
  track(w/2-.197,.233,stone);
  track(w/2-.49,.079,bronze);
  track(.875,.51,ink);
  track(.487,.052,bronze);
  track(-2.78,.27,teal);
  track(-2.52,.091,bronze);
  const n=Math.round(d/5.1);
  for(let j=0;j<n;j++){
    const z=d*((j+.5)/n-.5),pitch=d/n;
    stripe(k,f,.875*side,z,.374,pitch-.11,stone,'street',0,.018);
    stripe(k,f,-1.018*side,z-pitch*.46,2.903,.066,bronze,'street');
    for(const s of [-1,1])stripe(k,f,.875*side,z+s*pitch*.33,.071,.818,lens,'street',1.15,.027);
    stripe(k,f,-2.78*side,z,.073,1.63,j%2?ice:gold,'street',1.04,.019);
    for(let i=-3;i<=3;i++)stripe(k,f,.875*side,z+i*.239,.286,.098,ink,'detail',0,.023);
  }
  const sx=p[0]+side*3.5;
  for(const z of [181,198,254,282,307,339,366,378]){
    if(Math.abs(z-p[2])>d*.5)continue;
    const at=[sx,p[1]+h/2,z],r=rng(seedFor(at)),span=4.28+1.614*r();
    plantedBed(k,at,1.394,span,r);
    for(const s of [-1,1]){
      stripe(k,frame(at),0,s*(span/2+.22),1.416,.219,ink);
      stripe(k,frame(at),0,s*(span/2+.22),1.226,.053,lens,'street',1.72,.021);
    }
  }
}

// Capital and foot support the full height of each shaft. The arcade cap
// overlaps the edge of the canopy across the four-centimetre reveal.
function column(k,g){
  const {size:[w,h,d],quaternion:q}=g,f=pose(g),t=h*.5;
  const wide=g.id.includes('fan-');
  for(const s of [-1,1]){
    k.block(f(0,s*(t-.116),0),[w+.185,.352,d+.185],ink,q,steel);
    k.block(f(0,s*(t-.391),0),[w+.118,.152,d+.118],bronze,q,metal);
    k.block(f(0,s*(t-.465),0),[w+.134,.043,d+.134],wide?lens:ice,q,nightStrip(1.84,'street'));
    k.block(f(0,0,d*s*.5),[w*.42,h-1,.028],teal,q,metal);
    k.block(f(0,-.118,d*s*.547),[w*.129,h-1.33,.034],bronze,q,fine);
    k.block(f(w*s*.5,0,0),[.061,h-1.083,d*.616],bronze,q,metal);
    k.block(f((w*.5+.029)*s,.177,0),[.03,h-1.543,d*.238],ink,q,metal);
    k.block(f((w*.5+.049)*s,t-1.21,0),[.017,1.05,.063],lens,q,nightStrip(2.3,'street'));
  }
}

function star(k,g){
  const p=[526,g.position[1]+g.size[1]*.5,365];
  const ring=(r,w,color,n=56)=>band(k,p,r,r+w,color,0,TAU,n,'structure');
  ring(2.85,.172,bronze);ring(5.86,.112,gold);ring(12.16,.128,ink);
  ring(12.52,.184,bronze);ring(16.77,.122,gold);ring(17.02,.093,teal);
  // Gold and slate facets form an eight-point wind rose. They sit
  // millimetres above the stone bands and do not represent a helipad.
  const point=(a,r)=>[p[0]+r*Math.cos(a),p[1]+.02,p[2]+r*Math.sin(a)];
  for(let j=0;j<8;j++){
    const a=j*TAU/8,h=j%2?6.92:11.17;
    const centre=point(a,0),tip=point(a,h);
    const opts={layer:'structure',material:'marking'};
    k.panel([centre,point(a+Math.PI/8,2.13),tip],j%2?teal:bronze,opts);
    k.panel([centre,tip,point(a-Math.PI/8,2.13)],j%2?smoke:ink,opts);
  }
  const azimuth=TAU/24;
  for(let j=0;j<24;j++){
    const a=(j-6)*azimuth,b=a+azimuth,c=j%2?ink:teal;
    band(k,p,15.56,16.31,c,a+.008,b-.008,6,'structure');
    band(k,p,16.36,16.57,j%4?bronze:gold,a+.008,b-.008,6);
    band(k,p,15.08,15.41,j%2?ice:lens,a+.034,b-.034,6,'street',.81);
    for(let i=0;i<3;i++){
      const start=a+.012+i*.086;
      band(k,p,i?14.18:13.15,14.86,smoke,start,start+.012,1);
    }
    if(j<12){
      band(k,p,17.45,20.54,stone,a+.013,b-.013,8,'structure');
      band(k,p,17.47,20.52,teal,a-.011,a+.011,1,'structure');
      band(k,[p[0],p[1]+.009,p[2]],18.46,18.57,bronze,a+.016,b-.016,6);
    }
  }
  const f=frame(p);
  for(const s of [-1,1]){
    stripe(k,f,-19.16,s*3.16,3.65,.083,bronze,'structure');
    stripe(k,f,-19.16,s*3.41,3.65,.141,ink,'structure');
    for(let j=0;j<8;j++)stripe(k,f,-20.83+j*.488,s*2.781,.153,.412,stone);
  }
}

function approachStep(k,g){
  const [w,h,d]=g.size,t=h*.5,f=pose(g);
  stripe(k,f,-w/2+.105,0,.109,d-.064,ink,'structure',0,t+.009);
  stripe(k,f,-w/2+.213,0,.056,d-.064,bronze,'structure',0,t+.009);
  for(let j=0;j<13;j++){
    const a=j-6;
    stripe(k,f,-w/2+.105,a*3.69,.056,1.51,a%3?lens:ice,'street',1.19,t+.015);
  }
}

function bench(k,g){
  const {size:[w,h,d],quaternion:q}=g,f=pose(g),rise=g.position[1]-h*.5-8;
  k.block(f(0,-(h+rise)/2,0),[w-.13,rise,d-.09],ink,q,metal);
  for(let j=0;j<5;j++)k.block(f(0,h*.5+.009,(j-2)*d*.192),[w-.027,.037,d*.181],0xa47555,q,{...timber,layer:'street'});
  for(const s of [-1,1]){
    k.block(f(w*s*.44,.011,0),[.115,h+.063,d+.038],bronze,q,metal);
    k.block(f(0,-h*.27,d*.51*s),[w-.12,.033,.033],lens,q,nightStrip(1.31,'street'));
  }
}

// The four panels align with the gaps between five radial columns as
// viewed from the approach. Keep each language in one piece.
function interiorSign(k,g,atlas){
  const f=frame(g.position,-halfPi),front=g.size[0]/2,tile=atlas.tiles.node5.uv;
  for(const x of [-9.41,-3.07,3.07,9.41]){
    k.block(f(x,-.146,front+.037),[5.798,3.824,.09],ink,-halfPi,steel);
    for(const s of [-1,1])k.block(f(x,-.148+s*1.88,front+.079),[5.76,.081,.051],bronze,-halfPi,metal);
  }
  const sign=(x,w,h,t)=>k.sign(f(x,-.146,front+.099),w,h,-halfPi,t,{glow:1.14,layer:'structure'});
  sign(-9.41,3.38,3.46,stationRegion(tile,6,6,119,122));
  sign(-2.96,4.77,1.79,stationRegion(tile,132,10,386,76));
  sign(3.28,4.36,1.41,stationRegion(tile,136,76,309,118));
  const point=(a,r)=>f(9.41+r*Math.cos(a),-.15+r*Math.sin(a),front+.102);
  for(let j=0;j<8;j++){
    const a=j*TAU/8,tip=point(a,j%2?.986:1.647),center=point(a,0);
    k.panel([center,tip,point(a+Math.PI/8,.397)],j%2?ice:lens,{layer:'structure',glow:.88});
    k.panel([center,point(a-Math.PI/8,.397),tip],j%2?teal:bronze,{layer:'structure',glow:.67});
  }
}

function screen(k,g,atlas){
  const {size:[w,h,d],position:p}=g,back=g.id.includes('back-screen');
  const angle=back?halfPi:p[2]>365?0:Math.PI;
  const f=frame(p,angle),t=h/2,reach=back?d:w,offset=(back?w:d)*.5;
  const plate=(x,y,r,width,height,depth,col,opts=metal)=>
    k.block(f(x,y,offset+r),[width,height,depth],col,angle,opts);
  plate(0,0,.016,reach-.09,h-.06,.047,smoke,steel);
  plate(0,-t+.481,.048,reach-.12,.694,.049,ink,steel);
  plate(0,t-.178,.044,reach-.11,.249,.049,bronze);
  const count=back?22:13,step=reach/count;
  for(let i=0;i<count;i++){
    const x=step*(i+.5)-reach*.5;
    plate(x,.318,.052,step-.097,h-1.341,.044,i%2?ink:teal,steel);
    const direction=i%2?1:-1;
    k.beam(f(x-step*.46,.29+direction*(t-.84),offset+.096),
      f(x+step*.46,.29-direction*(t-.84),offset+.096),.071,bronze,metal);
    plate(x,-t+.531,.083,step*.572,.059,.034,i%2?ice:lens,nightStrip(1.41,'street'));
  }
  const x=f(0,.575,offset+.137);
  wayfinding(k,atlas,...x,angle,5,back?17.24:11.34,back?2.71:1.81);
  if(back){
    interiorSign(k,g,atlas);
    const front=frame(p,-angle);
    for(const y of [-4.08,3.78]){
      k.block(front(0,y,.414),[46.61,1.207,.042],teal,-angle,steel);
      k.block(front(0,y,.449),[46.61,.069,.03],bronze,-angle,metal);
    }
  }
}

export function forumDetail(k,g,atlas){
  const id=g.id;
  if(id.startsWith('plan-forum-walk-'))arcadeWalk(k,g);
  else if(id.includes('-column-'))column(k,g);
  else if(id.endsWith('-dais'))star(k,g);
  else if(id.includes('court-step-'))approachStep(k,g);
  else if(id.includes('side-bench-'))bench(k,g);
  else if(id.includes('screen'))screen(k,g,atlas);
}
