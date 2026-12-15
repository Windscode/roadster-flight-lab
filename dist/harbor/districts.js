import {forumDetail} from './forum.js';
import {CITY_ROUTE_CORRIDOR} from '../city-plan.js';
import {buildArcade} from './architecture.js';
import {wayfinding} from './streets.js';
import {frame,TAU,halfPi,pose,nightStrip,stone,light,steel,rng} from './mesh-kit.js';

const frameBlue=0x203345,alloy=0x617283,accent=0xff5a30;
const amber=0xffc170,ice=0x65e8ec;
const darkIron={...steel,layer:'mass'},fine={...steel,layer:'detail'},rail={...steel,layer:'street'};
const cast={...stone,layer:'mass'};

function bridge(k,g,atlas) {
  const f=pose(g),entry=g.position[2]<-250;
  const signal=entry?accent:ice,key=entry?0:3;
  const [width,h,depth]=g.size,t=h/2;
  k.block(g.position,g.size,frameBlue,g.quaternion,darkIron);
  // The only rails with contact are the two longitudinal walks. Keep the
  // whole cross-span crown open and finish it as a service crossing.
  // The structural span enters the end buildings. Stop the deck paint
  // at each glazed hall to avoid writing over the interior on close approach.
  const visibleWidth=width-2;
  for(let i=0;i<20;i++){
    const x=i-9.5;
    k.block(f(x,t,0),[.982,.012,depth-.10],i%5?0x485864:alloy,0,steel);
    for(const s of [-1,1])k.block(f(x,t+.008,s*1.47),[.43,.012,.11],i%2?alloy:signal,0,rail);
  }
  for(const s of [-1,1]) {
    const yaw=s===1?0:Math.PI;
    const front=frame(f(0,-t,s*depth/2),yaw);
    const tile=!entry&&s<0?atlas.tiles.direction0:atlas.tiles['node'+key];
    k.sign(front(0,t,.019),5.56,h-.005,yaw,tile,{glow:1.24,layer:'structure'});
    // The folded label has distinct graphics above/below the real arris.
    k.mesh('print',[front(-2.78,-.012,-1.53),front(2.78,-.012,-1.53),
      front(2.78,-.012,0),front(-2.78,-.012,0)],atlas.tiles['under'+key].uv,0xffffff,[1.27,.42,.12,s===1?-1:-2],'structure');
    for(const dir of [-1,1]){
      k.block(front(dir*6.87,t-.116,0),[8.07,.05,.055],signal,yaw,light(2.12,'mass'));
      for(let i=0;i<4;i++){
        const x=dir*(3.08+i*.35);
        for(const a of [-1,1])k.beam(front(x-dir*.091,t+a*.131,.033),
          front(x+dir*.09,t,.033),.049,signal,light(2.54,'structure'));
      }
      for(let i=0;i<5;i++){
        const x=dir*(4.55+i*1.28);
        k.beam(front(x,t+.145,.012),front(x+dir*.51,t-.084,.012),.057,alloy,steel);
        k.beam(front(x+dir*.51,t-.084,.012),front(x+dir*1.22,t+.145,.012),.057,alloy,steel);
      }
      k.block(front(dir*5.5,0,-.97),[4.61,.039,.218],0xffdc99,yaw,light(2.73));
    }
    k.block(f(0,t+.005,s*1.89),[visibleWidth-.08,.036,.099],signal,0,nightStrip(1.87,'structure'));
    k.lamp(g.id+'-'+s,f(s*2,-.27,s*1.23),f(s*2,-5.1,s*6.3),0xffba78,498,1.1,'soffit');
  }
  k.shade(g.position,21.9,3.8,.61,5.5);
}

