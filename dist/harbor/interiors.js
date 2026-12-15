import {windowBox} from './planting.js';
import {whiteKeyHeight,whiteKeyPitch} from './resident-pose.js';
import {coatColor,residentLooks,roomFloorGlow} from './residents-mesh.js';
import {frame,nightStrip,light,steel,timber,rng} from './mesh-kit.js';

// A room cuts a recess into the *rendered* frontage of a closed building.
// Its transparent screen stays on the collider face. All furnishings and the
// full swept volume of each visitor remain on the inaccessible side.
const indigo=0x162232,metal=0x58687a,copper=0xaa5e3d;
const warm=0xffc48c,cool=0x84e6ff,pale=0xd1d6c8;
const shell={layer:'mass',rough:.65,metal:.17};
const near={layer:'detail',...steel},street={layer:'street',...steel};
const themes={
  bookshop:{wall:0x684737,floor:0x714939,edge:0x7d5237,radiance:0xffd290},
  gallery:{wall:0x27515b,floor:0x49666b,edge:0x92f8fb,radiance:0xc7f9ff},
  diner:{wall:0x914424,floor:0x815240,edge:0xe66730,radiance:0xff984d},
  teaRoom:{wall:0x3d6458,floor:0x75604d,edge:0x8cccaf,radiance:0xffd994},
  canteen:{wall:0x823d28,floor:0x795449,edge:0xff854c,radiance:0xffb473},
  lounge:{wall:0x406471,floor:0x515762,edge:0x4dcab6,radiance:0x9ff3ce},
  transit:{wall:0x404c61,floor:0x575964,edge:0xe17945,radiance:0xb0d5fc},
  showroom:{wall:0x594747,floor:0x534643,edge:0xe99251,radiance:0xffdeaf},
  studio:{wall:0x405568,floor:0x485064,edge:0xffad4d,radiance:0x8fe1ff},
  mill:{wall:0x424d55,floor:0x475057,edge:0xf37732,radiance:0x8ee1eb}
};

// An exterior lightbox can be seen alongside a poster through the same
// window. Space matching artwork across neighbouring bays of this build,
// including streets which wrap around the corner. Prefer the tenant's art
// when it is clear, then use the least crowded of the other seven prints.
const hangings=new WeakMap();
export function frontagePrint(k,atlas,id,p) {
  if(!id.startsWith('poster'))return atlas.tiles[id];
  let placed=hangings.get(k);
  if(!placed)hangings.set(k,placed=[]);
  const spacing=23,limit=spacing*spacing,gap=Array(8).fill(limit);
  for(const {at,art} of placed){
    const dx=at[0]-p[0],dz=at[2]-p[2];
    if(Math.abs(dx)>spacing||Math.abs(dz)>spacing)continue;
    gap[art]=Math.min(gap[art],dx*dx+dz*dz+(at[1]-p[1])**2);
  }
  const desired=+id.slice(6);
  let art=desired;
  for(let i=1;i<8&&gap[art]<limit;i++){
    const choice=(desired+i*3)%8;
    if(gap[choice]>gap[art])art=choice;
  }
  placed.push({at:p,art});
  return atlas.tiles['poster'+art];
}

