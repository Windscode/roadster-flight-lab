import {clipWindow,continuous} from './motion-window.js';
import {HZ} from './review-tape.js';
import {exportMotion,cancelExport} from './export-download.js';

export function motionForm(L){
  return `<details class="rv-motion" data-rv="motion">
    <summary>${L('三维动画 · GLB','3D motion · GLB')}</summary>
    <div class="rv-clip-grid">
      <label>${L('记录','Run')}
        <select data-rv="take"><option value="0">A</option><option value="1">B</option></select>
      </label>
      <label>${L('几何细节','Geometry')}
        <select data-rv="mesh">
          <option value="balanced">${L('轻量','Light')}</option>
          <option value="high" selected>${L('标准','Standard')}</option>
          <option value="ultra">${L('近景','Close-up')}</option>
        </select>
      </label>
      <label>${L('起始步','First tick')}
        <input type="number" min="0" step="1" required data-rv="takeIn">
        <button type="button" data-rv="fromHere">${L('从光标开始','Start at cursor')}</button>
      </label>
      <label>${L('结束步','Last tick')}
        <input type="number" min="1" step="1" required data-rv="takeOut">
        <button type="button" data-rv="toHere">${L('到光标结束','End at cursor')}</button>
      </label>
    </div>
    <label class="rv-travel"><input type="checkbox" checked data-rv="travel">${L('保留车辆位移','Include translation')}</label>
    <output data-rv="duration" aria-live="polite"></output>
    <button type="button" data-rv="bake">${L('导出动画 GLB','Export animated GLB')}</button>
    <p>${L('按 120 Hz 复算，默认取当前图窗，最长 60 秒。不可跨复位或安装变更。采用当前工坊涂装，灯光和仪表停在首帧。仅导出车和机构。','120 Hz replay, initially the current plot window. Up to 60 s without resets or refits. Car and mechanisms only, with the current workshop finish. Lights and displays stay on the first tick.')}</p>
  </details>`;
}

export function motionPanel(ui,L){
  let index=0,tracks=[],zero=[],k,range,exporting=false;
  const values=()=>[ui.takeIn.valueAsNumber,ui.takeOut.valueAsNumber];
  const messages={
    ticks:L('请输入范围内递增的整数步号。','Enter increasing integer ticks within this record.'),
    duration:L('请选择 60 秒以内的片段。','Select a clip up to 60 s long.'),
    reset:L('请将片段限制在两次复位或改装之间。','Keep the clip between resets or refits.')
  };
  function update(){
    const t=tracks[index],[first,last]=values();
    const reason=continuous(t,first,last);
    const count=last-first;
    const cursor=k+zero[index];
    ui.fromHere.disabled=ui.toHere.disabled=cursor<0||cursor>t.steps;
    ui.bake.disabled=!!reason||exporting;
    ui.duration.textContent=reason?messages[reason]:`${(count/HZ).toFixed(3)} s · ${count+1} ${L('帧','states')} · 0–${t.steps}`;
    ui.duration.dataset.error=String(!!reason);
  }
  function choose(){
    index=+ui.take.value;
    const t=tracks[index],z=zero[index];
    const {first,last}=clipWindow(t,k+z,range[0]+z,range[1]+z);
    ui.takeIn.max=String(Math.max(0,t.steps-1));ui.takeOut.max=String(t.steps);
    ui.takeIn.value=String(first);ui.takeOut.value=String(last);
    update();
  }
  ui.take.onchange=choose;
  ui.takeIn.oninput=ui.takeOut.oninput=update;
  ui.fromHere.onclick=()=>{ui.takeIn.value=String(k+zero[index]);update();};
  ui.toHere.onclick=()=>{ui.takeOut.value=String(k+zero[index]);update();};
  ui.bake.onclick=async()=>{
    const tape=tracks[index],[first,last]=values();
    if(exporting||continuous(tape,first,last))return;
    const options={first,last,quality:ui.mesh.value,travel:ui.travel.checked};
    exporting=true;update();
    try{
      await exportMotion(async job=>{
        const {carMotionGLB,presentFinish}=await import('./review-motion.js');
        return carMotionGLB(tape,{...options,...job,...presentFinish()});
      },`Roadster-${index?'B':'A'}-${first}-${last}.glb`);
    }finally{exporting=false;update();}
  };
  ui.drawer.addEventListener('close',()=>{if(exporting)cancelExport();});
  return function reset(tapes,clock,playhead,window,mode){
    tracks=tapes;zero=clock.offsets;k=playhead;range=window;
    ui.take.options[1].disabled=tapes.length<2;
    ui.take.value=mode==='B'&&tapes[1]?'1':'0';choose();
  };
}