// The approach lamp bodies are physical. Their 14 cm shafts receive a
// narrow strip of route colour, with the full legend set into the road.
const approachLights=new Map([
  ['corridor-crosstown-link-lamp-1-6',amber],
  ['corridor-foundry-main-lamp-1-0',ice],
  ['corridor-canal-link-lamp-1-0',accent],
  ['corridor-crosstown-link-lamp-1-0',accent],
  ['corridor-foundry-main-lamp--1-6',ice],
  ['corridor-canal-link-lamp--1-6',amber]
]);
function approachLight(k,g){
  const f=pose(g),color=approachLights.get(g.id);
  for(let i=0;i<4;i++)k.block(f(0,-.74-i*.239,0),[.166,.185,.166],color,g.quaternion,light(2.13,'structure'));
  k.emit(f(0,-3.6,0),color,7,.48);
}
function exchange(k,g) {
  const f=pose(g),[w,h,d]=g.size,i=Number(g.id.split('-').at(-1));
  k.block(g.position,g.size,i%4?0x604943:0x384b5c,g.quaternion,darkIron);
  for(let j=0;j<=8;j++) {
    const z=(j-4)*5.92;
    k.block(f(0,-h/2-.014,z),[w+.014,.049,.205],frameBlue,g.quaternion,steel);
    if(j%2===0)k.block(f(0,-h/2-.037,z-.042),[w+.006,.027,.065],i<11?0xffae65:0x69dcee,g.quaternion,light(1.63,'structure'));
  }
  if(i%3===0){
    k.tube(f(.035,-.093,-d/2),f(.035,-.093,d/2),.093,i%2?0x963a26:alloy,steel);
  }
}
function slattedRail(k,g,wood=false) {
  const f=pose(g),[w,h,d]=g.size,horizontal=w>d,n=Math.ceil(Math.max(w,d)/2.76);
  const span=horizontal?w:d;
  for(let i=0;i<=n;i++) {
    const v=span*(i/n-.5);
    k.block(f(horizontal?v:0,0,horizontal?0:v),[.073,h,.073],frameBlue,g.quaternion,steel);
  }
  for(let j=0;j<3;j++) {
    const thick=j===2?.088:.042;
    k.block(f(0,(.43*j-.38)*h,0),horizontal?[span,thick,.069]:[.069,thick,span],wood?0xb6835a:alloy,g.quaternion,steel);
  }
}
function marketStair(k,x,z,d) {
  const face=x<-200?1:-1;
  const f=frame([x,.12,z]);
  for(const side of [-1,1]){
    // A contrasting nosing at each edge of the open stair replaces
    // handrails that used to extend a metre above every contact tread.
    for(let i=0;i<30;i++)k.block(f(side*.667,.18*(i+1)-.112,d*(i+.5)*.33),[.095,.027,.246],alloy,0,fine);
    k.beam(f(side*.79,.084,d*.73),f(side*.79,5.04,d*9.82),.155,frameBlue,rail);
    k.beam(f(side*.813,.12,d*.73),f(side*.813,5.076,d*9.82),.046,amber,nightStrip(1.93,'street'));
  }
  k.block(f(0,5.241,d*9.96),[1.53,.077,.168],alloy,0,rail);
  // Ventilated utility cabinet is flush with the triangular riser wall.
  const bay=(s,h,u,a,b,c,color,opts=rail)=>k.block(f(face*u,h,d*s),[c,b,a],color,0,opts);
  bay(7.58,1.28,.788,4.44,2.51,.043,frameBlue);
  for(let j=0;j<4;j++){
    const s=5.98+j*1.061;
    bay(s,1.27,.82,.99,2.19,.058,j<2?0x384e5d:0x203544);
    if(j<2){
      for(let n=0;n<11;n++)bay(s,.45+n*.15,.856,.86,.061,.032,alloy,fine);
    }else{
      bay(s,2.18,.851,.66,.051,.033,j===2?ice:amber,light(1.48,'street'));
      bay(s-.34,1.16,.862,.043,.37,.043,alloy,fine);
    }
  }
  bay(7.59,.23,.857,4.47,.067,.078,amber,nightStrip(1.53,'street'));
  for(let i=-3;i<=3;i++)k.block(f(.204*i,.012,-d*.38),[.127,.018,.56],0xd8a34b,0,fine);
}

