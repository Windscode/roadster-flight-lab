import {CITY_BUILDINGS,buildingMassing,buildingStoreys} from '../city-data.js';
import {add,frame,pose,lerp,mix,nightStrip,paint,steel,stone,light,rng,sub} from './mesh-kit.js';
import {fitGallery} from './galleries.js';
import {construction} from './curtain-walls.js';
import {roof} from './rooftops.js';
import {throughway,soffit} from './throughways.js';
import {inhabitedBay} from './interiors.js';
import {fitStorefronts,turnFrontage} from './storefronts.js';

// Vesper is a working test port. Weathering steel, pale precast concrete,
// translucent lift spines and interchangeable laboratory cladding recur across
// districts. The silhouettes stop at the same physical storey setbacks.
const iron=0x1a2632,zinc=0x526579,silver=0xadbdca;
const cladding=[
  [0x415964,0xa9bfc9,0x5ef0ef],[0x737575,0xc1b7ab,0xff6035],
  [0x9b9684,0xe0d9c1,0xffb854],[0x536375,0x99aabe,0x77c2ff],
  [0x345163,0x67748b,0xff525e],[0x414151,0xaf7f65,0xff996b],
  [0x58747c,0xebe3d0,0x6fe7df],[0x754d48,0xd9a569,0xff8d32]
];
const cap={...steel,layer:'mass'};
const fender={...steel,layer:'street'};
const detail={...paint,layer:'detail'};
const pier={...stone,layer:'structure'};

