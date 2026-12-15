export const STRIP=Object.freeze({
  version:1,startZ:-28,entryM:71,exitM:89,minM:1.5,maxM:3.5,widthM:5,
  finishM:180,radiusM:7,preciseM:1.5,maxNormalMps:1.4,
  settleS:.5,stopMps:.1,timeoutS:32,launchM:2.8,energyWh:320
});
export const JUMP_CONDITIONS=Object.freeze({
  dry:{surface:'dry',weatherPreset:'clear-day',takeoff:41,land:83},
  wet:{surface:'wet',weatherPreset:'wet-night',takeoff:51,land:81}
});
const clamp=x=>Math.min(1,Math.max(0,Number(x)||0));
const at=p=>p.z-STRIP.startZ;
export const position=t=>at(t.position);

// The estimator is deliberately available independently of any pilot. Static
// friction and level ground, no drag or response lag. Not used by the solver.
export function stopPrediction(t,gravity){
  const mu=t.roadSurface.preset==='wet'?t.roadSurface.wetMu:t.roadSurface.dryMu;
  const v=Math.max(0,t.velocity.z);
  return position(t)+v*v/(2*mu*gravity);
}

// Sub-tick crossing. Check the *whole* piecewise linear segment overlapping
// the light corridor. A short dip between the two gates is a miss as well.
export function measureStrip(a,b,step){
  const start=at(a),end=at(b),{entryM,exitM,minM,maxM,widthM}=STRIP;
  if(Math.max(start,end)<entryM||Math.min(start,end)>exitM)return null;
  const span=end-start,point=u=>({step:step-1+u,distanceM:start+span*u,
    y:a.y+(b.y-a.y)*u,x:a.x+(b.x-a.x)*u});
  const t1=span?(entryM-start)/span:0,t2=span?(exitM-start)/span:1;
  const from=point(clamp(Math.min(t1,t2))),to=point(clamp(Math.max(t1,t2)));
  const min=Math.min(from.y,to.y),max=Math.max(from.y,to.y);
  const lateral=Math.max(Math.abs(from.x),Math.abs(to.x));
  return {entry:start<entryM&&end>=entryM?from:null,exit:start<exitM&&end>=exitM?to:null,
    min,max,lateral,reason:min<minM?'low':max>maxM?'high':lateral>widthM/2?'outside':null};
}
