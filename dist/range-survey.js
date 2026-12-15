import {RANGE} from './range-program.js';
import {AIRFRAME_LIMITS,AIRFRAME_PARTS} from './airframe-design.js';
import {Quaternion,Vec3} from './vendor/cannon-es.js';

// The active site is flat. Expand the entire O volume by the radius of
// the largest allowed part, so even a fully tilted assembly stays clear
// of physical landmarks. Test map collision boxes, not visual clutter.
export function surveyDeck(geometry){
  const L=AIRFRAME_LIMITS;
  const radius=Math.hypot(L.extent.x,L.extent.y,L.extent.z)+
    .5*Math.sqrt(3)*Math.cbrt(L.maxPayloadKg/AIRFRAME_PARTS.payload.densityKgM3);
  const min=[-RANGE.x-radius,0,RANGE.originZ+RANGE.zMin-radius];
  const max=[RANGE.x+radius,RANGE.top+radius,RANGE.originZ+RANGE.zMax+radius];
  const conflicts=[];
  let deck=false;
  for(const item of geometry){
    const h=item.size.map(v=>v*.5);
    const q=new Quaternion(...item.quaternion);
    const spans=[new Vec3(h[0],0,0),new Vec3(0,h[1],0),new Vec3(0,0,h[2])].map(v=>q.vmult(v));
    const d=['x','y','z'].map(k=>spans.reduce((sum,v)=>sum+Math.abs(v[k]),0));
    const u=item.position.map((v,k)=>v+d[k]);
    const l=item.position.map((v,k)=>v-d[k]);
    if(item.id==='ground'&&item.type==='box'&&q.x===0&&q.y===0&&q.z===0&&u[1]===0&&
       [0,2].every(i=>l[i]<=min[i]&&u[i]>=max[i]))deck=true;
    if(max.every((v,i)=>l[i]<v&&u[i]>min[i]))conflicts.push(item.id);
  }
  return {deck,min,max,radius,conflicts,clear:deck&&conflicts.length===0};
}
