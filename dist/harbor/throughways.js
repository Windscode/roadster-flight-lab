import {nightStrip,steel} from './mesh-kit.js';
import {archFor} from '../air-gates.js';

const metal={...steel,layer:'mass'};
const uv=[[0,0],[1,0],[1,1],[0,1]],graphite=0x273947;
function plate(k,face,gate,h){
  const {f,yaw}=face,width=Math.min(17.6,face.width*.52,h*5);
  const a=width/2,r=width/16,y=h*.47;
  const pos=gate.normal==='z'?(gate.x-face.center[0])*Math.cos(yaw):-(gate.z-face.center[2])*Math.sin(yaw);
  const p=(u,v,w)=>f(pos+u,y+v,w);
  k.block(p(0,0,.06),[width+.35,2*r+.32,.071],graphite,yaw,metal);
  k.mesh('roof',[p(-a,-r,.142),p(a,-r,.142),p(a,r,.142),p(-a,r,.142)],uv,
    gate.tint,[width,width/8,gate.index+8,5]);
  for(const side of [1,-1]){
    k.block(p(0,side*(r+.097),.135),[width+.32,.089,.026],gate.tint,yaw,nightStrip(2.84,'mass'));
    for(const i of [-1,0,1]){
      const x=side*(a+.96+i*.42);
      k.block(p(x,0,.126),[.235,2*r-.26,.04],i===side?0xd8ffff:gate.tint,yaw,nightStrip(2.9,'mass'));
    }
  }
}
function wallLights(k,face,gate,h){
  const {width:w,f,yaw}=face;
  const bays=Math.max(3,Math.round(h/5.4)),span=h/bays;
  for(const end of [1,-1]){
    const u=end*(w/2-.51);
    k.block(f(u,h*.5,.085),[.95,h-.18,.079],graphite,yaw,metal);
    k.block(f(u+.305*end,h*.5,.129),[.09,h-.44,.029],gate.tint,yaw,nightStrip(3.15,'mass'));
    for(let i=0;i<bays;i++){
      const y=(i+.5)*span;
      k.block(f(u-.15*end,y,.131),[.38,span*.64,.028],i%3?gate.tint:0xebfafa,yaw,nightStrip(2.73,'mass'));
    }
  }
  for(const s of [1,-1]){
    const y=h*.5+s*.63;
    k.block(f(0,y,.093),[w-2.12,.4,.075],graphite,yaw,metal);
    k.block(f(0,y,.136),[w-2.13,.098,.019],gate.tint,yaw,nightStrip(2.91,'mass'));
  }
}

// Paired chevrons are mounted on the front and rear returns. The long
// sill strip refers to the centre of the opening, independent of storeys.
// All luminous inserts fit inside the 15 cm allowance for cladding.
function approach(k,face,gate,h){
  const {f,width:w,yaw,center}=face;
  const side=Math.sign((gate.x-center[0])*Math.cos(yaw)-(gate.z-center[2])*Math.sin(yaw));
  const x=side*(w/2-.61),y=h/2,ink=nightStrip(3.18,'mass'),ice=0xe0fdff;
  k.block(f(x,y,.075),[1.14,h-.46,.10],graphite,yaw,metal);
  const panel=(u,y,w,d,color,opts,z=.144)=>{
    k.panel([f(u-w/2,y-d/2,z),f(u+w/2,y-d/2,z),f(u+w/2,y+d/2,z),f(u-w/2,y+d/2,z)],color,opts);
  };
  for(const s of [-1,1]){
    const d=h/2-3.38;
    panel(x+.294*side,y+s*(1.28+d/2),.126,d,gate.tint,ink);
    panel(x,y+s*(h/2-1.19),.636,1.51,ice,ink);
    const count=Math.ceil(d/4.7);
    for(let j=0;j<count;j++)panel(x-.13*side,y+s*(1.29+(j+.5)*d/count),.39,.57*d/count,gate.tint,ink);
  }
  const span=Math.min(11,w-2.8),a=span/2,r=span/16,u=x-side*(a+.73);
  k.block(f(u,y,.079),[span+.33,2*r+.28,.113],graphite,yaw,metal);
  k.mesh('roof',[f(u-a,y-r,.144),f(u+a,y-r,.144),f(u+a,y+r,.144),f(u-a,y+r,.144)],uv,
    gate.tint,[span,span/8,gate.index+8,5]);
  for(const s of [-1,1]){
    const pts=[[.02,0],[.48,0],[-.08,.91],[-.54,.91]].map(([q,v])=>f(x+side*q,y+s*v,.146));
    if(s*side<0)pts.reverse();
    k.panel(pts,ice,ink);
    panel(u,y+s*(r+.115),span+.19,.058,gate.tint,ink);
  }
}

export function throughway(k,owner,tier,faces,h){
  const gate=archFor(owner);
  if(!gate||tier<2)return;
  const z=gate.normal==='z';
  if(tier===4){
    for(const index of z?[0,4]:[2,6])plate(k,faces[index],gate,h);
  }else{
    const i=tier===2?0:1;
    wallLights(k,faces[z?2+i*4:i*4],gate,h);
    for(const index of z?[0,4]:[2,6])approach(k,faces[index],gate,h);
  }
}

export function soffit(k,loop,position=null,t=null,owner=null,tier=0){
  const under=loop.slice().reverse();
  if(!tier||!t){
    k.mesh('panel',under,under.map(p=>[p[0],p[2]]),0x1a2632,[0,.76,.12,1],'mass');
    return;
  }
  const gate=tier===4?archFor(owner):null;
  const {w,d,yaw}=t,c=Math.cos(yaw),s=Math.sin(yaw),cross=gate?.normal==='x';
  const uvs=under.map(p=>{
    const x=p[0]-position[0],z=p[2]-position[2];
    const u=(x*c-z*s)/w,v=(x*s+z*c)/d;
    return cross?[.5-v,.5+u]:[.5+u,.5+v];
  });
  k.mesh('roof',under,uvs,gate?.tint||0xcadaee,[cross?d:w,cross?w:d,gate?.index??-1,7]);
}
