import {CITY,CITY_BUILDINGS} from '../city-data.js';
import {deckPaint} from './road-wear.js';
import {footwayLayout} from './footways.js';
import {CITY_STREETS} from '../city-plan.js';
import {LANDMARK_RESERVATIONS} from '../city-landmarks.js';
import {frame,halfPi,light,nightStrip,paint,pose,steel,stone,deck,TAU} from './mesh-kit.js';

const dark=0x1c2831,alloy=0x677889,asphalt=0x47454a;
const chalk=0xe1dccd,amber=0xfcbc56,orange=0xff6837,cyan=0x56e0df;
const bed={layer:'mass',...stone};
const roadbed={material:'asphalt',layer:'mass'};
const finish={material:'marking',layer:'street'};
const detail={layer:'detail',...steel};

function surface(k,f,w,d,y,color,opts) {
  k.panel([f(-w/2,y,d/2),f(w/2,y,d/2),f(w/2,y,-d/2),f(-w/2,y,-d/2)],color,opts);
}
function stripe(k,f,x,z,width,length,color=chalk,layer='street',glow=0,height=.012) {
  const texture=!glow&&layer==='structure'&&width<=.16&&length>=1.8?2:0;
  surface(k,(u,v,w)=>f(u+x,v,w+z),width,length,height,color,{...finish,layer,glow,texture});
}
function arrow(k,f,x,z,dir=1,color=chalk) {
  const p=(u,v)=>f(x+u,.016,z+v*dir);
  const pts=[[-.13,-1.78],[.13,-1.78],[.13,.51],[.79,.11],[0,1.84],[-.79,.11],[-.13,.51]];
  const order=dir===1?[0,6,2,1]:[0,1,2,6];
  k.panel(order.map(i=>p(...pts[i])),color,finish);
  k.panel((dir===1?[3,5,4]:[3,4,5]).map(i=>p(...pts[i])),color,finish);
}
function crossing(k,f,width,z,direction=1) {
  const count=Math.round((width-1.2)/.87);
  for(let i=0;i<count;i++)stripe(k,f,(i-(count-1)*.5)*.87,z,.39,2.8);
  stripe(k,f,-width*.229*direction,z-direction*2.35,width*.436,.32);
}
// Pressed metal shell over a bonded foot. All dimensions below are mm.
// Only the paired prisms glow. The upper louvers can drop out before the shell.
function roadStud(k,x,z,tint){
  const pt=(u,v,w)=>[x+.001*u,.001*v,z+.001*w];
  const cast={...steel,layer:'street'};
  const rubber={rough:.91,metal:0,layer:'street'};
  const ring=(u,y,w,bevel)=>[
    pt(-u+bevel,y,w),pt(u-bevel,y,w),pt(u,y,w-bevel),pt(u,y,-w+bevel),
    pt(u-bevel,y,-w),pt(-u+bevel,y,-w),pt(-u,y,-w+bevel),pt(-u,y,w-bevel)
  ];
  const base=ring(60,0,75,14),rim=ring(57,5,72,13),lid=ring(46,24,43,8);
  for(let i=0;i<8;i++){
    const j=(i+1)%8;
    k.panel([base[i],base[j],rim[j],rim[i]],0x141a22,rubber);
    k.panel([rim[i],rim[j],lid[j],lid[i]],i%2?0xbcc9cd:0x8094a0,cast);
  }
  k.panel([lid[0],lid[1],lid[4],lid[5]],0x77828b,cast);
  for(const s of [-1,1]){
    const t=s===1?1:5;
    k.panel([lid[t],lid[t+1],lid[t+2],lid[(t+3)%8]],0x8c9da2,cast);
    const cut=(u,v)=>pt(s*u,5+19*v,s*(72-29*v));
    const face=(u,w,b,h,lift,color,style)=>{
      const p=(a,t)=>{const [px,py,pz]=cut(a,t);return [px,py+.001*lift,pz+.001*s*lift];};
      k.panel([p(u,b),p(w,b),p(w,h),p(u,h)],color,style);
    };
    face(-37,37,.06,.96,.48,0x101724,rubber);
    for(const a of [-34,2]){
      face(a,a+32,.15,.86,1,tint,{...cast,glow:2.12,metal:.08,rough:.18});
      face(a+1,a+31,.73,.88,1.42,0xffe3be,{...detail,glow:.78});
      for(let j=1;j<=4;j++)face(a+6.4*j-.35,a+6.4*j+.35,.19,.69,1.38,0x633f33,detail);
    }
  }
  for(let j=-2;j<=2;j++){
    const u=(2-Math.abs(j))*3+29,v=j*13;
    k.panel([pt(-u,24,v+4),pt(u,24,v+4),pt(u-1,26,v),pt(1-u,26,v)],0x9ca4aa,detail);
    k.panel([pt(1-u,26,v),pt(u-1,26,v),pt(u,24,v-4),pt(-u,24,v-4)],0x425264,detail);
    for(const s of [-1,1]){
      const a=s*u;
      k.panel([pt(a,24,v+4*s),pt(a,24,v-4*s),pt(a-s,26,v)],0x64717b,detail);
    }
  }
}
// A flush cover uses one stamped sheet in the road-paint batch. The UVs
// run from -1 to 1 in its own frame, including on an oblique road.
function accessCover(k,f,x,z) {
  const uv=Array.from({length:24},(_,j)=>[Math.sin(j*TAU/24),Math.cos(j*TAU/24)]);
  const ring=uv.map(([a,b])=>f(x+a*.345,.006,z+b*.345));
  k.mesh('marking',ring,uv,0x66757e,[0,.49,.59,-1],'detail');
}
function wayfinding(k,atlas,x,y,z,yaw,key,w=7,h=1.4) {
  const f=frame([x,y,z],yaw);
  k.block(f(0,0,-.021),[w+.10,h+.044,.053],dark,yaw,steel);
  k.sign(f(0,0,.01),w,h,yaw,atlas.tiles['node'+key],{glow:1.14,layer:'structure'});
}
// These insets share the printed atlas with the overhead boards. Their
// long axis points back towards the approaching driver. Aspect is corrected
// for a low eye on the road, including the eight percent approach to Forum.
function inset(k,tile,center,yaw,width,length,grade=0) {
  const f=frame(center,yaw),w=width/2,d=length/2;
  const at=(x,z)=>f(x,.023-grade*z,z);
  k.mesh('print',[at(-w,d),at(w,d),at(w,-d),at(-w,-d)],tile.uv,0xffffff,[.74,.84,.11,0],'structure');
}
function approaches(k,atlas){
  // Use the inbound lane. The reverse trip on Central Avenue uses the
  // outer lane, leaving the 10 m learning course and its live cues free.
  for(const [id,x,z,yaw,offset,w] of [
    [1,55,-132.5,-halfPi,2.14,3.49],
    [2,100,-361,0,2.14,3.49],
    [3,-159,-400,halfPi,2.64,4.13],
    [4,-161,-132.5,halfPi,6.33,3.31],
    [5,100,-174,Math.PI,2.14,3.49],
    [6,50,-400,-halfPi,2.64,4.13]
  ]){
    inset(k,atlas.tiles['direction'+id],frame([x,0,z],yaw)(offset,0,0),yaw,w,7.4);
  }
}
function distanceToRoad(x,z,a,b) {
  const dx=b[0]-a[0],dz=b[2]-a[2];
  const t=Math.min(1,Math.max(0,((x-a[0])*dx+(z-a[2])*dz)/(dx*dx+dz*dz)));
  return Math.hypot(x-a[0]-dx*t,z-a[2]-dz*t);
}
function occupiesRoad([x,y,z],except) {
  return CITY_STREETS.some(r=>r!==except&&r.points[0][1]===y&&r.points.slice(1).some((b,i)=>{
    if(r.id==='forum-west-link'&&i===2&&except?.id==='forum-cross-322')return false;
    return distanceToRoad(x,z,r.points[i],b)<r.width/2+2.1;
  }));
}
const crossings=[
  [-200,-385,10,0,-1],[-200,-147,10,0,1],[-200,-118,10,0,-1],
  [-190,-132.5,18,halfPi,-1],[-210,-132.5,18,halfPi,1],
  [86,-132.5,18,halfPi,1],[114,-132.5,18,halfPi,-1],
  [100,-147,18,0,1],[100,-118,18,0,-1],
  [100,-384,18,0,-1],[85,-400,22,halfPi,1],
  [-215,-400,22,halfPi,1],[-185,-400,22,halfPi,-1],
  [-430,-417,22,0,1],[400,227,22,0,1,8],[400,253,22,0,-1,8],
  [400,309,22,0,1,8],[400,335,22,0,-1,8],[400,397,22,0,1,8]
];
function atCrossing([x,y,z],halfLength=4) {
  return crossings.some(([cx,cz,width,yaw,dir,level=0])=>{
    const across=yaw===0?x-cx:z-cz;
    const along=yaw===0?z-cz:x-cx;
    return y===level&&Math.abs(across)<width*.5+.21&&Math.abs(along)<halfLength;
  });
}
function plannedMarkings(k) {
  for(const r of CITY_STREETS) {
    if(r.id==='forum-west-link')continue;
    const h=r.width/2;
    for(let i=1;i<r.points.length;i++) {
      const a=r.points[i-1],b=r.points[i],dx=b[0]-a[0],dz=b[2]-a[2],l=Math.hypot(dx,dz);
      if(l<=8)continue;
      const yaw=Math.atan2(dx,dz),f=frame(a,yaw);
      for(let s=5;s<l-3;s+=8) {
        if(occupiesRoad(f(0,0,s),r))continue;
        const zebra=atCrossing(f(0,0,s));
        if(h>=5&&!zebra) {
          stripe(k,f,0,s,.136,h>8?4.45:3.4,h>8?chalk:amber,'structure');
          if(h>=9)for(const side of [-1,1])stripe(k,f,h*.48*side,s,.105,2.36,chalk,'structure');
        }
        for(const side of [-1,1]){
          if(occupiesRoad(f(side*h,0,s),r))continue;
          const u=side*(h-.26);
          stripe(k,f,u,s,.105,7.98,chalk,'structure');
          stripe(k,f,u-side*.20,s,.06,2.37,amber,'street');
          // Recessed guide lenses at the edge of wider feeder streets. Their
          // spill is baked into the shared field, including beyond lamp LOD.
          if(!zebra&&h>=8&&s%24===13){
            const colour=side<0?0x84ddff:0xffc984;
            stripe(k,f,u,s,.236,1.06,colour,'mass',2.4,.017);
            k.emit(f(u,.04,s),colour,7.22,1.13);
          }
          if(s%24===5){
            const pos=side*(h-.11);
            surface(k,(u,v,w)=>f(u+pos,v,w+s),.17,.75,.006,alloy,{...finish,texture:1});
          }
          // Short bay marks fit inside a wide shoulder. Never cross
          // the edge paint or imply parking on the two-lane market road.
          if(!zebra&&h>=8&&s%40===5) {
            const x=side*(h-1);
            stripe(k,f,x,s,.68,.10,amber);
            stripe(k,f,x,s+2.87,.68,.10,amber);
          }
          if(!zebra&&s%48===13&&h>7)arrow(k,f,-side*(h*.72),s,side);
        }
        if(!zebra&&s%56===13&&h>=5)accessCover(k,f,1.96,s+1.42);
      }
    }
  }
  for(const [x,z,width,yaw,sense,y=0] of crossings)crossing(k,frame([x,y,z],yaw),width,0,sense);
  for(const z of [-371,-308,-242,-193,-161,-70]){
    const f=frame([-200,0,z]);
    arrow(k,f,-2.1,0,1);arrow(k,f,2.1,4.6,-1);
  }
  // Recessed metal cat's-eyes lie just inside the kerb.
  for(let z=-379;z<24;z+=6)if(Math.abs(z+132.5)>14)for(const s of [-1,1]){
    roadStud(k,-200+s*4.52,z,z<-140?0xf8922a:cyan);
  }
  // Service apron markings retain the original eight-metre connector mouth.
  const bay=frame([125,.002,245.5],halfPi);
  for(const x of [-4.46,4.46])stripe(k,bay,x,0,.167,21.8,amber);
  for(let i=0;i<10;i++)stripe(k,bay,-4+i*.88,-8,.36,1.29,amber);
}

