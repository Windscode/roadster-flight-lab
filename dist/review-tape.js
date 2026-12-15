// Read-only diagnostics. Index k stores the state after k integrated ticks,
// before any commands journalled at boundary k. Tick zero is the initial pose.
// All clocks belong to the record, including across a reset of simTime.
import {FIXED_HZ} from './experiment-records.js';

export const WHEELS=['FR','FL','RR','RL'];
export const JETS=[...WHEELS.map(id=>'lift-'+id),...WHEELS.map(id=>'roll-'+id),'rear-boost','front-brake'];
const group=(id,zh,en,rows)=>({id,zh,en,rows:rows.map(([key,zh,en,unit,digits=2])=>({key,zh,en,unit,digits}))});
export const GROUPS=[
  group('motion','运动','Motion',[
    ['speed','空间速度','Speed','km/h',1],
    ['forward','纵向速度','Forward speed','km/h',1],
    ['vy','竖直速度','Climb','m/s'],
    ['ax','纵向加速度','Longitudinal acceleration','m/s²'],
    ['gLoad','过载','Load','g'],
    ['y','世界高度','World height','m',3],
    ['agl','离地高度','Height above surface','m',3],
    ['x','世界 X','World X','m',3],['z','世界 Z','World Z','m',3],
    ['distance','累计水平路程','Horizontal path','m',3],
    ['pitch','俯仰','Pitch','°'],['roll','滚转','Roll','°'],['yaw','航向','Heading','°'],
    ['omega','角速率','Angular speed','°/s',1],
    ['windX','风速 X','Wind X','m/s'],['windZ','风速 Z','Wind Z','m/s']
  ]),
  group('body','速度与四元数','Velocity & quaternion',[
    ['vx','世界速度 X','Velocity X','m/s',3],['vz','世界速度 Z','Velocity Z','m/s',3],
    ...['x','y','z','w'].map(k=>['q'+k,'四元数 '+k,'Quaternion '+k,'',6])
  ]),
  group('driver','有效操纵','Applied input',[
    ['airArmed','姿态辅助已启用','Stabilization armed','',0],
    ['airActive','姿态辅助介入','Stabilization active','',0],
    ['throttle','前后','Drive','%',1],['brake','制动','Brake','%',1],['steer','转向','Steer','%',1],
    ['rack','转向中角','Steering centre','°',2],
    ['lift','升降','Climb input','%',1],['rollCmd','滚转 / 横移','Roll / translate','%',1],
    ['pitchCmd','俯仰输入','Pitch input','%',1],['boost','加速喷气','Boost','%',0],
    ['frontJets','前组主喷','Front lift input','%',1],['rearJets','后组主喷','Aft lift input','%',1]
  ]),
  group('jet','推进与气动','Propulsion & aero',[
    ['thrust','总喷口推力','Total jet thrust','kN'],['liftForce','主喷口合计','Sum of lift jets','kN'],
    ['targetY','目标高度','Height target','m'],['suction','吸附力','Suction','kN'],
    ['fan','风扇转速比例','Fan speed fraction','%',2],
    ['wing','尾翼展开','Wing','%',1],['wingLoad','尾翼下压力','Wing load','N',1],
    ['wingDrag','尾翼阻力','Wing drag','N',1],
    ...JETS.map((id,i)=>['j'+i,i<4?'主喷 '+WHEELS[i]:i<8?'侧喷 '+WHEELS[i-4]:i===8?'尾部喷口':'前部喷口',id,'kN',3])
  ]),
  group('valveCmd','各喷口指令','Jet commands',
    JETS.map(id=>['cmd_'+id,'指令 '+id,'Command '+id,'kN',3])),
  group('valveEnd','各阀门步末值','Valve end states',
    JETS.map(id=>['valve_'+id,'阀末 '+id,'Valve end '+id,'kN',3])),
  group('resources','能源','Resources',[
    ['pressure','罐压','Tank pressure','bar',2],['flow','平均流量','Mean gas flow','kg/s'],
    ['throughput','累计用气','Gas throughput','kg',3],['gas','车上储气','Onboard gas','kg',3],
    ['temperature','罐温','Tank temperature','K',2],['mass','整车质量','Vehicle mass','kg',2],
    ['energy','剩余电量','Battery','kWh',4],['net','累计净用电','Net discharge','Wh',3],
    ['regen','回收电量','Energy recovered','Wh',3],['heat','摩擦制动热','Friction brake heat','Wh',3],
    ['tireHeat','轮胎滑移热','Slip loss','Wh',3]
  ]),
  group('road','轮端与接触','Chassis & contact',[
    ['contacts','承载车轮','Loaded wheels','',0],['slices','积分片数','Substeps','',0],
    ['impulse','刚性法向冲量','Rigid normal impulse','N·s',2],['bodySlip','车身侧偏','Body sideslip','°'],
    ['frontN','前轴载荷','Front axle load','kN'],['rearN','后轴载荷','Rear axle load','kN'],
    ['abs','ABS 介入轮数','Wheels under ABS','',0],['tcs','TCS 介入轮数','Wheels under TCS','',0]
  ]),
  ...WHEELS.map((name,i)=>group(name,['右前','左前','右后','左后'][i]+'轮 · '+name,['Front right','Front left','Rear right','Rear left'][i]+' · '+name,[
    [name+'N','法向载荷','Normal load','kN',3],[name+'S','滑移率','Slip ratio','%',2],
    [name+'L','悬架长度','Spring length','mm',1],[name+'A','路轮转角','Wheel steer','°',2],
    [name+'W','轮角速度','Wheel speed','rad/s'],[name+'Fx','纵向力','Longitudinal force','kN',3],
    [name+'Fy','侧向力','Lateral force','kN',3],[name+'D','驱动转矩','Drive torque','N·m',1],
    [name+'B','制动转矩','Brake torque','N·m',1]
  ]))
];
export const METRICS=Object.fromEntries(GROUPS.flatMap(g=>g.rows.map(row=>[row.key,row])));
export const HZ=FIXED_HZ;
export const EXPERIMENT_MARKS={
  start:['开始','Start'],brake:['制动','Brake'],air:['离地','Liftoff'],touch:['接地','Touchdown'],
  entry:['进光门','Gate entry'],exit:['出光门','Gate exit'],
  stop:['停稳','Stop'],impact:['刚性接触','Rigid contact'],reset:['复位','Reset'],end:['结束','End']
};
export const f=(v,n=2)=>Number.isFinite(v)?v.toFixed(n):'—';
export function compareClocks(tapes,anchor='start',pins=null){
  const offsets=tapes.map((t,i)=>{
    const s=anchor==='pins'?pins?.[i]:t.events.find(e=>e.kind===anchor)?.step;
    if(!Number.isInteger(s)||s<0||s>t.steps)throw Error('Unavailable alignment event');
    return s;
  });
  const starts=offsets.map(k=>-k),ends=tapes.map((t,i)=>t.steps-offsets[i]);
  return {anchor,offsets,first:Math.min(...starts),last:Math.max(...ends),
    overlap:[Math.max(...starts),Math.min(...ends)]};
}
export const stepAt=(t,clock,i,k)=>{
  const step=clock.offsets[i]+k;
  return Number.isInteger(step)&&step>=0&&step<=t.steps?step:null;
};
export function at(t,key,k){
  if(!t||k==null||k<0||k>t.steps)return null;
  const v=t.c[key]?.[k];return Number.isFinite(v)?v:null;
}
export function difference(key,a,b){
  if(!Number.isFinite(a)||!Number.isFinite(b))return null;
  const diff=b-a;
  // Wrapped instrument angles compare on the shortest arc.
  return ['roll','yaw','pitch'].includes(key)?((diff+540)%360+360)%360-180:diff;
}
export function windowMetrics(tapes,clock,key,lo,hi){
  const tr=tapes.map((t,i)=>{
    let min=Infinity,max=-Infinity,count=0,sum=0,peak=null;
    const begin=Math.max(0,lo+clock.offsets[i]),end=Math.min(t.steps,hi+clock.offsets[i]);
    for(let s=begin;s<=end;s++){
      const v=at(t,key,s);if(v===null)continue;
      count++;sum+=v;
      if(v<min)min=v;
      if(v>max){max=v;peak=s-clock.offsets[i];}
    }
    return {min:count?min:null,max:count?max:null,mean:count?sum/count:null,peak,count};
  });
  let n=0,square=0,maxDelta=0,maxStep=null;
  if(tapes.length===2){
    for(let k=Math.max(lo,clock.overlap[0]);k<=Math.min(hi,clock.overlap[1]);k++){
      const delta=difference(key,at(tapes[0],key,k+clock.offsets[0]),at(tapes[1],key,k+clock.offsets[1]));
      if(delta===null)continue;
      n++;square+=delta*delta;
      if(maxStep===null||Math.abs(delta)>maxDelta){maxDelta=Math.abs(delta);maxStep=k;}
    }
  }
  return {tr,n,rms:n?Math.sqrt(square/n):null,maxStep,maxDelta:n?maxDelta:null};
}
export function alignmentCSV(tapes,clock,keys,lo,hi){
  if(keys.some(key=>!Object.hasOwn(METRICS,key)))throw RangeError('Unknown trace');
  if(!Number.isInteger(lo)||!Number.isInteger(hi)||lo<clock.first||hi>clock.last||hi<lo)throw RangeError('Invalid export window');
  const labels=tapes.map((_,i)=>i?'B':'A');
  const name=key=>/^j\d+$/.test(key)?'delivered_'+JETS[+key.slice(1)]:key;
  const lines=[['alignedStep','alignedSeconds',...labels.map(id=>id+'_step'),
    ...keys.flatMap(key=>[...labels,...(labels.length===2?['B-A']:[])].map(id=>id+'_'+name(key)+(METRICS[key].unit?' ['+METRICS[key].unit+']':'')))].join(',')];
  for(let k=lo;k<=hi;k++){
    const steps=tapes.map((t,i)=>stepAt(t,clock,i,k));
    const row=[k,k/HZ,...steps];
    for(const key of keys){
      const vs=tapes.map((t,i)=>at(t,key,steps[i]));
      row.push(...vs);
      if(vs.length===2)row.push(difference(key,...vs));
    }
    lines.push(row.join(','));
  }
  return lines.join('\r\n')+'\r\n';
}

