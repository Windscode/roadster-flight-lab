import {MODEL_VERSION} from './vehicle-models.js';
import {MODEL_BUILD_ID} from './model-build.js';
import {RoadsterSim,PHYSICS_HZ} from './physics.js';
import {previewAirRoute} from './air-pilot.js';
import {AIR_ROUTE_PROTOCOL,routeSettings} from './air-route.js';
import {contentLabel} from './experiment-records.js';

export const ARRIVAL_GUST=Object.freeze({speedMps:20,gustMps:9,directionDeg:180,gustPeriodS:4});
export function departureKey(snapshot){
  // The display clock and render cadence are not flight inputs. Check the
  // complete physical continuation, including valves and the energy ledger.
  return contentLabel(snapshot);
}
export function studyRoute({snapshot,destination,settings,study='flight'},{onProgress,onResult}={}){
  if(!['flight','gust','valve'].includes(study))throw RangeError('study');
  const base=routeSettings(settings),runs={};
  const execute=(key,settings,variant)=>{
    const sim=new RoadsterSim(snapshot.params);
    sim.importState(snapshot);
    if(variant==='finite')sim.setSupplyMode('finite');
    if(variant==='gust'){
      sim.setSupplyMode('bench');
      sim.setWind(ARRIVAL_GUST);
    }
    const source={heading:sim.telemetry().headingDeg,wind:sim.getWind(),supplyMode:sim.params.supplyMode,gasModel:sim.params.gasModel,
      pressureBar:sim.pressureBar(),gasKg:sim.gasMass,energyKWh:sim.telemetry().energyKWh};
    const result=previewAirRoute(sim,destination,settings,{
      onPlan:plan=>onProgress?.({key,plan,source}),
      onProgress:report=>onProgress?.({key,report})
    });
    runs[key]={...result,source};
    onResult?.({key,run:runs[key]});
  };
  if(study==='valve'){
    if(base.path!=='hop')throw RangeError('path');
    execute('baseline',{...base,valveLead:false});
    execute('lead',{...base,valveLead:true});
  }else if(study==='gust'){
    if(base.path==='hop')throw RangeError('path');
    execute('vertical',{...base,landing:'vertical'},'gust');
    execute('guided',{...base,landing:'guided'},'gust');
  }else{
    execute('flight',base);
    if(base.via){
      const {start,goal}=runs.flight.plan;
      if(Math.hypot(start.ground.x-goal.ground.x,start.ground.z-goal.ground.z)>6){
        // No checkpoint requirement. The same physical world and supply
        // still apply. A failed baseline search need not invalidate a
        // successful connected route through explicitly chosen apertures.
        try{execute('free',{...base,via:[]});}
        catch(e){
          if(!['no-corridor','search-budget','ceiling','obstructed'].includes(e.message))throw e;
          runs.flight.freeUnavailable=e.message;
        }
      }
    }
    if(snapshot.params.supplyMode==='bench')execute('finite',base,'finite');
    else if(base.path==='hop')execute('staged',{...base,path:'corridor'});
  }
  return {schema:'roadster-air-study-1',protocol:AIR_ROUTE_PROTOCOL,modelVersion:MODEL_VERSION,
    modelBuildId:MODEL_BUILD_ID,fixedHz:PHYSICS_HZ,study,destination:{x:destination.x,z:destination.z},
    settings:base,initial:snapshot,departureKey:departureKey(snapshot),runs};
}
export function airCsv(report){
  const lines=['case,step,time_s,phase,segment,progress_m,x_m,y_m,z_m,speed_mps,track_error_m,tilt_deg,usable_kg,tank_kg,pressure_bar,battery_kWh'];
  for(const [key,run] of Object.entries(report.runs))for(const row of run.history){
    lines.push([key,row.step,row.step/PHYSICS_HZ,row.phase,row.segment,row.progressM,row.p.x,row.p.y,row.p.z,
      row.speed,row.track??'',row.tilt,row.available,row.tankKg,row.pressureBar,row.energyKWh].join(','));
  }
  return lines.join('\r\n')+'\r\n';
}
export function gateCsv(study){
  const rows=['case,gate,direction,issued_y_m,status,entry_s,center_s,exit_s,center_x_m,center_y_m,center_z_m,lateral_m,vertical_m,center_error_m,forward_mps,min_margin_m'];
  for(const [key,{report}] of Object.entries(study.runs)){
    const gates=[...(report.gates??[])];
    if(report.inGate)gates.push(report.inGate);
    for(const {code,sign,targetY,reason,entry,center,exit,minMarginM} of gates){
      rows.push([key,code,sign,targetY,reason??'incomplete',entry?.timeS,center?.timeS,exit?.timeS,
        center?.p.x,center?.p.y,center?.p.z,center?.lateralM,center?.verticalM,
        center?.offsetM,center?.forwardMps,minMarginM].join(','));
    }
  }
  return rows.join('\r\n')+'\r\n';
}
