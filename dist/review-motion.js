import * as T from './vendor/three.module.js';
import {MODEL_BUILD_ID} from './model-build.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {createRoadster} from './vehicle.js';
import {SEAL_OUTLINE,SKIRT_MAX_EXTENSION} from './vehicle-layout.js';
import {PAINTS} from './roadster-finish.js';
import {PAINT_KEY,readLivery} from './roadster-style.js';
import {continuous} from './motion-window.js';
import {HZ,WHEELS,vehicleFrame} from './review-tape.js';
import {motionAsset,writeMotion} from './glb-animation.js';

export function presentFinish(){
  let paint;
  try{paint=localStorage.getItem(PAINT_KEY);}catch{}
  const colour=PAINTS.find(p=>p.color===paint)?.color??PAINTS[0].color;
  return {colour,livery:readLivery()};
}

// Each skirt column follows a measured lip extension. Store the minimum
// as the base and the observed excursion as a relative morph, bounded
// weights in [0,1]. A closed seam duplicates the first column. Coincident
// extensions share one target. Normals are fixed at the rest surface.
function skirtMotion(mesh,tape,first,times,tracks){
  if(!mesh||!tape.seals)return;
  const n=SEAL_OUTLINE.length,columns=n+1;
  const g=mesh.geometry.clone(),base=g.attributes.position;
  const rows=base.count/columns-1;
  if(!Number.isInteger(rows)||rows<1||tape.firstSeal.length!==n)throw Error('Unknown skirt topology');
  const groups=[],attributes=[];
  for(let i=0;i<n;i++){
    const samples=Float32Array.from(times,(_,k)=>Math.min(SKIRT_MAX_EXTENSION,Math.max(.04,tape.seals[(first+k)*n+i])));
    const min=Math.min(...samples),range=Math.max(...samples)-min;
    let slot=-1;
    if(range>1e-7){
      const weights=samples.map(x=>(x-min)/range);
      slot=groups.findIndex(w=>w.every((x,k)=>x===weights[k]));
      if(slot<0){
        slot=groups.length;
        const a=new T.BufferAttribute(new Float32Array(3*base.count),3);
        a.name='Skirt '+String(i+1).padStart(2,'0');attributes.push(a);groups.push(weights);
      }
    }
    for(let col=i;col<=n;col+=n)for(let j=1;j<=rows;j++){
      const y=j/rows,k=col+j*columns;
      base.setY(k,-min*y);
      if(slot>=0)attributes[slot].setY(k,-range*y);
    }
  }
  if(!groups.length){g.dispose();return;}
  g.computeVertexNormals();g.morphTargetsRelative=true;g.morphAttributes.position=attributes;
  mesh.geometry=g;mesh.updateMorphTargets();
  const weights=new Float32Array(times.length*groups.length);
  groups.forEach((values,i)=>{
    mesh.morphTargetInfluences[i]=values[0];
    values.forEach((v,k)=>{weights[k*groups.length+i]=v;});
  });
  tracks.push(new T.NumberKeyframeTrack(mesh.uuid+'.morphTargetInfluences',times,weights).optimize());
  return g;
}

export async function buildCarMotion(tape,{first=0,last=tape.steps,quality='high',colour='#ff6425',livery,
  travel=true,signal,progress}={}){
  const invalid=continuous(tape,first,last);
  if(invalid)throw RangeError('Motion interval · '+invalid);
  if(!['balanced','high','ultra'].includes(quality))throw RangeError('Geometry');
  const count=last-first+1;
  const p=vehicleFrame(tape,first);
  const origin={x:p.position.x,y:0,z:p.position.z};
  const car=createRoadster({inspection:true,quality});
  let skirt;
  const dispose=()=>{skirt?.dispose();car.dispose();};
  try{
    car.setColor(colour);await car.setLivery(livery);
    const body=car.group;
    const identify=(obj,name)=>{obj.userData.mechanism=name;};
    identify(body,'body');identify(car.wing,'wing');
    identify(car.cockpitSteering[0],'steering');identify(car.chamber.skirt,'seal');
    const spins=new Map();
    car.wheels.forEach(({assembly,spin},i)=>{
      const id=WHEELS[i];
      identify(assembly,'hub-'+id);identify(spin,'wheel-'+id);
      identify(car.suspensions[i].coil,'coil-'+id);
      identify(car.suspensions[i].bell,'rocker-'+id);
      spins.set(spin,{angles:tape.c[id+'R'].subarray(first,last+1)});
    });
    car.propulsion.fans.forEach((fan,i)=>identify(fan,'fan-'+i));
    const meta={schema:'roadster.motion',version:1,name:'Roadster '+first+'–'+last,
      modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,kind:'roadster',quality,
      source:{id:tape.id,world:tape.world,modelBuildId:tape.source?.modelBuildId,verdict:tape.verdict.status,
        recomputed:tape.recompute,stepCount:tape.steps},
      first,last,travel,origin,worldStartM:p.position,mounts:p.mounts,
      events:tape.events.filter(e=>e.step>=first&&e.step<=last).map(({kind,step})=>({kind,step,timeS:(step-first)/HZ})),
      colour:car.colour,livery:car.livery??null,
      scope:'Metres, seconds, +Y up, +Z forward, +X left. Replay solver output. '+
        (travel?'Subtract first XZ, keep absolute Y. ':'Translation locked, world attitude retained. ')+
        'Paint from current workshop. Lamp and instrument materials frozen at first tick. '+
        'Fan phase starts at zero. No scene, weather, exhaust or collision geometry.'};
    function pose(j){
      const t=vehicleFrame(tape,first+j);
      if(travel)body.position.copy(t.position).sub(origin);
      body.quaternion.copy(t.quaternion).normalize();
      if(!j)for(const fan of car.propulsion.fans)fan.rotation.z=0;
      car.update(t,j?1/HZ:0);
    }
    const asset=await motionAsset({root:body,pose,hz:HZ,count,spins,meta,signal,progress,
      customize({copies,times,tracks}){
        skirt=skirtMotion(copies.get(car.chamber.skirt),tape,first,times,tracks);
      }});
    return {...asset,dispose};
  }catch(error){dispose();throw error;}
}

export async function carMotionGLB(tape,options){
  const asset=await buildCarMotion(tape,options);
  try{return await writeMotion(asset,options);}
  finally{asset.dispose();}
}
