import {HZ} from './review-tape.js';
export const MAX_MOTION_TICKS=HZ*60;

// Reset and refit events are discontinuities. A single glTF take is
// continuous. Choose the segment around the playhead, and expose the
// exact selected ticks to the user before exporting.
export function clipWindow(tape,playhead,lo,hi){
  const {steps,breaks,rigs}=tape;
  const at=Math.max(0,Math.min(steps,playhead));
  let min=0,max=steps;
  const cut=k=>{if(k>at)max=Math.min(max,k-1);else min=Math.max(min,k);};
  for(let i=1;i<=steps;i++)if(breaks[i])cut(i);
  for(const {step} of rigs)cut(step);
  let first=Math.max(min,Math.min(lo,at)),last=Math.min(max,Math.max(at,hi));
  if(last-first>MAX_MOTION_TICKS){
    first=Math.max(first,Math.min(last-MAX_MOTION_TICKS,at-MAX_MOTION_TICKS/2));
    last=first+MAX_MOTION_TICKS;
  }
  return {first,last,min,max,at};
}
export function continuous(tape,first,last){
  if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||first>=last||last>tape.steps)return 'ticks';
  if(last-first>MAX_MOTION_TICKS)return 'duration';
  if(last>clipWindow(tape,first,first,last).max)return 'reset';
  return '';
}
