// Run from the repository root. --oracle streams deterministic problem
// instances to stdout for independent validation and writes no QA files.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {AirframeSim,airframePreset,validateAirframe,analyzeAirframe,AIRFRAME_PARTS as parts} from '../dist/airframe-lab.js';
import {allocate} from '../dist/airframe-allocation.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';

const near=(a,b,tol)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b,tol}));
const point=(x,y,z)=>({x,y,z});
const xyz=v=>[v.x,v.y,v.z];
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const add=(a,b,k=1)=>a.map((x,i)=>x+b[i]*k);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const norm=v=>Math.hypot(...v);
const matvec=(M,v)=>M.map(row=>dot(row,v));
const rotate=(q,v,sign=1)=>{
  const r=xyz(q),u=cross(r,v);
  return add(add(v,u,2*q.w*sign),cross(r,u),2);
};
const g=9.81,hz=120;
const evidence={version:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,fixedHz:hz};
const columnsOf=(design,c)=>design.nozzles.map(n=>{
  const d=xyz(n.direction);return [...d,...cross(add(xyz(n.position),xyz(c),-1),d)];
});
const sumLoads=(columns,f)=>columns.reduce((v,a,i)=>add(v,a,f[i]),Array(6).fill(0));

// Independent arithmetic for the primal witness and its dual support
// bound. A full-rank matrix by itself does not certify any lift authority.
function sweep(oracle){
  const count=1200,seed=392819;
  let state=seed;
  const r=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
  const f=b=>(2*r()-1)*b,v=b=>point(f(b),f(b*.5),f(b));
  let eigenError=0,dualGap=0,kktError=0,certified=0,feasible=0,reserveUnknown=0;
  for(let i=0;i<count;i++){
    const d=airframePreset(i%2?'balanced':'hex');
    for(const p of d.payloads){p.massKg=5+r()*440;p.position=v(2.88);}
    const b=i%6,cant=b===4?.5+r():[0,0,.07,.4,0,1e-7][b];
    for(const n of d.nozzles){
      if(b===1||b===3)n.position=v(2.9);
      const a=add(xyz(n.direction),xyz(v(cant)));
      n.direction=point(...a.map(x=>x/norm(a)));
    }
    if(i%7===0)d.nozzles.length=1+Math.floor(r()*(d.nozzles.length-1));
    const fault=i%8?null:{id:d.nozzles[0].id,scale:0};
    const a=analyzeAirframe(d,{fault}),columns=columnsOf(d,a.centerOfMass),t=a.trim;
    const caps=d.nozzles.map(n=>n.id===fault?.id?0:parts[n.kind].thrustN);
    const axes=a.principalAxes.map(xyz);
    near(dot(cross(axes[0],axes[1]),axes[2]),1,1e-12);
    for(let j=0;j<3;j++)eigenError=Math.max(eigenError,
      norm(add(matvec(a.inertia,axes[j]),axes[j],-a.principalMoments[j])));
    if(t.certified){
      certified++;
      assert.ok(t.supportForcesN.every((v,k)=>v>=0&&v<=caps[k]));
      const support=sumLoads(columns,t.supportForcesN);
      near(norm(add(support,[0,t.maxSupportN,0,0,0,0],-1)),0,3e-5);
      const upper=columns.reduce((s,c,k)=>s+caps[k]*Math.max(0,c[1]-dot(c,t.supportDual)),0);
      dualGap=Math.max(dualGap,Math.abs(t.maxSupportN-upper));
      assert.equal(t.supportDual[1],0);
    }else assert.equal(b,5);
    if(t.feasible){
      feasible++;
      near(norm(add(sumLoads(columns,t.forcesN),[0,a.weightN,0,0,0,0],-1)),0,.001);
      if(!t.reserve){assert.equal(b,5);reserveUnknown++;}
      else{
        assert.ok(t.reserve.negative[1]>=a.weightN-.001);
        near(t.reserve.positive[1],t.maxSupportN-a.weightN,.001);
      }
    }
    const z=[f(5e3),a.weightN+f(4e3),f(5e3),f(1e4),f(1e4),f(1e4)];
    const dynamic=allocate(columns,caps,z,caps.map(c=>r()*c)),x=dynamic.forces;
    assert.ok(dynamic.converged);
    const residual=add(sumLoads(columns,x),z,-1).map((r,k)=>k<3?r:4*r);
    for(let j=0;j<x.length;j++)if(caps[j]){
      assert.ok(x[j]>=0&&x[j]<=caps[j]);
      const grad=dot(columns[j],residual)+1e-6*(x[j]+1000);
      kktError=Math.max(kktError,x[j]===0?-grad:x[j]===caps[j]?grad:Math.abs(grad));
    }
    if(oracle)console.log(JSON.stringify({i,b,a,columns,caps,z,dynamic}));
  }
  near(eigenError,0,5e-10);near(dualGap,0,.00011);near(kktError,0,1.1e-7);
  return {seed,count,certified,feasible,reserveUnknown,eigenError,dualGap,kktError};
}
const oracle=process.argv.includes('--oracle');
evidence.sweep=sweep(oracle);

