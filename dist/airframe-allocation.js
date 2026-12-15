// Force columns use actual moment arms about the current centre of mass.
// Their units are (N,N,N,Nm,Nm,Nm) per newton of positive nozzle thrust.
const six=()=>[0,0,0,0,0,0];
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const clip=(x,cap)=>Math.min(cap,Math.max(0,x));

export function wrenchColumns(nozzles,c){
  return nozzles.map(({position:p,direction:d})=>{
    const x=p.x-c.x,y=p.y-c.y,z=p.z-c.z;
    return [d.x,d.y,d.z,y*d.z-z*d.y,z*d.x-x*d.z,x*d.y-y*d.x];
  });
}
export function wrench(columns,forces){
  const value=six();
  for(let i=0;i<columns.length;i++)for(let j=0;j<6;j++)value[j]+=columns[i][j]*forces[i];
  return value;
}
export function errorNorms(a,b){
  const diff=a.map((v,i)=>v-b[i]);
  return {forceResidualN:Math.hypot(...diff.slice(0,3)),torqueResidualNm:Math.hypot(...diff.slice(3))};
}
export function activeRank(columns,caps){
  const basis=[];
  for(let i=0;i<columns.length;i++){
    if(caps[i]<=0)continue;
    const c=columns[i].slice();
    for(let pass=0;pass<2;pass++)for(const axis of basis){
      const s=dot(c,axis);for(let j=0;j<6;j++)c[j]-=s*axis[j];
    }
    const n=Math.hypot(...c);if(n>1e-9)basis.push(c.map(v=>v/n));
  }
  return basis.length;
}

// Bounded revised simplex. With only six equalities the basis can be
// factored afresh on every pivot, avoiding a long chain of noisy tableau
// updates when installations are almost parallel. Zero is feasible.
function basisFor(columns,caps,freeAxis){
  const rows=[];
  for(let k=0;k<6;k++)if(k!==freeAxis)rows.push({k,v:columns.map((c,i)=>caps[i]?c[k]:0)});
  const axes=[],base=[];
  while(rows.length){
    let r=-1,p=-1,largest=1e-12;
    for(let i=0;i<rows.length;i++)for(let j=0;j<caps.length;j++){
      const a=Math.abs(rows[i].v[j]);
      if(a>largest){r=i;p=j;largest=a;}
    }
    if(r<0)break;
    const [{k,v}]=rows.splice(r,1);axes.push(k);base.push(p);
    for(const {v:row} of rows){
      const scale=row[p]/v[p];
      for(let j=0;j<row.length;j++)row[j]-=scale*v[j];
      row[p]=0;
    }
  }
  return {axes,base};
}

function inverse(columns,axes,base){
  const n=base.length;
  const a=axes.map((k,i)=>base.map(p=>columns[p][k]).concat(base.map((_,j)=>Number(i===j))));
  for(let i=0;i<n;i++){
    let r=i;
    for(let j=i+1;j<n;j++)if(Math.abs(a[j][i])>Math.abs(a[r][i]))r=j;
    [a[i],a[r]]=[a[r],a[i]];
    const pivot=a[i][i];if(Math.abs(pivot)<1e-14)return null;
    for(let k=i;k<2*n;k++)a[i][k]/=pivot;
    for(let j=0;j<n;j++)if(j!==i){
      const scale=a[j][i];
      for(let k=i;k<2*n;k++)a[j][k]-=scale*a[i][k];
    }
  }
  return a.map(row=>row.slice(n));
}

