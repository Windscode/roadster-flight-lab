import * as T from './vendor/three.module.js';
import {createRoadster,VEHICLE_GEOMETRY} from './vehicle.js';
import {exportModel} from './vehicle-export.js';
import {PAINTS} from './roadster-finish.js';
import {SCHEMES,RIMS,ORIGINAL,PAINT_KEY,readLivery,saveFinish,readFinishPreview,finishURL} from './roadster-style.js';
import {createStudio} from './roadster-studio.js';
import {createPackagingStudy} from './roadster-packaging.js';
import {createThrustStudy} from './roadster-thrust.js';
import {createClearanceStudy} from './roadster-clearance-view.js';
import {createRig,VIEWS} from './roadster-rig.js';
import {MODEL_VERSION,frontWheelSteer,rearWingPose} from './vehicle-models.js';
import {MODEL_BUILD_ID} from './model-build.js';
import {RoadsterSim} from './physics.js';
import {STOCK,validateDesign,buildDesign} from './design-study.js';
import {captureArchive} from './capture-archive.js';
import {captureVehicleOrbit} from './vehicle-study-capture.js';
import {exportFile,exportJson} from './export-download.js';
import {createVehicleSurfaceDiagnostics} from './vehicle-surface-diagnostics.js';
import {registerTranslations,observeTranslations,bindLanguageSelectors,getLanguage,onLanguageChange} from './i18n.js';

registerTranslations({
  '车辆三维视图':'3D vehicle viewer','返回主菜单':'Back to menu','恢复机位':'Reset view','自动环视':'Orbit','拍照并保存 PNG':'Save a PNG',
  '切换专注视图':'Toggle focus view','正在装配车辆…':'Assembling vehicle…','拖动环视 · 滚轮缩放':'Drag to orbit · Scroll to zoom',
  '选择机位':'Camera presets','车辆工坊':'Vehicle workshop','选择语言':'Language','电动跑车 · 冷气推进':'Electric roadster · Cold gas propulsion',
  '工坊工具':'Workshop','外观':'Finish','机构':'Mechanics','导出':'Export','车身涂装':'Livery','车漆颜色':'Paint colour','应用到驾驶':'Apply to driving',
  '涂装方案':'Livery design','轮饰':'Rims','车号':'No.','00–99，留空隐藏':'00–99, leave blank to hide',
  '摄影灯光':'Lighting','选择摄影灯光':'Studio lighting','影棚':'Studio','日光':'Daylight','霓虹':'Neon','前灯':'Lights','熄灯':'Off','日行灯':'Daylight running',
  '近灯':'Low beam','座舱':'Cabin','实验单座':'Single seat','双座展示':'Twin seats',
  '座舱布局和灯光只用于展示。更改推进系统与载荷，请进入车辆改装。':'Seating and lighting are for display only. Edit propulsion and payload in Car setup.',
  '拆除外壳':'Remove body','装回外壳':'Refit body','自动扫查':'Sweep','悬架长度':'Suspension length','前轮中心转角':'Centre steer','尾翼展开':'Wing travel',
  '密封裙与风扇':'Seal and fans','恢复初始姿态':'Reset pose','推进器布局':'Thruster layout','查看挂点':'Find mounts','标准车':'Standard','设计草稿':'Design draft',
  '储气容积 / 毛空间':'Tank / gross space','空间':'Bays','空间假设':'Bay allowance','乘员预留':'Seating allowance',
  '紧凑估计':'Tight bays','宽松估计':'Roomy bays','悬架特写':'Linkage close-up',
  '初始全重':'Wet mass','干重':'Dry mass','储气质量':'Gas mass',
  '色块仅比体积。未扣除壳厚、管线和安装间隙，未校核强度。':'Blocks compare volumes only. Shells, lines and clearances are not deducted. No strength check.',
  '查看空间':'Inspect bays','查看推力轴':'Lift axes','合成倾角':'Total tilt','横向投影':'Lateral','纵向投影':'Longitudinal','向上分量':'Upward share',
  '仅提示当前姿态的轮组与底板。检查其他姿态，请选「扫查运动间隙」。':'Only the current wheel and tray pose is checked here. Choose Scan moving clearances to test more poses.',
  '箭头仅进入图片和视频。GLB 保留喷口实际朝向，附带推力单位向量。':'Arrows appear in photos and video. GLB retains the jet rotations and unit thrust vectors.',
  '前轴机构':'Geometry','左前':'Front left','右前':'Front right','车轮转角':'Steer','弹簧座间距':'Spring span','摇臂转角':'Rocker angle',
  '轮角使用驾驶转向模型。摇臂与弹簧座间距为几何演示，不参与受力计算。':'Steering follows the driving model. Rocker angles and spring seat spans are geometric illustrations outside the force solver.',
  '空间色块仅进入图片和视频。GLB 通过附加数据记录舱段尺寸。':'Volume blocks appear in photos and video. GLB stores the bay dimensions in metadata.',
  '升力横臂':'Half-span','升力纵臂':'Half-length','对称载荷':'Payload',
  '挂点机位用青色标出升力喷口，橙色标出载荷质点。':'Mounts view marks lift outlets in cyan and payload centres in orange.',
  '舱段尺寸与预留':'Dimensions and allowances',
  '宽 × 高 × 长，单位 mm。体积已扣除升力喷口的重叠区。':'Width × height × length in mm. Overlap with lift jets is removed from the volumes.',
  '估计时避开乘员、轮组运动区、车轴和底部电池。载荷按质点处理，未扣体积。':'Bays exclude the seats, wheel travel, axle zones and battery tray. Point loads have no modelled volume.',
  '外观链接':'Finish link','复制':'Copy','外观预览链接':'Finish preview link',
  '链接只含涂装、车漆、车号和轮饰。打开时仅预览。':'Preview only. The link shares the design, paint, number and rims.',
  '当前机位':'Still and mesh','保存原图与条件 · ZIP':'Save frame and metadata · ZIP','状态 JSON':'State JSON','三维模型 GLB':'Model GLB',
  'ZIP 包含同一帧的 PNG 与相机、灯光和姿态。GLB 导出可见部件、原始材质及当前姿态。':'The ZIP pairs a PNG with its camera, lighting and pose. GLB includes the visible parts, original materials and current pose.',
  '环绕拍摄':'Turntable','录制 12 秒环视 · ZIP':'Record 12 s orbit · ZIP','停止录制':'Stop recording',
  '锁定当前机构，录制一周 WebM 和逐帧拍摄条件。':'Record a WebM orbit with a fixed mechanical pose and per-frame metadata.',
  '网格细节':'Detail','近景':'Close-up','标准':'Standard','流畅':'Light','表面诊断':'Surface','完整材质':'PBR','漫反射':'Diffuse',
  '表面法线':'Normals','三角网格':'Wireframe','关闭接收阴影':'No shadows','关闭环境反射':'No reflections','车辆改装':'Car setup',
  ...Object.fromEntries(VIEWS.map(v=>[v.zh,v.en])),
  ...Object.fromEntries([...PAINTS,...SCHEMES,...RIMS].map(p=>[p.zh,p.en]))
});
const $=id=>document.getElementById(id),all=sel=>[...document.querySelectorAll(sel)];
const pair=(zh,en)=>getLanguage()==='en'?en:zh;
const stage=$('inspection-stage'),params=new URLSearchParams(location.search);
const designKey='rfl.assembly.v1';
const pressed=(el,on)=>el.setAttribute('aria-pressed',String(!!on));
const number=id=>Number($(id).value);
const assemblyView=id=>['mounts','space','thrust','clearance'].includes(id);
let timer,noticeCopy,renderer,scene,camera,rig,studio,car,surface,graphics,space,thrust,clearance,configuration;
let dirty=true,raf,lastTime=performance.now(),busy=false,recorder,resizePending=false,paused=false;
let cut=false,forcedCut=false,sweep=false,sealed=false,poseDirty=true,pose,model,base,design='stock';
let style=ORIGINAL,finishRequest=0,finishLoading=false;
let paint=PAINTS[0],lightMode='studio',viewName='',deployment=null;
const refresh=()=>{dirty=true;};