function backdropMarkings(k) {
  const excluded=([x,_,z])=>{
    if(Math.abs(x)<99&&Math.abs(z)<99)return true;
    if(x>-319&&x<-91&&z>-417&&z<43)return true;
    if(x>270&&x<572&&z>139&&z<434)return true;
    if(x>45&&x<173&&z>132&&z<490)return true;
    if(LANDMARK_RESERVATIONS.some(r=>x>r.minX-2&&x<r.maxX+2&&z>r.minZ-2&&z<r.maxZ+2))return true;
    return occupiesRoad([x,0,z])||CITY_BUILDINGS.some(b=>Math.abs(x-b.x)<b.w/2+4&&Math.abs(z-b.z)<b.d/2+4);
  };
  for(const yaw of [0,halfPi])for(let x=-600;x<=600;x+=100){
    const f=frame(yaw?[0,0,x]:[x,0,0],yaw);
    for(let z=-550;z<=550;z+=100){
      for(let j=-3;j<=3;j++){
        const along=z+j*9;
        if(excluded(f(0,0,along)))continue;
        stripe(k,f,0,along,.12,4.8,chalk,'structure');
        for(const s of [-1,1]){
          if(excluded(f(s*11,0,along)))continue;
          stripe(k,f,s*10.6,along,.1,8.97,chalk,'structure');
          if(Math.abs(j)===3)stripe(k,f,s*5.4,along,9.65,.19,amber);
          if(j===-2||j===2){
            const colour=s<0?0x9cd7ed:0xffce91;
            stripe(k,f,s*10.6,along,.27,1.17,colour,'mass',1.97,.016);
            k.emit(f(s*10.6,0,along),colour,9.45,.88);
          }
          if(j===0)arrow(k,f,s*5.6,along,-s);
        }
      }
    }
  }
  for(const b of CITY_BUILDINGS.filter(b=>b.id.startsWith('block-'))){
    const f=frame([b.x,0,b.z]);
    // Flush maintenance aprons. Their optical finish stays at street height.
    for(const s of [-1,1]){
      const x=(b.w+8.56)*.5*s;
      for(let j=-3;j<=3;j++)stripe(k,f,x,j*4.7,3.1,.088,chalk);
      stripe(k,f,x+1.55*s,0,.082,28.2,chalk);
    }
  }
}
const guideBays=span=>Math.ceil(span/3.7);
const guideBlue=0x81dfff,guideGold=0xffbd6d;

