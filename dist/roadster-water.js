import * as T from './vendor/three.module.js';
import {glassPoint} from './roadster-body.js';

// A visual film model in body metres. Rain has the mean drift and fall speed
// of harbor/rain.js. The field never changes the physical wind or tyre grip.
const FALL=[.832,-8,-.36],STEP=1/60;
const clamp=T.MathUtils.clamp;
const sweepY=5/13,sweepZ=-12/13;
const depth=p=>sweepY*p.y+sweepZ*p.z;
const pivot=new T.Vector3(...glassPoint('front',.816,.008));
const pivotDepth=depth(pivot);
export const WIPER=Object.freeze({park:-.01,stop:1.61,inner:.15,outer:.977,duration:.97});
const paneSpecs=[['front',40,32,1250],['rear',32,22,810],['left',18,9,270],['right',18,9,270]];
export const WATER_BUDGET=paneSpecs.reduce((n,p)=>n+p[3],0);
const relax=1-Math.exp(-13*STEP);

function frame(){
  return {p:new T.Vector3(),du:new T.Vector3(),dv:new T.Vector3(),n:new T.Vector3(),area:0};
}

// A small cached chart per pane. Tangents are derivatives with respect to
// the UV parameters. Keeping both is important on the swept, narrowing roof.
function chart(name,m,n,maxDrops){
  const nodes=[];
  for(let j=0;j<=n;j++)for(let i=0;i<=m;i++){
    nodes.push(new T.Vector3(...glassPoint(name,i/m,j/n)));
  }
  const reversed=name==='rear'||name==='right',side=name==='left'||name==='right';
  const width=side?84:96,height=side?28:64,stride=width+2;
  const grid=Array(stride*(height+2)).fill(null);
  const tmp=new T.Vector3();
  const pane={name,maxDrops,side,width,height,stride,grid,drops:[],carry:0,peak:0,sample};
  function sample(u,v,out){
    const s=u*m,t=v*n,i=clamp(Math.floor(s),0,m-1),j=clamp(Math.floor(t),0,n-1);
    const k=i+j*(m+1),a=nodes[k],b=nodes[k+1],c=nodes[k+m+1],d=nodes[k+m+2];
    const {p,du,dv,n:normal}=out;
    p.lerpVectors(a,c,t-j);tmp.lerpVectors(b,d,t-j);
    du.subVectors(tmp,p).multiplyScalar(m);p.lerp(tmp,s-i);
    dv.subVectors(c,a).lerp(tmp.subVectors(d,b),s-i).multiplyScalar(n);
    normal.crossVectors(du,dv);out.area=normal.length();
    normal.multiplyScalar((reversed?-1:1)/Math.max(1e-8,out.area));
    return out;
  }
  const test=frame();
  for(let j=0;j<n;j++)for(let i=0;i<m;i++){
    pane.peak=Math.max(pane.peak,sample((i+.5)/m,(j+.5)/n,test).area);
  }
  return pane;
}

// The blade has a fixed projected length in its sweep plane. Intersect
// each radial sample with the actual curved pane, not a deformed plane.
// The same projection in reverse removes only beads the blade has passed.
function sweepPoint(front,angle,r,out){
  const x=pivot.x-r*Math.cos(angle),s=pivotDepth+r*Math.sin(angle);
  let u=.5+x/1.43,v=.008+r*Math.sin(angle)/1.15;
  for(let i=0;i<4;i++){
    const {p,du,dv}=front.sample(u,v,out);
    const dx=x-p.x,ds=s-depth(p),a=depth(du),b=depth(dv),det=du.x*b-dv.x*a;
    u+=(dx*b-ds*dv.x)/det;v+=(ds*du.x-dx*a)/det;
  }
  out.u=u;out.v=v;
  return front.sample(u,v,out);
}
function inSweep(p,lo,hi,r){
  const dx=pivot.x-p.x,ds=depth(p)-pivotDepth,d2=dx*dx+ds*ds;
  if(d2<(WIPER.inner-r)**2||d2>(WIPER.outer+r)**2)return false;
  const theta=Math.atan2(ds,dx),pad=(r+.004)/Math.sqrt(d2);
  return theta>=lo-pad&&theta<=hi+pad;
}

// Signed projections onto a non-orthogonal tangent pair (inverse metric).
function transport(drop,pane,force,h){
  if(drop.r<=.0017&&!drop.vx&&!drop.vy)return true;
  const {du,dv}=drop,uv=du.dot(dv),uu=du.lengthSq(),vv=dv.lengthSq();
  const a=force.dot(du),b=force.dot(dv);
  const mobility=clamp((drop.r-.0017)/.0035,0,1);
  const gain=mobility*mobility*drop.slide/Math.max(1e-9,uu*vv-uv*uv);
  drop.vx+=((a*vv-b*uv)*gain-drop.vx)*relax;
  drop.vy+=((b*uu-a*uv)*gain-drop.vy)*relax;
  drop.u+=drop.vx*h;drop.v+=drop.vy*h;
  if(drop.u<.014||drop.u>.986||drop.v<.018||drop.v>.982||pane.side&&drop.u<.09)return false;
  pane.sample(drop.u,drop.v,drop);
  return true;
}

