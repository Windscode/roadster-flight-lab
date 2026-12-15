import {getLanguage,setLanguage} from './i18n.js';
import {ACTIONS,defaultProfile,restoreProfile,inputKeyName} from './semantic-input.js';
import {MODEL_VERSION} from './vehicle-models.js';
import {MODEL_BUILD_ID} from './model-build.js';

const $=s=>document.querySelector(s);
const L=(zh,en)=>getLanguage()==='en'?en:zh;
const chapters=[
  ['start','驾驶与初飞','First flight'],
  ['streets','航线与摄影','City & cameras'],
  ['brakes','轮胎与制动','Tires & braking'],
  ['wing','车身与尾翼','Body & wing'],
  ['air','储气与续航','Gas & endurance'],
  ['trim','推力与配平','Thrust & trim'],
  ['control','控制与复算','Control & replay'],
  ['sources','依据与边界','Evidence & limits']
];
const number=i=>String(i+1).padStart(2,'0');
const link=(url,zh,en)=>`<a class="go" href="${url}">${L(zh,en)} <span>↗</span></a>`;
const source=(file,zh,en)=>link('https://github.com/Windscode/roadster-flight-lab/blob/main/docs/'+file+'.md',zh,en);
const story=(title,intro,body)=>`<h1>${title}</h1><p class="lead">${intro}</p>${body}`;
const paragraph=(zh,en)=>`<p>${L(zh,en)}</p>`;
const head=(zh,en)=>`<h2>${L(zh,en)}</h2>`;
const note=(zh,en)=>`<blockquote>${L(zh,en)}</blockquote>`;
const actions=(...items)=>`<div class="links">${items.join('')}</div>`;
const figure=(src,caption)=>`<figure><img src="${src}" alt="${caption}"><figcaption>${caption}</figcaption></figure>`;
const lab=()=>`<section id="manual-lab" class="demo" aria-label="${L('交互实验','Interactive experiment')}" aria-busy="true">${L('载入实验…','Loading experiment…')}</section>`;

function start(){
  let profile=defaultProfile();
  try{const raw=localStorage.getItem('roadster-actions-3.21');if(raw)profile=restoreProfile(JSON.parse(raw));}catch{}
  const keys=id=>profile.keys[id].map(k=>`<kbd>${inputKeyName(k)}</kbd>`).join(' ')||L('未绑定','Unbound');
  const one=id=>profile.keys[id].length?`<kbd>${inputKeyName(profile.keys[id][0])}</kbd>`:L('未绑定','Unbound');
  const row=(key,zh,en)=>`<div class="step"><dt>${key}</dt><dd>${L(zh,en)}</dd></div>`;
  return story(L('第一次升空','From the street to a hover'),
    L('先在地面感受惯性，再从静止升空。练习使用外接气源，可从同一位置反复尝试。','Get a feel for inertia on the road before you lift off. Training uses an external supply so you can repeat an attempt from the same place.'),
    figure('./assets/manual/harbor-clear-day-low.jpg',L('上城议庭 · 晴天 · 低机位','Uptown Forum · Daylight · Low camera'))+
    actions(link('./?view=school','开始五步训练','Start the five-step lesson'),link('./?view=traffic','进入通勤车流','Drive in traffic'))+
    head('从静止到落地','Takeoff and landing')+
    `<dl class="steps">${
      row(one('forward')+' '+one('brake'),'向前加速，用制动踏板停稳。飞行前先看上方净空。','Accelerate and use the brakes to stop. Check for overhead clearance.')+
      row(one('flight'),'开启辅助飞行。等车身离地、姿态稳定，再移动。','Turn on flight assist. Wait for a stable hover before translating.')+
      row(one('liftUp')+' '+one('liftDown'),'升高或降低目标。目标以起飞支承面为基准，飞过桥边时不会跟着地面跳变。','Raise or lower the target, measured from the launch surface. It stays continuous across a bridge edge.')+
      row(one('forward')+' '+one('reverse'),'前后飞行。松开后需要距离减速，在建筑前提前收手。','Translate forward or aft. Leave room to slow down when you release the key.')+
      row(one('rollLeft')+' '+one('rollRight'),'位置保持时横移。手动状态下这两个键会控制滚转。','Translate in position hold. In manual mode these controls roll the vehicle.')+
      row(one('land'),'移到平整、净空充足的落点，消除横向速度后请求降落。观察接地速度、倾角与剩余气量。','Move over a clear, level pad and arrest lateral drift before requesting landing. Watch sink rate, tilt and gas remaining.')
    }</dl>`+
    note('落地过程仍受阀门延迟、侧风和推力上限影响。先在五步训练熟悉操作，再尝试有风的塔门。','Valve response, crosswind and thrust limits still apply during landing. Finish the tutorial before trying a windy gate.')+
    `<details><summary>${L('本浏览器的完整键位','All bindings in this browser')}</summary>
      <dl class="bindings">${ACTIONS.map(a=>row(keys(a.id),a.label,a.en)).join('')}</dl></details>`+
    paragraph('键位按本机已保存的配置显示。触屏和手柄均走同一输入映射。输入与手柄设置可修改键位、校准死区。','Bindings come from the saved local profile. Touch controls and gamepads use the same action map. Configure bindings and dead zones in Input & gamepad.'));
}

