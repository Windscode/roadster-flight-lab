import {onLanguageChange} from './i18n.js';
import {exportJson,exportFile} from './export-download.js';
import {AIRFRAME_RADIUS_M,CityAirspace} from './airspace.js';
import {AIR_ROUTE_STATIONS as stations,AIR_ROUTE_DEFAULTS as defaults,AIR_ROUTE_LIMITS as limits,surveyDeparture} from './air-route.js';
import {departureKey,airCsv,gateCsv} from './air-study.js';
import {itinerary,passageResults,gateProgress} from './air-itinerary.js';
import {createFlightSession} from './air-session.js';
import {airChart,chartColors} from './air-chart.js';
import {createAirBeacons} from './air-beacons.js';
import {L,message,paint,caption,f,tableOfRuns,plotLanding} from './air-brief.js';

const labels={
  title:['城市空中航线','City air routes'],destination:['降落地点','Landing site'],
  custom:['自选坐标','Custom point'],fit:['全程','Fit'],all:['全城','City'],
  choose:['点击选点 · 拖动平移','Tap to select · Drag to pan'],
  gates:['穿楼航点 · 可选','Tower gates · optional'],gateCsv:['穿门 CSV','Gate CSV'],
  gateHelp:['按选择顺序穿过两楼之间的开口。选项标净宽 × 净高和飞行轴。中线高度受限高约束。余隙按整块地界内的内接通道，扣除 2.8 m 包围球后计算。不限门对照沿自己的航路飞行，只在平面图显示。','Fly openings in selection order. Options give clear width × height and flight axis. The ceiling may lower the aim point. Gap is measured inside a rectangular corridor across the whole lot, after subtracting a 2.8 m sphere. The open baseline follows its own path, shown on the plan view only.'],
  chart:['城市静态碰撞图，可在坐标框精确选点','City collision map. Use X and Z for precise selection.'],
  plus:['放大','Zoom in'],minus:['缩小','Zoom out'],
  profile:['沿航线的高度与障碍剖面','Altitude and obstacles along the route'],
  landingPlot:['接地位置，判定半径 1.5 m，按偏差自动放大','Touchdown position, 1.5 m tolerance. Automatically zooms in for small errors.'],
  ceilingM:['限高 m','Ceiling m'],speedMps:['巡航 m/s','Cruise m/s'],marginM:['留量 m','Margin m'],
  landing:['飞行方式','Flight profile'],hop:['同面短跳 · 6–24 m','Deck hop · 6–24 m'],
  ahead:['前方 10 m · 短跳','10 m forward · Hop'],valve:['延迟对照','Valve study'],guided:['持续制导 · G + Q','Guided · G + Q'],vertical:['自动垂降 · L','Vertical · L'],
  preview:['规划并预演','Plan & preview'],gust:['阵风对照','Gust study'],abort:['取消预演','Cancel'],
  trial:['执行失败工况至暂停','Run to failure & pause'],launch:['沿航线自动起飞','Fly route'],
  inspect:['记录与重放','Record & replay'],back:['规划返程','Plan return'],override:['手动接管','Take over'],
  edit:['新航线','New route'],details:['飞行规则与读图','Flight rules and chart key'],
  basics:['从停稳处垂直起飞，沿三维航点飞行。预演不会改变现场。实飞记录每步输入，按驾驶键可接管，抵达或异常时暂停。','Lift off from rest and follow 3D waypoints. Preview leaves the scene intact. Live flight records every input. Override with driving controls. The car pauses on arrival or interruption.'],
  charts:['顶部亮色为高处，白环为候选站。虚线连接起降柱，珊瑚色叉为直飞首个障碍。剖面按规划路程取样，阴影带为车身包围球与留量。','Light roofs are higher. White rings mark sites. A cross marks the first obstruction on the direct line. The section samples route distance. Its band shows the enclosing sphere plus margin.'],
  rules:['起降点需单一水平支撑面。中心限高按世界坐标，航路留量加在 2.8 m 半径之外。仅检查静态碰撞体。触地法向速度不低于 −1.4 m/s，四轮在同一目标面上、距圈心 1.5 m 内承重停稳 0.5 s。','Each site needs one flat deck. Altitude is world Y. Margin adds to a 2.8 m radius. Static colliders only. Touch no faster than 1.4 m/s normal to the deck and settle for 0.5 s within 1.5 m of the target with all four wheels loaded on that deck.'],
  method:['阵风对照在两个副本上使用同一恒压外供和 180°、20 ± 9 m/s、4 s 风场。垂降交给 L，持续制导在接地前继续修正横漂。','Gust runs share external air and the same 180°, 20 ± 9 m/s, 4 s wind. Vertical hands off to L. Guided keeps correcting drift until touchdown.'],
  hopHelp:['短跳在同一水平支撑面上同时爬升和前移，保留出发航向。巡航限制水平速度。延迟对照仅改变阀门超前补偿，使用现场风与气源。','Hop climbs and translates together over one level deck, holding the departure heading. Cruise caps horizontal speed. The valve study changes only lag compensation and preserves wind and supply.'],
  aids:['显示航迹灯与着陆环','Show guidance lights'],
  after:['输出预演和实飞轨迹 · 10 Hz','Preview and live tracks · 10 Hz']
};

