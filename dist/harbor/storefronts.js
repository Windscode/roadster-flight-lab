import {frame,light,nightStrip,steel,paint,timber,rng} from './mesh-kit.js';
import {frontagePrint,inhabitedBay} from './interiors.js';
import {windowBox} from './planting.js';

const ink=0x17202c,iron=0x293444,rim=0x7b8b92,copper=0xb76d42;
const paper=0xffd7a3,ice=0x72e7fa,warm=0xff9a59;
const shell={...steel,layer:'street'},finish={...paint,layer:'detail'};
const shutter=-1,utilities=-2,concourse=-3,teaRoom=-4,canteen=-5;
// From the southern zebra crossing, in the direction of travel. The east side
// receives the food kiosks, the west has stairs to the pedestrian bridge.
const aisles=[
  [[8,utilities,4,concourse,12],[concourse,1,shutter,13,10]],
  [[2,11,teaRoom,19,utilities],[21,utilities,23,concourse,7]],
  [[concourse,20,16,shutter,14],[0,3,canteen,18,5]],
  [[6,concourse,22,utilities,15],[9,17,shutter,concourse,8]]
];
const food=new Set([2,4,8,23]),machines=new Set([1,6,7,11,13,21,22]);
const arcades={
  'street-edge-north-reading-core':[20,12,shutter,15,concourse,8,utilities],
  'street-edge-north-daily-core':[8,21,14,utilities,19,shutter,2],
  'street-edge-south-workshop-core':[13,utilities,7,6,shutter,22],
  'street-edge-south-gallery-core':[10,utilities,18,concourse,16]
};
function layout(face,full,seed,market) {
  if(Object.hasOwn(arcades,face.owner))return arcades[face.owner];
  if(market){
    const z=face.center[2],x=face.center[0];
    const at=[-370,-320,-270,-170].indexOf(z);
    if(at>=0)return x>-200?aisles[at][0]:aisles[at][1].slice().reverse();
  }
  const count=Math.max(1,Math.round(face.width/(full?8.4:12.1)));
  const i=Math.floor(seed*59);
  return Array.from({length:count},(_,j)=>{
    const plan=(i+j*3)%7;
    if(plan<3)return [-1,-2,-3][plan];
    return (i+j*5)%24;
  });
}
// Tenants facing the cross streets. One real recess beside the corner
// window is sufficient. Keep the service bays and utility doors in between.
const sideStreets=new Map([
  // z, west end, east end
  [-391,[concourse,null]],[-349,[null,18]],[-341,[4,null]],
  [-299,[concourse,null]],[-291,[null,15]],[-249,[23,concourse]],
  [-191,[10,7]],[-149,[7,4]],
  [177,[18,15]],[223,[concourse,10]]
]);
// Continue the occupied end unit around a real building corner. Pull only
// the cross-street storefront grid back by the room depth minus the chamfer.
// The overlying floors and every collision face retain their original size.
export function turnFrontage(faces,west,corner,seed,market){
  const index=west?2:6,front=faces[index];
  const plan=layout(front,true,seed+front.side*13,market),depth=3.38;
  front.ends={};front.roomDepth=depth;
  for(const side of [-1,1]){
    const id=side<0?plan[0]:plan.at(-1);
    if(id===utilities||id===shutter)continue;
    front.ends[side]={side,corner};
    const back=faces[(index+side*2+8)%8],trim=depth-corner;
    const center=back.f(side*trim*.5,0,0);
    const lease=sideStreets.get(back.center[2])?.[west?0:1];
    back.remaining={width:back.width-trim,center,f:frame(center,back.yaw),
      returnUnit:lease!=null?{side,lease}:null};
  }
}
function shopFitOut(k,local,atlas,full,random) {
  const {id,w,h,f:wall,yaw,occupied}=local;
  // Flush consoles with a shallow rebate in front of the glass. Keep the
  // lamp spill in street space while compressing only the fittings' relief.
  const relief=.183;
  const f=(x,y,z)=>wall(x,y,.008+relief*z);
  const {shopColors}=atlas;
  const left=-w*.5,right=w*.5,top=h-.23;
  const bay=Math.max(0,id),accent=shopColors[bay];
  const st=(x,y,z,a,b,c,color,opts=shell)=>k.block(f(x,y,z),[a,b,c*relief],color,yaw,opts);
  const sign=(x,y,z,a,b,tile,glow=1.05,layer='street')=>{
    const p=f(x,y,z);
    k.sign(p,a,b,yaw,frontagePrint(k,atlas,tile,p),{glow,layer});
  };
  const vent=(x,y,z,a,b,n)=>{
    st(x,y,z,a,b,.23,ink);
    if(full)for(let i=0;i<n;i++)st(x,y+b*((i+.5)/n-.5),z+.119,a-.09,b*.47/n,.086,0x495668,finish);
  };
  // Two junction mullions, a narrow ceramic header and a physical sill.
  st(left+.114,h*.5,.09,.24,h,.43,iron);
  st(right-.055,h*.5,.08,.11,h,.25,rim);
  st(0,h-.09,.085,w,.18,.25,iron);
  st(0,.11,.068,w,.23,.16,ink);
  if(id===teaRoom||id===canteen){
    // Continue the existing kerbside vendors into a warm dining room.
    // Keep the frontage quiet. The menu and lights are inside the window.
    const tea=id===teaRoom,mat=tea?0x416963:0x703f31;
    const band=2.822;
    st(0,(h+band)*.5,.154,w-.16,h-band,.29,mat);
    st(0,band,.302,w-.18,.118,.574,ink);
    st(0,band-.066,.511,w-.347,.029,.076,tea?0xffd69a:0xffac73,light(2.46));
    for(const s of [-1,1]){
      st(s*(w*.5-.238),band*.5,.146,.131,band,.31,mat);
      st(s*.156,1.091,.133,.024,.412,.121,paper,finish);
      st(s*.495,band-.15,.067,.038,.306,.049,rim,finish);
    }
    vent(0,(h+band)*.5,.291,w*.853,h-band-.33,9);
    k.emit(wall(0,.64,1.693),tea?0xffd48f:0xff9c65,7.2,.76);
    return;
  }
  if(id===shutter||id===utilities) {
    st(0,h*.5,.045,w-.21,h-.03,.206,iron);
    if(id===shutter) {
      const ht=Math.min(top-.45,3.05);
      vent(-.12*w,h*.5,.14,w*.615,ht,18);
      st(-.12*w,h*.5-.43,.32,w*.614,.083,.02,copper);
      st(w*.311,h*.47,.19,w*.18,ht*.95,.17,ink);
      sign(w*.31,h*.51,.29,1.14,1.91,'poster'+Math.floor(random()*8),.59);
      st(-.12*w,h*.5+ht*.48,.36,w*.69,.22,.64,iron);
      st(-.12*w,h*.5+ht*.48-.12,.62,w*.45,.034,.04,ice,nightStrip(2.7,'street'));
    }else{
      vent(-w*.18,top*.58,.21,w*.49,top*.69,14);
      st(w*.225,top*.52,.19,w*.26,top*.86,.19,0x425066);
      for(const s of [-1,1]){
        const x=w*.225+s*w*.06,y=top*.66,a=Math.min(.93,w*.118);
        sign(x,y,.294,a,a,'machine7',.11);
      }
      sign(w*.171,top*.37,.304,.49,.49,'machine4',.36);
      st(w*.33,top*.29,.28,.034,.73,.041,ice,light(3.7));
      for(let j=0;j<3;j++)st(-w*.18,top*.89+j*.033,.42,w*.47,.045,.041,j===2?warm:rim,j===2?light(2):finish);
      if(full)for(let j=0;j<3;j++) {
        const x=right-.3-j*.181,c=j===1?copper:rim;
        k.tube(f(x,.013,.336),f(x,top,.336),.042,c,finish);
        for(const y of [.54,1.9,top-.38])st(x,y,.331,.16,.087,.17,ink,finish);
      }
    }
    k.emit(wall(0,0,1.3),ice,4,.19);
    return;
  }
  const diner=food.has(id),tech=machines.has(id),office=id===concourse;
  const lightColor=diner?warm:tech?ice:office?0xc2dcff:accent;
  const header=office?top-.28:diner?top-.56:top-.82;
  const overhang=full?(office ? .754:tech ? .527:diner ? .706:.61):.52;
  const z=overhang;
  const tint=diner?0x612616:tech?0x28404d:office?0x232f40:iron;
  const lintelH=h-header;
  st(0,h-lintelH*.5,.104,w-.2,lintelH,.35,tint);
  st(0,header,z*.45,w-.11,.157,z*1.1,office?rim:tint);
  st(0,header-.087,z*.84,w*(diner ? .79:.44),.039,.071,lightColor,light(3.8));
  if(!office) {
    const scale=Math.min(.89,lintelH*.82),board=Math.min(w*.66,scale*4.54);
    const align=diner?-.152:tech ? .105:-.023;
    sign(w*align,header+.53*lintelH,.293,board,scale,'shop'+bay,diner?1.14:.94);
  }
  if(!full){
    if(occupied)for(const s of [-1,1]){
      st(s*.167,1.014,.172,.031,.573,.132,rim,finish);
      st(s*w*.293,.961,.112,.398,.039,.076,rim,finish);
    }
    k.emit(wall(0,.53,1.91),lightColor,7.9,.56);
    return;
  }
  k.emit(wall(0,.72,1.78),lightColor,diner?8.8:7.1,diner ? .93:office ? .47:.71);
  // The lintel edges and brackets change profile at each lease.
  for(const s of [-1,1]){
    st(s*(w/2-.26),header-.08,z*.49,.064,.17,z,rim,finish);
    k.beam(f(s*(w/2-.26),header-.59,.02),f(s*(w/2-.26),header-.13,z*.83),.037,rim,finish);
  }
  if(diner) {
    // Open counter. Translucent divider, timber fascia, menu and
    // hand-blown pendant lights are all modelled below the shared awning.
    const cx=-.112*w,cw=.64*w;
    st(cx,.516,.27,cw,1.03,.56,0x4c241d,{...timber,layer:'street'});
    st(cx,1.065,.36,cw+.15,.074,.73,0xb77e51,{...timber,layer:'street'});
    st(cx,.924,.559,cw-.06,.03,.027,warm,light(2.8));
    for(let j=0;j<17;j++)st(cx+cw*((j+.5)/17-.5),.531,.57,.055,.753,.038,0xba7458,finish);
    const ht=Math.min(1.03,header*.36);
    for(const s of [-1,1])st(cx+s*cw*.48,1.16+ht*.43,.52,.056,ht,.081,rim,finish);
    k.panel([f(cx-cw*.48,1.12,.52),f(cx+cw*.48,1.12,.52),f(cx+cw*.48,1.08+ht,.52),f(cx-cw*.48,1.08+ht,.52)],0xd5c7a8,{material:'glass',layer:'detail'});
    for(let j=0;j<6;j++){
      const x=cx+cw*(j/7-.34);
      k.block(f(x,1.19,.273),[.29,.18,.082],j%2?0xc1a883:0x994534,yaw,{shape:'pot',...finish});
      k.block(f(x,1.276,.273),[.26,.017,.073],j%2?0xb76b34:0x8c5e2f,yaw,{shape:'rod',...finish});
    }
    for(let j=0;j<5;j++){
      const x=cx+cw*(j/5-.38),l=.36+(j%2)*.17;
      st(x,header-l*.5,z*.77,.024,l,.025,ink,finish);
      k.block(f(x,header-l,z*.77),[.48,.57,.083],j%2?0xfd562e:paper,yaw,{shape:'crown',...light(1.4,'detail')});
      st(x,header-l-.27,z*.77,.136,.048,.13,ink,finish);
    }
    const r=right-1.05;
    st(r,1.38,.172,1.67,2.76,.265,0x412627);
    sign(r,1.79,.316,1.15,1.15,id===4||id===23?'machine2':'machine3',1.05);
    for(let j=0;j<8;j++){
      const x=cx+cw*((j+.5)/8-.5);
      const col=j%4!==0?0x9e3e25:0xe0be92;
      st(x,header-.163,z,cw/8-.038,.285,.066,col,finish);
    }
  }else if(id===21) {
    // Port Express. A bank of mixed-height collection doors, barcode
    // reader and counter make this unit recognisable from the stair.
    const pitch=w*.093,base=left+w*.075;
    st(base+1.5*pitch,1.21,.245,pitch*4+.09,2.42,.48,ink);
    for(let col=0;col<4;col++) {
      const x=base+pitch*col;
      const rows=[4,5,3,4][col],height=2.12/rows;
      for(let j=0;j<rows;j++){
        const y=.114+(j+.5)*height,signal=(col===2&&j===1)||(col===0&&j===3);
        st(x,y,.497,pitch-.027,height-.031,.048,signal?0xe9602b:col<2?0x536572:0x3a4d59);
        st(x+pitch*.34,y,.533,.058,.106,.031,ink,finish);
        st(x-pitch*.25,y+height*.23,.524,.105,.036,.022,signal?paper:warm,finish);
      }
    }
    st(base+1.5*pitch,2.31,.509,pitch*3.88,.065,.054,accent,light(1.81));
    st(base+4*pitch,1.13,.217,pitch*.91,2.26,.43,0xb84422);
    sign(base+4*pitch,1.37,.443,pitch*.79,pitch*.79,'machine5',1.17);
    st(base+4*pitch,.83,.44,pitch*.57,.077,.08,ink,finish);
    st(w*.31,.531,.166,w*.283,1.061,.33,iron);
    st(w*.31,1.08,.22,w*.317,.061,.48,0xc65429);
    for(const side of [-1,1])st(w*(.31+side*.142),header*.5,.131,.082,header,.113,rim);
    st(w*.31,header-.21,.136,w*.288,.23,.31,ink);
    st(w*.31,header-.34,.24,w*.223,.047,.089,paper,light(2.18));
  }else if(tech) {
    // Facing equipment lockers, a recessed workstation and a ticket terminal.
    const count=Math.max(1,Math.floor(w*(occupied ? .264:.42)));
    for(let j=0;j<count;j++){
      const x=left+.78+j*.89,b=1.86+(j%2)*.27;
      st(x,b*.5,.154,.851,b,.36,j%2?0x485b64:0x616e72);
      st(x,1.19,.339,.68,.57,.04,ink);
      sign(x,1.35,.365,.39,.39,'machine'+[0,1,5,6][(j+id)%4],1.48,'detail');
      st(x,.49,.337,.47,.084,.055,ink,finish);
      st(x,b-.108,.349,.53,.041,.04,accent,light(2.1));
    }
    const ht=header-.2,bx=w*(occupied ? .373:.316),bw=occupied ? .949:1.29;
    st(bx,ht/2,.094,bw,ht,.19,ink);
    sign(bx,ht*.55,.199,bw-.17,Math.min(ht-.24,(bw-.17)*2),'poster'+(occupied?local.poster:id%8),1.23);
    if(occupied){
      for(const s of [-1,1])st(s*.136,1.116,.24,.031,.619,.06,rim,finish);
    }else for(const i of [0,1,2])st(.28+i*.44,ht*.5,.24,.031,ht,.06,0x86e2ff,i===1?nightStrip(1.55,'street'):finish);
  }else{
    const pitch=w/(office?6:5);
    for(let i=1;i*pitch<w-.01;i++)st(left+i*pitch,header*.49,.11,.084,header*.98,.15,iron);
    for(const s of [-1,1]){
      st(s*.154,header*.43,.17,.043,.93,.137,rim,finish);
      if(office)st(s*w*.29,header*.5,.191,.055,header-.12,.054,0x8cd1ff,light(1.78));
    }
    st(0,.94,.096,w-.42,.09,.064,rim,finish);
    if(!office) {
      if(!occupied||id===10||id===16||id===18){
        const x=left+1.05;
        st(x,1.38,.223,1.39,2.76,.08,ink);
        sign(x,1.52,.279,1.19,2.26,'poster'+id%8,1.14);
      }else{
        st(left+.362,header*.5,.113,.131,header,.187,ink);
        st(left+.38,header*.614,.232,.042,1.192,.04,accent,light(1.41));
      }
      if(occupied&&id===12)windowBox(k,f(w*.153,.44,.223),yaw,w*.169,4055*id);
      else if(!occupied||id!==3&&id!==9&&id!==17)windowBox(k,f(w*.3,.44,.223),yaw,w*.29,4055*id);
    }
  }
}

