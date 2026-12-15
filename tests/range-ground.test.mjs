import assert from 'node:assert/strict';
import {Vec3,Quaternion} from '../dist/vendor/cannon-es.js';
import {AirframeSim,airframePreset} from '../dist/airframe-lab.js';
import {RangeGround,GEAR,skidResponse} from '../dist/range-ground.js';

const near=(a,b,limit)=>assert.ok(Math.abs(a-b)<limit,`${a} vs ${b} ± ${limit}`);
const V=({x,y,z})=>new Vec3(x,y,z);
const q=(axis,deg)=>new Quaternion().setFromAxisAngle(new Vec3(...axis),deg*Math.PI/180);

for(let k=-35;k<=35;k+=5){
  const u=q([0,0,1],k).vmult(new Vec3(0,1,0));
  for(const d of [.001,.03,.152])for(const x of [-5,0,.001,1,9])for(const y of [-4,-.05,0,3]){
    const v=new Vec3(x,y,-x*.6),s=skidResponse(d,v,u);
    assert.ok(s.normalN>=0&&s.slidingW>=-1e-8&&s.dampingW>=-1e-8);
    assert.ok(Math.hypot(s.force.x,s.force.z)<=s.normalN*GEAR.friction+1e-8);
    near(s.force.dot(u),s.axialN,1e-9);
    near(v.dot(s.force)+GEAR.springNpm*d*s.speedMps+s.slidingW+s.dampingW,0,1e-7);
  }
}

// Use the full installation-coordinate tensor and actual velocity at the
// changing mass centroid. No principal-axis conversion from the time solver.
function mechanical(t,report,{props,params}){
  const Q=new Quaternion(t.quaternion.x,t.quaternion.y,t.quaternion.z,t.quaternion.w);
  const omega=V(t.angularVelocity),c=Q.vmult(V(props.centerOfMass));
  const v=V(t.velocity).vadd(omega.cross(c));
  const w=Q.conjugate().vmult(omega).toArray();
  const rot=props.inertia.reduce((a,row,i)=>a+.5*w[i]*row.reduce((sum,u,j)=>sum+u*w[j],0),0);
  return .5*t.massKg*v.dot(v)+rot+t.massKg*params.gravity*(t.position.y+c.y)+report.elasticJ;
}

export function drop({id='balanced',height=0,pitch=0,roll=0,z=0,x=0,yaw=0,n=8,seconds=2}={}){
  const design=airframePreset(id);
  const field=new RangeGround(design,{slices:n,drag:false});
  const initial={position:{x:0,y:1+height,z:0},velocity:{x,y:0,z},
    quaternion:q([1,0,0],pitch).mult(q([0,0,1],roll)),angularVelocity:{x:0,y:yaw,z:0}};
  const sim=new AirframeSim(design,{field,initial});
  const start=sim.telemetry(),before=field.snapshot(start),E0=mechanical(start,before,sim);
  let first=null,t=start,r=before,err=0,largestGain=0,last=E0,maxDrift=0;
  for(let k=0;k<120*seconds;k++){
    t=sim.advanceFixed({valves:{}});r=field.snapshot(t);
    if(r.failure)break;
    if(!first&&r.first)first={...r.first,time:(k+(r.first.slice+r.first.fraction)/n)/120};
    const E=mechanical(t,r,sim);
    err=E-E0+r.totals.dampingJ+r.totals.slidingJ;
    maxDrift=Math.max(maxDrift,Math.abs(err));
    largestGain=Math.max(largestGain,E-last);
    last=E;
  }
  assert.equal(sim.gasKg,start.gasKg);
  assert.equal(t.deliveredImpulseNs,0);
  return {t,r,gravity:sim.params.gravity,maxDrift,largestGain,err,first};
}

const initial=drop();
const {t,gravity,r}=initial;
const sag=t.massKg*gravity/(4*GEAR.springNpm);
near(t.position.y,1-sag,1e-8);
assert.ok(r.loaded===4);
for(const leg of r.legs)near(leg.normalN,t.massKg*gravity/4,.01);

const fall=drop({height:.35});
near(fall.first.time,Math.sqrt(.7/gravity),5e-5);
near(fall.first.verticalMps,-Math.sqrt(.7*gravity),1e-3);
near(fall.err,0,1e-6);
near(fall.r.peakStrokeM,.06671,.00005);
near(fall.r.totals.slidingJ,0,1e-10);
const fine=drop({height:.35,n:32});
near(fall.r.peakStrokeM,fine.r.peakStrokeM,1e-5);
const impact=drop({id:'overload',seconds:3});
assert.equal(impact.r.failure?.reason,'strike');

const trials=[
  {id:'offset',height:.18,pitch:-6,x:1.2,z:1.5},
  {id:'balanced',height:.35,pitch:8,roll:-6,z:2.5,yaw:.35},
  {id:'hex',height:.15,roll:4,x:-3,yaw:-.55},
  {id:'offset',height:.02,x:-.08,z:.1},
  {id:'balanced',height:.52,x:2.05,z:-5},
  {id:'offset',height:.30,z:-1,roll:-7,yaw:.5}
];
const results=trials.map(input=>{
  const {t,r,maxDrift,err,largestGain}=drop(input);
  const strike=input.id==='offset'&&input.height>.1;
  if(strike){
    for(const contact of [r,drop({...input,n:16}).r,drop({...input,n:32}).r]){
      assert.equal(contact.failure?.reason,'strike');
      assert.equal(contact.failure.id,'load-2');
      assert.ok(contact.failure.clearanceM>-.002);
      near(contact.failure.point.y,contact.failure.clearanceM,1e-9);
      assert.ok(Object.values(contact.failure.point).every(Number.isFinite));
    }
  }else assert.equal(r.failure,null);
  return {id:input.id,z:input.z,failure:r.failure?.reason??'',peak:r.peakStrokeM,
    err,maxDrift,largestGain,it:r.iterations,endY:t.position.y,sliding:r.totals.slidingJ};
});
console.table(results);
for(const trial of results){
  assert.ok(trial.sliding>1);
  assert.ok(trial.maxDrift<.02);
  assert.ok(trial.largestGain<1e-6);
}
console.log('PASS strut virtual work, 35 cm drop, skid passivity, loads and strike',sag,fall.r.peakStrokeM,fall.err,fall.first);
