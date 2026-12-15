// Airframe hardware. All coordinates are metres except the reusable
// one-metre payload and unit-length rail, scaled at attachment time.
import * as T from './vendor/three.module.js';
import {AIRFRAME_PARTS as dimensions} from './airframe-design.js';
import {Batch,node,turn,PI,tau,sin,cos} from './automotive-mesh.js';

// Shared marking atlas. No design IDs or rounded mass values are painted
// on hardware. The editor owns the full-precision component labels.
function plates(){
  if(typeof document==='undefined')return null;
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=512;
  const c=canvas.getContext('2d');if(!c)return null;
  c.scale(canvas.width/768,1);
  c.fillStyle='#131c28';c.fillRect(0,0,768,512);
  for(const [row,text] of ['FLIGHT   LAB     /    02','LOAD','+ Z'].entries()){
    const y=128*row;
    c.fillStyle='#f5f6f4';c.font='bold 66px Arial, sans-serif';c.textAlign='left';
    c.fillText(text,30,y+88,598);
    c.fillStyle='#ff7828';
    for(let j=0;j<(row?4:1);j++){
      const x=704-57*j;
      c.beginPath();c.moveTo(x-5,y+28);c.lineTo(x+35,y+28);c.lineTo(x+8,y+100);c.lineTo(x-32,y+100);c.fill();
    }
    if(row){
      c.fillStyle='#b0bcca';
      for(let i=0;i<32;i++)c.fillRect(284+i*6,y+40,i%3+2,51);
    }
  }
  c.fillStyle='#e0e6e8';
  for(let i=0;i<16;i++)c.fillRect(19+i*46,424,i%3===0?22:5,52);
  const map=new T.CanvasTexture(canvas);
  map.name='Frame markings';map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}

export function frameMaterials(){
  const metal=(name,color,metalness,roughness,opts={})=>
    new T.MeshStandardMaterial({name,color,metalness,roughness,...opts});
  const map=plates();
  return {
    shell:metal('Ceramic',0xcbd5de,.14,.39),
    orange:metal('Clear orange',0xff671e,.37,.25),
    graphite:metal('Anodised graphite',0x3d495b,.67,.31),
    shadow:metal('Recess',0x10151c,.32,.57),
    alloy:metal('Machined alloy',0xb8c7ce,.86,.245),
    brass:metal('Warm alloy',0xc08145,.79,.31),
    crate:metal('Transit case',0x87949f,.32,.5),
    tag:metal('Plate',map?0xffffff:0x182632,.12,.48,{map}),
    power:metal('Power indicator',0x376976,.08,.195,{emissive:0x48faff,emissiveIntensity:1.2}),
    rear:metal('Aft marker',0xac441c,.21,.23,{emissive:0xff4016,emissiveIntensity:1.2}),
    lamp:metal('Valve indicator',0x234051,.21,.25,{emissive:0x5ae4ff,emissiveIntensity:.57})
  };
}

function tag(batch,m,index,p,width,rot){
  const g=new T.PlaneGeometry(width,width/6),uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setY(i,(3-index+uv.getY(i)*.96+.02)/4);
  batch.add(m.tag,g,p,rot);
}

// A bevelled polygon in the XZ plane. The end caps are separate from
// the rounded edge, so the face stays flat at grazing angles.
function slab(batch,mat,points,y,height,roll){
  const outline=new T.Shape(points.map(([x,z])=>new T.Vector2(x,-z)));
  const depth=height-2*roll;
  const g=new T.ExtrudeGeometry(outline,{depth,bevelSegments:3,bevelThickness:roll,bevelSize:roll});
  g.translate(0,0,-depth*.5);g.rotateX(-PI/2);
  batch.add(mat,g,[0,y,0]);
}
const corners=(x,z,c)=>[[-x+c,-z],[x-c,-z],[x,-z+c],[x,z-c],[x-c,z],[-x+c,z],[-x,z-c],[-x,-z+c]];

