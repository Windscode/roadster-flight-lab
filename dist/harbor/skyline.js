import {buildOuterCoast,workingWater} from './air-coast.js';
import {buildOrbitRail} from './orbit-rail.js';
export {createTrains} from './orbit-rail.js';
import {frame,halfPi,nightStrip,mix,rng,TAU} from './mesh-kit.js';

const vista={layer:'vista',rough:.63,metal:.23};
const nav=0xff7247;
function crown(k,p,width,depth,yaw,accent,levels) {
  const f=frame(p,yaw);
  for(let m=0;m<levels;m++){
    const d=1-.19*m;
    k.block(f(0,m*8,0),[width*d,8,depth*d],0x324055,yaw,vista);
    // A sleeve with open ends. A closed emissive box just below the cap
    // breaks through the roof at the far end of the depth buffer.
    const strip=nightStrip(2.7,'vista'),base=m*8+3.26;
    for(let i=0;i<4;i++){
      const a=((i%2?depth:width)*d+.81)*.5,b=((i%2?width:depth)*d+.81)*.5;
      const side=frame(f(0,base,0),yaw+i*halfPi);
      k.panel([side(-a,0,b),side(a,0,b),side(a,.67,b),side(-a,.67,b)],accent,strip);
    }
  }
  if(levels>1) {
    k.block(f(0,levels*8+8,0),[1.32,24,1.32],0x516071,yaw,vista);
    k.block(f(0,levels*8+20,0),[1.66,2.82,1.66],nav,yaw,nightStrip(7,'vista'));
  }
}
function shaft(k,p,w,d,h,yaw,c,seed,skin=0) {
  const f=frame(p,yaw);
  for(let i=0;i<4;i++){
    const a=i%2?d:w,b=i%2?w:d;
    const side=frame(f(0,0,0),yaw+i*halfPi);
    const point=(x,y)=>side(x,y,b/2);
    const n=Math.max(2,Math.floor(a/3)),m=Math.max(3,Math.round(h/4.2));
    k.mesh('facade',[point(-a/2,0),point(a/2,0),point(a/2,h),point(-a/2,h)],
      [[0,0],[n,0],[n,m],[0,m]],c,[seed+i,10*skin+seed%3,a/n,h/m],'vista');
  }
  k.block(f(0,h,0),[w+.82,1.47,d+.82],0x465364,yaw,vista);
}
function commercialTower(k,p,w,d,h,yaw,r) {
  const color=mix(0x19334e,0xb0aa9e,r()*.62);
  const accent=[0x65dcf4,0xff753d,0xffbe5a,0x71d8b1,0x95cbff][Math.floor(r()*5)];
  const seed=Math.floor(r()*731),steps=1+Math.floor(r()*3);
  const skin=[6,0,1,0,6,0,3,2][seed%8];
  let base=-4,origin=p;
  for(let i=0;i<steps;i++) {
    const height=(h-base)/(steps-i);
    shaft(k,[origin[0],base,origin[2]],w,d,height,yaw,color,seed,skin);
    const f=frame([origin[0],base,origin[2]],yaw);
    if(i===steps-1){
      k.block(f(w*.49,height*.5,d*.43),[3.25,height,5.16],0x243442,yaw,vista);
      k.block(f(w*.50,height*.5,d*.44),[3.41,height*.95,.95],accent,yaw,nightStrip(2.02,'vista'));
    }
    origin=f(w*(r()-.5)*.33,height,d*(r()-.5)*.29);
    base+=height;w*=.81;d*=.85;
  }
  crown(k,origin,w*.82,d*.82,yaw,accent,1+Math.floor(r()*2.7));
}
function orbitalTerminal(k,center,yaw,size) {
  const f=frame(center,yaw);
  // Sweep the actual section around the axis. Independent box rotations
  // used to twist at the quadrant boundaries and mask parts of each lens.
  const n=96;
  const point=(i,r,z=0)=>f(Math.cos(TAU*i/n)*r,Math.sin(TAU*i/n)*r,z);
  const strip=(i,a,b,c,d,color,material=vista,end=i+1)=>{
    k.panel([point(i,a,b),point(end,a,b),point(end,c,d),point(i,c,d)],color,material);
  };
  const outer=size+4.8,edge=size-4.4,guide=size-6.53,inner=size-7.47;
  const rail=size*.888,reinforced=0x37485e;
  for(let j=0;j<n;j++){
    const tile=[0x9ca6a7,0x98a4a8,0x9da8a8,0xa4acad][j%4];
    strip(j,outer,-12.5,outer,12.5,0x637181);
    strip(j,inner,12.5,inner,-12.5,0x224057,nightStrip(.21,'vista'));
    strip(j,rail+1.36,-1.71,rail+1.36,1.71,0x374659);
    strip(j,rail-1.36,1.71,rail-1.36,-1.71,0x233147);
    for(const s of [-1,1]){
      const end=12.5*s,lens=s>0?0xff8439:0x44dafa;
      const seam=j%2===0&&j%8!==0?.083:0;
      if(seam)strip(j,outer,end,edge,end,0x526677,vista,j+seam);
      strip(j+seam,outer,end,edge,end,tile,vista,j+1);
      strip(j,edge,end,guide,end,lens,nightStrip(3.04,'vista'));
      strip(j,guide,end,inner,end,0x213855);
      strip(j,rail+1.36,1.71*s,rail-1.36,1.71*s,0x61758b);
      if(j%8===0){
        const nose=13.9*s;
        strip(j,outer+1.64,nose,edge+.37,nose,reinforced);
        strip(j,edge+.37,nose,edge+.37,end,reinforced);
        for(const i of [j,j+1]){
          const p=(r,z)=>point(i,r,z);
          k.panel([p(edge+.37,end),p(edge+.37,nose),p(outer+1.64,nose),p(outer+1.64,end)],reinforced,vista);
        }
      }
    }
    if(j%8===0){
      strip(j,outer+1.64,-13.9,outer+1.64,13.9,reinforced);
      for(const i of [j,j+1])k.panel([point(i,outer,-12.5),point(i,outer+1.64,-12.5),
        point(i,outer+1.64,12.5),point(i,outer,12.5)],reinforced,vista);
    }
    if(j%2===0)k.beam(point(j,rail),point(j+.73,inner+.2),2.24,0x4b5362,vista);
  }
  for(const s of [-1,1]){
    const point=(x,y,z)=>f(s*x,-center[1]+y,z);
    const height=center[1]+size*.35;
    shaft(k,point(size*1.17,0,0),size*.28,59,height,yaw,0x65818d,191+s);
    shaft(k,point(size*1.29,0,19),size*.18,39,height*1.18,yaw,0x3f4858,99+s);
    crown(k,point(size*1.29,height*1.18,19),size*.18,39,yaw,0x7de9e5,3);
    for(let i=0;i<3;i++)k.beam(point(size*1.14,28+32*i,0),point(size*.61,center[1]-size*.73,0),5,0x536371,vista);
    k.block(point(size*1.07,center[1],0),[size*.26,12,21],0x374151,yaw,vista);
  }
}

