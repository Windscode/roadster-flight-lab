import {packFleet,streetSample} from './review-street.js';
import {RoadsterSim} from './physics.js';
import {ExperimentPlayback,ExperimentRecorder,validateExperimentRecord,recordedReference} from './experiment-records.js';
import {gasThroughputKg,deliveredImpulseNs} from './step-resources.js';
import {STRIP,JUMP_CONDITIONS} from './jump-course.js';
import {vehicleBrakeSignal} from './vehicle-light-state.js';
import {METRICS,HZ,WHEELS,JETS} from './review-tape.js';

const dt=1/HZ,deg=180/Math.PI;
const highPrecision=['x','y','z','distance','gas','flow','thrust','throughput','energy','net','regen','heat','tireHeat',...WHEELS.map(id=>id+'R')];
const display=['brakeLight','mode','hasTraffic',...WHEELS.map(id=>id+'R')];
function allocate(steps){
  const c={};
  for(const key of [...Object.keys(METRICS),...display]){
    c[key]=highPrecision.includes(key)?new Float64Array(steps+1):new Float32Array(steps+1);
    c[key].fill(NaN);
  }
  return c;
}
function sceneData(sim){
  // Static diagnostic boxes are taken from the actual recorded world. No
  // procedural storefronts or approximated street collisions are added.
  const boxes=[];
  for(const b of sim.world.bodies){
    if(b.mass!==0||!b.collisionResponse)continue;
    const h=b.shapes[0]?.halfExtents;
    if(b.shapes.length!==1||!h)continue;
    boxes.push([b.position.x,b.position.y,b.position.z,h.x*2,h.y*2,h.z*2,
      b.quaternion.x,b.quaternion.y,b.quaternion.z,b.quaternion.w]);
  }
  return boxes;
}
function capture(tape,sim,t,k,previous){
  const {c}=tape,p=t.position,q=t.quaternion,vel=t.velocity,w=t.angularVelocity;
  c.x[k]=p.x;c.y[k]=p.y;c.z[k]=p.z;c.vx[k]=vel.x;c.vy[k]=vel.y;c.vz[k]=vel.z;
  c.qx[k]=q.x;c.qy[k]=q.y;c.qz[k]=q.z;c.qw[k]=q.w;
  c.speed[k]=t.speedKmh;c.forward[k]=t.forwardSpeedKmh;c.ax[k]=t.longitudinalAcceleration;
  c.agl[k]=t.altitudeHit?t.altitude:NaN;c.gLoad[k]=t.gLoad;
  c.pitch[k]=t.pitchDeg;c.roll[k]=t.rollDeg;c.yaw[k]=t.headingDeg;
  c.omega[k]=Math.hypot(w.x,w.y,w.z)*deg;
  c.windX[k]=t.windVelocity.x;c.windZ[k]=t.windVelocity.z;
  c.bodySlip[k]=t.bodySlipDeg;c.targetY[k]=recordedReference(t).targetHeight??NaN;
  c.contacts[k]=t.contactCount;
  c.slices[k]=k?t.integration?.completedSubsteps??1:0;
  const ledger=k?t.integration?.contactLedger:null;
  c.impulse[k]=ledger?.normalImpulseNs??0;
  c.wing[k]=t.wing.deployment*100;c.wingLoad[k]=t.wing.downforceN;c.wingDrag[k]=t.wing.dragN;
  c.suction[k]=t.suctionN/1000;
  c.rack[k]=t.steeringCentreDeg;
  c.fan[k]=100*(t.electricalSupply?.fanSpinFraction??0);
  c.mode[k]=t.mode==='drive'?0:t.mode==='hover'?1:2;
  c.brakeLight[k]=+vehicleBrakeSignal(t,!!c.brakeLight[k-1]);
  const driver=t.driverInput;
  if(k){
    for(const key of ['throttle','brake','steer','lift','frontJets','rearJets'])c[key][k]=100*(driver[key]??0);
    c.rollCmd[k]=100*(driver.roll??0);c.pitchCmd[k]=100*(driver.pitch??0);c.boost[k]=driver.boost?100:0;
  }
  let loadF=0,loadR=0,abs=0,tcs=0;
  for(const wheel of t.wheelStates){
    const id=wheel.id;
    if(wheel.contact&&wheel.contactPointWorld&&wheel.contactNormalWorld&&wheel.normalLoadN>0){
      const p=wheel.contactPointWorld,n=wheel.contactNormalWorld;
      const j=24*k+WHEELS.indexOf(id)*6,a=tape.normals;
      a[j]=p.x;a[j+1]=p.y;a[j+2]=p.z;
      a[j+3]=n.x;a[j+4]=n.y;a[j+5]=n.z;
    }
    c[id+'N'][k]=wheel.normalLoadN/1000;c[id+'L'][k]=wheel.suspensionLength*1000;
    c[id+'S'][k]=wheel.contact?100*wheel.slipRatio:NaN;
    c[id+'A'][k]=deg*wheel.steer;c[id+'R'][k]=wheel.rotation;c[id+'W'][k]=wheel.angularVelocityRadS;
    c[id+'Fx'][k]=wheel.longitudinalForceN/1000;c[id+'Fy'][k]=wheel.lateralForceN/1000;
    c[id+'D'][k]=wheel.driveTorqueNm;c[id+'B'][k]=wheel.brakeTorqueNm;
    if(id[0]==='F')loadF+=wheel.normalLoadN;else loadR+=wheel.normalLoadN;
    if(wheel.absActive)abs++;if(wheel.tcsActive)tcs++;
  }
  c.frontN[k]=loadF/1000;c.rearN[k]=loadR/1000;c.abs[k]=abs;c.tcs[k]=tcs;
  c.airArmed[k]=Number(t.airStabilization);c.airActive[k]=Number(t.stabilizationActive);
  let lift=0;
  for(const n of t.nozzles){
    const i=JETS.indexOf(n.id);
    if(i<0)throw Error('Unknown nozzle in playback');
    const mean=k?t.integration?.jetMeans?.[n.id]:null;
    const force=mean?.forceN??n.force;
    c['j'+i][k]=force/1000;
    if(k)c['cmd_'+n.id][k]=(mean?.commandN??n.command)/1000;
    c['valve_'+n.id][k]=(n.valveEndN??n.force)/1000;
    if(n.kind==='lift')lift+=force;
  }
  c.liftForce[k]=lift/1000;
  c.pressure[k]=t.pressureBar;c.gas[k]=t.gasMass;c.mass[k]=t.mass;c.temperature[k]=t.gasTemperatureK;
  c.energy[k]=t.energyKWh;
  if(!k){
    c.distance[k]=c.net[k]=c.regen[k]=c.heat[k]=c.throughput[k]=c.tireHeat[k]=0;
  }else{
    const before=previous.energyAccounting,after=t.energyAccounting;
    c.distance[k]=c.distance[k-1]+(Math.hypot(previous.velocity.x,previous.velocity.z)+Math.hypot(vel.x,vel.z))*dt/2;
    const gas=gasThroughputKg(t,dt);
    c.flow[k]=gas/dt;c.throughput[k]=c.throughput[k-1]+gas;
    c.thrust[k]=deliveredImpulseNs(t,dt)/dt/1000;
    c.net[k]=c.net[k-1]+(after.netJ-before.netJ)/3600;
    c.regen[k]=c.regen[k-1]+(after.recoveredJ-before.recoveredJ)/3600;
    c.heat[k]=c.heat[k-1]+(after.frictionBrakeJ-before.frictionBrakeJ)/3600;
    c.tireHeat[k]=c.tireHeat[k-1]+(after.tireDissipationJ-before.tireDissipationJ)/3600;
  }
  if(!k)tape.firstSeal=[...t.sealLipExtensions];
  const lip=t.sealLipExtensions;
  if(!tape.seals&&lip.some((e,i)=>Math.abs(e-tape.firstSeal[i])>1e-6)){
    tape.seals=new Float32Array(lip.length*(tape.steps+1));
    for(let j=0;j<k;j++)tape.seals.set(tape.firstSeal,j*lip.length);
  }
  tape.seals?.set(lip,k*lip.length);
  packFleet(tape,sim.trafficTransforms(1),k);
  streetSample(tape,k,t);
}
function mounting(t,step){
  return {step,mounts:t.mounts,jets:t.nozzles.map(({id,position,direction})=>({id,position,direction}))};
}
function markEvents(tape){
  const {c,steps,breaks}=tape;
  const events=[{kind:'start',step:0}];
  const add=(kind,step)=>events.push({kind,step});
  let noLoad=0,idle=0,moving=false,brake=false,impact=false;
  for(let k=0;k<=steps;k++){
    if(breaks[k]){
      add('reset',k);noLoad=idle=0;moving=brake=impact=false;
    }
    if(tape.strip&&k&&!breaks[k]){
      // Recompute first tick at or beyond each light curtain. The exact
      // sub-tick result remains in the original experiment, never as a
      // synthetic state or imported clock anchor in this playback.
      const prev=c.z[k-1]-STRIP.startZ,now=c.z[k]-STRIP.startZ;
      if(prev<STRIP.entryM&&now>=STRIP.entryM)add('entry',k);
      if(prev<STRIP.exitM&&now>=STRIP.exitM)add('exit',k);
    }
    if(c.brake[k]>=20&&!brake){add('brake',Math.max(0,k-1));brake=true;}
    if(c.brake[k]<10)brake=false;
    if(!c.contacts[k]){
      noLoad++;
      if(noLoad===12&&k>11&&!breaks[k-11])add('air',k-11);
    }else{
      if(noLoad>=12)add('touch',k);
      noLoad=0;
    }
    if(c.speed[k]>3.6)moving=true;
    idle=c.speed[k]<.36&&c.contacts[k]>=3?idle+1:0;
    if(moving&&idle>=60){add('stop',k-59);moving=false;}
    if(c.impulse[k]>1&&!impact)add('impact',k);
    impact=c.impulse[k]>1;
  }
  add('end',steps);
  return events.sort((a,b)=>a.step-b.step);
}

