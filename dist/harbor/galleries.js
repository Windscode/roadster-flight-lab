import {frame,mix,steel,stone} from './mesh-kit.js';

// Double-skin walls. The wind screen is on the shared contact boundary,
// with the occupied façade, sill, service catwalk and jambs behind it.
// All geometry is authored in the local storey frame (positive z outward).
const dark=0x1b2832,alloy=0xa2afae;
const brushed={...steel,layer:'mass'},concrete={...stone,layer:'mass'};
const diode={glow:-1.92,rough:.43,layer:'mass'};
const local={...steel,layer:'structure'};

function enclosure(k,f,w,h,inset,recess,color){
  const half=w/2,b=half-inset;
  const plate=(a,b,c,d,t,m=brushed)=>k.panel([f(...a),f(...b),f(...c),f(...d)],t,m);
  for(const sign of [-1,1]){
    const outer=half*sign,x=b*sign;
    plate([outer,0,.003],[x,0,.003],[x,h,.003],[outer,h,.003],color,concrete);
    plate([x,0,.003],[x,0,-recess],[x,h,-recess],[x,h,.003],mix(color,dark,.55),brushed);
    const u=x+sign*inset*.18,r=x+sign*inset*.61;
    plate([u,.04,.018],[r,.04,.018],[r,h-.04,.018],[u,h-.04,.018],dark);
    plate([u,.04,.033],[u+sign*.06,.04,.033],[u+sign*.06,h-.04,.033],[u,h-.04,.033],alloy);
  }
  for(const y of [0,h]){
    plate([-b,y,0],[-b,y,-recess],[b,y,-recess],[b,y,0],y?dark:alloy);
  }
  const curtain=[f(-b,0,0),f(b,0,0),f(b,h,0),f(-b,h,0)];
  k.mesh('glass',curtain,[[0,0],[b*2,0],[b*2,h],[0,h]],0x638c96,[0,.13,.27,10],'mass');
}

function sunshades(k,face,h,floors,bays,skin,depth,edge,trim,accent,seed){
  const {width:w,f}=face,fh=h/floors;
  const a=w/2-edge;
  const faceStrip=(l,r,low,high,z,color,mat=brushed)=>k.panel([
    f(l,low,z),f(r,low,z),f(r,high,z),f(l,high,z)],color,mat);
  const residence=skin===6,bright=skin===1;
  const stoneColor=bright||residence?mix(trim,0xe6e1d1,.38):mix(trim,0x34495b,.47);
  const slat=skin===2?0xa1523a:bright?0xc4b59b:residence?0xacc8c6:0x5a7283;
  const modules=Math.max(2,Math.round(bays/(residence?2:3))),span=2*a/modules;
  for(let j=0;j<floors;j++){
    const y=j*fh,high=y+fh;
    const slab=residence?.31:bright?.24:.17;
    if(j>0)k.panel([f(-a,y,.068),f(-a,y,-depth),f(a,y,-depth),f(a,y,.068)],stoneColor,concrete);
    faceStrip(-a,a,y,y+slab,.082,stoneColor,brushed);
    faceStrip(-a,a,y+slab,y+slab+.064,.073,dark,brushed);
    if(residence){
      const rail=y+Math.min(1.22,fh*.39);
      faceStrip(-a,a,y+slab,rail,.029,0x5a777c,{material:'glass',layer:'structure'});
      faceStrip(-a,a,rail,rail+.079,.064,alloy);
      for(let n=0;n<modules;n++){
        const left=-a+n*span,open=(j+n+seed)%3>1;
        const length=span*(open?.24:.56);
        const screen=open?slat:mix(slat,trim,.66);
        faceStrip(left,left+length,y+.39,rail,.056,screen,local);
      }
    }else if(skin===2){
      // Tilted copper blades over the opening, with a real return to the
      // inner wall. The two colours read differently in glancing light.
      const y0=high-.64;
      k.panel([f(-a,y0,-depth),f(a,y0,-depth),f(a,y0-.24,.09),f(-a,y0-.24,.09)],slat,brushed);
      faceStrip(-a,a,y0-.35,y0-.24,.097,0xbf7352);
      faceStrip(-a,a,y0-.4,y0-.35,.068,dark,local);
    }
    if((j+Math.floor(seed))%3===0||j===floors-1){
      const left=((j+seed)%2<1?1:-1)*a;
      faceStrip(Math.min(left,left*.33),Math.max(left,left*.33),high-.33,high-.25,.063,
        bright?0xf2cb9f:accent,diode);
    }
  }
  // Deep vertical piers. Outside edges meet the glazed collision skin.
  for(let i=1;i<modules;i++){
    const x=span*i-a,r=bright?.33:residence?.117:.164;
    for(const side of [-1,1]){
      const u=x+side*r;
      k.panel([f(u,0,.051),f(u,0,-depth),f(u,h,-depth),f(u,h,.051)],slat,brushed);
    }
    faceStrip(x-r,x+r,0,h,.054,stoneColor);
    if(bright)faceStrip(x-.077,x+.077,.25,h-.25,.066,dark);
  }
  faceStrip(-w/2,w/2,h-.217,h,.107,trim);
  faceStrip(-w/2,w/2,h-.39,h-.217,.06,dark);
  faceStrip(-w/2+.17,w/2-.17,h-.29,h-.236,.115,accent,diode);
}

export function fitGallery(k,face,h,skin,trim,accent,settings,wall){
  const {f,width:w}=face;
  if(w<8.2||h<2.87||![1,2,6].includes(skin))return false;
  const depth=skin===6?1.31:skin===1?.82:.93;
  const edge=depth+.17;
  const podium=frame(f(0,0,-depth),face.yaw);
  const back={...face,f:podium,width:w-edge*2};
  const count=Math.max(2,Math.round(settings.count*back.width/w));
  wall(k,back,h,{...settings,count});
  enclosure(k,f,w,h,edge,depth,trim);
  sunshades(k,face,h,settings.floors,count,skin,depth,edge,trim,accent,settings.seed);
  return true;
}