function weaveHardware(k,atlas) {
  // Under the upper walkway the lens is recessed in its real soffit.
  // Elsewhere, anchor the optical housing to the continuous first storey.
  for(const [index,z] of [-384,-360,-336,-314,-295,-282,-248,-233,-214,-188,-166,-152,-114,-93,-58,-11].entries()){
    const s=index%2?1:-1,elevated=z>-320&&z<-172;
    const x=-200+s*(elevated?7.84:z< -140?9.946:10.446),y=elevated?5.096:6.74;
    const warm=index%3!==1;
    if(elevated){
      k.block([x,y,z],[1.13,.047,1.62],frameBlue,0,steel);
      k.block([x,y-.029,z],[.84,.034,1.31],warm?0xffdd9b:ice,0,light(3.7,'structure'));
    }else{
      k.block([x,y,z],[.13,.79,1.73],frameBlue,0,steel);
      for(let i=-1;i<=1;i++)k.block([x-s*.067,y+i*.184,z],[.046,.116,1.52],warm?0xffdd9b:ice,0,light(3.2,'structure'));
    }
    k.lamp('weave-lens-'+index,[x-s*.19,y-.13,z],[-200+s*1.7,.12,z+2.8],warm?0xffbd84:0x8ecdf8,765,1.1);
  }
  for(const s of [-1,1]){
    const x=-200+s*7.21;
    for(const [start,end] of [[-319,-286],[-286,-238],[-238,-173]]) {
      const a=frame([x,5.4,start]);
      k.block(a(0,-.23,(end-start)/2),[.11,.22,end-start],alloy,0,steel);
      for(let z=2.5;z<end-start;z+=6.4) {
        k.block(a(s*.62,0,z),[1.38,.044,.14],amber,0,nightStrip(2.18,'street'));
        for(let j=0;j<3;j++)k.block(a(-s*.06,-.216,z+j*.15),[.025,.153,.067],ice,0,light(1.86));
      }
    }
    // The station wraps the real inner rail. Keep both entrances and the
    // open slot in the exchange roof free of suspended components.
    for(const z of [-288.7,-237.2])wayfinding(k,atlas,x-s*.065,5.9,z,-s*halfPi,1,4.44,.934);
  }
  marketStair(k,-208,-332,1);marketStair(k,-192,-160,-1);
  wayfinding(k,atlas,-200,19.675,-236.04,Math.PI,2,5.37,.61);
  k.shade([-200,0,-262],18.4,47.6,.77,5);
  k.shade([-200,0,-225],32,21,.6,7.5);
}

function foundryHardware(k,atlas) {
  for(const [j,z] of [155,171,209,223,273,288,332,348,390,405,434,458].entries()){
    for(const s of [-1,1]){
      if(s<0&&z<305)continue;
      const f=frame([100+s*12,0,z]);
      k.block(f(-s*.029,7.1,0),[.124,.78,1.36],frameBlue,0,steel);
      k.block(f(-s*.091,7.1,0),[.039,.63,1.2],0xf6ba82,0,light(2.85));
      for(let i=-1;i<=1;i++)k.block(f(-s*.121,7.1,i*.33),[.045,.73,.052],alloy,0,steel);
      k.lamp('foundry-'+j+'-'+s,f(-s*.298,6.91,0),[100+s*3,.15,z+4.3],j%2?0xfbc18e:0x92dcff,1020,1.22);
    }
  }
  // Diagonals belong to the two 1.05 m high service rails. The supply
  // pipes follow the two vertical faces of the separate overhead trunk.
  for(const s of [-1,1]){
    const z=315+s*1.937;
    for(let i=0;i<8;i++) {
      const x=88.4+2.9*i;
      k.beam([x,9.08,z],[x+1.41,9.985,z],.102,accent,steel);
      k.beam([x+1.41,9.985,z],[x+2.82,9.08,z],.102,accent,steel);
    }
    for(let j=0;j<3;j++)k.tube([88,10.574+j*.226,315+s*.318],[112,10.574+j*.226,315+s*.318],.163,j===2?accent:alloy,steel);
    wayfinding(k,atlas,100,9.55,315+s*2.02,s===1?0:Math.PI,4,6.21,.976);
  }
  // The rail crosses the rear wall at 4.2 m. Leave the lettering below it.
  wayfinding(k,atlas,142.36,3.621,245.5,-halfPi,12,6.2,.91);
  for(const z of [243,246,249]) {
    k.block([136.78,4.592,z],[8.27,.058,.25],0xffd98c,0,light(3.76));
    k.lamp('service-'+z,[136.78,4.5,z],[132.4,.12,z],0xffc07c,238,1.02,'soffit');
  }
  const r=rng(10054);
  for(let j=0;j<10;j++){
    const z=241.33+j*.88;
    k.block([142.392,1.57,z],[.083,2.99,.83],j%3?0x374754:0xc55a31,0,rail);
    for(let i=0;i<6;i++)k.block([142.34,.414+i*.393,z],[.032,.027,.73],alloy,0,fine);
    k.block([142.321,2.71,z],[.035,.095,.71],r()>.5?ice:amber,0,light(2.14));
  }
}
function forum(k,atlas) {
  for(const s of [-1,1])for(const [a,b] of [[150,231],[249,313],[331,401]]){
    for(let z=a+7;z<b-4;z+=15){
      const x=400+s*16.58;
      k.block([x,15.692,z],[2.36,.043,.55],0xffedbc,0,light(3.76));
      k.lamp('forum-'+s+'-'+z,[x,15.54,z],[400+s*6,8.12,z+3.6],s<0?0xf6be7d:0x95daed,1120,1.18);
    }
    k.block([400+s*15.25,15.85,(a+b)/2],[.071,.298,b-a-4],ice,0,nightStrip(1.82));
  }
  for(const y of [8.525,19.391]) {
    const pts=[];
    for(let i=0;i<=48;i++){
      const angle=-halfPi+i*halfPi/24;
      pts.push([526+21*Math.cos(angle),y,365+21*Math.sin(angle)]);
    }
    k.polyline(pts,y>10?.07:.052,amber,nightStrip(2.8,'structure'));
  }
  for(let j=0;j<12;j++){
    const a=(j+.5)*TAU/24-halfPi;
    const p=[526+22*Math.cos(a),18.918,365+22*Math.sin(a)];
    k.block(p,[.52,.036,3.72],0xffdb91,halfPi-a,light(3.1,'structure'));
    k.lamp('court-'+j,[p[0],18.81,p[2]],[p[0]-2,8.58,p[2]],0xefcb91,574);
    const s=j<6?-1:1,x=526+(j%6)*4.88;
    k.sign([x,11.89,365+s*24.794],3.81,6.03,s<0?0:Math.PI,atlas.tiles['poster'+j%8],{glow:.77,layer:'structure'});
  }
  for(let z=344;z<390;z+=.85)k.block([552.656,14.5,z],[.17,11.67,.15],0x8d7557,0,rail);
}

