import {getLanguage} from './i18n.js';
import {exportJson,exportFile} from './export-download.js';
import {STANDARD,identificationCSV} from './identification.js';
import {inspectionPlot} from './identification-chart.js';

const issueText={
  'no-input':['没有足够的指令变化。请使用多级脉冲。','Apply a larger input with several distinct steps.'],
  'no-closing':['只开不关，无法辨识关闭时间。请改用多级脉冲。','There is no closing edge. Choose stepped pulses to measure both directions.'],
  'no-response':['传感器未记录到正向响应。','No positive sensor response was detected.'],
  'pressure':['储罐已隔离，恒增益和定质量假设失效。请换用外接气源。','The tank isolated. Constant gain and mass no longer hold. Use an external supply.'],
  'mass-change':['质量在试验中变化。请换用外接气源。','Mass changed during the trial. Use an external supply.'],
  rank:['数据不足以区分三个参数。','The samples cannot separate all three parameters.'],
  bound:['时间常数触及搜索边界。','A time constant reached the search boundary.'],
  'ambiguous-delay':['数个时延解释得同样好，时间常数也可能随之改变。','Competing delays fit almost equally well. The inferred time constants may shift.'],
  uncertain:['至少一项参数的条件标准差超过估值的 10%。','At least one conditional standard deviation exceeds 10% of its estimate.'],
  'mass-bias':['称重有偏差。仅靠速度只能确定增益与质量的比值，验证误差很小也可能估错推力。','Biased mass. Velocity identifies only gain divided by mass. Even a good prediction can give the wrong thrust.'],
  validation:['新波形的误差超出预设范围。请检查噪声与初始读数。','Prediction error exceeds the screening limit. Check noise and the initial reading.'],
  'invalid-settings':['请检查参数和种子。','Check your settings and seed.'],
  'invalid-flight':['试验违反自由飞行条件，已停止。','Free-flight conditions were violated. The trial stopped.'],
  'invalid-archive':['请选择本工具导出的辨识 JSON。','Choose a JSON record exported from this lab.'],
  'capture-mismatch':['原始读数与当前求解器复测不符，未载入。','The current simulator could not reproduce the recorded samples. Import stopped.']
};
const fixed=(v,digits=2)=>Number.isFinite(v)?v.toFixed(digits):'—';
const precise=(v,digits=2)=>Math.abs(v)<.5*10**(-digits)?'< '+(10**(-digits)).toFixed(digits):fixed(v,digits);

