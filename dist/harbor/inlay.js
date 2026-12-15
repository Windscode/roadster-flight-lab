import {TAU} from './mesh-kit.js';

// The centre is on an existing horizontal surface, in world metres. Arrange
// each sector from its inner edge outwards so the winding faces up.
export function band(k,p,inner,outer,col,start=0,end=TAU,n=48,layer='street',glow=0){
  const v=(r,a)=>[p[0]+r*Math.cos(a),p[1]+.012,p[2]+r*Math.sin(a)];
  const opts={material:'marking',layer,glow};
  let a=v(inner,start),b=v(outer,start);
  for(let i=1;i<=n;i++){
    const angle=start+(end-start)*i/n,c=v(inner,angle),d=v(outer,angle);
    k.panel(inner?[a,c,d,b]:[a,d,b],col,opts);
    a=c;b=d;
  }
}

// A forked, two-tone leaf inlaid in paving. The edges leave a vein of
// exposed stone down the centre. Geometry has no raised lip.
export function leaf(k,f,x,z,yaw,length,width,a,b){
  const dx=Math.sin(yaw),dz=Math.cos(yaw);
  const point=(s,u)=>{
    const rise=u*length,spread=width*Math.sin(Math.PI*(.061+u*.891))**.88*s;
    return f(x+rise*dx+spread*dz,.012,z+rise*dz-spread*dx);
  };
  for(const s of [-1,1]){
    for(let j=0;j<8;j++){
      const t=j/8,u=(j+1)/8;
      const q=[point(s*.071,t),point(s*.071,u),point(s,u),point(s,t)];
      k.panel(s<0?q.reverse():q,s>0?a:b,{material:'marking',layer:'street'});
    }
  }
}

// Crop the number or one line of type from a 512 x 128 station tile.
// Print atlas coordinates have a two-pixel inset on every outside edge.
export function stationRegion(tile,x0,y0,x1,y1){
  const u=x=>tile[0][0]+(tile[1][0]-tile[0][0])*(x-2)/508;
  const v=y=>tile[2][1]+(tile[0][1]-tile[2][1])*(y-2)/124;
  return {uv:[[u(x0),v(y1)],[u(x1),v(y1)],[u(x1),v(y0)],[u(x0),v(y0)]]};
}