export function inhabitedBay(k,atlas,face,{owner,theme,width,height,seed,lease=0,floor=.138,depth=3.38,end}){
  const {yaw}=face,center=face.f(0,floor,0),f=frame(center,yaw);
  const w=width,h=height-floor,d=depth,color=themes[theme];
  const random=rng(Math.floor(seed*21603));
  const put=(x,y,z,a,b,c,mat,props=street)=>k.block(f(x,y,z),[a,b,c],mat,yaw,props);
  const sign=(x,y,z,a,b,id,glow=1,layer='street')=>{
    const p=f(x,y,z);
    k.sign(p,a,b,yaw,frontagePrint(k,atlas,id,p),{glow,layer});
  };
  function person(x,z,role,action,heading=0,walk=0,motion,cue) {
    const id=Math.floor(random()*1048575),neighbours=k.residents.slice(-5);
    let look=id%residentLooks;
    while(neighbours.some(p=>p.look%8===look%8))look=(look+3)%residentLooks;
    const origin=f(x,0,z);
    // Change dyes on repeated cuts across the same street or concourse.
    const twin=k.residents.findLast(p=>p.look===look&&
      Math.abs(p.origin[0]-origin[0])<43&&Math.abs(p.origin[2]-origin[2])<43);
    let dyed=twin?!twin.dyed:!!(id&128);
    // Separate similar coats along entire walking lanes. In the long halls
    // two people can meet even when their starting marks are 10 m apart.
    const original=coatColor(role,look,dyed),alternate=coatColor(role,look,!dyed);
    let penalty=0;
    if(original!==alternate)for(const p of k.residents.slice(-16)){
      if(p.owner!==owner)continue;
      const dx=Math.abs(origin[0]-p.origin[0])-walk*Math.abs(Math.cos(yaw))-p.walk*Math.abs(Math.cos(p.yaw));
      const dz=Math.abs(origin[2]-p.origin[2])-walk*Math.abs(Math.sin(yaw))-p.walk*Math.abs(Math.sin(p.yaw));
      const gap=Math.hypot(Math.max(0,dx),Math.max(0,dz),origin[1]-p.origin[1]);
      if(gap>4)continue;
      const c=coatColor(p.role,p.look,p.dyed);
      const similar=a=>Math.max(0,76-Math.hypot((a>>16)-(c>>16),((a>>8)&255)-((c>>8)&255),(a&255)-(c&255)));
      penalty+=(4-gap)**2*(similar(original)-similar(alternate));
    }
    if(penalty>0)dyed=!dyed;
    k.residents.push({owner,origin,floor:color.floor,yaw,role,action,heading,dyed,
      walk,seed:id,look,motion,cue,opening:{x,depth:-z,width:w,height:h,roomDepth:d,side:end?.side}});
  }
  function couple(x,z,a,b){
    const cue=random()*7.61;
    person(x-.614,z,a,'look',1.193,0,'talk',cue);
    person(x+.614,z-.042,b,'look',-1.247,0,'listen',cue);
  }
  const transit=theme==='transit',mill=theme==='mill',food=theme==='diner';
  const restaurant=theme==='teaRoom'||theme==='canteen';
  const glassTint=food||restaurant?0xe1b59a:transit?0x94b9ce:0x9ccdd9;
  // Surfaces which seal the recess persist even when the fittings are culled.
  put(0,-floor/2,-d/2,w,floor,d,color.floor,{...shell,glow:roomFloorGlow});
  put(0,h-.069,-d/2,w,.14,d,metal,shell);
  put(0,h*.5,-d-.03,w,h,.08,color.wall,{...shell,glow:.42});
  for(const s of [-1,1])if(end?.side!==s)put(s*(w/2-.054),h*.5,-d/2,.108,h,d,metal,shell);
  if(end)cornerRoom({k,f,yaw,put,person,end,atlas,w,h,d,theme,lease,tint:glassTint});
  const pane=(x,y)=>f(x,y,.012);
  const bays=Math.max(2,Math.round(w/(transit?2.44:3.1)));
  // Set the etched seams of the less reflective interior screen directly on
  // the transoms. The glass remains on the actual body face at grazing angles.
  const u=bays/.518,v=1/.273;
  k.mesh('glass',[pane(-w*.5,0),pane(w*.5,0),pane(w*.5,h),pane(-w*.5,h)],
    [[0,0],[u,0],[u,v],[0,v]],glassTint,[0,.13,.27,11],'structure');
  for(let j=0;j<=bays;j++){
    const x=-w*.5+w*j/bays;
    put(x,h*.5,-.041,transit ? .049:.054,h,.098,indigo,{...steel,layer:'structure'});
    if(j%2)put(x,h*.5,-d+.095,.16,h,.19,metal,street);
  }
  const top=transit?Math.min(2.92,h-.22):Math.min(h-.33,mill?3.39:2.82);
  put(0,top,-.62,w-.23,.183,.98,indigo,street);
  put(0,top-.094,-.72,w-.41,.048,.16,color.radiance,light(3.2));
  put(0,top-.15,-d+.12,w-.27,.081,.17,color.radiance,light(2.93));
  put(0,.29,-d+.09,w-.29,.34,.21,indigo);
  put(0,.44,-d+.23,w-.36,.05,.068,color.edge,light(1.54));
  if(restaurant)return diningRoom({k,f,yaw,put,sign,person,w,d,color,tea:theme==='teaRoom'});
  if(transit)return transitRoom({put,sign,person,couple,w,d,h,seed});
  if(theme==='bookshop'){
    const count=Math.max(2,Math.round((w-.52)/2.26)),bay=(w-.52)/count;
    const spines=[0x4b9089,0xf4915c,0xffddaf,0x517095,0xca3f34,0x537759,0x664849,0xe6b952];
    for(let j=0;j<count;j++){
      const x=bay*(j+.5-count/2);
      if(j===1){
        sign(x,1.67,-d+.246,bay*.88,.58,'shop'+lease,1.22);
        for(let n=0;n<2;n++){
          const y=.615+n*.334;
          put(x,y,-d+.291,bay*.92,.053,.42,copper);
          for(let t=0;t<5;t++)put(x+bay*.178*(t-2),y+.15,-d+.33,.23,.27,.087,spines[t+1],near);
        }
        continue;
      }
      for(const s of [-1,1])put(x+s*bay*.478,1.35,-d+.244,.055,1.82,.408,0xa57c58);
      put(x,1.36,-d+.124,bay*.95,1.83,.17,0x351d1d);
      for(let row=0;row<=4;row++){
        const y=.493+.434*row;
        put(x,y,-d+.305,bay*.936,.049,.418,0x896049);
        if(row===4)continue;
        const n=8+Math.floor(3*random()),pitch=bay*.881/n;
        for(let m=0;m<n;m++){
          const tall=.223+random()*.154;
          put(x+pitch*(m+.5-n*.5),y+.024+tall*.5,-d+.335+random()*.053,
              pitch*.87,tall,.185,spines[Math.floor(random()*spines.length)],{layer:'detail',glow:.27});
        }
      }
      put(x,2.29,-d+.49,bay*.94,.037,.042,0xffc880,light(1.87));
    }
    person(-w*.204,-2.177,'guest','look',2.91);
    person(w*.261,-.697,'book','look',-.326);
    person(0,-1.46,'guest','walk',0,w*.5-(end?1.726:1.02));
    return;
  }
  if(theme==='gallery'){
    // A suspended double loop above a dark plinth, visible between two lightboxes.
    const xSpan=Math.min(1.34,w*.162),z=-d+.883;
    put(0,.336,z,xSpan*2.1,.673,1.05,indigo);
    put(0,.689,z,xSpan*2.13,.073,1.07,metal);
    put(0,.555,z+.535,xSpan*1.84,.034,.04,color.edge,light(2.52));
    for(const s of [-1,1]){
      const x=w*.336*s;
      put(x,1.57,-d+.195,w*.17,2.25,.2,indigo);
      sign(x,1.57,-d+.304,Math.min(1.37,w*.16),2.08,s>0?'poster2':'poster7',1.21);
      const loop=[];
      for(let n=0;n<=28;n++){
        const t=Math.PI*n/14;
        loop.push(f(xSpan*Math.cos(t),1.51+.752*Math.sin(2*t+.61*s),z+.29*Math.sin(t)+.122*s));
      }
      k.polyline(loop,.063,s<0?0xff733d:0x90edef,nightStrip(3.1,'street'));
      for(const i of [4,18]){
        const tip=loop[i],ropeTop=[tip[0],center[1]+h-.085,tip[2]];
        k.beam(tip,ropeTop,.018,metal,street);
      }
    }
    person(-w*.337,-1.802,'guest','look',2.81);
    person(w*.352,-1.852,'reader','phone',-2.71);
    person(0,-.759,'guest','walk',0,w*.5-1.11);
    return;
  }
  if(theme==='showroom'){
    const accent=atlas.shopColors[lease];
    const travel=lease===3||lease===9||lease===17;
    if(travel||lease===10){
      arrivalDesk({w,d,put,sign,lease,accent});
    }else{
      sign(-w*.211,2.13,-d+.187,w*.388,.74,'shop'+lease,1.07);
      merchandise({k,f,yaw,w,d,lease,put,sign,accent});
    }
    const demo=lease===12&&end?.side===1;
    const desk=w*(demo ? .153:.289),clearance=w*(demo ? .181:.286);
    put(desk,.482,-.442,clearance,.966,.47,indigo);
    put(desk,.97,-.442,clearance+.081,.077,.54,accent,street);
    put(desk-.118,1.2,-.429,.471,.31,.112,metal,near);
    const florist=lease===19;
    person(w*(demo ? .151:.233),-1.287,florist?'florist':'staff','serve',-.23);
    if(travel||lease===10){
      person(-w*.186,-.785,travel?'traveler':'drinker','look',.812);
      person(0,-2.054,'guest','walk',0,w*.5-(end?1.726:1.209));
    }else{
      const shopper=lease%2?'reader':lease===12?'book':'guest';
      person(-w*.215,-2.084,shopper,shopper==='reader'?'phone':'look',lease===12?1.87:2.72);
      person(-w*.172,-.808,florist?'guest':lease%2?'guest':'drinker','walk',0,w*(demo ? .237:.306)-.716);
    }
    return;
  }
  if(food){
    put(0,.54,-2.93,w-.41,1.08,.68,indigo);
    put(0,1.11,-2.97,w-.34,.084,.78,metal);
    for(let j=0;j<3;j++){
      const x=(j-1)*w*.277;
      put(x,1.84,-d+.18,w*.248,.94,.16,0x381929);
      if(j===1)sign(x,1.84,-d+.271,w*.22,.61,'shop'+lease,1.28);
      else if(j===0)sign(x,1.84,-d+.271,.94,.89,lease===4||lease===23?'machine2':'machine3',1.23);
      else{
        for(let n=0;n<4;n++){
          const u=x+(n-1.5)*.27;
          put(u,1.84,-d+.295,.183,.74,.057,n%2?0xe6c49b:0xa24a2e,{...near,glow:.41});
          put(u,2.08,-d+.327,.13,.085,.021,n%2?indigo:pale,near);
        }
      }
      for(let a=-2;a<=2;a++){
        const c=a%2?copper:pale;
        k.block(f(x+a*.238,1.251,-2.88),[.167,.202,.167],c,yaw,{shape:'pot',...near});
      }
    }
    put(-w*.101,.953,-.221,w*.602,.279,.397,indigo);
    put(-w*.101,1.064,-.252,w*.611,.091,.461,metal);
    const drinks=lease===8||lease===2;
    person(-w*.251,-.911,drinks?'barista':'chef','serve',.124);
    person(w*.084,-.986,drinks?'drinker':'barista',drinks?'look':'serve',-.34);
    person(0,-1.873,'guest','walk',0,w*.5-(end?1.726:1.03));
    return;
  }
  if(mill||theme==='studio'){
    // Operators face the counter with a lit workbench behind the window.
    put(-w*.15,.48,-.37,w*.57,.96,.51,metal);
    put(-w*.15,1,-.37,w*.59,.068,.61,indigo);
    put(-w*.15,.87,-.097,w*.55,.05,.052,color.edge,light(2.1));
    if(lease===21){
      sign(0,2.28,-d+.09,3.39,.81,'concourse3',1.19);
      for(let level=0;level<2;level++){
        const y=.80+level*.47;
        put(0,y,-d+.296,w*.57,.06,.51,metal);
        for(let i=0;i<8;i++){
          const x=(i-3.5)*w*.069,b=.247+.15*((level*2+i*3)%7)/6;
          put(x,y+b/2+.03,-d+.263,w*.061,b,.425,i%2?0xab6e3d:0xc58454,{...near,glow:.55});
          put(x,y+b/2+.03,-d+.48,.051,b,.025,i%2?0x884a28:0xf5c08b,near);
          put(x-.085,y+b*.73,-d+.49,.089,.058,.017,pale,near);
        }
      }
    }else{
      const screens=Math.max(2,Math.floor(w/2.42));
      for(let j=0;j<screens;j++){
        const x=(j-(screens-1)*.5)*1.27;
        put(x,1.55,-d+.12,1.19,1.65,.22,indigo);
        sign(x,1.65,-d+.236,1,1.3,'machine'+(j%2?0:5),1.45);
        put(x,.79,-d+.23,1,.085,.32,color.edge,near);
      }
    }
    for(let j=0;j<3;j++){
      const x=w*.32+j*.32;
      k.tube(f(x,.15,-2.68),f(x,top,-2.68),.177,j===1?copper:metal,street);
    }
    for(let j=0;j<2;j++){
      const x=-w*.27+j*w*.24;
      put(x,1.24,-.55,.66,.39,.078,indigo);
      put(x,1.11,-.55,.061,.23,.121,metal);
      put(x,1.24,-.507,.56,.28,.011,0x54818a,near);
    }
    const parcel=lease===21;
    person(w*(mill?-.214:parcel ? .041:-.128),-1.289,mill?'engineer':'staff','serve',.179);
    person(w*(parcel ? .237:.199),-.964,parcel?'courier':'reader',parcel?'look':'phone',-.312);
    person(0,-2.013,mill?'engineer':'guest','walk',0,w*.5-(end?1.726:1.187));
    if(mill){
      sign(0,3.89,.046,4.4,1.01,'node17',1.13);
      put(0,3.71,-.074,w-.13,1.78,.122,indigo);
    }
    return;
  }
  // The procession passes between the seating and the two foreground
  // groups. Seated heels project toward the glass into a dedicated footwell.
  put(0,.203,-2.69,w*.829,.406,.561,indigo);
  put(0,.418,-2.69,w*.843,.087,.626,0x996040,{...timber,layer:'street'});
  put(0,.839,-2.994,w*.841,.82,.118,0x546666,street);
  for(const s of [-1,1]){
    sign(s*w*.22,1.94,-d+.19,w*.371,.78,'concourse'+(s===1?0:2),1.16);
    put(s*w*.41,1.48,-d+.12,.067,1.95,.18,color.edge,light(1.96));
    put(s*w*.367,.568,-2.633,.06,.28,.047,metal,near);
    put(s*w*.367,.701,-2.673,.092,.065,.341,metal,near);
  }
  const group=Math.floor(seed*1081)%3;
  person(-w*.247,-2.66,group===2?'book':'reader','seated',.167);
  person(w*.181,-2.66,group===1?'reader':'drinker','seated',-.273);
  if(group===2)person(-.143,-2.66,'guest','seated',.196);
  if(group===1&&w>7){
    couple(w*.157,-.632,'guest','drinker');
  }else{
    const traveller=group===2;
    person(-w*.282,traveller?-.584:-.658,traveller?'traveler':'caller',traveller?'look':'phone',traveller ? .463:.552);
    if(w>8.1)person(w*.234,-.691,'guest','look',-.392);
  }
  person(0,-1.566,'guest','walk',0,w*.5-(end?1.726:1.098));
}