function markup(panel){
  const number=(key,min,max,step,label)=>`<label><span ${label?'':'data-copy="'+key+'"'}>${label??''}</span>
    <input data-air="${key}" type="number" min="${min}" max="${max}" step="${step}" required inputmode="decimal"></label>`;
  const action=key=>`<button type="button" data-air="${key}" data-copy="${key}"></button>`;
  const text=key=>`<span data-copy="${key}"></span>`;
  panel.innerHTML=`<header><div><small>04 &nbsp; / &nbsp; VESPER &nbsp; ATC</small><h3 data-copy="title"></h3></div>
    <div data-air="source"></div></header>
    <div class="air-grid">
      <section class="air-atlas">
        <div class="air-nav">${text('choose')}${action('fit')}${action('all')}
          <button data-air="minus" data-alt="minus">−</button><button data-air="plus" data-alt="plus">+</button></div>
        <canvas tabindex="0" data-air="chart" data-alt="chart"></canvas>
        <canvas data-air="profile" data-alt="profile"></canvas>
        <div class="air-key" data-air="key" hidden></div>
        <p data-air="survey"></p>
      </section>
      <div class="air-dispatch">
        <fieldset data-air="fields">
          <label>${text('destination')}<select data-air="destination">
            ${stations.map(st=>`<option value="${st.id}"></option>`).join('')}
            <option value="ahead" data-copy="ahead"></option>
            <option value="custom" data-copy="custom"></option></select></label>
          <div class="air-coordinates">${number('x',-605,605,'any','X / m')}${number('z',-605,605,'any','Z / m')}</div>
          <div class="air-limits">${Object.entries(limits).map(([key,range])=>number(key,...range,key==='ceilingM'?1:.1)).join('')}</div>
          <label>${text('landing')}<select data-air="landing">
            <option value="guided" data-copy="guided"></option>
            <option value="vertical" data-copy="vertical"></option>
            <option value="hop" data-copy="hop"></option></select></label>
          <div data-air="itinerary">
            <select data-air="via" data-alt="gates"></select>
            <div data-air="chips"></div>
          </div>
        </fieldset>
        <div class="air-actions">${action('preview')}${action('gust')}${action('abort')}${action('override')}</div>
        <p data-air="status" role="status"></p>
        <div data-air="fly"><label><input type="checkbox" data-air="aids" checked>${text('aids')}</label>
          ${action('launch')}</div>
        <div class="air-actions" data-air="past">${action('back')}${action('edit')}${action('inspect')}</div>
        <details><summary data-copy="details"></summary>
          ${['basics','charts','rules','gateHelp','method','hopHelp'].map(k=>`<p data-copy="${k}"></p>`).join('')}
        </details>
      </div>
    </div>
    <section data-air="results" hidden>
      <h4 data-air="headline"></h4>
      <div data-air="passages"></div>
      <div class="air-evidence"><div data-air="table"></div><div>
        <canvas data-air="landingPlot" data-alt="landingPlot"></canvas>
        <p data-air="comparison"></p><p data-copy="after"></p>
        <div class="air-actions"><button data-air="json">JSON</button><button data-air="csv">CSV</button>${action('gateCsv')}</div>
      </div></div>
    </section>`;
}

