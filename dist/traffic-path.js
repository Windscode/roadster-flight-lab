import {CITY_STREETS} from './city-plan.js';

const HALF_PI=Math.PI/2;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const wrap=(s,length)=>s-Math.floor(s/length)*length;
const line=id=>CITY_STREETS.find(r=>r.id===id).points[0];

// Two sides of one right-hand-traffic loop. Path coordinates measure rear
// axle travel in metres. The nearest-point query is analytic on each straight
// and circular arc and has no frame-dependent search state.
export function laneLoop({name,x0,x1,z0,z1,y=0,radius=10,offset=2.55,direction=1}){
  const r=radius+direction*offset;
  const hz=z1-z0-2*radius,hx=x1-x0-2*radius;
  if(Math.min(r,hz,hx)<=0||Math.abs(direction)!==1)throw Error('Invalid traffic loop');
  const pieces=[];
  let length=0;
  const edges=[
    [x0+radius,z0+radius,0,1,hz],
    [x0+radius,z1-radius,1,0,hx],
    [x1-radius,z1-radius,0,-1,hz],
    [x1-radius,z0+radius,-1,0,hx]
  ];
  for(const [cx,cz,dx,dz,len] of edges){
    const sx=cx-r*dz,sz=cz+r*dx;
    pieces.push({sx,sz,dx,dz,len,start:length});
    length+=len;
    pieces.push({cx:cx+dx*len,cz:cz+dz*len,dx,dz,len:r*HALF_PI,start:length,arc:true});
    length+=r*HALF_PI;
  }
  function sample(s){
    const u=wrap(direction*s,length);
    let i=0;
    while(i<7&&u>=pieces[i+1].start)i++;
    const p=pieces[i],d=u-p.start;
    if(!p.arc)return {
      x:p.sx+d*p.dx,z:p.sz+d*p.dz,fx:p.dx*direction,fz:p.dz*direction,
      turnIn:direction>0?p.len-d:d,curvature:0
    };
    const a=d/r,c=Math.cos(a),v=Math.sin(a);
    const dx=p.dx*c+p.dz*v,dz=p.dz*c-p.dx*v;
    return {x:p.cx-dz*r,z:p.cz+dx*r,fx:dx*direction,fz:dz*direction,turnIn:0,curvature:direction/r};
  }
  function project(x,z){
    let best=Infinity,at=0;
    for(const p of pieces){
      let d,e;
      if(!p.arc){
        const u=x-p.sx,v=z-p.sz;
        d=clamp(u*p.dx+v*p.dz,0,p.len);
        e=(u-d*p.dx)**2+(v-d*p.dz)**2;
      }else{
        const u=x-p.cx,v=z-p.cz;
        const ahead=u*p.dx+v*p.dz,out=v*p.dx-u*p.dz;
        // Outside the arc sector the closest endpoint was already considered
        // on one of the adjoining straight segments.
        if(ahead<=0||out<=0)continue;
        e=(Math.sqrt(u*u+v*v)-r)**2;
        if(e>=best)continue;
        d=r*Math.atan2(ahead,out);
      }
      if(e<best){best=e;at=p.start+d;}
    }
    return {s:wrap(direction*at,length),distance:Math.sqrt(best)};
  }
  return {name,direction,y,radius:r,length,sample,project,forward:(from,to)=>wrap(to-from,length)};
}
const harbor={
  name:'weave',x0:line('weave-main')[0],x1:line('foundry-main')[0],
  z0:line('canal-link')[2],z1:line('crosstown-link')[2],radius:10.6
};
const court={
  name:'forum',x0:line('forum-main')[0],x1:line('forum-court')[0],
  z0:line('forum-cross-322')[2],z1:line('forum-cross-410')[2],y:line('forum-main')[1],radius:12
};
export const LANES=[harbor,court].flatMap(loop=>[1,-1].map(direction=>laneLoop({...loop,direction})));
