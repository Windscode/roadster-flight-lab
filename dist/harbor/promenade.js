import {frame,halfPi,nightStrip,pose,steel,TAU} from './mesh-kit.js';
import {stripe} from './streets.js';
import {band,leaf} from './inlay.js';

const metal={...steel,layer:'street'},fine={...steel,layer:'detail'};
const brass=0xbb824d,gunmetal=0x284343,drain=0x243237,jade=0x39645d;
const mint=0x97f4c8,amber=0xffbc6c;

// Coping, slots and overflow lips run within the 80 cm solid rim. Use the
// actual outer face, never span the gaps between the canal and the quays.
export function poolEdge(k,g){
  const {id,position:p,size:[w,h,d]}=g,canal=id.includes('-canal-'),garden=id.includes('garden');
  const yaw=id.endsWith('west')?-halfPi:id.endsWith('east')?halfPi:id.endsWith('north')?Math.PI:0;
  const f=frame(p,yaw),top=h/2,length=Math.max(w,d),r=Math.min(w,d)*.5;
  const lip=(y,z,a,b,c,color,opts=metal)=>k.block(f(0,top+y,z),[a,b,c],color,yaw,opts);
  const place=(x,y,z,a,b,c,col,opts=metal)=>k.block(f(x,top+y,z),[a,b,c],col,yaw,opts);
  const strip=(x,z,l,b,c,dy=0,group='street')=>stripe(k,f,x,z,l,b,c,group,0,top+.009+dy);
  const rim=canal?0x4e6367:garden?gunmetal:0x714e3c;
  lip(-.041,r,length,.089,.033,rim,steel);
  lip(-.109,-r,length-.015,.17,.028,rim);
  lip(-.316,-r-.012,length-.025,.069,.038,canal?0x487474:0x488484);
  strip(0,.153,length-.04,.16,drain);
  strip(0,-.082,length-.04,.031,brass);
  const divisions=Math.round(length/(canal?3.3:2.43)),span=length/divisions;
  for(let i=0;i<divisions;i++){
    const x=(i+.5)*span-length*.5;
    strip(x-.5*span,0,.017,.68,0x695b4a,.004);
    for(let j=0;j<11;j++){
      const z=x+((j+.5)/11-.5)*span;
      strip(z,.153,span*.059,.149,i%2?0x8a8073:0x69675c,.005,'detail');
    }
    if(!canal){
      place(x,-.704,r,span-.048,.066,.038,rim);
      if(i%2===0){
        place(x,-.292,r+.007,.78,.173,.059,rim);
        place(x,-.283,r+.039,.618,.07,.029,garden?mint:amber,nightStrip(1.91,'street'));
      }else{
        for(let j=-2;j<=2;j++)place(x+j*.136,-.31,r+.004,.077,.11,.026,brass,fine);
      }
    }else if(i%3===0){
      place(x,-.172,-r-.022,.65,.312,.067,drain);
      for(const s of [-1,1])place(x+.22*s,-.133,-r-.057,.063,.174,.02,amber,fine);
    }
  }
}

function stair(k,g){
  const [w,h,d]=g.size,t=h/2,f=pose(g),q=g.quaternion;
  const step=Number(g.id.split('-').at(-1));
  stripe(k,f,w/2-.059,0,.085,d-.097,gunmetal,'structure',0,t+.011);
  stripe(k,f,w/2-.134,0,.022,d-.2,brass,'street',0,t+.011);
  k.block(f(w/2+.009,t-.104,0),[.031,.044,d-.027],0x65503d,q,metal);
  for(const s of [-1,1]){
    const z=s*d/2;
    k.beam(f(w/2,t-.184,z),f(-w/2,t-.024,z),.073,gunmetal,metal);
    if(h>.58){
      k.block(f(0,-.113,z),[.248,h-.46,.033],0x795039,q,metal);
      k.block(f(0,-.12,z+.022*s),[.104,h-.49,.027],0x423327,q,fine);
    }
    stripe(k,f,0,s*(d*.5-.18),.321,.087,brass,'street',0,t+.018);
    if(step%3===1){
      k.block(f(.202,t-.083,s*1.64),[.037,.083,.36],amber,q,nightStrip(2.88,'street'));
      k.block(f(0,t-.215,z+.028*s),[.198,.078,.042],amber,q,nightStrip(2.39,'street'));
    }
  }
}

function bridge(k,g){
  const f=pose(g),[w,h,d]=g.size,t=h/2,q=g.quaternion;
  if(g.id.includes('-pier-')){
    for(const s of [-1,1]){
      k.block(f(s*w/2,0,0),[.035,h-.27,.361],gunmetal,q,metal);
      for(let j=-1;j<=1;j++)k.block(f(s*(w/2+.019),0,j*.112),[.03,h-.38,.043],brass,q,fine);
      k.block(f(0,s*(t-.21),0),[w+.106,.364,d+.106],gunmetal,q,steel);
      k.block(f(0,s*(t-.311),0),[w+.127,.047,d+.127],mint,q,nightStrip(1.96,'street'));
    }
    k.shade(g.position,w,d,.84,.94);
    return;
  }
  for(const s of [-1,1]){
    const a=s*w/2;
    k.block(f(a,-.039,0),[.041,.153,d-.049],gunmetal,q,steel);
    k.block(f(a+.023*s,-.041,0),[.019,.037,d-.123],amber,q,nightStrip(1.68,'street'));
    stripe(k,f,a-s*.334,0,.12,d-.028,0x35433e,'structure',0,t+.014);
    stripe(k,f,a-s*.53,0,.043,d-.028,brass,'street',0,t+.014);
    const n=Math.ceil(d/2.76);
    for(let i=0;i<n;i++){
      const z=(i+.5)*d/n-d/2;
      k.block(f(a+s*.037,-.044,z),[.06,.201,.184],0x7a846d,q,metal);
      stripe(k,f,a-s*.334,z,.047,.44,mint,'street',1.87,t+.023);
    }
  }
}