function validate(){
  const d=airframePreset(),change=modify=>{const copy=structuredClone(d);modify(copy);return copy;};
  for(const id of ['core','__proto__','constructor','prototype','load-1','lift-FL','',',hi'])
    assert.throws(()=>validateAirframe(change(x=>x.nozzles[0].id=id)));
  for(const edit of [x=>x.payloads[0].massKg=Infinity,x=>x.nozzles[1].position.x=3.01,
    x=>x.nozzles[0].direction=point(0,0,0),x=>x.initialPressureBar=99,x=>x.gasModel='unknown',
    x=>x.schema='bogus',x=>x.extra=true,x=>x.nozzles.length=17])assert.throws(()=>validateAirframe(change(edit)));
  assert.ok(analyzeAirframe(change(x=>x.payloads[0].position=point(0,0,0))).overlaps.some(([a,b])=>a==='core'&&b==='load-1'));
  const sim=new AirframeSim(change(x=>x.nozzles[0].id='toString'));
  assert.throws(()=>sim.setFault({id:'toString',scale:-1}));
  assert.throws(()=>sim.setTarget({quaternion:{x:0,y:0,z:0,w:0}}));
  for(const valves of [null,{missing:1},{toString:1.01},{toString:NaN}])assert.throws(()=>sim.advanceFixed({valves}));
  assert.equal(sim.telemetry().step,0);
  assert.equal(sim.telemetry({valves:{}}).control,'direct');
  const off=sim.advanceFixed({valves:Object.create({toString:1})});
  assert.equal(off.deliveredImpulseNs,0);
  const on=sim.advanceFixed({valves:{toString:.5}});
  near(on.nozzles[0].commandN,3250,1e-9);
  on.nozzles[0].forceN=0;on.target.position.x=42;on.achievedWrench.fill(0);
  assert.notDeepEqual(sim.telemetry().achievedWrench,on.achievedWrench);
  assert.equal(sim.telemetry().target.position.x,0);
}