// The independent Skyway is absent from the district road plan. Resolve the
// lighting corridor from the same three slab faces used to draw its ramps.
export function skywayLanes(geometry) {
  return geometry.filter(g=>g.kind==='skyway').map(g=>{
    const f=pose(g),[width,h,d]=g.size;
    return {id:g.id,width,points:[f(0,h/2,-d/2),f(0,h/2,d/2)]};
  });
}
function soffitLights(k,g,f,t,count,spacing){
  // Recessed between the transverse joints in the slab. Only the underside
  // gets ground-level spill. The deck-edge lenses use their own local UVs.
  const white=0xffdfa9;
  for(let j=2;j<count;j+=3){
    const z=(j-count/2)*spacing;
    for(const s of [-1,1]){
      const primary=s===(j%2?1:-1);
      const x=s*3.16,p=f(x,-t-.036,z),target=f(s*(primary ? .41 : 2.65),0,z);
      target[1]=.06;
      k.block(f(x,-t-.006,z),[.47,.028,2.54],dark,g.quaternion,steel);
      k.block(f(x,-t-.019,z),[.24,.021,2.34],white,g.quaternion,light(2.76,'structure'));
      // Opposite bays alternate the shadowed source. The companion carries
      // soft bounce without allocating a second overlapping cone.
      if(primary){
        k.lamp(g.id+'-soffit-'+j+'-'+s,p,target,white,446,.55,'viaduct');
      }else k.emit(target,white,10.24,.73);
    }
  }
}
function elevated(k,g) {
  const f=pose(g),[w,h,d]=g.size;
  const t=h/2;
  // The physical girder is continuous. The underside must be readable
  // everywhere, even between ribs or over the first metres of a ramp.
  k.block(f(0,-.002,0),[w,h-.004,d],0x79828b,g.quaternion,bed);
  // The top surface is indexed in transverse fractions and guide bays.
  // Length, pitch and signed width keep the throw aligned on curved ramps.
  const bays=guideBays(d),count=Math.max(1,Math.round(d/8.9)),spacing=d/count;
  k.mesh('asphalt',[f(-w/2,t,d/2),f(w/2,t,d/2),f(w/2,t,-d/2),f(-w/2,t,-d/2)],
    [[-1,bays],[1,bays],[1,0],[-1,0]],asphalt,[count,bays,d/bays,-w],'mass');
  for(const side of [-1,1]) {
    stripe(k,f,side*(w/2-deckPaint.edgeInset),0,.13,d-.05,amber,'mass',0,t+.009);
    if(w>deckPaint.fourLaneWidth)stripe(k,f,side*deckPaint.divider,0,.10,d-.05,chalk,'structure',0,t+.011);
    k.block(f(side*(w/2-.27),-.102,0),[.46,h-.222,d],dark,g.quaternion,{layer:'mass',...steel});
    k.block(f(side*(w/2-.03),-.14,0),[.08,.095,d],side===-1?cyan:orange,g.quaternion,nightStrip(2.2,'mass'));
  }
  for(let j=0;j<count;j++) {
    const z=-d/2+spacing*(j+.5);
    stripe(k,f,0,z,.14,spacing*.49,chalk,'structure',0,t+.013);
    if(f(0,0,z)[1]>3.9){
      k.block(f(0,-t+.121,z),[w-.1,.26,.48],0x465060,g.quaternion,steel);
      for(const side of [-1,1])k.block(f(side*(w*.40),-t+.126,z),[.44,.272,spacing],0x434d57,g.quaternion,steel);
    }
  }
  if(g.id==='skyway-deck')soffitLights(k,g,f,t,count,spacing);
  if(g.id==='cross-city-1') {
    for(let x=-312;x<323;x+=28) {
      for(const side of [-1,1]){
        const p=[x,19.414,-225+side*9.48],target=[x+4,.12,-225+side*6];
        k.block(p,[2.6,.15,.42],0xfed4a2,0,light(3.2));
        k.emit(target,0xffffae,11,.53);
      }
    }
  }
}
function roadsideBarrier(k,g) {
  const f=pose(g),[w,h,d]=g.size,turn=w>d,span=Math.max(w,d),thickness=Math.min(w,d);
  const at=(u,v,y)=>turn?f(u,y,v):f(v,y,u);
  const piece=(u,y,len,height,depth,c,opts,offset=0)=>
    k.block(at(u,offset,y),turn?[len,height,depth]:[depth,height,len],c,g.quaternion,opts);
  // Plinth, setback, coping and handrail stay within the collider envelope.
  const base=-h*.5,toe=base+.109,ledge=h*.5-.196,web=ledge-.042-toe;
  piece(0,base+.0545,span,.109,thickness,0x354454,bed);
  piece(0,toe+web/2,span,web,thickness*.84,0x74838b,bed);
  piece(0,ledge-.021,span,.042,thickness*.96,0x45535f,{...steel,layer:'mass'});
  piece(0,h/2-.048,span,.096,thickness*.8,0xb1b9b8,{...steel,layer:'mass'});
  const count=guideBays(span);
  const inward=g.id.endsWith('--1')||/^terrace-parapet-(west|south)/.test(g.id)?1:-1;
  const lens=inward>0?guideBlue:guideGold;
  for(let j=0;j<count;j++) {
    const u=(j+.5)*span/count-span*.5,y=h/2-.146;
    if(j%3!==0)piece(u,y,.155,.133,thickness*.59,dark,steel);
    else {
      piece(u,y,.52,.137,thickness*.89,0x273649,steel);
      for(const side of [-1,1]){
        piece(u+side*.104,y,.184,.063,.014,lens,nightStrip(3.67),inward*(thickness*.445+.006));
      }
    }
  }
}
function terraceApproach(k,atlas) {
  // Grade follows the top centre line of terrace-west-0.
  inset(k,atlas.tiles.direction7,[260,6.4,303.62],-halfPi,5.46,8.84,.08);
  const line=(a,b,c=cyan,w=.22)=>{
    const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz);
    const projection=frame([(a[0]+b[0])*.5,8,(a[2]+b[2])*.5],Math.atan2(dx,dz));
    stripe(k,projection,0,0,w,length+.08,c,'structure',1.45,.023);
  };
  const arrowhead=(x,z,a)=>{
    const at=frame([x,8,z],a);
    for(const side of [-1,1])line(at(0,0,.73),at(side*1.24,0,-.57),cyan,.32);
  };
  for(const x of [282.7,288.7])arrowhead(x,300,halfPi);
  for(let i=1;i<4;i++){
    const a=halfPi*i/3;
    arrowhead(291+9*Math.sin(a),309-9*Math.cos(a),halfPi-a);
    arrowhead(309-9*Math.cos(a),313+9*Math.sin(a),a);
  }
  for(const x of [316,324,332])arrowhead(x,324.7,halfPi);
  for(const s of [-1,1]){
    line([280,8,300+s*7.53],[294,8,300+s*7.53],s<0?amber:chalk,.13);
    for(let j=0;j<4;j++)stripe(k,frame([281,8,300]),1.2*j,6.37*s,.4,1.56,amber,'street');
    for(let j=0;j<5;j++){
      const x=261+j*3.35;
      k.block([x,(x-180)*.08+.43,300+s*7.56],[1.91,.18,.07],s<0?amber:cyan,[0,0,.08],nightStrip(3.14));
    }
  }
}
function testCourse(k,atlas) {
  const f=frame([0,0,0]);
  for(const dir of [-1,1]){
    for(const x of [8.4,8.75])stripe(k,f,dir*x,-4,.12,164,chalk,'structure');
    stripe(k,f,dir*8.15,-4,.08,164,orange,'structure');
    for(let j=-78;j<80;j+=6) {
      stripe(k,f,dir*6.52,j,2.25,.34,chalk);
      stripe(k,f,dir*8.96,j,.21,.71,cyan,'mass',3.36);
      k.emit(f(dir*8.96,.02,j),cyan,4.18,.72);
    }
  }
  for(const z of [-62,-31,0,31,62]){
    stripe(k,f,0,z,.2,5.25,chalk,'structure');
    for(const dir of [-1,1])arrow(k,f,dir*3.46,z,-dir);
  }
  for(const x of [-36,36]) {
    const pad=frame([x,0,-39]);
    for(const [radius,color,width] of [[15.5,chalk,.19],[14.4,orange,.64],[11.3,chalk,.22]])for(let j=0;j<72;j++) {
      const point=(i,s)=>pad((radius+s)*Math.cos(TAU*i/72),.023,(radius+s)*Math.sin(TAU*i/72));
      k.panel([point(j,0),point(j+1,0),point(j+1,width),point(j,width)],color,{...finish,layer:'mass'});
    }
    for(let j=0;j<16;j++){
      const a=TAU*j/16,p=pad(Math.cos(a)*13.68,0,Math.sin(a)*13.68);
      const lamp=j%4?cyan:orange;
      stripe(k,frame(p,-a),0,0,.28,j%4?.66:1.09,lamp,'mass',3.38);
      k.emit(p,lamp,5.66,.91);
    }
    for(const u of [-3.6,3.6])stripe(k,pad,u,0,1.2,12,chalk,'mass');
    stripe(k,pad,0,0,7.3,1.15,chalk,'mass');
    for(const yaw of [0,halfPi,Math.PI,-halfPi]){
      const edge=frame([x,0,-39],yaw);
      for(let j=-3;j<=3;j++)stripe(k,edge,j*1.1,-16.7,.65,1.85,amber);
    }
  }
  wayfinding(k,atlas,36,8.25,3.964,Math.PI,9,4.93,.456);
  wayfinding(k,atlas,-36,18.2,19.964,Math.PI,22,3.97,.36);
  for(const dir of [-1,1])for(let j=0;j<9;j++){
    const x=-36+dir*4.43,y=1.25+j*2;
    const z=42+Math.sqrt(Math.max(0,81-(y-9)**2))+.39;
    k.block([x,y,z],[.09,.56,.108],amber,0,nightStrip(3.53));
  }
}