function layout(l){
  const option=(value,zh,en)=>`<option value="${value}">${l(zh,en)}</option>`;
  return `<div class="id-shell">
    <div class="id-nav">
      <div class="id-brand"><svg viewBox="0 0 56 36" aria-hidden="true"><path d="M1 31H12V6H33V31H55" stroke-dasharray="3 4"/><path d="M1 31H12Q17 6 31 6H33Q37 31 52 31H55"/></svg>
        <div><small>ROADSTER / SYSTEM ID</small><h2 id="ident-title">${l('主喷口动态辨识','Lift valve identification')}</h2></div>
      </div>
      <button id="ident-close" type="button">${l('返回','Back')} <span aria-hidden="true">×</span></button>
      <div class="id-actions">
        <button class="id-mobile" id="ident-jump">${l('试验设置','Setup')}</button>
        <button id="ident-import">${l('导入复算','Recompute')}</button><input hidden id="ident-file" type="file" accept=".json,application/json">
        <button id="ident-json" disabled>${l('导出','Save')} JSON</button><button id="ident-csv" disabled>CSV ↓</button>
      </div>
    </div>
    <div class="id-scroll">
      <div class="id-grid">
        <form id="ident-config">
          <div class="id-line"><h3>${l('试验设置','Experiment')}</h3><button type="button" class="id-link" id="ident-reset">${l('恢复默认','Reset')}</button></div>
          <fieldset><legend>${l('传感器','Observation')}</legend>
            <div class="id-tabs"><button type="button" data-sensor="force">${l('推力计','Thrust')}</button>
              <button type="button" data-sensor="velocity">${l('仅速度','Velocity only')}</button></div>
          </fieldset>
          <label>${l('四路同步主喷口','Four synchronized lift valves')}
            <select id="ident-specimen">
              ${option('stock','原厂件 · 外接气源','Stock · External supply')}
              ${option('replacement','替换件 · 外接气源','Replacement · External')}
              ${option('finite','有限气源 · 50 bar 隔离','Finite · 50 bar cutoff')}
            </select>
          </label>
          <label>${l('训练指令','Training input')}
            <select id="ident-excitation">${option('steps','多级脉冲','Stepped pulses')}${option('ramp','单向渐开','Opening ramp only')}</select>
          </label>
          <label id="ident-weigh">${l('估算采用的质量','Assumed mass')}
            <select id="ident-massRatio">${option('0.9','低估 10%','10% too low')}${option('1','独立称重','Independently weighed')}${option('1.1','高估 10%','10% too high')}</select>
          </label>
          <label>${l('测量噪声 · 标准差','Measurement noise · SD')}
            <select id="ident-noise">
              ${option('none','无噪声','No noise')}<option value="lab"></option><option value="rough"></option>
            </select>
          </label>
          <div class="id-pair">
            <label>${l('时延 · 采样步','Lag · samples')}
              <select id="ident-lag">${Array.from({length:6},(_,i)=>`<option value="${i}">${i} / ${fixed(i/120*1000,1)} ms</option>`).join('')}</select>
            </label>
            <label>${l('噪声种子','Noise seed')}<input id="ident-seed" type="number" required inputmode="numeric" min="1" max="999999" step="1"></label>
          </div>
          <div class="id-runline"><button id="ident-run" type="submit">${l('采样并辨识','Run experiment')}</button>
            <button type="button" id="ident-next">${l('换种子','New seed')}</button>
          </div>
          <p id="ident-draft"></p>
          <div class="id-protocol">
            <strong>120 Hz · ${l('竖直自由飞行','Vertical free flight')}</strong>
            <p>${l('同一组阀门分别执行两段指令。用 3.2 s 估计参数，再用独立的 2.4 s 扫频与短脉冲检验预测。','Fit 3.2 s of data, then predict a separate 2.4 s sweep and pulse pair from a fresh flight.')}</p>
            <p>${l('无风、无气阻、无接触。拟合器看不到台架真值与注入时延。','No wind, drag or contact. The fitter never sees the benchmark values or sensor lag setting.')}</p>
          </div>
        </form>
        <div id="ident-output" tabindex="-1">
          <div class="id-result-head">
            <div id="ident-state" role="status" aria-live="polite"></div>
            <button id="ident-reveal" class="id-link" aria-pressed="false"></button>
          </div>
          <div id="ident-alert" hidden role="alert"></div>
          <div id="ident-report" hidden>
            <div id="ident-metrics"></div>
            <div id="ident-warnings" hidden></div>
            <div class="id-plot-head">
              <div class="id-tabs" role="group" aria-label="${l('采样序列','Trial')}">
                <button data-role="training">${l('训练','Training')}</button><button data-role="validation">${l('留出验证','Holdout')}</button>
              </div>
              <div id="ident-rmse"></div>
            </div>
            <div class="id-legend"><span>${l('指令','Input')}</span><span>${l('实测','Measured')}</span>
              <span data-estimate>${l('预测','Prediction')}</span><span data-estimate>${l('残差','Residual')}</span>
              <button id="ident-equivalent" class="id-link" aria-pressed="false"></button>
            </div>
            <div id="ident-trace" tabindex="0" role="slider" aria-valuemin="1" aria-label="${l('左右方向键逐点查阅','Step through samples with arrow keys')}"></div>
            <div id="ident-reading"></div><p id="ident-tip"></p>
            <details id="ident-delay"><summary>${l('时延与阀门响应能区分吗？','Can delay be separated from valve dynamics?')}</summary>
              <div id="ident-profile"></div>
            </details>
            <details><summary>${l('试验边界与复算','Assumptions and reproduction')}</summary>
              <div id="ident-method"></div>
            </details>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

export function createIdentificationPanel({root,onClose}){
  const en=getLanguage()==='en',l=(zh,english)=>en?english:zh;
  root.setAttribute('data-no-i18n','');root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');
  root.setAttribute('aria-labelledby','ident-title');root.innerHTML=layout(l);
  const el=id=>root.querySelector('#ident-'+id),all=selector=>[...root.querySelectorAll(selector)];
  let sensor,report=null,worker=null,plot=null,sequence=0,role='validation',reveal=false,thrust=false;
  const fields=['specimen','excitation','noise','lag','seed','massRatio'];
  const issue=code=>issueText[code]?l(...issueText[code]):l('无法完成试验。请重新采样。','Trial unavailable. Please try again.');
  function config(){
    return Object.fromEntries([['sensor',sensor],...fields.map(k=>[k,typeof STANDARD[k]==='number'?+el(k).value:el(k).value])]);
  }
  function changeSensor(value){
    sensor=value;
    const velocity=sensor==='velocity';
    all('[data-sensor]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sensor===sensor)));
    el('weigh').hidden=!velocity;
    if(!velocity)el('massRatio').value='1';
    el('noise').options[1].textContent=l('常规','Lab')+' · '+(velocity?'0.006 m/s':'350 N');
    el('noise').options[2].textContent=l('强噪声','Stress')+' · '+(velocity?'0.35 m/s':'10 kN');
  }
  function populate(c){
    changeSensor(c.sensor);
    for(const k of fields)el(k).value=String(c[k]);
  }
  function dirty(){
    const altered=!report||Object.entries(config()).some(([k,v])=>report.config[k]!==v);
    el('draft').textContent=altered&&!worker?l('设置已改变，请重新采样。','Settings changed. Run to update results.'):'';
    el('json').disabled=el('csv').disabled=!!worker||altered;
    el('report').classList.toggle('id-stale',altered);
  }
  function metrics(){
    const f=report.fit;
    el('reveal').hidden=!f;
    el('reveal').setAttribute('aria-pressed',String(reveal));
    el('reveal').textContent=reveal?l('查看不确定度','Show uncertainty'):l('揭晓台架真值','Reveal reference');
    const rows=[
      ['openS',l('开启时间常数','Opening τ'),1000,'ms',2],
      ['closeS',l('关闭时间常数','Closing τ'),1000,'ms',2],
      ['gainN',l('总推力增益','Total gain'),.001,'kN',2],
      ['delaySteps',l('传感器时延','Delay'),1,l('步','ticks'),0]
    ];
    el('metrics').innerHTML=rows.map(([key,label,scale,unit,digits])=>{
      const sub=!f?'':reveal?l('真值','Ref')+' '+fixed(report.reference[key]*scale,digits)+' '+unit:
        key==='delaySteps'?fixed(f[key]*1000/120,2)+' ms':'σ '+precise(f.sigma[key]*scale,3)+' '+unit;
      return `<div><span>${label}</span><b>${f?fixed(f[key]*scale,digits):'—'} <small>${unit}</small></b><em>${sub}</em></div>`;
    }).join('');
  }
  function trace(){
    const rec=report[role],force=rec.samples.channel==='force',p=report.predictions?.[role];
    const unit=force?' N':' m/s',wave=role==='validation'?l('扫频与短脉冲','Sweep and short pulses'):
      report.config.excitation==='steps'?l('多级脉冲','Stepped pulses'):l('单向渐开','Opening ramp');
    all('[data-role]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.role===role)));
    el('equivalent').hidden=force;
    el('equivalent').setAttribute('aria-pressed',String(thrust));
    el('equivalent').textContent=thrust?l('看原始速度','Show velocity'):l('从速度还原推力','Infer thrust');
    el('rmse').textContent=p?'RMSE  '+precise(p.rmse,force?1:4)+unit:wave;
    all('[data-estimate]').forEach(node=>node.hidden=!p);
    plot.show(report,role,thrust);
    el('tip').textContent=thrust?l('差分会放大噪声。上方 RMSE 仍按原始速度计算。','Differencing magnifies noise. RMSE above still uses raw velocity.'):
      wave+' · '+rec.samples.commands.length+l(' 点',' samples')+' · '+l('拖动或按方向键查看读数','Drag or use arrow keys to inspect');
  }
  function details(){
    const {training:t,validation:v,fit:f,config:c}=report;
    const force=c.sensor==='force',unit=force?' N':' m/s';
    el('delay').hidden=!f;
    if(f){
      const headings=[l('步','Lag'),l('开启','Open')+' ms',l('关闭','Close')+' ms','kN','RMSE'+unit];
      el('profile').innerHTML=`<table><thead><tr>${headings.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>`+
        f.profile.map(x=>`<tr class="${x.delaySteps===f.delaySteps?'id-chosen':''}"><td>${x.delaySteps===f.delaySteps?'✓ ':''}${x.delaySteps}</td>
          <td>${fixed(1000*x.openS)}</td><td>${fixed(1000*x.closeS)}</td><td>${fixed(x.gainN/1000)}</td><td>${precise(x.rmse,force?1:4)}</td></tr>`).join('')+
        '</tbody></table><p>'+l('只用训练数据比较 0 至 5 步时延。忽略时延可能把慢传感器误认为慢阀。σ 为所选时延下的局部标准差，未计入其他时延和模型误差。',
          'Only training data select the delay. Ignoring latency can look like a slower valve. Each σ is local to the selected lag and omits alternative lags and model error.')+'</p>';
    }
    const obs=force?l('推力计测量四路主喷口每个采样间隔的合力均值。','The sensor reads the mean combined lift over each sample interval.'):
      l('速度模式只使用竖直速度。按已知重力和采用质量积分预测速度，训练时同时估计初速。留出预测从新试验的首次读数开始。','Only vertical velocity is observed. Integrate with known gravity and assumed mass, fitting the training initial velocity. The holdout starts from its own first reading.');
    el('method').innerHTML=`<p>${obs}</p>
      <p>${l('一阶阀门，开启与关闭分别搜索 4–250 ms。通过输出误差最小二乘估计全开总推力，不单独区分四个阀门。两次试验都从关闭状态起步，不继承飞行状态。','Separate opening and closing constants span 4–250 ms. Output-error least squares estimates total full-command lift. Individual valves cannot be separated. Both flights start afresh with closed valves.')}</p>
      <p>${l('真实质量','Actual mass')} ${fixed(t.rig.massKg)} kg · ${l('起始压力','Start pressure')} ${t.rig.pressureStartBar.toFixed(1)} bar
      ${force?'':' · '+l('估算质量','Assumed mass')+' '+fixed(t.samples.massKg)+' kg'}</p>
      <p>${l('独立噪声种子','Separate noise seeds')} ${t.seed} / ${v.seed} · ${l('噪声标准差','Noise SD')} ${t.noiseSD}${unit}</p>
      <p>${l('JSON 保留两段原始数据。导入时用当前求解器逐点复测，再从原始读数重新拟合。CSV 包含逐点残差。','JSON keeps both raw records. Import replays them against this simulator before fitting the original readings. CSV includes per-sample residuals.')}</p>
      <p>${report.modelVersion} · ${report.modelBuildId.slice(0,12)}</p>`;
  }
  function show(imported=false){
    const messages={identified:l('已辨识','Identified'),review:l('需复核','Review'),rejected:l('无法辨识','Not identifiable')};
    el('state').textContent=(imported?l('已复算 · ','Recomputed · '):'')+messages[report.status];
    el('state').dataset.status=report.status;
    el('state').dataset.imported=String(imported);
    el('warnings').hidden=!report.issues.length;
    el('warnings').textContent=report.issues.map(issue).join(' ');
    const step=report.training.rig.firstLimitedStep;
    if(step!==null)el('warnings').textContent+=' '+l('训练首次限压','First pressure limit')+' '+fixed(step/120,3)+' s';
    el('report').hidden=false;metrics();details();trace();dirty();
  }
  function stop(){
    sequence++;worker?.terminate();worker=null;
    el('output').removeAttribute('aria-busy');
  }
  function run(archive=null){
    stop();
    const ticket=sequence;
    el('alert').hidden=true;el('report').hidden=true;el('reveal').hidden=true;
    el('output').setAttribute('aria-busy','true');
    el('state').dataset.status='running';
    el('state').textContent=archive?l('正在复算…','Recomputing…'):l('正在独立采样与拟合…','Sampling and fitting…');
    el('draft').textContent='';el('json').disabled=el('csv').disabled=true;
    const fail=code=>{
      if(ticket!==sequence)return;
      stop();
      if(report)show();else{el('state').dataset.status='error';el('state').textContent=l('试验未完成','Trial stopped');}
      el('alert').textContent=issue(code);el('alert').hidden=false;
    };
    try{
      worker=new Worker(new URL('./identification-worker.js',import.meta.url),{type:'module'});
      worker.onmessage=({data})=>{
        if(ticket!==sequence)return;
        if(!data.report){fail(data.error);return;}
        stop();report=data.report;
        if(archive)populate(report.config);
        role=report.fit?'validation':'training';thrust=false;reveal=false;
        show(!!archive);
      };
      worker.onerror=()=>fail();
      worker.onmessageerror=()=>fail();
      worker.postMessage(archive?{archive}:{config:config()});
    }catch{fail();}
  }
  function scrollTo(id){
    el(id).scrollIntoView({block:'start',behavior:'instant'});el(id).focus({preventScroll:true});
  }
  function launch(){
    if(!el('config').reportValidity())return;
    run();
    if(root.clientWidth<800)scrollTo('output');
  }
  all('[data-sensor]').forEach(b=>b.onclick=()=>{changeSensor(b.dataset.sensor);dirty();});
  el('config').oninput=dirty;
  el('config').onsubmit=e=>{e.preventDefault();launch();};
  el('next').onclick=()=>{el('seed').value=Number(el('seed').value)%999999+1;launch();};
  el('reset').onclick=()=>{populate(STANDARD);launch();};
  el('config').tabIndex=-1;el('jump').onclick=()=>scrollTo('config');
  el('reveal').onclick=()=>{reveal=!reveal;metrics();};
  all('[data-role]').forEach(b=>b.onclick=()=>{role=b.dataset.role;trace();});
  el('equivalent').onclick=()=>{thrust=!thrust;trace();};
  el('csv').onclick=()=>{const source=report;return exportFile(()=>identificationCSV(source),'roadster-valves.csv','text/csv;charset=utf-8');};
  el('json').onclick=()=>{const source=report;return exportJson(()=>source,'roadster-valves.json');};
  el('import').onclick=()=>el('file').click();
  el('file').onchange=async e=>{
    const file=e.target.files?.[0];e.target.value='';if(!file)return;
    const ticket=sequence;
    try{
      if(file.size>1024*1024)throw Error();
      const archive=JSON.parse(await file.text());
      if(ticket!==sequence)return;
      if(!archive)throw Error();
      run(archive);
    }catch{
      if(ticket!==sequence)return;
      el('alert').textContent=issue('invalid-archive');el('alert').hidden=false;
    }
  };
  el('close').onclick=close;
  root.onkeydown=e=>{
    if(e.key!=='Tab'||document.querySelector('body>.export-job-card:not([hidden])'))return;
    const items=all('button,select,input,summary,[tabindex="0"]').filter(x=>!x.disabled&&x.getClientRects().length);
    if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1).focus();}
    else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus();}
  };
  function close(){
    if(root.hidden)return;
    stop();plot?.destroy();plot=null;root.hidden=true;onClose();
  }
  return {open(){
    if(!root.hidden&&plot)return;
    root.hidden=false;el('alert').hidden=true;
    plot=inspectionPlot(el('trace'),el('reading'),l);
    root.querySelector('.id-scroll').scrollTop=0;el('close').focus({preventScroll:true});
    if(!report){populate(STANDARD);run();}else show();
  },close};
}
