import {AIRFRAME_PARTS as parts} from './airframe-design.js';

const matrix=fn=>[0,1,2].map(i=>[0,1,2].map(j=>fn(i,j)));
const vector=rows=>({x:rows[0],y:rows[1],z:rows[2]});
const box=size=>[(size.y**2+size.z**2)/12,(size.x**2+size.z**2)/12,(size.x**2+size.y**2)/12];
const axes=v=>[v.x,v.y,v.z];
const gasInertia=box(parts.tank.size);
const delta=(i,j)=>Number(i===j);
const shift=(r,i,j)=>delta(i,j)*(r[0]**2+r[1]**2+r[2]**2)-r[i]*r[j];

// Geometry is fixed to the mounting frame. Store dry first and second
// moments about O once. The changing gas occupies a centred uniform box.
export function dryProperties(design,installation=[]){
  const first=[0,0,0],core=box(parts.core.size);
  const origin=matrix((i,j)=>delta(i,j)*core[i]*parts.core.massKg);
  const envelopes=[{id:'core',p:[0,0,0],span:axes(parts.core.size).map(v=>v/2)}];
  const overlaps=[];
  let dryMassKg=parts.core.massKg;
  function add(item,mass,span,shape){
    const p=axes(item.position);
    dryMassKg+=mass;
    for(let i=0;i<3;i++){
      first[i]+=mass*p[i];
      for(let j=0;j<3;j++)origin[i][j]+=mass*(shift(p,i,j)+shape(i,j));
    }
    for(const other of envelopes)
      if(p.every((v,k)=>Math.abs(v-other.p[k])<span[k]+other.span[k]-1e-9))overlaps.push([other.id,item.id]);
    envelopes.push({id:item.id,p,span});
  }
  for(const item of design.payloads){
    const side=Math.cbrt(item.massKg/parts.payload.densityKgM3);
    add(item,item.massKg,Array(3).fill(side/2),(i,j)=>delta(i,j)*side**2/6);
  }
  for(const item of design.nozzles){
    const {radiusM:r,lengthM:h,massKg}=parts[item.kind],d=axes(item.direction);
    const along=r*r/2,across=(3*r*r+h*h)/12;
    const span=d.map(u=>Math.abs(u)*h/2+r*Math.sqrt(Math.max(0,1-u*u)));
    add(item,massKg,span,(i,j)=>delta(i,j)*across+(along-across)*d[i]*d[j]);
  }
  // Optional fixed hardware is accounted about O before diagonalizing.
  // In a sprung installation only the sprung equivalent is represented.
  for(const item of installation){
    const I=box(item.size);
    add(item,item.massKg,axes(item.size).map(v=>v/2),(i,j)=>delta(i,j)*I[i]);
  }
  return {dryMassKg,first,origin,overlaps,envelopes};
}

// Symmetric Jacobi rotations. Columns of Q are principal unit vectors in
// mounting coordinates. Repeated eigenvalues do not define unique axes.
function principal(inertia){
  const a=inertia.map(row=>row.slice()),q=matrix(delta);
  const rotate=(row,p,r,c,s)=>{
    const u=row[p],v=row[r];row[p]=c*u-s*v;row[r]=s*u+c*v;
  };
  for(let k=0;k<32;k++){
    let p=0,r=1;
    if(Math.abs(a[0][2])>Math.abs(a[p][r]))r=2;
    if(Math.abs(a[1][2])>Math.abs(a[p][r])){p=1;r=2;}
    const off=a[p][r];
    if(Math.abs(off)<1e-15*(a[0][0]+a[1][1]+a[2][2]))break;
    const tau=(a[r][r]-a[p][p])/(2*off);
    const t=(tau<0?-1:1)/(Math.abs(tau)+Math.hypot(1,tau)),c=1/Math.hypot(1,t),s=t*c;
    a[p][p]-=t*off;a[r][r]+=t*off;a[p][r]=a[r][p]=0;
    const other=3-p-r;rotate(a[other],p,r,c,s);
    a[p][other]=a[other][p];a[r][other]=a[other][r];
    for(const row of q)rotate(row,p,r,c,s);
  }
  const order=[0,1,2].sort((i,j)=>a[i][i]-a[j][j]);
  const moments=order.map(i=>a[i][i]);
  if(!moments.every(v=>Number.isFinite(v)&&v>0))throw RangeError('Nonpositive principal inertia');
  const [u,v]=order.map(i=>{
    const axis=q.map(row=>row[i]),pivot=axis.reduce((a,b)=>Math.abs(b)>Math.abs(a)?b:a);
    return pivot<0?axis.map(x=>-x):axis;
  });
  const w=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  return {principalMoments:moments,principalAxes:[u,v,w].map(vector)};
}

export function massProperties(dry,gasKg){
  const massKg=dry.dryMassKg+gasKg,c=dry.first.map(x=>x/massKg);
  const inertia=matrix((i,j)=>dry.origin[i][j]+delta(i,j)*gasKg*gasInertia[i]-massKg*shift(c,i,j));
  return {massKg,dryMassKg:dry.dryMassKg,gasKg,centerOfMass:vector(c),inertia,...principal(inertia)};
}
