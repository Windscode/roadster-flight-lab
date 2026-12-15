import {add,cross,frame,lerp,mix,rng,scale,sub,TAU,timber,unit} from './mesh-kit.js';
import {flora,foliageUV} from './canopy.js';
import {shoot,treeWell,frond,seedFor} from './understory.js';
export {planter} from './understory.js';

const TAU3=TAU/3,golden=2.39996323;
const grain=[0,.93,.01,0],cap=[[0,0],[1,0],[1,1]];
const garden=[0x667e3a,0x42643b,0x466548,0x809443,0x657e4d,0x407053];
const civic=[0xbd9335,0x96a043,0xc78325,0xc36936];
const marine=[0x487050,0x637e52,0x4a7360,0x657f44];
const autumn=[0xc66236,0xd88831,0x879445,0xb45f34];
function sheath(k,g,p,r,{bark,indoor,deck,pot}){
  const w=g.size[0],base=deck?1.6:pot?(p[1]<1?.55:8.55):p[1];
  const root=[p[0],base,p[2]],h=p[1]+g.size[1]-base,n=12;
  // Buttress, sapwood, shaft and crown collar stay on the authored axis.
  // The corner radius of the square contact is checked on both end rings.
  const ridges=Array.from({length:n},()=>r());
  let prev;
  for(const [level,base,flare,twist] of [[0,.58,.173,0],[.117,.534,.069,.08],[.478,.518,.026,-.034],[1,.51,.026,.092]]){
    const ring=[];
    for(let i=0;i<n;i++){
      const a=TAU*i/n+twist,radius=w*(base+.019+(i%2===0?flare:.004)*ridges[i]);
      ring.push(add(root,[radius*Math.cos(a),level*h+(level===1?.006:0),radius*Math.sin(a)]));
    }
    for(let i=0;i<n;i++){
      const j=(i+1)%n,col=mix(bark,0x342b23,ridges[i]*.43);
      if(prev){
        const a=TAU*(i+.5)/n+twist,normal=unit([Math.cos(a),.05,Math.sin(a)]);
        const uv=foliageUV(flora.bark),v0=uv[0][1],v1=uv[2][1];
        const u=uv[0][0]+(i%3)*.071;
        k.mesh('leaves',[prev[i],prev[j],ring[j],ring[i]],
          [[u,v0],[u+.083,v0],[u+.087,v1],[u,v1]],col,[flora.bark,1.74,0,.0],'trees',normal);
      }
      if(level===1)k.mesh('panel',[add(root,[0,h+.006,0]),ring[j],ring[i]],cap,col,grain,'trees');
    }
    prev=ring;
  }
  if(indoor)for(let j=1;j<23;j++){
    const d=(1.147+.089*r())*w,y=h*j/23;
    k.tube(add(p,[0,y-.015,0]),add(p,[0,y+.025,0]),d,j%3?0x6e644b:0xa39566,{layer:'leaves',rough:.88});
  }
}

// Transport a triangular stem section along successive tangents. Limbs
// taper at their forks. The parent and both daughters share one node.
function limb(k,centres,radii,color){
  let prior,side;
  for(let i=0;i<centres.length;i++){
    const axis=unit(sub(centres[Math.min(i+1,centres.length-1)],centres[Math.max(i-1,0)]));
    const binormal=unit(cross(axis,side||[1,0,0]));side=unit(cross(binormal,axis));
    const tri=[];
    for(let j=0;j<3;j++){
      const a=j*TAU3,r=radii[i];
      tri.push(add(centres[i],add(scale(side,Math.cos(a)*r),scale(binormal,Math.sin(a)*r))));
    }
    if(prior)for(let j=0;j<3;j++){
      const next=(j+1)%3;
      k.mesh('leaves',[prior[j],prior[next],tri[next],tri[j]],foliageUV(flora.bark),
        color,[flora.bark,1.13,0,.16],'trees');
    }
    prior=tri;
  }
}

function treeProfile(g,p,r){
  const [x,y,z]=p,h=g.size[1],pot=g.kind==='street-prop',high=y>6;
  const shore=z< -400,deck=shore&&(z===-469||z===-580),arts=Math.abs(x)===70;
  const arcade=high&&Math.abs(x-400)===13,window=g.id.startsWith('street-connector-');
  const indoor=x===-478||x===-508;
  const group=high?civic:arts?autumn:shore?marine:garden;
  const bark=high?0x857158:indoor?0x988468:shore?0x6b604c:0x655141;
  const color=group[Math.floor(r()*group.length)];
  const species=indoor?flora.palm:high?flora.fan:arts?flora.flame:shore?flora.acacia:
    x< -440&&x> -470&&z>241&&z<320&&r()>.56?flora.willow:r()>.33?flora.broad:flora.acacia;
  const width=pot?h*.574:arcade?3.52:Math.min(7.61,h*(shore?1.04:1.18));
  const bottom=deck?1.6:y;
  // Shape the upper branches away from the curved panes, covered walks,
  // arcade columns and the surviving port crane. Reserve margin for wind.
  function fit(a){
    let [u,v,t]=a;
    if(arcade){
      const side=x<400?-1:1,dx=(u-x)*side;
      if(dx>1)u=x+side*(1+.57*Math.tanh((dx-1)*1.75));
      if(v>14.65)v=14.65+.84*Math.tanh((v-14.65)*1.19);
    }
    if(x===-525&&z===-469)t=Math.max(-471.07,t);
    if(x===-311)u=Math.min(-307,u);
    if(!shore&&x> -471&&x< -440&&z>240&&z<330){
      if(u< -469.41)u=-469.41-.994*Math.tanh(-469.41-u);
    }
    if(window)t=z+1.83*Math.tanh((t-z)*.55);
    return [u,Math.max(v,bottom+2.31),t];
  }
  return {bark,color,species,width,fit,shore,high,arcade,pot,indoor,deck,window};
}

