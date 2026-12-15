// Screening geometry in Roadster body metres (+X left, +Y up, +Z forward).
// This is a volume comparison, never an installation or structural check.
// A pair of nested cuboids per zone brackets two assumptions about trim and
// frame intrusion. Even the smaller one is gross volume, not a fit guarantee.
import {MOUNT_DEFAULTS, MOUNT_FIELDS, liftAxis} from './assembly.js';

const box=(lo,hi)=>({lo,hi});
const axial=(halfWidth,y0,y1,z0,z1)=>box([-halfWidth,y0,z0],[halfWidth,y1,z1]);
const bays=[
  // Separate the two axles along z and stay inside the inner wheel tubs
  // (|x|=.542 m). Leave the entire battery tray and driver cell untouched.
  ['nose',   axial(.34,-.19,.05, 1.67, 1.95),axial(.53,-.26,.08, 1.64, 1.97)],
  ['cowl',   axial(.35,-.18,.126,1.045,1.185),axial(.53,-.26,.144,1.02,1.21)],
  ['cabin',  box([-.59,-.106,-.74],[-.136,.16,.32]),box([-.64,-.118,-.79],[-.10,.206,.38])],
  ['bulkhead',axial(.36,-.21,.1,-1.18,-1.02),axial(.53,-.26,.125,-1.205,-.985)],
  ['tail',   axial(.345,-.16,.17,-1.936,-1.696),axial(.53,-.26,.234,-1.963,-1.653)]
];

const volume=({lo,hi})=>1000*(hi[0]-lo[0])*(hi[1]-lo[1])*(hi[2]-lo[2]);
const total=blocks=>blocks.reduce((litres,b)=>litres+volume(b),0);
const includes=({lo,hi},p)=>lo.every((v,i)=>v<=p[i]&&p[i]<=hi[i]);
const copy=({lo,hi})=>box([...lo],[...hi]);

// Partition the difference into disjoint slabs. The drawing and the litre
// calculation consume exactly the same pieces, including movable lift units.
function subtract(a,b){
  const lower=a.lo.map((v,i)=>Math.max(v,b.lo[i])),upper=a.hi.map((v,i)=>Math.min(v,b.hi[i]));
  if(lower.some((v,i)=>v>=upper[i]))return [a];
  const result=[],core=copy(a);
  for(let i=0;i<3;i++){
    if(core.lo[i]<lower[i]){
      const part=copy(core);part.hi[i]=lower[i];result.push(part);core.lo[i]=lower[i];
    }
    if(core.hi[i]>upper[i]){
      const part=copy(core);part.lo[i]=upper[i];result.push(part);core.hi[i]=upper[i];
    }
  }
  return result;
}

// Use buildDesign(...).params. The external bench replenishes gas and keeps
// the initial onboard inventory in the solver. Only the offboard source is
// excluded here. Cabin variants are a workshop-only what-if.
export function packagingEnvelope(params,{twoSeat=false}={}){
  const {tankLitres,supplyMode='finite'}=params;
  if(!Number.isFinite(tankLitres)||tankLitres<0)throw RangeError('Invalid volume');
  if(!['finite','bench'].includes(supplyMode))throw RangeError('Invalid gas source');
  const mounts={...MOUNT_DEFAULTS,...params};
  for(const [key,{min,max}] of Object.entries(MOUNT_FIELDS)){
    const value=mounts[key];
    if(!Number.isFinite(value)||value<min||value>max)throw RangeError('Invalid mount '+key);
  }
  const lift=[],payload=[],axis=liftAxis(mounts);
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const x=mounts.liftArmX*sx,z=mounts.liftArmZ*sz;
    // Exact axis-aligned bounds of a cylinder of radius 84 mm extending
    // from -5 to +122 mm along the thrust axis relative to the outlet.
    const dir=[sx*axis.x,axis.y,sz*axis.z];
    const centre=[x,-.32,z].map((v,i)=>v+.0585*dir[i]);
    const half=dir.map(u=>.0635*Math.abs(u)+.084*Math.sqrt(Math.max(0,1-u*u)));
    lift.push(box(centre.map((v,i)=>v-half[i]),centre.map((v,i)=>v+half[i])));
    if(mounts.payloadKg>0){
      const p=[sx*mounts.payloadArmX,0,sz*mounts.payloadArmZ];
      // Payloads are points in the solver. Their volume cannot be inferred
      // from mass. Flag suspicious locations without inventing a density.
      const [px,,pz]=p;
      let zone=null;
      if(Math.abs(px)>=.542&&Math.abs(Math.abs(pz)-1.42)<=.41)zone='wheel';
      else if((px>=.07||twoSeat&&px<=-.07)&&Math.abs(px)<=.64&&pz>=-.79&&pz<=.71)zone='seat';
      else if(Math.abs(Math.abs(pz)-1.42)<=.21)zone='axle';
      else if(bays.some(([, ,outer])=>includes(outer,p)))zone='bay';
      payload.push({point:p,kg:mounts.payloadKg/4,zone});
    }
  }
  const free=block=>lift.reduce((list,jet)=>list.flatMap(part=>subtract(part,jet)),[copy(block)]);
  const spaces=bays.filter(([key])=>!twoSeat||key!=='cabin').map(([id,tight,loose])=>{
    const inner=free(tight),outer=free(loose);
    return {id,inner,outer,minLitres:total(inner),maxLitres:total(outer)};
  });
  const sum=key=>spaces.reduce((n,b)=>n+b[key],0);
  const minLitres=sum('minLitres'),maxLitres=sum('maxLitres');
  const excessLitres=Math.max(0,tankLitres-maxLitres);
  return {
    version:1,tankLitres,supplyMode,twoSeat,minLitres,maxLitres,excessLitres,
    fillRatio:tankLitres/maxLitres,
    status:excessLitres>0?'exceeds':tankLitres>minLitres?'uncertain':'within',
    bays:spaces,lift,payload
  };
}