// Rows of window tables face each other across the aisle. Guests at the
// same table share a conversational cue. The server follows a separate
// lane between the chair backs and the preparation counter.
function diningRoom({k,f,yaw,put,sign,person,w,d,color,tea}){
  const side=tea?1:-1,upholstery=tea?0x486d63:0x894129;
  const wood=tea?0xbc865c:0x94502e,trim=tea?0x867655:0x653425;
  const bowl=(x,y,z,r,b,c,material=near)=>k.block(f(x,y,z),[r,b,r],c,yaw,{...material,shape:'pot'});
  const menu=tea?'machine3':'machine2';
  const table=(s)=>{
    const x=s*w*.26,z=-.827,cue=(s*side+1)*2.41+.136*w;
    put(x,.049,z,.237,.098,.336,indigo);
    put(x,.393,z,.081,.622,.083,metal);
    put(x,.72,z,.743,.064,.759,wood,timber);
    put(x,.777,z-.034,.431,.049,.273,trim,near);
    bowl(x-.097,.85,z-.041,.117,.097,pale);
    bowl(x+.086,.858,z-.034,.143,.111,indigo);
    bowl(x+.087,.921,z-.033,.107,.018,metal);
    for(const dir of [-1,1]){
      const at=x+.842*dir,angle=-dir*1.492;
      put(at,.202,z,.506,.404,.71,trim);
      put(at,.429,z,.564,.064,.712,upholstery);
      put(at+.341*dir,.601,z,.096,.963,.727,upholstery);
      put(at+.341*dir,1.085,z,.113,.034,.73,wood);
      if(s*side<0&&dir===side){
        if(tea)person(at,z,'reader','seated',angle);
        continue;
      }
      const drink=dir===-side;
      person(at,z,drink?'drinker':'guest','seated',angle,0,drink?'listen':'talk',cue);
    }
    const shade=tea?0xffdb93:0xff7d45;
    put(x,2.512,z,.031,.419,.031,indigo);
    bowl(x,2.151,z,tea ? .544:.403,tea ? .284:.421,shade,light(1.52));
    for(const t of [-1,1])bowl(x,2.151+t*(tea ? .133:.204),z,t===1 ? .539:.395,.021,trim);
    bowl(x,2.151-(tea ? .161:.214),z,.314,.027,pale,light(3.63,'detail'));
  };
  table(-1);table(1);
  // Continuous service ledge and a shallow rack on the rear wall.
  put(0,.485,-2.42,w-.495,.972,.319,trim);
  put(0,1.006,-2.426,w-.382,.102,.38,wood,timber);
  put(0,.934,-2.248,w-.594,.034,.044,color.radiance,light(1.94));
  put(0,2.314,-d+.121,w-.329,.556,.214,indigo);
  for(const s of [-1,1]){
    const x=s*w*.251;
    put(x,1.486,-d+.178,w*.316,.058,.274,wood);
    put(x,1.477,-d+.322,w*.297,.019,.032,color.radiance,light(1.16,'detail'));
    for(let i=-3;i<=3;i++){
      const at=x+i*.267,h=.268+.037*((i+s+6)%3);
      const ceramic=i%2===0?0x975938:0xe5d2a9;
      bowl(at,1.515+h*.5,-d+.171,.163,h,ceramic,{...near,glow:.472});
      put(at,1.684,-d+.254,.089,h*.459,.011,i%2===0?pale:upholstery,near);
      put(at,1.519+h,-d+.171,.158,.018,.149,trim,near);
    }
    sign(x,2.313,-d+.241,w*.242,.471,'shop'+(s===1?tea?8:2:tea?2:4),.997);
    for(let j=-1;j<=1;j++)bowl(x+j*.222,1.171,-2.437,.107,.228,pale,{...near,glow:.39});
  }
  sign(0,2.292,-d+.247,.446,.446,menu,1.26);
  person(-side*w*.037,-2.946,tea?'barista':'chef','serve',side*.219);
  person(0,-1.686,tea?'runner':'chef','walk',0,w*.5-1.193);
}