function simplex(columns,caps,objective,freeAxis){
  const {axes,base}=basisFor(columns,caps,freeAxis);
  const f=caps.map(()=>0),y=six(),n=caps.length;
  for(let iter=0;iter<256;iter++){
    const B=inverse(columns,axes,base);
    if(!B)break;
    const rhs=axes.map(k=>-columns.reduce((sum,c,i)=>sum+(base.includes(i)?0:f[i]*c[k]),0));
    const x=B.map(row=>dot(row,rhs));
    const residual=axes.map((k,i)=>rhs[i]-base.reduce((sum,p,j)=>sum+columns[p][k]*x[j],0));
    for(let i=0;i<base.length;i++){
      const b=base[i];
      f[b]=clip(x[i]+dot(B[i],residual),caps[b]);
      y[axes[i]]=base.reduce((sum,p,j)=>sum+objective[p]*B[j][i],0);
    }
    let p=-1,best=1e-10;
    for(let j=0;j<n;j++)if(caps[j]>0&&!base.includes(j)){
      const gain=(objective[j]-dot(y,columns[j]))*(f[j]===0?1:-1);
      if(gain>best){p=j;best=gain;if(iter>48)break;}
    }
    if(p<0)break;
    const a=axes.map(k=>columns[p][k]*(f[p]===0?1:-1));
    const direction=B.map(row=>-dot(row,a));
    let theta=caps[p],r=-1,pivot=0;
    const room=base.map((b,i)=>{
      const d=direction[i];if(Math.abs(d)<1e-12)return Infinity;
      const value=(d>0?caps[b]-f[b]:-f[b])/d;
      theta=Math.min(theta,value+1e-8/Math.abs(d));
      return value;
    });
    for(let i=0;i<base.length;i++)if(room[i]<=theta){
      const tie=iter>48?r<0||base[i]<base[r]:Math.abs(direction[i])>Math.abs(pivot);
      if(tie){r=i;pivot=direction[i];}
    }
    if(r<0)f[p]=caps[p]-f[p];
    else{
      const b=base[r];f[b]=pivot>0?caps[b]:0;
      base[r]=p;
    }
  }
  // For any y, sum(cap_i max(0,c_i - a_i·y)) bounds the optimum
  // from above. Verify both residual and primal/dual gap in SI units.
  const upper=caps.reduce((v,cap,i)=>v+cap*Math.max(0,objective[i]-dot(y,columns[i])),0);
  const achieved=wrench(columns,f),primal=dot(objective,f);
  const certified=Number.isFinite(primal)&&Math.abs(upper-primal)<1e-4&&achieved.every((v,k)=>k===freeAxis||Math.abs(v)<1e-5);
  return {f,primal,upper,dual:y,certified};
}

// At a degenerate vertex several pivots can have the same cost. If one
// basis lost precision try the opposite tie order, with the same checks.
function maximize(columns,caps,objective,freeAxis){
  const a=simplex(columns,caps,objective,freeAxis);
  if(a.certified)return a;
  const b=simplex(columns.slice().reverse(),caps.slice().reverse(),objective.slice().reverse(),freeAxis);
  b.f.reverse();
  return b.certified?b:a;
}

export function staticTrim(columns,caps,weightN){
  const best=maximize(columns,caps,columns.map(a=>a[1]),1);
  const support=best.certified?Math.max(0,best.primal):0;
  const desired=[0,weightN,0,0,0,0];
  let forces=best.certified?best.f.map(v=>v*Math.min(1,weightN/(support||1))):caps.map(()=>0);
  const available=support>=weightN-1e-7;
  const signed=columns.concat(columns.map(a=>a.map(v=>-v)));
  const limits=()=>caps.map((cap,i)=>cap-forces[i]).concat(forces);
  if(available){
    // Minimise total flow from a known feasible witness. Positive and
    // negative increments are separately bounded, preserving every axis.
    const cost=caps.map(()=>-1).concat(caps.map(()=>1));
    const flow=maximize(signed,limits(),cost,-1);
    if(flow.certified)forces=forces.map((v,i)=>clip(v+flow.f[i]-flow.f[i+caps.length],caps[i]));
  }
  const achieved=wrench(columns,forces),errors=errorNorms(desired,achieved);
  const feasible=available&&errors.forceResidualN<.05&&errors.torqueResidualNm<.05;
  let reserve=null;
  if(feasible){
    const bounds=limits(),positive=six(),negative=six();
    let ok=true;
    for(let k=0;k<6;k++)for(const sign of [1,-1]){
      const result=maximize(signed,bounds,signed.map(a=>sign*a[k]),k);
      // The signed LP preserves the computed trim, whose tiny residual
      // can be magnified by a nearly singular nozzle arrangement. Check
      // the dual bound against the *requested* level trim as well.
      const shift=desired.reduce((v,d,j)=>v+Math.abs(result.dual[j]*(d-achieved[j])),0);
      ok&&=result.certified&&shift<1e-4;
      (sign>0?positive:negative)[k]=Math.max(0,result.primal);
    }
    if(ok)reserve={positive,negative};
  }
  const status=feasible?'feasible':best.certified&&best.upper<weightN-1e-7?'infeasible':'indeterminate';
  return {feasible,status,certified:status!=='indeterminate',maxSupportN:support,
    supportUpperN:Number.isFinite(best.upper)?best.upper:null,supportRatio:support/weightN,
    supportForcesN:best.certified?best.f:null,supportDual:best.certified?best.dual:null,
    ...errors,forcesN:forces,reserve};
}

