import * as T from './vendor/three.module.js';
import {createRearDisplay,REAR_DISPLAY} from './rear-view-display.js';
import {createReverseLines} from './rear-view-geometry.js';

const profiles={
  balanced:{width:448,hz:20},high:{width:640,hz:24},ultra:{width:768,hz:30},
  reduced:{width:320,hz:12}
};
const pitch=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),T.MathUtils.degToRad(-3.5));
const aspect=REAR_DISPLAY.width/REAR_DISPLAY.height;
// A fixed 110° camera with a 2:1 sensor, tilted down 3.5°. Normal use
// crops its centre to 84°. Reverse shifts the crop down and widens it;
// the optical axis remains fixed and follows bank and pitch in flight.
const sensor=Math.tan(T.MathUtils.degToRad(55));
const normal=Math.tan(T.MathUtils.degToRad(42))/sensor;
const vfov=T.MathUtils.radToDeg(2*Math.atan(sensor/2));
function framing(eye,weight){
  const width=normal+(1-normal)*weight;
  eye.setViewOffset(4,2,2-2*width,1-.5*width+.2*weight,4*width,width);
  return T.MathUtils.radToDeg(2*Math.atan(width*sensor));
}
export function rearSensorPose(eye,body) {
  eye.position.set(0,.195,-2.31).applyQuaternion(body.quaternion).add(body.position);
  eye.quaternion.copy(body.quaternion).multiply(pitch);
}

// One sample window per second, with a separated recovery threshold. A
// paused frame, a hidden tab or a blocked startup must not force a downgrade.
class RearViewBudget {
  reset(){this.cost=0;this.count=0;this.slow=0;this.fast=0;this.reduced=false;this.suspended=false;}
  sample(ms,mode) {
    if(!(ms>0&&ms<1000))return;
    this.count++;this.cost+=Math.min(ms,150);
    if(this.cost<1100)return;
    const mean=this.cost/this.count;
    this.cost=0;this.count=0;
    this.slow=mean>37?this.slow+1:0;
    this.fast=mean<23?this.fast+1:0;
    if(mean>26)this.reduced=true;
    if(this.slow>=2&&mode==='auto')this.suspended=true;
    if(this.fast>=3){
      if(this.suspended)this.suspended=false;
      else this.reduced=false;
      this.fast=0;
    }
  }
}

