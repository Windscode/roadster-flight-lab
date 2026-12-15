// Removable instrumentation beyond the expanded flight box. None of
// these field structures replace a collision surface in the driving map.
import * as T from './vendor/three.module.js';
import {cityMeshKit,frame,halfPi} from './harbor/mesh-kit.js';

const enamel=0xe1e4dd,slate=0x364351,iron=0x283440,deep=0x14202a;
const rail=0x92999e,signal=0xf76528,trim=0xffbf53,tube=0xc8d9e2;
const pale=0xc7efff,blue=0x65f2f8;
function controlRoom(k,light){
  const x=29,z=-11;
  // The upper strip faces the takeoff point. Offset glass and angled
  // mullions leave a deep covered observation walk below the control box.
  k.block([x,.24,z],[9.64,.48,26.2],slate);
  k.block([x,2.08,z],[8.8,3.57,25.4],iron);
  k.block([x,5.11,z],[8.86,2.44,24.4],deep);
  for(const [height,width,length,color] of [
    [3.68,11.45,26.68,slate],[3.97,11.09,26.45,enamel],[6.69,12.29,26.78,iron],
    [6.97,12.18,26.68,enamel],[7.21,11.93,26.58,signal]
  ])k.block([x-.34,height,z],[width,.23,length],color);
  for(let j=-2;j<=2;j++){
    const offset=z+4.95*j;
    k.block([24.47,2.1,offset],[.25,3.09,4.46],j===0?deep:slate);
    if(j!==0){
      for(let i=-5;i<=5;i++)k.block([24.31,1.99+i*.24,offset],[.087,.05,4.26],iron);
      for(const s of [-1,1])k.block([24.225,1.25,offset+s*1.83],[.18,1.41,.065],rail);
    }else{
      // The recessed equipment entrance is visible when approaching from the east apron.
      for(const s of [-1,1]){
        const a=offset+s*1.08;
        k.block([24.28,1.98,a],[.1,2.88,2.04],rail);
        k.block([24.2,2.2,a],[.13,1.39,1.8],deep);
        for(let i=0;i<3;i++)k.block([24.1,2.23,a+.60*(i-1)],[.11,1.11,.535],0x1c404e);
        k.block([24.12,.93,a],[.18,.43,1.75],slate);
        k.block([24.01,1.32,a],[.13,.085,1.86],signal);
        light.block([24.03,2.69,a],[.023,.043,1.61],0xffc980);
        k.block([23.92,.56,offset+s*1.68],[.72,.31,.31],deep);
        k.tube([23.83,.66,offset+s*1.68],[23.83,1.45,offset+s*1.68],.081,signal);
        light.block([23.83,1.43,offset+s*1.68],[.11,.075,.11],trim);
      }
      k.block([23.88,3.24,offset],[1.42,.135,4.02],signal);
      light.block([23.29,3.16,offset],[.11,.041,3.79],0xffd6b1);
    }
    k.block([24.18,1.97,offset-2.31],[.49,3.32,.32],enamel);
    k.block([24.1,.88,offset-2.31],[.83,1.34,.42],signal);
    light.block([23.99,3.37,offset],[.11,.097,3.43],pale);
    for(const s of [-1,1]){
      const glass=offset+s*1.158;
      k.block([24.51,5.21,glass],[.12,2.21,2.173],0x153944);
      k.block([24.406,5.18,glass],[.06,.92,2.03],j===0||j===s?0x1e5363:0x1c4353);
      k.block([24.36,4.58,glass],[.12,.16,2.14],iron);
      k.block([24.34,5.76,glass],[.18,.07,2.16],rail);
      k.block([24.28,5.13,glass],[.11,2.24,.079],slate);
      if(j!==1&&j!==-2){
        const desk=glass+s*.55;
        k.block([24.29,4.93,desk],[.1,.44,.74],iron);
        light.block([24.22,4.95,desk],[.048,.33,.64],j===s?0xe89b54:0x5eacc2);
        k.block([24.18,4.93,desk],[.025,.035,.67],slate);
      }
      k.beam([24,4.1,offset+s*2.33],[22.91,6.58,offset+s*2.33],.17,slate);
      light.block([24.4,5.9,offset+s*1.158],[.08,.069,1.56],s>0?blue:0xffd8aa);
    }
  }
  for(let j=-14;j<=14;j++)k.block([23.27,4.58,z+j*.9],[.047,1.07,.042],rail);
  for(const h of [4.44,4.74,5.06])k.tube([23.27,h,z-12.6],[23.27,h,z+12.6],.05,enamel);
  for(let j=0;j<7;j++){
    const u=25.2+j*1.25;
    k.block([u,2,2.01],[.8,3,.19],j<3?signal:enamel);
    k.block([u,5.23,-23.29],[1.12,2.22,.12],0x1f424b);
    k.beam([u,4.02,-23.22],[u,6.65,-24.19],.21,slate);
  }
  k.block([26.2,5.33,-23.76],[5.68,2.42,.44],slate);
  light.block([26.2,3.45,-23.96],[5.96,.076,.08],0xff9d46);
  light.block([22.6,6.4,-11],[.1,.057,25.15],pale);
  // A trussed radio tower with discrete reflectors and a narrow red beacon.
  const x0=29.3,z0=-7;
  for(const [a,b] of [[1,1],[-1,1],[-1,-1],[1,-1]]){
    k.tube([x0+a*.65,7.24,z0+b*.65],[x0+a*.27,13.18,z0+b*.27],.101,enamel);
    for(let i=0;i<5;i++){
      const d=.65-.075*i,f=d-.075,h=7.24+1.18*i;
      k.tube([x0+a*d,h,z0+b*d],[x0-b*f,h+1.18,z0+a*f],.053,rail);
    }
  }
  k.block([x0,13.16,z0],[1.44,.16,1.44],slate);
  k.tube([x0,13.2,z0],[x0,16.78,z0],.1,rail);
  for(const i of [-1,1])k.block([x0+i*.54,12.46,z0],[.22,1.87,.69],enamel);
  light.block([x0,16.79,z0],[.18,.26,.18],0xff3727);
  for(const w of [-16,-13,-10,-3,-.7]){
    k.block([x,7.85,w],[3.4,1.12,1.94],slate);
    for(let v=0;v<7;v++)k.block([x-1.76,7.47+v*.128,w],[.12,.066,1.7],rail);
  }
}

