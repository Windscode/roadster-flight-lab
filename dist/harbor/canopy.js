import * as T from '../vendor/three.module.js';
import {TAU,rng} from './mesh-kit.js';

// One tile is 256². Borders on every side keep adjacent plant families
// separated in the first four mip levels. Local +V always points to the tip.
export const flora=Object.freeze({
  broad:0,fan:1,acacia:2,flame:3,
  palm:4,banana:5,taro:6,fern:7,
  grass:8,reed:9,iris:10,meadow:11,
  pad:12,lotus:13,willow:14,bark:15
});
const UV=Array.from({length:16},(_,i)=>{
  const u=(i%4)/4,v=Math.floor(i/4)/4,a=(i===15?10:5.9)/1024,b=.25-a;
  return [[u+a,v+a],[u+b,v+a],[u+b,v+b],[u+a,v+b]];
});
export const foliageUV=id=>UV[id];

const shades=Array.from({length:256},(_,i)=>'rgb('+i+','+i+','+i+')');
const grey=v=>typeof v==='string'?v:shades[Math.min(255,Math.max(0,v|0))];
function brush(c,r){
  function line(x,y,X,Y,w,col,bend=0){
    c.strokeStyle=grey(col);c.lineWidth=w;
    c.beginPath();c.moveTo(x,y);
    c.quadraticCurveTo((x+X)*.5+bend,(y+Y)*.5,X,Y);c.stroke();
  }
  function spot(x,y,a,w,col){
    c.fillStyle=grey(col);c.beginPath();c.ellipse(x,y,a,w,0,0,TAU);c.fill();
  }
  function blade(x,y,a,h,w,col,curl=0){
    const dx=Math.sin(a),dy=Math.cos(a),u=dx*h,v=dy*h;
    const X=x+u+dy*curl,Y=y+v-dx*curl;
    c.fillStyle=grey(col);c.beginPath();c.moveTo(x,y);
    c.bezierCurveTo(x+u*.16+dy*w,y+v*.16-dx*w,x+u*.61+dy*w,y+v*.61-dx*w,X,Y);
    c.bezierCurveTo(x+u*.63-dy*w,y+v*.63+dx*w,x+u*.19-dy*w,y+v*.19+dx*w,x,y);
    c.fill();
    if(w>4.5)line(x,y,x+u*.71,y+v*.71,Math.min(w*.12,1.5),'rgba(255,250,213,.39)');
  }
  function fan(x,y,a,h,col){
    c.save();c.translate(x,y);c.rotate(-a);c.fillStyle=grey(col);
    c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(-1,h*.53,-h*.73,h*.77);
    c.quadraticCurveTo(-h*.43,h*1.21,-1,h);c.lineTo(0,h*.85);
    c.quadraticCurveTo(h*.31,h*1.12,h*.72,h*.82);
    c.quadraticCurveTo(1,h*.49,0,0);c.fill();
    for(let j=-1;j<=1;j++)line(0,h*.19,h*j*.38,h*.87,.7,'rgba(255,255,214,.31)');
    c.restore();
  }
  function flower(x,y,s,col,heart){
    for(let j=0;j<6;j++)blade(x,y,j*TAU/6,s*(.73+.34*r()),s*.42,col);
    spot(x,y,s*.29,s*.26,heart);
  }
  function bough(id){
    const pinnate=id===flora.acacia||id===flora.flame;
    // Branches form unequal lobes instead of one triangular spray. Thin
    // windows of sky between them survive the coarse shadow cascade.
    const lobes=[[-81,81],[-72,143],[-37,173],[0,184],[45,177],[78,139],[82,73],[32,79],[-33,90],[1,127]];
    for(const [cx,cy] of lobes){
      const x=cx*.95+r()*14-7,y=cy+r()*19-10;
      line(0,0,x*.45,y*.64,2.36,102);line(x*.45,y*.64,x,y,1.75,126);
      for(let i=0;i<10;i++){
        const u=i/10,a=TAU*u+(r()-.5)*.64;
        const l=21+25*r(),dx=l*Math.sin(a),dy=l*Math.cos(a);
        const X=x+dx,Y=y+dy;
        const mx=x+7*r()-7,my=y-8*r();
        line(mx,my,X,Y,1.22,146);
        const n=pinnate?11:8;
        for(let j=0;j<n;j++){
          const t=(j+.21)/n,px=mx+(X-mx)*t,py=my+(Y-my)*t;
          const b=a+(j%2?1:-1)*(.57+r()*.83);
          const col=84+py*.28+22*t+84*r();
          if(id===flora.fan)fan(px,py,b,5.7+7*r(),col);
          else blade(px,py,b,pinnate?6+8*r():7+10*r(),pinnate?2.45+1.7*r():3.02+4.85*r(),col);
        }
        if(id===flora.flame&&cy>112&&r()>.64)for(let j=0;j<3;j++){
          flower(X+r()*9-5,Y+r()*9-5,4+r()*6,r()>.43?'#ff7752':'#ffd475','#ffe996');
        }
      }
    }
  }
  function frond(id){
    const fern=id===flora.fern,n=fern?32:41;
    const x=t=>-15*t*t+14*t;
    for(let j=0;j<8;j++)line(x(j/8),29*j,x((j+1)/8),29*(j+1),6-j*.58,149+j*11);
    for(let j=0;j<n;j++)for(const s of [-1,1]){
      const t=j/n*.87+.10,o=x(t),y=t*225;
      const arm=Math.pow(Math.sin(Math.PI*(t-.082)),.74)*(.97+.13*r());
      const a=s*(1.53-t*.87+.17*r()),span=(fern?109:108)*arm*(1-.24*t);
      const dx=span*Math.sin(a),dy=span*Math.cos(a),lum=132+r()*75+t*40;
      if(fern){
        line(o,y,o+dx,y+dy,2,lum);
        for(let k=0;k<15;k++){
          const u=k/15;
          blade(o+dx*u,y+dy*u,a+(k%2?1:-1)*.81,4+8*arm*(1-u*.53),3.1,lum+22*r());
        }
      }else{
        blade(o,y,a,span,r()*3+3.3,lum,s*(8+r()*21)*arm);
      }
    }
    blade(0,209,0,28,6,222);
  }
  function broadLeaf(id){
    const taro=id===flora.taro,y0=taro?84:30;
    line(0,0,0,y0,8,163,4);
    // Both halves follow one midrib. Individual lateral veins end on the
    // margin, with gaps where the older banana blades have split.
    for(const s of [-1,1]){
      const shade=s<0?176:202;
      const edge=t=>{
        if(taro){
          return [s*107*Math.sin(Math.PI*t)**.66,54+176*t-26*Math.sin(TAU*t)+28*(1-t)**7];
        }
        const radius=98*Math.pow(Math.max(0,Math.sin(Math.PI*t)),.56)*(.83+.08*Math.cos(t*18+s));
        return [s*radius,y0+201*t+30*Math.sin(t*Math.PI)];
      };
      for(let i=0;i<35;i++){
        const t=i/35,u=(i+1)/35,[x,y]=edge(t),[X,Y]=edge(u);
        const notch=!taro&&r()>.87?.78+r()*.20:1;
        c.fillStyle=grey(shade+27*r()-28*t);
        c.beginPath();c.moveTo(0,y0+(231-y0)*t-.51);
        c.lineTo(x*notch,y);c.lineTo(X,Y);c.lineTo(0,y0+(231-y0)*u+.52);
        c.closePath();c.fill();
        if(i%3===2)line(0,y0+(231-y0)*t,x*.93,y,.94,shade+24,s*7);
      }
    }
    line(0,y0,0,226,2.53,239);
  }
  function tuft(id){
    const reed=id===flora.reed,flowers=id===flora.iris||id===flora.meadow;
    // Scatter smaller, lower, rolling blades across the crown and leave
    // light between them. Root fans don't form a uniform horizontal cut.
    const grass=id===flora.grass;
    for(let i=0;i<(grass?97:59);i++){
      const x=(r()+r()-1)*(grass?96:77);
      const d=(r()-.5)*.79+x*.0017,spread=Math.abs(x*.0125);
      const h=(.26+r()*.74)*(grass?225:164)*(1.-spread*.41);
      const curl=(.53*r()+.68)*d*61;
      blade(x,-7,d,h,1.92+r()*(id===flora.iris?7.1:3.49),80+r()*160,curl);
    }
    for(let j=0;j<44;j++){
      const s=j%2?1:-1,x=s*(r()*64+8);
      blade(x,-5,s*(.49+r()*.88),r()*44+23,r()*4+2,94+117*r(),s*(7+16*r()));
    }
    if(reed||flowers)for(let j=0;j<(reed?15:19);j++){
      const x=(r()-.5)*77,X=(r()-.5)*204,Y=99+r()*(reed?77:112);
      const bend=(r()-.5)*29;
      line(x,0,X,Y,2+r(),149,bend);
      if(reed){
        const curve=X*.098+22*r(),tip=32+31*r();
        for(let k=0;k<42;k++){
          const t=k/42;
          blade(X+curve*t*t,Y+t*tip,(k%2?1:-1)*.68,5+13*r()*(1-t),2,188+62*r());
        }
      }else if(id===flora.iris){
        const s=12+r()*12;
        for(let j=-2;j<=2;j++)blade(X,Y,j*.63,s*(.71+.29*r()),s*.29,j%2?'#b18add':'#dac5fb');
        blade(X,Y,.07,s*.49,3.86,'#ffb34e');
      }else flower(X,Y,6+7*r(),r()>.51?'#ffad53':'#ffebe7','#ff9a21');
    }
  }
  function water(id){
    if(id===flora.pad){
      c.fillStyle=grey(152);c.beginPath();c.moveTo(0,121);
      for(let j=0;j<=90;j++){
        const a=.29+j*(TAU-.38)/90,l=108+r()*5+3*Math.cos(a*7);
        c.lineTo(l*Math.sin(a),121+l*Math.cos(a));
      }
      c.closePath();c.fill();
      for(let i=0;i<28;i++){
        const a=.32+i*(TAU-.53)/27;
        line(0,121,100*Math.sin(a),121+99*Math.cos(a),1.76,194,-7);
      }
      for(let i=0;i<29;i++){
        const x=132*r()-66,y=132*r()+55;
        spot(x,y,2.1,2.4,126);spot(x-1,y+1,1.17,1.42,213);
      }
    }else{
      c.save();c.translate(0,4);c.scale(.51,.94);
      for(let j=-4;j<=4;j++)blade(0,0,j*.32,147+87*r(),42,j%2?'#ffc3cd':'#ffecdb');
      for(let j=-5;j<=5;j++)blade(0,0,j*.276,103+83*r(),36,j%2?'#ed7b90':'#ffd3c7');
      for(let i=-7;i<=7;i++)blade(0,6,i*.095,66+28*r(),12,'#ffc84a');
      c.restore();
    }
  }
  function willow(){
    for(let i=0;i<10;i++){
      const x=(i-4.5)*21+(r()-.5)*17,h=154+68*r();
      line(0,0,x,h*.25,1.56,112);line(x,h*.25,x,h,1.31,134);
      for(let j=0;j<21;j++){
        const y=h*(.24+j*.036);
        blade(x,y,((j%2)*2-1)*(.25+.56*r()),14+23*r(),3.7+2*r(),105+124*r());
      }
    }
  }
  function bark(){
    c.fillStyle='#a3a3a3';c.fillRect(-129,-10,258,269);
    for(let j=0;j<844;j++){
      const x=(r()-.5)*264,y=r()*289-19,h=6+32*r();
      line(x,y,x+7*r()-3,y+h,j>300?.98:3.78,93+121*r(),r()*10-6);
    }
  }
  return [bough,bough,bough,bough,frond,broadLeaf,broadLeaf,frond,tuft,tuft,tuft,tuft,water,water,willow,bark];
}

