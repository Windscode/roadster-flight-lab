import assert from 'node:assert/strict';
import {session} from './session.mjs';

await session('route-return',import.meta.url,async({p,wait,hold,check,shot,launch,state})=>{
  const read=()=>p.evaluate(()=>{
    const lab=window.roadsterLab,s=lab.getState(),scene=lab.getSceneConfiguration();
    const {weatherPreset,dusk,visualRain,routeSurface,camera,driverHead}=scene;
    return {time:s.simTime,paused:s.paused,params:lab.getParameters(),position:s.position,
      velocity:s.velocity,quaternion:s.quaternion,energyKWh:s.energyKWh,airKg:s.gasMass,
      fleet:lab.getTraffic()??[],weatherPreset,dusk,visualRain,routeSurface,driverHead,
      camera:{mode:camera.mode,position:camera.position,quaternion:camera.quaternion,fov:camera.fov},
      hasReturn:lab.getRouteExperience().hasReturn};
  });
  const ready=()=>p.locator('#render-prepare-progress').waitFor({state:'hidden',timeout:90000});
  const route=async()=>{
    await p.keyboard.press('m');await wait(130);
    await p.click('[data-map-page=road]');await wait(200);
  };
  const button=key=>'[data-route-action="'+key+'"]';
  const prepare=async(weather,supply,release)=>{
    await p.selectOption('[data-route=condition]',weather);
    await p.selectOption('[data-resource=mode]',supply);
    await p.selectOption('[data-route=throttle]',release);
    await p.click(button('prepare'));await p.waitForSelector(button('start')+':enabled');
    await ready();await wait(260);
  };
  await launch();await p.selectOption('#launch-district','traffic');await ready();
  await p.selectOption('#launch-weather','rain-dusk');await ready();
  await p.click('#play-city');await wait(720);
  await hold('w',480);await p.keyboard.press('c');await wait(330);
  await route();const source=await read();
  assert.ok(source.paused&&source.fleet.length===18&&source.dusk&&source.visualRain);
  assert.ok(source.velocity.z>1);
  await prepare('after-rain-night','finite','coast');
  const finite=await read();
  assert.ok(finite.hasReturn&&finite.params.supplyMode==='finite');
  assert.ok(finite.params.initialPressureBar===100&&Math.abs(finite.energyKWh-.12)<1e-6);
  assert.ok(finite.fleet.length===0&&finite.routeSurface&&finite.weatherPreset==='wet-night');
  await shot('parked');
  await prepare('dry-day','practice','current');
  const practice=await read();
  assert.equal(practice.params.initialPressureBar,source.params.initialPressureBar);
  assert.equal(practice.params.liftOffBraking,source.params.liftOffBraking);
  assert.equal(practice.params.supplyMode,'bench');
  await prepare('after-rain-night','finite','coast');
  const retry=await read();
  for(const k of ['params','time','velocity','position','quaternion','energyKWh','airKg'])assert.deepEqual(retry[k],finite[k]);
  check('Independent starts, including practice after a finite route',{before:source.params.initialPressureBar,route:finite.params.initialPressureBar,practice:practice.params.initialPressureBar});
  await p.click(button('start'));await hold('w',820);
  await route();assert.ok(await p.isDisabled(button('return')));
  await p.click(button('end'));await wait(170);
  const end=await read();
  assert.ok(end.energyKWh<finite.energyKWh&&end.hasReturn);
  await p.click(button('return'));await ready();await wait(330);
  const restored=await read();
  for(const k of Object.keys(source).filter(v=>v!=='camera'))assert.deepEqual(restored[k],source[k],k);
  assert.equal(source.camera.mode,restored.camera.mode);
  const cameraDelta=Math.hypot(...source.camera.position.map((v,k)=>v-restored.camera.position[k]));
  assert.ok(cameraDelta<1e-6,'camera position '+cameraDelta+' m');
  await shot('restored');
  check('A route can end without replacing the paused commuter scene',{time:restored.time,traffic:restored.fleet.length,
    sourceKWh:source.energyKWh,terminalKWh:end.energyKWh,restoredKWh:restored.energyKWh,cameraDelta,mode:restored.camera.mode});
  await p.click('#operation-pause');await wait(500);
  assert.ok((await state()).simTime>restored.time);
  await route();await prepare('after-rain-night','finite','coast');
  await p.click('#map-drawer [data-close]');await p.keyboard.press('Escape');
  await p.waitForSelector('#game-menu:visible');
  await p.selectOption('#launch-district','skyway');await p.selectOption('#launch-weather','clear-day');
  await p.click('#play-city');await ready();await wait(330);
  const fresh=await read();
  assert.equal(fresh.hasReturn,false);assert.equal(fresh.routeSurface,null);
  assert.deepEqual(fresh.params,source.params);
  assert.ok(fresh.fleet.length===0&&!fresh.visualRain&&!fresh.dusk&&fresh.weatherPreset==='clear-day');
  check('Explicit district launch uses the parked assembly and requested weather',{preset:fresh.weatherPreset,initialPressureBar:fresh.params.initialPressureBar});
});
