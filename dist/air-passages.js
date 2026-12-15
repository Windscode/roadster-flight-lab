import {AIR_GATES} from './air-gates.js';
import {CityAirspace,AIRFRAME_RADIUS_M,distance,findCorridor} from './airspace.js';

export const GATE_LIMIT=3;
export const gateByCode=code=>AIR_GATES.find(g=>g.code===code);
export const lateralAxis=g=>g.normal==='z'?'x':'z';

export function selectedGates(via){
  if(via===undefined)return [];
  if(!Array.isArray(via)||via.length>GATE_LIMIT||new Set(via).size!==via.length||
    !Array.from(via).every(code=>gateByCode(code)))throw RangeError('gate-list');
  return via.slice();
}

// Reserve the centre plane of each requested aperture during the linking
// legs only. This prevents a search shortcut from crossing a checkpoint
// early or backwards. These search masks never enter the physical world.
function reserve(world,gates){
  const masks=new CityAirspace(gates.map(({x,y,z,width,top,bottom,code,normal})=>({
    type:'box',kind:'search-only',id:code,position:[x,y,z],quaternion:[0,0,0,1],
    size:normal==='z'?[width,top-bottom,.02]:[.02,top-bottom,width]
  })));
  return {hit:(a,b,r,opt)=>world.hit(a,b,r,opt)||masks.hit(a,b,r,opt)};
}
function portals(world,g,r,ceiling){
  // The conservative corridor spans the entire lot, even where the
  // individual piers step back. Start and end clear of the parcel.
  const {normal,x,z,length,width,top,bottom}=g;
  const y=Math.min(g.y,ceiling);
  if(y<bottom+r+.1)throw RangeError('gate-ceiling');
  const end=s=>({x,y,z,[normal]:g[normal]+s*(length/2+r+.3)});
  const lo=end(-1),hi=end(1);
  if(width/2<=r||top-y<=r||world.hit(lo,hi,r))throw RangeError('gate-blocked');
  return [1,-1].map(sign=>({gate:g,sign,y,approach:sign>0?lo:hi,departure:sign>0?hi:lo}));
}

// Cost heuristic in metres. A stop at a turn has a fixed penalty. Each
// connection uses the same A* lattice as direct flight. Enumerate at most
// 2^3 direction choices, sharing solved links, and skip an alternative only
// when its straight-line lower bound cannot beat the best connected route.
function cost(a,b){
  const d=distance(a,b);
  return d<1e-5?0:d+.45*Math.abs(a.y-b.y)+18;
}
function linkCost(points){
  let total=0;
  for(let i=1;i<points.length;i++)total+=cost(points[i-1],points[i]);
  return total;
}
export function passageRoute(world,start,goal,r,ceiling,via){
  const gates=via.map(gateByCode);
  const links=reserve(world,gates),cache=new Map();
  const doors=gates.map(g=>portals(world,g,r,ceiling));
  const routes=[];
  for(let bits=0;bits<(1<<gates.length);bits++){
    const order=doors.map((pair,i)=>pair[(bits>>i)&1]);
    const lines=order.map((p,i)=>[order[i-1]?.departure??start,p.approach]);
    lines.push([order.at(-1).departure,goal]);
    // The traversal cost of the aperture itself is direction-independent.
    routes.push({order,lines,bound:lines.reduce((s,[a,b])=>s+cost(a,b),0)});
  }
  let best=null,visited=0,cause='no-corridor';
  for(const {order,lines,bound} of routes.sort((a,b)=>a.bound-b.bound)){
    if(best&&bound>=best.cost)break;
    let estimate=bound;
    const points=[start],passages=[];
    for(const [i,[a,b]] of lines.entries()){
      const key=[a.x,a.y,a.z,b.x,b.y,b.z].join('/');
      if(!cache.has(key)){
        const link=findCorridor(links,a,b,r,ceiling);
        cache.set(key,link);visited+=link.visited??0;
      }
      const result=cache.get(key);
      if(result.reason){cause=result.reason;break;}
      estimate+=linkCost(result.points)-cost(a,b);
      if(best&&estimate>=best.cost)break;
      points.push(...result.points.slice(1));
      if(order[i]){
        passages.push({...order[i],entryIndex:points.length-1});
        points.push(order[i].departure);
      }else best={cost:estimate,points,passages};
    }
  }
  if(!best)return {reason:cause,visited};
  return {...best,visited,blocked:world.hit(start,goal,r,{nearest:true})};
}

// A clearance certificate for a piecewise linear *measured* CG trace.
// Slab clearance is the minimum of affine functions. On any clipped
// segment its minimum occurs at an endpoint, even when a single step
// crosses the entry, centre and exit planes.
function interpolate(a,b,u){
  return {x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,z:a.z+(b.z-a.z)*u};
}
export function apertureMargin(g,p,r=AIRFRAME_RADIUS_M){
  const axis=lateralAxis(g);
  return Math.min(g.width/2-Math.abs(p[axis]-g[axis]),p.y-g.bottom,g.top-p.y)-r;
}
export class GatePass{
  constructor({gate,sign,y}){
    if(Math.abs(sign)!==1)throw RangeError('gate-direction');
    this.gate=gate;this.sign=sign;this.y=y;
    this.entry=null;this.center=null;this.exit=null;this.minMarginM=Infinity;
    this.reason=null;
  }
  advance(a,b,step,dt){
    if(this.reason)return;
    const g=this.gate,k=g.normal,half=g.length/2;
    const s=(a[k]-g[k])*this.sign,t=(b[k]-g[k])*this.sign;
    const rate=t-s,u=q=>(q-s)/rate;
    const sample=q=>{
      const f=u(q),p=interpolate(a,b,f);
      const lateralM=p[lateralAxis(g)]-g[lateralAxis(g)],verticalM=p.y-this.y;
      return {step:step-1+f,timeS:(step-1+f)*dt,p,lateralM,verticalM,
        offsetM:Math.hypot(lateralM,verticalM),forwardMps:rate/dt,marginM:apertureMargin(g,p)};
    };
    if(!this.entry){
      if(!(s<=-half&&t>=-half&&rate>0))return;
      this.entry=sample(-half);
    }
    if(t< -half||this.center&&t<0){this.reason='gate-reversed';return;}
    const reaches=t>=half;
    const p=s< -half?this.entry.p:a,q=reaches?interpolate(a,b,u(half)):b;
    this.minMarginM=Math.min(this.minMarginM,apertureMargin(g,p),apertureMargin(g,q));
    if(this.minMarginM<0){this.reason='gate-margin';return;}
    if(!this.center&&t>=0)this.center=sample(0);
    if(reaches){this.exit=sample(half);this.reason='passed';}
  }
  result(){
    return {code:this.gate.code,sign:this.sign,targetY:this.y,entry:this.entry,center:this.center,exit:this.exit,
      minMarginM:Number.isFinite(this.minMarginM)?this.minMarginM:null,reason:this.reason};
  }
}
