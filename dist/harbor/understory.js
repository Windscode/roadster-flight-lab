import {add,frame,pose,mix,rng,TAU,unit,steel,stone} from './mesh-kit.js';
import {flora,foliageUV} from './canopy.js';
import {stripe} from './streets.js';

const golden=2.39996323,dirt=0x493e32,border=0x80674d;
const trim={...steel,layer:'street'},bed={layer:'trees',...stone};
export const seedFor=p=>Math.round(Math.abs(49211*p[0]+7333*p[2]+213*p[1]));

export function shoot(k,p,a,width,height,bend,color,id,layer='leaves',value=1){
  const f=frame(p,a),w=width*.5;
  const pts=[f(-w,-.013,0),f(w,-.013,0),f(w*.91,height,bend),f(-w,height*.98,bend)];
  const spring=Math.min(.053,.083*Math.abs(height));
  const normal=unit([Math.sin(a),.34,Math.cos(a)]);
  k.mesh('leaves',pts,foliageUV(id),color,[id,value,spring,.73],layer,normal);
}

// Section the blade along its rachis. Its upper edge turns down under
// gravity, while the UVs run continuously over the entire arch.
export function frond(k,p,a,reach,rise,drop,width,color,id,bands,fit,roll,layer){
  const uv=foliageUV(id),f=frame(p,a);
  const u0=uv[0][0],u1=uv[1][0],v0=uv[0][1],dv=uv[2][1]-v0;
  let last,v;
  for(let j=0;j<=bands;j++){
    const t=j/bands,dy=rise+drop-4*drop*t;
    const center=t*t*width*roll*.78,offset=width*(.43+.13*t);
    const y=(rise+drop)*t-2*drop*t*t;
    const angle=roll*(.5+t),tilt=offset*Math.sin(angle)/Math.hypot(reach,dy);
    const flank=s=>fit(f(center+s*offset*Math.cos(angle),y+s*tilt*reach,t*reach-s*tilt*dy));
    const next=[flank(-1),flank(1)],v1=v0+t*dv;
    if(last){
      const normal=unit([-dy*Math.sin(a),reach,-dy*Math.cos(a)]);
      k.mesh('leaves',[last[0],last[1],next[1],next[0]],[[u0,v],[u1,v],[u1,v1],[u0,v1]],color,
        [id,1.19,Math.min(.089,width*.091),.31],layer,normal);
    }
    last=next;v=v1;
  }
}

function burst(k,p,r,radius){
  const n=5+Math.floor(r()*3),phase=r()*TAU;
  const style=[flora.taro,flora.fern,flora.banana][Math.floor(r()*3)];
  const ink=style===flora.taro?0x276443:style===flora.fern?0x45762e:0x3f682d;
  for(let i=0;i<n;i++){
    const t=i/n,a=phase+i*golden,reach=radius*(.84-.48*t+.13*r());
    const rise=radius*(.41+.73*t+.18*r()),sag=radius*(.28-.21*t);
    const tone=mix(ink,0x9daf44,.06+.17*r());
    frond(k,p,a,reach,rise,sag,radius*(.28+.29*r()),tone,style,3,u=>u,r()-.5,i%3===1?'trees':'leaves');
  }
}

export function tuft(k,p,r,h,style=flora.grass,base=0x64843b,n=3,cast=false){
  const phase=r()*TAU;
  for(let i=0;i<n;i++){
    const a=phase+i*golden;
    const ink=mix(base,r()>.48?0xb5ad51:0x295038,.27*r());
    const leaf=i===0?style:flora.grass;
    shoot(k,p,a,h*(1.126+.79*r()),h*(i===0?1:.64+.15*r()),h*(.167+r()*.39),ink,leaf,i===0&&cast?'trees':'leaves',1.04);
  }
}

export function plantedBed(k,p,w,d,r,shore=false){
  const f=frame(p);
  stripe(k,f,0,0,w,d,dirt,'street',0,.009);
  for(const s of [-1,1]){
    stripe(k,f,s*w*.5,0,.085,d,border,'street',0,.014);
    stripe(k,f,0,s*d*.5,w+.09,.082,border,'street',0,.014);
  }
  const n=Math.floor(w*d*3.9);
  for(let j=0;j<n;j++){
    const x=(r()-.5)*(w-(w>5?.96:.24)),z=(r()-.5)*(d-.26);
    if(x*x+z*z<.13)continue;
    const leaf=shore?flora.reed:j%4===0?flora.iris:flora.meadow;
    tuft(k,f(x,.006,z),r,.28+r()*.36,leaf,shore?0x66826a:0x64873e,3,j%3===0);
  }
  k.shade(p,w,d,.54,.94);
}

