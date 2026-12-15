import {L,$,f} from './range-config.js';
import {coordinates,gridPlan,suggestGrid,suggestedAxis,gridRecipe,gridCSV,gridExport,gridStats,readGrid,gridMatches,summarizePoint} from './range-grid.js';
import {gridView,drawBoard,colorBoard,readings,describeBase} from './range-grid-view.js';
import {exportFile,exportJson} from './export-download.js';
import {rangePlanFile} from './range-bridge.js';

// Results are kept only while the page lives. Loading a different article
// cannot silently reuse the last data. The file contains the whole recipe.
let saved=null;
const slots=['A','B'];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fresh=(plan,reference=null)=>({plan,reference,rows:Array(plan.size**2).fill(null),
  selected:[null,null],slot:0,boundary:-1,automatic:true});
export const pointAgrees=(point,summary)=>gridMatches(summarizePoint(summary),point.result);
export function openGrid(recipe,{review}){
  const root=$('content'),dialog=$('modal'),original=rangePlanFile(recipe);
  const prior=saved&&same(saved.origin,original);
  let state=prior?saved.state:fresh(gridPlan(suggestGrid(original)));
  let ui,tiles,worker=null,pendingFile=0,stale=false,notification='',error='',closed=false,timeout;
  const getBase=()=>state.plan.base;
  const announce=(text,warning=false)=>{
    error=warning?text:'';notification=warning?'':text;
    refresh();
  };
  const stats=()=>gridStats(state.plan,state.rows);
  function validFile(){
    const {reference,rows}=state;
    if(!reference)return '';
    if(!reference.sameBuild)return L('异构建，只采用配方。','Other build. Recipe only.');
    let seen=0,different=0;
    for(const [i,entry] of reference.points){
      if(!rows[i])continue;
      seen++;
      if(!gridMatches(rows[i],entry))different++;
    }
    if(!seen)return L('已读入配方，等待独立重算。','Loaded recipe. Awaiting independent rerun.');
    if(different)return L('与文件有偏差 ','Differences from file ')+different+' / '+seen;
    return L('复算一致 ','Matched ')+seen+' / '+reference.points.size;
  }

  function refresh(){
    if(closed)return;
    const s=stats(),{plan,selected,slot,rows}=state;
    const active=!!worker,complete=s.solved===s.total;
    const verified=validFile();
    const count=`${s.solved} / ${s.total}`;
    ui.caption.textContent=count+'　'+(plan.refine?'960 + 1920 Hz':'960 Hz');
    ui.status.dataset.tone=error?'error':stale?'pending':'';
    ui.status.textContent=error||(stale?L('设置已改动。图中仍是上次结果，点击计算更新。','Settings changed. Run to replace the previous results.'):
      [active?L('逐点求解中','Solving trials'):notification,verified,
        s.warnings?L('有装配预警的点 ','Points with assembly warnings ')+s.warnings:''].filter(Boolean).join(' · '));
    ui.status.hidden=!ui.status.textContent;
    ui.fields.disabled=active;ui.import.disabled=active;ui.go.hidden=active;ui.stop.hidden=!active;
    ui.go.textContent=stale||!s.solved?L('计算','Run'):complete?L('重新计算','Rerun'):L('继续','Continue');
    ui.json.disabled=ui.csv.disabled=active||stale||!s.solved;
    ui.pair.disabled=active||stale||selected.some(k=>!rows[k])||selected[0]===selected[1];
    ui.one.disabled=active||stale||!rows[selected[slot]];
    ui.center.disabled=active||stale||!rows[selected[slot]];
    colorBoard(ui,plan,tiles,rows,selected,s);
    ui.edge.disabled||=active||stale;
    readings(ui,plan,rows,selected,slot);
  }
  function changePair(){
    const edges=stats().boundaries;
    if(!edges.length)return;
    state.boundary=(state.boundary+1)%edges.length;
    state.selected=edges[state.boundary].slice();
    state.slot=0;state.automatic=false;
    notification=L('相邻的通过与失败样本 ','Adjacent pass and fail ')+(state.boundary+1)+' / '+edges.length;
    refresh();
  }
  function select(i){
    if(!state.rows[i])return;
    const previous=state.selected.indexOf(i);
    if(previous>=0)state.slot=previous;
    else state.selected[state.slot]=i;
    state.boundary=-1;state.automatic=false;
    notification='';
    if(state.selected[0]!==null&&state.selected[1]===null)state.slot=1;
    refresh();
  }
  function assign(name,axis){
    const meta=coordinates(getBase()).find(v=>v.key===axis.key);
    ui[name].value=axis.key;
    for(const key of ['Lo','Hi']){
      const el=ui[name+key];
      el.min=meta.min;el.max=meta.max;el.step=meta.integer?'1':'any';
      el.value=axis[key.toLowerCase()];
      el.oninput=()=>el.style.setProperty('--digits',String(el.value.length));
      el.oninput();
      el.title=meta.min+' … '+meta.max+' '+meta.unit;
    }
  }
  function read(){
    const axis=k=>({key:ui[k].value,lo:ui[k+'Lo'].valueAsNumber,hi:ui[k+'Hi'].valueAsNumber});
    return gridPlan({base:getBase(),size:+ui.size.value,refine:ui.refine.checked,horizontal:axis('x'),vertical:axis('y')});
  }
  function dirty(){
    error='';notification='';
    try{stale=!same(read(),state.plan);}catch{stale=true;}
    refresh();
  }
  function zoom(){
    const p=state.plan,point=state.rows[state.selected[state.slot]];
    const out=[];
    for(const [i,a] of [p.horizontal,p.vertical].entries()){
      const v=coordinates(p.base).find(x=>x.key===a.key);
      const center=i?point.b:point.a;
      const d=(a.hi-a.lo)/2;
      const w=v.integer?Math.max(p.size-1,Math.round(d)):d;
      const lo=Math.max(v.min,Math.min(center-w/2,v.max-w));
      const x=v.integer?Math.floor(lo):+lo.toFixed(6);
      out.push({key:a.key,lo:x,hi:Math.min(v.max,+(x+w).toFixed(6))});
    }
    assign('x',out[0]);assign('y',out[1]);dirty();
    if(stale)start();
    else announce(L('整数坐标已达到最小间隔。','Integer axes are already at minimum spacing.'));
  }
  function halt(){
    clearTimeout(timeout);worker?.terminate();worker=null;
  }
  function start(){
    if(worker||closed||!ui.form.reportValidity())return;
    let plan;
    try{plan=read();}catch{
      announce(L('两轴须不同。下限应小于上限，区间内要能取足不同的数值。','Use distinct axes with increasing bounds and enough unique levels.'),true);
      return;
    }
    if(!same(plan,state.plan)||stats().solved===plan.size**2){
      state=fresh(plan,same(plan,state.plan)?state.reference:null);
      tiles=drawBoard(ui,plan,select);
    }
    stale=false;notification='';error='';
    const n=plan.size,m=(n-1)/2;
    const radius=i=>Math.hypot(i%n-m,Math.floor(i/n)-m);
    const order=state.rows.map((v,i)=>i).filter(i=>!state.rows[i]).sort((a,b)=>radius(a)-radius(b));
    function failed(){
      halt();announce(L('当前点求解中断。已保存算完的格子，可继续。','Calculation interrupted. Completed cells retained. Resume to retry.'),true);
    }
    const watch=()=>{clearTimeout(timeout);timeout=setTimeout(failed,90000);};
    try{
      const w=worker=new Worker(new URL('./range-grid-worker.js',import.meta.url),{type:'module'});
      w.onerror=w.onmessageerror=()=>{if(w===worker)failed();};
      w.onmessage=({data})=>{
        if(w!==worker||closed)return;
        if(data.done){
          if(order.length)return failed();
          halt();
          const s=stats();
          if(state.automatic&&s.boundaries.length)changePair();
          else if(state.automatic)state.selected[1]=state.rows.find(r=>r.index!==state.selected[0])?.index??null;
          refresh();return;
        }
        if(!data.point||data.point.index!==order[0])return failed();
        watch();
        const i=order.shift();
        state.rows[i]=data.point;
        if(state.selected[0]===null&&state.automatic)state.selected[0]=i;
        refresh();
      };
      w.postMessage({plan,order});watch();refresh();
    }catch{failed();}
  }
  function replay(pair){
    if(worker||stale)return;
    const chosen=pair?state.selected:[state.selected[state.slot]];
    const points=chosen.map(i=>state.rows[i]);
    if(!points.every(Boolean))return;
    const recipes=chosen.map(i=>gridRecipe(state.plan,i));
    dialog.close();
    review(recipes,points);
  }
  function download(csv){
    if(worker||stale)return;
    const {plan,rows}=state;
    const name='Range-'+plan.horizontal.key+'-'+plan.vertical.key+'-'+plan.size;
    if(csv)void exportFile(()=>gridCSV(plan,rows),name+'.csv','text/csv;charset=utf-8');
    else void exportJson(()=>gridExport(plan,rows),name+'.json');
  }
  async function load(file){
    if(!file||worker)return;
    const id=++pendingFile;
    try{
      if(file.size>2**21)throw Error('2 MiB');
      const ref=readGrid(JSON.parse(await file.text()));
      if(id!==pendingFile||closed||worker)return;
      state=fresh(ref.plan,ref);mount();
      ui.go.focus();
    }catch{if(!closed)announce(L('请打开 2 MiB 以内的试飞包线 JSON。','Open a flight grid JSON of up to 2 MiB.'),true);}
  }
  function mount(){
    stale=false;error='';notification='';
    const base=getBase(),p=state.plan;
    root.innerHTML=gridView(base);
    ui=Object.fromEntries(Array.from(root.querySelectorAll('[data-g]'),e=>[e.dataset.g,e]));
    ui.base.textContent=L('基准　','Base　')+describeBase(base);
    const b=base.program;
    ui.conditions.textContent=base.design.gasModel+' · '+base.design.payloads.map(x=>x.id+' '+x.massKg+' kg').join(' / ')+
      (b.sensors?' · '+L('种子 ','Seed ')+b.sensors.seed:'')+' · '+L('横风 ','Wind ')+f(b.wind,1)+' m/s';
    ui.size.value=p.size;ui.refine.checked=p.refine;
    assign('x',p.horizontal);assign('y',p.vertical);
    tiles=drawBoard(ui,p,select);
    ui.fields.oninput=dirty;
    for(const name of ['x','y'])ui[name].onchange=()=>{
      assign(name,suggestedAxis(base,ui[name].value));dirty();
    };
    ui.form.onsubmit=e=>{e.preventDefault();start();};
    ui.stop.onclick=()=>{halt();announce(L('已停止。可导出已完成部分或继续。','Stopped. Export completed points or resume.'));};
    ui.close.onclick=()=>dialog.close();
    ui.metric.onchange=refresh;
    if(b.control==='drop')ui.metric.value='peakStrokeMm';
    ui.center.onclick=zoom;ui.edge.onclick=changePair;
    slots.forEach((id,i)=>ui[id].onclick=()=>{state.automatic=false;state.slot=i;refresh();});
    ui.one.onclick=()=>replay(false);ui.pair.onclick=()=>replay(true);
    ui.import.onclick=()=>{ui.file.value='';ui.file.click();};
    ui.file.onchange=()=>load(ui.file.files[0]);
    ui.csv.onclick=()=>download(true);ui.json.onclick=()=>download(false);
    refresh();
  }
  dialog.classList.add('range-grid');dialog.setAttribute('aria-labelledby','rg-heading');
  dialog.addEventListener('close',()=>{
    closed=true;halt();pendingFile++;
    saved={origin:original,state};
    dialog.classList.remove('range-grid');dialog.removeAttribute('aria-labelledby');
  },{once:true});
  mount();dialog.showModal();dialog.scrollTop=0;
  if(!prior)start();
}
