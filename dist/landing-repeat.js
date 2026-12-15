// Compare the numerical state at the same integration tick. The frame
// scheduler carries wall-clock time across callbacks. That value is needed
// when restoring an interactive session, so it remains in both snapshots.
function equal(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
}
function terminal(record){
  const physical=record.finalSnapshot?.physical;
  if(!physical?.state)return null;
  const {_accumulator:carryS,...state}=physical.state;
  if(!Number.isFinite(carryS)||carryS< -1e-9||carryS>.11)return null;
  return {carryS,fixed:{...physical,state}};
}
export function compareLandingExecution(source,result){
  const a=terminal(source),b=terminal(result);
  const different=[];
  let firstTraceDifference=null;
  for(const key of ['task','algorithm','initialControllerState','finalControllerState','status','reason',
      'durationS','stepCount','supplyMode','observationPolicy','summary','sampling']){
    if(!equal(source[key],result[key]))different.push(key);
  }
  if(!equal(source.initialSnapshot?.physical,result.initialSnapshot?.physical))different.push('initialSnapshot');
  if(!a||!b||!equal(a.fixed,b.fixed))different.push('finalSnapshot');
  for(const key of ['events','controllerIO','samples']){
    const left=source[key],right=result[key];
    if(!Array.isArray(left)||!Array.isArray(right)){different.push(key);continue;}
    for(let i=0;i<Math.max(left.length,right.length);i++){
      if(!equal(left[i],right[i])){
        different.push(key);
        const step=left[i]?.step??right[i]?.step??null;
        if(!firstTraceDifference||step<firstTraceDifference.step)firstTraceDifference={key,index:i,step};
        break;
      }
    }
  }
  const fixedMatch=different.length===0;
  return {schema:'roadster.landing-repeat',version:1,sourceId:source.id,steps:result.stepCount,
    decisions:result.controllerIO?.length??0,trajectorySamples:result.samples?.length??0,
    fixedMatch,different,firstTraceDifference,sourceCarryS:a?.carryS??null,repeatCarryS:b?.carryS??null,
    fullStateMatch:fixedMatch&&a.carryS===b.carryS};
}
