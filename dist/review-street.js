import {HZ} from './review-tape.js';

// Visual samples only. A ten-minute run can contain 1.3 million wheel sets.
// Use 14 bytes per car per tick for the moving parts in addition to the pose.
// First two shorts are cyclic angles. Four are ride offsets (0.01 mm units).
// The last packs a 12-bit brake command and two signal bits.
const signals=[null,'left','right','hazard'];
const rad=Math.PI/32768;
const turn=a=>Math.round(a/rad);
export function packFleet(tape,others,k){
  tape.c.hasTraffic[k]=others?.length?1:0;
  if(!others?.length)return;
  if(!tape.traffic){
    const size=7*(tape.steps+1)*others.length;
    tape.traffic={models:others.map(car=>car.kind),ids:others.map(car=>car.id),
      track:new Float32Array(size),parts:new Int16Array(size)};
  }
  const {models,ids,track,parts}=tape.traffic;
  if(others.length!==models.length)throw Error('Traffic count changed during playback');
  let j=7*k*others.length;
  for(const [i,car] of others.entries()){
    if(car.id!==ids[i]||car.kind!==models[i])throw Error('Traffic identity changed during playback');
    const {position:p,quaternion:q,steer,wheelAngle,suspension,brake,signal}=car;
    parts[j]=turn(steer);parts[j+1]=turn(wheelAngle);
    for(let w=0;w<4;w++)parts[j+2+w]=Math.round(1e5*suspension[w]);
    parts[j+6]=Math.max(0,signals.indexOf(signal))<<12|Math.round(4095*Math.max(0,Math.min(brake,1)));
    track[j++]=p.x;track[j++]=p.y;track[j++]=p.z;
    track[j++]=q.x;track[j++]=q.y;track[j++]=q.z;track[j++]=q.w;
  }
}

export function trafficFrame(tape,k){
  if(k==null||!tape.traffic||!tape.c.hasTraffic[k])return null;
  const {models,ids,track,parts}=tape.traffic;
  return models.map((kind,i)=>{
    const j=7*(k*models.length+i),command=parts[j+6];
    return {id:ids[i],kind,position:{x:track[j],y:track[j+1],z:track[j+2]},
      quaternion:{x:track[j+3],y:track[j+4],z:track[j+5],w:track[j+6]},
      steer:parts[j]*rad,wheelAngle:parts[j+1]*rad,
      suspension:[2,3,4,5].map(offset=>parts[j+offset]*1e-5),
      signal:signals[command>>12],brake:(command&4095)/4095};
  });
}

// Store piecewise simulation clocks, independent of playback direction and
// screen refresh. Re-index the fan once per second rather than storing yet
// another vector. A reset starts a new clock and visible fan phase.
export function streetSample(tape,k,t){
  const sample=tape.sceneCues.at(-1),surface=t.roadSurface.preset;
  if(!sample||tape.breaks[k]||sample.surface!==surface){
    tape.sceneCues.push({k,surface,time:t.simTime});
  }
  if(k%HZ===0)tape.fanKeys.push(fanRotation(tape,k));
}
export function fanRotation(tape,k){
  const chunk=Math.min(tape.fanKeys.length-1,Math.floor(k/HZ));
  let angle=tape.fanKeys[chunk]??0;
  for(let j=Math.max(1,chunk*HZ+1);j<=k;j++){
    if(tape.breaks[j])angle=0;
    angle+=36/HZ*tape.c.fan[j]/100;
  }
  return angle;
}
export function streetFrame(tape,k){
  const sample=tape.sceneCues.findLast(x=>x.k<=k);
  const time=sample.time+(k-sample.k)/HZ;
  return {time,surface:sample.surface,traffic:trafficFrame(tape,k),fan:fanRotation(tape,k)};
}
