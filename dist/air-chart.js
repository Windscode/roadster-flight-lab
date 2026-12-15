// Orthographic charts of the collision world. Coordinates match the
// city atlas (+X left, +Z up). A click is a request, never a clearance.
import {AIR_ROUTE_STATIONS} from './air-route.js';
const colorOf=gate=>'#'+gate.tint.toString(16).padStart(6,'0');

const sea='#0c1e2a',aqua='#74f1d7',amber='#ffc279',coral='#ff9377',paper='#ebf7ff';
const bound=(x,min,max)=>Math.max(min,Math.min(max,x));
const cross=(o,a,b)=>(a.x-o.x)*(b.z-o.z)-(a.z-o.z)*(b.x-o.x);
function footprint({cx,cz,axes,half}){
  // The convex hull of the eight corners also covers banked bridges.
  const corners=Array.from({length:8},(_,mask)=>{
    let x=cx,z=cz;
    for(let k=0;k<3;k++){
      const d=half[k]*(mask>>k&1?1:-1);
      x+=d*axes[k][0];z+=d*axes[k][2];
    }
    return {x,z};
  }).sort((a,b)=>a.x-b.x||a.z-b.z);
  function side(order){
    const edge=[];
    for(const p of order){
      while(edge.length>1&&cross(edge.at(-2),edge.at(-1),p)<=0)edge.pop();
      edge.push(p);
    }
    edge.pop();return edge;
  }
  return [...side(corners),...side(corners.reverse())];
}
function ink(canvas){
  const {width:w,height:h}=canvas.getBoundingClientRect();
  if(!(w>0&&h>0))return null;
  const d=Math.min(2,devicePixelRatio||1);
  canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  const g=canvas.getContext('2d');
  g.scale(d,d);g.fillStyle=sea;g.fillRect(0,0,w,h);
  g.lineCap='round';g.lineJoin='round';g.font='12px system-ui, sans-serif';
  return {g,w,h};
}
function trace(g,ps,X,Y,color,width,dash=[]){
  g.beginPath();ps.forEach((p,i)=>g[i?'lineTo':'moveTo'](X(p),Y(p)));
  g.lineWidth=width;g.strokeStyle=color;g.setLineDash(dash);g.stroke();g.setLineDash([]);
}
function circle(g,x,y,r,bg,fg,line=1){
  g.beginPath();g.arc(x,y,r,0,Math.PI*2);
  if(bg){g.fillStyle=bg;g.fill();}
  if(fg){g.strokeStyle=fg;g.lineWidth=line;g.stroke();}
}
function tag(g,label,x,y,color,w,h){
  const width=g.measureText(label).width+14;
  x=bound(x-width/2,6,w-width-6);y=bound(y-10,7,h-27);
  g.fillStyle='#061420ee';g.beginPath();g.roundRect(x,y,width,21,4);g.fill();
  g.fillStyle=color;g.fillText(label,x+7,y+15);
}
function tint(box){
  if(/road|skyway|walkway|bridge/.test(box.kind)&&!box.kind.includes('barrier'))return box.top>2?'#577079':'#2e4654';
  if(box.top<1)return '#203646';
  if(box.top<4)return '#345065';
  if(box.top<14)return '#406079';
  return box.top<31?'#537694':'#7093a8';
}
function slice({g,w,h},world,start,target,plan,runs,L){
  // A staged climb and a hop have different path lengths. For that A/B
  // plot both histories at their projected ground distance from departure.
  const dx=target.x-start.x,dz=target.z-start.z,ground=Math.max(.01,Math.hypot(dx,dz));
  const along=p=>((p.x-start.x)*dx+(p.z-start.z)*dz)/ground;
  const samples=plan&&!plan.arc?plan.segments.map(s=>({...s,prefix:s.prefixM})):
    [{a:start,b:target,length:ground,prefix:0}];
  const range=plan&&!plan.arc?plan.distanceM:ground;
  const sampleX=row=>plan?.arc?along(row.p):row.progressM;
  const top=Math.max(plan?.peakM??Math.max(start.y,target.y),...runs.map(r=>r.report.peakM));
  const yMax=plan?.arc?Math.ceil(top+1):Math.ceil(Math.max(top,9)*1.27/5)*5;
  const left=34,base=h-22,width=w-left-13,H=base-14;
  const Y=y=>base-y*H/yMax,X=d=>left+width*(d/range);
  g.save();g.beginPath();g.rect(left-1,8,width+2,H+9);g.clip();
  // Sample at pixel spacing. The collision checks themselves are continuous.
  for(const {a,b,length,prefix} of samples){
    const n=Math.ceil(length/range*width);
    for(let i=0;i<n;i++){
      const u=(i+.5)/n;
      const intervals=world.column(a.x+(b.x-a.x)*u,a.z+(b.z-a.z)*u);
      const x=X(prefix+length*i/n);
      for(const {low,high} of intervals){
        if(high<0)continue;
        g.fillStyle='#395466';
        g.fillRect(x,Y(high),1.5,Math.max(1,(high-low)*H/yMax));
        g.fillStyle='#6e96a4';g.fillRect(x,Y(high),1.5,1.4);
      }
    }
  }
  if(!plan){
    trace(g,[start,target],p=>X(p===start?0:range),p=>Y(p.y),'#d0e2e9',1.6,[4,4]);
  }else{
    const refs=plan.segments.map(s=>({x:plan.arc?along(s.a):s.prefixM,y:s.a.y}));
    if(plan.arc)refs.push({x:range,y:plan.arc.b.y});
    else refs.push({x:range,y:plan.goal.approach.y},{x:range,y:plan.goal.ground.y+.6});
    trace(g,refs,p=>X(p.x),p=>Y(p.y),'#9be9cc22',Math.max(1,2*plan.radiusM*H/yMax));
    trace(g,refs,p=>X(p.x),p=>Y(p.y),paper,1,[3,4]);
  }
  for(const leg of plan?.segments??[]){
    if(!leg.passage)continue;
    const {gate}=leg.passage,cx=X(leg.prefixM+leg.length/2),cw=width*gate.length/range;
    const y0=Y(gate.bottom),y1=Y(gate.top);
    g.fillStyle=colorOf(gate)+'38';g.fillRect(cx-cw/2,y1,cw,y0-y1);
    g.fillStyle=colorOf(gate);g.fillRect(cx-1,y1,2,y0-y1);
  }
  for(const {history,color} of runs){
    trace(g,history,p=>X(sampleX(p)),p=>Y(p.p.y),color,2);
  }
  g.restore();
  for(const y of [0,yMax/2,yMax]){
    g.fillStyle='#98b9c944';g.fillRect(left,Y(y),width,1);
    g.fillStyle='#b9d2e3';g.textAlign='right';g.fillText(String(y),left-6,Y(y)+4);
  }
  g.textAlign='left';g.fillText('m',left-16,h-5);
  g.fillText(plan?.arc?L('前进距离','Ground distance'):plan?L('沿航线','Along route'):L('直线剖面','Direct section'),left,h-5);
  g.textAlign='right';g.fillText(range.toFixed(1)+' m',w-10,h-5);g.textAlign='left';
  for(const {history,color} of runs){
    const last=history.at(-1);
    circle(g,X(bound(sampleX(last),0,range)),Y(last.p.y),3.5,color,sea);
  }
}
// At city scale several markers can be closer than a finger's width.
// Resolve overlapping hit circles by distance, independent of menu order.
export function nearestStation(x,z,scale){
  let match=null,best=10;
  for(const station of AIR_ROUTE_STATIONS){
    const d=Math.hypot(station.x-x,station.z-z)*scale;
    if(d<best){best=d;match=station;}
  }
  return match;
}
function planView({g,w,h},shapes,view,state,L){
  const {start,target,goal,plan,runs,heading}=state;
  const s=Math.min(w,h)/view.span;
  const X=p=>w/2+(view.x-p.x)*s,Z=p=>h/2+(view.z-p.z)*s;
  const right=view.x-w/(2*s),left=view.x+w/(2*s),up=view.z+h/(2*s),down=view.z-h/(2*s);
  for(const {box,points,color} of shapes){
    if(box.right<right||box.left>left||box.front<down||box.back>up)continue;
    g.beginPath();for(const p of points)g.lineTo(X(p),Z(p));g.closePath();
    if(box.top>4&&s>1){
      g.save();g.translate(2,-3);g.fillStyle='#03101e55';g.fill();g.restore();
    }
    g.fillStyle=color;g.fill();
    g.lineWidth=s>1?.85:.4;g.strokeStyle=box.top>4?'#9fc7d3a6':'#7395a076';g.stroke();
  }
  const tick=[2,5,10,20,50,100,200,400].find(d=>d*s>37)??400;
  g.fillStyle='#9bcad71c';
  for(let x=Math.ceil(right/tick)*tick;x<left;x+=tick)g.fillRect(X({x}),0,1,h);
  for(let z=Math.ceil(down/tick)*tick;z<up;z+=tick)g.fillRect(0,Z({z}),w,1);
  for(const b of AIR_ROUTE_STATIONS){
    if(Math.hypot(b.x-target.x,b.z-target.z)*s<12||Math.hypot(b.x-start.x,b.z-start.z)*s<12)continue;
    const tint=b.tint?'#'+b.tint.toString(16).padStart(6,'0'):'#b2d7e5';
    circle(g,X(b),Z(b),5,sea,tint,1.5);circle(g,X(b),Z(b),1.6,paper);
    if(b.code&&s>.44&&Math.hypot(b.x-target.x,b.z-target.z)*s>62&&
        Math.hypot(b.x-start.x,b.z-start.z)*s>62&&X(b)>16&&X(b)<w-16&&Z(b)>27&&Z(b)<h-32)
      tag(g,b.code,X(b),Z(b)-16,tint,w,h);
  }
  trace(g,[start,target],X,Z,plan?.directObstruction?coral:'#b0cedf',1.4,[5,6]);
  if(plan){
    const points=[...plan.points,plan.goal.ground];
    trace(g,points,X,Z,'#76ecd332',Math.max(4,2*plan.radiusM*s));
    trace(g,points,X,Z,sea,5);
    trace(g,points,X,Z,paper,2,[3,5]);
    for(const {history,color} of runs)trace(g,history,p=>X(p.p),p=>Z(p.p),color,2.2);
    if(!plan.arc)for(const p of plan.points.slice(2,-1))circle(g,X(p),Z(p),4,sea,paper,1.5);
    if(plan.directObstruction){
      const p=plan.directObstruction.point;
      g.save();g.translate(X(p),Z(p));g.rotate(.7854);g.fillStyle=coral;
      g.fillRect(-6,-1.4,12,2.8);g.fillRect(-1.4,-6,2.8,12);g.restore();
    }
  }
  // The crossbar is normal to flight. Its centre and scaled span are
  // derived from the clear aperture, independent of the artwork.
  const labelPositions=[];
  for(const [index,gate] of state.gates.entries()){
    const color=colorOf(gate),x=X(gate),y=Z(gate);
    if(x<2||y<2||x>w-2||y>h-2)continue;
    const passage=plan?.segments.find(s=>s.passage?.gate.code===gate.code)?.passage;
    const vertical=gate.normal==='z',r=Math.max(gate.width*s/2,7);
    g.save();g.translate(x,y);if(!vertical)g.rotate(-Math.PI/2);
    g.strokeStyle=sea;g.lineWidth=5;g.beginPath();
    for(const i of [-1,1]){
      g.moveTo(i*r,-5);g.lineTo(i*r,5);g.moveTo(i*r,0);g.lineTo(i*r*.48,0);
    }
    g.stroke();g.strokeStyle=color;g.lineWidth=2.4;g.stroke();
    if(passage){
      g.scale(1,passage.sign);g.fillStyle=color;
      g.beginPath();g.moveTo(-4,3);g.lineTo(0,-5);g.lineTo(4,3);g.closePath();g.fill();
    }
    g.restore();
    const candidates=[1,-1].flatMap(d=>[[x+d*(Math.min(18,r)+35),y],[x,y+d*20]]);
    const [tx,ty]=candidates.find(([a,b])=>a>28&&a<w-28&&b>11&&b<h-35&&
      !labelPositions.some(([xx,yy])=>Math.abs(a-xx)<62&&Math.abs(b-yy)<23)&&
      [start,target].every(p=>Math.abs(X(p)-a)>42||Math.abs(Z(p)-b)>31))??candidates[0];
    labelPositions.push([tx,ty]);tag(g,(index+1)+'·'+gate.code,tx,ty,color,w,h);
  }
  const badge=(p,text,color,above)=>{
    const x=X(p),z=Z(p);
    if(x<0||x>w||z<0||z>h)return;
    tag(g,text,x,z+((above&&z>=34)||z>h-34?-24:24),color,w,h);
  };
  const x=X(start),z=Z(start);
  circle(g,x,z,9,sea,paper,1.6);
  g.save();g.translate(x,z);g.rotate(-heading*Math.PI/180);g.fillStyle=paper;
  g.beginPath();g.moveTo(0,-6);g.lineTo(-4,4);g.lineTo(0,2);g.lineTo(4,4);g.fill();g.restore();
  badge(start,'A  '+L('起点','Origin'),paper,false);
  const color=goal?amber:coral;
  circle(g,X(target),Z(target),9,sea,color,2);
  circle(g,X(target),Z(target),3,color);
  const ref=AIR_ROUTE_STATIONS.find(b=>b.x===target.x&&b.z===target.z);
  badge(target,goal?(ref?.code??'B')+'  '+goal.ground.y.toFixed(1)+' m':L('无法降落','No landing'),color,true);
  g.fillStyle=paper;g.fillRect(14,h-16,s*tick,2);
  g.fillRect(14,h-20,1,6);g.fillRect(14+s*tick,h-20,1,6);
  tag(g,tick+' m',14+s*tick/2,h-32,paper,w,h);
  tag(g,'← X   Z ↑',w-41,h-18,paper,w,h);
  return {s,w,h,X,Z};
}

