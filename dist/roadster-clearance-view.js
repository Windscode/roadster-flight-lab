import {scanMotion,createClearanceProbe} from './roadster-clearance.js';
import {createClearanceOverlay} from './roadster-clearance-overlay.js';
import {roadsterSilhouette} from './roadster-silhouette.js';
import {MOUNT_FIELDS} from './assembly.js';

const $=id=>document.getElementById('motion-'+id);
function write(id,text){
  if($(id).textContent!==text)$(id).textContent=text;
}
const gapText=v=>v===0?'0.0 mm':(v<0?'−':'+')+(Math.abs(v)<.00005?'<0.1':Math.abs(v*1000).toFixed(1))+' mm';
const angle=v=>(v>0?'+':'')+(v*180/Math.PI).toFixed(1)+'°';
const where={FR:['右前','Front right'],FL:['左前','Front left'],RR:['右后','Rear right'],RL:['左后','Rear left']};
const parts={
  'jet':['喷口','Outlet'],'wheel':['轮组预留区','Wheel envelope'],'tray':['底板截面','Tray section'],
  'rail':['底板边梁','Tray rail'],'pushrod':['推杆','Pushrod'],'tie':['转向杆','Toe link'],'halfshaft':['半轴','Half-shaft'],
  'upper-fore':['上臂前支','Upper fore'],'upper-aft':['上臂后支','Upper aft'],
  'lower-fore':['下臂前支','Lower fore'],'lower-aft':['下臂后支','Lower aft']
};

function scan(input,progress,complete,error){
  let worker,timer,cancelled=false;
  const stop=()=>{cancelled=true;worker?.terminate();clearTimeout(timer);};
  const receive=({done,value,error:message})=>{
    if(cancelled)return;
    if(message||done){
      stop();
      if(message)error(message);else complete(value);
    }else progress(value);
  };
  function fallback(){
    // Older engines may support WebGL but disallow module workers. Schedule
    // one row at a time and retain the same cancellation and numeric path.
    worker?.terminate();
    const run=scanMotion(input);
    const next=()=>{
      if(cancelled)return;
      try{receive(run.next());}
      catch(e){receive({error:e.message});}
      if(!cancelled)timer=setTimeout(next,0);
    };
    timer=setTimeout(next,0);
  }
  try{
    worker=new Worker(new URL('./roadster-clearance-worker.js',import.meta.url),{type:'module'});
    worker.onmessage=event=>receive(event.data);
    worker.onerror=event=>{event.preventDefault();if(!cancelled)fallback();};
    worker.postMessage(input);
  }catch{fallback();}
  return stop;
}