// A glazed return has two physical walls facing the street. Keep the entire
// window seat, counter and guest on the inside of the owner's contact box.
function cornerRoom({k,f,yaw,put,person,end,atlas,w,h,d,theme,lease,tint}){
  const {side,corner}=end,z=-(d+corner)*.5,span=d-corner;
  const edge=w*.5+corner,axis=yaw+side*Math.PI/2;
  const wall=frame(f(side*edge,0,z),axis),framing=atlas.shopColors[lease]||0x6ae0e3;
  const top=2.79;
  const fit=(u,v,a,b,c,thickness,color,opts=street)=>k.block(wall(u,v,a),[b,c,thickness],color,axis,opts);
  const p=span*.5,u=1/.518,v=1/.273;
  k.mesh('glass',[wall(-p,0,.012),wall(p,0,.012),wall(p,top,.012),wall(-p,top,.012)],
    [[0,0],[u,0],[u,v],[0,v]],tint,[0,.13,.27,11],'structure');
  fit(0,(h+top)*.5,.001,span,h-top,.137,indigo,shell);
  fit(0,.142,.009,span,.284,.124,metal,shell);
  fit(0,top-.018,.026,span,.164,.166,metal);
  fit(0,top-.109,.051,span-.18,.034,.058,framing,light(2.74));
  for(const s of [-1,1])fit(s*(p-.037),top/2,.011,.067,top,.086,indigo,shell);
  fit(side*.934,top/2,.016,.039,top,.071,indigo);
  for(const s of [-1,1])fit(s*1.138,.961,.018,.076,.048,.026,metal,near);
  if(lease>=0){
    // Keep the 96 px emblem inside its printed keyline. The tile already
    // has a two-pixel inset around its original 512 by 128 px artwork.
    const [a,b,c]=atlas.tiles['shop'+lease].uv;
    const logo={uv:[[16,15],[112,15],[112,111],[16,111]].map(([x,y])=>
      [a[0]+x*(b[0]-a[0])/508,a[1]+y*(c[1]-a[1])/124])};
    k.sign(wall(0,top+.561,.087),.813,.813,axis,logo,{layer:'street',glow:1.32});
    for(const s of [-1,1])fit(s*.976,top+.561,.082,.83,.039,.023,framing,light(1.49));
  }else k.sign(wall(0,top+.534,.08),2.81,.728,axis,atlas.tiles.concourse0,{layer:'street',glow:1.26});

  // Continue the structural sill through the chamfer allowance.
  put(side*(edge-corner*.5),-.069,z,corner+.003,.138,span,metal,shell);
  put(side*(edge-corner*.5),h-.061,z,corner+.003,.122,span,metal,shell);
  const seat=theme==='bookshop'||theme==='diner'||lease===12||lease===9;
  const px=side*(w*.5-.816),pz=-1.634;
  if(seat){
    put(px,.216,pz,.142,.427,.142,metal);
    put(px,.419,pz,.439,.084,.437,0x916147);
    put(px,.044,pz,.341,.088,.341,indigo);
    if(lease===12){
      const heading=side*Math.PI*.5;
      studioKeys(k,frame(f(px,0,pz),yaw+heading),yaw+heading);
      person(px,pz,'pianist','seated',heading);
      return;
    }
    put(side*(w*.5-.087),.786,-1.319,.356,.067,2.181,0xc38553);
    for(const t of [-.49,-2.236])put(side*(w*.5-.036),.511,t,.133,.483,.133,metal);
    person(px,pz,theme==='bookshop'?'book':'drinker','seated',side*1.443);
  }else{
    const role=lease===21?'caller':lease===7?'reader':lease===10?'drinker':lease===14?'caller':'guest';
    person(px,pz,role,role==='reader'||role==='caller'?'phone':'look',side*1.191);
  }
}

