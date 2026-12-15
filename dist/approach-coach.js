import {actionKeyLabel} from './semantic-input.js';
import {getLanguage} from './i18n.js';

// Display only. Do not feed this file into the simulator or scoring code.
// Distances refer to the reference pilot's timing on its own run, even
// when the trainee is off-speed, or the selected example ends badly.
const L=(zh,en)=>getLanguage()==='en'?en:zh;
const key=id=>actionKeyLabel(id).split(' / ')[0]||'—';
const f=n=>(Math.abs(n)<.05?0:n).toFixed(1);
const lead=(target,z)=>f(Math.max(0,target-z))+' m';
export function approachLesson(source){
 const a=source?.approachStudy;
 if(!a||!['rolling','hover'].includes(a.method)||!Array.isArray(a.commandMarks))return null;
 const mark=name=>a.commandMarks.find(row=>row.name===name)?.zM;
 const lift=mark('lift'),brake=mark('brake'),down=mark('descent'),speed=a.plan?.speedMps;
 if(![lift,brake,down,speed].every(Number.isFinite)||lift>=brake||down<=lift)return null;
 return {sourceId:source.id,rolling:a.method==='rolling',finished:source.status==='completed',
   lift,brake,down,speed,metrics:a.metrics,samples:source.liveExperiment.samples};
}
export function lessonNotes(c){
 if(!c)return '';
 const gas=key('forward'),h=key('flight'),boost=key('boost'),q=key('liftDown'),b=key('brake');
 const first=gas+' → '+Math.round(c.speed*3.6)+' km/h   ·   '+h+' + '+boost+L(' 越线起飞',' at the strip');
 const release=L('松开 ','Release ')+boost;
 const descent=L('按住 ','Hold ')+q;
 const sequence=c.rolling
   ?(c.down<c.brake?descent+' → '+release:release+' → '+descent)+' → '+b+L(' 触地制动',' on contact')
   :release+' → '+key('land')+L(' 近悬停着陆',' near hover');
 const note=c.finished
   ?L('白线表示参考重心高度。按距离提示操作，时机随车速变化。','White dashes show reference CG height. Follow the distance cues and adjust for your speed.')
   :L('所选航线未完成。白色虚线是失败轨迹，可尝试改变操纵。','The white dashes show an unsuccessful run. Try adjusting your inputs.');
 return [first,sequence,note].join('\n');
}

export function lessonGuidance(c,t,state,base){
 const {z,y}=t.position,v=t.velocity.z;
 const boost=key('boost'),q=key('liftDown'),stop=key('brake'),h=key('flight');
 const kmh=Math.round(c.speed*3.6);
 const out={...base,heading:L('参考练习','PRACTICE')+' / 0'+(base.index+1)};
 if(state.phase==='drive'){
   out.title=key('forward')+L(' · 滑跑至 ',' · Target ')+kmh+' km/h';
   out.metric=lead(c.lift,z);
   out.action=L('越过黄线按 ','Cross the line, then ')+h+' + '+boost;
   if(v>c.speed+.6)out.action=L('松开油门，越线再起飞','Release throttle. Lift off after the line.');
 }else if(state.phase==='takeoff'&&t.mode!=='hover'){
   out.title=h+' + '+boost+L(' · 现在起飞',' · Lift off now');
   out.action=L('松开油门，保持加速键','Release the throttle. Hold boost.');
 }else if(t.contactCount>=1&&state.phase==='landing'){
   out.title=stop+L(' · 保持制动',' · Keep braking');
   out.action=state.stableSeconds>0?base.action:L('四轮接地后保持停稳','Stay still on all four wheels.');
 }else if(t.maneuver?.name==='land'){
   out.title=L('自动着陆中','Landing assist');
 }else{
   const down=c.rolling&&z>=c.down,brake=z>=c.brake;
   const toDown=L('按住 ','Hold ')+q,toBrake=L('松开 ','Release ')+boost;
   if(!brake&&!down){
     const next=c.rolling?Math.min(c.down,c.brake):c.brake;
     out.title=boost+L(' · 保持前进',' · Hold forward');
     out.metric=lead(next,z);
     out.action=L('准备','Next · ')+(c.rolling&&c.down<c.brake?toDown:toBrake);
   }else if(!brake){
     out.title=toDown+' + '+boost;
     out.metric=lead(c.brake,z);
     out.action=L('即将','Next · ')+toBrake;
   }else if(!c.rolling){
     out.title=toBrake;
     out.metric=f(v)+' m/s';
     out.action=Math.abs(v)>.6?L('先减速，再自动着陆','Slow down before auto landing'):
       key('land')+L(' · 自动着陆',' · Auto landing');
   }else if(!down){
     out.title=toBrake;out.metric=lead(c.down,z);out.action=L('准备','Next · ')+toDown;
   }else{
     out.title=toDown+' · '+toBrake;
     out.action=L('触地后立即按住 ','On contact hold ')+stop;
   }
   out.secondary=L('重心 ','CG ')+f(y)+' m · '+L('前速 ','Forward ')+f(v)+' m/s';
 }
 return out;
}

export function lessonResult(c,r){
 if(!c||!r||r.parentRunId!==c.sourceId)return '';
 const {summary:s}=r;
 const a=c.metrics;
 const show=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'—';
 const values=(speed,gas,error)=>show(speed,2)+' m/s · '+show(gas)+' kg · '+show(error,2)+' m';
 return [
   L('触地垂速 · 耗气 · 停稳差','Contact · gas used · stop error'),
   L('参考  ','Ref  ')+values(a.touchdownMps,a.gasUsedKg,a.landingErrorM),
   L('本次  ','You  ')+values(s.firstContact?.preContactVerticalMps,s.onboardDischargedKg,s.landingErrorM)
 ].join('\n');
}
