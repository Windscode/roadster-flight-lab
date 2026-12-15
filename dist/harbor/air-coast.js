import * as T from '../vendor/three.module.js';
import {coastRelief} from './coast-relief.js';
import {cityMeshKit,frame,light,nightStrip,rng,TAU} from './mesh-kit.js';

const deck={layer:'vista',rough:.61,metal:.29};
const iron=0x1f3344,metal=0x657783,ivory=0xc5c3b3,oxide=0xc15631;
const turbines=[
  // The tip never reaches the western edge of the flyable square.
  {x:-980,z:4,height:127,radius:64,phase:.32},
  {x:-1126,z:214,height:171,radius:91,phase:1.45},
  {x:-986,z:364,height:142,radius:72,phase:.97}
];

// Leave the views along the botanical and industrial axes open. The first
// row near both piers remains reserved for the rail-to-ferry entrances.
export function workingWater(side,x,z){
  return side===3&&Math.abs(x-z*.179)<z*.312||
    side===1&&Math.abs(x+z*.235)<z*.262&&z<1140;
}
function windPort(k){
  const random=rng(73282);
  for(const {x,z,height} of turbines){
    const mast=frame([x,0,z]);
    k.block(mast(0,12,0),[20,50,20],metal,0,deck);
    k.tube(mast(0,24,0),mast(0,height,0),6.8,ivory,deck);
    k.tube(mast(0,30,0),mast(0,69,0),10.46,0x8b9f98,deck);
    k.tube(mast(0,54,0),mast(0,58,0),10.72,oxide,nightStrip(1.22,'vista'));
    k.tube(mast(0,64,0),mast(0,66,0),10.73,0x69edef,nightStrip(1.53,'vista'));
    k.tube(mast(0,height-18,0),mast(0,height-14.4,0),7.44,0xff784c,nightStrip(1.54,'vista'));
    k.tube(mast(0,height-9.2,0),mast(0,height-8,0),7.38,0xffbf8f,nightStrip(2.61,'vista'));
    k.block(mast(3.26,(height+61)*.5,0),[.38,height-74,.57],0x8fd2dd,0,nightStrip(1.02,'vista'));
    k.block(mast(-1.6,height,0),[19.5,10.9,9.01],ivory,0,deck);
    k.block(mast(-5.6,height+5.64,0),[12.4,1.03,7.82],0x59656c,0,deck);
    k.block(mast(-5.6,height+6.36,0),[1.89,1.79,1.95],0xff503a,0,light(4,'vista'));
    k.tube(mast(5.1,height,0),mast(12.9,height,0),8.62,oxide,nightStrip(.94,'vista'));
    const start=25+random()*13;
    for(let j=0;j<5;j++){
      const angle=TAU*j/5;
      k.beam(mast(0,start+14,0),mast(16*Math.cos(angle),7.3,16*Math.sin(angle)),2.65,metal,deck);
    }
  }
  // The transfer wharf is sheltered by the lee of the first ridge.
  k.block([-883,-1.9,166],[53,9,207],0x43505c,0,deck);
  for(let j=0;j<5;j++){
    const z=91+j*37.8;
    const h=14+[6,15,4,29,9][j],clad=j%2?0x596b74:0x4c5e63;
    k.block([-881,h*.5+1.85,z],[33,h,25.4],clad,0,deck);
    k.block([-880,h+2.81,z],[34,2.27,26.3],metal,[0,0,.068],deck);
    k.block([-863,h+1.81,z],[.96,1.19,26.3],0x65eacb,0,nightStrip(1.38,'vista'));
    for(let m=-2;m<=2;m++){
      k.block([-864,h*.42+3,z+m*5.02],[1.34,h*.83,1.16],iron,0,deck);
      k.block([-879+m*5.26,h+4.57,z],[4.87,1.53,20],0x284360,[0,0,.064],deck);
    }
    for(let u=18.51;u<h;u+=4)k.block([-864.42,u,z],[.41,2.25,23.31],0x93cde3,0,nightStrip(.93,'vista'));
    if(j%2){
      k.tube([-881,h,z],[-881,h+18.2,z],3.64,metal,deck);
      k.tube([-881,h+15,z],[-881,h+16.51,z],3.72,0xff6b41,nightStrip(2.68,'vista'));
      k.block([-877,h+13.56,z],[6.38,4.53,6.21],metal,0,deck);
    }
    k.block([-864,11.8,z],[1.68,10.2,20.6],0x293b47,0,deck);
    k.block([-863,16.13,z],[.73,.82,17.55],0x75e3d2,0,nightStrip(2.71,'vista'));
    for(const sign of [-1,1])k.block([-861,10.6,z+sign*12.01],[3.38,16.2,1.45],0x657583,0,deck);
    k.block([-857,3.12,z],[1.88,.81,23.25],j%2?0xffae48:0x57f5de,0,nightStrip(2.59,'vista'));
  }
}

