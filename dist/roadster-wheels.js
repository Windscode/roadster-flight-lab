import * as T from './vendor/three.module.js';
import {PI,sin,cos,sqrt,tau,mix,clamp,node,turn,Batch} from './automotive-mesh.js';
import {HUB_EXIT_OFFSET} from './jet-outlets.js';
import {LINK_GEOMETRY as G} from './roadster-linkage.js';

// Physical wheel order is FR, FL, RR, RL. Both axles use the same tyre
// envelope as the solver, including the 265 mm full section width.
export const TYRE={radius:.37,halfWidth:.1325};
const grooveCentres=[-.07,0,.07];
const polar=(x,r,a)=>[x,r*cos(a),r*sin(a)];

function rubberMap(){
  if(typeof document==='undefined'||typeof CanvasRenderingContext2D==='undefined')return null;
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=512;
  const c=canvas.getContext('2d');if(!c)return null;
  c.fillStyle='#1e2024';c.fillRect(0,0,2048,512);
  // Viewed through the sidewall's polar UV chart, text follows the radius.
  for(const side of [-1,1]){
    c.save();c.translate(1024,256);c.scale(side,-side);
    c.fillStyle='#3e4145';c.fillRect(-1024,178,2048,2);c.fillRect(-1024,233,2048,1);
    c.fillStyle='#525458';c.textAlign='center';
    c.font='italic 800 37px Arial, sans-serif';
    c.fillText('R O A D S T E R',-523,222);c.fillText('F L I G H T   L A B',503,222);
    c.fillStyle='#484b51';c.font='bold 22px Arial, sans-serif';
    c.fillText('265 / 35   R 22    EXP',-12,216);
    c.fillText('TUBELESS',878,216);
    c.fillText('01   //   ARC',-891,216);
    for(let i=0;i<31;i++){
      c.fillRect(-277+i*3,198,1,18);c.fillRect(701+i*3,198,1,18);
    }
    c.fillStyle='#34373c';
    for(let i=0;i<256;i++)c.fillRect(-1024+i*8,161,3,13);
    c.restore();
  }
  c.fillStyle='#25272a';c.fillRect(0,101,2048,310);
  c.save();c.translate(1024,256);
  for(const side of [-1,1]){
    c.scale(1,-1);
    for(let i=0;i<64;i++){
      const x=i*32-1024+(side===1?16:0);
      c.beginPath();c.moveTo(x,164);c.bezierCurveTo(x+8,115,x+5,111,x+24,69);
      c.lineWidth=5;c.strokeStyle='#0b0c0e';c.stroke();
      c.beginPath();c.moveTo(x+7,164);c.lineTo(x+14,121);c.strokeStyle='#35373b';c.lineWidth=2;c.stroke();
      c.beginPath();c.moveTo(x,71);c.lineTo(x+19,25);c.strokeStyle='#15181b';c.lineWidth=2;c.stroke();
    }
  }
  c.restore();
  const t=new T.CanvasTexture(canvas);t.name='Directional tread and sidewall';t.wrapS=T.RepeatWrapping;
  t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;
  return t;
}
// Use the signed contrast of the original tread drawing as a height
// proxy. Hand-painted lettering rises; dark sipes recede. Horizontal
// differences wrap at the single UV seam and V runs up the canvas.
function treadNormal(source){
  const w=1024,h=256,canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const c=canvas.getContext('2d',{willReadFrequently:true});
  if(!c)return null;
  c.drawImage(source,0,0,w,h);
  const pixels=c.getImageData(0,0,w,h).data;
  const result=c.createImageData(w,h),out=result.data;
  for(let y=0;y<h;y++){
    const row=y*w,prev=Math.max(0,y-1)*w,next=Math.min(h-1,y+1)*w;
    const relief=(y<45||y>=h-45) ? .61 : 1;
    for(let x=0;x<w;x++){
      const i=(row+x)*4;
      const sx=.022*relief*(pixels[4*(row+(x+w-1)%w)]-pixels[4*(row+(x+1)%w)]);
      const sy=.029*relief*(pixels[4*(next+x)]-pixels[4*(prev+x)]);
      const k=127.5/sqrt(1+sx*sx+sy*sy);
      out[i]=127.5+sx*k;out[i+1]=127.5+sy*k;out[i+2]=127.5+k;out[i+3]=255;
    }
  }
  c.putImageData(result,0,0);
  const map=new T.CanvasTexture(canvas);
  map.name='Tyre relief';map.wrapS=T.RepeatWrapping;map.anisotropy=8;
  return map;
}
function casing(n,lod){
  const profile=[[.273,-.104],[.282,-.122],[.298,-.13],[.318,-.1325],[.339,-.13],[.352,-.124],[.363,-.112],[.368,-.094]];
  const right=profile.slice().reverse().map(([r,x])=>[r,-x]);
  for(const c of grooveCentres){
    const crown=.37-.001*(c/.07)**2;
    profile.push([crown,c-.006],[crown-.007,c-.004],[crown-.007,c+.004],[crown,c+.006]);
  }
  profile.push(...right);
  const g=turn(profile,'x',n),uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++){
    const [r,x]=profile[i%profile.length],side=Math.sign(x);
    const v=r>.352?.5+x*2.45:.5+side*(.302+.198*clamp((.352-r)/.079));
    uv.setY(i,v);
  }
  return g;
}

