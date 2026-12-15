import {CITY_FLIGHT_ROUTE as R} from './city-flight-challenge.js';

const f=(v,n=2)=>Number.isFinite(v)?(Math.abs(v)<.5*10**(-n)?0:v).toFixed(n):'—';
const startZ=R.start.center[2],endZ=R.landing.center[2]+10,left=52,right=852;
const x=z=>left+(right-left)*(z-startZ)/(endZ-startZ);
const [,,goalZ]=R.landing.center,[,cy,gateZ]=R.gate.center;
const y=a=>236-(a-R.surfaceY)*24;
const pass='#76e2da',trial='#ff854f',soft='#acd2ec';
const vertical=(a,b)=>'M'+f(x(a))+' 26V236'+(b?'H'+f(x(b))+'V26':'');
const project=s=>f(x(s.zM))+','+f(y(s.cgM));
const plotWidth=890;

// Side elevation in absolute road coordinates. The sampling interval is
// 50 ms plus the exact terminal sample, regardless of the rendering rate.
export function drawApproach(container,batch,active,L){
 const cases=batch?.cases??[],selected=cases[active];
 const runs=cases.map((c,index)=>({c,index})).sort((a,b)=>Number(a.index===active)-Number(b.index===active));
 const line=({c,index})=>{
   const current=index===active,color=batch.mode==='compare'?(index===0?pass:trial):
     current?trial:c.metrics.status==='completed'?pass:soft;
   const p=c.series.at(-1);
   const symbol=c.metrics.status==='completed'?'<circle r="5" stroke-width="3" fill="#0c1724"/>':
     '<path d="M-5-5L5 5M-5 5L5-5" stroke-width="3"/>';
   return '<g stroke="'+color+'" opacity="'+(current?1:cases.length===2 ? .9 : .38)+'">'+
    '<polyline fill="none" stroke-linejoin="round" stroke-width="'+(current?3.4:2.3)+'" points="'+c.series.map(project).join(' ')+'"/>'+
    '<g transform="translate('+project(p)+')">'+symbol+'</g></g>';
 };
 const tick=a=>'<path d="M'+left+' '+y(a)+'H'+right+'" stroke="#27394b"/><text x="38" text-anchor="end" y="'+(y(a)+4)+'">'+a+'</text>';
 const station=z=>'<text text-anchor="middle" x="'+f(x(z))+'" y="256">'+z+'</text>';
 const gateH=R.gate.halfHeightM;
 container.innerHTML=`<svg viewBox="0 0 ${plotWidth} 288" role="img" aria-label="${L('上城平台航迹侧视图','Flight paths above the terrace')}">
  <defs><clipPath id="ap-window"><rect x="44" y="20" width="814" height="218"/></clipPath></defs>
  <g fill="#a5b6c9" font-family="Consolas,monospace" font-size="13" stroke="none">
   ${[8,10,12,14,16].map(tick).join('')}
   <path d="M52 236H852" stroke="#566478" stroke-width="1.5"/>
   <text x="24" y="18">Y / m</text>
   ${[230,240,250,260,270,280,290,300,310].map(station).join('')}
   <text text-anchor="end" x="860" y="277">Z / m</text>
  </g>
  <g fill="#d7e5f4" font-family="Segoe UI,Microsoft YaHei UI,sans-serif" font-size="13" text-anchor="middle">
   <path d="${vertical(R.takeoff.minZ,R.takeoff.maxZ)}" stroke="#edb05c55" fill="#edb05c0b" stroke-dasharray="4 4"/>
   <path d="M${f(x(R.takeoff.minZ))} 236H${f(x(R.takeoff.maxZ))}" stroke="#ffb45c" stroke-width="5"/>
   <path d="M${f(x(goalZ-R.landing.radiusM))} 236H${f(x(goalZ+R.landing.radiusM))}" stroke="#7ee0a6" stroke-width="5"/>
   <path d="${vertical(goalZ)}" stroke="#8ee9b580" stroke-dasharray="4 5"/>
   <path d="M${f(x(gateZ))} ${f(y(cy-gateH))}v${f(-2*gateH*24)}" stroke="#63ebe6" stroke-width="2" stroke-dasharray="3 2"/>
   <path d="M${f(x(gateZ)-5)} ${f(y(cy-gateH))}h10M${f(x(gateZ)-5)} ${f(y(cy+gateH))}h10" stroke="#63ebe6" stroke-width="4"/>
   <text fill="#ffbd73" x="${f(x(259))}" y="20">${L('起飞区','Takeoff')}</text>
   <text fill="#79eae2" x="${f(x(gateZ))}" y="20">${L('门心 12 m','Gate at 12 m')}</text>
   <text fill="#88e1a8" x="${f(x(goalZ))}" y="20">${L('停稳区','Landing')}</text>
  </g>
  <g clip-path="url(#ap-window)">${runs.map(line).join('')}</g>
  <g data-cursor hidden><line y1="32" y2="236" stroke="#ecf7ff" stroke-width="1" stroke-dasharray="3 4"/><circle r="5" fill="white" stroke="#0a1825" stroke-width="2"/></g>
 </svg>`;
 const svg=container.querySelector('svg'),cursor=svg.querySelector('[data-cursor]');
 const move=row=>{
   const xPos=f(x(row.zM));
   cursor.removeAttribute('hidden');
   cursor.setAttribute('transform','translate('+xPos+' 0)');
   cursor.querySelector('circle').setAttribute('cy',f(y(row.cgM)));
 };
 svg.onpointermove=svg.onpointerdown=null;
 if(selected){
   svg.onpointermove=svg.onpointerdown=event=>{
     const rect=svg.getBoundingClientRect(),mx=(event.clientX-rect.left)*plotWidth/rect.width;
     let best=0,d=Infinity;
     for(let i=0;i<selected.series.length;i++){
       const dx=Math.abs(x(selected.series[i].zM)-mx);
       if(dx<d){d=dx;best=i;}
     }
     container.dispatchEvent(new CustomEvent('sample',{detail:best}));
   };
 }else cursor.remove();
 return move;
}
