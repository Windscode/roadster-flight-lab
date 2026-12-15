import {AIR_GATES} from './air-gates.js';
import {gateByCode,GATE_LIMIT} from './air-passages.js';

const tint=g=>'#'+g.tint.toString(16).padStart(6,'0');
const decimeter=w=>(Math.floor(w*10)/10).toFixed(1);
const fmt=(v,n=2)=>Number.isFinite(v)?v.toFixed(n):'—';

// Keep order explicit. Duplicate picks and hops never introduce hidden
// waypoints. Reversing a completed flight reverses the gate order too.
export function itinerary({field,chips,L,change}){
  const doc=field.ownerDocument,via=[];
  const title=g=>g.code+' '+L(g.zh,g.en);
  const item=(text,value)=>{
    const el=doc.createElement('option');el.textContent=text;el.value=value;return el;
  };
  function refresh(){
    const label=via.length===GATE_LIMIT?L('已选满，点下方编号移除','Full · tap a code to remove'):
      L('添加穿楼航点','Add a tower gate')+' · '+via.length+' / '+GATE_LIMIT;
    field.replaceChildren(item(label,''));
    for(const gate of AIR_GATES){
      const label=title(gate)+' · '+decimeter(gate.width)+' × '+decimeter(gate.top-gate.bottom)+' m · '+gate.normal.toUpperCase();
      const option=item(label,gate.code);
      option.disabled=via.includes(gate.code);
      field.append(option);
    }
    field.disabled=via.length===GATE_LIMIT;
    chips.replaceChildren();
    for(const [i,code] of via.entries()){
      const gate=gateByCode(code);
      const el=doc.createElement('button');
      el.type='button';el.dataset.gate=code;
      el.textContent=(i+1)+' · '+title(gate)+'  ×';
      el.style.color=tint(gate);
      el.setAttribute('aria-label',L('移除 ','Remove ')+title(gate));
      el.onclick=()=>{via.splice(i,1);refresh();change();field.focus();};
      chips.append(el);
    }
    chips.hidden=!via.length;
  }
  field.onchange=()=>{
    if(!gateByCode(field.value)||via.includes(field.value)||via.length>=GATE_LIMIT)return;
    via.push(field.value);
    refresh();change();
  };
  return {refresh,get:()=>via.slice(),gates:()=>via.map(gateByCode),
    back(){via.reverse();refresh();},
    reset(codes=[]){via.splice(0,via.length,...codes);refresh();}};
}

export function passageResults(element,article,runs,L,caption){
  element.replaceChildren();
  const codes=article.settings.via;
  element.hidden=!codes;
  if(!codes)return;
  const doc=element.ownerDocument;
  function add(node,kind,text){
    const el=doc.createElement(kind);
    el.textContent=text;node.append(el);return el;
  }
  for(const code of codes){
    const g=gateByCode(code),card=doc.createElement('article');
    const label=add(card,'b',code+'  '+L(g.zh,g.en));
    label.style.color=tint(g);
    add(card,'span',L('宽 ','Clear ')+decimeter(g.width)+' m · Y '+fmt(g.bottom,1)+' – '+fmt(g.top,1)+' m');
    let any=false;
    for(const [key,{report:r}] of Object.entries(runs)){
      const pass=r.gates?.find(q=>q.code===code)??(r.inGate?.code===code?r.inGate:null);
      if(!pass)continue;
      any=true;
      const name=caption(key)+' · '+(pass.sign>0?'+':'−')+g.normal.toUpperCase();
      add(card,'strong',name+'  '+(pass.exit?fmt(pass.center.timeS)+' s':L('未通过','Incomplete')));
      if(pass.center)add(card,'span',fmt(pass.center.forwardMps)+' m/s · '+L('偏差 ','Offset ')+fmt(pass.center.offsetM,3)+' m');
      add(card,'span',L('最小余隙 ','Min gap ')+fmt(pass.minMarginM,3)+' m');
    }
    if(!any)add(card,'span',L('未进入','Not entered'));
    element.append(card);
  }
}

export function gateProgress(pilot,L){
  const codes=pilot.plan.settings.via;
  if(!codes)return '';
  const n=pilot.gateLog.length;
  if(n===codes.length)return n+' / '+n+L(' 门 · 余隙 ',' gates · Min ')+
    fmt(Math.min(...pilot.gateLog.map(g=>g.minMarginM)))+' m';
  const g=gateByCode(codes[n]),p=pilot.t.position;
  const distance=Math.hypot(g.x-p.x,g.z-p.z);
  const y=pilot.plan.segments.find(s=>s.passage?.gate.code===g.code).passage.y;
  const label=g.code+' '+L(g.zh,g.en)+' · ';
  if(pilot.crossing?.entry)return label+L('余隙 ','Gap ')+fmt(pilot.crossing.minMarginM)+' m';
  return label+fmt(distance,0)+' m · Y '+fmt(y,1)+' m';
}