export function treeWell(k,p,profile,r){
  const [x,y,z]=p;
  if(!profile.pot){
    // Two small flush uplights mark hard trunks for the wet-night drive.
    // Light spill shares the existing plan texture, without extra lights.
    const ground=[x,profile.deck?1.6:y,z],f=frame(ground,seedFor(p)*.418);
    const tint=profile.indoor?0xffdea5:profile.shore?0x85e4e1:0xffcc85;
    for(const s of [-1,1]){
      stripe(k,f,0,s*.441,.213,.142,0x182f32,'street',0,.022);
      stripe(k,f,0,s*.441,.157,.089,tint,'street',2.64,.026);
    }
    k.emit(ground,tint,profile.indoor?9.72:7.76,profile.indoor?1.67:1.46);
  }
  if(profile.arcade)plantedBed(k,p,1.64,5.4,r);
  else if(profile.high&&!profile.pot){
    const sign=z===337?1:-1;
    plantedBed(k,[x,8.12,z+sign*.57],5.11,2.82,r);
  }else if(profile.deck)plantedBed(k,[x,1.6,z],4.62,1.52,r,true);
  else if(profile.shore)plantedBed(k,p,2.31,4.72,r,true);
  else if(!profile.pot&&!profile.indoor&&y<.12){
    const phase=r()*TAU;
    for(let j=0;j<13;j++){
      const a=phase+j*golden,d=.37+r()*.66;
      const o=add(p,[d*Math.sin(a),0,d*Math.cos(a)]);
      tuft(k,o,r,.21+r()*.30,j%3?flora.grass:flora.meadow,0x62804a);
    }
  }
}

// Closed planter cases follow the solids. Shoots spring from the upper soil
// surface. Growth on the quay belongs to the 1.60 m deck above the old pots.
export function planter(k,g){
  const [w,h,d]=g.size,f=pose(g),q=g.quaternion,p=add(g.position,[0,h/2,0]),r=rng(seedFor(p));
  const quay=g.id.includes('quay-pot'),arts=g.id.includes('arts-planter');
  const small=w<2,caseColor=arts?0x60403b:small?0x435558:0x827768;
  k.block(g.position,g.size,caseColor,q,bed);
  if(g.id.startsWith('street-court-')||g.id.startsWith('street-connector-')&&p[0]>-100){
    const gap=g.position[1]-h*.5-(p[1]>8?8:0);
    k.block(f(0,-(h+gap)*.5,0),[w-.13,gap,d-.09],0x312f26,q,bed);
  }
  if(quay&&p[2]===-580)return;
  k.block(f(0,h/2+.003,0),[w-.25,.025,d-.26],dirt,q,{...bed,texture:0});
  for(const s of [-1,1]){
    k.block(f(s*(w-.109)*.5,h/2-.018,0),[.122,.078,d],0xbe9e76,q,trim);
    k.block(f(0,h/2-.018,s*(d-.109)*.5),[w-.122,.078,.122],0xbe9e76,q,trim);
    for(let i=0;i<Math.ceil(w/2);i++){
      k.block(f(w*((i+.5)/Math.ceil(w/2)-.5),-.043,s*d*.5),[.15,.069,.028],0x372e25,q,trim);
    }
  }
  if(quay){
    for(let j=0;j<16;j++)tuft(k,f((r()-.5)*(w-.46),h*.5,d*.5-.239),r,.19,flora.grass);
    return;
  }
  if(g.id.startsWith('street-connector-')&&p[0]!==-158){
    // These four planting boxes intersect the sheltered shop frontage.
    // Keep the strip of herbs in front of the masonry and either side of
    // the central support if space permits. The plan always faces the street.
    const sides=p[2]===-118.5?[1]:p[0]===37?[-1]:[-1,1];
    for(const s of sides)for(let j=0;j<6;j++){
      const x=s*(.368+r()*.222);
      tuft(k,f(x,h*.5,.23+r()*.157),r,.176+r()*.11,j%2?flora.meadow:flora.grass,0x637437);
    }
    return;
  }
  const n=Math.ceil(w*d*(small?6:1.12));
  for(let i=0;i<n;i++){
    const x=(r()-.5)*(w-.58),z=(r()-.5)*(d-.58);
    if(!small&&x*x+z*z<.23)continue;
    const o=f(x,h*.5+.008,z);
    if(!small&&i%6===1)burst(k,o,r,(arts?.68:.91)+r()*.74);
    else{
      const style=arts?flora.iris:i%4===0?flora.reed:flora.meadow;
      tuft(k,o,r,(small?.26:.53)+r()*(small?.18:.51),style,0x527133,3,i%2===0);
    }
  }
  k.shade(p,w,d,.58,1.2);
}
