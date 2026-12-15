import {frame,nightStrip,rng,steel,mix} from './mesh-kit.js';
import {deckFor} from '../skyports.js';

// The full roof is a physical driving surface. All maintenance equipment
// sits UNDER the deck, behind flush covers. Cut the membrane around those
// covers instead of stacking translucent or nearly coplanar quads.
const uv=[[0,0],[1,0],[1,1],[0,1]],platinum=0x879397,brass=0xffac47;
const panel=(x,z,w,d)=>[[x+w/2,z-d/2],[x-w/2,z-d/2],[x-w/2,z+d/2],[x+w/2,z+d/2]];
const steelCase={...steel,layer:'mass'};

function terminalWall(k,f,yaw,w,d,h,port){
  const span=Math.min(w*.57,(h-1.75)*4,13.6),high=span/4,cy=-h*.50;
  for(const sign of [1,-1]){
    const frameAt=frame(f(0,cy,sign*d*.5),yaw+(sign<0?Math.PI:0));
    const half=span*.5,dy=high*.5;
    k.block(frameAt(0,0,.066),[span+.36,high+.35,.048],0x1f303a,yaw,steelCase);
    const outline=[[-half,-dy],[half,-dy],[half,dy],[-half,dy]];
    k.mesh('roof',outline.map(([x,y])=>frameAt(x,y,.142)),uv,port.tint,[span,high,port.index,5]);
    for(const s of [-1,1]){
      k.block(frameAt(0,(dy+.095)*s,.134),[span+.32,.073,.026],port.tint,yaw,nightStrip(2.08,'mass'));
      k.block(frameAt((half+.096)*s,0,.132),[.072,high+.17,.032],0x9aafbc,yaw,steelCase);
    }
  }
}

function terminal(k,position,t,port,put){
  const {yaw,w,d,top,bottom}=t;
  const f=frame(position,yaw),c=Math.cos(yaw),s=Math.sin(yaw);
  const dx=port.x-position[0],dz=port.z-position[2];
  const x=dx*c-dz*s,z=dx*s+dz*c;
  put(x,z,14,14,4,port.index,port.tint);
  terminalWall(k,f,yaw,w,d,top-bottom,port);
  for(const sign of [-1,1]){
    const board=z+sign*8.16;
    put(x,board,5.76,1.44,5,port.index,port.tint,sign>0);
    for(const wing of [-1,1]){
      const side=x+wing*5.14;
      put(side,board,3.32,.83,6,6,brass,sign>0);
      // Directional lamps visible across the roofline during descent.
      for(let j=0;j<4;j++)k.block(f(side+(j-1.5)*.83,.012,z+sign*7.49),
        [.63,.023,.19],j<3?port.tint:0xd4fffa,yaw,nightStrip(3.8,'mass'));
    }
    const reach=w*.5-1.01-sign*x-7.35;
    const column=x+sign*(7.35+reach*.5);
    if(reach>1.78){
      const unit=Math.min(2.72,reach*.90);
      put(column,z,unit,unit,2,port.index+.2,platinum);
      for(const side of [-1,1]){
        put(column,z+side*4.78,reach,5.41,1,port.index,platinum);
        put(column,z+side*8.27,reach*.86,1.04,3,port.index,platinum);
      }
    }else{
      put(column,z,reach,14.8,1,port.index,platinum);
    }
    const depth=d*.5-1.11-sign*z-9.56;
    const edgeZ=z+sign*(9.56+depth*.5);
    for(const side of [-1,1]){
      const unit=Math.min(depth,2.48);
      put(side*(w*.5-1.52-unit*.5),edgeZ,unit,unit,2,port.index-.54+side,platinum);
      put(side*w*.14,edgeZ,w*.22,depth,1,port.index,platinum);
      for(let j=0;j<4;j++)k.block(f(side*(w*.5-.66),.012,sign*(d*.5-1.13-j*.71)),
        [.13,.023,.52],port.tint,yaw,nightStrip(4,'mass'));
    }
    put(0,edgeZ,1.10,depth,3,port.index,platinum);
  }
}