function streets(){
  return story(L('塔门之间','Between the towers'),
    L('从织桥街向海岸出发。低空先看障碍轮廓，高空通过起降台编号辨认航站。','Leave Weavebridge for the coast. Look for building outlines at low altitude and marked landing decks from above.'),
    figure('./assets/manual/city-rain-night-tail.jpg',L('织桥街 · 夜雨 · 后侧机位','Weavebridge · Rain at night · Rear quarter'))+
    head('三种飞法','Three ways to fly')+
    paragraph('手飞穿楼从实际地面起飞，逐步完成通过门心、减速与落稳。按引导估计松手时机，留意横风。穿门成绩取门平面处的插值位置，不能靠从楼旁绕行完成。','In the tower trial, lift off, line up, fly through the center and brake for the pad. The release cue is an estimate. A valid crossing uses the interpolated position on the gate plane.')+
    paragraph('自动航线在 16 个起降站间搜索净空走廊，可指定最多三座途经塔门。飞行器只收到常规控制指令。航线演练默认外接供气，车载气源未必能完成同一航程。','Automatic routes search clear corridors between 16 stations, with up to three required gates. The pilot sends ordinary controls. External supply is standard for training. An onboard tank may run out well before arrival.')+
    paragraph('短跳用轻量构型和有限储气。先完成 10 m，随后增加目标距离，观察压力接近隔离值时的进近余量。','A short hop uses the light configuration and a finite tank. Start with 10 m, extend the target and watch the approach margin near isolation pressure.')+
    paragraph('空地接力使用一辆限气短航程车。加速到黄线附近再起飞，在第 71 至 89 米间保持重心高度 1.5 至 3.5 米。落地后仍有水平速度，按预计停车点控制制动。','Jump & stop uses the short-range car with onboard air. Lift at the yellow stripe and keep the center of mass 1.5–3.5 m high between 71 and 89 m. After touchdown, check the projected stop before braking.')+
    actions(link('./?view=jump','空地接力','Jump & stop'),source('jump-run','计时与用气','Timing and supply'))+
    actions(link('./?view=tower','手飞穿楼','Tower trial'),link('./?view=gates','规划穿楼航线','Plan a gate route'),link('./?view=short-hop','10 m 短跳','10 m hop'))+
    head('拍一张照片','Take a photograph')+
    paragraph('点击相机图标或使用摄影快捷键。车与世界暂停，拖动环绕、滚轮或双指改变距离，调节镜头和曝光。长边按 36 mm 取景。构图线与周围面板不会进入 PNG。','Open the camera icon or press the photo shortcut. With motion paused, orbit by dragging and change distance with the wheel or pinch. Adjust exposure and lens using a 36 mm long edge. The PNG omits controls and guides.')+
    paragraph('近墙时镜头会收近。完全受阻时先转动机位。夜间路面是平面反射，坡道和遮挡处可能与实景不符。','The camera retracts near walls. Orbit away if obstructed. Night roads use a planar reflection, with approximations at ramps and occlusions.')+
    actions(link('./?view=photo&district=city&weather=rain-night&shot=tail&format=21:9','重访本页机位','Revisit this camera'),source('tower-trial','练习判据','Trial criteria'),source('air-routes','航线协议','Route protocol')));
}

