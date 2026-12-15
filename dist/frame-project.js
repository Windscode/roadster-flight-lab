import {AIRFRAME_LIMITS as limits,airframePreset} from './airframe-lab.js';
import {sensorDefaults} from './frame-sensing.js';
import {FRAME_HZ,copyProgram,validateRecipe,defaultProgram,nominalValves} from './frame-protocol.js';

export const partById=(d,id)=>[...d.nozzles,...d.payloads].find(n=>n.id===id)??null;
export function indicatedAngles(axis,remember=0){
  const h=Math.hypot(axis.x,axis.z),deg=180/Math.PI;
  return {elevation:deg*Math.atan2(axis.y,h),azimuth:h<1e-9?remember:deg*Math.atan2(axis.x,axis.z)};
}
export function directionFromAngles(elevation,azimuth){
  const u=elevation*Math.PI/180,v=azimuth*Math.PI/180;
  const clean=x=>Math.abs(x)<1e-14?0:x;
  return {x:clean(Math.cos(u)*Math.sin(v)),y:clean(Math.sin(u)),z:clean(Math.cos(u)*Math.cos(v))};
}

export function presetFor(design){
  const json=JSON.stringify(design);
  return ['balanced','offset','overload','hex'].find(name=>JSON.stringify(airframePreset(name))===json)??'custom';
}
function sensorField(p,key,value){
  if(key==='sense-source'){
    if(value==='off')delete p.sensors;
    else p.sensors={...(p.sensors??sensorDefaults()),source:value};
    return;
  }
  const s=p.sensors;
  if(key==='sense-mount')s.mountId=value;
  else if(key==='sense-noise')s.noise=value;
  else if(key==='sense-arm')s.armMode=value;
  else if(key==='sense-delay')s.delaySteps=Number(value);
  else if(key==='sense-seed')s.seed=value;
  else if(key==='sense-response')s.responseMs=Number(value);
  else if(key==='sense-gap')s.blackout=value==='off'?null:
    {startStep:Math.min(FRAME_HZ,Math.round(p.durationS*FRAME_HZ/3)),durationSteps:FRAME_HZ};
  else if(key==='sense-start')s.blackout.startStep=Math.round(value*FRAME_HZ);
  else if(key==='sense-length')s.blackout.durationSteps=Math.max(1,Math.round(value*FRAME_HZ));
  else throw Error('Unknown sensor field');
}