export function canopyAtlas(){
  if(typeof document==='undefined')return new T.Texture();
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1024;
  const c=canvas.getContext('2d',{willReadFrequently:true});c.lineCap='round';
  for(let id=0;id<16;id++){
    c.save();c.translate(id%4*256+128,1016-Math.floor(id/4)*256);c.scale(1,-1);
    c.beginPath();c.rect(-122,-2,244,244);c.clip();
    const draw=brush(c,rng(354821+id*72101))[id];draw(id);c.restore();
  }
  const t=new T.CanvasTexture(canvas);
  t.name='Harbor / canopy and understory';t.anisotropy=4;
  return t;
}

// The ordinary alpha-tested diffuse map also feeds Three's shadow depth
// pass. Only the load-bearing crown layer casts, with its still-air outline.
export function bindFoliage(m,texture){
  m.map=texture;
  m.alphaTest=.32;
}

// harborSurface stores the tile, value multiplier, tip deflection in metres
// and the bias towards a sky-facing normal. Deflection is visual only.
export const foliageVertex=`
  if(harborSurface.z>.0){
    float top=fract(uv.y*4.);
    float phase=dot(position.xz,vec2(.51,.34))+position.y*.21;
    float breeze=sin(phase+harborTime*1.83)*.72+sin(phase*2.07-harborTime*2.86)*.28;
    transformed.xz+=vec2(.87,.47)*breeze*harborSurface.z*top*top;
  }
`;
export const foliageFragment=`
  vec2 local=fract(hUv*4.);
  // Fold light around both faces using the same branch normal. Leaves keep
  // their value as the camera crosses a card's plane.
  vec3 up=mat3(viewMatrix)*vec3(0.,1.,0.);
  vec3 foliageNormal=normal*faceDirection;
  normal=normalize(foliageNormal+up*hFx.w);
  // An up-facing vegetation normal can point away from a low camera.
  // Keep the view cosine positive so the Fresnel term does not turn the
  // underside of a backlit leaf into an opaque white patch.
  vec3 eye=normalize(vViewPosition);
  normal=normalize(normal+eye*max(.0,.39-dot(eye,normal)));
  diffuseColor.rgb*=hFx.y/(.28+.72*sampledDiffuseColor.a);
  roughnessFactor=.88;
  metalnessFactor=.0;
  if(hFx.x<14.5){
    float top=abs(hFx.x-12.)<.5?.63:local.y;
    vec3 ink=sampledDiffuseColor.rgb;
    float bloom=smoothstep(.009,.171,max(ink.r,ink.b)-ink.g);
    vec3 pigment=ink.r>=ink.b?vec3(.89,.61,.54):vec3(.68,.65,1.09);
    diffuseColor.rgb=mix(diffuseColor.rgb,ink*pigment,bloom);
    float foot=smoothstep(.018,.38,top);
    diffuseColor.rgb*=mix(hFx.x>=7.5?.36:.48,1.29,top)*(.61+.39*foot);
    float rim=pow(max(dot(harborSun,-hV),.0),3.);
    float transmit=(.053+.264*rim)*mix(1.,.15,harborNight);
    totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.93,.61)*transmit;
    roughnessFactor=.87+.11*(1.-top);
  }
`;

