import * as T from '../vendor/three.module.js';
import {TAU} from './mesh-kit.js';
import {cupWrist,handPitchCos,handPitchSin} from './resident-pose.js';

// Outer cloth, second fabric, trousers, lining. The same palette and
// silhouette are used at both distances. All colour constants are sRGB.
const cloth=[
 [0xeeb14c,0x3d3840,0x284458,0xeadbb9], [0x197d80,0xb2e4d1,0x333842,0xdef5e7],
 [0xc3393f,0x562d38,0x302936,0xefd7b1], [0x8cadd0,0x25435f,0x212836,0xebd0b8],
 [0x425376,0xaf7875,0x323345,0xf7e7cb], [0xceb788,0x21706e,0x543f39,0xfaecd2],
 [0xb4522a,0x5a3630,0x364248,0xfed899], [0x735078,0xf3a4a8,0x312f45,0xffdddc],
 [0xf2e2c9,0x56624a,0x58715f,0x976146], [0x3476a3,0xd8ded7,0x253548,0xede5cc],
 [0xce7392,0x5c354b,0x474258,0xefe8d8], [0x446646,0xb99558,0x372e2c,0xf2dbae],
 [0x333341,0x995f4e,0x2e384e,0xc78358], [0xdea789,0x502a37,0x423949,0xffdec2],
 [0x835557,0xe4b788,0x403444,0xffe8bf], [0x23998e,0x353d45,0x263b4b,0xdae4d3]
];
// Recolouring keeps the shared section profiles, props and pose buffers.
// Foreground and simplified versions use the same pair of fabric samples.
const dyes=[
 [0x893f37,0x5a3642,0x313846], [0x515c84,0xde8457,0x372f38],
 [0x718bb5,0x233b52,0x303843], [0xd7c994,0x705753,0x4a3432],
 [0x755444,0xb48765,0x373842], [0x52695a,0xdacb95,0x4c3c36],
 [0x367982,0x273344,0x50534d], [0x375180,0xd4beaf,0x252b3b],
 [0xd37245,0x733e37,0x3b4c5a], [0x792f3f,0xecb668,0x30243a],
 [0x7d9072,0x403544,0x464541], [0xaf8753,0x416054,0x494239],
 [0xe3d1ba,0x8e5637,0x27455a], [0x8e4b5d,0xe7c785,0x423b48],
 [0xc27740,0x2f4651,0x304348], [0x6a578b,0xbeb9d3,0x3d3a51]
];
export const residentLooks=cloth.length;
export const roomFloorGlow=.51;
const hair=[0x241c23,0x24191a,0x562f22,0x836355,0x352522,0x151927,0x2f1c23,0x34252c];
const skin=[0xc28465,0xe3a67c,0xb6704e,0xd69266,0x9c6049,0xf1b38f,0x82523f];
const ink=0x1d2531,white=0xf3ebd8,sole=0xbab8ad,signal=0x71dddb;
const colors=new Map();
function rgb(color){
  if(!colors.has(color))colors.set(color,new T.Color(color).toArray());
  return colors.get(color);
}

const uniforms={
  engineer:0xd47629,runner:0xffe3aa,chef:white,barista:0xf3d5ad,
  staff:0x2a7888,florist:0xeacabc,courier:0xb4482a
};
export function coatColor(role,look,alternate=false){
  if(role==='staff'&&alternate)return 0x64465d;
  return uniforms[role]??(alternate?dyes:cloth)[look][0];
}

// Pack linear colours and lighting once per outfit. Window illumination
// pushes some channels above 1, so normalised bytes would clip highlights.
// Positions and normals stay in floating point for the CPU joint transforms.
function pack(values) {
  const half=new Uint16Array(values.length);
  for(let i=0;i<values.length;i++)half[i]=T.DataUtils.toHalfFloat(values[i]);
  return half;
}

