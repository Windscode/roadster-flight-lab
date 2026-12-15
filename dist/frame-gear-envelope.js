// Geometry only, in mounting coordinates. No renderer, solver or time step.
// Dimensions are checked against AIRFRAME_PARTS, GEAR and the actual meshes
// in frame-gear-envelope.test.mjs. Input is a validated airframe design.
const payloadDensity=1600,jetSize={lift:[.135,.32],trim:[.095,.22]};
const X=[1,0,0],Y=[0,1,0],Z=[0,0,1],basis=[X,Y,Z];
const eps=2e-7; // sub-micrometre tolerance for Float32 mesh boundaries
const vector=v=>[v.x,v.y,v.z];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const add=(a,b,k=1)=>[a[0]+k*b[0],a[1]+k*b[1],a[2]+k*b[2]];
const scale=(a,k)=>[a[0]*k,a[1]*k,a[2]*k];
const unit=a=>scale(a,1/Math.hypot(...a));

// Rotate local +Y onto the given unit axis. Match the renderer's half-turn
// about Z at antiparallel alignment, including its near-pole cutoff.
function orient([x,y,z]){
  if(1+y<1e-8)return [[-1,0,0],[0,-1,0],Z];
  const k=2/(x*x+z*z+(1+y)**2),u=k*(1+y);
  return [[1-k*x*x,-x*u,-k*x*z],[x*u,1-k*(x*x+z*z),z*u],[-k*x*z,-z*u,1-k*z*z]];
}
const compose=([x,y,z],v)=>add(add(scale(x,v[0]),y,v[1]),z,v[2]);

function support(shape,n){
  const {axes,half,r}=shape,d=Math.abs(dot(axes[0],n));
  if(r)return half*d+r*Math.sqrt(Math.max(0,1-d*d));
  return half[0]*d+half[1]*Math.abs(dot(axes[1],n))+half[2]*Math.abs(dot(axes[2],n));
}
function shape(p,axes,half,r=0){
  const body={p,axes,half,r};
  body.extent=basis.map(n=>support(body,n));return body;
}

const feet=[['FR',-1,1],['FL',1,1],['RR',-1,-1],['RL',1,-1]].map(([foot,sx,sz])=>{
  const x=.66*sx,z=.92*sz,across=unit([sz,0,-sx]),out=unit([sx,0,sz]);
  // The 130 mm radius covers the slider, sole, coil, fasteners and
  // pivoting links at every stroke from 0 to 160 mm. The narrower
  // inboard saddle occupies local z = [-119,+35] mm above the flange.
  const base=-1,flange=-.4209,seat=-.3705;
  return {foot,zones:[
    shape([x,(base+flange)/2,z],[Y],(flange-base)/2,.13),
    shape(add([x,(flange+seat)/2,z],out,-.042),[across,Y,out],[.036,(seat-flange)/2,.077])
  ]};
});

// Each row bounds the square rail profile over a fraction of its span.
// Separate the two sleeves, collars and end sockets. A single maximum
// width would incorrectly report hits against the standard lift rails.
const railBands=[[0,.104,.0815],[.104,.17,.068],[.17,.46,.059],[.46,.52,.068],
  [.52,.87,.055],[.87,.914,.068],[.914,1,.0695]];

function pieces(part){
  const p=vector(part.position),cargo=part.massKg!==undefined;
  let axes=basis,to=p,edge=0;
  const pieces=[];
  if(cargo){
    edge=Math.cbrt(part.massKg/payloadDensity);
    pieces.push(shape(p,basis,[edge/2,edge/2,edge/2]));
  }else{
    const [r,h]=jetSize[part.kind],d=unit(vector(part.direction));
    pieces.push(shape(p,[d],h/2,r));
    axes=orient(d);to=add(p,axes[1],.185*h);
    if(1+d[1]<1e-8&&d[1]!==-1)pieces.push(shape(p,[axes[1]],h/2,r));
  }
  // Reproduce the installed straight route in frame-model.js, including
  // how a rail rolls when its parent valve is tilted. No guessed routing.
  const k=((to[0]/.738)**6+(to[1]/.302)**6+(to[2]/1.035)**6)**(1/6);
  if(k<=1)return pieces;
  const from=scale(to,1/k);
  if(cargo){
    const inward=add(from,p,-1),face=Math.max(...inward.map(Math.abs));
    if(face<=.412*edge)return pieces;
    to=add(p,inward,.412*edge/face);
  }
  const delta=add(to,from,-1),span=Math.hypot(...delta);
  if(span<.015-eps)return pieces;
  const axis=scale(delta,1/span);
  const rail=orient(axes.map(v=>dot(axis,v))).map(v=>compose(axes,v));
  const socket=cargo?Math.min(1,edge/.25):part.kind==='trim'?.74:1;
  const gauge=Math.min(1,span/.29)*socket;
  for(const [a,b,r] of railBands){
    const w=r*gauge;
    pieces.push(shape(add(from,rail[1],span*(a+b)/2),rail,[w,span*(b-a)/2,w]));
  }
  return pieces;
}

// A single separating axis suffices to rule out contact. For cylinders,
// the finite axis set may retain false positives. Non-positive results are
// signed projection margins of the envelopes, not mesh penetration depths.
function margin(a,b){
  let best=-Infinity;
  for(let i=0;i<3;i++){
    best=Math.max(best,Math.abs(a.p[i]-b.p[i])-a.extent[i]-b.extent[i]);
    if(best>eps)return best;
  }
  const delta=add(b.p,a.p,-1);
  function check(axis){
    const length=Math.sqrt(dot(axis,axis));
    if(length<1e-10||best>eps)return;
    const n=scale(axis,1/length);
    best=Math.max(best,Math.abs(dot(delta,n))-support(a,n)-support(b,n));
  }
  check(delta);check([delta[0],0,delta[2]]);
  if(a.r&&b.axes===basis){
    const closest=i=>delta[i]-Math.max(-b.half[i],Math.min(b.half[i],delta[i]));
    check([closest(0),0,closest(2)]);
  }
  for(const u of a.axes)check(u);
  for(const v of b.axes)check(v);
  for(const u of a.axes)for(const v of b.axes){
    if(best>eps)return best;
    check(cross(u,v));
    if(a.r)check(add(v,u,-dot(u,v)));
    if(b.r)check(add(u,v,-dot(u,v)));
  }
  return best;
}

// One row per affected foot and module, including its attachment rail.
// The core seat is a designed joint. This does not test module against
// module, exhaust, deflection, tolerances or the landing surface.
export function gearWarnings(design){
  const warnings=[];
  for(const part of [...design.payloads,...design.nozzles]){
    const bodies=pieces(part);
    for(const {foot,zones} of feet){
      let clearanceM=Infinity;
      for(const body of bodies)for(const zone of zones)clearanceM=Math.min(clearanceM,margin(zone,body));
      if(clearanceM<=eps)warnings.push({foot,id:part.id,clearanceM:clearanceM>=-eps?0:clearanceM});
    }
  }
  return warnings;
}
