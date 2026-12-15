import * as T from './vendor/three.module.js';
import {packagingEnvelope} from './packaging-envelope.js';

const groups=[
  ['前舱','Front',['nose','cowl']],
  ['右座舱','Right bay',['cabin']],
  ['后舱','Rear',['bulkhead','tail']]
];
const colours={within:'#76e9dd',uncertain:'#ffd398',exceeds:'#ff7967'};
const volume=(v,d=0)=>v.toFixed(d)+' L';
const zoneLabel=(zone,lang)=>({
  wheel:lang('轮组运动区','wheel travel'),
  seat:lang('乘员区','seating'),
  axle:lang('车轴区','axle clearance'),
  bay:lang('设备舱','equipment bays')
}[zone]);
const gas=(kind,lang)=>({
  adiabatic:lang('理想气体 · 绝热近似','Ideal · adiabatic approximation'),
  isothermal:lang('理想气体 · 等温','Ideal · isothermal'),
  ideal50:lang('理想绝热 · 50 bar','Ideal insulated · 50 bar'),
  heos:lang('干空气 HEOS','Dry air HEOS')
}[kind]);

// Find the occupied level for an exact fraction of the union of disjoint
// boxes. Splitting around a lift unit means a linear height ratio is wrong.
function level(blocks,target){
  let low=Math.min(...blocks.map(b=>b.lo[1])),high=Math.max(...blocks.map(b=>b.hi[1]));
  for(let i=0;i<32;i++){
    const mid=(low+high)/2;
    let filled=0;
    for(const {lo,hi} of blocks){
      const depth=Math.max(0,Math.min(hi[1],mid)-lo[1]);
      filled+=1000*depth*(hi[0]-lo[0])*(hi[2]-lo[2]);
    }
    if(filled<target)low=mid;else high=mid;
  }
  return (low+high)/2;
}

function overlay(scene){
  const root=new T.Group();
  root.name='Workshop / gross volume diagnostic';scene.add(root);
  const unit=new T.BoxGeometry(),edges=new T.EdgesGeometry(unit);
  const edge=new T.LineBasicMaterial({color:0xe6faff,transparent:true,opacity:.8,depthTest:false,depthWrite:false,toneMapped:false});
  const fill=new T.ShaderMaterial({
    uniforms:{ink:{value:new T.Color()},hatch:{value:0}},
    transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
    vertexShader:`
      varying float brightness;
      void main(){
        brightness=normal.y>.5?1.:(normal.x!=0.?.76:.55);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 ink;
      uniform float hatch;
      varying float brightness;
      void main(){
        float phase=sin(.51*(gl_FragCoord.x+gl_FragCoord.y));
        float line=smoothstep(.56,.95,phase);
        gl_FragColor=vec4(ink*brightness,.46+hatch*line*.29);
        #include <colorspace_fragment>
      }`
  });
  function place(mesh,{lo,hi},top){
    mesh.position.set((lo[0]+hi[0])/2,(lo[1]+top)/2,(lo[2]+hi[2])/2);
    mesh.scale.set(hi[0]-lo[0],top-lo[1],hi[2]-lo[2]);
    root.add(mesh);
  }
  function draw(bays,bound,ratio,status){
    root.clear();
    fill.uniforms.ink.value.set(colours[status]);
    fill.uniforms.hatch.value=status==='exceeds'?1:0;
    const upper=bound==='outer';
    for(const bay of bays){
      const pieces=bay[bound];
      const y=level(pieces,Math.min(1,ratio)*(upper?bay.maxLitres:bay.minLitres));
      for(const block of pieces){
        const frame=new T.LineSegments(edges,edge);frame.renderOrder=3;
        const top=block.hi[1];
        place(frame,block,top);
        if(block.lo[1]<y)place(new T.Mesh(unit,fill),block,Math.min(y,top));
      }
    }
  }
  function dispose(){
    scene.remove(root);root.clear();
    for(const item of [unit,edges,edge,fill])item.dispose();
  }
  return {root,draw,dispose};
}