function spinState(t,inertia){
  const q=t.quaternion,w=xyz(t.angularVelocity);
  const L=rotate(q,matvec(inertia,rotate(q,w,-1)));
  const vc=add(xyz(t.velocity),cross(w,rotate(q,xyz(t.centerOfMass))));
  return {L,vc,E:dot(w,L)/2};
}
function coast(){
  // Independently recover world angular momentum, rotational energy and
  // the ballistic COM. O is offset from COM and must *not* fall on a parabola.
  const initial={position:point(1,2,-3),quaternion:{x:.1,y:.28,z:-.5,w:1},
    velocity:point(11,-1,3),angularVelocity:point(.73,1.03,-1.29)};
  const sim=new AirframeSim(airframePreset('offset'),{initial});
  const {inertia}=sim.analyze(),start=sim.telemetry(),s=spinState(start,inertia),c0=xyz(start.centerOfMassWorld);
  assert.ok(Math.min(...[inertia[0][1],inertia[0][2],inertia[1][2]].map(Math.abs))>1);
  let peakComErrorM=0,peakMomentumErrorNms=0,peakEnergyErrorJ=0;
  for(let i=0;i<hz*12;i++){
    const t=sim.advanceFixed({valves:{}}),end=spinState(t,inertia);
    const c=add(add(c0,s.vc,t.simTime),[0,-g,0],.5*t.simTime**2);
    peakComErrorM=Math.max(peakComErrorM,norm(add(c,xyz(t.centerOfMassWorld),-1)));
    peakMomentumErrorNms=Math.max(peakMomentumErrorNms,norm(add(end.L,s.L,-1)));
    peakEnergyErrorJ=Math.max(peakEnergyErrorJ,Math.abs(end.E-s.E));
    assert.equal(t.gasKg,start.gasKg);
  }
  near(peakComErrorM,0,1e-8);near(peakMomentumErrorNms,0,1e-7);near(peakEnergyErrorJ,0,1e-7);
  return {initial,durationS:12,peakComErrorM,peakMomentumErrorNms,peakEnergyErrorJ};
}
function singlePulse(){
  const d=airframePreset('offset');
  d.nozzles[0].direction=point(1,2,-2);
  const sim=new AirframeSim(d,{mode:'bench',initial:{quaternion:{x:-.3,y:.2,z:.4,w:.7}}});
  const a=sim.analyze(),start=sim.telemetry(),q=start.quaternion;
  const t=sim.advanceFixed({valves:{'lift-FR':1}}),s=spinState(t,a.inertia);
  const impulse=6500*(1/hz+.045*Math.expm1(-1/(hz*.045)));
  const J=rotate(q,[impulse/3,2*impulse/3,-2*impulse/3]);
  const h=cross(rotate(q,add(xyz(d.nozzles[0].position),xyz(a.centerOfMass),-1)),J);
  near(t.deliveredImpulseNs,impulse,1e-10);
  near(norm(add(s.L,h,-1)),0,1e-9);
  near(norm(add(add(s.vc,[0,g/hz,0]),J,-1/a.massKg)),0,1e-12);
  const tail=sim.advanceFixed({valves:{}});
  const expected=6500*(1-Math.exp(-1/(hz*.045)))*.025*(1-Math.exp(-1/(hz*.025)));
  near(tail.deliveredImpulseNs-impulse,expected,1e-10);
  return {impulseNs:impulse,tailNs:expected,angularImpulseNms:h};
}
function radialPair(){
  const d=airframePreset();
  d.nozzles=[-1,1].map((s,i)=>({id:'jet'+i,kind:'lift',position:point(0,1.5*s,0),direction:point(0,-s,0)}));
  d.payloads=[];
  return d;
}
function spinningPulse(){
  const rows=[];
  for(const w of [.5,3,10,40,100]){
    const sim=new AirframeSim(radialPair(),{mode:'bench',initial:{angularVelocity:point(0,0,w)}});
    let t;
    for(let i=0;i<24;i++)t=sim.advanceFixed({valves:{jet0:1}});
    // Analytic integral of 6500 (1-exp(-t/.045)) (-sin wt, cos wt).
    const T=t.simTime,a=1/.045,c=Math.cos(T*w),s=Math.sin(T*w),u=Math.exp(-T*a),den=a*a+w*w;
    const x=-6500*((1-c)/w-(w-u*(w*c+a*s))/den);
    const y=6500*(s/w-(a-u*(a*c-w*s))/den);
    const errorNs=Math.hypot(t.velocity.x*t.massKg-x,(t.velocity.y+g*T)*t.massKg-y);
    near(errorNs/t.deliveredImpulseNs,0,1.2e-4);
    near(t.angularVelocity.z,w,1e-9);
    rows.push({radS:w,errorNs,deliveredImpulseNs:t.deliveredImpulseNs});
  }
  return {durationS:.2,rows};
}
function axisCrossing(){
  // Co-moving depletion without net force/moment. The principal X/Y
  // ordering swaps during discharge; no discontinuity is allowed at O.
  const d=radialPair();
  d.payloads=[-1,1].map((s,i)=>({id:'p'+i,massKg:35,position:point(0,.8*s,0)}));
  const w=.7,sim=new AirframeSim(d,{initial:{angularVelocity:point(0,0,w)}});
  const initial=sim.analyze().inertia;
  let peakQError=0,t;
  for(let i=0;i<8*hz;i++){
    t=sim.advanceFixed({valves:{jet0:1,jet1:1}});
    const q=t.quaternion,a=w*t.simTime/2;
    peakQError=Math.max(peakQError,Math.hypot(q.x,q.y,q.z-Math.sin(a),q.w-Math.cos(a)));
    near(t.angularVelocity.z,w,1e-10);near(t.position.y,-g*t.simTime**2/2,1e-8);
  }
  const end=sim.analyze().inertia;
  const deltaI=I=>I[1][1]-I[0][0];
  assert.ok(deltaI(initial)>0&&deltaI(end)<0);
  near(peakQError,0,1e-9);
  return {initialIyMinusIx:deltaI(initial),endIyMinusIx:deltaI(end),radS:w,durationS:t.simTime,peakQError};
}