// A sloping elliptical shoulder, segmented glazing and exposed service spine
// distinguish the maritime research campuses from the square office stock.
function sailTower(k,p,w,d,h,yaw,r) {
  const f=frame(p,yaw);
  const sectors=12,seed=Math.floor(r()*487);
  const accent=[0x56eaf1,0xffac4d,0x86c5ff,0xff774d][seed%4];
  const tilt=seed%3===0?0:.17,lean=r()*.18-.08;
  const ellipse=(index,t,z=0)=>{
    const theta=index*TAU/sectors;
    const size=1.-t*(seed%2?.23:.045);
    return f(w*(Math.sin(theta)*.5*size+t*lean),
      h*t*(1.-tilt*(.5+.5*Math.sin(theta))),d*Math.cos(theta)*.5*size+z);
  };
  const roof=[];
  for(let j=0;j<sectors;j++){
    const a=ellipse(j,0),b=ellipse(j+1,0),c=ellipse(j+1,1),e=ellipse(j,1);
    const width=Math.hypot(a[0]-b[0],a[2]-b[2]);
    const count=Math.max(2,Math.round(width/3.9)),floors=Math.round(h/4.09);
    k.mesh('facade',[a,b,c,e],[[0,0],[count,0],[count,floors*c[1]/h],[0,floors*e[1]/h]],
      seed%2?0x475968:0x797d83,[seed+j,seed%3,width/count,h/floors],'vista');
    k.beam(e,c,1.82,accent,nightStrip(3.12,'vista'));
    if(j%3===1)k.beam(a,e,1.77,0x889298,vista);
    if(seed%2===0&&j%3===0)k.beam(ellipse(j,.16),ellipse(j,.89),1.19,accent,nightStrip(2.24,'vista'));
    roof.push(e);
  }
  k.mesh('panel',roof,roof.map(a=>[a[0],a[2]]),0x536379,[0,.66,.31,0],'vista');
  if(!tilt)crown(k,f(w*lean,h,0),w*.41,d*.41,yaw,accent,2);
  else{
    const mast=ellipse(9,1);
    k.block(mast,[1.33,81,1.33],0x516072,yaw,vista);
    k.block([mast[0],mast[1]+40,mast[2]],[2.3,2.94,2.3],0xff5a29,yaw,nightStrip(4.9,'vista'));
  }
}