export function airChart({canvas,profile,L,pick}){
  let state,shapes,world,pan,screen,drawQueued=false;
  const view={x:0,z:0,span:120},clip=x=>bound(x,-605,605);
  function paint(){
    drawQueued=false;
    if(!state)return;
    const main=ink(canvas),side=ink(profile);
    if(main)screen=planView(main,shapes,view,state,L);
    // The open-route baseline uses a different path coordinate. Its
    // footprint belongs on the map, never on the gated elevation slice.
    if(side)slice(side,world,state.start,state.goal?.ground??{...state.target,y:0},state.plan,
      state.runs.filter(r=>!r.mapOnly),L);
  }
  function queue(){
    if(drawQueued)return;
    drawQueued=true;requestAnimationFrame(paint);
  }
  function fit(all=false){
    if(!state)return;
    const ps=all?[{x:-584,z:-584},{x:584,z:584}]:[state.start,state.target,...state.gates,...(state.plan?.points??[]),
      ...state.runs.filter(r=>r.mapOnly).flatMap(r=>r.plan.points)];
    const xs=ps.map(p=>p.x),zs=ps.map(p=>p.z);
    view.x=(Math.max(...xs)+Math.min(...xs))/2;
    view.z=(Math.max(...zs)+Math.min(...zs))/2;
    view.span=Math.max(state.hop?30:82,1.35*(Math.max(...xs)-Math.min(...xs)),1.55*(Math.max(...zs)-Math.min(...zs)));
    if(all)view.span=1320;
    queue();
  }
  function zoom(factor){
    view.span=bound(view.span*factor,24,1900);queue();
  }
  canvas.onwheel=e=>{
    if(!e.shiftKey&&document.activeElement!==canvas)return;
    e.preventDefault();zoom(e.deltaY<0?.78:1/.78);
  };
  canvas.onpointerdown=e=>{
    if(!screen||!e.isPrimary||e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    pan={x:e.clientX,y:e.clientY,vx:view.x,vz:view.z,drag:false,id:e.pointerId};
  };
  canvas.onpointermove=e=>{
    if(e.pointerId!==pan?.id)return;
    const dx=e.clientX-pan.x,dy=e.clientY-pan.y;
    if(Math.hypot(dx,dy)>5)pan.drag=true;
    if(!pan.drag)return;
    view.x=clip(pan.vx+dx/screen.s);view.z=clip(pan.vz+dy/screen.s);
    queue();
  };
  canvas.onpointerup=e=>{
    if(e.pointerId!==pan?.id)return;
    const tap=!pan.drag;pan=null;
    if(!tap||!state.selectable)return;
    const rect=canvas.getBoundingClientRect(),{w,h,s}=screen;
    const x=view.x-(e.clientX-rect.left-w/2)/s,z=view.z-(e.clientY-rect.top-h/2)/s;
    if(clip(x)!==x||clip(z)!==z)return;
    const station=nearestStation(x,z,s);
    pick(station??{x:+x.toFixed(2),z:+z.toFixed(2)});
  };
  canvas.onlostpointercapture=canvas.onpointercancel=()=>pan=null;
  canvas.onkeydown=e=>{
    if(e.key==='+'||e.key==='=')zoom(.66);
    else if(e.key==='-')zoom(1.5);
    else if(e.key==='Home')fit();
    else if(e.key==='Enter'&&state?.selectable)pick({x:+view.x.toFixed(2),z:+view.z.toFixed(2)});
    else if(e.key==='ArrowUp')view.z=clip(view.z+view.span*.1);
    else if(e.key==='ArrowDown')view.z=clip(view.z-view.span*.1);
    else if(e.key==='ArrowLeft')view.x=clip(view.x+view.span*.1);
    else if(e.key==='ArrowRight')view.x=clip(view.x-view.span*.1);
    else return;
    e.preventDefault();e.stopPropagation();queue();
  };
  const observer=globalThis.ResizeObserver?new ResizeObserver(queue):null;
  observer?.observe(canvas);observer?.observe(profile);
  return {fit,zoom,set(next,reframe=false){
    const first=!state;state={gates:[],...next};
    if(world!==state.world){
      world=state.world;
      shapes=world.boxes.filter(b=>b.kind!=='floor').sort((a,b)=>a.top-b.top)
        .map(box=>({box,points:footprint(box),color:tint(box)}));
    }
    if(first||reframe)fit();else queue();
  },dispose:()=>observer?.disconnect()};
}
export const chartColors={free:'#86c2ff',lead:aqua,baseline:amber,staged:amber,flight:aqua,live:'#b8bdff',finite:amber,guided:aqua,vertical:amber};