function resources(){
  const config={initialPressureBar:100,durationS:6},rows=[];
  for(const gasModel of ['adiabatic','isothermal','ideal50','heos']){
    const d={...airframePreset(),gasModel,initialPressureBar:config.initialPressureBar};
    const sim=new AirframeSim(d),start=sim.telemetry();
    let prev=start,t,cutoff=null,peakBalanceJ=0,peakGasErrorKg=0;
    for(let i=0;i<config.durationS*hz;i++){
      t=sim.advanceFixed();
      assert.ok(t.gasKg>=0&&t.gasKg<=prev.gasKg&&t.pressureBar>=1-1e-10);
      assert.ok(t.nozzles.every(n=>n.forceN>=0&&n.forceN<=n.maxN&&n.commandN>=0&&n.commandN<=n.maxN));
      near(t.deliveredImpulseNs-prev.deliveredImpulseNs,t.nozzles.reduce((s,n)=>s+n.forceN,0)/hz,1e-8);
      near(t.massFlowKgS/hz,prev.gasKg-t.gasKg,1e-12);
      near(t.energyWh*3600,360000-800*t.simTime,1e-9);
      peakGasErrorKg=Math.max(peakGasErrorKg,Math.abs(t.gasKg+t.onboardGasConsumedKg-start.gasKg));
      peakBalanceJ=Math.max(peakBalanceJ,Math.abs(t.energyAccounting.balanceErrorJ));
      assert.equal(t.externalGasSuppliedKg,0);
      if(cutoff!==null){
        near(t.deliveredImpulseNs,prev.deliveredImpulseNs,1e-10);
        assert.ok(t.nozzles.every(n=>n.forceN===0&&n.valveEndN===0));
      }
      if(t.status==='pressure-exhausted'&&cutoff===null)cutoff=t.step;
      prev=t;
    }
    if(gasModel==='heos'||gasModel==='ideal50'){
      assert.equal(t.pressureBar,50);assert.ok(cutoff>0&&cutoff<2*hz);
      assert.ok(t.gasKg>40&&t.centerOfMassWorld.y<0);
      assert.equal(sim.analyze().trim.maxSupportN,0);
      if(gasModel==='ideal50')near(t.gasKg,start.gasKg*.5**(1/1.4),1e-8);
    }else assert.ok(t.pressureBar<1.15&&t.gasKg>0);
    near(peakGasErrorKg,0,1e-9);near(peakBalanceJ,0,1e-9);
    rows.push({gasModel,cutoffStep:cutoff,pressureBar:t.pressureBar,gasKg:t.gasKg,
      usedKg:t.onboardGasConsumedKg,impulseNs:t.deliveredImpulseNs,peakBalanceJ,peakGasErrorKg});
  }
  // Above regulator pressure the isothermal exit speed is constant.
  const sim=new AirframeSim({...airframePreset(),gasModel:'isothermal'});
  const initial=sim.telemetry(),valves=Object.fromEntries(sim.design.nozzles.slice(0,4).map(n=>[n.id,1]));
  let t;
  for(let i=0;i<2*hz;i++)t=sim.advanceFixed({valves});
  assert.ok(t.pressureBar>50);
  const errorMps=t.velocity.y+g*t.simTime-t.exhaustVelocityMps*Math.log(initial.massKg/t.massKg);
  near(errorMps,0,1e-10);
  const low=new AirframeSim(airframePreset(),{mode:'bench',initial:{energyWh:10/3600}});
  const first=low.advanceFixed(),second=low.advanceFixed();
  assert.ok(first.externalGasSuppliedKg>0&&first.energyWh>0);
  assert.equal(second.status,'power-exhausted');assert.equal(second.energyWh,0);
  assert.equal(second.externalGasSuppliedKg,first.externalGasSuppliedKg);
  near(second.energyAccounting.unservedAuxiliaryJ,2*800/hz-10,1e-12);
  return {...config,rows,isothermalTwoSecondErrorMps:errorMps,brownoutUnservedJ:second.energyAccounting.unservedAuxiliaryJ};
}