function brakes(){
  return story(L('从踩下踏板到停车','From brake input to rest'),
    L('把速度翻倍，停车距离会变成多少？试着移动滑杆，同时看干地和湿地的速度曲线。','Double the entry speed. How far does the car travel before stopping? Move the slider to compare dry and wet roads.'),
    lab()+head('理解估算与仿真的差异','Reading the difference')+
    paragraph('先用 v² / (2 μ g) 估计恒定附着、水平路面上的制动距离。v 是下达制动指令时的车速。四轮求解还包括悬架载荷转移、联合滑移、轮速、防抱死、气阻和尾翼。','The estimate v² / (2 μ g) assumes constant grip on level ground. The speed v is measured when the brake command starts. The four-wheel model also includes load transfer, combined slip, wheel speed, ABS, drag and the wing.')+
    paragraph('实验先用 0.5 s 维持初速，随后持续全制动。表中距离由水平速度按物理步积分。至少三个车轮承载且水平速度低于 0.1 m/s，持续 0.5 s 才确认停车。图中显示每秒 20 次的纵向速度。','After 0.5 s of speed control the test applies full braking. Distance integrates horizontal speed at each physics tick. A stop requires 0.5 s below 0.1 m/s with three or more wheels loaded. The chart shows forward speed sampled at 20 Hz.')+
    note('制动能力取决于可用轮胎力。电池满电时，再生制动的储能余量降低，更多制动功会变成热。这里的结果只适用于模拟车辆。','Tire forces constrain stopping. A full battery leaves less room for recovered energy and more braking work goes into heat. These results apply only to the simulated vehicle.')+
    actions(link('./?view=study','进入对照实验','Open the comparison lab'),source('physics','轮端与接触模型','Axle and contact model')));
}

function wing(){
  return story(L('尾翼如何改变车身受力','Forces on the rear wing'),
    L('调节车速和尾翼展开量，观察作用点、升阻力与绕重心的俯仰力矩。负速度表示倒车。','Change speed and deployment to see the application point, lift, drag and pitching moment about the center of mass. Use negative speed for reverse.'),
    lab()+head('一块翼面，两种面积','Area and effective area')+
    paragraph('正交投影测量三维网格在视线方向的并集。阻力面积 CdA 是力学模型的输入。投影面积能帮助判断系数量级，不能代替风洞或滑行标定。','Orthographic area measures the visible union of the meshes. Drag area CdA is an input to the force model. Projection helps check its scale but cannot establish a calibrated coefficient.')+
    figure('./assets/aerodynamics'+L('','.en')+'.svg',L('原厂模型投影与实测翼面截面','Stock body projections and measured wing section'))+
    paragraph('演示采用无风、水平、匀速的截面速度。在游戏中还加入角速度产生的局部速度与大气相对运动。翼面升力垂直于该处截面气流，倒车时只保留阻力。','The illustration assumes level, steady motion in still air. The live solver also uses local velocity from angular motion and wind. Lift is normal to the local section flow. Only drag remains in reverse.')+
    actions(link('./vehicle-inspection.html','查看活动机构','Inspect the mechanism'),source('aerodynamics','气动审查与功率验证','Aerodynamics and power checks')));
}

