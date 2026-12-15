import {AIR_GATES} from './air-gates.js';

// Offsets along the flight axis from each lot centre, then deck Y.
// G07 links a surface street to the actual elevated road. The eastern
// courts share the 8 m terrace. All legs are re-surveyed at dispatch.
const ends=[
  [50,50,0,0],[50,50,0,0],[50,37,0,0],[42,40,8,8],[40,45,8,8],[44,45,8,8],
  [50,50,0,14],[37,50,0,0],[50,50,0,0],[56,50,0,0],[50,50,0,0]
];
const courses=[];
for(const gate of AIR_GATES){
  const [a,b,low,high]=ends[gate.index];
  const pad=(d,y)=>Object.freeze({x:gate.x,y,z:gate.z,[gate.normal]:gate[gate.normal]+d});
  const pads=[pad(-a,low),pad(b,high)];
  for(const sign of [1,-1]){
    const from=pads[sign>0?0:1],to=pads[sign>0?1:0];
    const yaw=Math.atan2(to.x-from.x,to.z-from.z);
    const id='tower-'+gate.code+(sign>0?'-out':'-back');
    courses.push(Object.freeze({gate,sign,id,from,to,yaw,runM:a+b}));
  }
}
export const TOWER_COURSES=Object.freeze(courses);
export const TOWER_STARTS=Object.freeze(Object.fromEntries(courses.map(({from,yaw,id,gate})=>[
  id,{label:gate.zh+' · '+gate.code,position:[from.x,from.y+.62,from.z],rotation:[0,yaw,0],mode:'drive'}
])));
export function towerCourse(code='G04',sign=1){
  const q=TOWER_COURSES.find(c=>c.gate.code===code&&c.sign===sign);
  if(!q)throw RangeError('tower-course');
  return q;
}
