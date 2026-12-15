// Dimensioned, CPU-projected view of what enters the inertia tensor.
// It shares the camera, part IDs, picking and manipulators with the PBR
// viewport. No WebGL context, proxy images or pre-recorded motion required.
import * as T from './vendor/three.module.js';
import {AIRFRAME_PARTS as spec} from './airframe-design.js';
import {dryProperties} from './airframe-mass.js';
import {getLanguage} from './i18n.js';

const V=(...args)=>new T.Vector3(...args);
const up=V(0,1,0);
const tone={core:'#b9daff',tank:'#7f96ff',payload:'#ff9a6a',lift:'#5af1d6',trim:'#8ac5ff',risk:'#ff5668'};
const corner=[-1,1];
const box=[];
for(const y of corner)for(const [x,z] of [[-1,-1],[-1,1],[1,1],[1,-1]])box.push(V(x,y,z).multiplyScalar(.5));
function cylinder(){
  const points=[];
  for(const y of corner)for(let i=0;i<24;i++){
    const a=i*Math.PI/12;
    points.push(V(Math.cos(a),y*.5,Math.sin(a)));
  }
  return points;
}
const rings=cylinder();

// Only front faces receive fill. Fine hidden edges remain visible, useful
// for checking an interior tank in perspective or in a true orthogonal view.
function faces(n,curved=false){
  const bottom=Array.from({length:n},(_,i)=>i);
  const result=[bottom,[...bottom].map(i=>i+n).reverse()];
  for(let i=0;i<n;i++){
    const j=(i+1)%n;
    result.push([i,i+n,j+n,j]);
  }
  if(curved)return result.map(f=>f.reverse());
  return result;
}
const cubeFaces=faces(4),jetFaces=faces(24,true);
const text=(zh,en)=>getLanguage()==='en'?en:zh;
const number=(n,d=2)=>n.toFixed(d);
const colorFor=(entry,selected)=>entry.risk?tone.risk:entry.id===selected?'#fff4ad':tone[entry.kind];

