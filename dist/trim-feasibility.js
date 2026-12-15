/** Static wrench certificate for the actual symmetric ten-nozzle layout.
 *
 * Four mirror-mounted jets have one free diagonal load split after Fy / Tx / Tz
 * have been imposed. Testing the whole feasible interval, rather than its
 * equal-front/rear candidate, retains that freedom when one jet is derated.
 * Side and axial opposing pairs cannot enlarge their signed force bounds.
 * This is a static allocation certificate; valves, momentum, gas depletion
 * and recovery trajectories are deliberately outside its claim.
 */
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const EPS=1e-7;
export const TRIM_TOLERANCES=Object.freeze({forceN:.05,torqueNm:.05,boundN:EPS});

function geometry(nozzles){
  if(nozzles.length!==10)return null;
  // The adjustable front/rear lift arms and the fixed yaw arms need not
  // coincide. Use the installed positions, also after a workshop refit.
  const a=Math.abs(nozzles[0].position.x),z=Math.abs(nozzles[0].position.z);
  const sideZ=Math.abs(nozzles[4].position.z),h=-nozzles[4].position.y;
  const {direction:n0,position:p0}=nozzles[0];
  const u=-n0.x,c=n0.y,v=n0.z,d=-p0.y;
  const signs=[[-1,1],[1,1],[-1,-1],[1,-1]];
  if(!(a>0&&z>0&&sideZ>0&&h>=0))return null;
  const close=(x,y)=>Math.abs(x-y)<1e-9;
  if(!close(Math.hypot(u,c,v),1)||!(c>0&&z*c+d*v>0&&a*c+(d-h)*u>0))return null;
  for(let i=0;i<4;i++){
    const n=nozzles[i],s=nozzles[i+4],[sx,sz]=signs[i];
    if(!close(n.position.x,sx*a)||!close(n.position.z,sz*z)||!close(n.position.y,-d)||
      !close(n.direction.x,sx*u)||!close(n.direction.y,c)||!close(n.direction.z,sz*v)||
      !close(s.position.z,sz*sideZ)||!close(s.position.y,-h)||!close(s.direction.x,-sx)||!close(s.direction.y,0)||!close(s.direction.z,0))return null;
  }
  for(let i=8;i<10;i++)if(!close(nozzles[i].position.x,0)||!close(nozzles[i].position.y,0)||!close(nozzles[i].direction.x,0)||!close(nozzles[i].direction.y,0)||!close(nozzles[i].direction.z,i===8?1:-1))return null;
  return {a,z,sideZ,h,d,u,c,v,k:z*u-a*v,canted:u!==0||v!==0};
}

// The live allocator may use a feasible combination directly. It still has
// to pass through the dynamic valves, finite propellant and power limits.
export function exactWrenchForces(nozzles,maxes,desiredWrench){
  const g=geometry(nozzles);
  if(!g)return null;
  const solution=intervalSolution(g,maxes,desiredWrench);
  return solution.feasible?solution.forces:null;
}

export function staticWrenchFeasible(nozzles,maxes,desiredWrench){
  const g=geometry(nozzles);if(!g)throw new Error('Static trim certificate does not support this nozzle geometry');
  return intervalSolution(g,maxes,desiredWrench).feasible;
}

// Use the signed diagonal thrust q = -FR+FL+RR-RL and a nonnegative
// wrench multiplier lambda. Every capacity is linear in (lambda,q).
// Intersect the lower/upper lines at lambda=1 for a command and pair
// them to find the last feasible lambda for the same wrench direction.
function cantedInterval(g,m,w,findScale=false){
  const {a,z,sideZ:s,h,d,u,c,v,k}=g;
  const [fx,fy,fz,tx,ty,tz]=w;
  const lift=fy/c, x=(tz-h*fx)/(a*c+(d-h)*u), front=-tx/(z*c+d*v);
  const side=fx-u*x, axial=fz-v*front;
  let lower=-Infinity,upper=Infinity,limit=Infinity,possible=true;
  const lows=[],highs=[];
  function bound(alpha,beta,lo,hi){
    if(Math.abs(beta)<1e-13){
      possible&&=alpha>=lo-EPS&&alpha<=hi+EPS;
      if(alpha!==0)limit=Math.min(limit,(alpha>0?hi:lo)/alpha);
      return;
    }
    const l=beta>0?lo:-hi,r=beta>0?hi:-lo;
    const b=Math.abs(beta),slope=beta>0?-alpha:alpha;
    lower=Math.max(lower,(l+slope)/b);
    upper=Math.min(upper,(r+slope)/b);
    if(findScale){lows.push([l,slope,b]);highs.push([r,slope,b]);}
  }
  const base=[lift-x+front,lift+x+front,lift-x-front,lift+x-front].map(f=>f/4);
  const sign=[-1,1,1,-1];
  for(let i=0;i<4;i++)bound(base[i],sign[i]/4,0,m[i]);
  const sf=(side+ty/s)/2,sr=(side-ty/s)/2,j=k/(2*s);
  bound(sf,-j,-m[5],m[4]);bound(sr,j,-m[7],m[6]);bound(axial,0,-m[9],m[8]);
  if(findScale){
    for(const [l,ls,lb] of lows)for(const [r,rs,rb] of highs){
      const slope=ls*rb-rs*lb;
      if(slope>Number.EPSILON*8*(Math.abs(ls*rb)+Math.abs(rs*lb)))
        limit=Math.min(limit,(r*lb-l*rb)/slope);
    }
    return Number.isFinite(limit)?Math.max(0,limit):null;
  }
  // Total side thrust = max(|side|, |ty - k q| / s). Among minimum
  // flow allocations, prefer the one nearest equal diagonal loading.
  const preferred=Math.abs(j)<1e-13?0:Math.sign(ty)*Math.max(0,Math.abs(ty)-Math.abs(side)*s)/k;
  const q=lower<=upper?clamp(preferred,lower,upper):(lower+upper)/2;
  const f=sf-j*q,r=sr+j*q;
  const raw=[...base.map((v,i)=>v+sign[i]*q/4),f,-f,r,-r,axial,-axial];
  return {feasible:possible&&lower<=upper+EPS,
    forces:raw.map((v,i)=>clamp(v,0,m[i])),
    diagonalIntervalN:{minimum:base[1]+lower/4,maximum:base[1]+upper/4}};
}

