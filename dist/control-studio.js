import {HEIGHT_TEMPLATES as T,validateHeightAlgorithm} from './bounded-height-controller.js';
import {parseFormula,printFormula,pdGains} from './control-expression.js';
import {RATES,LAGS_MS,hoverScreen} from './hover-linear.js';
import {CHECKS,checkPair,pairLibrary,decisionCsv} from './control-pair.js';
import {createScope,traceOptions} from './control-scope.js';
import {canonicalJSON} from './experiment-records.js';
import {exportJson,exportFile} from './export-download.js';
import {getLanguage} from './i18n.js';

const presets={
  pd:T.pd,
  quick:parseFormula('7.2 * e - 4.6 * v',{...T.pd,name:'PD / quick'}).algorithm,
  edge:parseFormula('17 * e - 6 * v',{...T.pd,name:'PD / high gain'}).algorithm,
  filtered:T.filteredPI
};
const labels={
  pd:['基础 PD','Standard PD'],quick:['快速 PD','Quick PD'],edge:['高增益 PD','High gain PD'],
  filtered:['PI + 速度低通','PI + filtered velocity'],draft:['实验台草稿','Lab draft'],
  reference:['基准','Nominal'],reserve:['横风','Crosswind'],stress:['强风','Gust'],
  conditioning:['接近稳定边界或求解病态','Near a boundary or ill-conditioned'],
  time:['含显式时间项','Time-varying expression'],
  bias:['零记忆状态不是平衡点','Zero memory is not an equilibrium'],
  corner:['平衡点处导数不唯一','Ambiguous derivative at hover'],
  fault:['平衡点处公式计算失败','Formula fault at hover']
};
const f=(x,n=3)=>Number.isFinite(x)?x.toFixed(n):'—';
const selectOptions=(values,print=v=>v)=>values.map(v=>`<option value="${v}">${print(v)}</option>`).join('');
const same=(a,b)=>canonicalJSON(a)===canonicalJSON(b);