function envelope(){
  const results=[];
  for(const id of ['balanced','offset','overload','hex']){
    const d=airframePreset(id),a=analyzeAirframe(d),fault={id:d.nozzles[0].id,scale:0};
    const failed=analyzeAirframe(d,{fault});
    assert.equal(a.rank,6);assert.deepEqual(a.overlaps,[]);
    assert.equal(a.trim.feasible,id!=='overload');
    assert.equal(failed.trim.feasible,id==='hex');
    near(a.massKg,720+520+8*6+(id==='hex'?6:4)*16+350e5*.6/(287.05*293.15),1e-10);
    if(id!=='hex'){
      // Four corner lifts. The heavier side must carry the fraction
      // (1+|c.x|/1.05)/2 and is limited to the capacity of its two jets.
      const expectedX=id==='balanced'?0:260*(id==='offset'?3.3:5.6)/a.massKg;
      near(a.centerOfMass.x,expectedX,1e-12);
      near(a.trim.maxSupportN,26000/(1+expectedX/1.05),1e-7);
    }
    if(id==='balanced'){
      const reserve=a.trim.reserve;
      near(reserve.positive[4],4*1.3*2400/2,1e-8);
      near(reserve.negative[4],reserve.positive[4],1e-8);
      near(failed.trim.maxSupportN,13000,1e-8);
      near(reserve.positive[1],26000-a.weightN,1e-8);
    }
    if(id==='offset')assert.ok(a.trim.reserve.negative[5]>7*a.trim.reserve.positive[5]);
    results.push({id,centerOfMass:a.centerOfMass,massKg:a.massKg,weightN:a.weightN,maxSupportN:a.trim.maxSupportN,
      supportRatio:a.trim.supportRatio,supportAfterLossN:failed.trim.maxSupportN,rollReserveNm:a.trim.reserve&&
        [a.trim.reserve.negative[5],a.trim.reserve.positive[5]]});
  }
  const d=airframePreset();
  d.nozzles=d.nozzles.slice(0,4);
  const vertical=analyzeAirframe(d);
  assert.equal(vertical.rank,3);assert.ok(vertical.trim.feasible);
  assert.equal(vertical.trim.reserve.positive[4],0);
  d.nozzles.forEach(n=>n.direction=point(.2,1,0));
  const cant=analyzeAirframe(d);
  assert.equal(cant.trim.status,'infeasible');near(cant.trim.maxSupportN,0,1e-8);
  d.nozzles=[];
  const empty=new AirframeSim(d);assert.equal(empty.analyze().rank,0);
  near(empty.advanceFixed().velocity.y,-g/hz,1e-12);
  return results;
}