function revetment(k,g,atlas){
  const broad=g.size[0]>g.size[2],s=Math.sign(g.position[broad?2:0]);
  const deckFrame=pose(g),at=(t,u,y=.026)=>broad?
    deckFrame(t*s,g.size[1]/2+y,u*s):deckFrame(u*s,g.size[1]/2+y,-t*s);
  function patch(x,z,w,h,c,glow=0){
    const shape=[[x-w,z+h],[x+w,z+h],[x+w,z-h],[x-w,z-h]].map(p=>at(...p));
    k.panel(shape,c,{material:'marking',glow,layer:'mass'});
  }
  for(const side of [-1,1]){
    patch(0,side*34.9,616,.136,0xf9b660);
    patch(0,side*33.46,616,.085,0xc9d6d6);
  }
  patch(0,0,619,.24,0x7d8e93);
  for(let j=-17;j<=17;j++){
    const t=j*35.2;
    patch(t,36.9,4.2,.31,0xf58d45,1.28);
    patch(t,-36.9,4.2,.31,0x86d8df,1.09);
    for(const side of [-1,1]){
      patch(t,30.1*side,.26,2.26,0xbcc1b5);
      patch(t,17*side,5.4,.117,0xb3c0bf);
    }
    if(j%6===0){
      const pts=[[t+18,-12],[t-18,-12],[t-18,-3],[t+18,-3]].map(p=>at(...p));
      k.mesh('print',pts,atlas.tiles.node13.uv,0xd9d9d9,[.62,.64,.05,0],'mass');
    }
  }
}