function markup(L){
  const options=values=>selectOptions(Object.keys(values),k=>L(...labels[k]));
  return `<div class="cs-shell">
    <header class="cs-head">
      <div><small>RFL &nbsp; / &nbsp; VECTOR 07</small><h1 id="cs-title">${L('高度控制器','Height controller')}</h1></div>
      <div class="cs-actions">
        <button data-cs="jump" class="cs-jump">${L('曲线','Plot')} ↓</button>
        <button data-cs="stage">${L('将 B 送至着陆实验台','Use B in landing lab')} ↗</button>
        <button data-cs="close" aria-label="${L('关闭','Close')}" autofocus>×</button>
      </div>
    </header>
    <main class="cs-main">
      <aside class="cs-editor">
        <div class="cs-row"><h2><i class="cs-b">B</i> ${L('控制律','Control law')}</h2>
          <select data-cs="preset" aria-label="${L('控制律模板','Controller preset')}">
            ${options({...presets,draft:null})}<option value="custom" disabled>${L('自定义','Custom')}</option>
          </select>
        </div>
        <label class="cs-formula">
          <span>${L('垂直加速度指令','Vertical acceleration')} <em>m/s²</em></span>
          <textarea data-cs="formula" aria-label="${L('控制公式','Formula')}" maxlength="4096" spellcheck="false" autocomplete="off" rows="2"></textarea>
        </label>
        <div class="cs-help" data-cs="valid" role="status"></div>
        <details><summary>${L('变量、函数与示例','Signals, functions & examples')}</summary>
          <div class="cs-note">
            ${L('e = r − h（高度误差），r 为目标高度，h 为测量高度。v 为向上速度，t 为任务时间，dt 为控制周期。长度用 m，时间用 s。','e = r − h. Target r and measured height h in m. Upward speed v in m/s. Task time t and control period dt in s.')}
            <code>+ − * / &nbsp; min(a,b) &nbsp; max(a,b)<br>clamp(x, lo, hi)<br>integrate(e, 2, 0)<br>filter(v, 0.08, 1)</code>
            ${L('减号用键盘 -。积分与滤波的第二项分别是积分限值与时间常数。末项为独立记忆槽 0–3，不得重复。共限 80 个节点、14 层。','Type ASCII minus. The second argument sets integral bound or filter time constant. Assign a unique final slot 0–3. Up to 80 nodes, depth 14.')}
          </div>
        </details>
        <div class="cs-gains" data-cs="gains">
          <label>Kₚ <input type="range" data-cs="kp" min="0" max="32" step=".1" aria-label="Kp"><output data-cs="p"></output></label>
          <label>Kᵥ <input type="range" data-cs="kd" min="0" max="12" step=".1" aria-label="Kv"><output data-cs="d"></output></label>
        </div>
        <div class="cs-settings">
          <label>${L('采样','Rate')} · Hz<select data-cs="hz">${selectOptions(RATES)}</select></label>
          <label>${L('限幅','Limit')} · m/s²<input data-cs="bound" type="number" min=".1" max="6" step="any"></label>
          <label>${L('斜率','Slew')} · m/s³<input data-cs="slew" type="number" min=".1" max="30" step="any"></label>
        </div>
        <div class="cs-row cs-pin"><button data-cs="pin">${L('设 B 为基线 A','Pin B as A')}</button><button data-cs="undo">${L('还原基线','Reset A')}</button></div>
        <section class="cs-linear">
          <h2>${L('局部稳定性预检','Local stability')}</h2>
          <p>${L('理想垂直轴 · 采样率 × 执行器时间常数','Ideal vertical axis · rate × actuator time constant')}</p>
          <p data-cs="latency"></p>
          <div data-cs="grid" class="cs-grid"></div>
          <div class="cs-legend"><span>✓ ${L('稳定','Stable')}</span><span>× ${L('不稳定','Unstable')}</span><span>· ${L('待定','Unknown')}</span></div>
          <div data-cs="radius"></div>
          <details><summary>${L('适用范围与矩阵','Assumptions & matrix')}</summary>
            <div class="cs-note">${L('在目标高度、零速度、控制器记忆清零处线性化。重力平衡，执行器为对称一阶环节，控制周期内保持指令。离散矩阵谱半径 ρ 小于 1 时渐近稳定。按仿真的物理步计入观测延迟。未计噪声、接触、饱和、姿态与供气限制。','Local linearization at target height, zero speed and memory. Balanced gravity, symmetric first-order actuation and held commands. Asymptotic stability requires spectral radius ρ below 1. Includes sampled sensor delay. Omits noise, contact, saturation, attitude and supply effects.')}
            <pre data-cs="matrix"></pre></div>
          </details>
        </section>
      </aside>
      <section class="cs-work">
        <div class="cs-row cs-conditions">
          <div><small>${L('完整动力学','FULL DYNAMICS')} &nbsp; / &nbsp; 120 Hz</small><h2 data-cs="task"></h2></div>
          <button class="cs-go" data-cs="run"></button>
        </div>
        <div class="cs-scenarios">
          ${Object.keys(CHECKS).map(k=>`<button data-case="${k}">${L(...labels[k])}</button>`).join('')}
          <label>${L('观测延迟','Delay')}<select data-cs="delay" aria-label="${L('观测延迟','Sensor delay')}">${selectOptions(Array.from({length:13},(_,k)=>k),n=>Number((n*1000/120).toFixed(2))+' ms')}</select></label>
        </div>
        <p data-cs="scenario"></p>
        <div class="cs-plot">
          <div class="cs-row"><select data-cs="signal" aria-label="${L('比较信号','Signal')}">
            ${traceOptions(L).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}
          </select><span data-cs="state" role="status"></span></div>
          <div class="cs-trace" data-cs="scope">
            <canvas></canvas>
            <input type="range" min="0" step="1" aria-label="${L('仿真时间','Simulation time')}">
            <div class="cs-probe"><output></output><span>${L('目标','Target')} <output></output></span><span class="cs-a">A <output></output></span><span class="cs-b">B <output></output></span></div>
          </div>
          <div class="cs-empty" data-cs="blank"><strong></strong><span></span></div>
        </div>
        <div class="cs-laws">
          <div><i class="cs-a">A</i><span data-cs="law-a"></span></div>
          <div><i class="cs-b">B</i><span data-cs="law-b"></span></div>
        </div>
        <div data-cs="results">
          <table><thead><tr><th>${L('着陆结果','Landing outcome')}</th><th class="cs-a" data-cs="out-a"></th><th class="cs-b" data-cs="out-b"></th><th>B − A</th></tr></thead><tbody data-cs="metrics"></tbody></table>
          <details><summary>${L('时间轴与统计口径','Clocks & criteria')}</summary><div class="cs-note" data-cs="notes"></div></details>
          <div class="cs-actions">
            <button data-cs="fly">${L('三维复飞 B','Fly B in 3D')}</button>
            <button data-cs="archive">${L('存入任务库','Archive pair')}</button>
            <button data-cs="json">JSON</button>
            <button data-cs="csv">CSV</button>
          </div>
        </div>
        <p class="cs-alert" data-cs="alert" role="status"></p>
      </section>
    </main>
  </div>`;
}

