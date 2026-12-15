// Exit planes in the local vehicle frame. A single equivalent longitudinal
// actuator feeds four rear exits. The orientation here is the THRUST vector.
// Duct offsets and hub articulation are for the visible hardware and mist
// only. Never feed them back into the solver's moment-arm calculation.
export const REAR_EXIT_X=Object.freeze([-.48,-.16,.16,.48]);
export const REAR_EXIT_Y=-.035,REAR_EXIT_Z=-2.322;
export const FRONT_EXIT_Y=0,FRONT_EXIT_Z=2.349;
export const HUB_EXIT_OFFSET=.151;
const order=['FR','FL','RR','RL'];

export function visualJetOutlets(nozzle,t={}){
  const {position:p,direction:d,kind,id}=nozzle;
  const exit=(x,y,z,direction=d)=>({position:{x,y,z},direction:{...direction}});
  if(kind==='longitudinal'&&d.z>.7&&p.z<0){
    return REAR_EXIT_X.map(x=>exit(x,REAR_EXIT_Y,REAR_EXIT_Z));
  }
  if(kind==='longitudinal'&&d.z<-.7){
    return [exit(0,FRONT_EXIT_Y,FRONT_EXIT_Z)];
  }
  if(kind==='roll'){
    const wheelId=id?.replace(/^roll-/,'');
    const wheels=t.wheelStates??t.wheels;
    const w=wheels?.find(v=>v?.id===wheelId)??wheels?.[order.indexOf(wheelId)];
    const y=w?.position?.y??(Number.isFinite(w?.suspensionLength)?.06-w.suspensionLength:p.y);
    const steer=w?.steer??0,side=Math.sign(p.x);
    const dx=side*Math.cos(steer),dz=-side*Math.sin(steer);
    return [exit((w?.position?.x??p.x)+HUB_EXIT_OFFSET*dx,y,
      (w?.position?.z??p.z)+HUB_EXIT_OFFSET*dz,{x:-dx,y:0,z:-dz})];
  }
  return [exit(p.x,p.y,p.z)];
}