export function buildRoads(k,geometry,atlas) {
  const walks=footwayLayout(geometry);
  for(const g of geometry) {
    const {kind,id,position:p,size,quaternion:q}=g;
    if(kind==='floor')surface(k,frame([0,0,0]),CITY.extent*2,CITY.extent*2,0,asphalt,{...roadbed,texture:10});
    else if(kind==='urban-road'||kind==='skyway')elevated(k,g);
    else if(kind==='road-barrier')roadsideBarrier(k,g);
    else if(kind==='arch'){
      const f=pose(g);
      k.block(p,size,0x454e5d,q,bed);
      for(const dir of [-1,1]){
        k.block(f(dir*4.44,0,0),[.08,.44,size[2]],dark,q,steel);
        k.block(f(dir*4.02,.21,0),[.13,.052,size[2]],orange,q,nightStrip(1.27));
      }
    }else if(kind==='ceiling'||kind==='pillar'){
      k.block(p,size,kind==='ceiling'?zincBlue:alloy,q,bed);
      const f=pose(g);
      if(kind==='ceiling')for(let j=-3;j<=3;j++){
        k.block(f(j*size[0]/8,-size[1]/2-.015,0),[.16,.048,size[2]-.22],0xfbe1b5,q,light(3.9,'structure'));
        if(j%2===1)k.lamp(id+j,f(j*size[0]/8,-size[1]/2-.07,0),[p[0],.08,p[2]],0xeed0a8,890);
      }
      else for(let j=0;j<3;j++)k.block(f(0,-2.95+j*.25,0),[.83,.14,.83],amber,q,paint);
    }else if(kind==='city-column'){
      const [w,h,d]=size,f=pose(g);
      k.block(p,size,0x94928c,q,bed);
      k.shade(p,w,d,.87,2.85);
      k.block(f(0,-h/2+.31,0),[w+.034,.61,d+.034],dark,q,steel);
      for(const s of [-1,1]){
        k.block(f(s*w*.37,0,0),[w*.11,h,d+.16],dark,q,steel);
        k.block(f(s*w*.37,0,0),[w*.044,h*.73,d+.18],orange,q,nightStrip(1.9));
      }
    }else if(kind==='terrace'){
      k.block([p[0],p[1]-.061,p[2]],[size[0],size[1]-.122,size[2]],0x747b81,q,bed);
      surface(k,pose(g),size[0],size[2],size[1]/2,0x68696a,{...roadbed,texture:10});
      for(let j=0;j<25;j++) {
        const x=285+j*11;
        if(Math.abs(x-400)<13)continue;
        k.block([x,4,149.97],[.43,8,.12],dark,0,steel);
        k.block([x,4.8,149.898],[.19,5.37,.052],cyan,0,nightStrip(1.86));
      }
    }else if(kind==='boundary'||kind==='boundary-bank'){
      k.block(p,size,kind==='boundary'?0x4b5663:0x232831,q,bed);
      if(kind==='boundary-bank')revetment(k,g,atlas);
      if(kind==='boundary') {
        const broad=size[0]>size[2];
        for(let j=-600;j<=600;j+=8) {
          const warning=broad?[j,3.4,p[2]]:[p[0],3.4,j];
          k.block(warning,broad?[3.5,.27,1.03]:[1.03,.27,3.5],amber,q,nightStrip(1.37,'structure'));
        }
      }
    }else if(['sidewalk','plan-walkway','continuity-paving','continuity-kerb','corridor-paving'].includes(kind)||id.endsWith('-pavement')){
      const overhead=id.includes('weave-upper');
      const tint=overhead?0x344552:p[1]>7?0xb6afa2:0x89898a;
      if(walks.has(id)){
        for(const tile of walks.get(id))k.block(tile.position,tile.size,tint,tile.yaw,{...deck,texture:tile.texture,layer:'mass'});
      }else k.block(p,size,tint,q,{...deck,layer:'mass'});
      if(overhead)for(const dir of [-1,1]){
        const f=pose(g);
        k.block(f(dir*.86,-.04,0),[.09,.17,size[2]],0x5bdadd,q,nightStrip(2.72,'structure'));
        k.block(f(dir*.79,-.17,0),[.09,.088,size[2]],0xedaf81,q,nightStrip(1.71,'structure'));
      }
    }else continue;
    k.cover(g);
  }
  plannedMarkings(k);backdropMarkings(k);approaches(k,atlas);terraceApproach(k,atlas);testCourse(k,atlas);
  return {wayfinding};
}
const zincBlue=0x44546a;
export {inset,wayfinding,surface,stripe};
