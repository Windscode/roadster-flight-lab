import {motionForm} from './review-motion-panel.js';
import {EXPERIMENT_MARKS,GROUPS,METRICS,HZ,f} from './review-tape.js';

export const pairs={flip:['roll','pitch'],brake:['dry','wet'],wind:['calm','gust']};
export const samples={
  roll:['完整滚转','Full roll'],pitch:['后空翻','Backflip'],
  dry:['干地制动','Dry braking'],wet:['湿地制动','Wet braking'],
  calm:['静风着陆','Calm landing'],gust:['阵风着陆','Gust landing']
};
export const bundles={
  flight:['飞行','Flight','y','vy','thrust'],
  attitude:['姿态','Attitude','roll','pitch','omega'],
  jump:['空地接力','Jump & stop','forward','y','pressure'],
  road:['制动','Braking','forward','brake','distance'],
  grip:['附着','Grip','FRS','FRN','abs'],
  battery:['电耗','Battery','net','regen','heat'],
  gas:['气源','Supply','pressure','flow','throughput'],
  crosswind:['侧风','Crosswind','x','windX','roll']
};
const text=(key,hint)=>`<span data-rv="${key}">${hint}</span>`;
const options=(set,L)=>Object.entries(set).map(([key,[zh,en]])=>`<option value="${key}">${L(zh,en)}</option>`).join('');
const icons={
  back:'M6 5v14 M18 5 8 12l10 7Z',next:'M18 5v14 M6 5l10 7-10 7Z',pause:'M8 5v14M16 5v14',play:'M6 4v16l13-8Z',
  start:'M4 5v14 M20 5l-7 7 7 7M12 5l-7 7 7 7',end:'M20 5v14 M4 5l7 7-7 7M12 5l7 7-7 7',
  open:'M4 6V4h6M14 4h6v6M20 14v6h-6 M10 20H4v-6',
  csv:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  close:'M6 6l12 12M6 18 18 6',
  file:'M3 6h7l2 2h9v12H3ZM9 14l3-3 3 3M12 11v6',
  zoomIn:'M5 12h14M12 5v14',zoomOut:'M5 12h14',
  reset:'M4 4v6h6M4 10a8 8 0 1 1 2 8'
};
export const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const button=(key,label,body=icon(key))=>`<button type="button" data-rv="${key}" aria-label="${label}" title="${label}">${body}</button>`;

