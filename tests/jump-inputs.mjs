// All commands go through the public exercise. This pilot sees only the
// action currently visible in the HUD, sampled with delay, or follows an
// explicitly declared distance schedule for sensitivity experiments.
import {JumpRun,prepareJump} from '../dist/jump-run.js';
import {jumpCue} from '../dist/jump-cues.js';
import {PHYSICS_HZ} from '../dist/physics.js';

export function driveJump(id,{delay=.2,hz=60,takeoff,landing,brake=180,reaction=null}={}){
  const run=new JumpRun(prepareJump(id)),clock=PHYSICS_HZ;
  const queue=[],inputs=[];
  const stats={events:0,inputs},each=Math.max(1,Math.round(clock/hz));
  let seen='forward',held='forward';
  inputs.push({step:0,id:'forward'});
  run.command('forward');
  while(run.active){
    if(run.steps%each===0){
      const a=takeoff===undefined?jumpCue(run).action:
        !run.launch?run.distanceM>=takeoff?'flight':'forward':
        !run.landing?run.distanceM>=landing?'land':null:
        run.rollout&&(run.brake||run.predictedM>=brake)?'brake':null;
      if(a!==seen){
        const lag=reaction?reaction[stats.events%reaction.length]:delay;
        const target=Math.max(run.steps+Math.round(clock*lag),queue.at(-1)?.step??0);
        queue.push({step:target,id:a});stats.events++;seen=a;
      }
    }
    while(queue.length&&queue[0].step<=run.steps){
      const {id,step}=queue.shift();
      inputs.push({step,id});
      if(id==='flight'||id==='land')run.command(id);
      held=id;
    }
    const input=run.beforeStep({throttle:+(held==='forward'),brake:+(held==='brake')});
    const t=run.sim.advanceFixed(input);run.afterStep(t,input);
  }
  return {run,stats};
}
