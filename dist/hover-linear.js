// Local test for an ideal sampled vertical axis. No code in this module
// changes simulation commands. A nonlinear landing remains a separate test.
import {BoundedHeightController,validateHeightAlgorithm} from './bounded-height-controller.js';

export const RATES=Object.freeze([10,20,30,40,60,120]);
export const LAGS_MS=Object.freeze([0,25,45,80,120,200]);
const row=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const unit=(n,i)=>row(n,j=>Number(j===i));
const combine=(a,b,k=1,l=1)=>a.map((x,i)=>x*k+b[i]*l);

// Forward derivatives in coordinates [δh,v,(a),...active graph slots,...held commands].
// Same controller sampling convention as tick(): update memory before output.
// At zero output with no slew, the controller bounds are locally inactive.
export function hoverMatrix(algorithm,{height=2.5,lagMs=45,delaySteps=0}={}){
  if(!Number.isFinite(height)||height<0||height>100||!Number.isFinite(lagMs)||lagMs<0||lagMs>1000)
    throw RangeError('height / lag');
  const {stateSlots:slots,controlHz}=validateHeightAlgorithm(algorithm);
  if(!Number.isInteger(delaySteps)||delaySteps<0||delaySteps>12)throw RangeError('delaySteps');
  const period=120/controlHz,q=Math.floor(delaySteps/period),fraction=(delaySteps%period)/120;
  const dt=1/controlHz,tau=lagMs/1000,first=tau>0?3:2,memory=first+slots.length;
  const history=q+Number(fraction>0),n=memory+history;
  const observation={height,verticalSpeed:0,error:0,targetHeight:height,time:0};
  const tick=new BoundedHeightController(algorithm).tick(observation,0);
  if(!tick.active)throw Error('fault');
  if(tick.raw!==0||tick.stateAfter.states.some(x=>x!==0))throw Error('bias');
  const updates=[],value=(x,d=unit(n,-1))=>({x,d});
  function evaluate(node){
    const {op}=node;
    if(op==='const')return value(node.value);
    if(op==='input'){
      if(node.name==='time')throw Error('time');
      if(node.name==='error')return value(0,unit(n,0).map(x=>-x));
      if(node.name==='height')return value(height,unit(n,0));
      if(node.name==='verticalSpeed')return value(0,unit(n,1));
      return value(node.name==='dt'?dt:height);
    }
    if(op==='integrate'||op==='filter'){
      const a=evaluate(node.input),k=slots.indexOf(node.slot);
      const alpha=op==='integrate'?dt:dt/(dt+node.tau);
      updates[k]=combine(unit(n,first+k),a.d,op==='integrate'?1:1-alpha,alpha);
      return value(0,updates[k]);
    }
    if(op==='clamp'){
      const a=evaluate(node.input);
      if(node.min===node.max)return value(node.min);
      if(Math.min(Math.abs(a.x-node.min),Math.abs(a.x-node.max))<1e-10)throw Error('corner');
      if(a.x<node.min||a.x>node.max)return value(Math.min(node.max,Math.max(node.min,a.x)));
      return a;
    }
    const [a,b]=node.args.map(evaluate);
    if(op==='mul')return value(a.x*b.x,combine(a.d,b.d,b.x,a.x));
    if(op==='add')return value(a.x+b.x,combine(a.d,b.d));
    if(op==='sub')return value(a.x-b.x,combine(a.d,b.d,1,-1));
    if(op==='div'){
      if(Math.abs(b.x)<=1e-9)throw Error('corner');
      return value(a.x/b.x,combine(a.d,b.d,1/b.x,-a.x/b.x/b.x));
    }
    if(Math.abs(a.x-b.x)<1e-10)throw Error('corner');
    return (a.x<b.x)===(op==='min')?a:b;
  }
  const u=evaluate(algorithm.root).d;
  // Exact zero-order hold of h'=v, v'=a, τa'=u−a, with gravity removed.
  // The plant state is evaluated at the sensor time kT−D. For D=qT+r,
  // propagation to the next delayed state uses u[k-q-1] for r seconds,
  // then u[k-q] for T-r. This also covers a delay shorter than one tick.
  function hold(seconds){
    const w=tau>0?-Math.expm1(-seconds/tau):1,s=tau*w,b=tau*(seconds-s);
    return {w,s,b,g:[seconds*seconds/2-b,seconds-s,w]};
  }
  const {s,b,w,g}=hold(dt),recent=hold(dt-fraction).g;
  const command=k=>k===0?u:unit(n,memory+k-1);
  const newest=command(q),older=fraction?command(q+1):newest;
  const drive=(free,i)=>combine(free,combine(newest,older,recent[i],g[i]-recent[i]));
  const z=unit(n,0),v=unit(n,1),a=unit(n,tau>0?2:-1);
  const F=[drive(combine(combine(z,v,1,dt),a,1,b),0),drive(combine(v,a,1,s),1)];
  if(tau>0)F.push(drive(a.map(x=>x*(1-w)),2));
  F.push(...updates,...row(history,command));
  if(F.some(r=>r.some(x=>!Number.isFinite(x)||Math.abs(x)>1e7)))throw Error('conditioning');
  return F;
}