export function reviewMarkup(L,graphics){
  const channelOptions=GROUPS.map(g=>`<optgroup label="${L(g.zh,g.en)}">${g.rows.map(m=>
    `<option value="${m.key}">${m.key.match(/^(FR|FL|RR|RL)/)?g.id+' · ':''}${L(m.zh,m.en)}${m.unit?' / '+m.unit:''}</option>`).join('')}</optgroup>`).join('');
  const graphs=[0,1,2].map(i=>`<section class="rv-plot">
    <div><select data-rv="key${i}" aria-label="${L('曲线','Trace')} ${i+1}">${channelOptions}</select>
      <div class="rv-values">${text('a'+i,'—')}${text('b'+i,'—')}${text('d'+i,'—')}</div>
    </div>
    <div class="rv-plot-area"><canvas data-rv="plot${i}" aria-label="${L('拖动选择物理步','Drag to inspect a tick')}"></canvas><i data-rv="cursor${i}"></i></div>
  </section>`).join('');
  const source=(n,label)=>`<div class="rv-source"><b>${label}</b><select data-rv="pick${n}" aria-label="${L('记录','Run')} ${label}"></select>${text('flag'+n,'')}</div>`;
  return `<div class="rv-shell">
    <header class="rv-head">
      <div><h1 id="rv-title">${L('逐步复盘','Replay studio')}</h1><small>RFL / 120 Hz</small></div>
      <select data-rv="example" aria-label="${L('载入对照示例','Load an example pair')}">
        <option value="">${L('对照示例','Examples')}</option>
        <option value="flip">${L('滚转与后翻','Roll & backflip')}</option>
        <option value="brake">${L('同速干湿地制动','Dry & wet braking')}</option>
        <option value="wind">${L('侧风偏移','Crosswind drift')}</option>
      </select>
      <input type="file" hidden accept=".json,application/json" data-rv="file">
      ${button('import',L('临时打开记录 JSON','Open JSON for this session'),icon('file')+L('打开 JSON','Open JSON'))}
      ${button('details',L('数据与导出','Data & export'),L('数据与导出','Data & export'))}
      ${button('close',L('退出复盘','Close replay'))}
    </header>
    <div class="rv-sources">
      ${source(0,'A')}${source(1,'B')}
      <label class="rv-zero">${L('对齐于','Align at')}<select data-rv="align"></select></label>
    </div>
    <div data-rv="status" class="rv-status" hidden>
      <span role="status" data-rv="message"></span>
      ${button('recompute',L('按当前构建重算','Recompute on this build'),L('按当前构建重算','Recompute on this build'))}
      ${button('cancel',L('取消','Cancel'),L('取消','Cancel'))}
    </div>
    <div class="rv-content">
      <div class="rv-stage">
        <div class="rv-toolbar">
          <div class="rv-focus" data-rv="focus">
            <button type="button" data-mode="both">A + B</button><button type="button" data-mode="A">A</button><button type="button" data-mode="B">B</button>
          </div>
          <select data-rv="view" aria-label="${L('观测视角','Camera')}">
            ${graphics?options({orbit:['环绕','Orbit'],city:['港湾实景','Harbor'],top:['俯视','Top'],side:['侧视','Side'],overview:['全程','Overview']},L):''}
            <option value="plan">${L('平面图','2D plan')}</option>
          </select>
          ${button('reset',L('复位视角','Reset camera'))}
          ${button('open',L('展开或收起视景','Expand or collapse view'))}
        </div>
        <div class="rv-scene" data-rv="scene">
          <canvas data-rv="world" aria-label="${L('三维诊断视景','3D diagnostic view')}"></canvas>
          <canvas data-rv="plan" hidden aria-label="${L('水平轨迹','Horizontal path')}"></canvas>
          <div class="rv-hints">${text('hint','')}</div>
          <div class="rv-load" data-rv="load"><div><span data-rv="loading"></span><progress max="1" data-rv="progress"></progress></div></div>
        </div>
        <div class="rv-tools">
          <label><input type="checkbox" data-rv="tracks" checked>${L('轨迹','Paths')}</label>
          <label><input type="checkbox" data-rv="forces" checked>${L('受力','Forces')}</label>
          <label><input type="checkbox" data-rv="boxes">${L('碰撞体','Colliders')}</label>
          <div class="rv-harbor" hidden data-rv="cityTools">
            <select data-rv="rig" aria-label="${L('实景机位','Harbor camera')}">
              ${options({follow:['跟拍','Chase'],orbit:['环绕','Orbit'],pin:['定机位','Tripod']},L)}
            </select>
            <select data-rv="sky" aria-label="${L('只改变画面光照','Lighting only')}">
              ${options({auto:['随路面','Surface'],day:['晴日','Day'],dusk:['暮光','Dusk'],night:['雨后夜景','Wet night'],rain:['夜雨','Rain']},L)}
            </select>
            <button type="button" data-rv="photo" disabled aria-label="${L('导出当前实景 PNG','Export harbor frame as PNG')}">PNG</button>
          </div>
          ${text('gap','')}
        </div>
        <div class="rv-positions">
          <div class="rv-dials"><span></span><span>${L('物理步','Tick')}</span><span>${L('车速','Speed')} km/h</span><span>${L('高度','Height')} m</span><span>${L('用气','Flow')} kg/s</span></div>
          <div class="rv-dials" data-rv="lineA"><b>A</b>${text('sA','—')}${text('vA','—')}${text('yA','—')}${text('qA','—')}</div>
          <div class="rv-dials" data-rv="lineB"><b>B</b>${text('sB','—')}${text('vB','—')}${text('yB','—')}${text('qB','—')}</div>
        </div>
      </div>
      <div class="rv-scopes">
        <div class="rv-toolbar">
          <select data-rv="bundle" aria-label="${L('预设曲线','Trace presets')}">${options(bundles,L)}<option value="custom" disabled>${L('自定义','Custom')}</option></select>
          ${button('zoomIn',L('放大时间窗','Zoom time in'))}${button('zoomOut',L('缩小时间窗','Zoom time out'))}
          ${button('all',L('查看全程','Full time range'),L('全程','Full'))}
          ${button('csv',L('导出可见区间的三条曲线','Export three visible traces'),icon('csv')+'CSV')}
        </div>
        ${graphs}
      </div>
    </div>
    <footer class="rv-foot">
      <div class="rv-scrub"><div data-rv="ticks"></div><input type="range" min="0" max="1" step="1" value="0" data-rv="seek" aria-label="${L('对齐时间','Aligned time')}"></div>
      <div class="rv-nav">
        <div class="rv-play">
          ${button('start',L('回到开头','Go to beginning'))}${button('back',L('前一步','Previous tick'))}
          ${button('play',L('播放','Play'))}${button('next',L('后一步','Next tick'))}${button('end',L('跳到结尾','Go to end'))}
        </div>
        <select data-rv="rate" aria-label="${L('播放速率','Speed')}">${[.05,.1,.25,.5,1,2,4].map(v=>`<option value="${v}" ${v===1?'selected':''}>${v}×</option>`).join('')}</select>
        <div class="rv-time">${text('time','—')}${text('timerange','')}</div>
        <select data-rv="jump" aria-label="${L('跳转至事件','Jump to event')}"></select>
        ${button('pin',L('选择两车各自的零点','Choose an anchor for each car'),L('自定零点','Align…'))}
      </div>
    </footer>
    <dialog data-rv="sync" class="rv-sync" aria-labelledby="rv-sync-title">
      <header><h2 id="rv-sync-title">${L('设置对齐零点','Choose alignment ticks')}</h2>${button('dismiss',L('取消','Cancel'),icon('close'))}</header>
      <p>${L('从各条记录中选取一个事件或填写物理步号。这两个时刻将在图上同时显示为 0 s。','Choose an event or enter a tick on each run. These instants will share zero on the chart.')}</p>
      <form method="dialog" data-rv="origin">
        ${['A','B'].map(label=>`<fieldset data-rv="sync${label}"><legend>${label}</legend>
          <label>${L('事件','Event')}<select data-rv="mark${label}"></select></label>
          <label>${L('步号','Tick')}<input data-rv="tick${label}" type="number" min="0" step="1" required></label>
          <output data-rv="when${label}"></output>
        </fieldset>`).join('')}
        <button data-rv="apply" type="submit">${L('按选定时刻对齐','Align these ticks')}</button>
      </form>
    </dialog>
    <dialog data-rv="drawer" class="rv-drawer" aria-labelledby="rv-detail-title">
      <header><h2 id="rv-detail-title">${L('数据与导出','Data & export')}</h2>${button('done',L('返回复盘','Back to replay'),icon('close'))}</header>
      ${motionForm(L)}
      <div data-rv="report"></div>
      <div class="rv-buttons">${button('json',L('导出复算说明和统计','Export reproduction and statistics'),L('分析 JSON','Analysis JSON'))}
        ${button('saveA',L('保存 A 原始记录','Save source A'),L('记录 A','Source A'))}
        ${button('saveB',L('保存 B 原始记录','Save source B'),L('记录 B','Source B'))}
      </div>
      <details><summary>${L('如何读数','How to read the plots')}</summary>
        <p>${L('每列取位姿推进后的状态，零步为原始初态。第 k 步边界的指令在下一步生效。末步后的指令参与复算判定。驾驶输入是模型实际采用的值。','Each tick shows the post-step state. Tick zero is the snapshot. Commands at boundary k apply to the following tick. Terminal commands enter the reproduction verdict. Input channels use the values applied by the model.')}</p>
        <p>${L('制动标记在踏板首次达到 20% 的步前。无承载持续 0.1 s 确认离地，接地取之后首个承载步。速度曾超过 1 m/s，随后至少三轮承载且速度低于 0.1 m/s 连续 60 步，标记停稳起点。刚性接触取总法向冲量首次超过 1 N·s 的步。','Brake marks the boundary before 20% pedal input. Liftoff requires 0.1 s unloaded. Touchdown is the next loaded tick. Stop marks the start of 60 ticks below 0.1 m/s with three loaded wheels after exceeding 1 m/s. Rigid contact starts above 1 N·s of normal impulse.')}</p>
        <p>${L('受力箭头只画实色车的轮胎法向力与喷口推力，按 10 kN/m 绘制，20 N 以下隐藏。轮端取最后一片。喷口指令、实际推力与流量取整步平均，阀末为下一步的起始值。电量和用气累计不计复位补给。浅色线框为静态碰撞盒，通勤车显示外形包络。','Arrows show wheel normals and jet thrust on the solid car at 10 kN/m, hiding loads up to 20 N. Wheel values use the last substep. Jet command, thrust and flow are tick averages. Each valve end state starts the next tick. Discharge excludes resets and refills. Lines represent static boxes and traffic envelopes.')}</p>
        <p>${L('差值按 B 减 A，在共同有效的物理步上计算。角度用最短弧。四元数按原始分量相减，q 与 −q 表示同一姿态。两次试验可能有不同的路面、初态或风场，时间对齐不保证因果可比。曲线和三维视图均为本次求解结果。','Differences use B minus A on overlapping valid ticks. Angles take the shortest arc. Quaternion differences use raw components. q and −q represent the same orientation. Alignment does not control for different roads, initial states or wind. The plots and scene show the newly computed traces.')}</p>
        <p>${L('按空格播放或暂停。左右箭头逐步移动，同时按 Shift 跳一秒。拖动曲线或时间轴读数。','Space plays or pauses. Arrow keys step one tick. Shift and an arrow jump one second. Drag a plot or the time bar to inspect values.')}</p>
      </details>
    </dialog>
  </div>`;
}

