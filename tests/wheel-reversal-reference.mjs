// Independent, single-contact checks for the numerical wheel law. The
// bearing is fixed and the support load is frozen for the duration h.
import assert from 'node:assert/strict';
import {integrateWheel} from '../dist/tire-dynamics.js';

const R=.37,J=1.8,M=550;
const clip=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

// Propagate a Coulomb brake with applied torque Q. Integrate each
// straight segment of angular speed separately, including a locked rest.
function motion(w,Q,B,h){
  const alpha=(Q-Math.sign(w)*B)/J;
  const hit=w===0?0:w*alpha<0?-w/alpha:Infinity;
  const t=Math.min(hit,h),remaining=h-t;
  const first=hit<=h?0:w+alpha*h;
  const last=first+remaining*(Q-clip(Q,-B,B))/J;
  const a=t*(w+first)/2,b=remaining*last/2;
  return {omega:last,angle:a+b,brakeJ:B*(Math.abs(a)+Math.abs(b))};
}

function brush(w,v,x){
  const slip=(R*w-v)/Math.max(.75,Math.abs(R*w),Math.abs(v));
  const demand=x.limit*Math.tanh(15*slip)*(1-.22*clip((Math.abs(slip)-.16)/.74,0,1));
  return demand*Math.min(1,x.limit/Math.max(1e-12,Math.hypot(demand,x.side)));
}

// Solve the end-slip equation and the no-work boundary independently.
// On this moving patch, both the time-averaged slip and the zero-work
// interval include the angular travel before AND after a reversal.
function reference(x){
  const root=residual=>{
    let low=-x.limit,high=x.limit;
    for(let j=0;j<52;j++){
      const f=.5*(low+high),v=x.v+x.h*(x.gravity+f/M);
      const q=motion(x.w,x.drive-R*f,x.brake,x.h);
      if(residual(f,v,q)>0)high=f;else low=f;
    }
    return .5*(low+high);
  };
  const free=root((f,v,q)=>f-brush(q.omega,v,x));
  const edge=root((f,v,q)=>(x.v+v)*.5-R*q.angle/x.h);
  return clip(free,Math.min(edge,0),Math.max(edge,0));
}

// A separate continuous-time comparison. The explicit midpoint contact
// uses the analytic brake trajectory above. Never call the production
// force root, ABS or work ledger to build this numerical reference.
function fine(x,n){
  const h=x.h/n;
  let omega=x.w,v=x.v,angle=0,patchJ=0,brakeJ=0,impulse=0;
  for(let k=0;k<n;k++){
    const f0=brush(omega,v,x);
    const wm=motion(omega,x.drive-R*f0,x.brake,h/2).omega;
    const vm=v+h*(x.gravity+f0/M)/2,f=brush(wm,vm,x);
    const q=motion(omega,x.drive-R*f,x.brake,h);
    patchJ+=h*f*(wm*R-vm);brakeJ+=q.brakeJ;impulse+=h*f;
    omega=q.omega;angle+=q.angle;v+=h*(x.gravity+f/M);
  }
  return {omega,force:impulse/x.h,angle,patchJ,brakeJ};
}

// Frozen measurements in the unreleased 2.0 revision immediately before
// the reversal correction, using the same 1,200 initial states and force law.
const previous={
  tireDynamicsSHA256:'2d471ebfa8f6e10b4a866579fe83040527209f700a4514057bade6346e1634eb',
  rms:{omega:.11505757775773566,force:552.8515193101138,angle:.00024334386682529192,
    patchJ:.5699362988135855,brakeJ:.5669233328968113}
};

export function verifyWheelReversals(sweep){
  const count=sweep?1200:96,seed=0xAAB30;
  let state=seed;
  const sample=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
  const rms={},resolution={},max={omega:0,angle:0,brakeJ:0,forceFraction:0,workJ:0};
  let restarts=0,locked=0;
  for(let k=0;k<count;k++){
    const h=1/[600,720,960,1200,1920,3840][k%6];
    const v=(sample()-.5)*(k%3===0?2:14),w=(v+(sample()-.5)*(k%2===0?3:.15))/R;
    const limit=500+sample()*12000,side=(sample()-.5)*limit*3;
    const brake=k%5?sample()*4000:0,drive=k%5?0:(sample()-.5)*3000,gravity=(sample()-.5)*16;
    const x={h,v,w,limit,side,brake,drive,gravity},wheel={angularVelocityRadS:w,rotation:0};
    const result=integrateWheel(wheel,{dt:h,vlong:v,normalLoadN:limit,mu:1,lateralForceN:side,
      driveTorqueNm:drive,brakeTorqueNm:brake,radius:R,inertia:J,effectiveMass:M,
      gravityLong:gravity,absEnabled:false,tcsEnabled:false});
    const {angularVelocityRadS:omega,rotation:angle}=wheel;
    const {longitudinalForceN:force,brakeEnergyJ:brakeJ,endSpeedMps:end}=result;
    const q=motion(w,drive-R*force,brake,h),patchJ=force*(R*angle-h*(v+end)/2);
    const actual={omega,force,angle,patchJ,brakeJ};
    if(w*omega<0&&brake>0)restarts++;
    if(omega===0)locked++;
    max.omega=Math.max(max.omega,Math.abs(omega-q.omega));
    max.angle=Math.max(max.angle,Math.abs(angle-q.angle));
    max.brakeJ=Math.max(max.brakeJ,Math.abs(brakeJ-q.brakeJ));
    max.forceFraction=Math.max(max.forceFraction,Math.abs(reference(x)-force)/limit);
    const balance=drive*angle-brakeJ-result.treadWorkJ-.5*J*(omega*omega-w*w);
    max.workJ=Math.max(max.workJ,Math.abs(balance),Math.abs(patchJ-result.tireEnergyJ));
    assert.ok(patchJ>=-1e-10&&Math.hypot(force,result.lateralForceN)<=limit+1e-9);
    const a=fine(x,512),b=fine(x,1024);
    for(const key of Object.keys(actual)){
      rms[key]=(rms[key]??0)+(actual[key]-b[key])**2/count;
      resolution[key]=(resolution[key]??0)+(a[key]-b[key])**2/count;
    }
  }
  assert.ok(restarts>0&&locked>0&&max.angle<1e-12&&max.omega<1e-11);
  // One full bracket after 18 bisections over [-limit, limit].
  assert.ok(max.forceFraction<=2**-17+1e-10&&max.brakeJ<1e-9&&max.workJ<1e-9);
  for(const key of Object.keys(rms)){
    rms[key]=Math.sqrt(rms[key]);resolution[key]=Math.sqrt(resolution[key]);
    if(sweep)assert.ok(rms[key]+resolution[key]<previous.rms[key],key+' RMS against local ODE');
  }
  return {count,seed,locked,restarts,max,rms,resolution,previous:sweep?previous:undefined};
}
