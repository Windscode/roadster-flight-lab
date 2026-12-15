// Rigid geometry only. Nothing here writes to the simulator or advances it.
import {frontWheelSteer} from './vehicle-models.js';
import {TRAY_EDGES,TRAY_EDGE_RADIUS,createLinkage} from './roadster-linkage.js';
import {meshQuery,capsulePair,trayGap,wheelGap} from './roadster-proximity.js';

const rails=TRAY_EDGES.map((a,i)=>({id:'rail',index:i,a,b:TRAY_EDGES[(i+1)%TRAY_EDGES.length],radius:TRAY_EDGE_RADIUS}));
export const STATIC_PAIRS=['tray','rail'];
export const MOVING_PAIRS=['wheel','lower-fore','lower-aft','upper-fore','upper-aft','halfshaft','pushrod','tie',
  'lower-fore/rail','lower-aft/rail','upper-aft/pushrod'];
const step=.005;
const referenceM=.287;

export function createClearanceProbe(port,spec){
  const {id,jet,trayY,section,tyre,samples}=port;
  const side=Math.sign(jet[0]),front=id[0]==='F';
  const x=side*spec.wheelTrackHalf,z=(front?1:-1)*spec.wheelbaseHalf;
  const query=meshQuery(port),linkage=createLinkage(side,z);
  const framePoint=p=>[side*p[0],p[1],p[2]];
  const fixed=new Map();

  function pose(lengthM,steerRad){
    const wheelAngleRad=front?frontWheelSteer(steerRad,x):0;
    const centre=[x,spec.suspensionMountY-lengthM,z];
    linkage.solve(...centre,wheelAngleRad);
    const rods=new Map([['rail',rails]]);
    for(const [index,line] of linkage.links.entries()){
      if(!rods.has(line.id))rods.set(line.id,[]);
      rods.get(line.id).push({id:line.id,index,radius:line.radius,a:framePoint(line.a),b:framePoint(line.b)});
    }
    function measure(key){
      if(fixed.has(key))return {...fixed.get(key),centre,wheelAngleRad,lengthM,steerRad};
      let result;
      if(key==='tray')result=trayGap(section,trayY);
      else if(key==='wheel')result=wheelGap(samples,centre,wheelAngleRad,tyre);
      else{
        const [left,right]=key.includes('/')?key.split('/'):['jet',key];
        for(const target of rods.get(right)){
          if(left==='jet'){
            const value=query(target);
            if(!result||value.gapM<result.gapM)result={...value,target};
          }else for(const source of rods.get(left)){
            const value=capsulePair(source,target);
            if(!result||value.gapM<result.gapM)result={...value,source,target};
          }
        }
      }
      if(!result)throw Error('Absent section for '+id+' / '+key);
      const reading={...result,key,id,centre,wheelAngleRad,lengthM,steerRad};
      if(STATIC_PAIRS.includes(key))fixed.set(key,reading);
      return reading;
    }
    return measure;
  }
  return {pose,front};
}

const preferred=(pose,best)=>{
  if(!best||pose.gapM<best.gapM-1e-10)return true;
  if(Math.abs(pose.gapM-best.gapM)>1e-10)return false;
  return Math.abs(pose.steerRad)<Math.abs(best.steerRad)||
    (Math.abs(pose.steerRad)===Math.abs(best.steerRad)&&Math.abs(pose.lengthM-referenceM)<Math.abs(best.lengthM-referenceM));
};

// For a detected contact, keep the worst travel fixed and check every
// steering step. At an unsteered wheel take a travel slice instead. Keep
// the adjacent measured samples so the user can step across each edge.
function contactSlice(row,front,sample,min,max,limit){
  const length=Math.round(1000*row.best.lengthM);
  const first=front?-limit:min,last=front?limit:max;
  const bands=[];
  let run,prior;
  for(let i=first;i<=last;i++){
    const pose=sample(front?length:i,front?i:0,[row.key])[row.key];
    const reading={lengthM:pose.lengthM,steerRad:pose.steerRad,gapM:pose.gapM};
    if(pose.gapM<=0){
      if(!run){
        run={before:prior,first:reading};bands.push(run);
      }
      run.last=reading;
      if(preferred(pose,row.best))row.best=pose;
    }else if(run){
      run.after=reading;run=null;
    }
    prior=reading;
  }
  return {axis:front?'steerRad':'lengthM',step:front?step:.001,bands};
}