// Stage overlays live outside the authored car. PNG/WebM show the physical
// volume blocks. GLB carries the measurements in extras, never as hardware.
export function createPackagingStudy(scene,lang,refresh,show){
  const el=id=>document.getElementById(id),labels=el('space-labels');
  const volumes=overlay(scene),projected=new T.Vector3(),anchors=[];
  volumes.root.visible=false;
  let report,source,telemetry,bound='outer',result;
  function update(params,t,twin){
    source=params;telemetry=t;report=packagingEnvelope(params,{twoSeat:twin});draw();
  }
  function draw(){
    if(!report)return;
    const p=report,upper=bound==='outer';
    const available=upper?p.maxLitres:p.minLitres;
    const ratio=p.tankLitres/available;
    const status=ratio>1?'exceeds':p.status;
    result={...p,selected:bound,selectedLitres:available,selectedRatio:ratio,colour:colours[status],
      gasModel:source.gasModel,dryKg:source.dryMass,wetKg:telemetry.mass,gasKg:telemetry.gasMass,
      scope:'Gross geometric comparison. No allowance for shell thickness, service space, lines or strength. Accessories are illustrative.'};
    el('space').style.setProperty('--fit',result.colour);
    el('space').dataset.status=status;
    el('space-size').textContent=volume(p.tankLitres)+' / '+volume(available);
    el('space-fraction').textContent=(100*ratio).toFixed(1)+'%';
    el('space-meter').style.width=100*Math.min(1,ratio)+'%';
    el('space-range').textContent=lang('毛空间估计 ','Gross estimate ')+p.minLitres.toFixed(0)+'–'+volume(p.maxLitres);
    el('space-outcome').textContent=p.status==='exceeds'?
      lang('超出宽松估计约 '+volume(p.excessLitres)+'，仅作动力学假设。','About '+volume(p.excessLitres)+' over the upper estimate. Dynamics study only.'):
      p.status==='uncertain'?
        lang('紧凑估计下缺约 '+volume(p.tankLitres-p.minLitres)+'，能否安装仍不确定。','About '+volume(p.tankLitres-p.minLitres)+' over the tight estimate. Fit remains uncertain.'):
        lang('需求低于两种估计，仍需检查实际安装空间。','Within both estimates. Physical fit remains unverified.');
    const bench=p.supplyMode==='bench';
    el('space-gas').textContent=(bench?lang('外部补气','External'):lang('有限储气','Onboard'))+' · '+gas(source.gasModel,lang);
    el('space-supply').textContent=bench?
      lang('外供工况保留车载初始储气与质量。外部气源不占舱。','The initial onboard charge and mass remain. The external source is offboard.'):
      lang('有限气源，按车载初始充气状态计重。','Initial mass includes the finite onboard charge.');
    el('space-wet').textContent=telemetry.mass.toFixed(1)+' kg';
    el('space-dry').textContent=source.dryMass.toFixed(1)+' kg';
    el('space-charge').textContent=telemetry.gasMass.toFixed(1)+' kg';
    el('space-seat').value=p.twoSeat?'two-seat':'experimental';
    el('space-bound').value=bound;
    const warning=el('space-warning');
    const zones=new Set(p.payload.map(v=>v.zone).filter(Boolean));
    const names=[...zones].map(z=>zoneLabel(z,lang)).join(lang('、',', '));
    warning.hidden=!zones.size;
    warning.textContent=zones.size?lang('载荷质点进入'+names+'，请对照挂点。','Payload centres enter '+names+'. Check the mounts.'):'';
    dimensions(p.bays);
    volumes.draw(p.bays,bound,ratio,status);
    labels.replaceChildren();anchors.length=0;
    for(const [zh,en,ids] of groups){
      const bays=p.bays.filter(b=>ids.includes(b.id));
      if(!bays.length)continue;
      const litres=bays.reduce((n,b)=>n+(upper?b.maxLitres:b.minLitres),0);
      const item=document.createElement('span'),value=document.createElement('strong');
      value.textContent=volume(litres);item.append(lang(zh,en),value);
      const points=bays.map(bay=>{
        const {lo,hi}=boundsOf(bay[bound]),leader=document.createElement('i');
        item.append(leader);
        return {center:new T.Vector3((lo[0]+hi[0])/2,hi[1],.5*(lo[2]+hi[2])),leader};
      });
      labels.append(item);anchors.push({item,points});
    }
    refresh();
  }
  function boundsOf(boxes){
    const keys=[0,1,2];
    return {lo:keys.map(i=>Math.min(...boxes.map(b=>b.lo[i]))),
      hi:keys.map(i=>Math.max(...boxes.map(b=>b.hi[i])))};
  }
  function dimensions(bays){
    const list=el('space-dimensions');list.replaceChildren();
    const names={nose:lang('前端','Nose'),cowl:lang('前围','Cowl'),cabin:lang('右座','Cabin'),
      bulkhead:lang('后隔板','Aft'),tail:lang('尾舱','Tail')};
    for(const bay of bays){
      const row=document.createElement('tr'),{lo,hi}=boundsOf(bay[bound]);
      const mm=hi.map((v,i)=>Math.round((v-lo[i])*1000)).join(' × ');
      const size=bound==='inner'?bay.minLitres:bay.maxLitres;
      for(const text of [names[bay.id],mm,volume(size,1)]){
        const value=document.createElement('td');value.textContent=text;row.append(value);
      }
      list.append(row);
    }
  }
  el('space-bound').onchange=e=>{bound=e.target.value;draw();show();};
  function visible(on){
    volumes.root.visible=on;labels.hidden=!on;
  }
  function project(camera,hidden){
    labels.hidden=!volumes.root.visible||hidden;if(labels.hidden)return;
    const width=labels.clientWidth,height=labels.clientHeight;
    // One leader per physical box. No callout should point at a spring
    // between two bays. Spread captions in screen space on narrow phones.
    const top=Math.max(80,.21*height),shown=[];
    for(const a of anchors){
      let x=0,count=0;
      for(const p of a.points){
        const v=projected.copy(p.center).project(camera);
        p.x=.5*width*(1+v.x);p.y=.5*height*(1-v.y);
        p.leader.hidden=Math.abs(v.z)>1||p.x<5||p.x>width-5||p.y<=top||p.y>height-54;
        if(!p.leader.hidden){x+=p.x;count++;}
      }
      a.item.hidden=!count;
      if(count){a.x=x/count;shown.push(a);}
    }
    shown.sort((a,b)=>a.x-b.x);
    const margin=width>440?59:44,step=Math.min(2*margin+7,(width-2*margin)/Math.max(1,shown.length-1));
    let last=margin-step;
    for(const [i,{item,x,points}] of shown.entries()){
      const left=Math.min(width-margin-step*(shown.length-1-i),Math.max(last+step,x));
      last=left;item.style.left=left+'px';item.style.top=top+'px';
      for(const {leader,x,y} of points){
        if(leader.hidden)continue;
        leader.style.height=Math.hypot(x-left,y-top)+'px';
        leader.style.transform='rotate('+Math.atan2(left-x,y-top)+'rad)';
      }
    }
  }
  return {update,draw,visible,project,dispose:volumes.dispose,snapshot(){return result;}};
}