// The four Central Avenue arcades share pier spacing, sill and awning
// heights with the physical arcade kits. Tuck the name plates under the
// awnings, keeping the eye-level glass and the seat fronts unobstructed.
function arcadeFitOut(k,local,atlas,random) {
  const {id,w,h,f:wall,yaw}=local;
  if(id===shutter||id===utilities){shopFitOut(k,local,atlas,true,random);return;}
  const relief=.198,f=(x,y,z)=>wall(x,y,z*relief);
  const waiting=id===concourse;
  const accent=waiting?0x71dbed:atlas.shopColors[id];
  const band=h-.62,datum=band-.83;
  const put=(x,y,z,a,b,c,color,opts=shell)=>k.block(f(x,y,z),[a,b,c*relief],color,yaw,opts);
  put(0,.068,.034,w,.136,.14,iron);
  put(0,h-.41,.112,w,.81,.274,iron);
  put(0,band,.372,w-.026,.139,.669,rim);
  put(0,band-.109,.559,w-.63,.035,.067,0xffe7b1,light(1.78));
  put(0,band-.491,.167,w-.32,.692,.293,ink);
  const tile=waiting?'concourse0':'shop'+id;
  k.sign(f(0,band-.485,.328),waiting?4.65:3.01,.66,yaw,atlas.tiles[tile],{glow:1.34,layer:'street'});
  for(const s of [-1,1]){
    put(s*w*.456,datum*.5,.089,.068,datum,.113,iron);
    put(s*w*.342,band-.48,.326,.93,.058,.033,accent,light(1.49));
    put(s*.143,1.07,.116,.039,.61,.062,rim,finish);
  }
  put(0,.893,.037,w,.046,.074,rim);
  put(0,datum*.5,.038,.051,datum,.086,iron);
  k.emit(wall(0,.22,.87),waiting?ice:food.has(id)?warm:accent,6.73,.66);
}