function nearest(values,x){
  let i=0;
  for(let k=1;k<values.length;k++)if(Math.abs(values[k]-x)<Math.abs(values[i]-x))i=k;
  return i;
}
const fix=(n,size)=>Math.max(0,Math.min(size-1,n));
function heatmap(canvas,select){
  let grid,lengths,columns;
  const ctx=canvas.getContext('2d'),{width:w,height:h}=canvas;
  let ix=0,iy=0;
  function choose(x,y){
    if(!grid)return;
    ix=fix(x,columns.length);iy=fix(y,lengths.length);
    select(lengths[iy]/1000,columns[ix]);
  }
  function move(e){
    if(!grid)return;
    const r=canvas.getBoundingClientRect();
    choose(Math.floor(columns.length*(e.clientX-r.left)/r.width),Math.floor(lengths.length*(e.clientY-r.top)/r.height));
  }
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);move(e);};
  canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))move(e);};
  canvas.onkeydown=e=>{
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(delta){e.preventDefault();choose(ix+delta[0],iy+delta[1]);}
  };
  return (scan,row,pose)=>{
    if(!row.grid)return;
    grid=row.grid;lengths=scan.lengths;
    columns=row.id.startsWith('F')?scan.steering:[0];
    ix=nearest(columns,pose.steerRad);iy=nearest(lengths,1000*pose.lengthM);
    const dx=w/columns.length,dy=h/lengths.length;
    ctx.clearRect(0,0,w,h);
    for(let k=0;k<grid.length;k++){
      const v=grid[k],intensity=Math.min(1,Math.sqrt(Math.abs(v)/.04));
      ctx.fillStyle=v<=0?'hsl(16 82% '+(67-29*intensity)+'%)':'hsl(175 47% '+(54-32*intensity)+'%)';
      const left=(k%columns.length)*dx,top=Math.floor(k/columns.length)*dy;
      ctx.fillRect(left,top,dx-1.6,dy-1.6);
      if(v<=0){
        ctx.fillStyle='rgba(255,230,209,.72)';
        ctx.fillRect(left+3,top+3,4,dy-7);
      }
    }
    const x=nearest(columns,row.best.steerRad),y=nearest(lengths,1000*row.best.lengthM);
    ctx.fillStyle='#10161f';
    ctx.beginPath();ctx.arc((x+.5)*dx-1,(y+.5)*dy-1,5,0,2*Math.PI);ctx.fill();
    ctx.lineWidth=3;ctx.strokeStyle='#ffffff';
    ctx.strokeRect(ix*dx+1,iy*dy+1,dx-3.5,dy-3.5);
  };
}

// A temporary installation changes only the workshop's four lift mounts.
// The source setup is kept in memory and can be restored without re-reading
// or writing local storage. Imported off-grid values remain selectable.
function createFitEditor(pair,apply,restore){
  const fields=new Map();
  for(const [key,name] of Object.entries({
    liftArmX:['横臂 X','Half-span X'],liftArmZ:['纵臂 Z','Half-length Z'],
    liftCantXDeg:['横向倾角','Lateral tilt'],liftCantZDeg:['纵向倾角','Longitudinal tilt']
  })){
    const label=document.createElement('label'),caption=document.createElement('span');
    const input=document.createElement('select');
    input.id='motion-'+key;
    fields.set(key,{caption,input,name});
    label.append(caption,input);$('inputs').append(label);
  }
  function fill(layout){
    for(const [key,{input}] of fields){
      const {min,max,step,unit}=MOUNT_FIELDS[key];
      const values=new Set([layout[key]]);
      for(let i=0;i<=Math.round((max-min)/step);i++)values.add(Number((min+i*step).toFixed(4)));
      input.replaceChildren(...[...values].sort((a,b)=>a-b).map(value=>{
        const item=document.createElement('option');
        item.value=String(value);item.selected=layout[key]===value;
        item.textContent=(unit==='m'&&value===Number(value.toFixed(2))?value.toFixed(2):value)+' '+unit;
        return item;
      }));
    }
  }
  $('apply').onclick=()=>apply(Object.fromEntries([...fields].map(([key,{input}])=>[key,Number(input.value)])),false);
  $('example').onclick=()=>apply({liftArmX:.59,liftArmZ:1.07,liftCantXDeg:0,liftCantZDeg:0},true);
  $('restore').onclick=restore;
  function localized(layout){
    const fitted=layout?.design==='trial';
    $('trial').hidden=!fitted;
    write('source',pair('临时试装 · ','Trial · ')+(layout?.source==='draft'?pair('基于草稿','from draft'):pair('基于标准车','from standard')));
    write('restore',pair('恢复原构型','Restore setup'));
    write('fit-title',pair('临时试装喷口','Try a different outlet layout'));
    for(const {caption,name} of fields.values())caption.textContent=pair(...name);
    write('local',pair('仅更改当前工坊，关闭页面后失效。草稿和驾驶构型保持原样。',
      'Changes apply to this workshop tab only. Saved setups and driving are unaffected.'));
    write('apply',pair('试装并扫查','Fit and scan'));
    write('example',pair('短纵臂示例','Short-arm example'));
    write('example-hint',pair('示例采用 0.59 / 1.07 m 和零倾角。试试右前轮直行、右打满和中间角度，比较喷口间隙。',
      'The example uses 0.59 / 1.07 m and zero tilt. Compare straight ahead, full right and mid-steer at the right front outlet.'));
  }
  return {fill,localized};
}