// A 61-key demonstration instrument in the record shops. Coordinates are
// relative to the player. The 746 mm key plane is shared with the wrist IK.
function studioKeys(k,f,yaw){
  const place=(x,y,z,a,b,c,color,opts=street)=>k.block(f(x,y,z),[a,b,c],color,yaw,opts);
  const wood=0x996241,black=0x101a21,paper=0xf7e6c6;
  for(const s of [-1,1]){
    const x=.617*s;
    place(x,.332,.563,.063,.664,.291,metal);
    place(x,.031,.563,.113,.061,.441,indigo);
    place(s*.688,.837,.606,.154,.263,.173,black);
    for(const [y,r] of [[.786,.106],[.902,.059]]){
      k.tube(f(s*.688,y,.496),f(s*.688,y,.525),r,metal,near);
      k.tube(f(s*.688,y,.494),f(s*.688,y,.513),r*.68,black,near);
    }
  }
  place(0,.672,.565,1.584,.071,.427,wood,timber);
  place(0,.705,.543,1.143,.042,.372,black);
  place(0,.735,.643,1.143,.059,.204,metal);
  place(0,.731,.748,.892,.008,.014,0xff885e,light(1.41,'detail'));
  const pitch=whiteKeyPitch;
  const porcelain={layer:'detail',rough:.52,metal:.048,glow:.46};
  place(0,.726,.455,.849,.014,.165,paper);
  for(let j=0;j<36;j++){
    const x=(j-17.5)*pitch;
    place(x,whiteKeyHeight-.017,.454,pitch-.0022,.034,.165,paper,porcelain);
    if(j<35&&j%7!==2&&j%7!==6)place(x+.5*pitch,.748,.491,.012,.032,.092,black);
  }
  place(0,.771,.637,.161,.016,.066,0x4ee8ed,light(.985,'detail'));
  for(const s of [-1,1])for(let j=0;j<6;j++){
    const x=s*(.137+.048*j);
    place(x,.768,.616,.032,.022,.041,j===3?0xbd4721:black,near);
    place(x,.768,.682,.032,.023,.041,j===5?0xd48835:black,near);
  }
}