function perimeter(k,light){
  for(const s of [-1,1]){
    for(let j=-4;j<=4;j++){
      const z=-17+9*j,x=23.02*s;
      const f=frame([x,0,z],-s*halfPi);
      for(const d of [-.33,.29]){
        k.block(f(0,.235,d),[.21,.47,8.82],d>0?slate:iron);
        light.block(f(0,.344,d+.107),[.025,.057,3.98],j%2?0xffab4e:pale);
      }
      for(const n of [-4.32,-3.12,3.12,4.32]){
        k.block(f(n,.47,0),[.72,.91,.2],enamel);
        k.block(f(n,.69,.364),[.08,.32,.207],signal);
      }
      k.tube(f(-4.4,1.03,0),f(4.4,1.03,0),.074,tube);
      if(j%2===0){
        k.block(f(0,.53,0),[1.1,1.06,.98],slate);
        k.block(f(0,1.03,0),[1.04,.173,.97],signal);
        k.tube(f(0,1.13,0),f(0,3.1,0),.145,tube);
        k.block(f(0,2.78,0),[.32,.52,.27],deep);
        light.block(f(0,2.78,.17),[.052,.144,.16],blue);
        light.block(f(0,3.13,0),[.187,.16,.18],trim);
      }
    }
    for(const z of [-52,-31,8]){
      const x=24.26*s;
      k.block([x,.63,z],[1.32,1.26,1.45],slate);
      k.tube([x,1.12,z],[x,10.08,z],.23,rail);
      k.tube([x,1.28,z],[x,2.92,z],.35,signal);
      k.block([x,10.08,z],[.37,.24,4.29],iron);
      for(let j=-1;j<=1;j++){
        const p=z+1.42*j;
        k.block([x,9.67,p],[.52,.87,1.3],slate,[0,0,-.39*s]);
        light.block([x-.265*s,9.57,p],[.064,.67,1.16],0xe6faff,[0,0,-.39*s]);
      }
    }
    const f=frame([0,0,s>0?27:-61],s>0?Math.PI:0);
    for(let j=-6;j<=6;j++){
      const n=j*3.36;
      k.block(f(n,.37,0),[3.27,.71,1.03],j%2===0?slate:enamel);
      k.block(f(n,.9,0),[3.25,.36,.46],j%2===0?enamel:signal);
      light.block(f(n,.89,.248),[.7,.102,.047],trim);
    }
  }
}