function serviceCover(b,m){
  const p=[0,0,-.112],rim=(mat,profile)=>b.add(mat,turn(profile,'y',80),p);
  rim(m.shadow,[[.4,.338],[.4,.37],[.386,.38],[.324,.38]]);
  rim(m.alloy,[[.383,.378],[.378,.392],[.373,.395],[.337,.395],[.334,.391],[.334,.373]]);
  rim(m.graphite,[[.328,.364],[.328,.39],[.309,.405],[.218,.405],[.214,.4],[.214,.386]]);
  b.cylinder(m.shadow,[0,.381,p[2]],.343,.017,'y',72);
  rim(m.orange,[[.213,.38],[.213,.398],[.207,.411],[.198,.411],[.195,.39]]);
  b.cylinder(m.graphite,[0,.396,p[2]],.199,.018,'y',72);
  b.block(m.shadow,[0,.405,p[2]],.306,.018,.111,.009);
  b.block(m.alloy,[0,.414,p[2]],.25,.022,.038,.01);
  for(const s of [-1,1]){
    b.block(m.graphite,[s*.119,.412,p[2]],.048,.024,.084,.008);
    b.cylinder(m.alloy,[s*.119,.423,p[2]],.011,.004,'y',12);
    for(let i=0;i<4;i++)b.block(m.shadow,[s*(.026+.017*i),.424,p[2]],.005,.002,.023,0);
  }
  for(let j=0;j<18;j++){
    const a=tau*j/18;
    b.cylinder(m.shadow,[.355*cos(a),.396,p[2]+.355*sin(a)],.011,.004,'y',12);
    b.cylinder(m.alloy,[.355*cos(a),.399,p[2]+.355*sin(a)],.0075,.005,'y',6);
    if(j%3)continue;
    const strip=(material,r1,r2,lo,hi,h)=>b.grid(material,12,1,(u,v)=>{
      const angle=a+lo+(hi-lo)*u,r=r1+(r2-r1)*v;
      return [r*cos(angle),h,p[2]+r*sin(angle)];
    },[0,1,0]);
    strip(m.shadow,.24,.286,.035,1.009,.406);
    strip(m.brass,.25,.258,.055,.989,.407);
    strip(m.shell,.25,.29,-.012,.012,.407);
  }
}

function shoulder(b,m,s){
  const patch=(mat,points,y,h,r)=>slab(b,mat,points.map(([x,z])=>[x*s,z]),y,h,r);
  patch(m.orange,[[.42,-.96],[.546,-.96],[.763,-.703],[.763,.656],[.546,.956],[.367,.956],
    [.363,.691],[.487,.511],[.487,-.537],[.426,-.7]],.278,.172,.026);
  patch(m.shadow,[[.52,-.62],[.56,-.703],[.715,-.553],[.715,.562],[.62,.658],[.52,.587]],.362,.018,.006);
  // Angled radiator slats and a short handhold on either side of the service ring.
  for(let i=-8;i<=8;i++){
    const z=i*.062;
    b.block(m.graphite,[s*.619,.373,z],.153,.015,.031,.005,[0,s*.225,0]);
    b.block(m.alloy,[s*.619,.381,z+.009],.139,.003,.004,0,[0,s*.225,0]);
  }
  for(const sign of [-1,1]){
    b.block(m.graphite,[s*.543,.363,sign*.798],.109,.022,.18,.01,[0,-s*sign*.48,0]);
    b.cylinder(m.alloy,[s*.543,.376,sign*.798],.032,.009,'y',24);
    b.cylinder(m.shadow,[s*.543,.381,sign*.798],.017,.003,'y',6);
  }
  b.block(m.shadow,[s*.717,.023,0],.041,.32,1.33,.019);
  for(let i=-9;i<=9;i++){
    b.block(m.graphite,[s*.744,.03,i*.06],.039,.24,.023,.006,[.28,0,0]);
  }
  for(const sign of [-1,1]){
    b.block(m.orange,[s*.755,-.006,sign*.675],.09,.416,.103,.025,[-sign*.17,0,0]);
    b.block(m.graphite,[s*.747,-.14,sign*.429],.064,.131,.276,.015);
    b.block(m.alloy,[s*.783,-.135,sign*.429],.013,.033,.17,.005);
    b.pipe(m.orange,[[s*.711,.132,sign*.214],[s*.761,.079,sign*.218],[s*.779,.057,sign*.29],
      [s*.779,.057,sign*.529],[s*.726,-.059,sign*.614]],.009,7,15);
    for(const z of [.307,.473])b.block(m.alloy,[s*.776,.058,sign*z],.031,.034,.019,.004);
    b.rail(m.alloy,[s*.733,-.024,sign*.258],[s*.733,-.024,sign*.618],.011,12);
  }
}