// Garments and accessories are lofted over elliptical sections in bone
// space. A row stores height, half width, half depth and centre offsets.
// Neighbouring section offsets contribute to the surface derivatives.
export function bodyMesh(role,look,near,floor) {
  const p=[],n=[],c=[],secondary=[],fx=[],j=[],i=[];
  const runner=role==='runner',worker=role==='engineer',service=role==='staff';
  const pianist=role==='pianist';
  const food=role==='chef'||role==='barista'||runner;
  const florist=role==='florist',logistics=role==='courier';
  const uniform=worker||food||service||logistics||florist;
  const slim=look%3!==0,round=look%8;
  const cap=worker||service||logistics||(food&&!runner)||(!pianist&&round===6);
  const bag=!uniform&&!pianist&&[0,3,7].includes(round);
  const long=!uniform&&[2,4,5].includes(round);
  const hood=!uniform&&[0,2,7].includes(round);
  const [,cloth2,pants,lining]=cloth[look],coat=coatColor(role,look);
  const accent=worker?0xffdb93:runner?0x2c604f:food?0x70412c:service?0x17455c:florist?0x355b48:logistics?ink:cloth2;
  const face=skin[(look+3)%skin.length],head=hair[look%hair.length];
  const [,inner,trouser]=dyes[look];
  const pigments=new Map([[face,skin[(look+5)%skin.length]],[head,hair[(look+3)%hair.length]],[pants,trouser]]);
  if(!uniform||service){
    pigments.set(coat,coatColor(role,look,true));
    pigments.set(accent,service?0x332d42:inner);
  }
  let joint=0;
  function vertex(x,y,z,nx,ny,nz,color,glow=.89,value=1,rough=.74){
    p.push(x,y,z);n.push(nx,ny,nz);j.push(joint);
    // Window light with a softer return from above the worktop. Local
    // colours carry occlusion under hems, the jaw and the brow ridge.
    const key=Math.max(0,-nx*.534+ny*.774+nz*.365);
    const fill=Math.max(0,nx*.798+ny*.466-nz*.275);
    const side=.664+key*.607+fill*.221;
    const leg=joint>=2&&joint<14?(joint-2)%6:-1;
    const falloff=leg===5 ? .54:leg===4 ? .669:leg===3 ? .823:joint===0 ? .846+.271*y:.972;
    if(color===face&&joint===0)value*=.674;
    if(color===face&&joint===1){
      value*=1.174;
      if(y<-.038)value*=1+Math.max(-.412,(y+.038)*5.5);
      if(z>.067&&Math.abs(x)>.02)value*=1-.152*Math.max(0,1-Math.abs(y-.017)*34.6);
    }
    const tint=rgb(color),other=rgb(pigments.get(color)??color);
    const bounce=side*falloff,product=value*bounce;
    c.push(tint[0]*product,tint[1]*product,tint[2]*product);
    secondary.push(other[0]*product,other[1]*product,other[2]*product);
    fx.push(glow*bounce*.938,rough,.021,0);
  }
  function loft(rows,color,count=near?9:5,glow=.89,profile=null) {
    const first=j.length;
    for(let k=0;k<rows.length;k++){
      const [y,a,b,z=0,x=0,tint=color,v=1]=rows[k];
      const bot=rows[Math.max(0,k-1)],top=rows[Math.min(rows.length-1,k+1)];
      const h=top[0]-bot[0],dz=(top[3]??0)-(bot[3]??0),dx=(top[4]??0)-(bot[4]??0);
      for(let q=0;q<count;q++){
        const s=Math.sin(q*TAU/count),t=Math.cos(q*TAU/count);
        const pt=[x+a*s,y,z+b*t];
        const nx=b*s,nz=a*t,ny=-(nx*(dx+s*(top[1]-bot[1]))+nz*(dz+t*(top[2]-bot[2])))/h;
        const d=Math.sqrt(nx*nx+ny*ny+nz*nz);
        if(profile)profile(pt,s,t,k);
        vertex(...pt,nx/d,ny/d,nz/d,tint,glow,v);
        if(k){
          const o=first+(k-1)*count,l=o+q,r=o+(q+1)%count;
          i.push(l,r,l+count,r,r+count,l+count);
        }
      }
    }
    const last=first+(rows.length-1)*count;
    for(let q=1;q<count-1;q++)i.push(first,first+q+1,first+q,last,last+q,last+q+1);
  }
  function oval(x,y,z,a,b,d,color,count=7,glow=.89){
    loft([[-1,.31],[-.45,.92],[.34,.96],[1,.27]].map(([v,r])=>[y+b*v,r*a,r*d,z,x]),color,count,glow);
  }
  function band(x,y,z,w,h,d,color,count=6,glow=.89){
    loft([[y-h*.5,w/2,d/2,z,x],[y+h*.5,w/2,d/2,z,x]],color,count,glow);
  }
  function patch(points,color,glow=.9) {
    const first=j.length;
    for(const pt of points){
      const nx=joint===1?pt[0]*7.8:0;
      vertex(...pt,nx,0,Math.sqrt(1-nx*nx),color,glow);
    }
    // A mirrored eyelid would otherwise be lit as the back of the face.
    for(let l=2;l<points.length;l++){
      const a=points[0],b=points[l-1],d=points[l];
      if(joint===1&&(b[0]-a[0])*(d[1]-a[1])<(b[1]-a[1])*(d[0]-a[0]))i.push(first,first+l,first+l-1);
      else i.push(first,first+l-1,first+l);
    }
  }
  function rectangle(x,y,z,w,h,color,glow=.9) {
    patch([[x-w/2,y-h/2,z],[x+w/2,y-h/2,z],[x+w/2,y+h/2,z],[x-w/2,y+h/2,z]],color,glow);
  }

  // Cloth uses a rounded rectangular section so the sleeves can swing in
  // front without exposing a gap at the shoulder or cutting the waistband.
  const hem=long?-.097:-.043;
  const waist=slim ? .164:.185,chest=slim ? .185:.201;
  const garment=near?[
    [hem,.214,.169,.006,0,coat,.71],[hem+.026,.21,.161],
    [.086,.183,.138,.001],[.101,waist+.013,.134],[.129,waist+.006,.131],
    [.15,waist+.009,.133],[.199,waist,.126],[.287,chest-.008,.126],
    [.364,chest,.131,.005],[.414,.211,.119],[.446,.223,.104,-.005],
    [.466,.219,.091,-.004],[.483,.173,.091],[.511,.083,.072],[.531,.065,.066]
  ]:[[hem,.208,.159],[.187,waist,.127],[.384,chest,.128],[.461,.226,.102],[.52,.078,.072]];
  function fabric(pt,s,t,row){
    const [,a,b,z=0,x=0]=garment[row];
    pt[0]=x+a*Math.sign(s)*Math.pow(Math.abs(s),.8);
    pt[2]=z+b*Math.sign(t)*Math.pow(Math.abs(t),.8);
  }
  function front(x,y,relief){
    let k=1;
    while(k<garment.length-1&&y>garment[k][0])k++;
    const a=garment[k-1],b=garment[k],t=(y-a[0])/(b[0]-a[0]);
    const axis=q=>(a[q]??0)*(1-t)+(b[q]??0)*t;
    return axis(3)+axis(2)*Math.pow(Math.max(0,1-Math.pow(Math.abs(x)/axis(1),2.5)),.4)+relief;
  }
  function seam(rows,color,relief=.006){
    const start=j.length;
    for(const [y,left,right] of rows){
      for(const x of [left,right])vertex(x,y,front(x,y,relief),0,0,1,color,.85);
      const a=j.length-4;
      if(a>=start)i.push(a,a+1,a+2,a+1,a+3,a+2);
    }
  }
  loft([[-.093,.129,.081],[-.073,.155,.112],[-.042,.18,.119],[.053,.154,.091]],pants,near?9:5);
  loft(garment,coat,near?12:6,.89,fabric);
  loft([[.473,.07,.057,.008],[.523,.063,.062,.012,0,face,.74],[.616,.058,.061,.017]],face,near?9:5);
  if(food||florist){
    loft([[-.154,.215,.173,.017],[-.053,.227,.196,.009],[.058,.222,.182,.007],
      [.125,.206,.164,.005],[.144,.199,.154,.011]],accent,near?12:6);
    loft([[.105,.155,.048,.118],[.211,.129,.045,.115],[.416,.097,.041,.116]],accent,near?8:5);
    if(near){
      for(const s of [-1,1])seam([[.403,s*.082,s*.107],[.445,s*.097,s*.122],[.48,s*.108,s*.136],[.5,s*.085,s*.108]],accent,.019);
      rectangle(0,.029,.194,.154,.094,food?0x935837:0x537553);
      rectangle(.037,.351,.158,.06,.033,lining);
    }
  }else if(near){
    const work=worker||service||logistics;
    if(hood){
      loft([[.343,.126,.057,-.094],[.422,.162,.117,-.067],[.498,.148,.119,-.021],[.537,.118,.108,-.022]],coat,10);
      loft([[.473,.107,.115,.028],[.507,.12,.118,.024],[.538,.095,.104,.011]],accent,10);
      for(const s of [-1,1])seam([[.363,.064*s,.073*s],[.45,.054*s,.062*s],[.489,.057*s,.067*s]],lining,.011);
    }else if(long||work){
      const v=long ? .241:.348;
      seam([[v,-.003,.003],[.372,-.044,.044],[.444,-.061,.061],[.485,-.071,.071]],lining,.011);
      for(const s of [-1,1])seam([[v,s*.003,s*.011],[.384,s*.041,s*.078],
        [.426,s*.046,s*.098],[.449,s*.053,s*.088],[.463,s*.055,s*.111],[.483,s*.06,s*.106],[.513,s*.056,s*.061]],accent,.014);
      if(round===5)loft([[.456,.079,.089,.061],[.511,.113,.106,.028],[.55,.084,.098,.019]],accent);
    }else band(0,.505,0,.175,.046,.172,accent,8);
    if(work||[6,1].includes(round)){
      if(worker)loft([[.307,.213,.165],[.342,.225,.171]],white,12,1.12);
      seam([[.362,.079,.136],[.397,.079,.136]],white,.019);
      seam([[.371,.103,.133],[.387,.103,.133]],service?signal:accent,.021);
    }
    for(const s of [-1,1])seam([[.085,.075*s,.085*s],[.141,.126*s,.139*s]],accent);
    if(!work&&!long&&round!==3)seam(garment.slice(1,-3).map(([y])=>[y,-.005,.005]),accent);
    if(long){
      loft([[.093,waist+.044,.144],[.128,waist+.03,.141]],accent,16);
      rectangle(0,.112,.146,.033,.024,lining);
    }
  }
  if(bag){
    loft(near?[[.013,.14,.049,-.143],[.063,.163,.08,-.154],[.29,.16,.091,-.163],[.405,.106,.064,-.139]]:
      [[.019,.142,.071,-.14],[.338,.133,.082,-.16]],accent,near?9:5);
    if(near){
      band(0,.231,-.245,.217,.027,.031,lining);
      for(const s of [-1,1]){
        const straps=[[.137,.136,.16],[.207,.124,.164],[.327,.122,.164],[.381,.122,.164],
          [.416,.126,.168],[.448,.132,.173],[.473,.129,.163],[.485,.117,.146],[.496,.103,.12]];
        seam(straps.map(([y,l,r])=>[y,l*s,r*s]),ink,.014);
        seam([[.259,.12*s,.161*s],[.284,.121*s,.161*s]],lining,.021);
      }
    }
  }

  // Face centre is a little in front of the neck. Vary the jaw line and
  // carry the crown back over the nape so the profile reads at window scale.
  joint=1;
  const jaw=slim ? .055:.062;
  loft(near?[
    [-.113,.027,.036,.057,0,face,.58],[-.104,.042,.056,.044],[-.085,jaw,.073,.029],
    [-.058,.067,.086,.02],[-.033,.078,.091,.015],[.002,.079,.095,.009],
    [.024,.081,.098,.007],[.064,.082,.098,.001],[.088,.075,.084,-.002],
    [.109,.059,.071,-.003],[.121,.034,.041,-.008]
  ]:[[-.11,.037,.054,.039],[-.046,.072,.093,.012],[.051,.082,.11],[.114,.054,.063]],face,near?16:6,.97);
  if(near){
    for(const s of [-1,1]){
      oval(s*.075,-.012,.004,.013,.023,.016,face,5,.68);
      // Fine wedges follow the cheek plane and fade at road distance.
      const lift=(slim ? .002:0)+(round%3)*.001;
      patch([[s*.014,.009,.105],[s*.031,.014,.099],[s*.046,.009+lift,.089],
        [s*.033,.004,.099],[s*.02,.005,.104]],0xdbc2af,.56);
      patch([[s*.025,.013,.104],[s*.03,.014,.102],[s*.036,.009,.099],
        [s*.032,.004,.101],[s*.026,.005,.103]],0x301f22,.41);
      patch([[s*.013,.009,.106],[s*.03,.016,.104],[s*.048,.009+lift,.09],
        [s*.03,.013,.104]],0x4a2822,.54);
      patch([[s*.027,.011,.105],[s*.031,.011,.104],[s*.029,.008,.105]],0xcdaf8a,.54);
      patch([[s*.013,.026,.106],[s*.033,.03+lift,.101],[s*.053,.023,.083],
        [s*.031,.025+lift,.102],[s*.015,.022,.106]],head,.69);
    }
    loft([[-.044,.009,.007,.105,0,face,.69],[-.038,.015,.012,.109],
      [-.027,.011,.013,.111],[.026,.006,.009,.098]],face,8);
    patch([[-.026,-.059,.102],[-.004,-.062,.108],[.006,-.061,.108],
      [.026,-.058,.102],[.003,-.068,.109]],0x894233,.65);
  }
  if(near)loft([[-.078,.054,.039,-.048],[-.042,.073,.057,-.043],
    [-.01,.083,.073,-.031],[.039,.086,.073,-.021],[.066,.077,.067,-.014]],head,10,.54);
  if(cap) {
    const hat=worker?0xffc749:food?role==='chef'?white:accent:service?ink:coat;
    loft([[.034,.097,.123,-.003],[.059,.097,.125,-.002],[.111,.086,.106],[.136,.062,.072]],hat,near?11:6);
    if(near||!worker)band(0,.044,.064,.19,.015,.237,hat,near?10:5);
    if(near){
      rectangle(0,.083,.114,.05,.021,worker?ink:food?0xac5d32:signal);
      if(service||logistics)band(0,.066,.067,.169,.012,.122,accent,9);
    }
  }else{
    const bob=round===2||round===7,up=round===1||round===5;
    loft(near?[[.021,.088,.112,-.002],[.068,.09,.115,-.001],
      [.103,.083,.105,-.008,.008],[.128,.062,.081,-.011,.01],[.139,.038,.051,-.018,.005]]:
      [[.033,.09,.111],[.106,.081,.096,-.013],[.14,.047,.05,-.021]],head,near?13:6,.56,
      (pt,s,t,k)=>{
        const half=round%2===0?1:-1;
        if(k===0)pt[1]+=.041*t+.013*s*half+.004*Math.sin(11*s+look)+.015*t*Math.abs(s);
        if(k===2||k===3){
          pt[0]+=(.009+.007*t)*half;
          pt[1]+=t*(.021-.004*(round%4))+.004*Math.sin(8*s+look);
        }
      });
    if(bob)loft([[-.158,.103,.076,-.071],[-.058,.095,.099,-.039],
      [.038,.089,.104,-.024],[.09,.078,.092,-.024]],head,near?11:5,.6,
      (pt,s,t,k)=>{if(t>.3)pt[2]-=.046*t;if(k===0)pt[1]+=.034*s;});
    if(up){
      oval(.012,.073,-.106,.054,.057,.063,head,near?8:5,.52);
      if(near&&round===5)oval(.013,-.026,-.139,.033,.109,.034,head,7,.5);
    }
    if(near){
      for(const s of [-1,1]){
        loft([[-.019,.004,.007,.036,s*.074],[.013,.009,.019,.028,s*.079],
            [.059,.016,.033,.024,s*.071]],head,6,.64);
        if(round===4||round===0){
          patch([[s*.011,.025,.111],[s*.055,.027,.098],[s*.069,.018,.086],
            [s*.056,-.008,.096],[s*.024,-.008,.112],[s*.013,.002,.111]],0x2f353b,.57);
          patch([[s*.011,.025,.112],[s*.057,.027,.099],[s*.048,.021,.105],[s*.02,.02,.111]],0x70888d,.91);
          band(s*.073,.021,.041,.006,.006,.103,ink,4);
        }
      }
      if(round===4||round===0)rectangle(0,.017,.113,.024,.005,ink,.47);
      else if(round%2===1){
        patch([[-.063,.063,.077],[-.04,.093,.105],[.031,.075,.109],
          [-.016,.054,.111],[-.036,.044,.101]],head,.63);
        patch([[-.022,.076,.109],[.014,.087,.116],[.056,.056,.089],
          [.048,.033,.091],[.039,.053,.099]],head,.59);
      }
    }
  }

  if(pianist){
    // A narrow, rounded headband bridges the two ear cushions.
    if(near){
      const first=j.length;
      for(let t=0;t<=10;t++){
        const x=Math.cos(t*Math.PI/10),y=Math.sin(t*Math.PI/10);
        for(const [r,z] of [[1,.013],[1,-.017],[0,-.017],[0,.013]]){
          vertex(x*(.094+r*.009),.006+y*(.139+r*.012),-.014+z,x,y,0,ink,.71);
        }
        if(t)for(let q=0;q<4;q++){
          const a=first+(t-1)*4+q,b=first+(t-1)*4+(q+1)%4;
          i.push(a,b,a+4,b,b+4,a+4);
        }
      }
    }
    for(const s of [-1,1]){
      oval(s*.093,.003,-.011,.023,.053,.046,ink,near?6:4,.72);
      if(near)oval(s*.111,.005,-.012,.009,.038,.031,accent,5,.86);
    }
  }

  // Curl each fingertip around the sleeve of the cup. The thumb wraps
  // the opposite side. Local hand Y points against the cup's forward axis.
  function cupFinger(digit){
    const thumb=digit===4,left=thumb?-1:1;
    const high=thumb ? .027:(digit-1.5)*.018;
    const reach=thumb?1.842:1.926-Math.abs(digit-1.76)*.166;
    const start=thumb ? .65:.29;
    const first=j.length;
    function faceTri(a,b,c){
      if(thumb)i.push(a,c,b);else i.push(a,b,c);
    }
    for(let ring=0;ring<4;ring++){
      const t=left*(start+(reach-start)*[0,.39,.8,1][ring]);
      const c=Math.cos(t),s=Math.sin(t);
      const h=high+(thumb ? .005:-.002)*ring/3;
      const radius=.048+h*.119+(thumb ? .003:0)+[.014,.003,.001,.001][ring];
      const thickness=(thumb ? .012:.0089)*(ring===3 ? .66:1);
      for(let k=0;k<4;k++){
        const out=k===0?1:k===2?-1:0,up=k===1?1:k===3?-1:0;
        const r=radius+out*thickness;
        vertex(c*r-cupWrist[0],cupWrist[2]-s*r,h+up*thickness-cupWrist[1],c*out,-s*out,up,face,.81);
        if(ring){
          const l=first+(ring-1)*4+k,r=first+(ring-1)*4+(k+1)%4;
          faceTri(l,r,l+4);faceTri(r,r+4,l+4);
        }
      }
    }
    faceTri(first,first+2,first+1);faceTri(first,first+3,first+2);
    faceTri(first+12,first+13,first+14);faceTri(first+12,first+14,first+15);
  }
  const sneakers=round===1||round===7||round===3;
  for(let side=0;side<2;side++){
    const sleeve=round===1&&!uniform?lining:coat;
    joint=2+side*6;
    loft(near?[[-.032,.043,.045],[.013,.058,.062],[.044,.06,.062],[.054,.057,.059],
      [.089,.063,.066],[.164,.066,.075],[.251,.074,.082],[.298,.067,.071],[.324,.046,.051],[.331,.018,.028]]:
      [[-.03,.049,.056],[.246,.073,.076],[.327,.045,.056]],sleeve,near?7:5);
    if(near&&worker)band(0,.154,0,.136,.063,.135,white,8);
    if(near&&(food||service||round===6)){
      band(0,.186,.066,.067,.042,.021,accent,6);
      band(0,.185,.079,.044,.013,.011,lining,4);
    }
    joint++;
    const rolled=food||florist;
    // The cuff is part of the forearm profile. A separate overlapping
    // cylinder would break through the sleeve at grazing angles.
    const arm=near?(rolled?[
      [-.016,.033,.035,0,0,face],[.056,.04,.042,0,0,face],[.154,.046,.052,0,0,face],
      [.155,.057,.063],[.199,.061,.061],[.215,.058,.063],[.223,.051,.059],
      [.249,.058,.064],[.266,.058,.061],[.292,.038,.043]
    ]:[
      [-.012,.034,.037,0,0,accent],[.008,.043,.043,0,0,accent],[.058,.048,.051,0,0,accent],
      [.062,.046,.047],[.083,.049,.054],[.147,.051,.054],[.176,.047,.051],
      [.225,.056,.063],[.266,.058,.061],[.292,.038,.043]
    ]):[[0,.039,.039],[.214,.05,.056],[.282,.048,.049]];
    loft(arm,near?sleeve:rolled?face:sleeve,near?6:5);
    if(near&&rolled)band(0,.031,0,.089,.021,.091,ink,7,.52);
    if(near&&side&&role==='guest')rectangle(0,.032,.051,.043,.023,ink,.61);
    joint++;
    const open=pianist||role==='guest'||role==='staff'||role==='engineer';
    const hand=side?1:-1;
    loft([[-.102,.019,.038,.006],[-.069,.025,.044,.008],[-.039,.026,.041,.004],[.017,.026,.032]],face,near?8:4,.82);
    if(near&&side&&(role==='drinker'||role==='barista')){
      for(let digit=0;digit<5;digit++)cupFinger(digit);
    }else if(near){
      oval(-hand*.022,-.059,.033,.015,.036,.016,face,5);
      for(let finger=0;finger<4;finger++){
        const z=(finger-1.5)*.0178+.007;
        const reach=(open ? .038:.024)-Math.abs(finger-1.89)*.006;
        const x=(open ? .014:.036)*hand;
        loft([[-.091-reach,.008,.007,z,-x],[-.091,.013,.01,z,-x*.38],[-.074,.012,.011,z]],face,4,.77);
      }
    }
    joint++;
    const cut=round===4||round===5||!slim ? .011:0;
    loft(near?[[-.044,.056,.066],[.017,.071+cut,.077],[.082,.069+cut,.081],[.151,.076+cut,.086],
      [.237,.079+cut,.089],[.343,.087+cut,.097],[.405,.081,.09],[.441,.069,.068]]:
      [[-.032,.068+cut,.079],[.322,.087+cut,.102],[.434,.072,.082]],pants,near?7:5);
    joint++;
    loft(near?[[-.009,.064+cut,.073],[.021,.066+cut,.078],[.047,.061+cut,.067,.005],
      [.089,.065+cut,.073,-.004],[.17,.066+cut,.077,-.011],[.283,.071+cut,.082,-.008],
      [.352,.072+cut,.081,-.004],[.39,.066+cut,.079,.004],[.412,.071+cut,.081,.006],[.47,.063,.073]]:
      [[-.005,.061+cut,.067],[.25,.07+cut,.082],[.46,.064,.074]],pants,near?7:5);
    joint++;
    loft(near?[[.008,.058,.136,.064],[.045,.059,.134,.064],[.064,.055,.124,.067],
      [.083,.056,.087,.032],[.123,.05,.066],[.143,.046,.061]]:
      [[.004,.059,.136,.064],[.061,.056,.129,.062],[.115,.051,.068]],sneakers?lining:ink,near?9:5);
    if(near){
      band(0,.014,.065,.121,.021,.279,sneakers?white:sole,9,.72);
      if(sneakers)band(0,.071,.117,.076,.016,.05,accent,6);
    }
  }

  // Hand-held props use the same joint as their grip targets. Luggage
  // remains vertical on its wheels throughout a walk or station turn.
  joint=14;
  function parcel(x,y,z,w,h,d,color){
    loft([[y-h*.5,w/2,d/2,z,x],[y+h*.5,w/2,d/2,z,x]],color,4,.79,
      (pt,s,t)=>{pt[0]=x+(s+t)*w/2;pt[2]=z+(t-s)*d/2;});
  }
  if(role==='reader'||role==='caller'){
    const call=role==='caller';
    parcel(0,0,0,.077,.145,.014,call?0x82979e:ink);
    if(near){
      if(call){
        // The screen faces the ear. A light metal bezel and a side key
        // keep the narrow phone visible against a dark ticket machine.
        rectangle(0,0,.0074,.072,.138,ink,.82);
        parcel(-.039,.022,0,.003,.031,.006,ink);
      }
      rectangle(.019,.042,.008,.026,.033,0x566877);
      rectangle(0,0,-.008,.066,.13,signal,1.73);
    }
  }else if(role==='book'){
    for(const s of [-1,1]){
      parcel(s*.079,0,0,.15,.217,.024,accent);
      if(near){
        rectangle(s*.079,0,-.013,.144,.201,white);
        rectangle(s*.089,.051,.013,.082,.018,lining);
      }
    }
  }else if(role==='drinker'||role==='barista'){
    loft([[-.065,.03,.03],[.066,.046,.046]],white,near?9:5);
    if(near){
      band(0,-.002,0,.082,.056,.082,role==='barista'?0xa75b3e:accent,9);
      band(0,.068,0,.096,.016,.096,ink,9);
    }
  }else if(runner){
    parcel(0,0,0,.384,.022,.237,0x5c392e);
    for(const s of [-1,1])loft([[.012,.039,.039,0,s*.09],[.128,.047,.047,0,s*.09]],white,near?7:4);
    if(near){
      for(const s of [-1,1])band(.09*s,.127,0,.081,.009,.081,accent,8);
      parcel(0,.016,.118,.384,.029,.011,0x9b6847);
    }
  }else if(role==='chef'){
    loft([[-.061,.053,.05],[-.033,.078,.075],[.043,.116,.115]],0x713b2b,near?12:6);
    if(near){
      band(0,.039,0,.236,.017,.236,white,12);
      band(0,.049,0,.199,.009,.199,0xb38042,12);
      for(const s of [-1,1])band(s*.043,.059,.008,.054,.011,.036,s>0?0x6a9138:0xeee6cf);
    }
  }else if(role==='courier'){
    parcel(0,0,0,.37,.263,.242,0xb97847);
    if(near){
      parcel(0,0,0,.047,.267,.245,0xebbc72);
      rectangle(.118,.034,.122,.104,.127,white);
      rectangle(.111,.054,.123,.073,.019,ink);
    }
  }else if(role==='traveler'){
    const caseColor=look%2?0xa55f34:0x355760;
    parcel(0,.292,0,.247,.48,.361,caseColor);
    for(const s of [-1,1]){
      band(.051*s,.683,.016,.014,.389,.017,sole,4);
      for(const t of [-1,1])band(.081*t,.034,.136*s,.039,.062,.059,ink,5);
    }
    parcel(0,.883,.016,.14,.033,.039,ink);
    if(near){
      parcel(0,.423,0,.259,.039,.374,lining);
      parcel(.041,.332,0,.016,.278,.368,ink);
    }
  }else if(role==='florist'){
    loft([[-.139,.035,.035],[.029,.047,.049],[.158,.123,.117]],0xcda874,near?10:6,.85,
      (pt,s,t,row)=>{if(row===2)pt[1]+=.041*s*t;});
    for(let a=0;a<9;a++){
      const s=Math.sin(2.41*a),t=Math.cos(2.41*a),r=(a%3)*.032+.049;
      const x=s*r,z=t*r,y=.243-r*.46+.037*(a%2);
      patch([[x*.47,.116,z*.47],[x-.035*t,y-.018,z+.035*s],[x*1.6,y+.034,z*1.6],
        [x+.027*t,y-.031,z-.027*s]],a%2?0x397b4c:0x668e38);
      if(near||a%2)loft([[y-.058,.006,.006,z*.57,x*.57],[y-.016,.032,.034,z,x],[y+.014,.019,.022,z,x]],
        [0xe85260,0xffc344,0xda7399,0xffead0][a%4],near?4:3,.99);
    }
  }

  // Ground contact is shaded by two projected penumbrae. Their outer
  // vertices match the colour and emissive term of the supporting floor.
  const tint=rgb(floor),steps=near?9:6,contact=j.length;
  function contactShadow(x,y,z,w,d){
    const start=j.length;
    for(let ring=0;ring<3;ring++){
      const radius=ring===2?1:ring===1 ? .513:.218;
      const value=ring===2?1:ring===1 ? .247:.024;
      for(let a=0;a<steps;a++){
        const q=TAU*a/steps;
        p.push(x+Math.sin(q)*w*radius,y,z+Math.cos(q)*d*radius);
        n.push(0,1,0);
        for(const component of tint){
          c.push(value*component);secondary.push(value*component);
        }
        fx.push(roomFloorGlow,.65,.17,0);j.push(joint);
        if(ring){
          const o=start+(ring-1)*steps,l=o+a,r=o+(a+1)%steps;
          i.push(l,l+steps,r,r,l+steps,r+steps);
        }
      }
    }
    for(let a=1;a<steps-1;a++)i.push(start,start+a,start+a+1);
  }
  if(role==='traveler')contactShadow(0,.0011,0,.199,.267);
  for(joint=15;joint<=16;joint++)contactShadow(0,joint===15 ? .0021:.00158,.047,.243,.362);
  // Lower rings are sufficient to locate the body's support point during
  // a seated lean. Store the small profile once per shared outfit.
  // For the pianist, the hand frame exchanges local X and Z and tilts
  // down from the wrist. Cache the exact pad height of the fingertips.
  let handDepth=0;
  if(pianist)for(let v=0;v<contact;v++)if(j[v]===10){
    handDepth=Math.max(handDepth,-handPitchCos*p[v*3]-handPitchSin*p[v*3+1]);
  }
  const seat=[];
  for(let v=0;v<j.length&&j[v]===0;v++)if(p[v*3+1]<-.079)seat.push(p[v*3],p[v*3+1],p[v*3+2]);
  return {
    seat:new Float32Array(seat),handDepth,
    p:new Float32Array(p),n:new Float32Array(n),c:pack(c),
    fx:pack(fx),j:new Uint8Array(j),i:new Uint16Array(i),
    secondary:pack(secondary),contact,vertices:j.length,triangles:i.length/3
  };
}