function serviceTier(k,p,w,d,h,yaw,r) {
  const f=frame(p,yaw);
  const seed=Math.floor(r()*557),tone=seed%2?0xff8136:0x65d8ed;
  const height=Math.min(64,h*.27);
  shaft(k,p,w*1.13,d,height,yaw,0x485869,seed,4);
  shaft(k,f(-w*.14,height,0),w*.74,d*.78,h-height,yaw,0x635e67,seed+7,seed%3?0:5);
  k.block(f(w*.32,h*.41,0),[w*.31,h*.82,d*.59],0x435666,yaw,vista);
  k.block(f(w*.36,h*.44,-d*.30),[w*.051,h*.73,.83],tone,yaw,nightStrip(3.45,'vista'));
  for(let i=0;i<4;i++){
    k.block(f(.16*w,h*(.29+.147*i),0),[w*.69,4.33,d*.72],0x283744,yaw,vista);
    k.block(f(.16*w,h*(.29+.147*i),-.36*d),[w*.67,.84,1.33],tone,yaw,nightStrip(3.74,'vista'));
  }
  for(const dir of [-1,1]) {
    k.beam(f(-w*.48,h*.41,d*.39*dir),f(w*.17,h*.7,d*.39*dir),1.96,0xad9d81,vista);
    k.beam(f(w*.17,h*.7,d*.39*dir),f(-w*.48,h*.97,d*.39*dir),1.96,0xad9d81,vista);
  }
  k.block(f(-w*.17,h+5,0),[w*.51,10,d*.86],0x4a5366,yaw,vista);
  k.block(f(-w*.29,h+4,0),[2.42,47,2.8],0x64737c,yaw,vista);
  k.block(f(-w*.29,h+28,0),[2.47,3.1,2.84],tone,yaw,nightStrip(4.4,'vista'));
}