function fascia(b,m,s){
  // +Z has two ice-blue running lights. Both ends leave the middle free
  // for the axial rail and its swivelling clevis.
  b.block(m.graphite,[0,.017,s*1.038],1.087,.39,.057,.026,null,2);
  b.block(m.graphite,[0,.266,s*.991],.551,.092,.018,.008);
  tag(b,m,s>0?0:3,[0,.266,s*1.002],.49,[0,s>0?0:PI,0]);
  for(const side of [-1,1]){
    const x=side*.328,z=v=>s*v;
    b.block(m.alloy,[x,.264,z(.999)],.054,.081,.021,.008);
    b.cylinder(m.shadow,[x,.267,z(1.01)],.015,.004,'z',8);
    b.cylinder(m.alloy,[x,.267,z(1.013)],.009,.003,'z',6);
    b.block(m.shadow,[x,.06,z(1.07)],.413,.18,.049,.022,null,2);
    const lamp=s>0?m.power:m.rear;
    b.block(lamp,[x,.107,z(1.096)],.346,.026,.008,.004);
    b.block(lamp,[x+.122*side,.056,z(1.096)],.104,.012,.006,.002);
    for(const offset of [-.122,-.018]){
      const p=x+side*offset;
      b.cylinder(m.alloy,[p,.032,z(1.094)],.035,.005,'z',24);
      b.cylinder(m.shadow,[p,.032,z(1.097)],.028,.003,'z',24);
      b.cylinder(m.graphite,[p,.032,z(1.099)],.018,.002,'z',20);
    }
    b.block(m.shadow,[x,-.107,z(1.069)],.375,.088,.035,.009);
    for(let i=0;i<10;i++)b.block(m.graphite,[x-.153+.034*i,-.107,z(1.088)],.015,.064,.008,0,[0,0,.23]);
    b.block(m.orange,[side*.508,-.213,z(1.012)],.119,.131,.116,.014);
    b.block(m.alloy,[side*.508,-.22,z(1.074)],.082,.038,.012,.005);
  }
}

export function makeCore(m){
  const b=new Batch(node(null,'Centre module'),'Core',true);
  slab(b,m.graphite,corners(.696,1.004,.204),-.057,.51,.035);
  slab(b,m.shadow,corners(.734,1.018,.2),-.201,.117,.017);
  slab(b,m.graphite,corners(.73,1.022,.189),.142,.115,.019);
  slab(b,m.shell,corners(.688,.986,.204),-.305,.131,.035);
  slab(b,m.graphite,corners(.579,.882,.235),-.375,.08,.017);
  // Cooling cassettes below the centre module.
  for(const z of [-.381,.381]){
    b.block(m.shadow,[0,-.413,z],.833,.019,.663,.008);
    for(const x of [-.332,.332]){
      b.block(m.orange,[x,-.422,z],.088,.006,.578,.003);
      for(const taper of [-.231,.231])b.cylinder(m.alloy,[x,-.424,z+taper],.018,.002,'y',8);
    }
    for(let i=-4;i<=4;i++)b.block(m.crate,[0,-.421,z+.063*i],.482,.008,.021,.003);
  }
  slab(b,m.shadow,corners(.489,.981,.085),.258,.142,.01);
  slab(b,m.shell,[[.317,-.938],[.455,-.584],[-.455,-.584],[-.317,-.938]],.315,.093,.015);
  slab(b,m.shell,[[.455,-.544],[.455,.361],[-.455,.361],[-.455,-.544]],.315,.093,.015);
  slab(b,m.shell,[[.455,.401],[.455,.513],[.34,.693],[.34,.951],
    [-.34,.951],[-.34,.693],[-.455,.513],[-.455,.401]],.315,.093,.015);
  for(const s of [-1,1]){
    shoulder(b,m,s);fascia(b,m,s);
    b.block(m.graphite,[s*.277,.365,.724],.04,.016,.322,.006);
    b.block(m.power,[s*.277,.375,.799],.017,.004,.157,.001);
    for(const z of [-.484,.286,.476]){
      b.cylinder(m.graphite,[s*.383,.362,z],.018,.005,'y',18);
      b.cylinder(m.alloy,[s*.383,.365,z],.013,.006,'y',12);
      b.cylinder(m.shadow,[s*.383,.368,z],.007,.003,'y',6);
    }
    b.block(m.shadow,[s*.521,-.414,0],.071,.019,1.301,.005);
    b.block(m.power,[s*.521,-.423,.499],.025,.004,.216,.001);
    b.block(m.rear,[s*.521,-.423,-.499],.025,.004,.216,.001);
    for(let i=-4;i<=4;i++)b.block(m.alloy,[s*.521,-.423,i*.078],.053,.004,.009,.001);
  }
  serviceCover(b,m);
  tag(b,m,0,[0,.363,-.72],.605,[-PI/2,0,0]);
  tag(b,m,2,[0,.363,.627],.357,[-PI/2,0,0]);
  for(let i=0;i<3;i++){
    const z=.893-.061*i;
    slab(b,m.orange,[[-.08,z-.034],[0,z+.011],[.08,z-.034],[.08,z-.006],[0,z+.041],[-.08,z-.006]],.363,.005,.001);
  }
  return b.finish();
}