function air(){
  return story(L('罐里还有气，为什么不能继续飞？','Why leave gas in the tank?'),
    L('控制住储罐容积、起始温度和截止压力，单独改变空气模型。试着把压力从 350 bar 调到 500 bar。','Keep tank volume, initial temperature and cutoff pressure fixed. Compare two models of air, then try increasing the charge from 350 to 500 bar.'),
    lab()+head('同一个截止条件','One cutoff for both tanks')+
    paragraph('两条曲线均从 293.15 K 开始，采用刚性绝热罐。压力为绝对压力。达到 50 bar 时关闭出口，车上仍带着余气的质量。理想空气遵循 p/p₀ = (m/m₀)ᵞ，γ = 1.4。HEOS 用 CoolProp 生成的干空气表，沿等熵线查压力和温度。','Both rigid, adiabatic tanks start at 293.15 K. Pressure is absolute. At 50 bar the outlet closes and the residual mass stays aboard. Ideal air follows p/p₀ = (m/m₀)ᵞ with γ = 1.4. HEOS uses tabulated isentropes of dry air generated with CoolProp.')+
    head('喷口如何消耗气量','From exhaust to endurance')+
    paragraph('在出口压力与环境匹配的简化下，推力约为质量流率乘有效排气速度。喷口速度仍由定比热膨胀近似计算。这里的静悬时长对逐渐减轻的重量积分，假设机体已水平、持续配平，未计起飞、进近、控制误差和阵风。','With pressure-matched exhaust, thrust is approximated by mass flow times effective exit speed. Nozzle expansion still assumes constant specific heats. The level-hover estimate integrates changing weight from an already trimmed state. Takeoff, approach, control error and gusts are excluded.')+
    note('外供模式保持压力并单独累计外部用气。它适合比较控制律。研究航程时请选有限气源，并检查起飞后还有多少可用气量。','External supply holds pressure and meters gas separately. Use it for controller comparisons. For range, choose a finite supply and check what remains after takeoff.')+
    actions(link('./?view=design','车辆改装','Car setup'),source('thermodynamics','热力学依据','Thermodynamics'),link('https://coolprop.org/fluid_properties/fluids/Air.html','干空气数据源','Air properties')));
}

function trim(){
  return story(L('少一个喷口还能悬停吗？','Can you hover with one jet out?'),
    L('把右前升力喷口逐步降额。看其余三个位置如何分担重量，再换一辆车试试。','Derate the front-right lift jet. Watch the other three share the weight and try a different configuration.'),
    lab()+head('同时满足六个分量','Balance in six axes')+
    paragraph('每个喷口沿自身方向施力。位置矢量 r 相对重心量起，力矩为 r × F。四个升力喷口与侧向喷口都受各自推力上限约束。静悬时总力必须抵消重力，总力矩必须为零。','Each jet pushes along its axis. With r measured from the center of mass, the moment is r × F. Lift and side jets each have a thrust bound. In hover the total force must balance gravity and total torque must vanish.')+
    paragraph('平衡推重比是保持其他力和力矩约束时可实现的最大竖直力除以重量。这里保留起始充气质量。横倾会改变有效升力与力矩，模型可能用侧喷抵消偏航。配平不可行时，显示的是带有残差的受限解。','Balanced thrust-to-weight is maximum vertical force divided by weight with the other force and moment constraints enforced. The tank is at launch mass. Cant changes vertical lift and moments, and side jets may counter yaw. For infeasible trim, the displayed allocation has a residual.')+
    note('静态可行不保证能从翻滚中恢复，也不代表安装几何或结构强度合格。更改力臂后到工坊扫查转向和悬架行程。','Static feasibility does not guarantee recovery from a roll, mechanical clearance or structural strength. After changing arms, inspect steering and suspension travel in the workshop.')+
    actions(link('./vehicle-inspection.html?view=clearance','运动间隙检查','Inspect clearances'),link('./frame-studio.html','自由搭建机架','Build an airframe'),link('./flight-range.html?study=layout','四与六喷口失效对照','Quad / hex loss study'),source('airframe','机架模型','Airframe model')));
}

