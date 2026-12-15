import {CITY_BUILDINGS,buildingMassing} from './city-data.js';
import {architectureFamily} from './skyline.js';

// The rectangular aperture is measured between the two actual walls,
// podium and lintel. The normal follows local forward (+Z or +X).
const register=[
  ['block--2-0','星环','Halo',0x42d9ff],
  ['block--2-3','流云','Cirrus',0x6df9cf],
  ['block--2-5','北灯','Northlight',0xfbb44b],
  ['terrace-435-200','镜庭','Mirage',0x53fff0],
  ['terrace-365-280','日晷','Sundial',0xffb24d],
  ['terrace-435-365','白塔','Ivory',0x77baff],
  ['block-1--1','凌空','Switchback',0xff6852],
  ['block-1--6','潮线','Tide',0xff8866],
  ['block-3--6','东岬','Headland',0x75bbff],
  ['block--6--2','岚门','Stratus',0xff7d51],
  ['block--5-4','松湾','Pine Bay',0x83ffd4]
];

function measure([owner,zh,en,tint],index){
  const b=CITY_BUILDINGS.find(p=>p.id===owner);
  const family=architectureFamily(b);
  if(!['gate','pier'].includes(family))throw Error('Unknown arch '+owner);
  const [,,L,R,cap]=buildingMassing(b);
  const zFlight=family==='gate',axis=zFlight?'x':'z',width=zFlight?'w':'d';
  const left=L[axis]+L[width]*.5,right=R[axis]-R[width]*.5,offset=(left+right)*.5;
  const code='G'+String(index+1).padStart(2,'0');
  const bottom=b.baseY+L.bottom,top=b.baseY+cap.bottom;
  const span=zFlight?b.d:b.w;
  return Object.freeze({owner,zh,en,tint,code,index,
    x:b.x+(zFlight?offset:0),z:b.z+(zFlight?0:offset),y:(bottom+top)*.5,
    bottom,top,width:right-left,length:span,normal:zFlight?'z':'x'});
}
export const AIR_GATES=Object.freeze(register.map(measure));
export const archFor=owner=>AIR_GATES.find(gate=>gate.owner===owner);