export function buildTape(record,{recompute=false,progress=()=>{},onFrame}={}){
  validateExperimentRecord(record);
  const init=record.initialSnapshot.physical;
  const sim=new RoadsterSim(init.params,{world:init.worldType});
  const play=new ExperimentPlayback(record,{sim,recompute});
  const steps=record.stepCount,t0=sim.telemetry();
  const tape={id:record.id,name:record.name,source:record.identity,steps,context:record.context,
    world:sim.worldType,status:record.status,recompute,scenario:t0.scenario,setup:{...sim.params},
    boxes:sceneData(sim),sceneCues:[],fanKeys:[],route:sim.getRouteSurface()?.descriptor??null,normals:new Float32Array((steps+1)*24),breaks:new Uint8Array(steps+1),rigs:[mounting(t0,0)],seals:null,
    c:allocate(steps),commands:record.events.filter(e=>e.kind==='command').map(({step,method,accepted})=>({step,method,accepted}))};
  capture(tape,sim,t0,0,null);onFrame?.(0,t0);
  let previous=t0;
  while(!play.finished){
    const first=play.eventIndex,input=play.nextInput();
    if(play.finished)break;
    const k=play.step+1;
    if(first!==play.eventIndex){
      const commands=record.events.slice(first,play.eventIndex).filter(e=>e.kind==='command');
      if(commands.length){
        previous=sim.telemetry();
        if(commands.some(e=>e.accepted&&e.method==='reset'))tape.breaks[k]=1;
        if(commands.some(e=>e.accepted&&(e.method==='reset'||e.method==='setParam'))){
          const change=mounting(previous,k),last=tape.rigs.at(-1);
          if(JSON.stringify(change.mounts)!==JSON.stringify(last.mounts))tape.rigs.push(change);
        }
      }
    }
    const t=sim.advanceFixed(input,dt);
    if(t.fault)throw Error(`Solver stopped at ${k} / ${steps} · ${t.fault}`);
    capture(tape,sim,t,k,previous);onFrame?.(k,t);
    play.afterStep(t);previous=t;
    if(k%240===0)progress(k/steps);
  }
  tape.verdict=play.reproduction();
  const terminal=sim.telemetry();
  tape.afterFinalCommands=tape.commands.some(e=>e.step===steps&&e.accepted)?
    {position:terminal.position,velocity:terminal.velocity,mode:terminal.mode,simTime:terminal.simTime}:null;
  if(record.kind==='jump-run'&&record.program?.schema==='roadster.jump-run'&&
    record.program.rules?.version===STRIP.version&&Object.hasOwn(JUMP_CONDITIONS,record.program.condition)&&
    tape.c.z[0]===STRIP.startZ&&Object.is(tape.c.x[0],0))tape.strip=record.program.condition;
  tape.events=markEvents(tape);
  tape.storedSamples=record.samples.length;tape.initialStateLabel=record.initialSnapshot.stateLabel;
  return tape;
}