function signs(root){
  const sheet=document.createElement('canvas');
  sheet.width=1024;sheet.height=416;
  const c=sheet.getContext('2d');
  c.fillStyle='#14222f';c.fillRect(0,0,1024,416);
  c.fillStyle='#f55824';c.fillRect(0,0,432,416);
  c.fillStyle='#fffae8';c.font='900 334px Arial';c.fillText('03',28,324);
  c.font='800 125px Arial';c.fillText('VESPER',465,154);
  c.fillStyle='#90fffa';c.font='800 80px Arial';c.fillText('FLIGHT  LAB',462,252);
  c.fillRect(466,278,527,8);c.font='600 42px Consolas';c.fillText('CONTROL   /   NORTH',466,348);
  const map=new T.CanvasTexture(sheet);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const m=new T.MeshBasicMaterial({map}),g=new T.PlaneGeometry(5.53,2.24);
  const label=new T.Mesh(g,m);
  label.position.set(26.2,5.33,-23.996);label.rotation.y=Math.PI;root.add(label);
  return ()=>{m.dispose();g.dispose();map.dispose();};
}

export function installStation(scene){
  const root=new T.Group();root.name='Range 03 / port telemetry station';scene.add(root);
  const k=cityMeshKit(),lights=cityMeshKit();
  controlRoom(k,lights);perimeter(k,lights);
  const finish=new T.MeshStandardMaterial({roughness:.51,metalness:.37});
  const illum=new T.MeshBasicMaterial({color:new T.Color().setScalar(1.68)});
  const buildings=k.compile(root,{structure:finish});
  const lamps=lights.compile(root,{structure:illum});
  const clear=signs(root);
  for(const {object} of buildings.groups)object.castShadow=true;
  // A two-tone wind streamer on a free pivot. Only visualises the
  // prescribed uniform crosswind. It never feeds the controller.
  const pennant=new T.Group();
  const bright=new T.MeshStandardMaterial({color:signal,side:T.DoubleSide});
  const fabric=new T.MeshStandardMaterial({color:enamel,side:T.DoubleSide});
  const geometries=[];
  for(let j=0;j<5;j++){
    const wide=.47-.047*j;
    const shape=new T.CylinderGeometry(wide-.047,wide,.69,20,1,true);
    const part=new T.Mesh(shape,j%2===0?bright:fabric);
    part.position.y=.345+j*.69;pennant.add(part);geometries.push(shape);
  }
  pennant.position.set(-28.32,6.19,-32);root.add(pennant);
  const vane=new T.Mesh(new T.CylinderGeometry(.072,.072,6.18,8),finish);
  vane.position.copy(pennant.position);vane.position.y-=3.09;root.add(vane);
  function update(wind,t){
    const w=Math.min(1,Math.abs(wind)/9);
    pennant.rotation.z=Math.PI+Math.sign(wind)*w*(1.4+Math.sin(3*t)*.07);
    pennant.rotation.x=Math.cos(2*t)*.064*w;
  }
  function dispose(){
    clear();buildings.dispose();lamps.dispose();finish.dispose();illum.dispose();vane.geometry.dispose();
    bright.dispose();fabric.dispose();for(const g of geometries)g.dispose();
    root.removeFromParent();
  }
  return {update,dispose};
}
