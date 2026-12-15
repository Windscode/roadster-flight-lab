import * as T from '../vendor/three.module.js';
import {cityMeshKit,frame,halfPi,light,nightStrip} from './mesh-kit.js';

// An isolated channel between the sloping edge of the physics world and
// the offshore railway. The car cannot enter it even at flight altitude.
const sea=-5,channel=716,terminal=525;
const cruise=10.5,runUp=10,travel=2*terminal/cruise+runUp,dwell=13;
const hull={layer:'vista',rough:.46,metal:.31};
const iron=0x183043,gunmetal=0x354b56,steel=0x607785,white=0xb5bdb9;
const liveries=[0xfa7942,0x33bbd7,0xd3a54a,0x4ab89f];

// Bidirectional hulls berth without rotating. Integrate a trapezoidal speed
// curve so that position, signed speed and spray agree through both stops.
export function ferryPose(time,side){
  const leg=travel+dwell,cycle=leg*2;
  const t=((time+55+side*78.42)%cycle+cycle)%cycle;
  const dir=t<leg?1:-1,a=(dir===1?t:t-leg);
  const offset=Math.min(travel,Math.max(0,a));
  const ramp=Math.min(offset,travel-offset);
  const speed=cruise*Math.min(1,ramp/runUp);
  const d=ramp<runUp?.5*speed*ramp:cruise*(ramp-runUp*.5);
  const x=dir*(offset<travel*.5?d-terminal:terminal-d);
  const p=frame([0,sea,0],side*halfPi)(x,0,channel);
  return {p,x,velocity:speed*dir,moored:a>=travel};
}

export function buildQuays(k,atlas){
  for(let side=0;side<4;side++){
    const yaw=side*halfPi,f=frame([0,sea,0],yaw),color=liveries[side];
    for(const s of [-1,1]){
      const o=f(terminal*s,0,727),p=frame(o,yaw);
      k.block(p(0,.38,0),[76,1.98,11.6],gunmetal,yaw,hull);
      k.block(p(0,1.45,0),[76.3,.27,11.7],steel,yaw,hull);
      for(let j=-5;j<=5;j++){
        const x=j*6.6;
        k.block(p(x,.83,-5.94),[.97,2.03,.44],iron,yaw,hull);
        k.block(p(x,1.38,-6.16),[.93,.47,.085],color,yaw,nightStrip(1.86,'vista'));
        if(j%2===0)k.block(p(x,3.73,1.77),[.38,4.64,.44],white,yaw,hull);
      }
      k.block(p(0,5.96,.42),[61,.68,8.79],gunmetal,yaw,hull);
      k.block(p(0,5.76,-3.96),[61,.13,.17],color,yaw,nightStrip(2.72,'vista'));
      for(const dir of [-1,1]){
        const x=21.8*dir;
        k.block(p(x,3.58,2.35),[10.16,4.08,5.04],steel,yaw,hull);
        k.block(p(x,4.03,-.185),[9.8,2.31,.096],0xffd3a1,yaw,nightStrip(1.18,'vista'));
        for(let j=-3;j<=3;j++)k.block(p(x+j*1.31,4.03,-.26),[.14,2.48,.12],iron,yaw,hull);
        k.block(p(dir*35.9,4.84,-3.84),[.28,7.23,.28],steel,yaw,hull);
        k.block(p(dir*35.9,8.56,-3.84),[.39,.45,.39],dir<0?0x65f5d0:0xff663d,yaw,light(4.6,'vista'));
      }
      k.block(p(0,4.51,-1.83),[10.36,2.45,.24],iron,yaw,hull);
      k.sign(p(0,4.51,-1.965),10,2.24,yaw+Math.PI,atlas.tiles['node'+(s>0?20:19)],{glow:1.13,layer:'vista'});
      // Enclosed footbridge to the platforms outside the railway viaduct.
      const x=terminal*s+19.5;
      for(const z of [726,786]){
        k.block(f(x,10,z),[7.54,20.61,7.54],steel,yaw,hull);
        k.block(f(x,11.52,z-3.78),[3.82,13.63,.26],color,yaw,nightStrip(1.14,'vista'));
      }
      k.block(f(x,18.15,756),[4.68,3.73,60],gunmetal,yaw,hull);
      for(const dir of [-1,1])k.block(f(x+dir*2.33,18.54,756),[.247,1.27,57.4],0x78cbd9,yaw,nightStrip(1.78,'vista'));
    }
  }
}

