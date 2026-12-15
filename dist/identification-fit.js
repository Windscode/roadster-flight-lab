// Inverse model only. No simulator, test fixture, valve truth or validation
// sequence is available here. Time is in seconds, gain is total vertical N
// at unit command. Each observation corresponds to one complete interval.
const logMin=Math.log(.004),logMax=Math.log(.25);
const clamp=x=>Math.max(logMin,Math.min(logMax,x));
export const MAX_LAG=5;
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const dot=(a,b)=>{let v=0;for(let j=0;j<a.length;j++)v+=a[j]*b[j];return v;};
function center(a){const m=mean(a);for(let j=0;j<a.length;j++)a[j]-=m;return m;}

function validate({channel,dtS,commands,observed,initialMps,massKg,gravityMps2}){
  if(!['force','velocity'].includes(channel)||dtS!==1/120||
    !Array.isArray(commands)||commands.length<24||commands.length>1200||
    !Array.isArray(observed)||observed.length!==commands.length||
    !commands.every(u=>Number.isFinite(u)&&u>=0&&u<=1)||
    !observed.every(y=>Number.isFinite(y)&&Math.abs(y)<1e6)||
    channel==='velocity'&&!(Number.isFinite(initialMps)&&Math.abs(initialMps)<1000&&
      Number.isFinite(massKg)&&massKg>100&&massKg<20000&&
      Number.isFinite(gravityMps2)&&gravityMps2>0&&gravityMps2<100))throw Error('invalid-samples');
}

// Exact mean response over a zero-order hold and sensitivities to log(tau).
// Because gain is positive, the sign of command - normalized state decides
// which branch applies independently of the gain. The valve starts closed.
function basis(t,openS,closeS,lag){
  const velocity=t.channel==='velocity',n=t.commands.length+Number(velocity);
  const x=new Float64Array(n),a=new Float64Array(n),b=new Float64Array(n);
  const coefficients=[openS,closeS].map(tau=>{
    const r=t.dtS/tau;
    return {r,e:Math.exp(-r),average:-Math.expm1(-r)/r};
  });
  let state=0,da=0,db=0;
  for(let i=lag;i<t.commands.length;i++){
    const u=t.commands[i-lag],gap=state-u,opening=gap<0;
    const {r,e,average}=coefficients[opening?0:1];
    const slope=gap*(average-e),endSlope=gap*r*e;
    const m=u+gap*average,ma=average*da+(opening?slope:0),mb=average*db+(opening?0:slope);
    state=u+gap*e;da=e*da+(opening?endSlope:0);db=e*db+(opening?0:endSlope);
    if(velocity){
      const scale=t.dtS/t.massKg;
      x[i+1]=x[i]+scale*m;a[i+1]=a[i]+scale*ma;b[i+1]=b[i]+scale*mb;
    }else{x[i]=m;a[i]=ma;b[i]=mb;}
  }
  return {x,a,b};
}

// Profile out unknown initial velocity and positive gain. The two remaining
// columns are projected off the gain column before a damped Gauss-Newton
// step. Fit velocity readings directly: differencing independent velocity
// errors would amplify them and correlate neighbouring samples.
function objective(t,y,avgY,lag,p,q){
  const openS=Math.exp(p),closeS=Math.exp(q);
  const {x,a,b}=basis(t,openS,closeS,lag);
  let avgX=0;
  if(t.channel==='velocity'){avgX=center(x);center(a);center(b);}
  const xx=dot(x,x);
  if(!(xx>1e-20))return null;
  const gainN=dot(x,y)/xx;
  if(!(gainN>0))return null;
  const ax=dot(x,a)/xx,bx=dot(x,b)/xx;
  let aa=0,ab=0,bb=0,ar=0,br=0,cost=0;
  for(let j=0;j<x.length;j++){
    const r=y[j]-gainN*x[j],u=gainN*(a[j]-x[j]*ax),v=gainN*(b[j]-x[j]*bx);
    aa+=u*u;ab+=u*v;bb+=v*v;ar+=r*u;br+=r*v;cost+=r*r;
  }
  const initialMps=t.channel==='velocity'?avgY-gainN*avgX:null;
  return {openS,closeS,gainN,initialMps,lag,p,q,aa,ab,bb,ar,br,ax,bx,xx,cost};
}

