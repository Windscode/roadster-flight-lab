import {frame,halfPi,nightStrip,cross,sub,unit} from './mesh-kit.js';

// Rounded rectangle parameterised by arc length. Its innermost point is
// outside the flight envelope. The polyline used for the deck and analytical
// carriage path agree at each sampled joint on all four bends.
const height=37,extent=744,radius=110,reach=extent-radius;
const straight=2*reach,bend=radius*halfPi,sector=straight+bend;
export const railLength=sector*4;
export function railPose(distance){
  const u=((distance%railLength)+railLength)%railLength;
  const i=Math.floor(u/sector),offset=u-i*sector,a=Math.max(0,offset-straight)/radius;
  const x=offset<=straight?offset-reach:reach+radius*Math.sin(a);
  const z=reach+radius*Math.cos(a),yaw=i*halfPi;
  return {p:frame([0,height,0],yaw)(x,0,z),yaw:yaw+a};
}

const base={layer:'vista',rough:.58,metal:.31};
function segment(k,from,to,support) {
  const a=railPose(from),b=railPose(to);
  const yaw=Math.atan2(a.p[2]-b.p[2],b.p[0]-a.p[0]);
  const len=Math.hypot(a.p[0]-b.p[0],a.p[2]-b.p[2]);
  const center=a.p.map((x,i)=>(x+b.p[i])*.5);
  const f=frame(center,yaw),extend=to-from>40?.18:1.14;
  k.block(center,[len+extend,4.7,16],0x344455,yaw,base);
  for(const s of [-1,1]) {
    k.block(f(0,1.49,s*7.94),[len+extend,.33,.76],0x77dbfa,yaw,nightStrip(1.76,'vista'));
    k.block(f(0,2.55,s*1.76),[len+extend,.45,.59],0x253345,yaw,base);
  }
  if(!support)return;
  const g=frame(a.p,a.yaw);
  k.block(g(0,-height/2-3,0),[6.23,height+6,10.4],0x4d5867,a.yaw,base);
  k.block(g(0,-height,0),[11.6,10.4,17.4],0x273a47,a.yaw,base);
  k.block(g(0,-height-3.29,0),[11.95,3.55,17.82],0x2d4046,a.yaw,base);
  k.block(g(0,-height+4.91,0),[12.11,.74,17.86],0x5c7281,a.yaw,base);
  for(const s of [-1,1]){
    k.beam(g(0,-19,0),g(s*16.2,-2,0),3.29,0x46566a,base);
    k.block(g(s*5.57,-height+.21,-8.73),[.71,9.04,.66],0xa07154,a.yaw,base);
    k.block(g(s*5.57,-height+3.98,-9.068),[.57,.77,.174],0xff984c,a.yaw,nightStrip(2.59,'vista'));
  }
  k.block(g(0,-height+1.72,-8.75),[10.5,.42,.123],0x77d0de,a.yaw,nightStrip(1.97,'vista'));
}
export function buildOrbitRail(k,atlas){
  for(let j=0;j<4;j++){
    const start=j*sector;
    for(let i=0;i<12;i++)segment(k,start+i*straight/12,start+(i+1)*straight/12,true);
    for(let i=0;i<14;i++)segment(k,start+straight+i*bend/14,start+straight+(i+1)*bend/14,i%5===0);
    const yaw=j*halfPi,f=frame([0,height,0],yaw);
    const center=j%2===0?247:-144;
    k.block(f(center,-.47,extent),[136,5.43,41],0x455465,yaw,base);
    k.block(f(center,12.98,extent),[144,1.72,42],0x4f6070,yaw,base);
    for(let i=-3;i<=3;i++){
      const x=center+i*19.84;
      k.block(f(x,13.97,extent),[18.31,.37,31.78],0x153446,yaw,base);
      k.block(f(x,12.03,extent),[1.41,.55,40.81],0x283945,yaw,base);
    }
    for(const s of [-1,1]){
      k.block(f(center,2.91,extent+s*12.26),[136,1.81,16.45],0x6c7576,yaw,base);
      k.block(f(center,3.848,extent+s*4.29),[135,.105,.292],0xffca77,yaw,nightStrip(1.98,'vista'));
      k.block(f(center,12.06,extent+s*20.9),[142,.318,.708],0xffbe6a,yaw,nightStrip(2.16,'vista'));
      for(let i=-3;i<=3;i++){
        const x=center+i*19.84,z=extent+s*14.5;
        k.block(f(x,7.87,z),[1.37,8.55,1.82],0xa2a8a3,yaw,base);
        k.beam(f(x,8.07,z),f(x,11.97,z+5.24*s),.73,0x647583,base);
        k.block(f(x,11.69,z),[15,.16,.43],0xedf9ed,yaw,nightStrip(2.76,'vista'));
        if(i===3)continue;
        const mid=x+9.92;
        if(i%2){
          for(const d of [-1,1])k.block(f(mid+d*4.92,11.32,z),[.241,1.68,.314],0x455465,yaw,base);
          k.block(f(mid,9.34,z),[12.54,2.79,.55],0x224049,yaw,base);
          const board=i===-1?atlas.tiles.shop3:i<0?atlas.tiles.concourse2:atlas.tiles.node19;
          k.sign(f(mid,9.34,z+s*.303),11.9,2.64,yaw+(s<0?Math.PI:0),board,{glow:1.17,layer:'vista'});
          k.block(f(mid,4.12,z),[9.75,.624,1.2],0x293b4c,yaw,base);
          k.block(f(mid,4.49,z),[10.22,.161,1.42],0xb1784c,yaw,base);
        }else{
          k.block(f(mid,5.59,z),[9.46,3.58,4.14],0x243a49,yaw,base);
          k.block(f(mid,7.39,z),[10.31,.33,5.1],0x465564,yaw,base);
          k.block(f(mid,6.03,z+s*2.13),[8.87,1.413,.152],0x97d4de,yaw,nightStrip(1.01,'vista'));
          for(const d of [-1,0,1])k.block(f(mid+d*2.71,5.65,z+s*2.23),[.17,3.31,.23],0x495466,yaw,base);
        }
      }
    }
  }
}

