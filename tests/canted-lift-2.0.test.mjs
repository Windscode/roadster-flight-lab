import assert from 'node:assert/strict';
import {RoadsterSim} from '../dist/physics.js';
import {solveStaticWrench,exactWrenchForces,staticWrenchFeasible} from '../dist/trim-feasibility.js';
import {liftAxis} from '../dist/assembly.js';
import {validateDesign,STOCK,buildDesign,assessDesign} from '../dist/design-study.js';
import {packagingEnvelope} from '../dist/packaging-envelope.js';

const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b);
const range=n=>Array.from({length:n},(_,i)=>i);
const wrench=(columns,forces)=>range(6).map(k=>columns.reduce((s,c,i)=>s+c[k]*forces[i],0));
const column=n=>{const r=n.position,d=n.direction;return [d.x,d.y,d.z,
  r.y*d.z-r.z*d.y,r.z*d.x-r.x*d.z,r.x*d.y-r.y*d.x];};

// Independent LP oracle. Merge three opposing pairs into three signed
// variables. At a vertex in seven thrusts and one scale, six wrench
// equations and two active actuator bounds determine the eight unknowns.
// Enumerate all bound pairs and solve free variables by Gaussian elimination.
// This does not know which corners form diagonals, nor assumes symmetry.
function solveMatrix(matrix){
  for(let i=0;i<6;i++){
    let pivot=i;
    for(let j=i+1;j<6;j++)if(Math.abs(matrix[j][i])>Math.abs(matrix[pivot][i]))pivot=j;
    if(Math.abs(matrix[pivot][i])<1e-10)return null;
    [matrix[pivot],matrix[i]]=[matrix[i],matrix[pivot]];
    const d=matrix[i][i];
    for(let k=i;k<7;k++)matrix[i][k]/=d;
    for(let j=0;j<6;j++)if(j!==i){
      const f=matrix[j][i];
      for(let k=i;k<7;k++)matrix[j][k]-=f*matrix[i][k];
    }
  }
  return matrix.map(r=>r[6]);
}
function vertexOracle(columns,max,w){
  const ids=[0,1,2,3,4,6,8],axes=ids.map(i=>columns[i]).concat([w.map(n=>-n)]);
  const bounds=ids.map(i=>[i<4?0:-max[i+1],max[i]]);
  let best=0;
  for(let i=0;i<7;i++)for(let j=i+1;j<7;j++){
    const free=range(8).filter(k=>i!==k&&j!==k);
    for(const f of bounds[i])for(const g of bounds[j]){
      const matrix=range(6).map(r=>free.map(k=>axes[k][r]).concat(-f*axes[i][r]-g*axes[j][r]));
      const sol=solveMatrix(matrix);
      if(!sol||sol[5]<=best)continue;
      if(sol.slice(0,5).every((v,k)=>v>=bounds[free[k]][0]-1e-6&&v<=bounds[free[k]][1]+1e-6))best=sol[5];
    }
  }
  return best;
}

const layout={...STOCK,liftCantXDeg:10,liftCantZDeg:-10};
const old={...STOCK};delete old.liftCantXDeg;delete old.liftCantZDeg;
assert.deepEqual(validateDesign(old),STOCK);
for(const e of [{...old,liftCantZDeg:0},{...layout,liftCantXDeg:10.001},{...layout,liftCantZDeg:null},{...layout,liftCantXDeg:NaN}])
  assert.throws(()=>validateDesign(e));