export function gardenFittings(k,g){
  const {id}=g;
  if(id.includes('garden-stair-'))stair(k,g);
  else if(id.includes('skywalk-')&&!id.includes('-rail-'))bridge(k,g);
  else if(id.includes('glasshouse-column-')){
    const f=pose(g);
    for(const y of [-1.31,1.34])k.block(f(0,y,0),[.389,.296,.389],gunmetal,g.quaternion,metal);
    k.block(f(0,-1.1,0),[.384,.066,.384],mint,g.quaternion,nightStrip(1.68));
  }
}

// Abstract palmate leaves drawn as bronze and green terrazzo, with a
// continuous dry central aisle. There is no physical step at the inlay.
export function winterGarden(k){
  const p=[-493,0,278],f=frame(p);
  band(k,p,0,4.44,0x26473f,0,TAU,64,'structure');
  band(k,p,4.44,4.571,brass,0,TAU,64,'structure');
  band(k,p,4.9,5.037,jade,0,TAU,64,'structure');
  band(k,p,5.13,5.191,brass,0,TAU,64);
  const raised=frame([-493,.011,278]);
  for(let i=0;i<12;i++){
    const a=i*TAU/12;
    leaf(k,raised,Math.sin(a)*1.13,Math.cos(a)*1.13,a,3.08,.53,0xd2ab6c,i%2?0x82a674:0x436b5c);
    band(k,p,4.57,4.9,0x869c83,a+.019,a+TAU/12-.019,5);
  }
  band(k,[-493,.01,278],.41,.78,brass,0,TAU,24);
  for(const s of [-1,1]){
    const x=8.47*s;
    stripe(k,f,x,0,.704,81.96,gunmetal,'structure');
    stripe(k,f,x+s*.51,0,.057,81.96,brass,'structure');
    stripe(k,f,x-s*.45,0,.101,81.96,jade,'structure');
    for(let j=0;j<41;j++){
      const z=2*j-40;
      stripe(k,f,x,z,.611,1.893,j%2?0x487265:0x3d5a51,'street',0,.019);
      for(let m=-4;m<=4;m++)stripe(k,f,x,z+.186*m,.51,.084,drain,'detail',0,.025);
      if(j%4===0)stripe(k,f,x-s*.454,z,.059,1.35,mint,'street',1.79,.018);
    }
    for(const dir of [-1,1]){
      stripe(k,f,s*1.78,dir*23.16,.054,35.08,brass,'structure');
      stripe(k,f,s*1.9,dir*23.16,.091,35.08,jade,'street');
      for(let i=0;i<9;i++){
        const z=(6.3+i*3.93)*dir;
        leaf(k,f,s*2.03,z,dir===1?s*.93:Math.PI-s*.93,2.11,.318,0x4c7461,0x788872);
      }
    }
  }
}

// Each glass panel has a thick physical chord. The visible skin uses a
// concentric arc midway between chord and circumference, keeping the chord
// centre and both ends within 24 mm. Subfacets soften the moving sun streak.
export function gardenGlass(k,g){
  const f=pose(g),[w,,d]=g.size,[x,y]=g.position;
  const inner=Math.hypot(x+493,y-3),radius=(Math.hypot(inner,w/2)+inner)*.5;
  const half=Math.atan2(w/2,inner),n=6;
  const edge=(j,s)=>{
    const a=half*(j*2/n-1);
    return f(radius*Math.sin(a),inner-radius*Math.cos(a),d*.5*s);
  };
  for(let i=0;i<n;i++){
    const a=2*i/(.518*n),b=2*(i+1)/(.518*n),v=40/.273;
    k.mesh('glass',[edge(i,1),edge(i+1,1),edge(i+1,-1),edge(i,-1)],
      [[a,v],[b,v],[b,0],[a,0]],0x7cafaf,[0,.16,.46,10],'mass');
  }
}

export function gardenArrival(k){
  const p=[-401.4,0,224],f=frame(p);
  band(k,p,4.33,4.42,jade,0,TAU,54,'structure');
  band(k,p,4.51,4.62,brass,0,TAU,54,'structure');
  for(let j=0;j<7;j++){
    const a=TAU*j/7;
    leaf(k,f,.6*Math.sin(a),.6*Math.cos(a),a,j%2?2.84:3.48,.68,jade,0x778457);
    band(k,p,4.04,4.18,brass,a+.014,a+TAU/7-.014,7);
  }
  for(const s of [-1,1]){
    stripe(k,f,-6.74,1.94*s,3.43,.093,jade,'structure');
    stripe(k,f,-6.74,2.13*s,3.43,.054,brass,'structure');
  }
  k.emit(f(-6.11,0,0),amber,6.92,1.12);
  const gate=frame([-400,0,182.8]);
  for(const side of [-1,1]){
    const a=side*7.54;
    stripe(k,gate,a,0,5.78,.463,gunmetal,'structure');
    stripe(k,gate,a,-.372,5.78,.103,brass,'structure');
    stripe(k,gate,a,.376,5.78,.113,jade,'structure');
    for(let i=-4;i<=4;i++)stripe(k,gate,a+i*.62,0,.443,.244,i%3?0x728f7d:mint,'street',i%3?0:1.71,.019);
    k.emit(gate(a,0,0),mint,8.83,.82);
  }
}