// A paired forging with a continuous crotch. Both branches share the
// centreline from the bolt land to the start of the fork. The back face
// is shaped independently to clear the fixed caliper throughout a turn.
function spoke(batch,m,lod,a,side){
  const lead=[3,4,6][lod],tip=[5,8,12][lod],n=lead+tip;
  const sample=(u,v,h)=>{
    const j=n*u,t=clamp((j-lead)/tip);
    const r=j<=lead?mix(.054,.14,j/lead):mix(.14,.283,t);
    const inner=.0038*sqrt(t)+.051*t**1.46;
    const outer=.02+.006*(1-clamp(j/lead))**2+.057*t**1.46;
    const angle=a+.285*u+side*mix(inner,outer,v)/r;
    const x=.129-.021*sin(u*PI)+.002*sin(PI*v);
    return polar(mix(x,.091+.01*(2*u-1)**2,h),r,angle);
  };
  batch.grid(m.wheelBarrel,n,1,(u,v)=>sample(u,.17*v,.26*(1-v)),[1,0,0]);
  batch.grid(m.alloy,n,2,(u,v)=>sample(u,.17+.65*v,0),[1,0,0]);
  batch.grid(m.wheelBarrel,n,1,(u,v)=>sample(u,.82+.18*v,.23*v),[1,0,0]);
  batch.grid(m.wheelBarrel,n,1,(u,v)=>sample(u,1,mix(.23,1,v)),side<0);
  batch.grid(m.wheelBarrel,tip,1,(u,v)=>sample((lead+u*tip)/n,0,mix(.26,1,v)),side>0);
  if(lod)batch.grid(m.wheelBarrel,n,1,(u,v)=>sample(u,v,1),[-1,0,0]);
}

// A polar texture keeps machined bands and drilled witness marks on
// the disc as it turns. The marks are shaded dimples, not through-holes.
// Sampling them through mipmaps avoids subpixel floating decal meshes.
function discChart(){
  const width=1024,height=128,data=new Uint8Array(width*height*4);
  for(let j=0;j<height;j++){
    const radius=.08+.146*(j+.5)/height;
    const band=Math.round((radius-.138)/.032);
    const across=radius-.138-band*.032;
    const ring=radius<.109?61:103+5*sin(j*1.31)+3*cos(j*.51)+6*cos(j*.163);
    for(let i=0;i<width;i++){
      const wave=42*(i+.5)/width-.25-.503*band;
      const along=(wave-Math.round(wave))*radius*tau/42;
      const d=(across*across+along*along)/(.0042*.0042);
      let value=ring;
      if(band>=0&&band<=2&&d<1.71){
        value=d<.64?17:d<1.14?57:135;
      }
      const k=(j*width+i)*4;
      data[k]=value;data[k+1]=value;data[k+2]=value+2;data[k+3]=255;
    }
  }
  const map=new T.DataTexture(data,width,height);
  map.name='Ceramic friction band';map.wrapS=T.RepeatWrapping;
  map.colorSpace=T.SRGBColorSpace;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
  map.generateMipmaps=true;map.anisotropy=4;map.needsUpdate=true;
  return map;
}