function palm(k,p,h,r){
  const root=add(p,[0,h,0]),phase=r()*TAU,span=h*.95;
  // The glasshouse chord is inside the nominal 22 m circle. The limit
  // leaves space for glazing, ribs and a small movement of the leaf tips.
  const trim=([x,y,z])=>{
    const maxX=Math.sqrt(21.43**2-(y-3)**2),a=Math.abs(x+493);
    return [a>maxX?-493+Math.sign(x+493)*maxX:x,y,z];
  };
  for(let j=0;j<24;j++){
    const t=j/24,a=j*golden+phase+(r()-.5)*.21;
    const reach=span*(.79+r()*.226)*(.98-.53*t**4);
    const rise=span*(.29+.74*t+r()*.17),drop=span*(.23+.51*(1-t));
    const color=mix(0x274d38,0x729536,.82*t+.093*r());
    const width=.67+.59*r()+h*.078;
    frond(k,root,a,reach,rise,drop,width,color,flora.palm,6,trim,r()*.61-.32,'trees');
  }
  for(let j=0;j<9;j++){
    const a=phase+j*golden,reach=span*(.16+r()*.19);
    frond(k,root,a,reach,span*(.19+r()*.23),span*.61,.71,
      mix(0x86632f,0x758855,r()),flora.palm,3,trim,r()*.29,'leaves');
  }
}

function crown(k,g,p,profile,r){
  const {width,bark,color,species,shore,high,pot,fit}=profile;
  const [w,h]=g.size,phase=TAU*r(),count=pot?7:8;
  const sail=shore?width*.219:width*(r()-.5)*.261;
  const collar=add(p,[0,h*.92,0]);
  const leader=fit(add(p,[sail*.16,h*1.31,-sail*.21]));
  limb(k,[collar,lerp(collar,leader,.41),leader],[w*.46,w*.28,.046],bark);
  for(let j=0;j<count;j++){
    const a=j*golden+phase+r()*.45,u=j/(count-1);
    const f=frame(p,a);
    const reach=width*(.846-.43*u*u)*(.89+.20*r());
    const sway=(r()-.5)*width*.36;
    function branch(x,y,d){
      const tip=f(x,y*h,d);
      tip[0]+=sail*Math.max(0,y-.67);
      return fit(tip);
    }
    const lift=profile.deck?.37:0;
    const start=u<.62?f(0,h*(.65+.44*u),0):lerp(collar,leader,(u-.62)*2.1);
    const hip=branch(sway*.18,.79+.435*u+lift*.39,.168*reach);
    const knee=branch(sway*.47,.949+.421*u+lift*.63,.354*reach);
    const fork=branch(sway,1.087+.46*u+lift,.68*reach);
    const diameter=Math.min(.18,w*.655);
    limb(k,[start,hip,knee,fork],[diameter*.67,diameter*.51,diameter*.414,diameter*.245],bark);
    for(let side=-1;side<=1;side++){
      const angle=a+side*.91+(r()-.5)*.44;
      const highPoint=(high?1.23:1.271)+.46*u+.184*r()+lift;
      const tip=branch(sway+side*width*(.106+r()*.142),highPoint,reach*(side?.91:1.12));
      const mid=lerp(fork,tip,.47);
      mid[1]+=(r()-.39)*w;
      limb(k,[fork,mid,tip],[diameter*.29,diameter*.183,.011],bark);
      const tone=mix(color,r()>.4?0x97a547:0x2d4931,high?r()*.12:r()*.22);
      for(let t=0;t<7;t++){
        const yaw=angle+t*golden+(r()-.5)*.74;
        const start=t<5?tip:lerp(mid,tip,r()*.46);
        const ax=frame(start,yaw);
        const near=t>3,pitch=[.45,.169,.68,-.213,.71,.89,-.124][t]+(r()-.5)*.48;
        const roll=(r()-.5)*1.69;
        const length=width*(.275+r()*.166)*(near?.767:1),span=length*(1.064+r()*.39);
        const leaf=species===flora.willow||species===flora.flame&&r()>.46?flora.broad:species;
        const value=(.86+.29*u+.25*r())*(t===3?.849:1);
        const uv=foliageUV(leaf),[u0,v0]=uv[0],[u1,v1]=uv[2];
        const steps=near?1:2;
        const sag=length*(.056+.108*r()),bend=(r()-.5)*span*.37;
        let last;
        for(let i=0;i<=steps;i++){
          const v=i/steps,h=length*Math.sin(pitch)*v+sag*v*(1-v)*3.04;
          const bank=roll+(v-.5)*.38,w=span*(.392+.12*v),z=length*(Math.cos(pitch)*v-.056);
          const tilt=w*Math.sin(bank);
          const point=s=>fit(ax(s*w*Math.cos(bank)+bend*v*v,h+s*tilt*Math.cos(pitch),z-s*tilt*Math.sin(pitch)));
          const row=[point(-1),point(1)];
          if(last){
            const lo=v0+(v1-v0)*(i-1)/steps,hi=v0+(v1-v0)*v;
            const normal=unit([Math.sin(yaw),.31+.53*Math.sin(pitch)+.21*(1-v),Math.cos(yaw)]);
            k.mesh('leaves',[last[0],last[1],row[1],row[0]],[[u0,lo],[u1,lo],[u1,hi],[u0,hi]],
              tone,[leaf,value,near?.063:.029,.66],near?'leaves':'trees',normal);
          }
          last=row;
        }
      }
      if(species===flora.willow&&u<.8)for(let j=0;j<3;j++){
        const f=frame(tip,angle+j*1.93),l=h*(.4+.38*r());
        const w=width*.264;
        const points=[f(-w,0,0),f(w,0,0),f(w,-l,w*.61),f(-w,-l,w*.61)].map(fit);
        k.mesh('leaves',points,foliageUV(flora.willow),tone,[flora.willow,1.18,.122,.58],j?'leaves':'trees');
      }
    }
  }
}