function notice(zh,en,duration=3400){
  noticeCopy=[zh,en];clearTimeout(timer);$('notice').textContent=pair(zh,en);$('notice').hidden=false;
  timer=setTimeout(()=>$('notice').hidden=true,duration);
}
function showFailure(){
  $('inspection-failure').textContent=pair('三维视图不可用。请检查 WebGL 2 和硬件加速，或返回主菜单进入数据实验。',
    '3D view unavailable. Check WebGL 2 and hardware acceleration or use the data studies from the menu.');
}
function unavailable(err){
  stage.dataset.graphics='unavailable';$('loading').hidden=true;$('inspection-failure').hidden=false;
  showFailure();
  for(const b of all('button,select,input'))if(!b.matches('[data-language-select],[role=tab],#capture-meta'))b.disabled=true;
  console.error(err);
}
function tab(id){
  for(const b of all('[role=tab]')){
    const active=b.getAttribute('aria-controls')===id;
    b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;
    $(b.getAttribute('aria-controls')).hidden=!active;
  }
  $('sheets').scrollTop=0;
  if(!rig||!space||!car)return;
  if(id==='space'&&!assemblyView(rig.viewId))view('space',{autoPanel:false});
  if(id==='appearance'&&assemblyView(rig.viewId))view('front-quarter',{autoPanel:false});
}
for(const b of all('[role=tab]')){
  b.onclick=()=>tab(b.getAttribute('aria-controls'));
  b.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    const tabs=all('[role=tab]'),i=tabs.indexOf(b);e.preventDefault();
    const next=tabs[e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length];
    next.click();next.focus();
  };
}
function localized(){
  document.title=pair('车辆工坊 · Roadster Flight Lab','Vehicle workshop · Roadster Flight Lab');
  viewName='';refresh();
  $('cutaway').textContent=pair(cut?'装回外壳':'拆除外壳',cut?'Refit body':'Remove body');
  finishReadout();
  if(stage.dataset.graphics==='unavailable')showFailure();
  if(noticeCopy)$('notice').textContent=pair(...noticeCopy);
  if(car)updateReadout();
  space?.draw();clearance?.draw();
  if(!clearance)$('motion-title').textContent=pair('扫查运动间隙','Scan moving clearances');
  if(thrust){studyLinks();axisReadout(thrust.snapshot());}
  if(rig)requestAnimationFrame(()=>$('inspection-cameras').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'}));
}
bindLanguageSelectors();observeTranslations(document.body);onLanguageChange(localized);localized();
fetch('./deployment.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(value=>{
  if(value?.modelBuildId===MODEL_BUILD_ID)deployment=value;
}).catch(()=>{});