function gantry(k,z,accent){
  const f=frame([964,0,z]);
  for(const s of [-1,1]){
    k.block(f(0,58,s*22),[224,6.83,5.3],accent,0,nightStrip(.71,'vista'));
    k.block(f(0,54.77,s*24.71),[222,.74,.77],0xfbc77f,0,nightStrip(2.48,'vista'));
    for(const side of [-1,1]){
      const x=side*77;
      k.beam(f(x-13,3,s*28),f(x,60,s*22),5.4,accent,deck);
      k.beam(f(x+13,3,s*28),f(x,60,s*22),5.4,accent,deck);
      k.block(f(x,6,s*28),[36.6,7,7.2],iron,0,deck);
      k.block(f(x,9.33,s*28),[35.7,.89,7.46],0xfc8741,0,nightStrip(1.45,'vista'));
      k.beam(f(x-10.62,12,s*31),f(x,57,s*25),1.19,0xff9955,nightStrip(1.44,'vista'));
      for(const front of [-1,1])k.block(f(x+front*14.16,6,s*31.68),[4.86,3.38,.84],metal,0,deck);
    }
    k.beam(f(73,58,s*22),f(79,103,s*22),3.15,metal,deck);
    k.beam(f(-98,61,s*22),f(79,103,s*22),1.11,metal,deck);
    k.beam(f(102,61,s*22),f(79,103,s*22),1.17,metal,deck);
    k.block(f(79,104,s*22),[1.49,1.87,1.49],0xff5530,0,light(4.4,'vista'));
  }
  k.block(f(79,102,0),[6.1,3.8,47],accent,0,deck);
  for(const x of [-95,-72,72,95])k.block(f(x,57,0),[3.37,2.68,46],metal,0,deck);
  for(const x of [-85,-69,69,85])k.block(f(x,57,0),[1.15,.66,45.72],0xfbc788,0,nightStrip(1.15,'vista'));
}
function industrialPort(k) {
  const r=rng(6392);
  k.block([973,-1.58,234],[268,10.73,308],0x43515f,0,deck);
  k.block([973,3.92,234],[269,.66,308],0x526272,0,nightStrip(.107,'vista'));
  for(const z of [115,168,272,356])k.block([973,4.32,z],[256,.22,1.09],0xfaa769,0,nightStrip(1.26,'vista'));
  gantry(k,164,0xcb4d26);
  gantry(k,318,0xf38935);
  for(const line of [164,318]){
    for(const s of [-1,1]){
      k.block([972,4.48,line+s*34.51],[255,.43,1.33],iron,0,deck);
      k.block([972,4.49,line+s*33.73],[255,.47,.39],0xffc075,0,nightStrip(1.31,'vista'));
      for(let i=0;i<9;i++)k.block([853+28*i,4.56,line+s*36.1],[9.51,.22,1.54],0xb2b7b2,0,deck);
    }
    for(const x of [907,1021])for(const s of [-1,1]){
      k.block([x,6.21,line+s*9.98],[32.38,3.92,2.3],metal,0,deck);
      k.block([x,8.44,line+s*9.98],[32.36,.53,2.36],0xf1462b,0,nightStrip(1.69,'vista'));
    }
    k.block([846,24,line],[1.48,41.4,1.48],metal,0,deck);
    k.block([846,45,line],[5.78,3.16,12.32],iron,0,deck);
    k.block([843.05,44.8,line],[.43,2.4,10.21],0x91edff,0,light(3.65,'vista'));
  }
  const colors=[0xaa4a2c,0x254568,0x1d6664,0xb38c57,0xbcc1ab,0x375863];
  for(let row=0;row<8;row++){
    const x=873+row*28;
    for(let j=0;j<6;j++){
      const z=211+j*11.8;
      const h=3.7+Math.floor(r()*4)*4.8;
      k.block([x,h*.5+4.25,z],[23,h,9.8],colors[Math.floor(r()*6)],0,nightStrip(.142,'vista'));
      k.block([x-11.54,h*.5+4.25,z],[.34,h*.84,8.46],0x41515d,0,deck);
      k.block([x-11.74,h*.5+4.25,z],[.28,h*.88,.28],0x9dabaa,0,deck);
    }
  }
  for(const z of [119,231,363]){
    k.block([840,1.6,z],[6.39,7.27,37.3],iron,0,deck);
    k.block([836,4.45,z],[2.07,1.19,36.36],0x64d2ee,0,nightStrip(2.84,'vista'));
  }
}

