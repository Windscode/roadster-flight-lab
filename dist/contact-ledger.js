// Bounded, read-only accounting at the actual Cannon constraint solve. Work is
// impulse times the mean pre/post constraint velocity at unchanged lever arms.
// It isolates constraint work from gravity, suspension, tyres and integration.
const vec=v=>({x:v.x,y:v.y,z:v.z});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const kinetic=b=>{const w=b.quaternion.conjugate().vmult(b.angularVelocity);return .5*b.mass*dot(b.velocity,b.velocity)+.5*(b.inertia.x*w.x*w.x+b.inertia.y*w.y*w.y+b.inertia.z*w.z*w.z);};
const shapeName=(sim,index)=>index<0?'unresolved':index<4?['main-chassis','front-nose','rear-frame','cabin'][index]:'wheel-stop-'+(sim.wheelStates[index-4]?.id??index);

export function installContactLedger(sim){
  const solver=sim.world.solver,solve=solver.solve;
  solver.solve=function(dt,world){
    const b=sim.body,normal=world.contacts.filter(c=>c.bi===b||c.bj===b);
    if(!normal.length)return solve.call(this,dt,world);
    const beforeV=vec(b.velocity),beforeW=vec(b.angularVelocity),beforeK=kinetic(b);
    const others=new Map();
    for(const c of normal){
      const other=c.bi===b?c.bj:c.bi;
      if(other.mass&&!others.has(other))others.set(other,{v:vec(other.velocity),w:vec(other.angularVelocity)});
    }
    const result=solve.call(this,dt,world),afterV=vec(b.velocity),afterW=vec(b.angularVelocity);
    const work=equation=>{
      const jac=equation.bi===b?equation.jacobianElementA:equation.jacobianElementB;
      const pre=dot(jac.spatial,beforeV)+dot(jac.rotational,beforeW),post=dot(jac.spatial,afterV)+dot(jac.rotational,afterW);
      const impulse=(equation.multiplier??0)*dt;
      const own={preVelocityMps:pre,postVelocityMps:post,impulseNs:impulse,workJ:impulse*(pre+post)*.5};
      // Keep own work for the Roadster kinetic-energy audit. Impact feedback
      // uses closing speed and work for the pair, including the other body.
      const isA=equation.bi===b,other=isA?equation.bj:equation.bi,previous=others.get(other);
      if(previous){
        const j=isA?equation.jacobianElementB:equation.jacobianElementA;
        const a=dot(j.spatial,previous.v)+dot(j.rotational,previous.w);
        const z=dot(j.spatial,other.velocity)+dot(j.rotational,other.angularVelocity);
        own.relativePreMps=pre+a;own.relativePostMps=post+z;
        own.pairWorkJ=own.workJ+impulse*(a+z)*.5;
      }
      return own;
    };
    const integration=sim._integration;
    if(!integration)return result;
    const ledger=integration.contactLedger??(integration.contactLedger={schema:'roadster-contact-impulse-work',version:1,solverSlices:0,normalEquationCount:0,
      normalImpulseNs:0,normalWorkJ:0,frictionWorkJ:0,constraintKineticDeltaJ:0,workResidualJ:0,peakNormalForceN:0,
      wheelStopEquations:0,hullEquations:0,duplicatePointEquations:0,pairs:[],events:[],omittedEvents:0,
      workScope:'Constraint velocity jump at fixed pose only, before damping/external-force integration. Includes friction work; no claim of complete road/suspension energy closure.'});
    ledger.solverSlices++;ledger.normalEquationCount+=normal.length;
    // Accumulate all bilateral equations independently of the 32 displayed
    // sample limit. Pair work uses relative velocities at fixed contact arms.
    // Other forces acting on either vehicle are outside this accounting.
    function accountPair(eq,w,normal){
      if(w.pairWorkJ===undefined)return;
      const other=eq.bi===b?eq.bj:eq.bi;
      const id=other.userData.id,totals=ledger.dynamicPairs??=[];
      let t=totals.find(row=>row.objectId===id);
      if(!t){t={objectId:id,normalImpulseNs:0,normalWorkJ:0,frictionWorkJ:0,closingMps:0,maxPenetrationM:0};totals.push(t);}
      if(normal){
        t.normalImpulseNs+=w.impulseNs;
        t.normalWorkJ+=w.pairWorkJ;
        t.closingMps=Math.max(t.closingMps,-w.relativePreMps);
        const separation=eq.bj.position.vadd(eq.rj).vsub(eq.bi.position.vadd(eq.ri)).dot(eq.ni);
        t.maxPenetrationM=Math.max(t.maxPenetrationM,-separation);
      }else t.frictionWorkJ+=w.pairWorkJ;
    }
    let normalWork=0,frictionWork=0;
    const points=new Set();
    for(const c of normal){
      const isA=c.bi===b,other=isA?c.bj:c.bi,index=b.shapes.indexOf(isA?c.si:c.sj),staticShape=other.shapes.indexOf(isA?c.sj:c.si);
      const offset=isA?c.ri:c.rj,point=b.position.vadd(offset),w=work(c),objectId=other.userData?.id??'unnamed-static';
      accountPair(c,w,true);
      const key=`${objectId}:${staticShape}:${index}`,signedNormal=isA?c.ni.negate():c.ni;
      // A loaded tyre's bump stop can touch the supporting road face during
      // an ordinary turn. Its side hitting a wall is a separate contact.
      const wheel=sim.wheelStates[sim._wheelStopIndices.indexOf(index)];
      const supported=wheel?.contact&&wheel.contactObjectId===objectId&&wheel.contactNormalWorld&&
        dot(signedNormal,wheel.contactNormalWorld)>.95;
      if(c.enabled&&!supported&&!ledger.obstacleContact){
        ledger.obstacleContact={objectId,vehiclePart:shapeName(sim,index),normalOnVehicle:vec(signedNormal),pointWorld:vec(point)};
      }
      const pointKey=key+':'+[point.x,point.y,point.z,signedNormal.x,signedNormal.y,signedNormal.z].map(x=>Math.round(x*1e8)).join(',');
      const duplicate=points.has(pointKey);points.add(pointKey);ledger.duplicatePointEquations+=Number(duplicate);
      let pair=ledger.pairs.find(p=>p.id===key);if(!pair){pair={id:key,objectId,staticShape,vehicleShape:index,vehiclePart:shapeName(sim,index),equations:0,normalImpulseNs:0,normalWorkJ:0,peakNormalForceN:0};ledger.pairs.push(pair);}
      pair.equations++;pair.normalImpulseNs+=w.impulseNs;pair.normalWorkJ+=w.workJ;pair.peakNormalForceN=Math.max(pair.peakNormalForceN,c.multiplier??0);
      ledger.normalImpulseNs+=w.impulseNs;normalWork+=w.workJ;ledger.peakNormalForceN=Math.max(ledger.peakNormalForceN,c.multiplier??0);
      if(index>=4)ledger.wheelStopEquations++;else if(index>=0)ledger.hullEquations++;
      const separation=c.bj.position.vadd(c.rj).vsub(c.bi.position.vadd(c.ri)).dot(c.ni);
      if(ledger.events.length<32)ledger.events.push({slice:integration.completedSubsteps,timeS:sim.simTime,dtS:dt,pairId:key,objectId,staticShape,vehicleShape:index,vehiclePart:shapeName(sim,index),pointWorld:vec(point),normalOnVehicle:vec(signedNormal),penetrationBeforeSolveM:Math.max(0,-separation),normalForceN:c.multiplier??0,duplicatePoint:duplicate,...w});
      else ledger.omittedEvents++;
    }
    for(const c of world.frictionEquations)if(c.bi===b||c.bj===b){
      const w=work(c);frictionWork+=w.workJ;accountPair(c,w,false);
    }
    const delta=kinetic(b)-beforeK;ledger.normalWorkJ+=normalWork;ledger.frictionWorkJ+=frictionWork;ledger.constraintKineticDeltaJ+=delta;ledger.workResidualJ+=delta-normalWork-frictionWork;
    return result;
  };
}