// Grass uses the same land-cover mask as pavement and the flight map.
// Restore a grass albedo in place of tar, wheel tracks and expansion joints.
export const turfFragment=`
    if(turf>.002){
      vec2 uv=point/1280.+.5;
      float mip=max(.0,log2(max(1.,.003*hDistance)));
      vec3 base=textureLod(harborPlan,uv,mip).rgb;
      float tuft=textureLod(harborGrain,point*vec2(.73,.89),max(.0,log2(.75+.63*hDistance))).a;
      float angle=chips.a*4.+.73*stain.a;
      vec2 flow=point+vec2(stain.a,chips.a)*.13;
      vec4 grain=textureLod(harborGrain,flow*vec2(.228,.061),max(.0,log2(.75+.194*hDistance)));
      float straw=smoothstep(.04,.96,grain.r);
      vec2 uvSlope=grain.gb-.5;
      vec2 slope=vec2(dot(uvSlope,vec2(cos(angle),sin(angle))),dot(uvSlope,vec2(-sin(angle),cos(angle))));
      normal=normalize(normal+mat3(viewMatrix)*vec3(slope.x,.0,slope.y)*.67*turf);
      float haze=smoothstep(.35,.72,.32*chips.a+.43*stain.a+.15*grit.a+.10*tuft);
      float mow=.929+.061*sin(point.x*2.19+stain.a*1.71+point.y*.666)*(1.-smoothstep(96.,216.,hDistance));
      vec3 meadow=base*vec3(.74,.80,.53);
      meadow=mix(meadow,vec3(.179,.227,.062),haze*.81);
      meadow*=mow*(.07+.45*tuft+.67*straw+.37*grit.a+.31*aggregate);
      diffuseColor.rgb=mix(diffuseColor.rgb,meadow*(1.-.32*dampness),turf);
    }
`;