function readDraft(){
  const raw=localStorage.getItem(designKey);
  if(!raw)return null;
  const data=JSON.parse(raw);
  return {input:validateDesign(data.draft),supplyMode:data.conditions?.supplyMode,gasModel:data.conditions?.gasModel};
}
let layoutSource;
function layout(name,changes){
  let source=layoutSource,input,plan;
  try{
    if(name==='stock')source={name,input:STOCK};
    else if(name==='draft'){
      const draft=readDraft();
      if(!draft){
        notice('请先在车辆改装中保存草稿。','Save a draft in Car setup first.');return;
      }
      source={name,...draft};
    }else if(name==='restore')name=layoutSource.name;
    input=name==='trial'?validateDesign({...source.input,...changes}):source.input;
    plan=buildDesign(input,source.supplyMode,source.gasModel);
  }catch{
    notice('无法读取有效构型，请在车辆改装中检查。','Check the configuration in Car setup.');return;
  }
  configuration=plan.params;layoutSource=source;
  const simulation=new RoadsterSim(configuration,{world:'windlab'});
  base=simulation.telemetry();model=input;design=name;
  clearance?.invalidate();
  pressed($('stock'),name==='stock');pressed($('design'),name==='draft');
  $('arm-x').textContent=input.liftArmX.toFixed(2)+' m';
  $('arm-z').textContent=input.liftArmZ.toFixed(2)+' m';
  $('cargo').textContent=input.payloadKg.toFixed(0)+' kg';
  space.update(configuration,base,car.displayConfiguration==='two-seat');
  mountMarkers();poseDirty=true;refresh();return true;
}
function finishReadout(){
  $('paint-name').textContent=paint[getLanguage()];
  $('paint-role').textContent=['datum','tide'].includes(style.scheme)?pair('强调色','Accent'):pair('主色','Body colour');
  $('liveries').style.setProperty('--paint',paint.color);
  if(!$('finish-share').hidden)$('finish-url').value=finishURL(location.href,paint,style);
}
// Show the edited part when a previous inspection hid the shell. Keep a
// freely chosen exterior angle and lighting-only comparisons intact.
function revealFinish(){
  if(stage.dataset.graphics!=='ready')return;
  // A changed preview must not still carry the previous save receipt.
  $('notice').hidden=true;
  if(['diffuse','normals','wireframe'].includes(surface.mode))$('surface-mode').value='surface';
  if(cut){forcedCut=false;setCutaway(false);}
  if(assemblyView(rig.viewId)||['cockpit','under','suspension'].includes(rig.viewId))view('front-quarter',{autoPanel:false});
}
function choosePaint(item){
  revealFinish();surface.restore();paint=item;car.setColor(item.color);
  for(const b of $('paints').children)pressed(b,b.dataset.paint===item.color);
  finishReadout();applySurface();
}
async function chooseStyle(next){
  const ticket=++finishRequest;
  style=next;
  finishLoading=true;$('save-paint').disabled=$('finish-link').disabled=$('finish-copy').disabled=true;
  $('liveries').setAttribute('aria-busy','true');
  try{
    // Load before restoring diagnostic materials. An old request cannot
    // overwrite a more recent choice on a slow connection.
    if((next.scheme!=='factory'||next.wheels!=='alloy')&&!car.livery)await import('./roadster-livery.js');
    if(ticket!==finishRequest)return;
    revealFinish();surface.restore();await car.setLivery(next);
  }catch{
    if(ticket!==finishRequest)return;
    style=car.livery??ORIGINAL;
    notice('涂装不可用，已保留基础车漆。','Livery unavailable. Base paint retained.');
  }finally{
    if(ticket===finishRequest){
      finishLoading=false;$('save-paint').disabled=$('finish-link').disabled=$('finish-copy').disabled=false;
      $('liveries').setAttribute('aria-busy','false');
      for(const b of all('[data-scheme]'))pressed(b,b.dataset.scheme===style.scheme);
      $('wheel-finish').value=style.wheels;
      const input=$('car-number');
      input.disabled=style.scheme==='factory';
      if(document.activeElement!==input)input.value=input.disabled?'':style.number;
      finishReadout();applySurface();
    }
  }
}
function lighting(id){
  surface.restore();studio.setMode(id);lightMode=id;applySurface();
  for(const b of all('[data-light]'))pressed(b,b.dataset.light===id);
  refresh();
}
function applySurface(){
  surface.setMode($('surface-mode').value);
  surface.apply([car]);refresh();
}
function updateReadout(){
  const cost=car.getRenderCost(),triangles=cost.triangles.toLocaleString();
  $('inspection-status').textContent=(design==='trial'?pair('试装 · ','Trial · '):'')+pair(triangles+' 个三角形 · '+cost.meshes+' 个可见网格',
    triangles+' triangles · '+cost.meshes+' visible meshes');
}
function reshape(change){
  surface.restore();change();applySurface();updateReadout();poseDirty=true;
}
function setCutaway(on){
  cut=on;pressed($('cutaway'),on);
  $('cutaway').textContent=pair(on?'装回外壳':'拆除外壳',on?'Refit body':'Remove body');
  reshape(()=>car.setCutaway(on));
}
function studyLinks(){
  const id=rig.viewId;
  $('locate').textContent=id==='mounts'?pair('查看空间','Inspect bays'):pair('查看挂点','Find mounts');
  $('axes').textContent=id==='thrust'?pair('查看空间','Inspect bays'):pair('查看推力轴','Lift axes');
}
function axisReadout(result){
  if(!result||!thrust.root.visible)return;
  const {lateralDeg,longitudinalDeg,resultantDeg,verticalFraction,wheel,tray}=result;
  const angle=v=>(v>=.005?'+':'')+Number(v.toFixed(2))+'°';
  const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value;};
  text('axis-x',angle(lateralDeg));text('axis-z',angle(longitudinalDeg));
  text('axis-angle',resultantDeg.toFixed(2)+'°');
  text('axis-up',(100*verticalFraction).toFixed(2)+'%');
  text('axis-legend',resultantDeg>.01?
    pair('箭头示意推力方向，虚线指向车体上方。正角向外，排气与箭头反向。',
      'Arrows show thrust direction, dashed lines show body up. Positive angles point outwards. Exhaust flows opposite the arrows.'):
    pair('箭头沿车体向上，排气与箭头反向。箭长不表示推力大小。','Arrows point up along the body, opposite the exhaust. They show direction only.'));
  const alerts=[];
  const names=ids=>ids.length===4?pair('四处','All four'):ids.map(id=>
    pair(({FL:'左前',FR:'右前',RL:'左后',RR:'右后'})[id]+' '+id,id)).join(' / ');
  if(wheel.length)alerts.push(pair('喷口进入轮组预留区','Outlet in wheel envelope')+' · '+names(wheel));
  if(tray.length)alerts.push(pair('喷口穿过未开孔底板','Outlet crosses uncut tray')+' · '+names(tray));
  const hit=String(alerts.length>0);
  if($('axis-contact').dataset.hit!==hit)$('axis-contact').dataset.hit=hit;
  const note=alerts.length?pair('橙圈 · ','Orange ring · ')+alerts.join(pair('。','. ')):'';
  text('axis-contact',note||pair('当前采样未发现重叠。','No overlap in this sample.'));
  text('axis-alert',note);
  if($('axis-alert').hidden===!!note)$('axis-alert').hidden=!note;
}
function view(id,{autoPanel=true}={}){
  if(!VIEWS.some(v=>v.id===id))id='front-quarter';
  const assembly=assemblyView(id),seeThrough=assembly||id==='suspension';
  if(seeThrough&&!cut){setCutaway(true);forcedCut=true;}
  if(!seeThrough&&forcedCut){setCutaway(false);forcedCut=false;}
  const scanning=id==='clearance';
  if(scanning){autoSweep(false);poseDirty=true;}
  rig.view(id,scanning?clearance.closeup():null);
  car.setAssemblyView(assembly,{seats:id==='space'});car.setInteriorView(rig.interior);
  clearance.visible(scanning);
  space.visible(id==='space');$('export-overlay').hidden=id!=='space';
  thrust.root.visible=id==='thrust';
  $('axis-field').hidden=$('export-axes').hidden=id!=='thrust';
  if(thrust.root.visible)poseDirty=true;
  else $('axis-alert').hidden=true;
  studyLinks();
  applySurface();updateReadout();
  if(autoPanel&&(seeThrough||id==='under'))tab(assembly?'space':'hardware');
  for(const b of $('inspection-cameras').children){
    pressed(b,b.dataset.view===id);
    if(b.dataset.view===id)b.scrollIntoView?.({block:'nearest',inline:'nearest'});
  }
  viewName='';refresh();
}
const marks=[],clipPoint=new T.Vector3();
function mountMarkers(){
  marks.length=0;
  const overlay=$('mount-points');
  overlay.replaceChildren();
  const add=(position,kind)=>{
    const el=document.createElement('i');el.className=kind;
    overlay.append(el);marks.push({el,position});
  };
  for(const jet of base.nozzles.filter(v=>v.kind==='lift'))add(jet.position,'outlet');
  if(model.payloadKg>0)for(const x of [-1,1])for(const z of [-1,1]){
    add({x:x*model.payloadArmX,y:0,z:z*model.payloadArmZ},'payload');
  }
}
function projectMarkers(){
  const overlay=$('mount-points');
  overlay.hidden=rig.viewId!=='mounts'||busy||document.body.classList.contains('focus');
  if(overlay.hidden)return;
  for(const {el,position} of marks){
    const p=clipPoint.copy(position).project(camera);
    el.hidden=Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1;
    el.style.left=(50+50*p.x)+'%';el.style.top=(50-50*p.y)+'%';
  }
}
function autoSweep(on){
  sweep=on;pressed($('sweep'),on);refresh();
}
function skirt(on){
  sealed=on;pressed($('seal'),on);poseDirty=true;refresh();
}
function applyPose(dt){
  const length=number('suspension'),steer=number('steer'),deployment=number('wing-deployment');
  $('length').textContent=Math.round(length*1000)+' mm';
  $('angle').textContent=(steer*180/Math.PI).toFixed(1)+'°';
  $('wing-value').textContent=Math.round(deployment*100)+'%';
  const down=.31+length;
  const layoutChanged=pose?.mounts!==base.mounts;
  pose={...base,altitude:down,steeringCentreDeg:steer*180/Math.PI,contactCount:4,
    wheelStates:car.wheels.map(w=>({id:w.id,suspensionLength:length,rotation:0,steer:w.z>0?frontWheelSteer(steer,.89*w.side):0})),
    wing:{deployment,...rearWingPose(deployment)},suctionEnabled:sealed,
    sealLipExtensions:base.sealLipExtensions.map(()=>sealed?down-.329:.074),
    electricalSupply:{...base.electricalSupply,fanSpinFraction:sealed?1:0}};
  car.update(pose,dt);poseDirty=false;
  if(thrust.root.visible)axisReadout(thrust.update(car));
  clearance.update(length,steer);
  for(const i of [0,1]){
    const wheel=pose.wheelStates[i],link=car.suspensions[i];
    $('angle-'+wheel.id).textContent=(wheel.steer*180/Math.PI).toFixed(1)+'°';
    $('length-'+wheel.id).textContent=(link.seatSpanM*1000).toFixed(1)+' mm';
    $('crank-'+wheel.id).textContent=(link.bell.rotation.z*180/Math.PI).toFixed(1)+'°';
  }
  if(layoutChanged)updateReadout();
}
function resize(){
  if(busy){resizePending=true;return;}
  const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);
  // On a low-DPI desktop supersample the close-up meshes as well as using
  // MSAA. Preserve a fixed pixel budget for dense screens and 4K desktops.
  const density=car.quality==='ultra'?1.55:car.quality==='high'?1.18:1;
  renderer.setPixelRatio(Math.min(Math.max(density,devicePixelRatio||1),2,Math.sqrt(5e6/(w*h))));
  renderer.setSize(w,h,false);camera.aspect=w/h;rig.fit();viewName='';resizePending=false;
  $('inspection-cameras').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  refresh();
}
const underside=()=>camera.position.y<-.46||rig.floating;
function render(){
  studio.setPose({under:underside(),interior:rig.interior,floorY:-.31-number('suspension')});
  thrust.face(camera);studio.prepare(camera,surface.mode==='surface'&&!cut);
  clearance.render(camera,busy||document.body.classList.contains('focus'),()=>renderer.render(scene,camera));
  const current=VIEWS.find(v=>v.id===rig.viewId);
  const label=(rig.free?pair('自由环视','Orbit'):current[getLanguage()])+'   /   '+Math.round(camera.getFocalLength())+' mm';
  if(viewName!==label){viewName=label;$('view-caption').textContent=label;}
  pressed($('orbit'),rig.controls.autoRotate);projectMarkers();
  space.project(camera,busy||document.body.classList.contains('focus'));
}
function frame(now){
  if(paused)return;
  raf=requestAnimationFrame(frame);
  const dt=Math.max(0,Math.min(.05,(now-lastTime)/1000));lastTime=now;
  if(busy)return;
  if(sweep){
    const a=now*.0011;
    $('steer').value=.49*Math.sin(a);
    $('suspension').value=.325+.085*Math.cos(.74*a);
    $('wing-deployment').value=.5+.5*Math.cos(.6*a);
    poseDirty=true;
  }
  rig.controls.update(dt);
  if(!dirty&&!poseDirty&&!sealed)return;
  if(poseDirty)applyPose(dt);
  else if(sealed)car.update(pose,dt);
  render();dirty=false;
}