const blank=packagingEnvelope({...STOCK,liftArmX:.5,liftArmZ:1.12});
const tilted=packagingEnvelope({...layout,liftArmX:.5,liftArmZ:1.12});
assert.notEqual(blank.maxLitres,tilted.maxLitres);
const sim=new RoadsterSim({},{world:'windlab'});
let seed=120621,largest=0,checks=0;
const unit=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
const degree=()=>Math.round(unit()*20)-10;
const cases=[[0,0],[10,-10],[-10,10],[-10,-10],[10,10],[4,0],[0,5],[1e-14,5],...range(28).map(()=>[degree(),degree()])];
for(const [x,z] of cases){
  const p={liftCantXDeg:x,liftCantZDeg:z,liftArmX:.40+.25*unit(),liftArmZ:1.05+.5*unit()};
  sim.configureAssembly(p);
  const n=sim._nozzles,cols=n.map(column),axis=liftAxis(p);
  for(const nozzle of n.slice(0,4)){
    const d=nozzle.direction;
    close(d.length(),1);close(d.y,axis.y);close(Math.abs(d.x),Math.abs(axis.x));close(Math.abs(d.z),Math.abs(axis.z));
    column(nozzle).forEach((v,k)=>close(v,nozzle.column[k]));
  }
  for(let run=0;run<9;run++){
    const max=range(10).map(i=>(i<4?28000:15000)*(.03+.97*unit()));
    if(run%3===1)max[Math.floor(10*unit())]=0;
    if(run===5){max[0]=0;max[3]=0;max[4]=0;}
    const w=run===0?[0,22000,0,0,0,0]:run<6?wrench(cols,max.map(f=>f*unit())):
      [20000*(unit()-.5),30000*unit(),20000*(unit()-.5),30000*(unit()-.5),20000*(unit()-.5),20000*(unit()-.5)];
    const s=solveStaticWrench(n,max,w),expected=vertexOracle(cols,max,w);
    checks++;largest=Math.max(largest,Math.abs(s.maximumScale-expected));
    close(s.maximumScale,expected,1e-7);
    assert.equal(staticWrenchFeasible(n,max,w),s.staticFeasible);
    const direct=exactWrenchForces(n,max,w);
    assert.equal(Boolean(direct),s.staticFeasible);
    if(Math.abs(expected-1)>1e-8)assert.equal(s.staticFeasible,expected>=1);
    if(direct){
      const actual=wrench(cols,direct);actual.forEach((v,k)=>close(v,w[k],1e-6));
      assert.ok(direct[1]>=s.diagonalIntervalN.minimum-1e-6&&direct[1]<=s.diagonalIntervalN.maximum+1e-6);
    }
    if(expected>1e-7){
      assert.ok(s.maximumForcesN.every((v,i)=>v>=0&&v<=max[i]));
      wrench(cols,s.maximumForcesN).forEach((v,k)=>close(v,w[k]*expected,2e-5));
      assert.equal(staticWrenchFeasible(n,max,w.map(v=>v*(expected+1e-5))),false);
    }
  }
}
const zero=solveStaticWrench(sim._nozzles,Array(10).fill(1),Array(6).fill(0));
assert.equal(zero.maximumScale,null);assert.ok(zero.staticFeasible);
assert.throws(()=>solveStaticWrench(sim._nozzles,Array(10).fill(-1),Array(6).fill(1)));
const broken=structuredClone(sim._nozzles);broken[0].direction.z+=.01;
assert.throws(()=>solveStaticWrench(broken,Array(10).fill(1000),Array(6).fill(1)));

// Verify level force, scalar gas flow and closed-loop support through actual
// pressure isolation. A surviving static trim need not permit recovery.
const performance=[];
for(const [x,z,scale] of [[0,0,1],[10,-10,1],[10,-10,0],[-4,9,.25],[8,-6,1]]){
  const design={...STOCK,liftCantXDeg:x,liftCantZDeg:z};
  const entry=assessDesign(design,scale,'finite','heos');
  const s=new RoadsterSim(buildDesign(design,'finite','heos').params,{world:'windlab'});
  s.body.position.set(0,4,0);
  s.setPoseTarget({position:{x:0,y:4,z:0},quaternion:{x:0,y:0,z:0,w:1}});
  s.setNozzleFault({id:'lift-FR',scale});
  const init=s.telemetry(),c=init.controlAuthority;
  close(init.hoverSecondsEstimate,entry.hoverS);
  close(c.hoverThrustRatio,entry.balancedRatio);close(c.balancedLiftMaxN,c.trimmedVerticalMaxN);
  close(c.liftMaxN,(3+scale)*s.params.liftNozzleMax*liftAxis(design).y);
  let t=init;
  for(let k=0;k<600&&t.thrustMargin>=1;k++){
    t=s.advanceFixed({});assert.equal(t.fault,null);
    close(t.massFlowKgS*t.effectiveExhaustVelocity,t.nozzles.reduce((sum,n)=>sum+n.force,0));
    if(k===80){
      const restored=new RoadsterSim({},{world:'windlab'}),snap=s.exportState();
      assert.throws(()=>restored.importState({...snap,params:{...snap.params,liftCantXDeg:x===0?3:0}}));
      restored.importState(snap);assert.deepEqual(restored.telemetry().nozzles,t.nozzles);
      assert.deepEqual(restored.advanceFixed({}).position,s.advanceFixed({}).position);
    }
  }
  assert.equal(t.pressureBar,50);close(t.simTime,entry.hoverS,.012);
  close(t.position.y,4,.016);close(t.position.x,0);close(t.position.z,0);
  close(t.onboardGasConsumedKg,init.usableGasKg);
  const {z:roll,y:yaw}=entry.trim.reserve.bidirectionalTorqueNm;
  if(scale===0)close(roll,0);
  performance.push({x,z,scale,roll,yaw,estimateS:entry.hoverS,endS:t.simTime});
}
assert.ok(performance[1].yaw>performance[0].yaw&&performance[2].endS<performance[1].endS);
const limited=new RoadsterSim({...layout,sideNozzleMax:180},{world:'windlab'});
limited.setNozzleFault({id:'lift-RR',scale:0});
const authority=limited.getControlAuthority();
close(authority.balancedLiftMaxN,authority.trimmedVerticalMaxN);
assert.ok(!authority.currentPoseTrimFeasible&&limited.telemetry().hoverSecondsEstimate===0);
sim.configureAssembly(STOCK);assert.deepEqual(sim.telemetry().nozzles[0].direction,{x:0,y:1,z:0});
console.log(JSON.stringify({checks,maximumScaleError:largest,performance}));