// A coach uses its own cross-sections, window bevels and driving ends. Keep
// surfaces in a small set of indexed instance batches with the same attributes
// as the stationary steelwork, so no separate rail programs are needed.
function coachGeometry(T,material,group){
  const parts=[];
  function batch(name,color,cabs=false){
    const vertices=[],normals=[],effects=[],index=[];
    const bounce=name==='enamel'||name==='cab'?-.104:name==='windscreen'?-.267:0;
    function face(points,facing,glow=bounce,rough=.31,metal=.48) {
      const start=vertices.length/3;
      let n=unit(cross(sub(points[1],points[0]),sub(points[2],points[0])));
      if(n[0]*facing[0]+n[1]*facing[1]+n[2]*facing[2]<0){
        points.reverse();n=n.map(v=>-v);
      }
      for(const [j,p] of points.entries()){
        vertices.push(...p);normals.push(...n);effects.push(glow,rough,metal,0);
        if(j>1)index.push(start,start+j-1,start+j);
      }
    }
    function solid(center,size,glow=0){
      for(let d=0;d<3;d++)for(const s of [-1,1]){
        const a=(d+1)%3,b=(d+2)%3;
        const n=[0,0,0];n[d]=s;
        const loop=[[1,1],[-1,1],[-1,-1],[1,-1]].map(([v,w])=>{
          const p=center.slice();p[d]+=size[d]*.5*s;
          p[a]+=size[a]*.5*v;p[b]+=size[b]*.5*w;return p;
        });
        face(loop,n,glow);
      }
    }
    parts.push({name,color,cabs,vertices,normals,effects,index});
    return {face,solid};
  }
  const enamel=batch('enamel',()=>0xddd9c9);
  const apron=batch('skirt',()=>0x233645);
  const glass=batch('glazing',()=>0x9cbcca);
  const route=batch('livery',i=>[0xeb602e,0x17b4b0,0xf39e31,0x4488cc,0x38a68a,0xe86754][i]);
  const nose=batch('cab',()=>0xe4ddd2,true);
  const windscreen=batch('windscreen',()=>0x233849,true);
  const lamps=batch('lamp',(_,tail)=>tail?0xff452c:0xc0fcff,true);
  // Local +X is the track tangent. The shoulder bends inward above the windows.
  const profile=[[3.31,1.91],[3.72,2.49],[4.64,2.69],[6.31,2.6],
    [6.73,2.29],[7.07,1.59],[7.19,0]];
  const next=profile.map(([y,w])=>[4.4+(y-4.4)*.83,w*.928]);
  const length=8.48;
  function side(x,section,i,s){return [x,section[i][0],section[i][1]*s];}
  for(const s of [-1,1]){
    for(let i=0;i<profile.length-1;i++){
      const y=profile[i][0],facing=[0,y-4.75,s];
      const sheet=i===0?apron:enamel;
      if(i!==2)sheet.face([side(-length,profile,i,s),side(length,profile,i,s),
        side(length,profile,i+1,s),side(-length,profile,i+1,s)],facing);
      const sections=[profile,next,profile.map(([v,w])=>[4.2+(v-4.2)*.46,w*.68]),
        profile.map(([v,w])=>[4.26+(v-4.26)*.201,w*.27])];
      const x=[length,9.61,11.86,12.76];
      for(let j=1;j<x.length;j++){
        const a=sections[j-1],b=sections[j];
        const cap=i===0||i>=2&&j<=2?windscreen:nose;
        cap.face([side(x[j-1],a,i,s),side(x[j],b,i,s),side(x[j],b,i+1,s),
          side(x[j-1],a,i+1,s)],[.42,y-4.75,s]);
      }
      if(i===0){
        nose.face(sections[3].map((_,j)=>side(12.76,sections[3],j,s)).concat(
          [[12.76,sections[3][0][0],0]]),[1,0,0]);
        for(let j=2;j<=3;j++){
          function lens(at,t){
            const edge=side(x[at],sections[at],2,s),next=side(x[at],sections[at],3,s);
            return [edge[0],edge[1]+t*(next[1]-edge[1]),edge[2]+t*(next[2]-edge[2])+.051*s];
          }
          lamps.face([lens(j-1,.013),lens(j,.013),lens(j,.198),lens(j-1,.198)],[.85,0,s],4.55);
        }
      }
    }
    // Frames are the exposed part of the dark inner wall between panes.
    const pane=(x,y)=>[x,y,s*(2.69-.054*(y-4.64))];
    // Window frames follow the pane cut-outs instead of sitting immediately
    // behind them. At several hundred metres the two would fight for depth.
    const frame=(x0,x1,y0,y1)=>apron.face(
      [pane(x0,y0),pane(x1,y0),pane(x1,y1),pane(x0,y1)],[0,0,s]);
    frame(-length,length,4.64,4.95);frame(-length,length,6.14,6.31);
    let left=-length;
    for(let j=-5;j<=5;j++){
      const x=j*1.43,w=.624;
      const door=Math.abs(j)===4;
      const y=door?5.16:4.95;
      frame(left,x-w,4.95,6.14);left=x+w;
      if(door)frame(x-w,x+w,4.95,y);
      glass.face([pane(x-w,y+.12),pane(x-w+.13,y),pane(x+w-.13,y),
        pane(x+w,y+.12),pane(x+w,6.01),pane(x+w-.13,6.14),
        pane(x-w+.13,6.14),pane(x-w,6.01)],[0,0,s],j%3?1.09:.63,.21,.35);
      if(door){
        route.solid([x,4.28,s*2.59],[1.43,.73,.19]);
        apron.solid([x,5.11,s*2.7],[.082,2.49,.088]);
        route.face([[x-.71,6.325,s*2.624],[x+.71,6.325,s*2.624],
          [x+.71,6.43,s*2.564],[x-.71,6.43,s*2.564]],[0,.4,s],1.68);
      }
    }
    frame(left,length,4.95,6.14);
    route.solid([0,4.58,s*2.683],[16.96,.233,.103],.39);
    route.solid([0,6.487,s*2.498],[16.96,.12,.102],.84);
    apron.solid([0,3.205,s*1.76],[15.65,.841,.52]);
    for(const x of [-6.66,6.66]){
      enamel.solid([x,3.241,s*2.09],[3.08,.331,.25]);
      apron.solid([x,7.16,s*.854],[2.24,.318,1.35]);
    }
    lamps.solid([12.77,4.358,.407*s],[.065,.132,.572],4.31);
    apron.face(profile.map((_,i)=>side(s*length,profile,i,1)).concat(
      profile.slice(0,-1).reverse().map(([u,v])=>[s*length,u,-v])),[s,0,0]);
  }
  apron.solid([0,4.575,0],[17.99,1.983,3.2]);
  apron.solid([0,3.32,0],[16.93,.2,3.82]);
  apron.solid([0,5.54,0],[16.95,1.85,3.61]);
  nose.face([[8.48,3.31,-1.92],[8.48,3.31,1.92],[12.76,4.069,.52],[12.76,4.069,-.52]],[0,-1,0]);
  return parts.map(({vertices,normals,effects,index,color,name,cabs})=>{
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
    g.setAttribute('harborSurface',new T.Float32BufferAttribute(effects,4));
    g.setIndex(index);
    const count=cabs?2:cars,inst=new T.InstancedMesh(g,material,fleet*count);
    inst.name='Harbor / offshore rail '+name;
    inst.userData.skipContactAO=true;inst.instanceMatrix.setUsage(T.DynamicDrawUsage);
    inst.frustumCulled=false;inst.renderOrder=100;
    for(let i=0;i<fleet;i++)for(let j=0;j<count;j++)
      inst.setColorAt(i*count+j,new T.Color(color(i,j===1)));
    group.add(inst);
    return {inst,cabs};
  });
}

// All six consists run at the same speed. The last driving end is rotated
// by half a turn while staying on the same arc-length sample as its coach.
const fleet=6,cars=7;
export function createTrains(T,root,material){
  const group=new T.Group();group.name='Harbor / offshore rail traffic';root.add(group);
  const parts=coachGeometry(T,material,group);
  const matrix=new T.Matrix4();
  function update(time){
    for(let i=0;i<fleet;i++)for(let j=0;j<cars;j++){
      const {p,yaw}=railPose(time*28.4+333+i*railLength/fleet-j*17.98);
      matrix.makeRotationY(yaw+(j===cars-1?Math.PI:0)).setPosition(...p);
      for(const {inst,cabs} of parts){
        if(cabs&&j>0&&j!==cars-1)continue;
        inst.setMatrixAt(cabs?2*i+Number(j>0):i*cars+j,matrix);
      }
    }
    for(const {inst} of parts)inst.instanceMatrix.needsUpdate=true;
  }
  update(0);
  return {update,dispose(){
    group.removeFromParent();
    for(const {inst} of parts){inst.dispose();inst.geometry.dispose();}
  }};
}