function metadata(frame=null){
  const lift=pose?.nozzles.filter(n=>n.kind==='lift');
  return {schema:'roadster.vehicle-workshop',version:1,createdAt:new Date().toISOString(),modelVersion:MODEL_VERSION,
    modelBuildId:MODEL_BUILD_ID,sourceCommit:deployment?.sourceCommit??null,displayOnly:true,
    graphicsAvailable:stage.dataset.graphics==='ready',device:graphics,frameAssociation:frame,
    geometry:VEHICLE_GEOMETRY,design,model,trialBase:design==='trial'?layoutSource.name:undefined,
    packaging:space?.snapshot(),volumeStudy:rig?.viewId==='space',
    thrustStudy:thrust?.root.visible?thrust.snapshot():null,
    clearanceStudy:clearance?.snapshot(!frame||frame.file?.endsWith('.png'),frame?.index>0),
    view:rig?.snapshot(),lighting:lightMode,exposure:renderer?.toneMappingExposure,
    environmentIntensity:scene?.environmentIntensity,resolution:renderer?[renderer.domElement.width,renderer.domElement.height]:null,
    colour:paint.color,livery:car?.livery,lamps:car?.lampMode,display:car?.displayConfiguration,cutaway:cut,mountStudy:!!car?.group.userData.assemblyOnly,surface:surface?.snapshot(),cost:car?.getRenderCost(),
    pose:pose?{floorY:-pose.altitude,wheelStates:pose.wheelStates,
      linkage:car.suspensions.map((s,i)=>({wheel:car.wheels[i].id,seatSpanM:s.seatSpanM,rockerRad:s.bell.rotation.z})),wing:pose.wing,sealed,sealLipExtensions:pose.sealLipExtensions,
      liftIds:lift.map(n=>n.id),liftOutlets:lift.map(n=>n.position),liftDirections:lift.map(n=>n.direction),
      fanAngles:car.propulsion.fans.map(f=>f.rotation.z)}:null,
    scope:'Static inspection pose. The model uses SI units. Equipment packaging and wheel linkages are illustrative. No solver outcome or measured aerodynamic coefficients are inferred from these meshes.'};
}
const capturePNG=canvas=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed')),'image/png'));
async function save(kind){
  if(busy)return;
  if(finishLoading){notice('涂装载入中，请稍候。','The livery is loading. Please try again shortly.');return;}
  if(stage.dataset.graphics!=='ready'){if(kind==='metadata')await exportJson(metadata(),'roadster-workshop.json');return;}
  if(clearance.active){
    if(poseDirty)applyPose(0);
    if(clearance.running){notice('请等间隙扫查完成后再导出。','Finish the clearance scan before exporting.');return;}
  }
  const id='roadster-'+Date.now().toString(36),controls=rig.controls;
  const enabled=controls.enabled,disabled=all('button,input,select').map(b=>[b,b.disabled]);
  busy=true;controls.enabled=false;$('mount-points').hidden=true;$('space-labels').hidden=true;
  for(const [b] of disabled)b.disabled=true;
  let restore=()=>{};
  try{
    if(poseDirty)applyPose(0);
    if(renderer.getContext().isContextLost())throw Error('WebGL context lost');
    if(kind==='glb'){
      notice('正在编写 GLB…','Writing GLB…',30000);
      const {GLTFExporter}=await import('./vendor/addons/exporters/GLTFExporter.js');
      const info=metadata({id,file:id+'.glb',materials:'authored'});
      surface.restore();restore=applySurface;
      const model=exportModel(car.group,info);
      const data=await new GLTFExporter().parseAsync(model,{binary:true,onlyVisible:true});
      $('notice').hidden=true;
      await exportFile(data,id+'.glb','model/gltf-binary');
    }else if(kind==='orbit'){
      const prevCamera=camera.clone(),prevTarget=controls.target.clone(),prevInterior=rig.interior;
      restore=()=>{
        camera.copy(prevCamera);controls.target.copy(prevTarget);
        car.setInteriorView(prevInterior);applySurface();
      };
      car.setInteriorView(false);applySurface();
      camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(12*Math.PI/180)*Math.max(1,1.74/camera.aspect)));
      camera.updateProjectionMatrix();
      $('capture-stop').hidden=false;$('capture-stop').disabled=false;
      $('capture-stop').scrollIntoView({block:'nearest'});
      recorder=new AbortController();
      const subject=clearance.orbit();
      const renderOrbit=angleRad=>{
        if(renderer.getContext().isContextLost())throw Error('WebGL context lost');
        rig.captureOrbit(angleRad,subject);studio.setPose({under:!!subject,floorY:-.31-number('suspension')});
        thrust.face(camera);studio.prepare(camera,surface.mode==='surface'&&!cut);
        clearance.render(camera,true,()=>renderer.render(scene,camera));
      };
      // Lift axes usually start below the chassis. Prepare the above-floor
      // lighting variant before starting the video clock and stream.
      if(underside()){
        renderOrbit(0);
        // The pending rAF timestamp can predate the program compilation.
        // Discard that timestamp before sampling the first camera pose.
        await new Promise(resolve=>{
          const timer=setTimeout(resolve,250);
          requestAnimationFrame(()=>{clearTimeout(timer);resolve();});
        });
      }
      const result=await captureVehicleOrbit({renderer,signal:recorder.signal,
        renderAt({timeS,angleRad}){
          renderOrbit(angleRad);
          $('capture-stop').textContent=pair('停止录制','Stop recording')+'  '+timeS.toFixed(1)+' / 12 s';
        },
        snapshot:(spec,association)=>{
          const state=metadata({...spec,...association});state.view.view='turntable';return state;
        }
      });
      if(result.report.status==='failed')notice('录制未完成，下载文件中包含诊断。','Recording incomplete. The download contains details.',6000);
      await exportFile(result.blob,result.name,result.blob.type);
    }else if(kind==='metadata'){
      await exportJson(metadata(),id+'.json');
    }else{
      render();
      const file=id+'.png',info=metadata({id,file}),png=await capturePNG(renderer.domElement);
      if(kind==='bundle'){
        const data=await captureArchive([{name:file,data:png},{name:id+'.json',data:JSON.stringify(info,null,2)}]);
        await exportFile(data,id+'.zip','application/zip');
      }else await exportFile(png,file,'image/png');
    }
  }catch(error){
    console.error(error);notice('导出失败，请检查浏览器图形与录制支持。','Export failed. Check graphics and recording support.',6000);
  }finally{
    restore();recorder=null;$('capture-stop').hidden=true;
    for(const [b,off] of disabled)b.disabled=off;
    controls.enabled=enabled;busy=false;lastTime=performance.now();
    if(resizePending)resize();refresh();
  }
}