export function fitStorefronts(k,face,h,full,seed,atlas,market,wall) {
  const {width:w,yaw,f}=face,r=rng(seed*83567);
  const row=layout(face,full,seed,market);
  const secondary=face.returnUnit?(face.returnUnit.side>0?0:row.length-1):-1;
  if(secondary!==-1)row[secondary]=face.returnUnit.lease;
  const arcade=Object.hasOwn(arcades,face.owner),floor=arcade ? .233:.138;
  const sizes=row.map(i=>arcade?1:i===utilities||i===canteen ? .86 : i===concourse ? 1.25 : .94+r()*.21);
  const sum=sizes.reduce((a,b)=>a+b,0);
  let x=-w/2;
  for(const [j,id] of row.entries()){
    const width=sizes[j]/sum*w;
    const center=f(x+width/2,0,0),local=frame(center,yaw);
    const variant=food.has(id)?6:id===concourse||machines.has(id)?7:5;
    const room=(face.occupied||j===secondary||face.returnUnit&&full)&&width>5.55&&h>3.46&&id!==shutter&&id!==utilities;
    if(room){
      const theme=id===teaRoom?'teaRoom':id===canteen?'canteen':food.has(id)?'diner':machines.has(id)?'studio':id===concourse?'lounge':
        id===15||id===20?'bookshop':id===18?'gallery':'showroom';
      inhabitedBay(k,atlas,{f:local,yaw},{theme,width,height:h,owner:face.owner,lease:id,
        depth:face.roomDepth,floor,seed:seed*53+j,
        end:face.ends?.[j===0?-1:j===row.length-1?1:0]});
    }else wall(k,{f:local,width},h,{seed:seed+j*3,variant,count:Math.max(1,Math.round(width/4)),color:0x2c3a47});
    const opening={id,occupied:room,poster:Math.floor(seed*147+j*3)%8,w:width,h:h-floor,f:frame(f(x+width/2,floor,0),yaw),yaw};
    if(arcade)arcadeFitOut(k,opening,atlas,r);
    else shopFitOut(k,opening,atlas,full,r);
    x+=width;
  }
  k.block(f(0,h-.061,.046),[w,.12,.154],rim,yaw,steel);
  return row;
}