// Four narrow street stems run through the shop eaves in the physical
// layout. Treat them as climbing columns, with soft growth above the roof.
function trellis(k,g,p,r){
  const h=g.size[1],top=add(p,[0,h,0]),f=frame(top);
  k.block(g.position,g.size,0x344542,0,{layer:'street',metal:.56,rough:.5});
  k.block(f(0,-.069,0),[.29,.153,.29],0x806846,0,{layer:'street',metal:.56,rough:.5});
  const n=18,phase=r()*TAU;
  for(let i=0;i<n;i++){
    const reach=1.61+r()*.64,t=i/n,a=phase+i*golden;
    frond(k,top,a,reach*(1-.63*t),.91+t*1.38,.3+r()*.32,.85+r()*.36,
      mix(0x325335,0x85954c,t),i%3?flora.fern:flora.acacia,3,u=>u,r()-.5,'trees');
  }
}

export function tree(k,g){
  const [w,h]=g.size,p=add(g.position,[0,-h/2,0]),r=rng(seedFor(p)),profile=treeProfile(g,p,r);
  if(profile.window&&p[0]!==-158)return trellis(k,g,p,r);
  k.tube(p,add(p,[0,h,0]),w*.991,profile.bark,{layer:'trees',rough:.97,metal:0});
  // One buried trunk is entirely inside the pump station, not a roof tree.
  if(p[0]===-558&&p[2]===-446)return;
  sheath(k,g,p,r,profile);
  if(profile.indoor)palm(k,p,h,r);
  else crown(k,g,p,profile,r);
  treeWell(k,p,profile,r);
  k.shade(p,w,w,.71,1.38);
  k.shade(p,profile.width,profile.width,.38,profile.width*1.23);
}

export function windowBox(k,origin,yaw,w,seed){
  const f=frame(origin,yaw),r=rng(seed);
  const casework={...timber,layer:'street'};
  k.block(origin,[w,.28,.15],0x694c3c,yaw,casework);
  k.block(f(0,.135,0),[w-.04,.029,.136],0x30291f,yaw,casework);
  for(const y of [-.106,.106])k.block(f(0,y,.081),[w,.039,.032],0x7b7664,yaw,casework);
  for(const s of [-1,1]){
    k.block(f(w*.4*s,-.016,-.043),[.073,.54,.044],0x384652,yaw,casework);
    k.block(f(w*.4*s,-.207,.015),[.073,.076,.129],0x384652,yaw,casework);
  }
  const n=Math.ceil(w/.28);
  for(let j=0;j<n;j++){
    const x=w*((j+.5)/n-.5);
    const color=mix(0x2d5540,0x839a3a,r());
    const span=.29+r()*.23,rise=.31+r()*.25;
    for(let i=0;i<4;i++){
      const hanging=i===0&&j%3===1,tip=hanging?-rise:rise*(.57+r()*.52);
      const a=yaw+i*TAU/4+r()*.24,leaf=hanging?flora.willow:i===2?flora.meadow:flora.broad;
      shoot(k,f(x,.139,hanging?.097:.021),a,span,tip,hanging?.118:.166,color,leaf,'street');
    }
  }
}