function brakeDisk(batch,m,n,lod){
  m.disc.map??=discChart();
  const plate=profile=>{
    const g=turn(profile,'x',n),uv=g.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setY(i,(profile[i%profile.length][0]-.08)/.146);
    batch.add(m.disc,g);
  };
  plate([[.081,.022],[.22,.022],[.223,.024],[.223,.031],[.22,.033],[.081,.033]]);
  plate([[.081,.045],[.22,.045],[.223,.047],[.223,.057],[.22,.06],
    [.205,.05965],[.182,.0603],[.159,.05962],[.134,.06025],[.116,.05981],[.108,.06],[.081,.06]]);
  batch.add(m.graphite,turn([[.056,.029],[.104,.029],[.109,.032],[.108,.065],[.09,.075],[.057,.075]],'x',n));
  if(lod)for(let j=0;j<42;j++){
    const a=tau*j/42;
    batch.grid(m.graphite,2,1,(u,v)=>polar(mix(.033,.045,v),mix(.135,.217,u),a+.066*u),true);
  }
}

function caliper(parent,m,lod){
  // Two cheeks straddle the disc. The bridges clear the 223 mm rotor,
  // while the cheek faces stay behind the innermost spinning spoke.
  const batch=new Batch(node(parent,'brake caliper'),'Brake');
  const steps=[10,14,18][lod];
  const cast=(u,v,depth,outer=true)=>{
    const edge=(u*2-1)**6;
    const r=.196+(v-.5)*(.097-.028*edge);
    const a=-PI/2+.96*(u-.5)*(.835+.165*sin(PI*v));
    const h=.011+.006*sin(PI*v)-.004*edge+.002*sin(u*PI*3)**2;
    return polar(outer?.064+depth*h:.018-depth*h,r,a);
  };
  for(const outer of [true,false]){
    for(const depth of [0,1]){
      batch.grid(m.caliper,steps,6,(u,v)=>cast(u,v,depth,outer),[outer===!!depth?1:-1,0,0]);
    }
    for(const end of [0,1]){
      batch.grid(m.caliper,steps,1,(u,f)=>cast(u,end,f,outer),outer===!!end);
      batch.grid(m.caliper,6,1,(v,f)=>cast(end,v,f,outer),outer!==!!end);
    }
  }
  for(const a of [-.191,.191]){
    batch.block(m.caliper,polar(.041,.235,a-PI/2),.055,.043,.014,.004,[a,0,0]);
  }
  if(lod){
    for(const u of [.205,.795]){
      const p=cast(u,.5,1);
      batch.cylinder(m.graphite,p,.009,.004,'x',12);
      batch.cylinder(m.caliper,[p[0]+.003,p[1],p[2]],.005,.004,'x',6);
    }
    for(let i=0;i<3;i++){
      batch.grid(m.graphite,2,4,(u,v)=>cast(.322+i*.098+.037*u+.087*v,.29+.42*v,1.047),[1,0,0]);
    }
  }
  batch.finish();
}

function wheelAssets(m,lod){
  if(!m.rubber.map){
    const map=rubberMap();
    if(map){
      m.rubber.map=map;m.rubber.normalMap=treadNormal(map.image);
      m.rubber.color.set(0xffffff);m.rubber.needsUpdate=true;
    }
  }
  const n=[40,72,112][lod],root=node(null,'Forged five fork'),batch=new Batch(root,'Wheel',mat=>mat===m.rubber||mat===m.wheelBarrel);
  batch.add(m.rubber,casing(n,lod));
  batch.add(m.wheelBarrel,turn([
    [.272,-.117],[.281,-.119],[.289,-.116],[.289,-.107],[.284,-.09],
    [.284,.105],[.292,.122],[.292,.13],[.283,.132],[.272,.129],
    [.269,.116],[.272,-.117]
  ],'x',n));
  batch.add(m.alloy,turn([[.276,.129],[.28,.133],[.287,.133],[.29,.13]],'x',n));
  batch.add(m.graphite,turn([[.052,.091],[.081,.097],[.082,.11],[.078,.121],[.051,.128]],'x',n));
  brakeDisk(batch,m,n,lod);
  for(let j=0;j<5;j++){
    const a=j*tau/5;
    for(const branch of [-1,1])spoke(batch,m,lod,a,branch);
    batch.cylinder(m.graphite,polar(.123,.071,a+PI/5),.013,.009,'x',lod?12:8);
    batch.cylinder(m.alloy,polar(.129,.071,a+PI/5),.009,.012,'x',6);
    if(lod)batch.cylinder(m.graphite,polar(.135,.071,a+PI/5),.004,.004,'x',6);
  }
  batch.finish();
  return root;
}