// Enclosed ticket halls share the top datum of the pedestrian bridge.
// A short group in the foreground, a continuous middle lane and seating at
// the rear keep people on separate swept paths, including turns and bags.
function transitRoom({put,sign,person,couple,w,d,h,seed}){
  const slate=0x223342,aluminium=0x72818e,amber=0xffb574,ice=0x93e8ed;
  const route=(Math.floor(seed*41)%3+3)%3;
  const accent=[0x66ceb8,0xff884d,0x80bcef][route],warm=route===1;
  const n=Math.max(3,Math.floor(w/5.2)),bay=w/n;
  const top=Math.min(h-.41,2.64);
  const moduleX=j=>bay*(j+.5-n*.5);
  for(let j=0;j<n;j++){
    const x=moduleX(j);
    if(j%3===1){
      put(x,1.138,-d+.16,2.44,2.276,.17,slate);
      for(const s of [-1,1]){
        put(x+s*.59,1.10,-d+.253,1.138,2.11,.044,aluminium);
        put(x+s*.59,1.49,-d+.285,.914,.716,.028,0x16334b);
        put(x+s*.59,2.136,-d+.292,1.014,.041,.036,accent,light(2.47));
        put(x+s*.107,1.13,-d+.291,.038,.41,.046,slate,near);
        put(x+s*1.004,.004,-1.77,.086,.007,2.49,accent,near);
      }
      put(x,.005,-d+.46,2.14,.007,.26,0xb7a583);
    }else{
      const label=j%2?'concourse'+(j%3):'node'+(j===0?19:20);
      put(x,1.524,-d+.137,4.07,1.061,.111,slate);
      sign(x,1.526,-d+.201,3.88,.935,label,1.07);
      for(const s of [-1,1])put(x+s*1.997,1.524,-d+.217,.054,.91,.051,accent,light(1.93));
    }
    put(x,top-.108,-1.49,bay-.228,.081,.386,slate);
    put(x,top-.151,-1.505,bay-.421,.029,.264,warm?amber:ice,light(1.93));
  }
  if(h>3.8){
    // Tall halls have a clerestory. Tie the light troughs to real beams.
    put(0,top,-1.58,w-.12,.163,1.73,0x425367);
    put(0,top+.067,-2.938,w-.12,.083,.84,slate);
    for(let j=0;j<n;j++){
      const x=moduleX(j);
      put(x,top+(h-top)*.5,-1.226,.047,h-top-.051,.047,aluminium);
      put(x,3.981,-3.062,bay-.277,1.376,.194,0x223649);
      put(x,4.598,-2.966,bay-.476,.052,.106,accent,light(1.76));
    }
  }
  const seat=(id,first,second)=>{
    const x=moduleX(id),spread=.531;
    const z=-2.648;
    put(x,.211,z,2.218,.422,.496,0x303843);
    put(x,.421,z,2.376,.081,.611,0x9d6243);
    put(x,.693,z-.351,2.375,.401,.09,0x4e636e);
    for(const s of [-1,0,1]){
      put(x+s*1.15,.512,z+.138,.069,.332,.053,slate,near);
      put(x+s*1.15,.662,z,.083,.058,.392,aluminium,near);
    }
    if(first)person(x-spread,z,first,'seated',.17);
    if(second)person(x+spread,z,second,'seated',-.23);
  };
  seat(2,route===2?'book':'reader',route===0?null:'guest');
  seat(5,route===1?null:'guest',route===2?'reader':'drinker');
  if(route!==2)person(moduleX(0)+1.183,-2.58,'caller','phone',-.33);
  if(route===2){
    // A sheltered ticket alcove for the eastern entrance. The reader and
    // plinth remain under the glass and inside the blocked volume.
    const x=moduleX(3)-.455;
    put(x,.553,-.543,.413,1.106,.595,slate);
    put(x,1.311,-.444,.492,.677,.254,aluminium);
    sign(x,1.326,-.306,.481,.481,'machine1',1.12);
    put(x+.232,1.117,-.673,.146,.021,.349,accent,light(1.96));
    put(x,.211,-.226,.331,.041,.031,amber,light(1.89));
    person(x+.919,-.701,'guest','serve',-1.53);
    person(.318,-.678,'traveler','look',-1.19);
    person(moduleX(4)+.251,-.747,'caller','phone',.39);
  }else{
    const group=moduleX(warm?4:3);
    couple(group,warm?-.644:-.628,warm?'guest':'drinker','guest');
    person(-group-.147,-.744,warm?'caller':'reader','phone',warm ? .753:-.79);
  }
  const a=w/2-1.19,b=4.45;
  for(const s of [-1,1]){
    const traveler=s===(warm?1:-1);
    person(s*(a+b)*.5,-.737,traveler?'traveler':'guest','walk',0,(a-b)*.5);
  }
  person(0,-1.61,route===1?'courier':'guest','walk',0,w*.5-1.29);
  if(!warm)person(moduleX(6)+.522,-2.52,'guest','look',-2.82);
  // A recessed threshold and train-door alignment marks on the real hall floor.
  put(0,.004,-.218,w-.22,.007,.065,accent);
  put(0,.002,-.304,w-.22,.004,.029,slate);
  put(0,.048,-.012,w-.071,.096,.056,aluminium);
  for(const s of [-1,1]){
    put(s*.122,1.076,-.041,.023,.48,.039,aluminium,near);
    put(s*1.217,1.133,-.023,.061,2.266,.047,slate);
    for(let j=0;j<6;j++)put(s*(.247+j*.165),.967,-.027,.086,.024,.022,0xc5e3df,near);
  }
}