const normalized=value=>({
  ...validateRecipe(value),
  id:partById(value.design,value.id)?value.id:'core',
  azimuth:Number.isFinite(value.azimuth)?value.azimuth:0
});
export class FrameProject{
  constructor(recipe){
    this.current=normalized(recipe??{design:airframePreset(),program:defaultProgram()});
    this.origin=null;this.undoStack=[];this.redoStack=[];
  }
  get part(){return partById(this.current.design,this.current.id);}
  select(id){
    this.current.id=partById(this.current.design,id)?id:'core';
    this.current.azimuth=this.part?.kind?indicatedAngles(this.part.direction).azimuth:0;
  }
  begin(){this.origin??=structuredClone(this.current);}
  update(mutate){
    const next=structuredClone(this.current);
    mutate(next,partById(next.design,next.id));
    this.current=normalized(next);
  }
  end(rollback=false){
    if(!this.origin)return false;
    const old=this.origin;this.origin=null;
    if(rollback){this.current=old;return false;}
    if(JSON.stringify(old)===JSON.stringify(this.current))return false;
    this.undoStack.push(old);
    if(this.undoStack.length>64)this.undoStack.shift();
    this.redoStack.length=0;
    return true;
  }
  perform(change){
    this.begin();
    try{this.update(change);return this.end();}
    catch(error){this.end(true);throw error;}
  }
  replace(recipe){
    this.perform(state=>Object.assign(state,validateRecipe(recipe),{id:'core',azimuth:0}));
  }
  preset(name){
    const design=airframePreset(name);
    this.replace({design,program:copyProgram(this.current.program,design)});
  }
  undo(redo=false){
    this.end();
    const [source,target]=redo?[this.redoStack,this.undoStack]:[this.undoStack,this.redoStack];
    if(!source.length)return false;
    target.push(this.current);
    this.current=source.pop();
    return true;
  }
  add(kind,mirror=null){
    this.perform(({design:d},selected)=>{
      const lift=kind==='lift',cargo=kind==='payload';
      const items=cargo?d.payloads:d.nozzles;
      if(items.length>=(cargo?limits.maxPayloads:limits.maxNozzles))throw RangeError('capacity');
      let i=1;
      const prefix='add-'+(cargo?'load-':kind+'-');
      while(partById(d,prefix+i))i++;
      const id=prefix+i;
      let component;
      if(mirror&&selected){
        component=structuredClone(selected);component.id=id;
        component.position[mirror]*=-1;
        if(component.direction)component.direction[mirror]*=-1;
      }else{
        const z=lift?1.85:cargo?1.65:-1.95;
        let x=0;
        for(const candidate of [0,.8,-.8,1.6,-1.6,2.4,-2.4]){
          if(!items.some(o=>Math.hypot(o.position.x-candidate,o.position.z-z)<.48)){x=candidate;break;}
        }
        component={id,position:{x,y:lift?-.45:.1,z}};
        if(cargo)component.massKg=100;
        else Object.assign(component,{kind,direction:lift?{x:0,y:1,z:0}:{x:0,y:0,z:1}});
      }
      items.push(component);
    });
    this.select((kind==='payload'?this.current.design.payloads:this.current.design.nozzles).at(-1).id);
  }
  remove(){
    this.perform(s=>{
      for(const key of ['nozzles','payloads'])s.design[key]=s.design[key].filter(n=>n.id!==s.id);
      s.program=copyProgram(s.program,s.design);s.id='core';s.azimuth=0;
    });
  }
  setTrim(){
    const valves=nominalValves(this.current);
    if(!valves)return false;
    this.perform(({program})=>{program.valves=valves;});
    return true;
  }
  point(face){
    this.perform((s,n)=>{
      const axis=face[1].toLowerCase();
      n.direction={x:0,y:0,z:0,[axis]:face[0]==='+'?1:-1};
      s.azimuth=indicatedAngles(n.direction,s.azimuth).azimuth;
    });
  }
  setField(key,v){
    this.update((s,n)=>{
      const {program:p,design:d}=s;
      if(key==='charge')d.initialPressureBar=v;
      else if(key==='gas-model')d.gasModel=v;
      else if(key.startsWith('mount-'))n.position[key.slice(6)]=v;
      else if(key==='payload-kg')n.massKg=v;
      else if(key==='elevation'||key==='azimuth'){
        const angle=indicatedAngles(n.direction,s.azimuth);
        angle[key]=v;s.azimuth=angle.azimuth;
        n.direction=directionFromAngles(angle.elevation,angle.azimuth);
      }else if(key==='duration'){
        p.durationS=Math.round(v*10)/10;
        if(p.loss)p.loss.atStep=Math.min(p.loss.atStep,Math.round(p.durationS*FRAME_HZ)-1);
      }else if(key==='supply')p.mode=v;
      else if(key==='control'){
        p.control=v;
        if(v==='direct'&&p.sensors)p.sensors.source='truth';
      }else if(key.startsWith('sense-'))sensorField(p,key,v);
      else if(key.startsWith('ref-'))p.target[key.slice(4)]=v;
      else if(key.startsWith('valve-'))p.valves[key.slice(6)]=v/100;
      else if(key==='failed')p.loss=v?{id:v,scale:0,atStep:Math.round(FRAME_HZ*Math.min(2,p.durationS/2))}:null;
      else if(key==='loss-time')p.loss.atStep=Math.min(Math.round(p.durationS*FRAME_HZ)-1,Math.round(v*FRAME_HZ));
      else if(key==='health')p.loss.scale=v/100;
      else throw Error('Unknown project field');
    });
  }
}