export function makeWheels(parent,m,lod){
  const rim=wheelAssets(m,lod),opposite=rim.clone(true),wheels=[];
  // Preserve legible sidewall markings when mirroring across the centreline.
  const rubber=opposite.children.find(o=>o.material===m.rubber);
  rubber.geometry=rubber.geometry.clone();const uv=rubber.geometry.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setX(i,1-uv.getX(i));
  // Mirroring U changes tangent handedness. Rebuild both charts after
  // the flip so the GLB and the web renderer agree on the normal basis.
  if(m.rubber.normalMap){
    rubber.geometry.computeTangents();
    rim.children.find(o=>o.material===m.rubber).geometry.computeTangents();
  }
  for(const z of [1.42,-1.42])for(const side of [-1,1]){
    const id=(z>0?'F':'R')+(side>0?'L':'R');
    const assembly=node(parent,id+' / upright',[side*.89,-.227,z]);
    const spin=node(assembly,id+' / wheel');
    spin.scale.x=side;
    const asset=side>0?opposite:rim;spin.add(z>0?asset:asset.clone(true));
    const upright=node(assembly,id+' / hub');upright.scale.x=side;
    caliper(upright,m,lod);
    const hub=new Batch(upright,'Hub');
    hub.add(m.graphite,turn([[.013,-.085],[.046,-.052],[.048,.059],[.059,.102],[.057,.136],[.042,.136],[.015,.069]],'x',[16,36,48][lod]));
    hub.add(m.metal,turn([[.031,.122],[.048,.134],[.051,.144],[.049,.149],[.042,HUB_EXIT_OFFSET],[.041,.147],[.018,.119]],'x',[16,32,48][lod]));
    hub.cylinder(m.black,[.124,0,0],.032,.009,'x',24);
    // Use the same upright-space points as the suspension. The knuckle and
    // track-rod boss steer with the upright, separately from the rolling disc.
    if(lod){
      const hubPoint=[-.065,0,0];
      hub.cylinder(m.graphite,hubPoint,.063,.044,'x',22);
      hub.cylinder(m.metal,[-.091,0,0],.045,.011,'x',22);
      hub.ring(m.graphite,[-.098,0,0],.035,.006,'x',18,5);
      // The elevated half-shaft enters a wheel-end reduction housing.
      // This is a packaging detail, independent of the torque model.
      const input=[-G.driveInset,G.driveLift,0];
      hub.rail(m.graphite,hubPoint,input,.038,14);
      hub.cylinder(m.graphite,input,.048,.061,'x',20);
      hub.cylinder(m.metal,[-.093,G.driveLift,0],.035,.013,'x',14);
      hub.ring(m.graphite,[-.1,G.driveLift,0],.029,.005,'x',14,5);
      for(const h of [G.lowerHeight,G.upperHeight]){
        const end=[-.119,h,0];
        hub.rail(m.graphite,hubPoint,end,.024,10);
        hub.cylinder(m.metal,end,.021,.062,'z',12);
        for(const sign of [-1,1])hub.cylinder(m.graphite,[-.119,h,sign*.034],.012,.009,'z',6);
      }
      const tie=[-.111,-.017,.109];
      hub.rail(m.graphite,hubPoint,tie,.024,10);
      hub.cylinder(m.metal,tie,.021,.039,'y',12);
      hub.cylinder(m.graphite,[-.111,.006,.109],.014,.009,'y',6);
    }
    hub.finish();
    wheels.push({id,assembly,spin,upright,side,z});
  }
  return wheels;
}