function control(){
  return story(L('为同一场着陆设计两条控制律','Two controllers, one landing'),
    L('先用简单反馈建立基线，再改变一个参数。把局部稳定性和完整着陆结果放在一起看。','Start with a simple feedback law. Vary one parameter, then compare local stability with the outcome of the entire flight.'),
    figure('./assets/manual/garden-dusk-tail.jpg',L('穹顶植物园 · 海岸暮光','Dome gardens · Coastal dusk'))+
    actions(link('./?view=control','打开高度控制器','Design a controller'),link('./?view=identify','辨识执行器','Identify actuators'))+
    head('尝试一个容易误判的案例','Try a deceptively stable case')+
    paragraph('在高度控制器中选择高增益 PD，公式为 17 * e - 6 * v。e 是目标与测量高度之差，v 是测量上升速度。切换到横风，保持风场和种子不变，分别运行 50 和 75 ms 观测延迟。','In the controller studio choose High gain PD, 17 * e - 6 * v. The height error e uses measured height, and v is measured vertical speed. Choose Crosswind. Keep the wind schedule and seed fixed while testing 50 and 75 ms sensor delays.')+
    paragraph('预检线性化了理想悬停轴。真实任务包含指令限幅、阀门、姿态动力学和接触。检查原始指令、限幅后指令、实际加速度和首次接地速度。不要只比较耗时。','The screen linearizes an ideal hover axis. Complete runs include command limits, valves, attitude dynamics and contacts. Check raw and bounded commands, net acceleration and first impact speed alongside elapsed time.')+
    head('留下一份能复算的记录','Keep a reproducible record')+
    paragraph('实验室的录制、控制器设计和城市任务都在本机保存。重要试验请导出 JSON。CSV 适合分析曲线，不能代替含完整初态的存档。比较前核对构建、任务、供气、观测和控制器记忆。','Lab recordings, controller results and city runs use local storage. Export important trials as JSON. CSV helps analyze traces but cannot restore an initial state. Compare the build, task, supply, sensor settings and controller memory before drawing conclusions.')+
    paragraph('复飞报告分别列出固定步状态和帧调度余量。记录来自旧模型时保留原始结果，按新模型重新计算会产生一份独立结果。失败也是有效的实验结局。','Flight receipts separate fixed-step state from the frame time carried into the next update. Keep original results from older builds and recompute separately under the current model. Failure is a valid experimental outcome.')+
    paragraph('逐步复盘会从保存的初态与输入重新求解。把两条记录对齐到离地、进光门或接地，再比较同一时刻的压力、速度和姿态。时段不重叠时，图上保留空白。','Replay rebuilds a run from its saved initial state and inputs. Align two recordings on liftoff, gate entry or touchdown to compare pressure, speed and attitude. Sections outside either recording stay blank.')+
    actions(link('./?view=review','逐步复盘','Replay'),source('replay-studio','事件对齐与导出','Event alignment and export'))+
    actions(source('height-control','公式与稳定性推导','Equations and stability'),source('estimation','传感器与估计','Sensing and estimation'),source('identification','辨识协议','Identification protocol')));
}