function bind(){
  for(const item of PAINTS){
    const b=document.createElement('button');
    b.style.setProperty('--paint',item.color);b.title=item.zh;b.dataset.paint=item.color;b.setAttribute('aria-label',item.zh);
    b.onclick=()=>choosePaint(item);$('paints').append(b);
  }
  for(const v of VIEWS){
    const b=document.createElement('button');b.textContent=v.zh;b.dataset.view=v.id;
    if(v.id==='under')b.id='under';b.onclick=()=>view(v.id);$('inspection-cameras').append(b);
  }
  for(const b of all('[data-scheme]'))b.onclick=()=>chooseStyle({...style,scheme:b.dataset.scheme});
  $('wheel-finish').onchange=event=>chooseStyle({...style,wheels:event.target.value});
  const serial=$('car-number');
  serial.onfocus=()=>serial.select();
  serial.oninput=event=>{
    if(event.isComposing)return;
    const digits=serial.value.normalize('NFKC').replace(/\D/g,'').slice(0,2);
    serial.value=digits;
    chooseStyle({...style,number:digits?digits.padStart(2,'0'):''});
  };
  serial.onblur=()=>{serial.value=style.number;};
  serial.onkeydown=event=>{if(event.key==='Enter')serial.blur();};
  $('save-paint').onclick=()=>{
    try{
      saveFinish(paint.color,car.livery);
      notice('涂装已应用到驾驶。','Finish saved for driving.');
    }catch{notice('浏览器不允许本地保存。','Local storage unavailable.');}
  };
  const link=$('finish-url'),share=$('finish-share');
  link.onclick=()=>link.select();
  $('finish-link').onclick=()=>{
    share.hidden=!share.hidden;
    $('finish-link').setAttribute('aria-expanded',String(!share.hidden));
    if(!share.hidden)finishReadout();
  };
  $('finish-copy').onclick=async()=>{
    try{
      await navigator.clipboard.writeText(link.value);
      notice('已复制外观链接。','Finish link copied.');
    }catch{
      link.focus();link.select();
      notice('请手动复制已选中的链接。','Copy the selected link manually.');
    }
  };
  for(const b of all('[data-light]'))b.onclick=()=>lighting(b.dataset.light);
  $('lamp-mode').onchange=e=>{car.setLampMode(e.target.value);applySurface();};
  $('display-configuration').onchange=$('space-seat').onchange=e=>{
    const value=e.target.value;
    $('display-configuration').value=value;
    reshape(()=>car.setDisplayConfiguration(value));
    space.update(configuration,base,value==='two-seat');
    if(e.target.id==='space-seat'&&rig.viewId!=='space')view('space');
  };
  $('inspection-quality').onchange=e=>{reshape(()=>car.setQuality(e.target.value));clearance.invalidate();resize();};
  $('surface-mode').onchange=applySurface;
  $('cutaway').onclick=()=>{
    forcedCut=false;setCutaway(!cut);
    if(!cut&&assemblyView(rig.viewId))view('top',{autoPanel:false});
  };
  $('sweep').onclick=()=>autoSweep(!sweep);
  $('seal').onclick=()=>skirt(!sealed);
  $('reset-pose').onclick=()=>{
    autoSweep(false);skirt(false);
    for(const b of all('input[type=range]'))b.value=b.defaultValue;
    poseDirty=true;
  };
  $('linkage').onclick=()=>view('suspension');
  $('hardware-mounts').onclick=()=>view('mounts');
  $('locate').onclick=()=>view(rig.viewId==='mounts'?'space':'mounts');
  $('axes').onclick=()=>view(rig.viewId==='thrust'?'space':'thrust');
  $('motion-open').onclick=()=>view(clearance.active?'space':'clearance');
  $('stock').onclick=()=>layout('stock');
  $('design').onclick=()=>{if(layout('draft')&&!assemblyView(rig.viewId))view('space');};
  for(const b of all('input[type=range]'))b.oninput=()=>{autoSweep(false);poseDirty=true;};
  $('orbit').onclick=()=>{
    if(rig.interior)view('front-quarter',{autoPanel:false});
    rig.setAutoRotate(!rig.controls.autoRotate);
  };
  $('reset-view').onclick=()=>view(rig.viewId,{autoPanel:false});
  $('expand').onclick=()=>{
    const on=document.body.classList.toggle('focus');pressed($('expand'),on);resize();
  };
  for(const [button,kind] of Object.entries({frame:'frame',bundle:'bundle',glb:'glb',meta:'metadata',orbit:'orbit'})){
    $('capture-'+button).onclick=()=>save(kind);
  }
  $('capture-stop').onclick=()=>recorder?.abort();
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      if(recorder)recorder.abort();
      else if(document.body.classList.contains('focus'))$('expand').click();
    }
    if(busy||e.ctrlKey||e.metaKey||e.altKey||e.target.matches('select,input'))return;
    if(/^[1-9]$/.test(e.key))view(VIEWS[+e.key-1].id);
  });
}