// The reviewer never moves a physical body. Rebuild only the mechanical
// interface consumed by the display car, using the pose selected on the clock.
export function vehicleFrame(tape,k){
  if(k==null||k<0||k>tape.steps)return null;
  const {c,seals,firstSeal}=tape,n=firstSeal.length;
  const spec=tape.rigs.findLast(x=>x.step<=k);
  return {
    position:{x:c.x[k],y:c.y[k],z:c.z[k]},
    quaternion:{x:c.qx[k],y:c.qy[k],z:c.qz[k],w:c.qw[k]},
    wing:{deployment:c.wing[k]/100},speedKmh:c.speed[k],forwardSpeedKmh:c.forward[k],
    steeringCentreDeg:c.rack[k],electricalSupply:{fanSpinFraction:c.fan[k]/100},
    contactCount:c.contacts[k],energyKWh:c.energy[k],pressureBar:c.pressure[k],heightWorld:c.y[k],
    altitude:c.agl[k],altitudeHit:Number.isFinite(c.agl[k]),mode:['drive','hover','manual'][c.mode[k]],
    velocity:{x:c.vx[k],y:c.vy[k],z:c.vz[k]},verticalSpeed:c.vy[k],
    driverInput:{brake:c.brakeLight[k],steer:(c.steer[k]||0)/100},
    mounts:spec.mounts,sealLipExtensions:seals?seals.subarray(k*n,(k+1)*n):firstSeal,
    wheelStates:WHEELS.map(id=>({id,steer:c[id+'A'][k]*Math.PI/180,rotation:c[id+'R'][k],
      suspensionLength:c[id+'L'][k]/1000,contact:c[id+'N'][k]>0})),
    nozzles:spec.jets.map(j=>({...j,force:c['j'+JETS.indexOf(j.id)][k]*1000}))
  };
}
export function traceBounds(tapes){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const {c,steps} of tapes){
    for(let i=0;i<3;i++){
      const data=c[['x','y','z'][i]];
      for(let k=0;k<=steps;k++){min[i]=Math.min(min[i],data[k]);max[i]=Math.max(max[i],data[k]);}
    }
  }
  return {min,max,center:min.map((m,i)=>(m+max[i])/2),size:min.map((m,i)=>max[i]-m+5)};
}
export const HUES=['#ff965d','#65e8de'];