function displayStats($,pair,L,reasonName){
  const {baseline:a,candidate:b}=pair;
  const ok=a.status==='completed'&&b.status==='completed';
  const rows=[
    [L('进入稳态','Settling'),'s',s=>s.hoverSettlingTimeS],
    [L('最大超调','Overshoot'),'m',s=>s.takeoffHoldDurationS>=6?s.holdOvershootM:null],
    [L('抗扰高度 RMSE','Wind RMSE'),'m',s=>s.windResponse.complete?s.windResponse.heightRmseM:null],
    [L('前 6 s 用气','Gas to 6 s'),'kg',s=>s.takeoffHoldDurationS>=6?s.takeoffHoldGasKg:null],
    [L('指令受限','Command limited'),'s',s=>s.controllerLimitedSeconds],
    [L('接地下沉','Impact speed'),'m/s',s=>s.firstContact?.preContactVerticalMps],
    [L('接地倾角','Impact tilt'),'°',s=>s.firstContact?.tiltDeg],
    [L('终止时刻','End time'),'s',(s,r)=>r.durationS]
  ];
  for(const [id,r] of [['a',a],['b',b]]){
    const cell=$('out-'+id);
    cell.textContent=id.toUpperCase()+' · '+reasonName(r.reason);
    cell.classList.toggle('is-fail',r.status!=='completed');
  }
  $('metrics').innerHTML=rows.map(([name,unit,read])=>{
    const A=read(a.summary,a),B=read(b.summary,b);
    const diff=ok&&Number.isFinite(A)&&Number.isFinite(B)?B-A:null;
    return `<tr><th>${name} <em>${unit}</em></th><td>${f(A)}</td><td>${f(B)}</td><td>${diff>.0005?'+':''}${f(diff)}</td></tr>`;
  }).join('');
  const observation=a.observationPolicy.configuration;
  $('notes').textContent=[
    L('高度与速度在 1–6 s 末段连续保持 ±0.12 m 和 ±0.18 m/s 至少 0.5 s，稳态时间从 1 s 起算。RMSE 用 (2,6] s 的 480 步。缺失、工况未跑完或未达标显示 —。只有两组都落稳才计算差值。',
      'Settling starts at 1 s and requires the last ≥0.5 s through 6 s within ±0.12 m and ±0.18 m/s. RMSE covers 480 steps in (2,6] s. Missing and partial windows show —. Differences require two stable landings.'),
    L('曲线按 20 Hz 采样，指令和观测误差按各自控制频率。读数取光标时刻或之前最近的存储样本。竖虚线标出首次接地。加速度响应只取指令发出后首个物理步。CSV 保留每次控制更新。JSON 可导入任务库。',
      'Motion at 20 Hz, decisions and sensor errors at each control rate. Readout uses the last sample at or before the cursor. Vertical dashes mark touchdown. Acceleration is from the first physics step after each decision. CSV contains all updates. JSON loads into the lab.'),
    observation.positionNoiseM?L('位置 / 速度 / 姿态 / 角速率的独立均匀噪声幅值分别为 ±0.015 m、±0.035 m/s、±0.1°、±0.004 rad/s。','Uniform noise bounds on position, speed, Euler angles and rates are ±0.015 m, ±0.035 m/s, ±0.1° and ±0.004 rad/s.')+' Seed '+observation.seed+'.':'',
    a.initialSnapshot.stateLabel+' · '+a.algorithm.hash+' / '+b.algorithm.hash
  ].filter(Boolean).join('\n\n');
}