// Keep the main sightline through a reception area unobstructed. A
// timetable, hotel keys or cinema lightboxes replace the stock shelves.
function arrivalDesk({w,d,put,sign,lease,accent}){
  const cinema=lease===10,hotel=lease===9,back=-d+.155;
  if(cinema){
    const span=Math.min(w*.229,1.285);
    for(let j=-1;j<=1;j++){
      const x=w*.261*j;
      put(x,1.546,back,span+.164,2.175,.121,indigo);
      sign(x,1.546,back+.068,span,2.063,'poster'+[7,2,4][j+1],1.07);
      put(x,2.661,back+.04,span+.175,.048,.094,accent,light(1.76));
    }
    return;
  }
  if(hotel){
    put(0,1.573,back,w*.779,1.827,.114,0x41283b);
    sign(-.197*w,1.825,back+.064,w*.319,.596,'shop9',1.13);
    for(let j=0;j<8;j++){
      const x=w*(.028+j*.044);
      for(let i=0;i<4;i++){
        const y=1.213+i*.262;
        put(x,y,back+.091,w*.041,.241,.136,0x84533e,near);
        put(x,y+.017,back+.167,.081,.038,.028,pale,near);
      }
    }
    for(const s of [-1,1]){
      const x=w*.423*s;
      for(let m=-1;m<=1;m++)put(x+m*.062,1.495,back,.031,2.311,.111,
        m===0?accent:copper,m===0?light(2.31):street);
    }
  }else{
    put(0,1.627,back,w*.856,2.102,.164,indigo);
    sign(-.166*w,2.087,back+.088,w*.491,.792,lease===3?'concourse0':'concourse1',1.32);
    sign(.245*w,2.087,back+.092,w*.251,.791,'concourse2',1.23);
    for(let i=-1;i<=1;i++){
      const x=i*.973;
      put(x,1.166,back+.112,.732,1.129,.051,metal);
      sign(x,1.323,back+.145,.574,.574,'machine1',1.15);
      put(x,.819,back+.141,.612,.041,.058,indigo);
    }
  }
  const x=-w*.258;
  put(x,.116,-2.987,1.448,.23,.631,indigo);
  for(let j=-1;j<=1;j++){
    const a=x+j*.442,h=[.533,.706,.446][j+1];
    put(a,.232+h*.5,-2.968,.396,h,.421,j===1?0x90604c:0x375867);
    put(a,.251+h*.5,-2.736,.041,h,.023,pale,near);
    for(const s of [-1,1])put(a+s*.097,.243+h,-2.967,.024,.079,.036,metal,near);
    put(a,.279+h,-2.967,.213,.034,.046,metal,near);
  }
}