export function createDiagram(canvas){
  const ctx=canvas.getContext('2d',{alpha:false});
  const group=new T.Group(),parts=new Map();
  const cube=new T.BoxGeometry(1,1,1),cyl=new T.CylinderGeometry(1,1,1,24,1);
  const proxy=new T.MeshBasicMaterial();
  const entries=[];
  let dpr=1,w=1,h=1;
  function resize(width,height,ratio){
    dpr=ratio;w=width;h=height;
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  function build(design){
    group.clear();parts.clear();entries.length=0;
    const {envelopes,overlaps}=dryProperties(design);
    const risk=new Set(overlaps.flat());
    const nozzles=new Map(design.nozzles.map(n=>[n.id,n]));
    for(const {id,p,span} of envelopes){
      const part=nozzles.get(id);
      const kind=part?.kind??(id==='core'?'core':'payload');
      const obj=new T.Mesh(part?cyl:cube,proxy);
      obj.position.fromArray(p);obj.userData.partId=id;
      if(part){
        const {radiusM:r,lengthM:l}=spec[kind];
        obj.scale.set(r,l,r);
        obj.quaternion.setFromUnitVectors(up,V().copy(part.direction));
      }else obj.scale.fromArray(span).multiplyScalar(2);
      group.add(obj);parts.set(id,obj);
      entries.push({id,kind,obj,risk:risk.has(id),axis:part?.direction,span});
    }
    const tank=new T.Mesh(cube,proxy);
    tank.scale.copy(spec.tank.size);group.add(tank);
    entries.push({kind:'tank',obj:tank});
  }
  function path(points,stroke,alpha=1,width=1,fill=0){
    if(points.length<2||points.some(p=>!p))return;
    ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
    for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
    if(fill){ctx.closePath();ctx.fillStyle=stroke;ctx.globalAlpha=fill;ctx.fill();}
    ctx.strokeStyle=stroke;ctx.globalAlpha=alpha;ctx.lineWidth=width;ctx.stroke();
  }
  function label(s,p,color,align='left',size=12){
    if(!p)return;
    ctx.font='500 '+size+'px "Consolas", "Microsoft YaHei UI", monospace';
    ctx.textAlign=align;ctx.textBaseline='middle';
    ctx.fillStyle='#081521';ctx.globalAlpha=.86;
    const length=ctx.measureText(s).width;
    ctx.fillRect(p.x-(align==='right'?length:0)-4,p.y-size*.76,length+8,size*1.52);
    ctx.fillStyle=color;ctx.globalAlpha=1;ctx.fillText(s,p.x,p.y);
  }
  function arrow(a,b,color,alpha=1,width=2){
    if(!a||!b)return;
    const dx=b.x-a.x,dy=b.y-a.y,r=Math.hypot(dx,dy);
    if(r<3)return;
    path([a,b],color,alpha,width);
    const f=Math.min(9,r*.36)/r;
    const tip=sign=>({x:b.x-f*(dx-sign*.46*dy),y:b.y-f*(dy+sign*.46*dx)});
    path([tip(-1),b,tip(1)],color,alpha,1,alpha);
  }
  function partFace(points,face,color,selected,round){
    const pts=face.map(i=>points[i]);
    if(pts.some(p=>!p))return;
    const [a,b,c]=pts;
    const front=(b.x-a.x)*(c.y-a.y)<(b.y-a.y)*(c.x-a.x);
    const side=round&&pts.length===4;
    const strength=(selected?.85:.58)*(side?.36:1);
    path(pts,color,front?strength:.2*strength,selected?1.6:1,front?(selected?.21:.12):.015);
  }
  function draw({project,camera,root,axes,selected,t,rows,other,pointA,view}){
    ctx.globalAlpha=1;ctx.fillStyle='#0d1b28';ctx.fillRect(0,0,w,h);
    const large=w>560&&h>360;
    const centre=root.position;
    const absolute=loc=>project(V().copy(loc));
    const frame=loc=>project(V().copy(loc).applyQuaternion(root.quaternion).add(centre));
    const vGrid=(u,v)=>view==='side'?V(0,v,u):view==='rear'?V(u,v,0):V(u,0,v);
    // Grid anchored to the fixed world plane, spaced in 0.25 m increments.
    for(let k=-16;k<=16;k++){
      const color=k===0?'#5a829e':'#55768d';
      const alpha=k===0?.65:k%4===0?.36:.12;
      path([-4,4].map(i=>project(vGrid(k/4,i))),color,alpha);
      path([-4,4].map(i=>project(vGrid(i,k/4))),color,alpha);
    }
    function trail(samples,color){
      let slice=[];
      for(const s of samples??[]){
        const p=absolute(s.position);
        if(p)slice.push(p);
        else{path(slice,color,.9,2);slice=[];}
      }
      path(slice,color,.9,2);
    }
    trail(other,'#72e6e8');trail(rows,'#ff916a');
    if(pointA){
      const point=absolute(pointA.position);
      if(point){ctx.globalAlpha=1;ctx.fillStyle='#72e6e8';ctx.beginPath();ctx.arc(point.x,point.y,4,0,2*Math.PI);ctx.fill();}
    }
    const order=entries.map(entry=>({...entry,z:entry.obj.getWorldPosition(V()).applyMatrix4(camera.matrixWorldInverse).z}));
    order.sort((a,b)=>a.z-b.z);
    const origin=project(centre);
    for(const item of order){
      if(!item.id||item.kind==='core')continue;
      const l=item.obj.getWorldPosition(V());
      const p=project(l),color=colorFor(item,selected);
      if(item.id===selected||item.risk)ctx.setLineDash([4,4]);
      path([origin,p],color,item.id===selected?.9:.26,1.3);
      ctx.setLineDash([]);
    }
    for(const entry of order){
      const {obj,id,kind,axis}=entry,active=id===selected;
      const color=colorFor(entry,selected);
      const points=(axis?rings:box).map(p=>project(p.clone().applyMatrix4(obj.matrixWorld)));
      for(const face of axis?jetFaces:cubeFaces)partFace(points,face,color,active,!!axis);
      const part=project(obj.getWorldPosition(V()));
      if(entry.risk&&axis){
        const bound=box.map(p=>frame(p.clone().multiply(V().fromArray(entry.span)).multiplyScalar(2).add(obj.position)));
        ctx.setLineDash([2,4]);
        for(const f of cubeFaces)path([...f,f[0]].map(i=>bound[i]),tone.risk,.8);
        ctx.setLineDash([]);
      }
      if(axis){
        const data=t?.nozzles.find(n=>n.id===id);
        const frac=data?.forceN/Math.max(1,spec[kind].thrustN);
        if(axes||active||frac>.005){
          const size=data?.health===0?.35:data?.forceN>0?.15+.85*frac:.47;
          const end=frame(obj.position.clone().addScaledVector(axis,size));
          arrow(part,end,data?.health===0?tone.risk:color,!data||data.forceN>0?.98:.45,1.9);
        }
      }
      if(id&&part&&active){
        const pos=obj.position;
        const x=part.x>w/2?part.x-32:part.x+32,y=part.y-33;
        path([part,{x,y}],color,.85);
        if(large)label(id+'  ['+[pos.x,pos.y,pos.z].map(n=>number(n)).join(', ')+'] m',
          {x,y:y-8},color,part.x>w/2?'right':'left');
      }
    }
    ctx.globalAlpha=1;
    if(large){
      label(text('质量模型','Mass model')+'  /  '+text('网格','Grid')+' 0.25 m',{x:22,y:78},'#a4bfd0');
      let y=100;
      for(const [kind,name] of [['tank',text('气体','Air')],['payload',text('载荷','Load')],['lift',text('升力','Lift')],['trim',text('姿控','Trim')]]){
        ctx.fillStyle=tone[kind];ctx.fillRect(22,y-3,9,6);
        label(name,{x:39,y},tone[kind]);y+=19;
      }
      if(order.some(d=>d.risk))label(text('包围盒相交','Box overlap'),{x:22,y:y+8},tone.risk);
    }
    if(t)label('Y  '+number(t.position.y)+' m',{x:w-20,y:h-68},'#d2ebff','right');
  }
  function dispose(){group.clear();parts.clear();cube.dispose();cyl.dispose();proxy.dispose();}
  return {group,parts,build,resize,draw,dispose};
}
