import {TEST_PLANS,flightPlan} from './range-program.js';
import {validateAirframe} from './airframe-design.js';
import {validateRecipe,defaultProgram} from './frame-protocol.js';

export const DESIGN='roadster-flight-range-plan-1';
export function rangePlanFile({design,program}){
  const article=validateAirframe(design);
  return {schema:DESIGN,design:article,program:flightPlan(program,article)};
}

// Transfer the visible assembly, including unsaved previews, within the
// fragment. No write to the other workspace's draft or server query.
export function linkFor(file,recipe){
  return './'+file+'#article='+encodeURIComponent(JSON.stringify(rangePlanFile(recipe)));
}
export function fromLink(hash){
  if(!hash.startsWith('#article='))return null;
  if(hash.length>65536)throw RangeError('Flight plan link size');
  const entry=JSON.parse(decodeURIComponent(hash.slice(9)));
  if(entry?.schema!==DESIGN)throw RangeError('Flight plan link');
  return rangePlanFile(entry);
}

// Free-space target, duration and individual valve commands stay in the
// studio. Only instrumentation, loss, hardware and supply mode carry over.
export function fromWorkshop(item,mission='hop',previous=null){
  const {design,program:p}=validateRecipe(item);
  const program={...(previous?.program??TEST_PLANS[mission]),mode:p.mode};
  if(program.control!=='drop'){
    delete program.sensors;
    program.loss=p.loss?{id:p.loss.id,step:p.loss.atStep,scale:p.loss.scale}:null;
    if(p.sensors)program.sensors=p.sensors;
    if(previous?.program.loss?.step>=3600&&!p.loss&&design.nozzles.some(n=>n.id===previous.program.loss.id))
      program.loss=previous.program.loss;
  }
  return {design,program:flightPlan(program,design)};
}

export function benchPreview(item){
  const {design,program:p}=rangePlanFile(item);
  const program={...defaultProgram(),mode:p.mode};
  if(p.sensors)program.sensors=p.sensors;
  if(p.loss&&p.loss.step<3600){
    program.durationS=Math.max(6,Math.ceil((p.loss.step+1)/12)/10);
    program.loss={id:p.loss.id,atStep:p.loss.step,scale:p.loss.scale};
  }
  return validateRecipe({design,program});
}
