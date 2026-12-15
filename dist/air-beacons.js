import * as T from './vendor/three.module.js';

// Navigation graphics are a single optional overlay in the city scene.
// The planner, sensors and collision model never query this geometry.
export function createAirBeacons(scene){
  let mesh=null;
  function clear(){
    if(!mesh)return;
    mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();
    mesh=null;
  }
  function attach(plan){
    clear();
    const colors=[],positions=[],mint=new T.Color(0x6effd7),amber=new T.Color(0xffbd68),white=new T.Color(0xe2fff9);
    const quad=(a,b,c,d,color)=>{
      for(const p of [a,b,c,c,d,a]){
        positions.push(...p);colors.push(color.r,color.g,color.b);
      }
    };
    const TAU=2*Math.PI,{x,y,z}=plan.goal.ground;
    const point=(theta,r,height=.055)=>[x+r*Math.sin(theta),y+height,z+r*Math.cos(theta)];
    const arc=(start,end,r,width,color,height,n)=>{
      for(let i=0;i<n;i++){
        const a=start+(end-start)*i/n,b=start+(end-start)*(i+1)/n;
        quad(point(a,r,height),point(b,r,height),point(b,r-width,height),point(a,r-width,height),color);
      }
    };
    for(let i=0;i<8;i++){
      const a=i*TAU/8;
      arc(a+.065,a+TAU/8-.065,2.75,.12,amber,.06,12);
      arc(a+.04,a+TAU/8-.04,1.5,.065,white,.05,8);
      arc(a-.012,a+.012,3,.65,white,.055,2);
      if(i%2===0){
        for(const height of [.12,.27,.42,.57]){
          arc(a-.065,a+.065,2.75,.07,amber,height,4);
          quad(point(a-.04,2.75,height),point(a+.04,2.75,height),
            point(a+.04,2.75,height+.05),point(a-.04,2.75,height+.05),white);
        }
      }
    }
    // Independently visible training references, with no collision body.
    // Short paired brackets mark the 1.25 m precision band at the centre
    // plane. The outer corner ticks mark the full 2.8 m sphere allowance.
    if(plan.trial){
      const {gate:g,sign}=plan.trial;
      const basis=(x,y,z)=>g.normal==='z'?[g.x+x,g.y+y,g.z+z]:[g.x+z,g.y+y,g.z-x];
      const band=(d,x,y,w,h,color)=>quad(basis(x,y,d),basis(x+w,y,d),basis(x+w,y+h,d),basis(x,y+h,d),color);
      for(const i of [-1,1])for(const j of [-1,1]){
        const x=g.width*.5-2.8;
        for(const z of [-g.length*.5,g.length*.5]){
          band(z,x*i,j*3,-i*.9,-j*.09,mint);
          band(z,x*i,j*3,-i*.09,-j*1.16,mint);
        }
        const at=(theta,r)=>basis(i*r*Math.cos(theta),j*r*Math.sin(theta),0);
        for(let q=0;q<10;q++){
          const a=.42+q*.073,b=a+.073;
          quad(at(a,1.25),at(b,1.25),at(b,1.32),at(a,1.32),amber);
        }
        if(j<0)continue;
        for(let s=-g.length*.4;s<g.length*.42;s+=6){
          const u=(x-.35)*i;
          quad(basis(u,-.33,s),basis(u,-.48,s),basis(u-.5*i,-.48,s+sign*2),basis(u-.5*i,-.33,s+sign*2),mint);
        }
      }
    }
    // Paired dashes stay outside the centre of the forward view. Skip
    // the vertical launch column and round off by at least one metre.
    if(plan.arc){
      const {a,b}=plan.arc,dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);
      const at=(s,w)=>[a.x+(s*dx+w*dz)/d,y+.05,a.z+(s*dz-w*dx)/d];
      for(let s=2;s<d-3;s+=1.5)for(const side of [-1,1]){
        const w=side*1.7;
        quad(at(s,w),at(s,w+.09*side),at(s+.65,w+.09*side),at(s+.65,w),mint);
      }
    }
    for(const {a,b,length,dir} of plan.arc?[]:plan.segments.slice(1)){
      const flat=Math.hypot(dir.x,dir.z);
      if(flat<.06)continue;
      const edge=(d,w)=>[a.x+d*dir.x+w*dir.z/flat,a.y+d*dir.y-.78,a.z+d*dir.z-w*dir.x/flat];
      for(let d=1;d<length-1.75;d+=4.5)for(const sign of [-1,1]){
        const r=1.83*sign;
        quad(edge(d,r),edge(d,r+.096*sign),edge(d+1.14,r-.22*sign),edge(d+1.14,r-.316*sign),mint);
      }
      for(const sign of [-1,1]){
        const r=1.85*sign;
        const p0=edge(length,r),p1=edge(length,r+.13*sign);
        quad(p0,p1,[p1[0],b.y+.42,p1[2]],[p0[0],b.y+.42,p0[2]],white);
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,
      transparent:true,depthWrite:false,toneMapped:false,opacity:.92});
    mat.forceSinglePass=true;
    mesh=new T.Mesh(geo,mat);mesh.renderOrder=2;mesh.name='Vesper_air_guidance';
    scene.add(mesh);
  }
  return {attach,clear,visible(value){if(mesh)mesh.visible=value;}};
}