export function makeCrate(m){
  const b=new Batch(node(null,'Cargo housing'),'Payload',true);
  b.block(m.graphite,[0,0,0],.951,.959,.95,.091,null,2);
  b.block(m.shadow,[0,.102,0],.976,.043,.975,.019);
  for(const s of [-1,1]){
    b.block(m.crate,[0,s*.473,0],.756,.032,.751,.015);
    b.block(m.crate,[0,-.137,s*.462],.77,.38,.058,.026);
    b.block(m.crate,[s*.464,-.137,0],.06,.38,.777,.024);
    b.block(m.graphite,[0,.25,s*.476],.407,.141,.027,.013);
    b.block(m.alloy,[0,.26,s*.491],.295,.058,.013,.006);
    b.block(m.shadow,[0,.239,s*.499],.209,.021,.002,0);
    for(const x of [-.197,.197])for(const y of [-.294,-.006]){
      b.cylinder(m.graphite,[x,y,s*.492],.016,.007,'z',12);
      b.cylinder(m.alloy,[x,y,s*.496],.009,.006,'z',6);
    }
    // Two full-length transit straps wrap onto the front and back.
    b.block(m.orange,[s*.306,0,0],.086,.998,.968,.027);
    for(const side of [-1,1]){
      b.block(m.orange,[s*.306,0,side*.476],.086,.908,.034,.011);
      b.block(m.alloy,[s*.306,.157,side*.486],.125,.132,.02,.009);
      b.block(m.shadow,[s*.306,.157,side*.4975],.072,.072,.002,0);
      b.block(m.alloy,[s*.306,.158,side*.499],.042,.024,.002,0);
      for(const face of [-1,1]){
        b.block(m.shadow,[side*.401,s*.414,face*.398],.198,.172,.204,.026);
        b.block(m.graphite,[side*.445,s*.432,face*.443],.102,.113,.094,.015);
      }
      b.block(m.shadow,[s*.494,-.129,side*.213],.012,.267,.063,.005,[side*.39,0,0]);
      b.block(m.alloy,[s*.49,.236,side*.21],.017,.162,.106,.008);
    }
    b.block(m.shadow,[s*.487,.237,0],.019,.108,.306,.008);
    tag(b,m,1,[0,-.096,s*.493],.421,[0,s>0?0:PI,0]);
    tag(b,m,3,[0,-.21,s*.493],.262,[0,s>0?0:PI,0]);
  }
  for(const z of [-.261,.263]){
    b.block(m.shadow,[0,.49,z],.371,.014,.113,.006);
    b.block(m.alloy,[0,.496,z],.288,.008,.035,.004);
  }
  tag(b,m,1,[0,.491,0],.453,[-PI/2,0,0]);
  return b.finish();
}

