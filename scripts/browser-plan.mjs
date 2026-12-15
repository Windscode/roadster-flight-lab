import assert from 'node:assert/strict';

// Bind each release session to its actual driver. Keep the fast, focused
// entry points usable directly with node tests/browser/<driver>.mjs.
export const cases=[];
function add(driver,names=driver,env={}){
  cases.push({driver:driver+'.mjs',names:names.split(' '),env});
}
add('menu');
add('streets');
add('harbor-atmosphere');
add('harbor-rain');
add('numerical');
add('touch');
add('school','school school-touch');
add('traffic');
add('research');
add('audio');
add('soundscape');
add('rear-view');
add('photo','photo photo-touch');
add('handbook','manual manual-touch');
add('design');
add('installed');
add('livery','livery livery-touch');
add('clearance');
add('frame-studio','airframe airframe-touch airframe-numerical');
add('frame-sensing','frame-sensing frame-sensing-mobile');
add('range','range range-touch range-plot');
add('range-grid','range-grid grid-touch');
add('control','control control-touch');
add('planner');
add('identification','identification identification-numerical');
add('review','review review-touch review-plan');
add('review-city');
add('motion');
add('road-pilot','road-pilot road-pilot-mobile');
add('jump','jump jump-touch');
add('tower','tower tower-touch');
add('air-transit','air-transit air-transit-touch');
add('gates','gates gates-touch');
add('short-hop','short-hop short-hop-limited');
for(const FLIGHT_ARTICLE of ['sprint','guided','stock','endurance'])
  add('hop','hop-'+FLIGHT_ARTICLE,{FLIGHT_ARTICLE});
for(const ROAD_CONDITION of ['dry-day','after-rain-night'])
  add('route','route-'+ROAD_CONDITION,{ROAD_CONDITION});
add('route-return');
add('touch-route');
add('landing-archive');
add('compare');

export const expected=new Map(cases.flatMap(({names,driver})=>names.map(name=>[name,driver])));

assert.equal(expected.size,cases.flatMap(c=>c.names).length,'Duplicate session names');

// Both the collection host and the clean deployment checkout check this
// contract. A single stale driver or an omitted device session is a failure.
export function verifySession(actual,name,{build,channel,sha,started=0,base}){
  assert.equal(actual.name,name);
  const driver=expected.get(name);
  assert.ok(driver,'Unknown session '+name);
  assert.equal(actual.driver,driver,name);
  assert.equal(actual.channel,channel,name);
  assert.equal(actual.driverSha256,sha(driver),'Changed driver '+driver);
  assert.equal(actual.supportSha256,sha('session.mjs'),'Changed browser harness');
  assert.equal(actual.modelVersion,build.modelVersion,name);
  assert.equal(actual.modelBuildId,build.modelBuildId,name);
  assert.ok(actual.checks.length>0&&actual.status==='passed'&&actual.errors.length===0,name);
  if(base&&actual.baseURL)assert.equal(actual.baseURL,base);
  assert.ok(Date.parse(actual.startedAt)>=started&&Date.parse(actual.finishedAt)>=Date.parse(actual.startedAt),name);
  if(name==='compare'){
    const seq=actual.checks.map(c=>c.key).join('');
    assert.ok(/^ABBA(?:ABBA)*(?:AB)?$/.test(seq),'Use at least two alternating A/B pairs');
    assert.equal(new Set(actual.checks.map(c=>c.renderer)).size,1);
  }
  for(const item of actual.evidence)assert.ok(/^(?!\.)[a-zA-Z0-9_.-]+$/.test(item),'Unexpected evidence name '+item);
}
