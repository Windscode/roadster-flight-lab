import {appendTrial,recentTrials} from './trial-store.js';
import {ARCHIVE_LIMIT,frameSchema,validateRecipe} from './frame-protocol.js';

import {validatePacketSchedule} from './frame-sensing.js';

const DRAFT='rfl.frame.draft.1';
export function readDraft(){
  const text=localStorage.getItem(DRAFT);
  return text&&validateRecipe(JSON.parse(text));
}
export function saveDraft(recipe){
  localStorage.setItem(DRAFT,JSON.stringify(validateRecipe(recipe)));
}

const name='roadster-frame-studio';
export const addRecord=row=>appendTrial(name,row,ARCHIVE_LIMIT);
export async function readRecords(){
  const rows=await recentTrials(name);
  // No imported telemetry is ever written. Do not render malformed local
  // entries, but leave originals in place if a user wants to recover them.
  return rows.filter(row=>{
    try{
      const r=row.result;
      if(!r?.program||r.schema!==frameSchema(r.program)||!Number.isFinite(row.time)||!Number.isInteger(r.summary.steps))return false;
      validateRecipe(r);
      if(r.program.sensors){
        validatePacketSchedule(r);
        if(!r.summary.sensing||r.samples.some(t=>!t.sensing?.errors?.fusion||!t.sensing?.errors?.optical))return false;
      }
      return r.samples.length>=2&&r.samples.at(-1).step===r.summary.steps&&
        r.samples.every(t=>Number.isFinite(t.simTime+t.position.x+t.position.y+t.position.z+t.quaternion.w));
    }catch{return false;}
  });
}