function sources(){
  return story(L('如何读这些结果','Interpreting the data'),
    L('这是独立创作的仿真研究项目。数值复核能检验公式、守恒和一致性，实际车辆性能仍需要测量。','This is an independent simulation project. Numerical tests can check equations, conservation and consistency. Vehicle performance still requires measurements.'),
    head('坐标和时间','Coordinates and clocks')+
    paragraph('右手车体系，+X 向左、+Y 向上、+Z 向前。内部用 m、kg、s、N 和 rad。操作者看到的 km/h、角度、L 和 bar 在界面换算。控制与记录以 120 Hz 固定步为基础，接触可在一步内细分，画面再按帧率插值。','The right-handed body frame has +X left, +Y up and +Z forward. Internal units are m, kg, s, N and rad. The interface converts to km/h, degrees, liters and bar. Controls and records use fixed 120 Hz ticks. Contact can subdivide each tick. Rendering interpolates between states.')+
    head('车身、轮组与推进','Chassis, wheels and propulsion')+
    paragraph('平动按合力更新，旋转跟踪角动量，包含车轮自转、轮轴功和偏置推力。轮胎分别计算悬架行程、法向载荷、滑移与摩擦限制。刚性碰撞采用简化外壳，强冲击、翻滚和轮胎触底时对步长敏感。','Net force drives translation. Rotation tracks angular momentum, wheel spin, axle work and offset thrust. Each tire has its own suspension travel, load, slip and friction bounds. Rigid impacts use a simplified hull. Severe impacts, rollover and bump stops are sensitive to the step size.')+
    paragraph('推力取决于位置、方向、供气与阀门响应。轮胎、气动、经验转动阻尼、能源比重和阀门常数均未用实车数据标定。体积与运动扫查不能验证容器强度、耐热、可制造性或安全性。','Thrust depends on placement, direction, supply and valve response. Tire behavior, aerodynamics, rotational damping, specific energy and valve constants are uncalibrated. Volume and clearance estimates cannot establish structural integrity, thermal capacity, manufacturability or safety.')+
    actions(source('physics','动力学与验证','Dynamics and verification'),source('traffic','车流接触与回放','Traffic and replay'),source('road-pilot','道路驾驶器','Road pilot'))+
    head('理论与数据来源','Theory and data sources')+
    `<div id="references"></div>`+
    head('版本与资源','Build and assets')+
    `<p class="version">${MODEL_VERSION} · ${MODEL_BUILD_ID}</p>`+
    actions(link('https://github.com/Windscode/roadster-flight-lab','源码与发布说明','Source and releases'),link('./CREDITS.md','资产署名','Asset credits')));
}
const pages={start,streets,brakes,wing,air,trim,control,sources};
let dispose=()=>{};
async function show(){
  dispose();dispose=()=>{};
  const current=chapters.findIndex(([slug])=>slug===location.hash.slice(1));
  const i=Math.max(0,current),[id,zh,en]=chapters[i];
  const title=L(zh,en),manual=L('飞行手册','Flight manual');
  document.title=title+' · '+manual+' · Roadster';
  $('.issue').textContent='R / '+MODEL_VERSION;
  $('#book-title').textContent=manual;
  $('#play').textContent=L('进入模拟器','Enter simulator')+' ↗';
  $('.edition').textContent=L('实验车','Prototype')+' 02 · 120 Hz';
  $('nav').innerHTML=chapters.map(([slug,zh,en],n)=>`<a href="#${slug}" ${n===i?'aria-current="page"':''}><b>${number(n)}</b>${L(zh,en)}</a>`).join('');
  const active=$('nav a[aria-current]');
  $('nav').scrollLeft=active.offsetLeft-$('nav').offsetLeft-12;
  $('article').innerHTML=`<div class="folio">${number(i)} / ${number(chapters.length-1)}<span></span>${title}</div>`+pages[id]();
  const sibling=n=>{
    if(!chapters[n])return '<span></span>';
    const [slug,zh,en]=chapters[n];
    return `<a href="#${slug}">${n<i?'← ':''}${L(zh,en)}${n>i?' →':''}</a>`;
  };
  $('footer').innerHTML=sibling(i-1)+sibling(i+1);
  window.scrollTo(0,0);
  const demo=$('#manual-lab'),refs=$('#references');
  if(demo){
    try{
      const {mountLab}=await import('./handbook-demos.js');
      if(demo.isConnected)dispose=mountLab(demo,id,L);
    }catch(error){
      demo.textContent=L('实验无法打开。','Experiment unavailable. ')+error.message;
      demo.setAttribute('aria-busy','false');
    }
  }
  if(refs){
    try{
      const data=await (await fetch('./research.json')).json();
      for(const entry of data.sources){
        if(!entry.url.startsWith('https://'))continue;
        const a=document.createElement('a');a.href=entry.url;
        const name=document.createElement('strong');name.textContent=entry.title+' ↗';
        const span=document.createElement('span');span.textContent=L(...entry.type);
        a.append(name,span);refs.append(a);
      }
    }catch{refs.textContent=L('来源清单暂不可用。','Source list unavailable.');}
  }
}
setLanguage(getLanguage(),{persist:false});
$('#language').value=getLanguage();
$('#language').onchange=e=>{setLanguage(e.target.value);show();};
addEventListener('hashchange',show);
show();
