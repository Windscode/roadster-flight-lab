// Presentation only. Project the collision hull along its current horizontal
// heading and a braking envelope for a short look ahead. Suitable for a level launch or a low
// pass beneath a flat deck. No commands are changed or sent by this module.
const decks=new WeakMap();
const horizon=2.4;

function columns({x,y,z,w}){
  return [[1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)],
    [2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)],
    [2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)]];
}
function overheadBoxes(geometry){
  const key=decks.get(geometry);if(key)return key;
  const items=[];
  for(const b of geometry){
    if(b.type!=='box'||!b.size||!b.position)continue;
    const [x,y,z,w]=b.quaternion??[0,0,0,1];
    const bottom=b.position[1]-b.size[1]/2;
    // Only horizontal underside planes. Avoid projecting a sloping ramp's
    // lower corner over the entire road. A building starting at grade is
    // also outside this advisory.
    if(Math.abs(x)+Math.abs(z)>1e-7||bottom<1.25)continue;
    const u=1-2*y*y,v=-2*y*w;
    items.push({id:b.id,kind:b.kind,x:b.position[0],z:b.position[2],bottom,
      extent:Math.hypot(b.size[0],b.size[2])*.5,axes:[[u,v],[-v,u]],half:[b.size[0]*.5,b.size[2]*.5]});
  }
  decks.set(geometry,items);return items;
}

// Horizontal projection of an oriented hull box is a zonotope with up
// to three edge directions. Sweep all separating axes continuously so
// a thin overhang between sampled positions still has an entry time.
function intersection(box,d,velocity){
  let start=0,end=horizon;
  for(const [i,j] of [...box.normals,...d.axes]){
    const delta=(box.x-d.x)*i+(box.z-d.z)*j;
    const rate=velocity.x*i+velocity.z*j;
    const span=box.edges.reduce((a,e)=>a+Math.abs(e[0]*i+e[1]*j),0)+
      d.half[0]*Math.abs(d.axes[0][0]*i+d.axes[0][1]*j)+d.half[1]*Math.abs(d.axes[1][0]*i+d.axes[1][1]*j);
    if(Math.abs(rate)<1e-9){if(Math.abs(delta)>span)return null;continue;}
    const a=(-span-delta)/rate,b=(span-delta)/rate;
    start=Math.max(start,Math.min(a,b));end=Math.min(end,Math.max(a,b));
    if(start>end)return null;
  }
  return {start,end};
}
function projectedHull(t,body){
  const axes=columns(t.quaternion);
  const normals=axes.map(([i,,k])=>[-k,i]).filter(([i,j])=>Math.hypot(i,j)>1e-8);
  const boxes=[];
  for(let n=0;n<4;n++){
    const h=body.shapes[n].halfExtents,r=body.shapeOffsets[n];
    const offset=[r.x,r.y,r.z],extents=[h.x,h.y,h.z];
    const centre=k=>axes.reduce((s,axis,i)=>s+offset[i]*axis[k],0);
    boxes.push({x:t.position.x+centre(0),z:t.position.z+centre(2),normals,
      top:t.position.y+centre(1)+axes.reduce((s,v,i)=>s+Math.abs(v[1])*extents[i],0),
      edges:axes.map(([i,,j],k)=>[i*extents[k],j*extents[k]])});
  }
  return boxes;
}
function anticipatedRise(t,p,seconds){
  const accel=p.verticalAccelerationMps2,v=Math.max(0,t.velocity.y);
  const cap=Math.max(0,p.climbRateMps),rate=t.verticalControl?.commandMps??0;
  const lag=2*p.valveFallTime;
  const stop=v*lag+v*v/(2*accel);
  if(t.mode==='drive')return Math.max(0,p.hoverHeight-.55);
  if(rate<=.01)return Math.max(stop,(t.targetAltitude??t.position.y)-t.position.y);
  const duration=Math.min(seconds,Math.max(0,(Math.min(cap,rate)-v)/accel));
  return Math.max(stop,v*duration+.5*accel*duration**2+(seconds-duration)*Math.max(v,Math.min(cap,rate)));
}

// From constant speed down to 6 m/s² braking, later exit from a deck
// means more time for vertical motion. Use the longest overlap possible
// in that envelope, capped by the same horizon. The actual controller can
// brake harder, reverse or turn, so this is advice only.
function lastOverlap(speed,window){
  const decel=6,exit=window.end*speed,discriminant=speed**2-2*decel*exit;
  return discriminant<=0?horizon:Math.min(horizon,2*exit/(speed+Math.sqrt(discriminant)));
}

export function overheadAdvisory(sim,t){
  if(t.maneuver||t.suctionEnabled||t.fault||!['drive','hover'].includes(t.mode))return null;
  if(1-2*(t.quaternion.x**2+t.quaternion.z**2)<.8)return null;
  const speed=Math.hypot(t.velocity.x,t.velocity.z);
  const range=speed*horizon+3;
  const p=sim.params,ceiling=Math.max(anticipatedRise(t,p,horizon)+.8,4.5);
  let hull,best=null;
  for(const deck of overheadBoxes(sim.getWorldGeometry())){
    const dy=deck.bottom-t.position.y;
    if(dy<0||dy>ceiling+2||Math.abs(deck.x-t.position.x)>range+deck.extent||Math.abs(deck.z-t.position.z)>range+deck.extent)continue;
    hull??=projectedHull(t,sim.body);
    // Distance is to the first part of the hull under this canopy,
    // even when a taller part determines the vertical caution.
    let firstEntry=Infinity;
    for(const b of hull){
      const window=intersection(b,deck,t.velocity);if(!window)continue;
      firstEntry=Math.min(firstEntry,window.start);
      const gap=deck.bottom-b.top,estimatedRise=anticipatedRise(t,p,lastOverlap(speed,window));
      const projectedGap=gap-estimatedRise;
      if(t.mode==='drive'?gap>Math.max(4.5,estimatedRise+.6):projectedGap>.65)continue;
      const urgent=t.mode==='hover'&&projectedGap<.25&&(t.velocity.y>.15||t.verticalControl?.commandMps>.1);
      const candidate={objectId:deck.id,kind:deck.kind,horizonS:horizon,entryS:window.start,
        entryM:speed*window.start,gapM:Math.max(0,gap),projectedGapM:projectedGap,urgent,
        phase:t.mode==='drive'?'before-launch':'ascending-pass',worldUndersideM:deck.bottom,
        scope:'Flat undersides, four hull boxes, straight ahead at current speed to 6 m/s² braking, frozen attitude. Excludes wheels, turn, wind, tracking errors and falling supply.'};
      if(!best||Number(urgent)>Number(best.urgent)||urgent===best.urgent&&projectedGap<best.projectedGapM)best=candidate;
    }
    if(best?.objectId===deck.id){best.entryS=firstEntry;best.entryM=firstEntry*speed;}
  }
  return best;
}

export function displayOverhead(el,notice,en){
  if(!notice){el.hidden=true;return;}
  el.hidden=false;el.dataset.urgent=String(notice.urgent);
  const m=notice.entryM,above=m<.2;
  const range=above?(en?'Overhead':'正上方'):(en?m.toFixed(1)+' m ahead':'前方 '+m.toFixed(1)+' m');
  const action=notice.urgent?(en?'Stop climb':'停止爬升'):(en?'Low ceiling':'低净空');
  el.textContent=action+' · '+range+' · ↑ '+notice.gapM.toFixed(1)+' m';
  el.title=en?'Estimated from the hull to the underside ahead. Level, straight pass only.':'当前车壳顶端至预计通过处下表面的高度差，只估计沿当前速度平直穿行的情况。';
}