function moduleFaces(origin,yaw,w,d,radius) {
  const halfW=w/2,halfD=d/2,a=halfW-radius,b=halfD-radius;
  const f=frame(origin,yaw);
  const loop=[[-a,halfD],[a,halfD],[halfW,b],[halfW,-b],[a,-halfD],[-a,-halfD],[-halfW,-b],[-halfW,b]]
    .map(([u,v])=>f(u,0,v));
  const faces=[];
  for(let i=0;i<8;i++){
    const p=loop[i],q=loop[(i+1)%8],center=lerp(p,q,.5),delta=sub(q,p);
    const rotation=Math.atan2(-delta[2],delta[0]),width=Math.hypot(...delta);
    faces.push({p,q,center,width,yaw:rotation,f:frame(center,rotation),corner:i%2===1,side:i/2});
  }
  return {loop,faces};
}
function wall(k,face,h,settings) {
  const {f,width:w}=face;
  const {bottom=0,color=0x8194a1,seed=0,variant=0,count=1,floors=1}=settings;
  const a=w/2;
  k.mesh('facade',[f(-a,bottom,0),f(a,bottom,0),f(a,bottom+h,0),f(-a,bottom+h,0)],
    [[0,0],[count,0],[count,floors],[0,floors]],color,[seed,variant,w/count,h/floors],'mass');
}
function flag(k,face,h,{id,at},side,atlas,scale) {
  // Attach signs to the real upper floor. The street wall can step back by
  // several metres here. Turn the panel edges slightly towards the walk.
  const length=Math.min(h-.204,5.94*scale),w=Math.min(1.87,length*.464);
  const {width,yaw}=face;
  const u=Math.max(-width*.5+w,Math.min(width*.5-w,at*width));
  const p=face.f(u,h*.5,.104),angle=yaw+side*.009,f=frame(p,angle);
  const hue=atlas.shopColors[id];
  k.block(p,[w+.096,length+.083,.045],iron,angle,steel);
  k.block(f(-side*(w*.5+.045),0,.025),[.041,length,.021],hue,angle,light(2.32,'structure'));
  k.sign(f(0,0,.034),w,length,angle,atlas.tiles['flag'+id],{glow:1.68,layer:'structure'});
  const edge=f(side*w*.5,0,.031);
  k.block(edge,[.052,length-.11,.014],hue,angle,nightStrip(2.38));
  k.emit(f(0,1,1.73),hue,9,.68);
}
function towerScreen(k,face,base,h,index,atlas,layer='structure') {
  const w=Math.min(h*.45,face.width*.41);
  const f=face.f,yaw=face.yaw;
  const x=(face.side%2?.18:-.16)*face.width;
  k.block(f(x,base+h*.5,.093),[w+.52,h+.56,.081],iron,yaw,{layer,...steel});
  k.sign(f(x,base+h*.5,.145),w,h,yaw,atlas.tiles['poster'+index],{layer,motion:1,glow:1.03});
  for(const s of [-1,1])k.block(f(x+s*(w*.5+.19),base+h*.5,.136),[.058,h,.017],atlas.posterColors[index],yaw,light(2.4,layer));
}
function ribs(k,face,height,style,floors,bays,trim,accent,hero,top,seed) {
  const {width:w,f,yaw}=face,fh=height/floors;
  const bay=w/bays;
  const ratio=style===0?2:style===1?3:style===2?4:style===3?3:2;
  if(style===0||style===2||hero) {
    for(let j=0;j<floors;j+=(hero?1:2)) {
      const y=(j+1)*fh-.17,depth=style===2?.14:.096;
      k.block(f(0,y,depth*.3),[w+.06,style===0?.12:.26,depth],trim,yaw,steel);
      if(hero&&j%3===1&&j+1<floors){
        k.block(f(0,y-.08,.067),[w,.068,.066],iron,yaw,fender);
        k.block(f(0,y+.39,.088),[w,.042,.041],trim,yaw,fender);
        for(let i=0;i<=bays;i++)k.block(f(-w/2+bay*i,y+.17,.083),[.042,.46,.05],zinc,yaw,detail);
      }
    }
  }
  for(let i=0;i<=bays;i+=ratio) {
    const x=-w*.5+bay*i;
    const depth=style===1?.145:.097;
    k.block(f(x,height*.5,.016),[style===1?.28:.16,height,depth],trim,yaw,pier);
    if(i>0&&i<bays&&style===1){
      k.block(f(x+.104,height*.5,.096),[.034,height*.95,.031],accent,yaw,nightStrip(2.2));
    }
  }
  if(style===3||style===4){
    const bays=Math.max(1,Math.round(w/13.1)),bay=w/bays;
    for(let j=0;j<bays;j++){
      const x0=-w/2+bay*j,x1=x0+bay;
      const asc=((j+seed)%2)<1;
      k.beam(f(x0,asc?.21:height-.21,.038),f(x1,asc?height-.21:.21,.038),.134,trim,steel);
    }
  }
  if((top||style===1)&&w>8){
    const side=seed%1>.5?1:-1;
    k.block(f(w*.34*side,height/2,.045),[1.58,height,.11],iron,yaw,cap);
    k.block(f(w*.34*side,height/2,.108),[.11,height-.13,.021],accent,yaw,nightStrip(2.03,'mass'));
  }
  k.block(f(0,height-.26,.041),[w+.12,.51,.128],trim,yaw,cap);
  k.block(f(0,height-.60,.056),[w,.16,.084],iron,yaw,cap);
  if(top||hero)k.block(f(0,height-.47,.106),[w-.25,.049,.026],accent,yaw,nightStrip(1.98,'mass'));
}
// Service access uses the same structural grid as the freight doors. Keep
// its boxes and fan grilles recessed behind the physical column faces.
function serviceBay(k,face,center,width,type,atlas){
  const {yaw}=face,wall=frame(face.f(center,0,0),yaw);
  const f=(x,y,z)=>wall(x,y,.194*z);
  const bay=(x,y,z,w,h,d,c,m=fender)=>k.block(f(x,y,z),[w,h,.194*d],c,yaw,m);
  const amber=0xffac4c,blue=0x63d4e8;
  bay(0,2.52,.22,width*.83,5.04,.11,iron);
  if(type===0){
    const span=Math.min(2.14,width*.23);
    for(const s of [-1,1]){
      const x=s*span*.64;
      bay(x,3.51,.37,span+.18,span+.18,.28,zinc);
      k.sign(f(x,3.51,.519),span,span,yaw,atlas.tiles.machine7,{glow:.035});
      bay(x,1.28,.39,span+.09,1.91,.22,0x344350);
      for(let j=0;j<9;j++)bay(x,.53+j*.18,.531,span,.084,.093,0x657580,detail);
    }
    const x=width*.34;
    for(const dx of [-.19,.07]){
      k.tube(f(x+dx,.18,.47),f(x+dx,4.92,.47),.064,dx>0?amber:zinc,fender);
      for(const y of [.74,2.42,4.29])bay(x+dx,y,.47,.216,.12,.211,iron,detail);
    }
    bay(-x,2,.51,.087,2.21,.06,blue,light(1.94));
    k.emit(f(-x,0,1.81),blue,6,.39);
  }else if(type===1){
    const w=Math.min(1.71,width*.213);
    const entry=-width*.193;
    bay(0,2.86,.335,width*.72,4.49,.08,zinc);
    bay(0,3.63,.403,width*.69,1.66,.083,0x172936);
    for(let j=-3;j<=3;j++)bay(j*width*.091,3.63,.454,.071,1.7,.073,iron,detail);
    bay(entry,1.34,.46,w+.22,2.68,.16,iron);
    bay(entry,1.32,.566,w,2.63,.053,0xb85832);
    bay(entry,1.89,.601,w*.71,.71,.07,0x233548);
    bay(entry+w*.34,1.11,.649,.04,.35,.102,silver,detail);
    k.sign(f(entry+w*.78,1.56,.466),.63,.63,yaw,atlas.tiles.machine6,{glow:.93});
    const box=width*.211;
    bay(box,1.45,.424,width*.178,2.3,.28,0xa3a598);
    k.sign(f(box,1.69,.578),.78,.78,yaw,atlas.tiles.machine4,{glow:.33});
    bay(box,.63,.571,width*.16,.13,.054,iron,detail);
    bay(0,4.89,.438,width*.62,.093,.073,amber,light(2.21));
    k.emit(wall(entry,0,1.9),amber,7,.52);
  }else{
    const highVis=type===2,accent=highVis?amber:0xba512e;
    for(let m=0;m<14;m++)bay(0,.42+m*.30,.315,width*.695,.25,.081,m===(highVis?5:8)?accent:zinc,detail);
    for(const s of [-1,1]){
      const x=s*width*.366;
      bay(x,2.47,.31,.21,4.94,.13,0x1e2a33);
      for(let j=0;j<4;j++)bay(x,.32+j*.38,.39,.19,.18,.066,accent,detail);
      bay(x,4.28,.41,.092,.44,.08,highVis?amber:blue,light(2.06));
    }
    bay(0,5.35,.371,width*.9,.25,.716,iron,{...steel,layer:'structure'});
    bay(0,5.20,.51,width*.68,.067,.11,highVis?0xffc17a:0xd6effe,light(3.65));
    k.emit(wall(0,0,1.5),highVis?0xffad58:0x88cfe4,7,.68);
  }
}