function solveLag(t,y,avgY,lag){
  const evaluate=(p,q)=>objective(t,y,avgY,lag,p,q);
  let best=null;
  const step=(logMax-logMin)/6;
  for(let i=0;i<=6;i++)for(let j=0;j<=6;j++){
    const x=evaluate(logMin+i*step,logMin+j*step);
    if(x&&(!best||x.cost<best.cost))best=x;
  }
  if(!best)return null;
  let damping=.001;
  for(let k=0;k<48;k++){
    const {p,q,aa,ab,bb,ar,br}=best;
    const A=aa*(1+damping),B=bb*(1+damping),det=A*B-ab*ab;
    if(!(det>0))break;
    const dp=(B*ar-ab*br)/det,dq=(A*br-ab*ar)/det;
    const next=evaluate(clamp(p+dp),clamp(q+dq));
    if(next&&next.cost<best.cost){
      best=next;damping=Math.max(1e-10,damping*.25);
      if(Math.max(Math.abs(next.p-p),Math.abs(next.q-q))<1e-11)break;
    }else if((damping*=8)>1e10)break;
  }
  return best;
}

export function fitValve(t){
  validate(t);
  if(Math.max(...t.commands)<.01)return {error:'no-input'};
  if(!t.commands.some((u,i)=>i&&u<t.commands[i-1]))return {error:'no-closing'};
  const velocity=t.channel==='velocity',y=Float64Array.from(velocity?[t.initialMps,...t.observed]:t.observed);
  if(velocity)for(let j=0;j<y.length;j++)y[j]+=j*t.dtS*t.gravityMps2;
  const avgY=velocity?center(y):0;
  const solutions=Array.from({length:MAX_LAG+1},(_,d)=>solveLag(t,y,avgY,d)).filter(Boolean);
  const profile=solutions.map(r=>({delaySteps:r.lag,rmse:Math.sqrt(r.cost/y.length),gainN:r.gainN,openS:r.openS,closeS:r.closeS}));
  solutions.sort((l,r)=>l.cost-r.cost);
  const best=solutions[0];
  if(!best)return {error:'no-response',profile};
  const {openS,closeS,gainN,initialMps,lag,aa,bb,ab,ax,bx,xx,cost}=best;
  const det=aa*bb-ab*ab,dof=y.length-(velocity?4:3);
  if(!(det>1e-10*aa*bb)||gainN<1)return {error:'rank',profile};
  const variance=cost/dof;
  // Linearized covariance at the chosen integer delay. Neither model bias
  // nor competing delays are represented by these conditional deviations.
  const sigma={
    openS:openS*Math.sqrt(variance*bb/det),closeS:closeS*Math.sqrt(variance*aa/det),
    gainN:Math.sqrt(variance*(1/xx+gainN**2*(ax*ax*bb-2*ax*bx*ab+bx*bx*aa)/det))
  };
  const warnings=[];
  if(Math.min(openS,closeS)<.00401||Math.max(openS,closeS)>.2499)warnings.push('bound');
  if(solutions[1]&&solutions[1].cost-cost<=9*variance)warnings.push('ambiguous-delay');
  if(Math.max(sigma.openS/openS,sigma.closeS/closeS,sigma.gainN/gainN)>.1)warnings.push('uncertain');
  return {gainN,openS,closeS,delaySteps:lag,initialMps,profile,sigma,dof,warnings};
}

// The held-out trial starts from its own measured velocity. No parameter
// (including the training intercept) is estimated or carried over from it.
export function predictValve(t,fit,{training=false}={}){
  validate(t);
  const {gainN,openS,closeS,delaySteps}=fit;
  const velocity=t.channel==='velocity';
  const {x}=basis(t,openS,closeS,delaySteps);
  const anchor=velocity?(training?fit.initialMps:t.initialMps):null;
  const predicted=t.observed.map((_,i)=>velocity?
    anchor-t.gravityMps2*t.dtS*(i+1)+x[i+1]*gainN:x[i]*gainN);
  const residual=t.observed.map((y,i)=>y-predicted[i]);
  const rmse=Math.sqrt(dot(residual,residual)/residual.length);
  const peak=Math.max(...residual.map(Math.abs));
  return {anchor,predicted,residual,rmse,peak};
}