// Up to 19 states. Solve on the independent entries of a symmetric P,
// then test the actual residual and the sign of its Cholesky pivots. Ambiguous
// signs or ill-conditioned solves are reported as unresolved.
function solve(A){
  const n=A.length;
  for(let i=0;i<n;i++){
    let k=i;
    for(let j=i+1;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[k][i]))k=j;
    [A[i],A[k]]=[A[k],A[i]];
    const r=A[i],pivot=r[i];
    if(!Number.isFinite(pivot)||Math.abs(pivot)<1e-13)return null;
    for(let j=i+1;j<n;j++){
      const s=A[j],scale=s[i]/pivot;
      if(scale===0)continue;
      for(let l=i+1;l<=n;l++)s[l]-=scale*r[l];
    }
  }
  const x=new Float64Array(n);
  for(let i=n-1;i>=0;i--){
    let b=A[i][n];
    for(let j=i+1;j<n;j++)b-=A[i][j]*x[j];
    x[i]=b/A[i][i];
  }
  return x;
}

export function testRadius(F,radius=1){
  // P − (F/r)ᵀ P (F/r) = I. If the computed Q is itself positive
  // definite, a negative direction of P rules out strict Schur stability.
  const n=F.length,m=n*(n+1)/2,terms=[],r2=radius*radius;
  for(let i=0;i<n;i++)for(let j=i;j<n;j++)terms.push([i,j]);
  const solution=solve(terms.map(([i,j],k)=>{
    const equation=new Float64Array(m+1);
    for(let l=0;l<m;l++){
      const [u,v]=terms[l];
      equation[l]=Number(k===l)-(F[u][i]*F[v][j]+(u!==v?F[v][i]*F[u][j]:0))/r2;
    }
    equation[m]=Number(i===j);
    return equation;
  }));
  if(!solution)return null;
  const P=row(n,()=>new Float64Array(n));
  let norm=1;
  terms.forEach(([i,j],k)=>{
    P[i][j]=P[j][i]=solution[k];
    norm=Math.max(norm,Math.abs(solution[k]));
  });
  if(!Number.isFinite(norm)||norm>1e12)return null;
  let residual=0;
  for(let i=0;i<n;i++){
    let sum=0;
    for(let j=0;j<n;j++){
      let a=0,scale=Math.abs(P[i][j]);
      for(let k=0;k<n;k++)for(let l=0;l<n;l++){
        const term=F[k][i]*P[k][l]*F[l][j]/r2;
        a+=term;
        scale+=Math.abs(term);
      }
      sum+=Math.abs(P[i][j]-a-Number(i===j))+128*Number.EPSILON*scale;
    }
    residual=Math.max(residual,sum);
  }
  if(!(residual<.1))return null;
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let p=P[i][j];
    for(let k=0;k<j;k++)p-=P[i][k]*P[j][k];
    if(i!==j)P[i][j]=p/P[j][j];
    else{
      if(!(Math.abs(p)>norm*1e-10))return null;
      if(p<0)return false;
      P[i][i]=Math.sqrt(p);
    }
  }
  return true;
}

export function radiusInterval(F,steps=20){
  let lo=0,hi=1;
  const stable=testRadius(F);
  if(stable!==true){
    hi=2;
    while(testRadius(F,hi)!==true){
      hi*=2;
      if(hi>1e5)return null;
    }
  }
  for(let i=0;i<steps;i++){
    const mid=(lo+hi)/2;
    const inside=testRadius(F,mid);
    if(inside===null){
      // Do not turn a singular solve near the spectrum into a classification.
      const left=(lo+mid)/2,right=(hi+mid)/2;
      const a=testRadius(F,left),b=testRadius(F,right);
      if(a===null&&b===null)break;
      if(a===false)lo=left;
      if(a===true)hi=left;
      if(b===false)lo=right;
      if(b===true)hi=Math.min(hi,right);
    }else if(inside)hi=mid;
    else lo=mid;
  }
  return {lo,hi};
}

export function hoverScreen(algorithm,height=2.5,delaySteps=0){
  validateHeightAlgorithm(algorithm);
  return RATES.map(controlHz=>LAGS_MS.map(lagMs=>{
    const cell={controlHz,lagMs};
    try{
      const F=hoverMatrix({...algorithm,controlHz},{height,lagMs,delaySteps});
      const stable=testRadius(F),detail=controlHz===algorithm.controlHz&&lagMs===45;
      return {...cell,stable,reason:stable===null?'conditioning':null,
        ...(detail?{F,radius:radiusInterval(F)}:{})};
    }catch(error){
      if(!['time','bias','fault','corner','conditioning'].includes(error.message))throw error;
      return {...cell,stable:null,reason:error.message};
    }
  }));
}