function factory(k,b,atlas) {
  const {x,z,w,d,height:h,seed}=b;
  const {loop,faces}=moduleFaces([x,0,z],0,w,d,.129);
  soffit(k,loop);
  roof(k,[x,h,z],{yaw:0,w,d},seed,false,0xff9842,0x5e5a58,b.id,.129);
  for(const face of faces){
    const {f,yaw,width}=face;
    if(face.corner){k.block(f(0,h/2,0),[width+.05,h,.22],zinc,yaw,cap);continue;}
    const n=Math.max(1,Math.round(width/8.7));
    wall(k,face,h-5.65,{bottom:5.65,color:0xad7248,seed:seed*53,variant:4,count:n*3,floors:2});
    k.block(f(0,5.33,.041),[width,.68,.166],0x4e4744,yaw,cap);
    for(let j=0;j<=n;j++) {
      const x=width*(j/n-.5);
      k.block(f(x,h*.5,.044),[.232,h,.158],0xbe5429,yaw,steel);
      if(j===n)continue;
      const bay=width/n,x0=x+bay*.5;
      const type=(j+face.side*3+Math.floor(seed*73))%5;
      if(j===Math.floor(n/2)&&Math.abs(face.center[0]-100)<13){
        inhabitedBay(k,atlas,{f:frame(f(x0,0,0),yaw),yaw},{owner:b.id,theme:'mill',width:bay,height:5.11,seed:seed*117});
      }else{
        k.block(f(x0,2.5,.012),[bay,5,.039],0x4e4744,yaw,cap);
        serviceBay(k,face,x0,bay,type,atlas);
      }
      if(type>=2&&j%2===0)k.sign(f(x0,6.28,.133),5.2,1.25,yaw,atlas.tiles['node'+(16+(j+Math.floor(seed*13))%3)]);
    }
    k.block(f(0,h-.2,.047),[width,.39,.164],0x932f1f,yaw,cap);
    k.block(f(0,5.66,.052),[width,.19,.158],0xe78639,yaw,steel);
    if(Math.abs(face.center[0]-100)<13) {
      k.tube(f(-width/2,h-1.52,.082),f(width/2,h-1.52,.082),.124,0xcd8c44,steel);
      for(let i=0;i<6;i++)k.tube(f(width*(i/6-.47),h-1.84,.112),f(width*(i/6-.47),h-1.18,.112),.062,zinc,fender);
    }
  }
}