export function buildOuterCoast(k){
  industrialPort(k);
  windPort(k);
  coastRelief(k);
}

// The hoist follows a bounded spreader test cycle. Horizontal travel is
// possible only at the raised height. Deck and cable remain joined as the
// length changes during dwell.
export function hoistPose(time) {
  const t=((time%104)+104)%104;
  const m=t%52,side=t>=52?-1:1;
  const u=Math.min(1,m/36),v=Math.max(0,(m-36)/16);
  return {x:964-side*57*Math.cos(Math.PI*u),y:40-24*Math.sin(Math.PI*v)**2};
}
function createGantry(root,materials,z,offset) {
  const carriage=new T.Group();carriage.name='Harbor / gantry '+z;root.add(carriage);
  const cable=new T.Group(),spreader=new T.Group();carriage.add(cable,spreader);
  cable.position.y=57;
  const a=cityMeshKit(),b=cityMeshKit(),c=cityMeshKit();
  a.block([0,64.15,0],[14.3,5.6,53.3],metal,0,deck);
  a.block([0,66.8,0],[14.55,1.35,54],0xf98343,0,nightStrip(1.29,'vista'));
  a.block([-4.86,56.34,4.1],[7.45,10.31,8.2],iron,0,deck);
  a.block([-8.65,55.2,4.1],[.58,5.22,8.36],0x9cd3da,0,nightStrip(1.58,'vista'));
  for(const s of [-1,1]){
    a.block([0,59.37,13*s],[10.08,5.07,4.83],iron,0,deck);
    for(const u of [-1,1])b.block([4*u,-.5,13*s],[.47,1,.47],iron,0,deck);
    c.block([0,0,s*12.9],[14,2.41,4.3],0xcd6b25,0,nightStrip(.62,'vista'));
    c.block([-6.4,0,s*13.1],[1.71,1.68,2.71],0xffcd54,0,light(4.1,'vista'));
    c.block([s*4.87,0,0],[1.88,2.93,28.28],0xe89e45,0,nightStrip(1.14,'vista'));
  }
  const parts=[a.compile(carriage,materials),b.compile(cable,materials),c.compile(spreader,materials)];
  return {
    update(time){
      const {x,y}=hoistPose(time+offset);
      carriage.position.set(x,0,z);
      spreader.position.y=y;
      cable.scale.y=57-y;
    },
    dispose(){for(const p of parts)p.dispose();carriage.removeFromParent();}
  };
}

export function createCoastMachinery(root,materials){
  const cranes=[createGantry(root,materials,164,6),createGantry(root,materials,318,38)];
  const rotors=turbines.map(({x,z,height,radius,phase})=>{
    const k=cityMeshKit(),hub=new T.Group();
    hub.position.set(x+12,height,z);
    hub.name='Harbor / ridge rotor';root.add(hub);
    for(let i=0;i<3;i++){
      const a=TAU*i/3;
      function section(t,offset,camber=0){
        const bend=.048*t*t,y=t*radius,w=(bend+offset)*radius;
        return [camber,y*Math.cos(a)-w*Math.sin(a),y*Math.sin(a)+w*Math.cos(a)];
      }
      const points=[[.032,.017],[.14,.046],[.43,.031],[.79,.021],[.89,.017],[.98,.009],[1,.002]];
      for(let j=1;j<points.length;j++){
        const [t0,w0]=points[j-1],[t1,w1]=points[j];
        for(const s of [-1,1]){
          const strip=[section(t0,0,w0*radius*.42),section(t1,0,w1*radius*.42),section(t1,s*w1),section(t0,s*w0)];
          k.panel(strip,j===5?0xff734e:ivory,j===5?nightStrip(1.21,'vista'):nightStrip(.086,'vista'));
        }
      }
    }
    return {hub,batches:k.compile(hub,materials),phase,speed:47/radius};
  });
  return {
    update(time){
      for(const {hub,phase,speed} of rotors)hub.rotation.x=time*speed+phase;
      for(const crane of cranes)crane.update(time);
    },
    dispose(){
      for(const {hub,batches} of rotors){batches.dispose();hub.removeFromParent();}
      for(const crane of cranes)crane.dispose();
    }
  };
}
