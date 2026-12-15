// A repeatable "pilot" with finite button presses. Only the trial's
// documented commands and supported axes are used; no body access.
import {TowerTrial,trialCar} from '../dist/tower-trial.js';
import {trialCue} from '../dist/tower-cues.js';

const dt=1/120;
const actions={
  forward:{throttle:1},reverse:{throttle:-1},liftUp:{lift:1},liftDown:{lift:-1},
  rollRight:{roll:-1},rollLeft:{roll:1},brake:{brake:1}
};
export function cueTrial(options,lag){
  const trial=new TowerTrial(trialCar(options));
  trial.command('flight');
  const queue=new Array(lag).fill(null);
  let commands=0,last=null;
  while(trial.active){
    const cue=trialCue(trial.snapshot(),trial.course,trial.pilotInput);
    queue.push(cue.action);
    const next=queue.shift();
    if(next!==last){last=next;commands++;}
    if(next==='land')trial.command(next);
    const input=trial.beforeStep(actions[next]);
    trial.afterStep(trial.sim.advanceFixed(input,dt),input,dt);
  }
  return {trial,commands};
}
export function buttonTrial(options,{stopMps=.04,descent='Q',pulse=false}={}){
  const trial=new TowerTrial(trialCar(options));
  trial.command('flight');
  let phase='climb',roll=0;
  while(trial.active){
    const guide=trial.guidance,step=trial.steps,course=trial.course;
    const raw={};
    if(phase==='climb'){
      if(guide.coastY>=course.gate.y)phase='forward';
      else raw.lift=1;
    }
    if(phase==='forward'){
      if(guide.coastRemaining<=0)phase='brake';
      else raw.throttle=1;
    }
    if(phase==='brake'&&Math.abs(guide.forwardMps)<stopMps){
      if(descent==='L')trial.command('land');
      phase='land';
    }
    if(phase==='land'&&descent==='Q')raw.lift=-1;
    if(pulse){
      if(step%96===0)roll=Math.abs(guide.coastLateral)>.45&&trial.t.position.y>course.to.y+2.8
        ?-Math.sign(guide.coastLateral):0;
      if(step%96<20)raw.roll=roll;
    }
    const input=trial.beforeStep(raw);
    trial.afterStep(trial.sim.advanceFixed(input,dt),input,dt);
  }
  return trial;
}