// Axes are indexed in the same 1 mm and 5 mrad steps as the pose controls.
// Yield between grid rows so a worker-less browser can share the main thread.
export function* scanMotion({ports,spec}){
  const min=Math.round(1000*spec.suspensionMinimum),max=Math.round(1000*spec.suspensionMaximum);
  const limit=Math.round(spec.maxSteer/step);
  const lengths=[],steering=[];
  for(let mm=min;mm<=max;mm+=10)lengths.push(mm);
  for(let j=-limit;j<=limit;j+=14)steering.push(j);
  const rows=[];
  let poseCount=0;
  for(const [index,port] of ports.entries()){
    const probe=createClearanceProbe(port,spec),columns=probe.front?steering:[0];
    const cache=new Map();
    function sample(mm,j,keys){
      const code=mm*1000+j;
      if(!cache.has(code))cache.set(code,{});
      const current=cache.get(code);
      let measure;
      for(const key of keys)if(!current[key]){
        measure??=probe.pose(mm/1000,j*step);
        current[key]=measure(key);
      }
      return current;
    }
    const start=sample(Math.round(referenceM*1000),0,[...STATIC_PAIRS,...MOVING_PAIRS]);
    for(const key of STATIC_PAIRS)rows.push({key,id:port.id,fixed:true,best:start[key],reference:start[key].gapM});
    const moving=MOVING_PAIRS.map(key=>({key,id:port.id,grid:[],reference:start[key].gapM,best:start[key]}));
    for(const [iy,mm] of lengths.entries()){
      for(const j of columns){
        const reading=sample(mm,j,MOVING_PAIRS);
        for(const row of moving){
          const pose=reading[row.key];
          row.grid.push(pose.gapM);
          if(preferred(pose,row.best))row.best=pose;
        }
      }
      yield {id:port.id,done:(index+.9*(iy+1)/lengths.length)/ports.length};
    }
    for(const row of moving){
      row.coarse=row.best.gapM;
      // Re-centre the search after each improvement. The final stencil
      // includes the immediate neighbours attainable with the pose sliders.
      for(const [dm,dj] of [[5,7],[2,3],[1,1]]){
        for(let pass=0;pass<3;pass++){
          const origin=row.best;
          for(const m of [-dm,0,dm])for(const k of probe.front?[-dj,0,dj]:[0]){
            const mm=Math.round(origin.lengthM*1000)+m,j=Math.round(origin.steerRad/step)+k;
            if(mm<min||mm>max||j<-limit||j>limit)continue;
            const pose=sample(mm,j,[row.key])[row.key];
            if(preferred(pose,row.best))row.best=pose;
          }
          if(origin===row.best)break;
        }
      }
      if(row.best.gapM<=0){
        let previous=row.best;
        row.slice=contactSlice(row,probe.front,sample,min,max,limit);
        // An oblique contact band can contain a better steering sample
        // beyond the local stencil. Re-check travel along that new angle
        // and take the final band through the revised minimum.
        for(let pass=0;pass<2&&probe.front&&row.best!==previous;pass++){
          const j=Math.round(row.best.steerRad/step);
          previous=row.best;
          for(let mm=min;mm<=max;mm++){
            const pose=sample(mm,j,[row.key])[row.key];
            if(preferred(pose,row.best))row.best=pose;
          }
          if(row.best===previous)break;
          previous=row.best;
          row.slice=contactSlice(row,true,sample,min,max,limit);
        }
      }
      rows.push(row);
    }
    poseCount+=cache.size;
    yield {id:port.id,done:(index+1)/ports.length};
  }
  rows.sort((a,b)=>a.best.gapM-b.best.gapM);
  return {lengths,steering:steering.map(j=>j*step),poseCount,rows};
}