export function verdictLabel(L,tape){
  return L(...({
    matched:['复算一致','Matched'],diverged:['有偏差','Diverged'],incomplete:['未完成','Incomplete'],
    insufficient_evidence:['证据不足','Limited evidence'],not_applicable:['按现版重算','Recomputed']
  }[tape.verdict.status]??['待核对','Unchecked']));
}
export function anchorName(L,kind){return L(...(EXPERIMENT_MARKS[kind]??['自定零点','Custom zero']));}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function describeWindow(L,report){
  const {sources,statistics,clock,range,currentBuild}=report;
  const one=(s,i)=>{
    const {verdict,source,steps,initialStateLabel,setup,name,scenario,commands}=s;
    const model=esc(source.modelVersion)+' · '+esc(String(source.modelBuildId).slice(0,12));
    return `<section><h3>${i?'B':'A'} · ${esc(name)}</h3>
      <p>${esc(scenario)} · ${steps} ${L('步','ticks')} · ${f(steps/HZ,3)} s · ${model}</p>
      <p>${L('初态','Initial')} ${esc(initialStateLabel)} · ${L('干质量','Dry mass')} ${f(setup.dryMass,1)} kg · ${f(setup.tankLitres,0)} L · ${esc(setup.gasModel)} · ${setup.supplyMode==='bench'?L('外供','External'):L('车载','Onboard')}</p>
      <p>${L('核对采样','Samples checked')} ${verdict.sampling.comparedSamples} / ${verdict.sampling.referenceStoredSamples} · <strong>${verdictLabel(L,s)}</strong></p>
      ${s.afterFinalCommands?`<p>${L('最后一步后仍有命令。曲线止于该步，命令后终态的世界高度为','Commands follow the final plotted tick. Terminal height after commands')} ${f(s.afterFinalCommands.position.y,3)} m</p>`:''}
      ${verdict.firstDivergence?`<p>${L('首处偏差','First difference')} · ${esc(JSON.stringify(verdict.firstDivergence))}</p>`:''}
      ${commands.length?`<details><summary>${L('边界指令','Boundary commands')} · ${commands.length}</summary>
        <ol>${commands.slice(0,80).map(({step,method,accepted})=>`<li>${step} · ${esc(method)} ${accepted?'✓':'×'}</li>`).join('')}</ol>
        ${commands.length>80?L('完整序列见记录 JSON。','See the source JSON for the full sequence.'):''}</details>`:''}
    </section>`;
  };
  const rows=statistics.map(({key,tr,rms,maxStep,maxDelta,n})=>{
    const m=METRICS[key],val=v=>f(v,m.digits);
    return `<section><h3>${L(m.zh,m.en)} ${m.unit}</h3>
      <p>${tr.map((v,i)=>`${i?'B':'A'}　${val(v.min)} – ${val(v.max)}`).join('　')}</p>
      ${sources.length===2?`<p>${L('差值均方根','RMS difference')} ${val(rms)} · ${n} ${L('个共同步','shared ticks')}</p>`:''}
      ${maxStep!==null?`<button type="button" data-seek="${maxStep}">${L('最大绝对差','Max |B − A|')}　${val(maxDelta)}　↗ ${f(maxStep/HZ,3)} s</button>`:''}
    </section>`;
  });
  return `<p>${L('当前构建','Build')} · ${currentBuild.slice(0,12)} · ${L('零点','Zero')} · ${anchorName(L,clock.anchor)}</p>
    <p>${L('可见时间窗','Visible time span')}　${f(range[0]/HZ,3)} – ${f(range[1]/HZ,3)} s</p>
    ${rows.join('')}${sources.map(one).join('')}
    <p>${L('三维视景和曲线来自本次复算。“一致”只覆盖留存的采样、控制状态和终态核对项。打开文件不会写入实验库。','This replay is computed locally. Agreement covers retained samples, controller checks and tested terminal state. Opening a file here leaves the library unchanged.')}</p>`;
}
