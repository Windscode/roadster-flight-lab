import {STRIP} from './jump-course.js';

// Guidance only. Allow the player roughly a fifth of a second to respond.
// A horizontal bar fills during the approach. Holding or ignoring the cue
// never invokes a simulator command or gates the input.
export function jumpCue(q){
  const x=q.distanceM,v=Math.max(0,q.t.velocity.z),{takeoff,land}=q.condition;
  const approach=(goal,action,wait,now)=>{
    const metersLeft=goal-x;
    const seconds=metersLeft/Math.max(v,1);
    const due=seconds<=.2;
    return {action:due?action:wait,soon:action,seconds,metersLeft,kind:due?now:wait==='forward'?'accelerate':'coast'};
  };
  if(!q.active)return {action:null,kind:q.status};
  if(!q.launch)return approach(takeoff,'flight','forward','launch');
  if(!q.landing)return approach(land,'land',null,'land');
  if(!q.rollout)return {action:null,kind:'descent'};
  const toStop=STRIP.finishM-q.predictedM;
  if(q.stable||x>=STRIP.finishM-STRIP.radiusM&&v<.75)return {action:'brake',kind:'settle'};
  if(toStop<=v*.2||q.pilotInput?.brake>.05&&toStop<=STRIP.radiusM-1.5){
    return {action:'brake',kind:'brake',metersLeft:toStop,soon:'brake',seconds:0};
  }
  // Lift and coast when possible. Low-speed runs on the wet surface may
  // need a second acceleration after touchdown before reaching the box.
  // Reserve enough kinetic energy to finish the coast with ~9 m/s
  // entering the brake segment. The 2.3 m/s² coasting estimate is a
  // conservative calibration for this test car only. A fixed speed
  // threshold made the driver alternate power and coasting every tick.
  const coast=2.3;
  const mu=q.id==='wet'?q.t.roadSurface.wetMu:q.t.roadSurface.dryMu;
  const required=2*coast*(STRIP.finishM-x)+9**2*(1-coast/(mu*q.sim.params.gravity));
  const rollShort=v*v<required&&toStop>STRIP.radiusM&&x<STRIP.finishM-STRIP.radiusM;
  return {action:rollShort?'forward':null,kind:rollShort?'resume':'roll',
    soon:'brake',metersLeft:toStop,seconds:toStop/Math.max(1,v)};
}

// Elevation is deliberately exaggerated. The result uses the sample track
// from the recording. Event ticks are drawn at the actual crossing distances.
export function jumpProfile(q){
  const {entryM,exitM,startZ,minM,maxM,finishM,radiusM}=STRIP;
  const x=d=>Math.max(5,Math.min(355,5+d*350/188));
  const y=m=>70-15*Math.max(0,Math.min(4.3,m));
  const ready=q.status==='ready';
  const points=q.record?.samples??[];
  const curve=points.map((p,i)=>(i?'L':'M')+x(p.position.z-startZ).toFixed(1)+' '+y(p.position.y).toFixed(1)).join('');
  const pin=(s,c)=>s?`<circle cx="${x(s.distanceM)}" cy="${y(s.y??.62)}" r="3" fill="${c}" stroke="#112134"/>`:'';
  const door=x(entryM),wide=x(exitM)-door,goal=x(finishM),low=y(minM),height=low-y(maxM);
  const posts=(a,b)=>`<path d="M${a} 70V${b}" stroke="#89ebdc" stroke-dasharray="2 3" opacity=".8"/>`;
  const label=(d,t)=>`<text x="${x(d)}" y="85" font-size="11" text-anchor="middle" fill="#bcd0dd">${t}</text>`;
  return `<svg width="360" height="90" viewBox="0 0 360 90" aria-hidden="true">
    <g fill="none" stroke="#a8c7de42"><path d="M5 70H355 M5 47.5H355 M5 17.5H355"/></g>
    <rect x="${door}" y="${y(maxM)}" width="${wide}" height="${height}" fill="#5bffdf24" stroke="#58e1c6"/>
    ${posts(door,low)}${posts(door+wide,low)}
    <rect x="${x(finishM-radiusM)}" y="54" width="${goal-x(finishM-2*radiusM)}" height="16" fill="#ffc06c30"/>
    <path d="M${goal} 49V70" stroke="#ffb669" stroke-width="2"/>
    ${ready?`<path d="M5 61H${x(q.condition.takeoff)} C${x(58)} 61 ${x(60)} 29 ${x(78)} 29 S${x(107)} 61 ${x(128)} 61H${goal}" stroke="#91ffed" fill="none" stroke-dasharray="4 4" stroke-width="2"/>`:
      `<path d="${curve}" fill="none" stroke="#80ffe7" stroke-width="2"/>${pin(q.launch,'#ffba68')}${pin(q.entry,'white')}${pin(q.exit,'white')}${pin({distanceM:q.distanceM,y:q.t.position.y},'#ffab65')}`}
    ${label(5,'0')+label(41,'40')+label(80,'71—89')+label(130,'130')+label(177,'180 m')}
  </svg>`;
}