function flights(){
  const target={position:point(.8,.5,-.5),quaternion:{x:0,y:0,z:Math.sin(.06),w:Math.cos(.06)}};
  const durationS=6,lossStep=2*hz,rows=[];
  for(const id of ['balanced','offset','overload','hex']){
    for(const trial of id==='overload'?['origin']:['move','loss','finite']){
      const d=airframePreset(id),mode=trial==='finite'?'finite':'bench';
      const sim=new AirframeSim(d,{mode}),start=sim.telemetry();
      if(trial==='move')sim.setTarget(target);
      let t,peakSpinRatio=0,peakAfterLoss=0;
      for(let i=0;i<hz*durationS;i++){
        if(trial==='loss'&&i===lossStep)sim.setFault({id:d.nozzles[0].id,scale:0});
        t=sim.advanceFixed();
        assert.ok(t.allocationConverged);
        peakSpinRatio=Math.max(peakSpinRatio,t.spinExhaustRatio);
        if(trial==='loss'&&i>=lossStep){
          assert.equal(t.nozzles[0].forceN,0);
          peakAfterLoss=Math.max(peakAfterLoss,t.positionErrorM);
        }
      }
      if(mode==='bench'){
        assert.equal(t.gasKg,start.gasKg);assert.equal(t.onboardGasConsumedKg,0);
        near(t.externalGasSuppliedKg,t.deliveredImpulseNs/t.exhaustVelocityMps,1e-8);
      }else{
        assert.equal(t.externalGasSuppliedKg,0);assert.ok(t.gasKg<start.gasKg*.4);
        near(t.centerOfMass.x*t.massKg,start.centerOfMass.x*start.massKg,1e-8);
        if(id==='offset')assert.ok(t.centerOfMass.x-start.centerOfMass.x>.05);
      }
      if(id==='overload'||trial==='loss'&&id!=='hex'){
        assert.equal(t.status,'limited');assert.ok(t.position.y<-10);
      }else{
        assert.equal(t.status,'holding');assert.ok(t.positionErrorM<.005&&t.attitudeErrorDeg<.02);
        assert.ok(peakAfterLoss<.03);
      }
      rows.push({id,trial,status:t.status,positionErrorM:t.positionErrorM,attitudeErrorDeg:t.attitudeErrorDeg,
        pressureBar:t.pressureBar,usedKg:t.onboardGasConsumedKg+t.externalGasSuppliedKg,peakSpinRatio,peakAfterLoss});
    }
  }
  return {durationS,lossStep,target,rows};
}

function staticVsFlight(){
  const d=airframePreset(),a=analyzeAirframe(d);
  const valves=Object.fromEntries(d.nozzles.map((n,i)=>[n.id,a.trim.forcesN[i]/parts[n.kind].thrustN]));
  const rows=[],durationS=6;
  for(const control of ['direct','hold','roll30']){
    const sim=new AirframeSim(d,{mode:'bench'});
    if(control==='roll30')sim.setTarget({quaternion:{x:0,y:0,z:Math.sin(Math.PI/12),w:Math.cos(Math.PI/12)}});
    let t;
    for(let i=0;i<durationS*hz;i++)t=sim.advanceFixed(control==='direct'?{valves}:{});
    if(control==='direct'){
      const tau=.045;
      near(t.velocity.y,-g*tau,1e-10);
      near(t.position.y,-g*tau*(durationS-tau),.0001);
      assert.equal(t.status,'direct');
    }else if(control==='hold'){
      assert.equal(t.status,'holding');assert.ok(t.positionErrorM<.00001);
    }else{
      assert.ok(a.weightN*.5>a.trim.reserve.positive[0]);
      assert.equal(t.status,'limited');
      assert.ok(t.attitudeErrorDeg<.01&&t.positionErrorM>20);
    }
    rows.push({control,status:t.status,y:t.position.y,vy:t.velocity.y,
      attitudeErrorDeg:t.attitudeErrorDeg,positionErrorM:t.positionErrorM});
  }
  return {mode:'bench',durationS,rows};
}

if(!oracle){
  validate();
  Object.assign(evidence,{coast:coast(),singlePulse:singlePulse(),spinningPulse:spinningPulse(),
    axisCrossing:axisCrossing(),resources:resources(),envelope:envelope(),flights:flights(),staticVsFlight:staticVsFlight()});
  const out='qa/release-'+REPORT_VERSION;
  mkdirSync(out,{recursive:true});
  writeFileSync(out+'/airframe.json',JSON.stringify(evidence,null,2)+'\n');
  console.log('Free-flight rig: bounded trim, angular impulse, moving COM, resources and fault response passed.',evidence.sweep);
}
