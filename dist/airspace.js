// Flight planning against the static collision world in metres. A sphere
// covers the entire vehicle at every attitude. Expanding the six face
// planes of a box encloses its exact Minkowski sum with that sphere.
// Conservative corners may reject a clear path. A gap in the lattice is
// never used as evidence that the continuous segment is clear.
const TILE=25,EXTENT=605;
export const AIRFRAME_RADIUS_M=2.8;
const CELL_PAD=7; // max sphere plus requested separation
const tile=x=>Math.floor(x/TILE);
const key=(x,z)=>x*128+z;
const point=(x,y,z)=>({x,y,z});
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const at=(a,b,u)=>point(a.x+(b.x-a.x)*u,a.y+(b.y-a.y)*u,a.z+(b.z-a.z)*u);
function orientedBox(body){
  if(body.type!=='box')throw Error('Unknown collision geometry');
  const [x,y,z,w]=body.quaternion;
  const axes=[
    [1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)],
    [2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)],
    [2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)]
  ];
  const half=body.size.map(d=>d/2);
  const radius=body.size.map((_,k)=>axes.reduce((sum,a,i)=>sum+Math.abs(a[k])*half[i],0));
  const [cx,cy,cz]=body.position;
  return {id:body.id,kind:body.kind,cx,cy,cz,axes,half,radius,
    horizontal:axes[1][1]>1-1e-11,bottom:cy-radius[1],top:cy+radius[1],
    left:cx-radius[0],right:cx+radius[0],back:cz-radius[2],front:cz+radius[2],stamp:0};
}
function insideDeck(box,x,z,extent){
  if(!box.horizontal)return false;
  const dx=x-box.cx,dz=z-box.cz;
  return Math.abs(dx*box.axes[0][0]+dz*box.axes[0][2])+extent<=box.half[0]+1e-7&&
    Math.abs(dx*box.axes[2][0]+dz*box.axes[2][2])+extent<=box.half[2]+1e-7;
}

// Slab intersection in obstacle coordinates. Returns the first fraction
// on the closed segment, including zero if the start lies in the box.
function entry(box,a,b,radius){
  const x=a.x-box.cx,y=a.y-box.cy,z=a.z-box.cz;
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
  let lo=0,hi=1;
  for(let i=0;i<3;i++){
    const n=box.axes[i],h=box.half[i]+radius;
    const p=x*n[0]+y*n[1]+z*n[2],v=dx*n[0]+dy*n[1]+dz*n[2];
    if(Math.abs(v)<1e-10){if(Math.abs(p)>h+1e-9)return Infinity;continue;}
    const u=(-h-p)/v,w=(h-p)/v;
    lo=Math.max(lo,Math.min(u,w));hi=Math.min(hi,Math.max(u,w));
    if(lo>hi+1e-10)return Infinity;
  }
  return lo;
}
const traceStampLimit=1e9;

export class CityAirspace{
  constructor(geometry){
    this.boxes=geometry.map(orientedBox);
    this.cells=new Map();this.stamp=0;
    for(const box of this.boxes){
      for(let x=tile(box.left-CELL_PAD);x<=tile(box.right+CELL_PAD);x++)
        for(let z=tile(box.back-CELL_PAD);z<=tile(box.front+CELL_PAD);z++){
          const index=key(x,z);
          if(!this.cells.has(index))this.cells.set(index,[]);
          this.cells.get(index).push(box);
        }
    }
  }
  hit(a,b,radius,{floor=-Infinity,nearest=false}={}){
    if(!(Number.isFinite(radius)&&radius>=0&&radius<=CELL_PAD&&
      Math.max(Math.abs(a.x),Math.abs(a.z),Math.abs(b.x),Math.abs(b.z))<10000&&
      Number.isFinite(a.y)&&Number.isFinite(b.y)))throw RangeError('Bad envelope');
    const x0=Math.min(a.x,b.x),x1=Math.max(a.x,b.x),z0=Math.min(a.z,b.z),z1=Math.max(a.z,b.z);
    const y0=Math.min(a.y,b.y)-radius,y1=Math.max(a.y,b.y)+radius;
    const limitX=tile(x1),limitZ=tile(z1);
    if(++this.stamp>traceStampLimit){this.stamp=1;for(const box of this.boxes)box.stamp=0;}
    let first=null,min=Infinity;
    for(let ix=tile(x0);ix<=limitX;ix++)for(let iz=tile(z0);iz<=limitZ;iz++){
      const list=this.cells.get(key(ix,iz));
      if(!list)continue;
      for(const box of list){
        if(box.stamp===this.stamp)continue;
        box.stamp=this.stamp;
        if(box.top<y0||box.top<=floor+1e-7||box.bottom>y1||
          x0-radius>box.right||x1+radius<box.left||z0-radius>box.front||z1+radius<box.back)continue;
        const u=entry(box,a,b,radius);
        if(u<min){
          first=box;min=u;
          if(!nearest)return box.id;
        }
      }
    }
    return first?{id:first.id,kind:first.kind,point:at(a,b,min),u:min}:null;
  }
  // Vertical slice through real colliders for the route elevation diagram.
  // Keep overhangs separate, rather than filling the space below them.
  column(x,z){
    const a={x,y:-10,z},b={x,y:200,z},intervals=[];
    for(const box of this.cells.get(key(tile(x),tile(z)))??[]){
      const u=entry(box,a,b,0);
      if(!Number.isFinite(u))continue;
      const v=entry(box,b,a,0);
      intervals.push({id:box.id,kind:box.kind,low:-10+210*u,high:200-210*v});
    }
    return intervals;
  }
  // A site must fit the whole horizontal disk on one flat collider.
  // Never assume that a map click is a navigable deck or an open roof.
  site(x,z,radius,groundY){
    if(!Number.isFinite(x)||!Number.isFinite(z)||Math.max(Math.abs(x),Math.abs(z))>EXTENT)
      throw RangeError('out-of-bounds');
    const candidates=(this.cells.get(key(tile(x),tile(z)))??[])
      .filter(box=>insideDeck(box,x,z,AIRFRAME_RADIUS_M)&&box.top>=-.02&&
        (groundY===undefined||Math.abs(box.top-groundY)<.08))
      .sort((a,b)=>b.top-a.top);
    for(const box of candidates){
      const ground=point(x,box.top,z),approach=point(x,box.top+Math.max(4.3,radius+.6),z);
      if(!this.hit(ground,approach,radius,{floor:ground.y}))
        return {ground,approach,support:box.id,kind:box.kind};
    }
    return null;
  }
}