// The closed-loop fit is independent of the slower static LP. Minimise
// ||W(Af-b)||² + eps (||f||² + 2 cost sum f) with unilateral limits.
// Redundant jets share load without sustained opposing common-mode flow.
const weights=[1,1,1,2,2,2],eps=1e-6,cost=1000;
function linearSolve(h,g,free,x){
  // Cholesky of the positive-definite free-variable normal equations.
  const n=free.length,L=free.map(()=>new Float64Array(n)),y=new Float64Array(n);
  for(let i=0;i<n;i++){
    const r=free[i];let v=g[r]-dot(h[r],x);
    for(let j=0;j<=i;j++){
      let a=h[r][free[j]];
      for(let k=0;k<j;k++)a-=L[i][k]*L[j][k];
      if(i===j)L[i][j]=Math.sqrt(a);
      else{L[i][j]=a/L[j][j];v-=L[i][j]*y[j];}
    }
    y[i]=v/L[i][i];
  }
  for(let i=n-1;i>=0;i--){
    for(let j=i+1;j<n;j++)y[i]-=L[j][i]*y[j];
    y[i]/=L[i][i];
  }
  return y;
}

export function allocate(columns,caps,desired,previous=[]){
  const a=columns.map(c=>c.map((v,k)=>v*weights[k])),b=desired.map((v,k)=>v*weights[k]);
  const h=a.map((u,i)=>a.map((v,j)=>dot(u,v)+(i===j?eps:0)));
  const g=a.map(u=>dot(u,b)-eps*cost),n=a.length;
  const f=caps.map((cap,i)=>clip(previous[i]??0,cap));
  const bound=f.map((v,i)=>v<=0?-1:v>=caps[i]?1:0);
  for(let pass=0;pass<8*n+4;pass++){
    const free=[];
    for(let i=0;i<n;i++)if(!bound[i])free.push(i);
    if(free.length){
      const step=linearSolve(h,g,free,f);
      let alpha=1,hit=-1,side=0;
      for(let j=0;j<free.length;j++){
        const i=free[j],d=step[j],room=d>0?caps[i]-f[i]:-f[i];
        if(d&&room/d<alpha){alpha=room/d;hit=i;side=d>0?1:-1;}
      }
      free.forEach((i,j)=>f[i]=clip(f[i]+alpha*step[j],caps[i]));
      if(hit>=0){f[hit]=side>0?caps[hit]:0;bound[hit]=side;continue;}
    }
    let release=-1,worst=1e-7;
    for(let i=0;i<n;i++)if(bound[i]&&caps[i]>0){
      const violation=bound[i]*(dot(h[i],f)-g[i]);
      if(violation>worst){worst=violation;release=i;}
    }
    if(release<0)return {forces:f,converged:true};
    bound[release]=0;
  }
  return {forces:f,converged:false};
}