function intervalSolution(g,maxes,w){
  if(g.canted)return cantedInterval(g,maxes,w);
  const [fx,fy,fz,tx,ty,tz]=w;
  const frontSide=(fx+ty/g.sideZ)/2,rearSide=(fx-ty/g.sideZ)/2;
  const frontLift=(fy-tx/g.z)/2,rearLift=(fy+tx/g.z)/2;
  const positiveXLift=(fy+(tz-g.h*fx)/g.a)/2;
  // t is front-left (+X) thrust. The other three follow from the wrench.
  const lower=Math.max(0,frontLift-maxes[0],positiveXLift-rearLift,positiveXLift-maxes[3]);
  const upper=Math.min(maxes[1],frontLift,maxes[2]-rearLift+positiveXLift,positiveXLift);
  const signedPairs=[[frontSide,-maxes[5],maxes[4]],[rearSide,-maxes[7],maxes[6]],[fz,-maxes[9],maxes[8]]];
  const feasible=lower<=upper+EPS&&signedPairs.every(([v,min,max])=>v>=min-EPS&&v<=max+EPS);
  const t=(lower+upper)/2;
  const forces=[frontLift-t,t,rearLift-positiveXLift+t,positiveXLift-t,
    Math.max(0,frontSide),Math.max(0,-frontSide),Math.max(0,rearSide),Math.max(0,-rearSide),Math.max(0,fz),Math.max(0,-fz)].map((v,i)=>clamp(v,0,maxes[i]));
  return{feasible,forces,diagonalIntervalN:{minimum:lower,maximum:upper},signedPairs};
}

// Largest non-negative scale of the entire requested wrench. Every lower
// bound for t must be <= every upper bound. Pairing the four lower and four
// upper bounds above gives four non-negativity conditions on group totals
// plus eight finite limits on scale. The other four pairs are identities.
// This avoids treating a raw sum of forces as support at zero torque.
function maximumScale(g,m,w){
  if(g.canted)return cantedInterval(g,m,w,true);
  const [fx,fy,fz,tx,ty,tz]=w;
  const f=(fy-tx/g.z)/2,r=(fy+tx/g.z)/2,p=(fy+(tz-g.h*fx)/g.a)/2,n=fy-p;
  const sf=(fx+ty/g.sideZ)/2,sr=(fx-ty/g.sideZ)/2;
  if(Math.min(f,r,p,n)<-1e-10)return 0;
  const limit=(v,cap)=>v>1e-10?cap/v:Infinity;
  const scale=Math.min(
    limit(f,m[0]+m[1]),limit(r,m[2]+m[3]),limit(n,m[0]+m[2]),limit(p,m[1]+m[3]),
    limit(f-p,m[0]),limit(p-r,m[1]),limit(r-p,m[2]),limit(p-f,m[3]),
    limit(Math.abs(sf),sf>0?m[4]:m[5]),limit(Math.abs(sr),sr>0?m[6]:m[7]),
    limit(Math.abs(fz),fz>0?m[8]:m[9]));
  return Number.isFinite(scale)?scale:null; // Zero wrench has no finite limit.
}

function wrenchFromColumns(nozzles,forces){
  const result=Array(6).fill(0);nozzles.forEach((n,i)=>n.column.forEach((v,k)=>result[k]+=v*forces[i]));return result;
}

