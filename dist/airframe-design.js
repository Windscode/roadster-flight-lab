import {AUXILIARY_POWER_W} from './energy-model.js';
import {AIR_MODELS} from './tank-state.js';

const immutable=value=>{
  for(const child of Object.values(value))if(child&&typeof child==='object')immutable(child);
  return Object.freeze(value);
};
export const AIRFRAME_LIMITS=immutable({
  maxNozzles:16,maxPayloads:6,extent:{x:3,y:1.5,z:3},
  minPayloadKg:5,maxPayloadKg:500,minPressureBar:100,maxPressureBar:600,
  gasModels:[...AIR_MODELS]
});
export const AIRFRAME_PARTS=immutable({
  core:{massKg:720,size:{x:1.6,y:.85,z:2.2}},
  tank:{litres:600,size:{x:1,y:.6,z:1}},
  payload:{densityKgM3:1600},
  lift:{massKg:16,lengthM:.32,radiusM:.135,thrustN:6500},
  trim:{massKg:8,lengthM:.22,radiusM:.095,thrustN:2400},
  batteryWh:100,auxiliaryW:AUXILIARY_POWER_W
});

const V=(x,y,z)=>({x,y,z});
const schema='roadster-airframe-1';
const assert=(yes,label)=>{if(!yes)throw RangeError('Invalid airframe '+label);};
const within=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
function fields(object,keys){
  assert(object&&typeof object==='object'&&!Array.isArray(object)&&
    Object.keys(object).length===keys.length&&keys.every(k=>Object.hasOwn(object,k)),keys.join('/'));
}
export function validateAirframe(design){
  fields(design,['schema','initialPressureBar','gasModel','payloads','nozzles']);
  const {initialPressureBar,gasModel,payloads,nozzles}=design,L=AIRFRAME_LIMITS;
  assert(design.schema===schema,'schema');
  assert(within(initialPressureBar,L.minPressureBar,L.maxPressureBar),'initialPressureBar');
  assert(L.gasModels.includes(gasModel),'gasModel');
  assert(Array.isArray(payloads)&&payloads.length<=L.maxPayloads,'payloads');
  assert(Array.isArray(nozzles)&&nozzles.length<=L.maxNozzles,'nozzles');
  const ids=new Set(['core','__proto__','constructor','prototype']);
  function mount(part,extra){
    fields(part,['id','position',...extra]);
    const {id,position}=part;
    assert(typeof id==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(id)&&!ids.has(id),'part ID');
    ids.add(id);
    fields(position,['x','y','z']);
    const {x,y,z}=position;
    for(const axis of ['x','y','z'])assert(within(position[axis],-L.extent[axis],L.extent[axis]),id+' '+axis);
    return {id,position:V(x,y,z)};
  }
  return {schema,initialPressureBar,gasModel,
    payloads:Array.from(payloads,part=>{
      const item=mount(part,['massKg']);
      assert(within(part.massKg,L.minPayloadKg,L.maxPayloadKg),item.id+' mass');
      return {...item,massKg:part.massKg};
    }),
    nozzles:Array.from(nozzles,part=>{
      const item=mount(part,['kind','direction']);
      assert(part.kind==='lift'||part.kind==='trim',item.id+' kind');
      fields(part.direction,['x','y','z']);
      const {x,y,z}=part.direction;
      const length=Math.hypot(x,y,z);
      assert([x,y,z,length].every(Number.isFinite)&&length>1e-10,item.id+' direction');
      const n=Math.abs(length-1)<1e-15?1:length;
      return {...item,kind:part.kind,direction:V(x/n,y/n,z/n)};
    })
  };
}

// A running trial owns its validated geometry. UI edits use a fresh copy.
export const installedDesign=source=>immutable(validateAirframe(source));

export function airframePreset(id='balanced'){
  assert(['balanced','offset','overload','hex'].includes(id),'preset');
  const payloads=id==='offset'?[V(1.55,.42,.76),V(1.75,-.25,-.54)]:
    id==='overload'?[V(2.8,.5,.65),V(2.8,.5,-.65)]:[V(-1.55,0,0),V(1.55,0,0)];
  const nozzles=[],corners=[['FR',-1,1],['FL',1,1],['RR',-1,-1],['RL',1,-1]];
  const add=(id,kind,position,direction)=>nozzles.push({id,kind,position,direction});
  if(id==='hex'){
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      add('lift-'+(i+1),'lift',V(1.65*Math.cos(a),-.5,1.65*Math.sin(a)),V(0,1,0));
    }
  }else{
    for(const [label,x,z] of corners)add('lift-'+label,'lift',V(1.05*x,-.5,1.3*z),V(0,1,0));
  }
  for(const [label,x,z] of corners)add('trim-'+label,'trim',V(1.05*x,.05,1.3*z),V(-x,0,0));
  add('trim-front','trim',V(0,.05,1.55),V(0,0,-1));
  add('trim-rear','trim',V(0,.05,-1.55),V(0,0,1));
  return validateAirframe({schema,initialPressureBar:350,gasModel:'adiabatic',nozzles,
    payloads:payloads.map((position,i)=>({id:'load-'+(i+1),position,massKg:260}))});
}