// Reusable telescoping Warren truss. Local +Y runs from bay to module.
// The axial coordinate scales with reach. The four chords stay parallel.
export function makeRail(m){
  const b=new Batch(node(null,'Articulated rail'),'Rail',true);
  b.cylinder(m.shadow,[0,.5,0],.024,1,'y',10);
  for(const x of [-.044,.044]){
    for(const z of [-.044,.044]){
      b.rail(m.graphite,[x,0,z],[x,.49,z],.015);
      b.rail(m.alloy,[x,.49,z],[x,1,z],.011);
    }
    const truss=(a,c)=>b.rail(m.graphite,a,c,.007);
    for(let k=0;k<4;k++){
      const z=k%2===0?.044:-.044;
      truss([x,.065+.223*k,z],[x,.288+.223*k,-z]);
      truss([z,.065+.223*k,x],[-z,.288+.223*k,x]);
    }
  }
  for(const t of [.14,.49,.9]){
    b.block(m.graphite,[0,t,0],.133,.059,.133,.015);
    b.block(t===.49?m.orange:m.alloy,[0,t,0],.136,.025,.136,.009);
  }
  b.block(m.graphite,[0,.052,0],.163,.104,.163,.023);
  b.block(m.graphite,[0,.957,0],.139,.086,.139,.017);
  b.cylinder(m.orange,[.027,.5,.025],.008,.945,'y',8);
  return b.finish();
}

export function makeNozzle(m,kind){
  const b=new Batch(node(null,'Valve and nozzle'),'Jet',true);
  const {lengthM:h,radiusM:r}=dimensions[kind];
  const lathe=(mat,profile)=>b.add(mat,turn(profile.map(([x,y])=>[x*r,y*h]),'y',48));
  // Section outer skin ascends from the exit. The bore runs in reverse
  // and stays visible along the entire inward line of sight.
  lathe(m.graphite,[[.95,-.5],[.956,-.478],[.865,-.352],[.584,-.174],[.567,-.11],
    [.745,-.088],[.797,-.042],[.792,.295],[.757,.365],[.634,.395],[.576,.458],[.501,.482]]);
  lathe(m.shadow,[[.504,-.098],[.529,-.174],[.823,-.395],[.862,-.491],[.891,-.5]]);
  b.cylinder(m.shadow,[0,-.092*h,0],.511*r,.019*h,'y',32);
  lathe(m.brass,[[.527,-.163],[.751,-.331],[.775,-.349],[.797,-.393],[.833,-.449],[.864,-.495]]);
  lathe(m.alloy,[[.864,-.484],[.882,-.5],[.977,-.5],[1,-.493],[.992,-.457],[.959,-.446],[.893,-.465]]);
  lathe(m.lamp,[[.827,-.347],[.872,-.339],[.849,-.295],[.77,-.288]]);
  lathe(m.alloy,[[.581,-.147],[.646,-.132],[.66,-.111],[.593,-.106]]);
  lathe(m.graphite,[[.746,-.081],[.923,-.067],[.944,-.053],[.944,-.005],[.92,.006],[.79,.006]]);
  lathe(kind==='lift'?m.orange:m.shell,[[.785,.008],[.902,.019],[.917,.047],[.916,.206],[.899,.222],[.784,.229]]);
  lathe(m.shadow,[[.77,.231],[.964,.249],[.97,.28],[.947,.292],[.78,.294]]);
  lathe(m.alloy,[[.773,.307],[.879,.312],[.889,.335],[.845,.347],[.751,.348]]);
  lathe(m.graphite,[[.57,.434],[.728,.441],[.727,.459],[.686,.471],[.39,.471]]);
  b.cylinder(m.shadow,[0,.473*h,0],.512*r,.021*h,'y',32);
  b.cylinder(m.alloy,[0,.47*h,0],.224*r,.06*h,'y',8);
  lathe(m.lamp,[[.469,.483],[.46,.489],[.282,.489],[.273,.483]]);
  for(let i=0;i<12;i++){
    const a=i*tau/12,p=(d,y)=>[d*r*cos(a),y*h,d*r*sin(a)];
    b.block(m.graphite,p(.935,.116),.116*r,.227*h,.093*r,.024*r,[0,-a,0]);
    b.cylinder(m.alloy,p(.602,.47),.048*r,.019*h,'y',6);
    b.rail(m.alloy,p(.581,-.141),p(.807,-.321),.023*r,6);
    if(i%3===0)b.block(m.brass,p(.815,.361),.157*r,.066*h,.123*r,.023*r,[0,-a,0]);
  }
  return b.finish();
}