function portBase(k,f,yaw,x,z,w,d,r){
  const plinth=5.3+r()*7.7;
  k.block(f(x,plinth/2-5,z),[w,plinth,d],0x42505f,yaw,vista);
  k.block(f(x,plinth-4.8,z),[w+.78,.63,d+.91],0x526575,yaw,nightStrip(.083,'vista'));
  if(z>800&&z<897){
    // Work bays below the elevated structures give the platforms a usable
    // edge, without extending over the rail or narrowing the ferry lane.
    const u=x+w*.092,v=z-d*.5+5.29,seed=Math.round(x+z);
    const span=w*(.42+Math.abs(Math.sin(seed))*.22),h=5.73+Math.abs(Math.cos(seed*.13))*6.1;
    const y=plinth-4.42,tone=seed%2?0xffab5e:0x79eace;
    shaft(k,f(u,y,v),span,7.76,h,yaw,0x445967,seed);
    k.block(f(u,y+h-1.03,v-3.94),[span,.64,.67],tone,yaw,nightStrip(1.69,'vista'));
    for(let j=0;j<5;j++){
      const xx=u+span*(j*.25-.5);
      k.block(f(xx,y+h*.5,v-4.03),[.78,h,.83],0x34404e,yaw,vista);
    }
    k.block(f(x-w*.36,y+1.4,v+1.07),[w*.16,2.77,7.11],0x4f5c64,yaw,vista);
  }
  for(let i=-1;i<=1;i++){
    const p=f(x+i*w*.29,plinth-5.95,z-d/2);
    k.block(p,[w*.24,.76,.91],i?0xff9c4b:0x78ddea,yaw,nightStrip(2.41,'vista'));
  }
}

// Both rings have a reserved corridor along their full sight line. Adjacent
// reclaimed platforms stop short of the common rail loop and service channel.
export function buildSkyline(k,atlas) {
  const random=rng(618399);
  const sea=[[-2320,-5,2320],[2320,-5,2320],[2320,-5,-2320],[-2320,-5,-2320]];
  k.panel(sea,0x2e5966,{layer:'vista',material:'water'});
  for(let j=0;j<4;j++){
    const yaw=j*halfPi,f=frame([0,0,0],yaw);
    for(let row=0;row<4;row++){
      const radius=846+row*157,columns=17+row*4;
      const pitch=(radius*2-123)/columns;
      const base=rng(3317+row*3483+j*4073);
      let previous=null;
      for(let index=0;index<columns;index++){
        const x=(index+.5-columns/2+(base()-.5)*.18)*pitch;
        const z=radius+(base()-.5)*27;
        const blocked=(j===0&&Math.abs(x+z*.128)<.224*z||j===2&&Math.abs(x-z*.505)<.196*z);
        if(blocked||workingWater(j,x,z)){previous=null;continue;}
        const p=f(x,0,z),buildingYaw=yaw+(random()-.5)*.54;
        const style=(j+3*row+Math.floor(11*random()))%7;
        const w=(.39+.25*random())*pitch,d=41+random()*29;
        const h=38+(row+1)*23+random()**1.84*(row===0?146:299);
        const low=63+random()*21;
        portBase(k,f,yaw,x,z,pitch*.849,112,random);
        if(style===0||style===1)sailTower(k,p,w,d,h,buildingYaw,random);
        else if(style===2||style===4)serviceTier(k,p,w,d,h,buildingYaw,random);
        else commercialTower(k,p,w,d,h,buildingYaw,random);
        if(row===0&&previous&&index%3===0){
          const y=Math.min(low,previous.h*.63,h*.66),width=x-previous.x;
          const cx=(x+previous.x)*.5,cz=(z+previous.z)*.5;
          k.block(f(cx,y,cz),[width,6.1,11.4],0x424f5d,yaw,vista);
          k.block(f(cx,y+1.41,cz-5.68),[width,1.2,.51],index%2?0x82ded8:0xfb9766,yaw,nightStrip(2.31,'vista'));
        }
        previous={x,z,h};
      }
    }
  }
  buildOrbitRail(k,atlas);
  buildOuterCoast(k);
  for(const [x,z,y,yaw,size] of [[-108,845,188,-.16,112],[-437,-866,153,-Math.PI+.26,92]]){
    orbitalTerminal(k,[x,y,z],yaw,size);
    const f=frame([x,0,z],yaw);
    portBase(k,f,yaw,0,0,size*3.14,91,random);
  }
}