function maintenance(t,seed,put) {
  // Alternate between crosswise ribbons, flanking banks and continuous
  // photovoltaic fields. Every bay has a service corridor to its neighbours.
  const r=rng(seed*12565),swap=r()<.45;
  const w=(swap?t.d:t.w)-2.32,d=(swap?t.w:t.d)-2.32;
  const place=(x,z,a,b,kind,col=platinum)=>{
    if(swap)put(z,x,b,a,kind,r()*721,col);
    else put(x,z,a,b,kind,r()*721,col);
  };
  const count=Math.max(2,Math.round(w/(3+r()*4))),pitch=w/count;
  const split=r(),offset=d*(r()-.5)*.39;
  const fan=Math.min(2.8,pitch*.86);
  for(let j=0;j<count;j++){
    const x=(j+.5)*pitch-w*.5;
    const isVent=split<.26?j===0:split>.74?j===count-1:j%3===0;
    if(isVent){
      const row=Math.max(2,Math.floor((d-2.4)/(fan+.37)));
      for(let n=0;n<row;n++){
        const z=(n+.5)*(d-2.4)/row-d*.5;
        place(x,z,fan,fan,2);
      }
      place(x,d*.5-1.31,Math.min(2.9,pitch*.77),1.94,3,0x779098);
      continue;
    }
    const band=split>.48?offset:0;
    for(const sign of [-1,1]){
      const length=d*.5-.95-sign*band;
      const z=(band+sign*(.95+d*.5))*.5;
      const row=Math.max(1,Math.round(length/5.8));
      for(let n=0;n<row;n++)place(x,z+(n+.5-row*.5)*length/row,pitch-.34,length/row-.21,1);
    }
    if(!swap&&j%2===1){
      const sw=Math.min(4.41,pitch-.54);
      put(x,band,sw,sw*.25,6,7,brass);
    }else place(x,band,Math.min(2.9,pitch-.62),1.2,3);
  }
}

function surface(k,f,t,fill,ink,seed,corner){
  const {w,d}=t;
  const a=w*.5,b=d*.5;
  const xyz=points=>points.map(([x,z])=>f(x,0,z));
  const skin=points=>k.mesh('roof',xyz(points),points.map(([x,z])=>[.5-x/w,.5+z/d]),ink,[w,d,seed,0]);
  if(!fill.length){
    skin([[-a+corner,b],[a-corner,b],[a,b-corner],[a,-b+corner],
      [a-corner,-b],[-a+corner,-b],[-a,-b+corner],[-a,b-corner]]);
    return;
  }
  const limit=a-corner;
  skin([[limit,b],[a,b-corner],[a,-b+corner],[limit,-b]]);
  skin([[-limit,-b],[-a,-b+corner],[-a,b-corner],[-limit,b]]);
  const cuts=new Set([-limit,limit]);
  for(const {x,z,w:width,d:depth,kind,idx,col,flip} of fill){
    if(width<=.01||depth<=.01||Math.abs(x)+width/2>limit||Math.abs(z)+depth/2>b)
      throw Error('Service panel outside roof '+JSON.stringify({x,z,width,depth,w,d}));
    cuts.add(x-width*.5);cuts.add(x+width*.5);
    k.mesh('roof',xyz(panel(x,z,width,depth)),flip?[uv[2],uv[3],uv[0],uv[1]]:uv,col,[width,depth,idx,kind]);
  }
  const list=[...cuts].sort((x,y)=>x-y);
  for(let i=1;i<list.length;i++){
    const width=list[i]-list[i-1],x=(list[i-1]+list[i])*.5;
    if(width<1e-8)continue;
    const occupied=fill.filter(p=>Math.abs(p.x-x)<p.w*.5).sort((l,r)=>l.z-r.z);
    let at=-b;
    const strip=to=>{
      if(to<at-.000001)throw Error('Service covers overlap');
      if(to-at>.000001)skin(panel(x,(at+to)*.5,width,to-at));
    };
    for(const p of occupied){strip(p.z-p.d*.5);at=p.z+p.d*.5;}
    strip(b);
  }
}

export function roof(k,position,t,seed,top,accent,color,owner,corner){
  const f=frame(position,t.yaw),fill=[];
  const put=(x,z,w,d,kind,idx,col,flip=false)=>fill.push({x,z,w,d,kind,idx,col,flip});
  const port=deckFor(owner);
  if(port&&top)terminal(k,position,t,port,put);
  else if(top)maintenance(t,seed,put);
  const cover=mix(color,0x83939f,.31+(seed%1)*.37);
  surface(k,f,t,fill,cover,seed,corner);
  if(!top)return;
  for(const x of [-1,1])for(const z of [-1,1]){
    const lens=f(x*(t.w*.5-.24),.012,z*(t.d*.5-.24));
    k.block(lens,[.274,.025,.244],port?.tint||accent,t.yaw,nightStrip(4.8,'mass'));
  }
}