export function createRearView(renderer) {
  const eye=new T.PerspectiveCamera(vfov,2,.065,2300);
  eye.name='Roadster / rear sensor';
  const stats={mode:'auto',status:'inactive',visible:false,reduced:false,width:0,height:0,
    backing:false,guide:false,horizontalFovDeg:0,
    maximumHz:0,passesThisFrame:0,captures:0,deferred:0,ageMs:0,lastCpuMs:0,calls:0,triangles:0};
  const limit=new RearViewBudget();limit.reset();
  const position=new T.Vector3(),rotation=new T.Quaternion(),centre=new T.Vector3();
  let display=null,target=null,view=null,layerOwned=false,last=-Infinity,next=-Infinity;
  let lines=null,wide=0;
  let lastQuality,lastWeather,lastSimTime,lastDusk,lastRain,failed=false,disposed=false;

  function release(status) {
    display?.dispose();display=null;
    target?.dispose();target=null;
    lines?.dispose();lines=null;wide=0;
    stats.backing=stats.guide=false;stats.horizontalFovDeg=0;
    if(view&&layerOwned)view.layers.disable(REAR_DISPLAY.layer);
    view=null;last=-Infinity;
    stats.visible=false;stats.status=status;stats.reduced=limit.reduced;
    stats.width=stats.height=stats.maximumHz=stats.ageMs=stats.passesThisFrame=0;
    return stats;
  }

  function update({now,simTime,active,scene,camera,car,environment,quality,mode='auto',paused=false,frameMs,weather,exclude=[]}) {
    if(disposed)return stats;
    const changed=quality!==lastQuality||mode!==stats.mode;
    if(changed||!active){limit.reset();failed=false;}
    stats.mode=mode;lastQuality=quality;stats.passesThisFrame=0;
    if(mode==='off'||!active)return release(mode==='off'?'off':'inactive');
    if(failed||!environment?.renderRearView||!car?.group)return release('unavailable');
    if(!paused)limit.sample(frameMs,mode);
    stats.reduced=limit.reduced;
    if(limit.suspended)return release('suspended');

    const profile=limit.reduced?profiles.reduced:profiles[quality]??profiles.balanced;
    const {width,hz}=profile,height=width/aspect,period=1000/hz;
    try {
      if(view&&(view!==camera||display.root.parent!==scene))release('inactive');
      if(!display){
        target=new T.WebGLRenderTarget(width,height,{type:T.HalfFloatType,depthBuffer:true,stencilBuffer:false});
        target.texture.name='Rear vision / live radiance';
        display=createRearDisplay(target.texture);
        view=camera;layerOwned=!view.layers.isEnabled(REAR_DISPLAY.layer);
        view.layers.enable(REAR_DISPLAY.layer);
        scene.add(display.root);
      }
      const root=display.root;
      car.group.getWorldPosition(root.position);
      car.group.getWorldQuaternion(root.quaternion);
      const travel=position.distanceToSquared(root.position),turn=Math.abs(rotation.dot(root.quaternion));
      const dusk=environment.getDusk?.(),rain=environment.getPrecipitation?.();
      const reset=changed||weather!==lastWeather||dusk!==lastDusk||rain!==lastRain||
        last===-Infinity||now<last||target.width!==width;
      stats.status=paused?'paused':'live';stats.visible=true;stats.ageMs=now-last;
      const seek=paused||travel>=81||turn<=.985;
      if(!reset){
        // A paused seek or manual step may still move the vehicle.
        if(paused&&simTime===lastSimTime&&travel<1e-12&&turn>1-1e-12)return stats;
        if(!seek){
          // Keep the cadence on its own clock. Restarting after each late
          // frame can lock a 24 Hz sensor to 15 Hz on a 60 Hz wet street.
          const lead=Math.min(8,(frameMs||0)*.45);
          if(now<next-lead||stats.ageMs<period*.55)return stats;
          const budget=environment.stats?.renderBudget;
          if((budget?.probeFacesPerFrame||budget?.planarReflectionPasses)&&now-next<Math.min(8,period*.18)){
            stats.deferred++;return stats;
          }
        }
      }
      const start=performance.now(),info=renderer.info.render,calls=info.calls,triangles=info.triangles;
      if(target.width!==width)target.setSize(width,height);
      rearSensorPose(eye,root);
      const reverse=car.reverseSample,guide=reverse?.guide;
      const delta=simTime-lastSimTime;
      stats.backing=!!reverse;stats.guide=!!guide;
      const desired=reverse?1:0;
      const prior=wide;
      wide=reset||seek||!(delta>=0&&delta<.5)
        ?desired:T.MathUtils.clamp(desired,wide-delta*4,wide+delta*4);
      if(reset||wide!==prior)stats.horizontalFovDeg=framing(eye,wide*wide*(3-2*wide));
      if(guide){
        lines??=createReverseLines();
        // Use the projected width in CSS pixels, including portrait zoom.
        centre.copy(REAR_DISPLAY).applyQuaternion(root.quaternion).add(root.position);
        const depth=-camera.worldToLocal(centre).z;
        const heightPx=renderer.domElement?.clientHeight;
        const pixels=depth>0&&heightPx
          ?REAR_DISPLAY.width*camera.projectionMatrix.elements[5]*heightPx/(2*depth):width;
        lines.update(guide,wide,Math.min(width,pixels));
        scene.add(lines.root);
      }
      // Hide the display as well as filtering camera layers. Even a capture
      // implementation that enables all layers cannot sample its own target.
      root.visible=false;
      try {
        environment.renderRearView(eye,target,[car.group,...exclude]);
      } finally {
        lines?.root.removeFromParent();
        root.visible=true;
      }
      position.copy(root.position);rotation.copy(root.quaternion);
      next=reset||seek||now-next>period?now+period:next+period;
      last=now;lastWeather=weather;lastSimTime=simTime;lastDusk=dusk;lastRain=rain;
      stats.ageMs=0;stats.captures++;stats.passesThisFrame=1;
      stats.width=width;stats.height=height;stats.maximumHz=hz;
      stats.lastCpuMs=performance.now()-start;
      stats.calls=info.calls-calls;stats.triangles=info.triangles-triangles;
      return stats;
    } catch(error){
      failed=true;
      console.warn('Rear view unavailable',error);
      return release('unavailable');
    }
  }
  return {update,stats,dispose(){disposed=true;release('disposed');}};
}
