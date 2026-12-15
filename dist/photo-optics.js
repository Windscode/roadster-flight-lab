import {resolveCameraObstruction} from './chase-camera.js';
import {RENDER_PROFILES} from './render-profiles.js';

// Use a 36 mm long edge. Keep lens, sensor shift and roll independent of
// screen dimensions, DPR and the adaptive resolution of the driving view.
export const FILM = Object.freeze({
  '16:9':[16,9], '3:2':[3,2], '1:1':[1,1], '4:5':[4,5], '9:16':[9,16], '21:9':[21,9],
});
export function negative(format='16:9',quality='balanced'){
  const [w,h]=Object.hasOwn(FILM,format)?FILM[format]:FILM['16:9'];
  const limit=(RENDER_PROFILES[quality]??RENDER_PROFILES.balanced).maxPixels;
  // Whole multiples preserve the exact frame, even at 21:9.
  const preferred=quality==='ultra'?2560:quality==='high'?2048:1600;
  const k=Math.floor(Math.min(preferred/Math.max(w,h),Math.sqrt(limit/(w*h))));
  return {width:w*k,height:h*k,aspect:w/h};
}

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const rad=Math.PI/180;
const presets=Object.freeze({
  // yaw from the nose, elevation, range (m), lens (mm), shift Y, roll
  front:[42,7,7.9,40,-.055,0],
  tail:[-142,6,8.1,40,-.045,0],
  profile:[-90,2,10.5,56,-.02,0],
  low:[-29,-2.5,6.35,30,-.115,0],
  aerial:[155,64,16,42,0,0],
  street:[30,3,13,33,-.19,-4],
});
export const PHOTO_SHOTS=Object.freeze(Object.keys(presets));
export function lensFor(shot='front',aspect=16/9){
  const [yaw,pitch,range,lens,y,roll]=Object.hasOwn(presets,shot)?presets[shot]:presets.front;
  return {yaw,pitch,distance:range/Math.min(1,aspect),lens,x:0,y,roll,ev:0};
}
export function frameLens(model,from,to){
  return {...model,distance:clamp(model.distance*Math.min(1,from)/Math.min(1,to),2.9,85)};
}
export function photoOrbit(model,deltaYaw,deltaPitch,zoom=1){
  const yaw=((model.yaw+deltaYaw+180)%360+360)%360-180;
  return {...model,yaw,pitch:clamp(model.pitch+deltaPitch,-88,88),distance:clamp(model.distance*zoom,2.9,85)};
}

export function photoPose({position,headingDeg,model,aspect,near=.07,geometryNear}){
  const yaw=(headingDeg+model.yaw)*rad,angle=model.pitch*rad,horizontal=model.distance*Math.cos(angle);
  const target={x:position.x,y:position.y+.025,z:position.z};
  const desired={x:target.x+Math.sin(yaw)*horizontal,y:target.y+Math.sin(angle)*model.distance,z:target.z+Math.cos(yaw)*horizontal};
  const fov=2*Math.atan(18/(model.lens*Math.max(1,aspect)))/rad;
  // Account for both principal point offsets in the near-plane sweep.
  const spread=Math.max(Math.abs(model.x),Math.abs(model.y));
  const hit=resolveCameraObstruction({target,desired,geometryNear,near,
    fov:2*Math.atan(Math.tan(fov*rad*.5)*(1+2*spread))/rad,aspect});
  return {target,position:hit.position,distanceM:hit.distanceM,obstructed:hit.obstructed,fov,roll:model.roll*rad};
}