// The examples are short recordings generated locally with the production
// vehicle. No stored display coordinates, forced movement or timeline edits.
export function exampleRecord(id){
  if(!['dry','wet','roll','pitch','calm','gust'].includes(id))throw Error('Unknown review example');
  const road=id==='dry'||id==='wet',flip=id==='roll'||id==='pitch';
  const sim=new RoadsterSim({supplyMode:'bench',roadSurface:'dry'});
  sim.reset(road?'city':'free');
  for(let i=0;i<180;i++)sim.advanceFixed({brake:1},dt);
  const writer=new ExperimentRecorder({getSim:()=>sim});
  writer.start({name:'RFL / '+id,kind:'example'});
  const n=road?1080:flip?900:1680;
  for(let i=0;i<n;i++){
    // Give both brake examples identical approach states, including slip and wheel speed.
    if(road&&i===360)sim.setRoadSurface(id);
    if(flip&&i===72&&!sim.startManeuver(id))throw Error('Maneuver preflight refused');
    if(!flip&&!road){
      if(i===60)sim.setMode('hover');
      if(i===185&&id==='gust')sim.setWind({speedMps:10,directionDeg:90,gustMps:5,gustPeriodS:3.7});
      if(i===840)sim.startManeuver('land');
    }
    const input=road?i<360?{throttle:.86}:{brake:1}:flip?{}:
      i>=180&&i<300?{lift:.6}:i>=350&&i<630?{throttle:.52}:{};
    writer.beforeStep(input);
    const t=sim.advanceFixed(input,dt);
    if(t.fault)throw Error(String(t.fault));
    writer.afterStep(t,t.driverInput,dt);
  }
  const r=writer.finish();r.id+='-'+id;
  return r;
}