// Binary min heap with a deterministic tie break. Tentative nodes may
// enter more than once and are discarded on pop if a cheaper path won.
class Frontier{
  queue=[];
  earlier(a,b){return a.f<b.f||a.f===b.f&&(a.h<b.h||a.h===b.h&&a.id<b.id);}
  push(item){
    const q=this.queue;
    let i=q.push(item)-1;
    while(i>0){
      const j=(i-1)>>1;
      if(!this.earlier(item,q[j]))break;
      q[i]=q[j];i=j;
    }
    q[i]=item;
  }
  pop(){
    const q=this.queue,top=q[0],last=q.pop();
    if(q.length){
      let i=0;
      while(i*2+1<q.length){
        let j=i*2+1;
        if(j+1<q.length&&this.earlier(q[j+1],q[j]))j++;
        if(!this.earlier(q[j],last))break;
        q[i]=q[j];i=j;
      }
      q[i]=last;
    }
    return top;
  }
}

function coordinates(lo,hi,step,a,b){
  const axis=new Set([a,b]);
  for(let i=Math.ceil(lo/step);i*step<=hi;i++){
    const q=i*step;
    if(Math.abs(q-a)>.25&&Math.abs(q-b)>.25)axis.add(q);
  }
  return [...axis].sort((x,y)=>x-y);
}
function simplify(points,world,r){
  const path=[points[0]];
  let i=0;
  while(i+1<points.length){
    let j=points.length-1;
    while(j>i+1&&world.hit(points[i],points[j],r))j--;
    path.push(points[j]);i=j;
  }
  return path;
}

const cost=(a,b)=>distance(a,b)+.45*Math.abs(b.y-a.y);
export function findCorridor(world,a,b,r,ceiling,step=10){
  if(!Number.isFinite(step)||step<3||step>100||!Number.isFinite(ceiling)||ceiling<0||ceiling>300)
    throw RangeError('Lattice dimensions');
  if(a.y>ceiling||b.y>ceiling)return {reason:'ceiling'};
  if(world.hit(a,a,r)||world.hit(b,b,r))return {reason:'obstructed'};
  const blocked=world.hit(a,b,r,{nearest:true});
  if(!blocked)return {points:[a,b],visited:0,blocked};
  const xs=coordinates(-EXTENT,EXTENT,step,a.x,b.x);
  const zs=coordinates(-EXTENT,EXTENT,step,a.z,b.z);
  const ys=coordinates(r+.4,ceiling,5,a.y,b.y);
  if(ys.at(-1)<ceiling-.01)ys.push(ceiling);
  const nx=xs.length,nz=zs.length,layer=nx*nz;
  const idOf=(i,j,k)=>i+j*nx+k*layer;
  const num=p=>idOf(xs.indexOf(p.x),zs.indexOf(p.z),ys.indexOf(p.y));
  const position=id=>point(xs[id%nx],ys[Math.floor(id/layer)],zs[Math.floor(id/nx)%nz]);
  const cache=new Map();
  const front=new Frontier();
  const goal=num(b),start=num(a);
  const offer=(id,g,parent)=>{
    const p=position(id),h=cost(p,b);
    const node={id,p,g,h,f:g+h,parent,closed:false};
    cache.set(id,node);front.push(node);
  };
  offer(start,0,null);
  let visited=0;
  while(front.queue.length){
    const here=front.pop(),{id,p}=here;
    if(cache.get(id)!==here)continue;
    if(id===goal){
      const raw=[];
      for(let n=here;n;n=n.parent)raw.push(n.p);
      return {points:simplify(raw.reverse(),world,r),visited,blocked};
    }
    if(++visited>58000)return {reason:'search-budget',visited,blocked};
    here.closed=true;
    const i=id%nx,j=Math.floor(id/nx)%nz,k=Math.floor(id/layer);
    for(let z=Math.max(j-1,0);z<=Math.min(j+1,nz-1);z++)
      for(let x=Math.max(i-1,0);x<=Math.min(i+1,nx-1);x++)
        for(let y=Math.max(k-1,0);y<=Math.min(k+1,ys.length-1);y++){
          const key=idOf(x,z,y),known=cache.get(key);
          if(known?.closed)continue;
          const next=known?.p??point(xs[x],ys[y],zs[z]),g=here.g+cost(p,next);
          if(g>=(known?.g??Infinity)-1e-9||world.hit(p,next,r))continue;
          offer(key,g,here);
        }
  }
  return {reason:'no-corridor',visited,blocked};
}