export function createClearanceStudy({scene,car,thrust,spec,pair,refresh,setPose,aim,readLayout,reload,trial,restore}){
  const overlay=createClearanceOverlay(scene,car);
  const names=key=>(key.includes('/')?key.split('/'):['jet',key]).map(k=>pair(...parts[k]));
  const drawGrid=heatmap($('grid'),(m,a)=>setPose(m,a));
  const probes=new Map();
  let active=false,stop,report,previous,ports,current,selected,requested,reframe=false;
  let expand=false,solo=false,progress=0,failed=false,manual=false,layout;
  const fit=createFitEditor(pair,(values,example)=>{
    if(example){
      manual=true;
      requested={id:'FR',key:'wheel'};
    }else manual=true;
    if(trial(values)){
      $('fit').open=false;expand=false;
      document.getElementById('sheets').scrollTop=0;
    }
  },()=>{manual=true;restore();});
  const map=$('map');
  map.innerHTML=roadsterSilhouette()+'<circle r="31" fill="#66f8df47" stroke="#84ffec" stroke-width="6"/><circle r="12" fill="#99fff1"/>';
  const marker=[...map.querySelectorAll('circle')];
  const pressed=(el,state)=>el.setAttribute('aria-pressed',String(state));

  function live(r){
    const port=ports.find(p=>p.id===r.id);
    current=r;
    overlay.update(r,port);
    const heading=names(r.key);
    write('a',heading[0]);write('b',heading[1]);
    write('corner',r.id+' · '+pair(...where[r.id]));
    write('gap',gapText(r.gapM));
    $('gap').dataset.hit=r.gapM<=0;
    $('near').hidden=Math.abs(r.gapM)>=.001;
    write('near',pair('接近零间隙，网格细节和采样位置可能改变读数符号。','Near zero. A different mesh or sample position can change the sign.'));
    const steer=pair('中心 ','Steer ')+angle(r.steerRad);
    const length=Math.round(r.lengthM*1000)+' mm';
    const pose=length+' · '+steer+' · '+pair('轮 ','Wheel ')+angle(r.wheelAngleRad);
    write('pose',selected.fixed?pair('固定件 · 与悬架姿态无关','Fixed geometry'):pose);
    for(const dot of marker){
      dot.setAttribute('cx',-100*r.a[0]);dot.setAttribute('cy',-100*r.a[2]);
    }
    if(!selected.fixed){
      const label=length+' · '+angle(r.steerRad)+' · '+gapText(r.gapM);
      write('current',label);$('current').dataset.hit=r.gapM<=0;
      $('grid').setAttribute('aria-label',pair('悬架长度与中心转角。方向键切换姿态。','Travel and centre steer. Use arrow keys to change pose. ')+label);
      drawGrid(report,selected,r);
    }
    refresh();
  }

  function focus(row){
    selected=requested=row;
    setPose(row.best.lengthM,row.best.steerRad);
    current=row.best;reframe=true;draw();
  }
  function list(){
    const {id,key}=selected;
    const cornerRows=report.rows.filter(row=>row.id===id);
    const items=expand?cornerRows:cornerRows.slice(0,3);
    if(!expand&&!items.includes(selected))items[2]=selected;
    const makeButton=(attr,value,caption,on)=>{
      const btn=document.createElement('button');
      btn.dataset[attr]=value;btn.textContent=caption;
      pressed(btn,on);
      return btn;
    };
    $('wheels').replaceChildren(...['FL','FR','RL','RR'].map(corner=>{
      const items=report.rows.filter(row=>row.id===corner);
      const count=items.filter(row=>row.best.gapM<=0).length;
      const short=pair(where[corner][0],corner),name=pair(...where[corner]);
      const b=makeButton('corner',corner,short+(count?' · '+count:''),corner===id);
      b.dataset.hit=count>0;
      b.setAttribute('aria-label',name+' · '+count+pair(' 对重叠',' overlapping pairs'));
      b.onclick=()=>{
        manual=true;
        focus(items.find(row=>row.key===key)??items[0]);
        $('wheels').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
      };
      return b;
    }));
    $('list').replaceChildren(...items.map(row=>{
      const title=names(row.key).join(' / ');
      const b=makeButton('pair',row.key,title,row.key===key);
      const gap=document.createElement('span');
      gap.textContent=gapText(row.best.gapM);gap.dataset.hit=row.best.gapM<=0;
      b.append(gap);
      b.onclick=()=>{
        manual=true;focus(row);
        $('list').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
      };
      return b;
    }));
    write('all',expand?pair('收起列表','Show less'):pair('查看全部 ','All ')+cornerRows.length+pair(' 对',' pairs'));
    $('all').setAttribute('aria-expanded',String(expand));
    write('solo',solo?pair('显示整车','Show context'):pair('只看这一对','Isolate pair'));
    pressed($('solo'),solo);
  }

  function intervals(){
    $('intervals').hidden=!selected.slice;
    if(!selected.slice)return;
    const {axis,bands}=selected.slice,front=axis==='steerRad';
    const poseText=r=>front?angle(r.steerRad):Math.round(r.lengthM*1000)+' mm';
    const heading=front?Math.round(selected.best.lengthM*1000)+' mm · '+pair('重叠角度，按 0.005 rad 采样','Overlap at 0.005 rad steps'):
      pair('悬架重叠区间，按 1 mm 采样','Travel overlap at 1 mm steps');
    write('axis',heading);
    $('bands').replaceChildren(...bands.map(band=>{
      const group=document.createElement('div');
      const button=(key,caption)=>{
        const b=document.createElement('button'),p=band[key];
        b.dataset.edge=key;b.disabled=!p;
        b.textContent=caption??poseText(p);
        if(p){
          b.title=poseText(p)+' · '+gapText(p.gapM);
          b.setAttribute('aria-label',b.title);
          b.onclick=()=>setPose(p.lengthM,p.steerRad);
        }
        return b;
      };
      group.append(button('before',pair('前一步','Prev')),button('first'),'–',button('last'),button('after',pair('后一步','Next')));
      return group;
    }));
  }
  function details(){
    const {id,key,best,reference,fixed}=selected;
    const prior=previous?.rows.find(r=>r.id===id&&r.key===key);
    $('comparison').hidden=!prior;
    if(prior)write('comparison',pair('同一对上次的最小值 ','Previous pair minimum ')+gapText(prior.best.gapM)+
      pair('，本次变化 ',' · Change ')+gapText(best.gapM-prior.best.gapM));
    $('matrix').hidden=fixed;
    const rear=id[0]==='R';
    if(!fixed){
      write('heading',pair('当前','Now'));
      write('min-angle',rear?'':pair('右 ','R ')+angle(report.steering[0]));
      write('centre',rear?pair('后轮无转向','Unsteered rear axle'):pair('中心转角','Centre steer'));
      write('max-angle',rear?'':pair('左 ','L ')+angle(report.steering.at(-1)));
      write('negative',pair('重叠','Overlap'));write('positive',pair('有间隙','Gap'));
      write('reference',pair('基准 ','Base ')+gapText(reference));
      write('minimum',pair('最小 ','Min ')+gapText(best.gapM));
      $('minimum').dataset.hit=best.gapM<=0;
      intervals();
    }
    const method=key==='tray'?pair('在未开孔底板高度量取截面点到边界的横向距离。','In-plane distance from sampled crossings to the uncut tray edge.'):
      key==='rail'?pair('喷口三角面与圆形边梁的间隙，安装后固定。','Fixed gap from outlet triangles to the round rail.'):
      key==='wheel'?pair('喷口网格边采样，轮圈内也预留空间。','Outlet edge samples against a solid wheel envelope.'):
      pair('杆体按等径圆杆估算，不含接头。','Nominal round rods exclude joint collars.');
    write('detail',(fixed?'':pair('拖动色图查看姿态。白框指示当前值，黑点标记最小值附近。','Drag to change pose. White frame marks the current cell, dot marks the minimum. '))+method);
    write('assumptions',pair('扫查方法与边界','Method and limits'));
    write('configuration',pair('升力喷口横臂 / 纵臂 ','Lift arms X / Z ')+layout.liftArmX+' / '+layout.liftArmZ+
      ' m · '+layout.liftCantXDeg+'° / '+layout.liftCantZDeg+'° · '+car.quality);
    write('protocol',pair('基准为 287 mm、直行。粗扫每 10 mm 和 0.07 rad 取样，随后在各对最小值附近逐步细化到 1 mm 和 0.005 rad。前轮使用阿克曼转角，后轮不转向。共测量 ',
      'Reference 287 mm, straight ahead. Scan every 10 mm and 0.07 rad, then refine near each pair minimum to 1 mm and 0.005 rad. Front wheels follow Ackermann geometry. Tested ')+
      report.poseCount+pair(' 个车角姿态。',' corner poses.'));
    write('limitations',pair('负值表示进入预留区或杆体的深度，不能直接作为改装位移。离散扫查可能漏掉接触，不含管线、挠曲或受力校核。在车辆改装保存新草稿后，可重新读取草稿复核。',
      'Negative gaps indicate overlap with a reserved shape. They do not give a required adjustment. Samples can miss contacts. Lines, flex and loads are excluded. Save in Car setup, then reload the draft to compare.'));
  }

  function draw(){
    fit.localized(layout);
    write('title',active?pair('返回空间估算','Back to bay estimates'):pair('扫查运动间隙','Scan moving clearances'));
    document.getElementById('export-clearance').textContent=pair(
      '检查标记仅进入图像和视频。GLB 保留当前机构和间隙数据，独立显示不影响模型。状态 JSON 含完整网格。',
      'Overlays appear in images and video. GLB includes the mechanism and gap data regardless of isolation. State JSON includes the full grid.');
    if(!active)return;
    $('results').hidden=!report;
    $('progress').hidden=!!report||failed;
    $('retry').hidden=!!stop;
    write('retry',layout?.design==='draft'?pair('重读草稿','Reload draft'):pair('重新扫查','Rescan'));
    if(!report){
      $('summary').dataset.hit=failed;
      write('summary',failed?pair('扫查失败，请重新尝试。','Scan failed. Try again.'):
        pair('扫查四轮机构 ','Scanning four corners ')+Math.round(progress*100)+'%');
      $('progress').value=progress;
      return;
    }
    const hits=report.rows.filter(row=>row.best.gapM<=0).length;
    $('summary').dataset.hit=!!hits;
    write('summary',hits?hits+' / '+report.rows.length+pair(' 对出现重叠',' pairs overlap'):
      pair('抽查 '+report.rows.length+' 对未见重叠','No overlap in '+report.rows.length+' pairs sampled'));
    list();details();
    if(current)live(current);
  }

  function cancel(){
    stop?.();stop=null;
    overlay.root.visible=false;$('hud').hidden=true;
    progress=0;failed=false;reframe=false;
  }
  function invalidate(){
    if(report)previous=report;
    cancel();
    probes.clear();ports=null;report=selected=current=null;
    layout=readLayout();fit.fill(layout);draw();
  }
  function begin(){
    thrust.update(car);
    ports=thrust.ports;
    stop=scan({ports,spec},v=>{
      progress=v.done;
      $('progress').value=progress;
      write('summary',pair('扫查四轮机构 ','Scanning four corners ')+Math.round(progress*100)+'%');
    },result=>{
      stop=null;report=result;
      const kept=manual&&requested&&report.rows.find(r=>r.id===requested.id&&r.key===requested.key);
      focus(kept||report.rows[0]);
    },()=>{
      stop=null;failed=true;draw();
    });
    draw();
  }
  function update(lengthM,steerRad){
    if(!active)return;
    if(!report){
      if(!stop&&!failed)begin();
      return;
    }
    const {id,key}=selected;
    if(selected.fixed){
      const w=car.wheels.find(item=>item.id===id).assembly;
      live({...selected.best,lengthM,steerRad,wheelAngleRad:w.rotation.y,centre:w.position.toArray()});
    }else if(current?.id===id&&current.key===key&&Math.abs(current.lengthM-lengthM)<1e-10&&Math.abs(current.steerRad-steerRad)<1e-10){
      if(!overlay.root.visible)live(current);
    }else{
      if(!probes.has(id))probes.set(id,createClearanceProbe(ports.find(p=>p.id===id),spec));
      live(probes.get(id).pose(lengthM,steerRad)(key));
    }
    if(reframe){reframe=false;aim(overlay.closeup());}
  }
  function visible(show){
    active=show;
    $('study').hidden=!show;
    $('open').setAttribute('aria-expanded',String(show));
    document.getElementById('space').classList.toggle('scanning',show);
    document.getElementById('export-clearance').hidden=!show;
    if(!show)cancel();
    draw();
  }
  function snapshot(withGrid=false,repeat=false){
    if(!active||!report)return null;
    // The turntable fixes the entire mechanism. Refer subsequent frames
    // back to the first scan instead of cloning all 52 pairs every frame.
    if(repeat)return {schema:'roadster.motion-clearance',version:1,scanAtFrame:0,isolated:solo,current};
    return {schema:'roadster.motion-clearance',version:1,
      basis:'Metres and radians in the vehicle frame. Same suspension length at each corner. Fixed pairs use the reference pose.',
      method:'10 mm x 70 mrad grid plus reference, local 1 mm x 5 mrad refinement. Triangle to nominal link capsules, uncut tray section, outlet edges at up to 4 mm pitch against solid wheel cylinders.',
      scope:'Sampled minima. Negative values are signed shape gaps, not prescribed displacements. No proof of continuous clearance. Collars, pipes, deflection and strength excluded.',
      layout,isolated:solo,current,selected:selected.best,poseCount:report.poseCount,quality:car.quality,
      reference:{lengthM:.287,steerRad:0},lengthsMm:report.lengths,steeringRad:report.steering,
      gridOrder:'Length rows and centre-steer columns. Rear rows have one column. Fixed pairs omit the grid.',
      pairs:report.rows.map(r=>({id:r.id,pair:r.key,referenceM:r.reference,coarseM:r.coarse,best:r.best,contactSlice:r.slice,gridM:withGrid?r.grid:undefined}))};
  }
  $('all').onclick=()=>{expand=!expand;list();};
  $('solo').onclick=()=>{solo=!solo;list();refresh();};
  $('retry').onclick=reload;
  $('reference').onclick=()=>setPose(.287,0);
  $('minimum').onclick=()=>focus(selected);
  draw();
  return {invalidate,visible,update,draw,snapshot,get active(){return active;},get running(){return !!stop;},
    closeup:()=>current?overlay.closeup():undefined,
    orbit(){
      if(!active||!solo||!current)return;
      const target=current.a.map((v,i)=>(v+current.b[i])*.5);
      const radius=current.key==='tray'?6.2:current.key==='wheel'?3.2:2.6;
      return {target,radius};
    },
    render(camera,hideHud,render){
      $('hud').hidden=!active||!current||hideHud;
      overlay.draw(camera,solo,render);
    },
    dispose(){cancel();overlay.dispose();probes.clear();ports=report=previous=null;}
  };
}