// Only used to describe an infeasible request's bounded residual. It does not
// decide feasibility and is not the vehicle's dynamic allocation algorithm.
function boundedResidualCandidate(nozzles,maxes,desired,initial){
  const scales=[22000,22000,22000,32000,32000,14000];
  const columns=nozzles.map((n,i)=>n.column.map((v,k)=>v*maxes[i]/scales[k]));
  const fractions=initial.map((v,i)=>maxes[i]>0?v/maxes[i]:0);
  const achieved=wrenchFromColumns(nozzles,initial),residual=desired.map((v,k)=>(v-achieved[k])/scales[k]);
  for(let pass=0;pass<96;pass++)for(let i=0;i<columns.length;i++){
    const c=columns[i],denom=c.reduce((s,v)=>s+v*v,0);if(denom<1e-20)continue;
    const delta=c.reduce((s,v,k)=>s+v*residual[k],0)/denom,next=clamp(fractions[i]+delta,0,1),change=next-fractions[i];
    fractions[i]=next;for(let k=0;k<6;k++)residual[k]-=c[k]*change;
  }
  return fractions.map((v,i)=>v*maxes[i]);
}

export function solveStaticWrench(nozzles,maxes,desiredWrench,{includeReserve=false}={}){
  if(maxes.length!==nozzles.length||maxes.some(v=>!Number.isFinite(v)||v<0)||desiredWrench.length!==6||!desiredWrench.every(Number.isFinite))throw new Error('Static trim requires finite non-negative capacities and a finite six-axis wrench');
  const g=geometry(nozzles);
  if(!g)throw new Error('Static trim certificate does not support this nozzle geometry');
  const solution=intervalSolution(g,maxes,desiredWrench),forces=solution.feasible?solution.forces:boundedResidualCandidate(nozzles,maxes,desiredWrench,solution.forces);
  const achieved=wrenchFromColumns(nozzles,forces),residual=desiredWrench.map((v,k)=>v-achieved[k]);
  const staticFeasible=solution.feasible&&residual.slice(0,3).every(v=>Math.abs(v)<=TRIM_TOLERANCES.forceN)&&residual.slice(3).every(v=>Math.abs(v)<=TRIM_TOLERANCES.torqueNm);
  const result={staticFeasible,method:g.canted?'bounded-mirrored-cant-interval-v2':'bounded-symmetric-wrench-interval-v1',requestedWrench:[...desiredWrench],achievedWrench:achieved,residualWrench:residual,
    forceResidualN:Math.hypot(...residual.slice(0,3)),torqueResidualNm:Math.hypot(...residual.slice(3)),tolerances:{...TRIM_TOLERANCES},
    diagonalIntervalN:solution.diagonalIntervalN,nozzles:nozzles.map((n,i)=>({id:n.id,forceN:forces[i],maximumN:maxes[i],remainingIncreaseN:maxes[i]-forces[i],remainingDecreaseN:forces[i],disabled:maxes[i]<=EPS,saturated:maxes[i]>EPS&&forces[i]>=maxes[i]-Math.max(.05,maxes[i]*.001)})),
    saturatedNozzles:nozzles.filter((n,i)=>maxes[i]>EPS&&forces[i]>=maxes[i]-Math.max(.05,maxes[i]*.001)).map(n=>n.id),
    dynamicRecovery:'not-evaluated',reserve:null,scope:'zero velocity, zero angular velocity, gravity wrench only; no aerodynamic, valve-lag or transient recovery certificate'};
  const scale=maximumScale(g,maxes,desiredWrench);
  result.maximumScale=scale;
  result.maximumForcesN=scale>0?intervalSolution(g,maxes,desiredWrench.map(v=>v*scale)).forces:null;
  if(includeReserve&&staticFeasible){
    const axes=['forceX','forceY','forceZ','torqueX','torqueY','torqueZ'];result.reserve={method:'one-axis perturbation, other five wrench components held fixed',units:['N','N','N','N m','N m','N m'],axes:{},simultaneouslyAchievable:false,includesValveLag:false};
    for(let k=0;k<6;k++){
      const bound=nozzles.reduce((s,n,i)=>s+Math.abs(n.column[k])*maxes[i],0)+Math.abs(desiredWrench[k])+1;
      const limits={};for(const sign of [-1,1]){let lo=0,hi=bound;for(let n=0;n<30;n++){const m=(lo+hi)/2,w=[...desiredWrench];w[k]+=sign*m;if(intervalSolution(g,maxes,w).feasible)lo=m;else hi=m;}limits[sign>0?'positive':'negative']=lo;}
      result.reserve.axes[axes[k]]=limits;
    }
    result.reserve.bidirectionalTorqueNm=Object.fromEntries(['x','y','z'].map((a,k)=>[a,Math.min(result.reserve.axes[axes[k+3]].positive,result.reserve.axes[axes[k+3]].negative)]));
  }
  return result;
}