export function buildDistricts(k,geometry,atlas) {
  for(const g of geometry) {
    if(g.id.startsWith('plan-forum-')||g.id.startsWith('continuity-forum-side-bench-'))forumDetail(k,g,atlas);
    if(k.parts.has(g.id))continue;
    const {id,position:p,size:d,quaternion:q,kind}=g;
    const f=pose(g);
    if(kind==='footbridge')bridge(k,g,atlas);
    else if(id.startsWith('plan-exchange-roof'))exchange(k,g);
    else if(kind==='plan-rail')slattedRail(k,g);
    else if(kind==='plan-step') {
      k.block(p,d,0x948f83,q,cast);
      k.block(f(0,d[1]/2+.013,0),[d[0]-.043,.023,.061],amber,q,nightStrip(1.21,'street'));
    }else if(id.startsWith('street-edge-')&&id.endsWith('-core'))buildArcade(k,g,atlas);
    else if(kind==='corridor-fixture') {
      k.block(p,d,frameBlue,q,steel);
      if(id.endsWith('-head'))k.block(f(0,-.083,0),[d[0]*.86,.054,d[2]*.86],0xe0f1ff,q,light(5.31));
      else if(id.includes('-lamp-')&&!id.endsWith('-arm')){
        k.block(f(0,-2.82,0),[.25,1.62,.25],alloy,q,rail);
        k.block(f(0,-2.33,0),[.28,.115,.28],ice,q,nightStrip(3.71));
        k.shade(p,.35,.35,.68,.84);
        if(approachLights.has(id))approachLight(k,g);
      }
    }else if(kind==='continuity-structure'||kind==='plan-structure'||kind==='plan-roof'){
      let c=id.includes('forum')?0xddcfb6:id.includes('foundry')?0xa64a2f:id.includes('weave')?alloy:frameBlue;
      if(id.includes('abutment')||id.includes('foot'))c=0x878488;
      k.block(p,d,c,q,id.includes('forum')?cast:darkIron);
      if(id.startsWith('plan-weave-upper-post')){
        const s=Math.sign(p[0]+200),color=p[2]%2?ice:amber;
        k.block(f(-s*.117,.12,0),[.049,3.94,.136],color,q,nightStrip(1.81,'street'));
        for(const dir of [-1,1]){
          const z=dir*.118;
          for(let i=0;i<4;i++)k.block(f(0,.41-i*.218,z),[.164,.142,.039],color,q,light(1.63,'street'));
        }
      }
      if(id.includes('column')||id.includes('post'))k.shade(p,d[0],d[2],.73,1.9);
      if(id.includes('pendant-backing')) {
        k.block(f(0,-.082,0),[.83,.055,.34],amber,q,light(3.91,'structure'));
        k.lamp(id,f(0,-.16,0),[p[0],.12,p[2]],0xffdba5,867);
      }
    }else continue;
    k.cover(g);
  }
  for(const a of CITY_ROUTE_CORRIDOR.lights)k.lamp(a.id,a.position,a.target,a.color,a.intensity,a.angle);
  weaveHardware(k,atlas);foundryHardware(k,atlas);forum(k,atlas);
}
export {slattedRail};