function catamaran(k,accent){
  function box(x,y,z,w,h,d,c,m=hull){
    k.block([x,y,z],[w,h,d],c,0,m);
  }
  // Section lofts define the two waterlines and the chamfered passenger decks.
  function loft(center,sections,finish){
    const cross=([x,y,w,h,l,r])=>[
      [x,y,center-w],[x,y,center+w],[l,y+h,center+r],[l,y+h,center-r]
    ];
    let last=cross(sections[0]);
    k.panel(last,finish[0],hull);
    for(let j=1;j<sections.length;j++){
      const cur=cross(sections[j]);
      for(let i=0;i<4;i++)k.panel([last[i],cur[i],cur[(i+1)%4],last[(i+1)%4]],finish[i],hull);
      last=cur;
    }
    k.panel(last.slice().reverse(),finish[0],hull);
  }
  for(const s of [-1,1]){
    const z=2.89*s;
    loft(z,[[-12.4,.31,.079,1.02,-13.72,.23],[-9.5,-1.12,.59,2.45,-10.1,1.28],
      [-6,-1.23,.96,2.56,-6,1.38],[6,-1.23,.96,2.56,6,1.38],
      [9.5,-1.12,.59,2.45,10.1,1.28],[12.4,.31,.079,1.02,13.72,.23]],[iron,accent,white,accent]);
    box(0,.74,s*4.249,16.4,.38,.154,iron);
    box(0,1.28,s*4.295,18,.154,.109,0x6ef2e9,nightStrip(2.85,'vista'));
    for(let j=-6;j<=6;j++)box(j*1.42,2.51,3.91*s,.127,2.08,.19,white);
    for(const x of [-7.34,7.34]){
      box(x,2.35,3.966*s,2.08,2.09,.222,accent);
      for(const i of [-1,1])box(x+i*.48,2.72,4.087*s,.71,.83,.073,iron);
    }
    for(const x of [-6,6]){
      box(x,4.73,s*2.27,3.96,.64,1.67,steel);
      box(x,5.064,s*2.27,3.42,.082,1.43,iron);
    }
    box(0,3.58,s*3.85,17.76,.12,.21,accent,light(2.14,'vista'));
    box(s*5.46,5.92,0,.19,2.89,.19,steel);
    box(s*5.46,7.27,0,.24,.26,.24,white,light(4.6,'vista'));
    box(s*5.46,6.54,0,.15,.13,2.92,white);
    for(const end of [-1,1]){
      box(10.94*end,1.97,s*2.96,3.68,.114,.14,white);
      for(let j=0;j<3;j++)box((9.8+j*1.04)*end,1.56,s*2.96,.091,.88,.091,white);
    }
  }
  box(0,1.19,0,22.05,.36,8.5,white);
  loft(0,[[-10.62,1.32,3.4,2.34,-8.82,3.64],[-8.41,1.32,3.88,2.34,-8.32,3.8],
    [8.41,1.32,3.88,2.34,8.32,3.8],[10.62,1.32,3.4,2.34,8.82,3.64]],[iron,0x769cab,steel,0x769cab]);
  box(0,3.79,0,18.66,.389,8.06,white);
  box(0,4.226,0,16.42,.486,6.49,accent);
  for(const side of [-1,1]){
    for(let i=-5;i<=5;i++)
      box(i*1.41,2.59,side*3.917,1.26,1.24,.071,i%3?0xffdf9f:0xbbebf3,nightStrip(1.17,'vista'));
  }
  loft(0,[[-3.61,4.42,2.38,1.39,-2.71,2.03],[3.61,4.42,2.38,1.39,2.71,2.03]],[iron,0x283e54,white,0x283e54]);
  box(0,5.84,0,6.22,.221,4.65,white);
  for(const s of [-1,1]){
    const pane=(y,z)=>[s*(10.649-.769*(y-1.32)),y,z];
    for(let j=-2;j<=2;j++){
      const u=j*1.26;
      k.panel([pane(2.31,u-.58),pane(2.31,u+.58),pane(3.53,u+.58),pane(3.53,u-.58)],
        0x2b4959,{...hull,rough:.154,metal:.56});
    }
    k.beam(pane(2.17,-3.29),pane(2.17,3.29),.094,accent,light(1.89,'vista'));
    for(const d of [-1,1]){
      box(10.89*s,1.62,2.61*d,.28,.147,.44,d>0?0x39f2d2:0xff6c45,light(4.93,'vista'));
      box(6.01*s,4.88,2.29*d,2.08,.345,1.62,gunmetal);
      for(let j=0;j<6;j++)box(s*(4.64+j*.33),5.131,2.26*d,.154,.094,1.28,steel);
    }
    for(let j=-1;j<=1;j++)box(j*1.43,5.05,s*2.29,1.22,.81,.035,0x7ba4ae,nightStrip(.64,'vista'));
    box(0,5.84,s*2.32,5.7,.092,.152,0xffdcac,nightStrip(1.11,'vista'));
    box(0,5.977,s*.853,5.48,.083,1.51,0x264663);
    for(let j=-3;j<=3;j++)box(j*.68,6.033,s*.853,.048,.045,1.49,steel);
    for(let i=-5;i<=5;i++)box(i*1.41,2.45,s*3.964,1.19,.041,.07,gunmetal);
  }
}

export function createFerries(root,materials,shared){
  const fleet=liveries.map((accent,side)=>{
    const boat=new T.Group();boat.name='Harbor / coastal ferry '+side;root.add(boat);
    const k=cityMeshKit();catamaran(k,accent);
    const batches=k.compile(boat,materials);
    boat.rotation.y=side*halfPi;
    return {boat,batches};
  });
  function update(time){
    for(const [side,{boat}] of fleet.entries()){
      const {p,x,velocity}=ferryPose(time,side);
      boat.position.fromArray(p);
      boat.position.y+=.043*Math.sin(time*1.79+side);
      boat.rotation.x=.009*Math.sin(time*.85+side*7);
      shared.harborBoats.value.setComponent(side,x);
      shared.harborWake.value.setComponent(side,velocity/cruise);
    }
  }
  update(0);
  return {update,dispose(){
    for(const {boat,batches} of fleet){boat.removeFromParent();batches.dispose();}
  }};
}