export function createControlStudio({root,bridge,onClose}){
  const L=(zh,en)=>getLanguage()==='en'?en:zh;
  root.innerHTML=markup(L);
  const $=k=>root.querySelector(`[data-cs="${k}"]`);
  const scope=createScope($('scope'),L);
  const cache=new Map(),delays={reference:0,reserve:9,stress:12};
  let draft,task,a,b,scenario='reference',result=null,job=null,state='idle',pending,pristine=true;
  const alert=message=>{$('alert').textContent=message;};
  function displayState(status,detail=''){
    state=status;root.dataset.status=status;
    const running=status==='running',done=status==='done';
    $('state').textContent=running?detail:done?L('同一初态','Matched start'):L('尚未复算','Not run');
    $('scope').hidden=!done;
    $('results').hidden=!done;
    $('blank').hidden=done;
    $('run').textContent=running?L('取消','Cancel'):L('运行 A / B','Run A / B');
    $('run').disabled=!b;
    $('blank').querySelector('strong').textContent=running?L('正在独立复算两次着陆','Computing both landings'):
      status==='invalid'?L('请修正公式或参数','Check the formula and limits'):L('运行当前控制律','Test this controller');
    $('blank').querySelector('span').textContent=detail||L('新结果将使用相同的初态与风场。','Both runs will start from the same snapshot and wind schedule.');
  }
  function gains(){
    const g=b?pdGains(b):null;
    const visible=g&&g.kp>=0&&g.kp<=32&&g.kd>=0&&g.kd<=12;
    $('gains').hidden=!visible;
    if(visible){
      $('kp').value=g.kp;$('kd').value=g.kd;
      $('p').textContent=String(+g.kp.toPrecision(4));
      $('d').textContent=String(+g.kd.toPrecision(4));
    }
  }
  function showGrid(){
    const grid=$('grid'),focusRate=grid.contains(document.activeElement)?document.activeElement.dataset.rate:null;
    if(!b){
      grid.replaceChildren();$('latency').textContent=$('radius').textContent=$('matrix').textContent='';
      return;
    }
    const cells=hoverScreen(b,task.targetHeightM,delays[scenario]);
    $('latency').textContent=L('当前观测延迟 ','Sensor delay ')+Number((delays[scenario]*1000/120).toFixed(2))+' ms';
    const flags=['<em>Hz/ms</em>',...LAGS_MS.map(lag=>`<em>${lag}</em>`)];
    for(const row of cells){
      const hz=row[0].controlHz;
      const ok=hz===b.controlHz;
      const describe=cell=>cell.stable===null?L('待定','unknown'):cell.stable?L('稳定','stable'):L('不稳定','unstable');
      const aria=row.map(cell=>cell.lagMs+' ms '+describe(cell)).join(', ');
      const button=(text,cls='',cell=null)=>`<button data-rate="${hz}" class="${cls}${ok?' selected':''}" ${
        cell?'tabindex="-1" title="'+hz+' Hz · '+cell.lagMs+' ms · '+describe(cell)+'" aria-hidden="true"':
        'aria-pressed="'+ok+'" aria-label="'+hz+' Hz · '+aria+'"'}>${text}</button>`;
      flags.push(button(String(hz),'cs-rate'));
      for(const cell of row){
        const cls=cell.stable===null?'unknown':cell.stable?'pass':'fail';
        flags.push(button(cls==='pass'?'✓':cls==='fail'?'×':'·',cls+(ok&&cell.lagMs===45?' chosen':''),cell));
      }
    }
    grid.innerHTML=flags.join('');
    if(focusRate)grid.querySelector(`.cs-rate[data-rate="${focusRate}"]`)?.focus({preventScroll:true});
    const detail=cells.flat().find(c=>c.controlHz===b.controlHz&&c.lagMs===45);
    const q=detail.radius;
    const rho=q&&q.hi-q.lo<.0001?f((q.hi+q.lo)/2,5):'—';
    $('radius').textContent=`${b.controlHz} Hz · 45 ms   ${detail.reason?L(...labels[detail.reason]):'ρ ≈ '+rho}`;
    $('matrix').textContent=detail.F?detail.F.map(row=>row.map(v=>v.toFixed(5).padStart(10)).join('')).join('\n'):'';
  }
  function showScenario(){
    for(const button of root.querySelectorAll('[data-case]')){
      const value=button.dataset.case;
      button.setAttribute('aria-pressed',String(scenario===value));
      const data=cache.get(value);
      button.dataset.outcome=data?[data.baseline,data.candidate].every(r=>r.status==='completed')?'ok':'fail':'';
    }
    const check=CHECKS[scenario];
    $('delay').value=delays[scenario];
    $('scenario').textContent=scenario==='reference'?
      L('规定变向风 · 无测量噪声 · 1 s 到达目标指令，6 s 开始下降。','Scripted wind reversals · noise off · target at 1 s, descend at 6 s.'):
      (scenario==='reserve'?'12 ± 4':'20 ± 10')+L(' m/s 档 · 风场种子 ',' m/s profile · wind seed ')+check.seed+
      L(' · 内外环共用有噪声的观测。',' · both loops use noisy sensing.');
    $('task').textContent=task.targetHeightM+' m  /  '+task.initialPressureBar+' bar  /  '+
      (task.supplyMode==='bench'?L('外接供气','Bench'):L('车载储气','Onboard'))+
      (task.nozzleScale<1?'  /  FL × '+task.nozzleScale:'');
  }
  function showPair(){
    result=cache.get(scenario)??null;
    showScenario();
    if(!result){
      displayState(b?'idle':'invalid');
      scope.update(null);
      return;
    }
    displayState('done');
    displayStats($,result,L,bridge.reason);
    $('fly').disabled=!bridge.liveAvailable();
    scope.update(result,$('signal').value);
  }
  function stop(){
    job?.terminate();
    job=null;
  }
  function recompute(){
    stop();
    alert('');
    const formula=$('formula'),previous=b;
    const custom=$('preset').value==='custom',preset=$('preset').value==='draft'?draft:presets[$('preset').value];
    try{
      const base={...T.pd,name:custom?'Custom / B':preset.name,controlHz:+$('hz').value,
        outputLimit:$('bound').valueAsNumber,slewLimit:$('slew').valueAsNumber};
      const def=parseFormula(formula.value,base);
      b=def.algorithm;
      $('valid').textContent=L('e 高度误差 · v 上升速度','e height error · v climb rate')+'  /  '+def.nodeCount+' '+L('节点','nodes');
      formula.removeAttribute('aria-invalid');
    }catch(error){
      b=null;
      $('valid').textContent=error.message;
      formula.setAttribute('aria-invalid','true');
    }
    if(!same(previous??null,b))cache.clear();
    $('pin').disabled=!b;
    $('stage').disabled=!b;
    $('undo').disabled=same(a,draft);
    const describe=law=>`${printFormula(law)}   ·   ${law.controlHz} Hz  /  ±${law.outputLimit}  /  ${law.slewLimit}`;
    $('law-a').textContent=describe(a);$('law-b').textContent=b?describe(b):'—';
    gains();showGrid();showPair();
  }
  function preset(value){
    const x=value==='draft'?draft:presets[value];
    $('preset').value=value;
    $('formula').value=printFormula(x);
    $('hz').value=x.controlHz;
    $('bound').value=x.outputLimit;
    $('slew').value=x.slewLimit;
    recompute();
  }
  function run(){
    if(job){stop();showPair();return;}
    if(!b)return;
    alert('');
    const spec={task,scenario,a,b,delaySteps:delays[scenario]};
    let worker;
    const fail=message=>{stop();showPair();alert(L('计算失败 · ','Run failed · ')+message);};
    try{
      worker=job=new Worker(new URL('./control-worker.js',import.meta.url),{type:'module'});
      const progress=(index,timeS)=>displayState('running',`${index?'B':'A'}  ·  ${f(timeS,1)} s  /  ${task.timeoutS} s`);
      progress(0,0);
      worker.onmessage=({data})=>{
        if(job!==worker)return;
        try{
          if(data.error)return fail(data.error);
          if(data.progress)return progress(data.progress.index,data.progress.timeS);
          const pair=checkPair(data.result,spec);
          stop();cache.set(scenario,pair);showPair();
        }catch(error){fail(error.message);}
      };
      worker.onerror=e=>{if(job===worker)fail(e.message);};
      worker.onmessageerror=()=>{if(job===worker)fail('Worker message');};
      worker.postMessage(spec);
    }catch(error){fail(error.message);}
  }
  function finish(target){
    stop();pending=target;root.close();
  }
  root.onclose=()=>{
    stop();
    const target=pending;
    pending=null;
    onClose(target);
  };
  root.oncancel=e=>{e.preventDefault();finish(null);};
  $('close').onclick=()=>finish(null);
  $('preset').onchange=e=>preset(e.target.value);
  $('signal').onchange=e=>{if(result)scope.update(result,e.target.value,false);};
  $('run').onclick=run;
  for(const id of ['hz','formula','bound','slew','kp','kd']){
    $(id).oninput=()=>{
      if(id==='kp'||id==='kd'){
        const g=pdGains(b);
        const kp=id==='kp'?+$('kp').value:g.kp,kd=id==='kd'?+$('kd').value:g.kd;
        $('formula').value=`${kp} * e - ${kd} * v`;
      }
      $('preset').value='custom';recompute();
    };
  }
  $('grid').onclick=e=>{
    const rate=e.target.closest('[data-rate]')?.dataset.rate;
    if(!rate||rate===$('hz').value)return;
    $('hz').value=rate;$('hz').oninput();
  };
  $('pin').onclick=()=>{if(b){a=b;cache.clear();recompute();}};
  $('undo').onclick=()=>{a=draft;cache.clear();recompute();};
  for(const button of root.querySelectorAll('[data-case]'))button.onclick=()=>{
    if(scenario===button.dataset.case)return;
    stop();
    scenario=button.dataset.case;
    alert('');
    showGrid();showPair();
    if(b&&!result)run();
  };
  $('delay').onchange=()=>{
    stop();delays[scenario]=+$('delay').value;
    cache.delete(scenario);alert('');
    showGrid();showPair();
    if(b)run();
  };
  const work=root.querySelector('.cs-work');
  const overPlot=()=>work.getBoundingClientRect().top<root.clientHeight*.45;
  root.onscroll=()=>$('jump').textContent=overPlot()?L('编辑 ↑','Edit ↑'):L('曲线 ↓','Plot ↓');
  $('jump').onclick=()=>{
    if(overPlot())root.scrollTop=0;
    else work.scrollIntoView({block:'start'});
  };
  $('stage').onclick=()=>{
    if(!b)return;
    try{bridge.stage(b);finish('setup');}
    catch(error){alert(error.message);}
  };
  $('fly').onclick=()=>{
    if(!result)return;
    try{
      if(!bridge.liveAvailable())throw Error(L('三维现场不可用','Live scene unavailable'));
      finish({fly:pairFromCache().candidate});
    }catch(error){alert(error.message);}
  };
  $('archive').onclick=()=>{
    if(!result)return;
    try{bridge.archive(pairFromCache());finish('analysis');}
    catch(error){alert(error.message);}
  };
  function pairFromCache(){
    return checkPair(result,{task,scenario,a,b,delaySteps:delays[scenario]});
  }
  async function download(json){
    if(!result)return;
    try{
      const pair=pairFromCache(),name='height-'+scenario+'-'+pair.candidate.id;
      const reply=await (json?exportJson(()=>pairLibrary(pair),name+'.json'):exportFile(()=>decisionCsv(pair),name+'.csv','text/csv;charset=utf-8'));
      if(reply?.error)alert(reply.error);
    }catch(error){alert(error.message);}
  }
  $('json').onclick=()=>download(true);
  $('csv').onclick=()=>download(false);
  return {
    open(){
      const input=bridge.read();
      const reset=pristine||!same(task,input.task)||!same(draft,input.algorithm);
      if(reset){
        task=input.task;
        draft=a=validateHeightAlgorithm(input.algorithm).algorithm;
        cache.clear();scenario='reference';
        preset(same(draft,T.pd)?'quick':'draft');
      }
      pristine=false;
      root.showModal();
      root.scrollTop=0;
      showPair();
      if(b&&!result&&reset)run();
    },
    dispose(){stop();scope.dispose();}
  };
}
