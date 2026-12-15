// A simultaneous climb, translation and flare for short, same-deck hops.
// Inputs are reference states for the G controller. Contact timing,
// pressure, travel, tilt, braking and velocity are always solver outputs.
import {distance} from './airspace.js';

const unit=t=>Math.min(1,Math.max(0,t));
const quintic=t=>t*t*t*(10+t*(-15+6*t));
const quinticSpeed=t=>30*t*t*(1-t)*(1-t);
const quinticAcceleration=t=>60*t*(1-t)*(1-2*t);
const maxSecond=10/Math.sqrt(3);

export function arcSample(arc,t){
  const {a,b,lead,duration:T,liftM:H,descentMps}=arc;
  const u=unit(t/T),V=T-lead,w=unit((t-lead)/V);
  const s=quintic(w),v=quinticSpeed(w)/V,q=quinticAcceleration(w)/(V*V);
  const j=t>lead&&t<T?60*(1-6*w+6*w*w)/V**3:0;
  const dx=b.x-a.x,dz=b.z-a.z,dy=b.y-a.y,D=descentMps*T,U=u*(1-u);
  const y=a.y+dy*quintic(u)+16*H*U*U+D*u*U;
  const vy=(dy*quinticSpeed(u)+32*H*U*(1-2*u)+D*(2*u-3*u*u))/T;
  // If wheel load has not arrived at the endpoint, keep requesting a
  // gentle descent, with no forward movement or extra climb acceleration.
  const ay=t>=T?0:(dy*quinticAcceleration(u)+32*H*(1-6*U)+D*(2-6*u))/(T*T);
  return {position:{x:a.x+s*dx,y,z:a.z+s*dz},velocity:{x:v*dx,y:vy,z:v*dz},
    acceleration:{x:q*dx,y:ay,z:q*dz},horizontalJerk:{x:j*dx,z:j*dz}};
}
export function shortArc(world,start,goal,initial,radius,settings){
  const d=distance(start.ground,goal.ground);
  if(d>24.00001||start.support!==goal.support||Math.abs(start.ground.y-goal.ground.y)>1e-6)
    throw RangeError('short-deck');
  const lead=.25,descentMps=.60,liftM=1.6;
  // For the rest-to-rest horizontal polynomial the peak derivative is
  // 15/8, and max |d²s/du²| is 10/sqrt(3). Speed is the horizontal limit.
  const duration=Math.max(3.8,lead+1.875*d/settings.speedMps,lead+Math.sqrt(d*maxSecond/4.1));
  const a={...initial},b={...goal.ground,y:goal.ground.y+.59};
  const arc={a,b,lead,duration,liftM,descentMps};
  // For any twice differentiable vector path the error to the chord on
  // [t,t+h] is bounded by h² max |p''| / 8. The horizontal mapping stays
  // C² at the end of the launch delay. Inflate every chord by this bound.
  const maxA=Math.hypot(d*maxSecond/(duration-lead)**2,
    (Math.abs(b.y-a.y)*maxSecond+32*liftM+4*duration*descentMps)/duration**2);
  const n=Math.ceil(duration/.10),step=duration/n,curveErrorM=maxA*step**2/8;
  let routeM=0,peakM=-Infinity;
  const points=[],segments=[];
  for(let i=0;i<=n;i++){
    const p=arcSample(arc,i*step).position;
    peakM=Math.max(peakM,p.y);
    if(i){
      const from=points.at(-1),length=distance(from,p);
      const dir={x:(p.x-from.x)/length,y:(p.y-from.y)/length,z:(p.z-from.z)/length};
      if(world.hit(from,p,radius+curveErrorM,{floor:start.ground.y}))throw RangeError('short-blocked');
      segments.push({a:from,b:p,dir,length,prefixM:routeM,prefixS:(i-1)*step,duration:step});
      routeM+=length;
    }
    points.push(p);
  }
  if(peakM+curveErrorM>settings.ceilingM-.4)throw RangeError('ceiling');
  return {arc,points,segments,curveErrorM,distanceM:routeM,durationS:duration,peakM,
    staticBoxes:world.boxes.length,directObstruction:null,visited:0,radiusM:radius};
}