export function buildBuildings(k,geometry,atlas) {
  const masses=new Map(geometry.filter(g=>g.kind==='building').map(g=>[g.id,g]));
  for(const b of CITY_BUILDINGS) {
    const seed=87+b.seed*997,index=Math.floor(seed),random=rng(index*733);
    const lower=b.id.startsWith('market-'),civic=b.district==='forum';
    const foundry=b.archetype==='foundry';
    const scheme=civic?6:foundry?7:lower?[1,3,4,5,7][index%5]:index%6;
    const [base,trim,accent]=cladding[scheme];
    const {floorH,shopH}=buildingStoreys(b);
    const tiers=buildingMassing(b);
    k.shade([b.x,b.baseY,b.z],b.w,b.d,.86,6.9);
    if(foundry){
      factory(k,b,atlas);
      for(const g of masses.values())if(g.id===b.id||g.id.startsWith(b.id+'-')){
        k.cover(g);
        if(g.id===b.id)continue;
        const roof=g.id.includes('roof');
        const f=pose(g),[width,height,depth]=g.size;
        const bay=Number(g.id.split('-').at(-1));
        k.block(g.position,g.size,roof?(index%2?0x9e5e48:0x8f7564):0x52707d,g.quaternion,roof?cap:nightStrip(1.24,'mass'));
        if(roof){
          // A daylight pitch is open at both gables. Follow the two
          // real chords instead of filling the unsupported triangle.
          for(const side of [-1,1])k.block(f(side*width/2,0,0),[.048,.224,depth],0x774534,g.quaternion,cap);
          for(let j=0;j<10;j++)k.block(f((j-4.5)*width*.1,.101,0),[.081,.036,depth],0x714737,g.quaternion,steel);
          const sign=bay%2?1:-1;
          for(let j=0;j<4;j++){
            const x=(j-1.5)*4.55+sign*2.77;
            k.block(f(x,.108,-.44),[4.36,.026,depth*.52],(index+bay)%3?0x26485b:0x65787d,g.quaternion,cap);
            k.block(f(x,.126,-.44),[4.26,.013,.072],silver,g.quaternion,steel);
          }
          k.block(f(0,.109,depth*.47),[width+.052,.039,.24],0xcaa16c,g.quaternion,cap);
        }else for(let j=0;j<9;j++)k.block(f((j-4)*3.6,0,.067),[.12,height,.047],iron,g.quaternion,steel);
      }
      continue;
    }
    const tenants=new Map();
    for(const [tier,t] of tiers.entries()) {
      const g=masses.get(b.id+(tier?'-tier-'+tier:''));
      if(!g)throw Error('Missing shared city mass '+b.id);
      k.cover(g);
      const top=tier===tiers.length-1||t.openTop,h=t.top-t.bottom,y=b.baseY+t.bottom;
      const corner=tier===0?.114:.132,p=[b.x+t.x,y,b.z+t.z];
      const {loop,faces}=moduleFaces(p,t.yaw,t.w,t.d,corner);
      const floors=Math.max(1,Math.round(h/floorH));
      soffit(k,loop,p,t,b.id,tier);
      if(!tier&&(b.id.startsWith('market-front-')||civic)){
        turnFrontage(faces,b.x<(civic?400:-200),corner,seed,!civic);
      }
      for(const face of faces) {
        const {f,width:w,yaw}=face;
        if(face.corner){
          k.block(f(0,h/2,-.08),[w+.06,h,.24],tier===0?iron:trim,yaw,cap);
          if(tier>0)k.block(f(.049,h/2,.046),[.05,h-.24,.11],accent,yaw,nightStrip(1.83,'structure'));
          continue;
        }
        face.owner=g.id;
        const front=(civic||lower)&&Math.abs(face.center[0]-(civic?400:-200))<(civic?25:12);
        const exposed=front||Math.abs(face.center[2]+400)<33||Math.abs(face.center[2]+132.5)<29;
        if(!tier) {
          face.occupied=front||exposed&&b.id.startsWith('arcology');
          const row=fitStorefronts(k,face.remaining?{...face,...face.remaining}:face,Math.min(h,shopH),exposed,seed+face.side*13,atlas,front&&!civic,wall);
          if(h>shopH+.15){
            const centre=f(0,shopH,0),pavilion={...face,f:frame(centre,yaw),center:centre};
            const upper=h-shopH,levels=Math.round(upper/floorH),bays=Math.max(2,Math.round(w/3.1));
            wall(k,pavilion,upper,{seed,variant:b.style,count:bays,floors:levels,color:base});
            ribs(k,pavilion,upper,b.style,levels,bays,trim,accent,exposed,false,seed);
            if(face.side%2===0)towerScreen(k,pavilion,.21,upper-1.76,(index+face.side)%8,atlas,'mass');
          }
          if(front&&!civic){
            const names=row.map((id,j)=>({id,at:(j+.5)/row.length-.5})).filter(t=>t.id>=0);
            const signs=names.length>1?[names[0],names[names.length-1]]:names;
            tenants.set(face.side,{signs,returns:names.slice(1,-1)});
          }
          continue;
        }
        if(tenants.has(face.side)){
          const {signs,returns}=tenants.get(face.side);
          if(tier===1)for(const [j,shop] of signs.entries())flag(k,face,h,shop,j===0?-1:1,atlas,.76+random()*.31);
          // Corner tenants face the walk. Reserve the return on each
          // cross-street for the inner shops, without doubling their flags.
          if(tier===2&&h>3.5)for(const [j,{id}] of returns.slice(0,2).entries()){
            const side=returns.length===1?(index%2?1:-1):j===0?-1:1;
            const back=faces[(face.side*2+side*2+8)%8];
            const height=Math.min(6.71,h-.32),width=Math.min(1.72,height*.33);
            const p=frame(back.f(-side*(back.width*.5-.17-.5*width),h*.5,0),back.yaw);
            k.block(p(0,0,.091),[width+.13,height+.12,.081],iron,back.yaw,steel);
            k.sign(p(0,0,.143),width,height,back.yaw,atlas.tiles['flag'+id],{glow:1.56,layer:'structure'});
          }
        }
        const style=civic?0:lower?2:b.style;
        const {color,spacing,variant,skin}=construction(b,t,face.side,tier,style,base,trim);
        const bays=Math.max(2,Math.round(w/spacing));
        const station=tier===1&&front&&b.id.startsWith('market-front-')&&h>3.27;
        const settings={seed:seed+face.side*13+tier*7,variant,count:bays,floors,color};
        if(station)inhabitedBay(k,atlas,face,{owner:g.id,theme:'transit',width:w,height:h,seed,floor:5.414-y});
        const deep=!station&&fitGallery(k,face,h,skin,trim,accent,settings,wall);
        if(!deep){
          if(!station)wall(k,face,h,settings);
          ribs(k,face,h,style,floors,bays,trim,accent,exposed,top,seed);
        }
        if(h>8&&t.role!=='pier'&&((front&&tier===1)||(tier===2&&index%3!==1&&face.side===index%4)||
            (b.id.startsWith('arcology')&&face.side%2===1&&tier===1))) {
          towerScreen(k,face,.18,h-.98,(index+face.side)%8,atlas,front?'structure':'mass');
        }
      }
      throughway(k,b.id,tier,faces,h);
      roof(k,add(p,[0,h,0]),t,seed,top,accent,base,g.id,corner);
    }
  }
  for(const g of masses.values())if(!k.parts.has(g.id))throw Error('Unrepresented mass '+g.id);
}

export function buildArcade(k,g,atlas) {
  const [w,h,d]=g.size,side=g.id.includes('north')?-1:1;
  const center=add(g.position,[0,-h*.5,side*d/2]);
  const yaw=side===1?0:Math.PI,f=frame(center,yaw);
  const face={width:w,center,yaw,f,owner:g.id,occupied:true,roomDepth:Math.min(d-.16,3.38)};
  // A closed rear wall and four returns wrap the display windows. The
  // glazed front and the roof retain the original solver extents.
  k.block(f(0,h*.5,-d+.036),[w,h,.072],0x5d6e72,yaw,cap);
  k.block(f(0,h-.041,-d*.5),[w+.022,.106,d+.022],0x526173,yaw,cap);
  for(const s of [-1,1])k.block(f(s*w*.5,h*.5,-d*.5),[.062,h,d],0x65717c,yaw,cap);
  const seed=Math.abs(center[0]*31);
  fitStorefronts(k,face,h,true,seed,atlas,false,wall);
  k.shade(g.position,w,d,.73,4);
}