function localise(panel){
  for(const node of panel.querySelectorAll('[data-copy]'))paint(node,L(...labels[node.dataset.copy]));
  for(const node of panel.querySelectorAll('[data-alt]'))node.setAttribute('aria-label',L(...labels[node.dataset.alt]));
  for(const station of stations)paint(panel.querySelector('option[value='+station.id+']'),L(station.zh,station.en));
}
function makeHud(doc,hudMount){
  const hud=doc.createElement('aside');
  hud.className='road-pilot-hud air-hud';hud.dataset.noI18n='';hud.hidden=true;
  hud.innerHTML='<div><b data-air="label"></b><button data-air="action"></button></div><span data-air="live"></span><small data-air="detail"></small><button data-air="record" hidden></button>';
  hudMount.prepend(hud);return hud;
}
const presetPosition=p=>({x:p.x,z:p.z});
export function createAirTransit(options){
  const {mount,scene,hudMount,getSim,getPaused,getContext,getSessionMode,getRecording,isBusy,hasReturn,onInspect,onOpen,notify}=options;
  const doc=mount.ownerDocument,drawer=mount.closest('#map-drawer'),panel=doc.createElement('section');
  panel.className='air-transit';panel.dataset.noI18n='';markup(panel);mount.append(panel);
  const hud=makeHud(doc,hudMount);
  const $=k=>panel.querySelector('[data-air="'+k+'"]'),h=k=>hud.querySelector('[data-air="'+k+'"]');
  const beacons=createAirBeacons(scene),chart=airChart({canvas:$('chart'),profile:$('profile'),L,pick});
  const session=createFlightSession({...options,onComplete});
  let world,geometry,worker=null,job=null,article=null,last=null,showLive=false;
  let parked=false,open=false,stale=false,alert='',origin=null;
  const visible=()=>drawer.dataset.page==='air'&&!drawer.classList.contains('hidden');
  const going=()=>!!session.active;
  const busy=()=>!!worker||going();
  const target=()=>({x:$('x').valueAsNumber,z:$('z').valueAsNumber});
  const hopping=()=>$('landing').value==='hop';
  const itineraryUI=itinerary({field:$('via'),chips:$('chips'),L,change:()=>invalidate(true)});
  const settings=()=>({...(hopping()||!itineraryUI.get().length?{}:{via:itineraryUI.get()}),landing:hopping()?'guided':$('landing').value,path:hopping()?'hop':'corridor',
    ...Object.fromEntries(Object.keys(limits).map(k=>[k,$(k).valueAsNumber]))});
  const runs=()=>article?{...article.runs,...(showLive?{live:last}:{})}:{};
  const exportable=()=>({...article,runs:runs()});
  const originName=()=>L('城市航线 · ','Air route · ')+$('destination').selectedOptions[0].text;
  const preview=()=>article?.runs.flight;
  function blocked(){
    if(getContext()!=='city')return 'requires-city';
    if(hasReturn())return 'preparation';
    if(getSessionMode()!=='live'||isBusy()||getRecording()?.recording||getRecording()?.replaying)return 'invalid-state';
    if(!getPaused())return 'paused';
    return '';
  }
  function survey(){
    const sim=getSim();
    if(getContext()!=='city')return;
    if(geometry!==sim.getWorldGeometry()){
      geometry=sim.getWorldGeometry();world=new CityAirspace(geometry);
    }
    origin=sim.telemetry();
    if(article)stale=departureKey(sim.exportState())!==article.departureKey;
  }
  function pick(p,reframe=false){
    if(busy())return;
    if(p.id==='ahead'){$('landing').value='hop';itineraryUI.reset();}
    else if(p.id&&hopping())$('landing').value='guided';
    $('destination').value=p.id||'custom';
    $('x').value=String(p.x);$('z').value=String(p.z);
    invalidate(reframe);
  }
  function gates(){
    if(busy())return;
    itineraryUI.reset(['G01']);
    $('landing').value='guided';$('ceilingM').value=80;
    pick(stations.find(s=>s.id==='tidal'),true);
  }
  function ahead(){
    const {position,headingDeg}=getSim().telemetry(),a=headingDeg*Math.PI/180;
    pick({id:'ahead',x:+(position.x+10*Math.sin(a)).toFixed(3),z:+(position.z+10*Math.cos(a)).toFixed(3)},true);
  }
  function invalidate(reframe=false){
    article=null;alert='';stale=false;showLive=false;
    if(visible()&&world)render(reframe);
  }
  function terminate(){
    worker?.terminate();worker=null;job=null;
  }
  function study(type){
    if(busy()||blocked())return;
    for(const k of ['x','z',...Object.keys(limits)])if(!$(k).reportValidity())return;
    const request={snapshot:getSim().exportState(),destination:target(),settings:settings(),study:type};
    invalidate();
    try{
      const thread=new Worker(new URL('./air-study-worker.js',import.meta.url),{type:'module',name:'vesper-route'});
      worker=thread;job={type};
      thread.onmessage=event=>{
        if(thread!==worker)return;
        const {progress,result,error}=event.data;
        if(progress){
          job={...job,...progress};
          if(progress.plan){job.report=null;draw(true);}
          status();return;
        }
        terminate();article=result??null;alert=error??'';
        if(visible()){survey();render(true);}
      };
      thread.onerror=()=>{if(thread!==worker)return;terminate();alert='worker';render();};
      thread.postMessage(request);render();
    }catch{terminate();alert='worker';render();}
  }
  function launch(){
    if(!preview()||busy()||blocked())return;
    try{
      session.open(article,originName());
      parked=false;showLive=false;
      if($('aids').checked)beacons.attach(preview().plan);
      hudMount.scrollTop=0;refreshHud();
    }catch(error){
      alert=error.message;if(alert==='stale')stale=true;
      if(going())session.finish('pilot-ended',true);
      if(visible())render();else notify(message(alert),5000);
    }
  }
  function onComplete(result,park){
    last=result;showLive=true;stale=true;parked=park;beacons.clear();
    if(visible()){survey();render();}
    refreshHud();
    if(!park)notify(L('航线结束','Route closed')+' · '+message(result.report.reason),3200);
  }
  function status(){
    let hint='',caution=false;
    const reason=blocked();
    if(going())hint=L('自动驾驶已暂停。关闭地图继续，或接管操纵。','Flight paused. Close the map to resume or take control.');
    else if(job){
      const {key,plan,report}=job;
      hint=key?caption(key)+' · '+f(report?.elapsedS??0,0)+' s · '+f(report?.progressM??0,0)+' / '+f(plan.distanceM,0)+' m':
        L('正在搜索三维航路…','Finding a 3D corridor…');
    }else if(reason||alert){
      hint=message(reason||alert);caution=true;
    }else if(showLive){
      hint=message(last.report.reason)+' · '+(last.sessionOnly?L('仅本会话，建议导出记录。','Session only. Export your record.'):
        L('可在下方对照预演和实飞。','Compare preview and live data below.'));
    }else if(stale){
      hint=message('stale');caution=true;
    }else if(article?.study==='valve'){
      const p=article.initial.params;
      hint=L('相同短跳，只切换阀门超前。开 / 闭 ','Same hop, varying only valve lead. Rise / fall ')+
        f(p.valveRiseTime*1000,0)+' / '+f(p.valveFallTime*1000,0)+' ms';
    }else if(article?.study==='gust'){
      hint=L('副本对照 · 180°，20 ± 9 m/s，周期 4 s，恒压外供。实飞前请另做现场预演。','Copies · 180°, 20 ± 9 m/s, 4 s, external air. Run a separate preview before launch.');
    }else if(preview()){
      const {report:r}=preview();
      hint=message(r.reason)+' · '+f(r.elapsedS,1)+' s · ';
      if(r.completed){
        hint+=L('落点偏差 ','Touchdown error ')+f(r.touchdown.errorM,3)+' m';
        if(article.runs.staged){
          const b=article.runs.staged.report;
          hint+=L('。余气 ',' · Remaining ')+f(r.remainingKg,1)+L(' kg。改为分段飞行，',' kg. Staged flight · ')+f(b.elapsedS,1)+' s '+message(b.reason);
        }
        if(article.runs.finite){
          const b=article.runs.finite.report;
          hint+=L('。外供 ',' · External ')+f(r.externalKg,0)+L(' kg。若仅用车载气源，',' kg. Tank only, ')+f(b.elapsedS,1)+' s '+message(b.reason);
        }
        if(r.gates)hint+=' · '+r.gates.length+'/'+article.settings.via.length+L(' 门通过',' gates passed');
      }else{
        caution=true;hint+=L('失败时会原位暂停，空中继续可能坠落。','Pauses on failure. Resuming in air can lead to a fall.');
      }
    }else if(hopping()){
      const p=getSim().params;
      hint=f(p.tankLitres,0)+' L · '+f(p.dryMass,0)+' kg '+L('干质量。预演短跳与分段飞行，观察可用余气。','dry. Preview flight and check the gas reserve.');
      if(p.supplyMode==='bench')hint=f(p.tankLitres,0)+' L · '+L('预演外部供气和车载短跳。','Preview external and onboard hops.');
    }else if(itineraryUI.get().length){
      hint=L('依次穿门，系统自动选择方向。点编号可移除。','Gates in order. Direction is planned automatically. Tap a code to remove it.');
    }else hint=message('not-ready');
    paint($('gust'),L(...labels[hopping()?'valve':'gust']));
    paint($('status'),hint);$('status').classList.toggle('air-alert',caution);
    $('preview').disabled=$('gust').disabled=!!reason;
    $('fly').hidden=!preview()||busy()||stale||!!reason;
    paint($('launch'),L(...labels[preview()?.report.completed?'launch':'trial']));
    $('launch').classList.toggle('air-alert',!!preview()&&!preview().report.completed);
  }
  function draw(reframe=false){
    if(!world||!origin)return;
    const next=target(),s=settings(),r=AIRFRAME_RADIUS_M+s.marginM;
    const all=runs(),prime=Object.values(all)[0],plan=prime?.plan??job?.plan;
    $('key').hidden=!prime;
    $('key').replaceChildren(...Object.keys(all).map(k=>{
      const el=doc.createElement('span');el.style.color=chartColors[k];
      el.textContent='━ '+(k==='flight'&&plan.arc?caption('hop'):caption(k));return el;
    }));
    try{
      if(!Number.isFinite(r)||r>7||r<2.8)return;
      const goal=plan?.goal??world.site(next.x,next.z,r);
      const start=plan?.points[0]??origin.position;
      chart.set({world,start,hop:hopping(),target:next,goal,heading:prime?.source.heading??origin.headingDeg,plan,
        gates:itineraryUI.gates(),
        runs:Object.entries(all).map(([k,v])=>({...v,color:chartColors[k],mapOnly:k==='free'})),selectable:!busy()},reframe);
      let hint;
      if(plan){
        const path=plan.settings.via?.join(' → ')??(plan.directObstruction?L('绕障','Detour'):L('直达','Direct'));
        const method=plan.arc?L('短跳','Hop')+' · '+f(plan.durationS,2)+' s':path+' · '+plan.segments.length+L(' 段',' legs');
        hint=method+' · '+f(plan.distanceM,1)+' m · '+
          L('最高点 ','Peak ')+f(plan.peakM,1)+' m'+(plan.arc?'':' · A* '+plan.visited+L(' 节点',' nodes'));
      }else{
        if(!goal)hint=message('goal-blocked');
        else if(s.via)hint=s.via.join(' → ')+L(' · 预演将搜索各段绕行并检查净空。',' · Preview checks links and passage clearance.');
        else{
          try{
            const from=surveyDeparture(getSim(),world,r);
            const blocked=world.hit(from.approach,goal.approach,r,{nearest:true});
            hint=L('目标标高 ','Deck ')+f(goal.ground.y,1)+' m · '+(blocked?
              L('直飞受阻，预演将搜索绕行。','Direct path blocked. Preview searches for a detour.'):
              L('起降柱之间净空足够。','Direct link clears the map.'));
          }catch(error){hint=message(error.message);}
        }
      }
      paint($('survey'),hint);
    }catch(error){paint($('survey'),message(error.message));}
  }
  function results(){
    $('results').hidden=!article;
    if(!article)return;
    const list=runs();
    const text=article.study==='valve'?L('阀门超前补偿','Compensation for valve lag'):article.study==='gust'?L('阵风 · 两种进近策略','Gusts · two approaches'):showLive?
      L('实飞与预演','Live vs preview'):article.settings.via?L('穿楼航线','Tower run'):article.runs.finite?L('外部供气与车载储气','External vs onboard air'):article.runs.staged?L('短跳与分段飞行','Hop and staged flight'):L('车载储气预演','Tank preview');
    paint($('headline'),text);tableOfRuns($('table'),list);
    passageResults($('passages'),article,list,L,caption);
    $('gateCsv').hidden=!article.settings.via;
    plotLanding($('landingPlot'),list);
    let note='';
    if(showLive){
      const a=last.compare;
      note=(a.whole&&a.sameOutcome?L('全程同结局','Same outcome'):L('共同时间段','Shared interval'))+
        ' · '+a.count+L(' 个采样点，最大位置差 ',' samples. Max separation ')+f(a.maxM*1000,3)+' mm';
    }else if(article.runs.free){
      const r=article.runs.flight.report,b=article.runs.free.report;
      if(r.completed&&b.completed){
        const signed=(value,n=1)=>(value>0?'+':'')+f(value,n);
        note=L('穿楼相比不限门 ','Gated minus open ')+signed(r.elapsedS-b.elapsedS)+' s · '+
          signed(r.travelM-b.travelM)+' m · '+signed(r.externalKg+r.gasKg-b.externalKg-b.gasKg)+L(' kg 气体',' kg air');
      }else note=L('对照未全部完成，未比较全程消耗。','Incomplete runs. Trip cost comparison unavailable.');
    }else if(article.runs.flight?.freeUnavailable){
      note=message(article.runs.flight.freeUnavailable);
    }else if(article.runs.staged){
      note=L('同一车位、初压和载重。短跳在前进时同步升降，分段飞行会先爬升再平移。','Matched start, pressure and payload. The hop combines lift and translation. Staged flight climbs first.');
    }else if(article.runs.finite){
      const b=article.runs.finite.source;
      note=L('同一初态，车载初压 ','Same snapshot, onboard ')+f(b.pressureBar,0)+' bar · '+f(b.gasKg,1)+' kg';
    }else if(article.study==='gust')note=L('圆点为首次接地，统计停稳时仍须留在圈内。','Dots mark first contact. Stay inside to settle.');
    paint($('comparison'),note);
  }
  function render(reframe=false){
    if(!origin&&visible())survey();
    const supply=Object.values(runs())[0]?.source?.supplyMode??origin?.supplyMode;
    const source=supply==='bench'?L('恒压外供','External air'):L('车载储气','Onboard air');
    const params=article?.initial.params??getSim().params;
    const tank=params.gasModel==='heos'?' · HEOS':params.gasModel==='ideal50'?L(' · 理想 / 50',' · Ideal / 50'):L(' · 理想气体',' · Ideal');
    paint($('source'),source+' · '+f(Object.values(runs())[0]?.source?.pressureBar??origin?.pressureBar,0)+' bar'+tank);
    $('fields').disabled=busy();
    $('itinerary').hidden=hopping();
    $('preview').hidden=$('gust').hidden=busy()||showLive;$('abort').hidden=!worker;$('override').hidden=!going();
    $('inspect').hidden=!last||busy();$('inspect').disabled=!!getRecording()?.recording;
    $('back').hidden=!showLive||!last.report.completed||busy();
    $('edit').hidden=!(stale||showLive)||busy();
    $('past').hidden=!last&&!stale||busy();
    draw(reframe);status();results();
  }
  function refreshHud(){
    const flight=session.active;
    if(parked&&(!getPaused()||getContext()!=='city'||getSessionMode()!=='live'))parked=false;
    hud.hidden=!flight&&!parked;
    if(hud.hidden)return;
    h('record').hidden=!flight;
    if(flight){
      const {pilot}=flight,r=pilot.report(),t=pilot.t;
      beacons.visible(!doc.body.classList.contains('body-cinema'));
      paint(h('label'),L('航线 · ','Air · ')+(getPaused()?L('暂停','Paused'):caption(pilot.phase)));
      paint(h('action'),L('接管','Take over'));
      paint(h('live'),'Y '+f(t.position.y,1)+' m · '+f(r.progressM,0)+' / '+f(pilot.plan.distanceM,0)+' m');
      paint(h('detail'),gateProgress(pilot,L)||L('距落点 ','To pad ')+f(r.errorM,1)+' m · '+L('操纵即接管','Drive to override'));
      paint(h('record'),f(r.elapsedS,1)+' s · '+L('停止并查看','Stop & inspect'));
    }else{
      const r=last.report;
      paint(h('label'),message(r.reason));paint(h('action'),L('航图','Chart'));
      paint(h('live'),f(r.elapsedS,1)+' s · '+L('距圈心 ','From pad ')+f(r.errorM,3)+' m');
      paint(h('detail'),r.completed?L('已暂停 · 继续后由你驾驶','Paused · resume for manual control'):
        L('暂停在中断位置，请检查车况','Paused in place. Check vehicle state.'));
    }
  }
  function update(){
    if(going()&&!session.ownsRecord())return session.finish('recording-ended-externally');
    refreshHud();
    if(open!==visible()){
      open=!open;
      if(open){survey();render(true);}
      else if(worker)terminate();
    }
  }
  function cancel(reason='manual-takeover'){
    if(going())session.finish(reason);
    else if(parked){parked=false;refreshHud();}
    if(worker)terminate();
  }
  function editTarget(){
    if(busy())return;
    $('destination').value='custom';invalidate();
  }
  for(const [k,value] of Object.entries(defaults)){
    if(k==='path')continue;
    $(k).value=value;
    $(k).oninput=()=>{
      if(k==='landing'&&hopping())itineraryUI.reset();
      if(k==='landing'&&$('destination').value==='ahead'&&!hopping())$('destination').value='custom';
      invalidate(k==='landing');
    };
  }
  for(const k of ['x','z'])$(k).oninput=editTarget;
  $('destination').onchange=()=>{
    const station=stations.find(s=>s.id===$('destination').value);
    if(station)pick(station,true);
    else if($('destination').value==='ahead')ahead();
    else $('x').focus();
  };
  $('preview').onclick=()=>study('flight');
  $('gust').onclick=()=>study(hopping()?'valve':'gust');
  $('abort').onclick=()=>{terminate();render();};
  $('launch').onclick=launch;
  $('override').onclick=()=>cancel();
  $('fit').onclick=()=>chart.fit();$('all').onclick=()=>chart.fit(true);
  $('plus').onclick=()=>chart.zoom(.65);$('minus').onclick=()=>chart.zoom(1/.65);
  $('inspect').onclick=()=>onInspect(last?.recordId);
  $('edit').onclick=()=>{survey();invalidate(true);};
  $('back').onclick=()=>{const point=last.plan.start.ground;itineraryUI.back();survey();pick(stations.find(s=>
    Math.hypot(s.x-point.x,s.z-point.z)<.02)??presetPosition(point),true);};
  $('json').onclick=()=>{if(article)exportJson(exportable(),'vesper-air-study.json');};
  $('gateCsv').onclick=()=>{if(article)exportFile(gateCsv(exportable()),'vesper-air-gates.csv','text/csv;charset=utf-8');};
  $('csv').onclick=()=>{if(article)exportFile(airCsv(exportable()),'vesper-air-tracks.csv','text/csv;charset=utf-8');};
  h('action').onclick=()=>{if(going())cancel();else{onOpen();update();}};
  h('record').onclick=()=>{
    if(!going())return;
    session.finish('pilot-ended',true);onInspect(last.recordId);
  };
  function translate(){localise(panel);itineraryUI.refresh();if(visible())render();refreshHud();}
  const observer=globalThis.ResizeObserver?new ResizeObserver(()=>{if(open&&article)plotLanding($('landingPlot'),runs());}):null;
  observer?.observe(panel);
  const changed=new MutationObserver(update);
  changed.observe(drawer,{attributes:true,attributeFilter:['class','data-page']});
  const unsubscribe=onLanguageChange(translate);
  pick(stations[0],true);translate();update();
  return {update,cancel,ahead,gates,beforeStep:session.beforeStep,afterStep:session.afterStep,needsFixedStep:going,
    getState:()=>structuredClone({active:going(),parked,busy:!!worker,problem:alert,stale,
      phase:session.active?.pilot.phase??null,steps:session.active?.pilot.steps??0,
      recordId:session.active?.recordId??last?.recordId??null,destination:target(),settings:settings(),
      reports:Object.fromEntries(Object.entries(runs()).map(([key,r])=>[key,r.report])),
      last:last?{report:last.report,compare:last.compare,sessionOnly:last.sessionOnly}:null}),
    dispose(){cancel('dispose');observer?.disconnect();changed.disconnect();unsubscribe();chart.dispose();hud.remove();panel.remove();}
  };
}