// Merge touching beads by adding r³ (equal cap shape). A larger bead is
// less pinned. Excess over the display size cap is treated as runoff.
function merge(drop,pane){
  const {width,height,stride,grid}=pane;
  const cell=1+Math.floor(drop.u*width)+(1+Math.floor(drop.v*height))*stride;
  for(let j=-stride;j<=stride;j+=stride){
    for(let k=cell+j-1;k<=cell+j+1;k++)for(let other=grid[k];other;other=other.next){
      if(drop.p.distanceToSquared(other.p)>(drop.r+other.r)**2)continue;
      const volume=drop.r**3+other.r**3,weight=drop.r**3/volume;
      other.r=Math.min(.0075,Math.cbrt(volume));
      other.u+=(drop.u-other.u)*weight;other.v+=(drop.v-other.v)*weight;
      other.vx+=(drop.vx-other.vx)*weight;other.vy+=(drop.vy-other.vy)*weight;
      other.life=Math.max(drop.life,other.life);
      pane.sample(other.u,other.v,other);
      return true;
    }
  }
  drop.next=grid[cell];grid[cell]=drop;
  return false;
}

export function createWaterFilm(){
  const panes=paneSpecs.map(args=>chart(...args));
  const front=panes[0],pool=[],test=frame();
  const inverse=new T.Quaternion(),incident=new T.Vector3(),air=new T.Vector3(),flow=new T.Vector3();
  let carry,seed,angle,cycle,hold,wiped,count,elapsed;
  function reset(){
    for(const pane of panes){
      pool.push(...pane.drops);pane.drops.length=0;pane.grid.fill(null);pane.carry=0;
    }
    carry=cycle=hold=wiped=count=elapsed=0;angle=WIPER.park;seed=0x4f8d3ab2;
  }
  function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  function rain(pane,exposure,speed,h){
    // Uniform trials in UV. Reject on projected area and back faces,
    // including when the vehicle rolls over or outruns the falling rain.
    pane.carry+=h*exposure*262*pane.peak*Math.min(3,speed/8);
    const n=Math.floor(pane.carry);pane.carry-=n;
    for(let i=0;i<n&&pane.drops.length<pane.maxDrops;i++){
      const u=.018+.964*random(),v=.022+.956*random();
      if(pane.side&&u<.1)continue;
      pane.sample(u,v,test);
      if(random()*pane.peak*speed>=-test.n.dot(incident)*test.area)continue;
      const drop=pool.pop()??frame();
      drop.u=u;drop.v=v;drop.r=.00104+.0041*random()**2.42;
      drop.slide=.73+.55*random();drop.life=2.4+3*random();
      drop.age=drop.vx=drop.vy=0;
      pane.sample(u,v,drop);pane.drops.push(drop);
    }
  }
  const angleAt=phase=>WIPER.park+(WIPER.stop-WIPER.park)*.5*(1-Math.cos(phase*2*Math.PI));
  // Keep blade motion on the simulation clock even between liquid ticks.
  const blade=()=>cycle>0?angleAt(clamp(cycle-carry/WIPER.duration,0,1)):WIPER.park;
  function step(exposure,speed,h){
    const old=angle;
    if(cycle>0){
      cycle=Math.max(0,cycle-h/WIPER.duration);
      angle=angleAt(cycle);
      if(!cycle)hold=1.24;
    }else hold=Math.max(0,hold-h);
    const lo=Math.min(old,angle),hi=Math.max(old,angle);
    const dry=h*(1+.6*(1-exposure)+.013*air.length());
    count=0;
    let wet=0;
    for(const pane of panes){
      if(exposure>0)rain(pane,exposure,speed,h);
      if(!pane.drops.length)continue;
      pane.grid.fill(null);
      let kept=0;
      for(const drop of pane.drops){
        drop.life-=dry;drop.age+=h;
        if(drop.life<=0||!transport(drop,pane,flow,h)){pool.push(drop);continue;}
        if(pane===front&&hi>lo&&inSweep(drop.p,lo,hi,drop.r)){
          wiped++;pool.push(drop);continue;
        }
        if(merge(drop,pane)){pool.push(drop);continue;}
        pane.drops[kept++]=drop;
        if(pane===front&&!cycle&&!hold&&inSweep(drop.p,WIPER.park,WIPER.stop,drop.r))wet+=drop.r**2;
      }
      pane.drops.length=kept;count+=kept;
    }
    if(wet>.00215)cycle=1;
    elapsed+=h;
  }
  function update(t,dt,exposure){
    if(!Number.isFinite(dt)||dt<=0||!exposure&&!count&&!cycle)return false;
    carry+=Math.min(dt,.25);
    const n=Math.floor(carry/STEP+1e-8);
    if(!n)return false;
    carry=Math.max(0,carry-n*STEP);
    if(t.quaternion)inverse.copy(t.quaternion).invert();else inverse.identity();
    if(t.velocity)air.copy(t.velocity).negate();else air.set(0,0,0);
    incident.set(...FALL).add(air).applyQuaternion(inverse);
    const speed=incident.length();
    air.applyQuaternion(inverse).clampLength(0,66);
    // Effective terminal slip. Gravity competes with tangential air drag.
    flow.set(0,-9.81,0).applyQuaternion(inverse).multiplyScalar(.018);
    flow.addScaledVector(air,.00056*air.length());
    for(let i=0;i<n;i++)step(exposure,speed,STEP);
    return true;
  }
  reset();
  return {panes,update,reset,get count(){return count;},get angle(){return blade();},get active(){return count>0||cycle>0;},
    surface:(theta,r,out=frame())=>sweepPoint(front,theta,r,out),
    snapshot:()=>({timeS:elapsed,angleRad:blade(),sweeping:cycle>0,wiped,count,
      drops:Object.fromEntries(panes.map(p=>[p.name,p.drops.length]))})};
}