async function start(){
  renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.outputColorSpace=T.SRGBColorSpace;
  const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
  graphics={renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),version:gl.getParameter(gl.VERSION)};
  scene=new T.Scene();camera=new T.PerspectiveCamera(35,1,.012,90);
  stage.append(renderer.domElement);
  studio=createStudio(scene,renderer);surface=createVehicleSurfaceDiagnostics(scene);
  rig=createRig(camera,renderer.domElement,refresh);
  car=createRoadster({inspection:true,quality:'ultra'});scene.add(car.group);
  space=createPackagingStudy(scene,pair,refresh,()=>{if(rig.viewId!=='space')view('space');});
  thrust=createThrustStudy(scene);
  clearance=createClearanceStudy({
    scene,car,thrust,spec:VEHICLE_GEOMETRY,pair,refresh,
    setPose(lengthM,steerRad){
      if(busy)return;
      autoSweep(false);
      $('suspension').value=lengthM;$('steer').value=steerRad;
      poseDirty=true;refresh();
    },
    aim:closeup=>rig.view('clearance',closeup),
    readLayout:()=>({design,source:layoutSource.name,liftArmX:model.liftArmX,liftArmZ:model.liftArmZ,
      liftCantXDeg:model.liftCantXDeg,liftCantZDeg:model.liftCantZDeg}),
    reload:()=>layout(design,model),
    restore:()=>layout('restore'),
    trial:values=>layout('trial',values)
  });
  layout('stock');bind();
  let savedPaint;try{savedPaint=localStorage.getItem(PAINT_KEY);}catch{}
  const preview=readFinishPreview(params,PAINTS);
  choosePaint(preview?.paint??PAINTS.find(p=>p.color===savedPaint)??PAINTS[0]);
  await chooseStyle(preview?.style??readLivery());
  lighting(['daylight','night'].includes(params.get('light'))?params.get('light'):'studio');
  for(const [key,id] of [['lamps','lamp-mode'],['quality','inspection-quality'],['display','display-configuration'],['surface','surface-mode']]){
    const value=params.get(key);
    if(value&&[...$(id).options].some(o=>o.value===value)){
      $(id).value=value;$(id).dispatchEvent(new Event('change'));
    }
  }
  const draft=params.get('layout')==='draft'&&layout('draft');
  view(params.get('view')||(draft?'space':'front-quarter'));
  if(params.get('cutaway')==='1'){forcedCut=false;setCutaway(true);}
  resize();applyPose(0);render();updateReadout();
  stage.dataset.graphics='ready';$('loading').hidden=true;
  if(preview&&style===preview.style&&$('notice').hidden){
    notice('正在预览链接中的外观，驾驶设置未变。','Previewing a shared finish. Driving settings are unchanged.',2800);
  }
  const observer=new ResizeObserver(resize);observer.observe(stage);
  renderer.domElement.addEventListener('webglcontextlost',event=>{
    event.preventDefault();paused=true;cancelAnimationFrame(raf);recorder?.abort();
    unavailable(new Error('WebGL context lost'));
  });
  renderer.domElement.addEventListener('webglcontextrestored',()=>location.reload());
  window.addEventListener('pagehide',event=>{
    if(event.persisted)return;
    paused=true;cancelAnimationFrame(raf);observer.disconnect();recorder?.abort();
    rig.controls.dispose();space.dispose();thrust.dispose();clearance.dispose();surface.dispose();studio.dispose();car.dispose();renderer.dispose();
  });
  frame(performance.now());
}
$('capture-meta').onclick=()=>save('metadata');
start().catch(unavailable);
