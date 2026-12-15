import * as T from './vendor/three.module.js';
import {STRIP} from './jump-course.js';

// One depth-tested draw. All markers belong to the timing overlay, with
// visible gaps in the gate and tarmac tapes. They have no collision body.
export function stripLights(scene,condition){
  const {entryM,exitM,minM,maxM,finishM,radiusM,startZ,widthM}=STRIP;
  const positions=[],colors=[],w=widthM/2;
  const ink=new T.Color(0x081522),gold=new T.Color(0xffae49),ice=new T.Color(0x51ffe1);
  const white=new T.Color(0xf4fcff),red=new T.Color(0xff5534);
  const y=.058;
  const quad=(a,b,c,d,color)=>{
    for(const q of [a,b,c,c,d,a]){
      positions.push(...q);
      colors.push(color.r,color.g,color.b);
    }
  };
  function line(x,z,dx,dz,col,h=y){
    quad([x,h,z],[x+dx,h,z],[x+dx,h,z+dz],[x,h,z+dz],col);
  }
  function screen(x,h,z,dx,dy,col){
    quad([x,h,z],[x+dx,h,z],[x+dx,h+dy,z],[x,h+dy,z],col);
  }
  const stop=finishM-radiusM;
  const lift=condition?.takeoff??-100;
  for(const s of [-1,1]){
    // Segmented ink backing keeps the coloured range cues legible on
    // specular streets. Each ten-metre tick extends outwards.
    for(let d=-8;d<stop;d+=2){
      const col=d<lift-5?white:d<lift+5?gold:d<exitM?ice:white;
      const x=(w+.06)*s;
      line(x-.105,d,.21,1.42,ink);
      line(x-.047,d,.094,1.25,col,y+.004);
      if(d%10===0){
        line(x,d,.54*s,.16,ink);
        line(x,d,.48*s,.11,col,y+.004);
      }
    }
    for(const [d,col] of condition?[[lift,gold],[condition.land,ice]]:[]){
      for(let k=-2;k<=2;k++){
        const z=d+k*2;
        const arrow=(x0,x1,dz,c,h,offset)=>quad(
          [s*x0,h,z+offset],[s*x1,h,z+offset+.64],
          [s*x1,h,z+offset+.64+dz],[s*x0,h,z+offset+dz],c);
        arrow(w-.22,w-.99,.58,ink,y,0);
        arrow(w-.27,w-.93,.33,col,y+.004,.12);
      }
      line((w+.26)*s,d-4.6,.22*s,9.2,col);
    }
    for(let i=0;i<5;i++){
      const z=entryM+(exitM-entryM)*i/4;
      const edge=i===0||i===4;
      screen(s*w,0,z,.063*s,minM,ink);
      screen(s*(w+.08),.1,z,.033*s,minM-.1,ice);
      for(const high of [false,true]){
        const dir=high?1:-1,h=high?maxM:minM;
        const bar=(a,b,c,d,color,offset=0)=>screen(s*(w+a),h+b*dir,z+offset,c*s,d*dir,color);
        if(edge){
          bar(-1.18,-.04,1.47,.23,ink);bar(-.025,-.64,.29,.69,ink);
          bar(-1.11,.016,1.32,.089,ice,-.012);bar(.045,-.57,.128,.67,ice,-.013);
          bar(-.95,.24,.78,.056,white);
          for(let j=0;j<3;j++)bar(-.93+j*.285,-.17,.16,.038,white);
          for(let j=0;j<4;j++)bar(-1.31-j*.34,.035,-.20,.05,ice);
        }else{
          bar(0,0,.055,-.46,ice);
          quad([s*w,h,z],[s*w,h,z+2],[s*w,h-dir*.054,z+2],[s*w,h-dir*.054,z],ice);
        }
      }
    }
    // Finish zone and narrow precision stripe at the 180 m centre.
    line(w*s,stop,.50*s,2*radiusM,ink);
    line((w+.07)*s,stop,.10*s,2*radiusM,red,y+.004);
    for(let n=0;n<14;n++)line((w+.22)*s,stop+n,.22*s,.65,white,y+.004);
    for(const d of [stop,finishM,finishM+radiusM]){
      const h=d===finishM?1.7:.52;
      screen((w+.51)*s,0,d,.43*s,h,ink);
      for(let k=0;k<4;k++)screen((w+.54)*s,h*(.06+.245*k),d-.01,.37*s,h*.16,k%2?white:red);
    }
    line((w-.18)*s,finishM-1.5,-.46*s,3,ice,y+.008);
    for(let k=0;k<4;k++){
      const d=finishM+radiusM-2+k*.5;
      for(let j=0;j<5;j++)line(.5*j*s,d,s*.5,.5,(j+k)%2?white:ink);
    }
  }
  for(const z of condition?[-.1,lift,stop,finishM]:[-.1,stop,finishM]){
    line(-w,z-.28,2*w,.56,ink);
    line(-w,z-.14,2*w,.28,z===stop?red:z===lift?gold:z===finishM?ice:white,y+.004);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const material=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,
    side:T.DoubleSide,opacity:.93,toneMapped:false});
  material.forceSinglePass=true;
  const mesh=new T.Mesh(geometry,material);
  mesh.position.z=startZ;mesh.renderOrder=2;mesh.name='Vesper_Strip_180m';
  scene.add(mesh);
  return ()=>{mesh.removeFromParent();geometry.dispose();material.dispose();};
}