// Deeper retail units are identified by their merchandise even at a low
// driving angle. Each display is supported by a shelf or the rear wall.
function merchandise({k,f,yaw,lease,put,sign,w,d,accent}){
  const tint=[accent,0x66819a,0xe8b896,0xce7337,0x46aca3,0xcdc3c1];
  const rack=-w*.217,span=w*.396;
  if(lease===5){
    // Diving cylinders fixed to two cradles, with a shorter pair on a shelf.
    for(const s of [-1,1]){
      const x=s*w*.229,span=w*.369,n=Math.min(7,Math.ceil(span/.46));
      const h=s===1?1.46:1.03;
      put(x,.499,-2.981,span,.087,.488,indigo);
      for(let j=0;j<n;j++){
        const u=x+span*.923*((j+.5)/n-.5),shade=tint[(j+(s>0?1:3))%6];
        const post=(a,b,r,c)=>k.tube(f(u,a,-2.954),f(u,b,-2.954),r,c,near);
        post(.543,h+.543,.253,shade);
        post(.543+h,.579+h,.189,pale);
        post(.579+h,.671+h,.078,metal);
        put(u,h+.653,-2.946,.171,.043,.063,indigo,near);
      }
      for(const y of [.763,1.37])put(x,y,-2.798,span,.094,.056,metal);
    }
    return;
  }
  if(lease===19){
    // The florist's tiered stands reuse the street planters' cutout leaves.
    for(const [j,y] of [.41,1.056].entries()){
      for(const s of [-1,1]){
        const x=rack*s;
        put(x,y,-2.973,span,.068,.521,metal);
        windowBox(k,f(x,y+.178,-2.958),yaw,span*.938,j?1745:4415);
        put(x,y-.042,-2.72,span*.93,.019,.024,0xffd5ae,light(1.76,'detail'));
      }
    }
    return;
  }
  if(lease===16||lease===12){
    for(let j=lease===12?1:0;j<=1;j++){
      const x=w*(.115+.172*j);
      const vinyl=lease===12;
      sign(x,1.51,-d+.17,1.16,2.11,vinyl?'poster3':'poster'+j,vinyl ? .857:1.09);
    }
  }else{
    for(let m=0;m<3;m++){
      const y=.773+m*.483;
      put(-rack,y,-3.039,span,.411,.254,metal);
      for(let j=-2;j<=2;j++){
        const x=-rack+j*span*.184;
        put(x,y,-2.881,span*.178,.362,.129,lease===14?pale:tint[(9+j+m)%6],near);
        put(x,y+.041,-2.813,span*.116,.061,.019,lease===14?0x1a756d:indigo,near);
      }
    }
  }
  if(lease===12){
    // Square sleeves, exposed vinyl and small paper labels.
    const n=Math.max(3,Math.round(span/.493));
    const record=(x,y,z,r,color,glow=.38)=>{
      const points=[],segments=r>.25?32:16;
      for(let j=0;j<segments;j++){
        const t=j*(Math.PI*2/segments);
        points.push(f(x+Math.cos(t)*r,y+Math.sin(t)*r,z));
      }
      k.mesh('panel',points,points.map(()=>[0,0]),color,[glow,.34,.12,0],'street');
    };
    // A framed gold pressing and a brass plaque sit next to the concert poster.
    const at=w*.115,back=-d+.216;
    put(at,1.51,back-.102,1.17,2.11,.174,0x996546);
    put(at,1.51,back-.019,1.10,2.04,.036,0x301f31);
    record(at,1.812,back+.002,.493,0xffde87,1.18);
    record(at,1.812,back+.013,.461,0xbb7027,.74);
    record(at,1.812,back+.025,.425,0xf4b452,.81);
    record(at,1.812,back+.037,.291,0xd18b32,.77);
    record(at,1.812,back+.049,.162,0x351727,.33);
    record(at,1.812,back+.057,.039,0xffbe53,1.37);
    put(at,.916,back+.021,.908,.296,.043,0xd09858,light(.65));
    sign(at,.916,back+.047,.844,.211,'shop12',.83);
    for(let j=0;j<3;j++){
      const y=.716+j*.451;
      put(rack,y-.226,-2.965,span,.033,.424,metal);
      for(let a=0;a<n;a++){
        const x=rack+span*((a+.5)/n-.5),color=tint[(a+3*j)%6],disc=a%2!==j%2;
        put(x,y,-2.897,.397,.393,.089,disc?color:0x283646,near);
        record(x,y,-2.824,.18,disc?0x191723:color);
        record(x,y,-2.81,.053,disc?0xf2b467:0x1c2229);
      }
      put(rack,y-.232,-2.745,span*.956,.019,.024,0xffd5ae,light(1.79,'detail'));
    }
    return;
  }
  let q=0;
  for(let i=0;i<3;i++){
    const y=.61+.39*i;
    put(rack,y,-2.99,span,.04,.48,metal);
    for(let j=0;j<10;j++){
      const h=.23+.037*(q++%3);
      put(w*(-.39+j*.038),y+.02+h*.5,-2.97,w*.031,h,.285,tint[(q*5+i)%6],near);
    }
    put(rack,y-.023,-2.748,w*.388,.024,.029,0xffc48c,light(1.59,'detail'));
  }
}
