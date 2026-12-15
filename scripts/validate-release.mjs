// Run each contract in its own process. Logs stay local, hashes go in the release report.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {existsSync,mkdirSync,readFileSync,writeFileSync,openSync,closeSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {MODEL_BUILD_ID,MODEL_SOURCE_HASHES} from '../dist/model-build.js';
import {readdirSync} from 'node:fs';
import {verifyBuild, identity, json} from './publication.mjs';
const core=[
 ['tests/city-geometry.test.mjs'],['tests/wheel-stop-2.0.test.mjs'],
 ['tests/flight-cues.test.mjs'],['tests/overhead-advisory.test.mjs'],['tests/pilot-school.test.mjs'],['tests/jump.test.mjs'],['tests/road-pilot.test.mjs'],['tests/air-transit.test.mjs'],['tests/air-gates.test.mjs'],['tests/short-hop.test.mjs'],['tests/traffic.test.mjs','--sweep'],['tests/overlap-history.test.mjs'],['tests/city-audio.test.mjs'],['tests/identification.test.mjs','--sweep'],['tests/flight-planner.test.mjs','--sweep'],
 ['tests/dry-air.test.mjs'],['tests/study-trace.test.mjs'],['tests/control-capture-3.10.test.mjs'],['tests/city-navigation-3.15.test.mjs'],
 ['tests/vehicle-dynamics-3.11.test.mjs'],['tests/braking-corner-3.12.test.mjs'],['tests/city-flight-3.15.test.mjs'],
 ['tests/vehicle-art-2.0.test.mjs'],['tests/vehicle-motion.test.mjs'],['tests/vehicle-livery.test.mjs'],['tests/aerodynamics-2.0.test.mjs'],['tests/rear-view.test.mjs'],['tests/photo-mode.test.mjs'],['tests/control-studio.test.mjs'],['tests/manual.test.mjs'],['tests/review.test.mjs'],['tests/review-city.test.mjs'],['tests/motion.test.mjs'],['tests/frame-model.test.mjs'],['tests/airframe.test.mjs'],['tests/frame-protocol.test.mjs'],['tests/frame-sensing.test.mjs','--sweep'],
 ['tests/frame-skids.test.mjs'],['tests/frame-gear-envelope.test.mjs'],['tests/range-export.test.mjs'],['tests/range-ground.test.mjs'],['tests/range-flight.test.mjs'],['tests/range-arrival.test.mjs'],['tests/range-grid.test.mjs'],['tests/range-pilot.test.mjs','--sweep'],['tests/harbor-city.test.mjs'],['tests/harbor-residents.test.mjs'],['tests/harbor-planting.test.mjs'],['tests/skyports.test.mjs'],['tests/harbor-traffic.test.mjs'],['tests/dynamics-2.0.test.mjs'],['tests/contact-energy-2.0.test.mjs'],['tests/wheel-coupling-2.0.test.mjs','--sweep'],['tests/contact-time-2.0.test.mjs','--sweep'],['tests/canted-lift-2.0.test.mjs'],['tests/design-2.0.test.mjs'],
 ['tests/physics.test.mjs'],['tests/braking.test.mjs'],['tests/pose-hold.test.mjs'],['tests/record-migration-1.1.test.mjs','1.4'],
 ['tests/coast-1.4.test.mjs'],['tests/route-contact-1.4.test.mjs'],['tests/record-migration-1.1.test.mjs','1.3'],
 ['tests/driving-study-1.3.test.mjs'],['tests/record-migration-1.1.test.mjs','1.2'],
 ['tests/discharge-reserve-1.2.test.mjs'],['tests/route-sectors-1.2.test.mjs'],
 ['tests/record-migration-1.1.test.mjs','1.1'],['tests/render-preparation-1.1.test.mjs'],
 ['tests/record-migration-1.1.test.mjs'],
 ['tests/actuator-supply-1.1.test.mjs'],['tests/landing-energy-1.1.test.mjs'],
 ['tests/record-migration-1.0.test.mjs'],['tests/wind-laboratory.test.mjs'],['tests/flight-programs.test.mjs'],
 ['tests/research-platform-3.14.test.mjs'],['tests/research-value-3.15.test.mjs'],['tests/physics-research-3.8.test.mjs'],
 ['tests/wind-response-3.17.test.mjs'],['tests/city-learning-3.19.test.mjs'],['tests/camera-clearance-3.14.test.mjs'],
 ['tests/local-probe-sun.test.mjs'],['tests/render-performance.test.mjs'],['tests/performance-meter.test.mjs'],
 ['tests/maneuver-envelope-1.0.test.mjs'],['tests/release-readiness-1.0.test.mjs'],['tests/vehicle-shadow-state-3.23.test.mjs'],
 ['tests/energy-boundaries-3.22.test.mjs'],['tests/semantic-input-3.22.test.mjs'],['tests/experiment-energy-3.22.test.mjs'],
 ['tests/practical-light-lifecycle-3.22.test.mjs'],
 ['tests/shadow-motion-3.18.test.mjs'],
 ['tests/energy-3.21.test.mjs'],['tests/semantic-input-3.21.test.mjs'],['tests/handling-controls.test.mjs'],
 ['tests/input-session-3.15.test.mjs'],['tests/control-continuity-3.18.test.mjs'],['tests/control-transition-guards-3.18.test.mjs'],
 ['tests/pilot-input-recovery-3.15.test.mjs'],['scripts/check-control-feedback.mjs'],['tests/experiment-records.test.mjs'],['tests/resource-comparison-3.21.test.mjs'],['tests/resource-failure-3.21.test.mjs'],
 ['tests/resource-route-3.21.test.mjs','economy','dry-day'],['tests/resource-route-3.21.test.mjs','balanced','dry-day'],
 ['tests/resource-route-3.21.test.mjs','boost','dry-day'],['tests/resource-route-3.21.test.mjs','boost','after-rain'],
 ['tests/publication.test.mjs'],['tests/local-launch-3.21.test.mjs']
];
core.push(['tests/experiment-history-1.1.test.mjs']);
core.push(['tests/input-hints-1.0.test.mjs'],['tests/city-learning-ui-3.19.test.mjs'],['tests/city-learning-main-3.19.test.mjs'],['tests/research-boundaries-3.14.test.mjs'],['tests/export-deadline-3.18.test.mjs'],['tests/experiment-restore-3.24.test.mjs'],['tests/resource-history-3.23.test.mjs'],['tests/operation-feedback-3.23.test.mjs'],['tests/browser-input-3.22.test.mjs'],['tests/resource-route-ui-3.21.test.mjs'],['qa/same-page-ui-check.mjs'],['qa/same-page-ui-check.mjs','--graphics-unavailable'],['qa/same-page-ui-check.mjs','--renderer-error']);

// Source filenames record the release that introduced each regression, not
// a claim that the legacy solver was executed. Only browser-native tests need
// separate prerequisites. Dependencies between jobs are kept in order.
const extraCore=[
  'steering-wall-2.0','design-sweep','history-compatibility-3.10','history-compatibility-3.11','history-compatibility-3.13','history-task-3.15',
  'city-flight-handoff-3.15','city-vehicle-entry-3.15','capture-scheduler-3.16','research-workspace-3.16',
  'contact-step-contract-3.16','research-study','research-robustness-3.11','flight-controls-3.7'
];
for(const name of extraCore)core.push(['tests/'+name+'.test.mjs']);
const extras=readdirSync('tests').filter(name=>name.endsWith('.test.mjs'))
  .sort().map(name=>['tests/'+name]).filter(([path])=>!core.some(([file])=>file===path));
const quick=['city-geometry','dry-air','study-trace','design-2.0','dynamics-2.0','harbor-city','vehicle-art-2.0','publication']
  .map(name=>['tests/'+name+'.test.mjs']);
const publish=process.argv.includes('--publish-report');
const mode=publish||process.argv.includes('--all')?'all':process.argv.includes('--quick')?'quick':'release';
const jobs=mode==='quick'?quick:mode==='all'?[...core,...extras]:core;
const domPath=new URL('../tests/dom/node_modules/jsdom/lib/api.js',import.meta.url);
if(!process.env.JSDOM_MODULE_PATH&&existsSync(domPath))process.env.JSDOM_MODULE_PATH=fileURLToPath(domPath);
const domAvailable=!!process.env.JSDOM_MODULE_PATH&&existsSync(process.env.JSDOM_MODULE_PATH);
if(mode!=='quick'&&!domAvailable)throw Error('Install test-only dependencies with npm ci --prefix tests/dom --ignore-scripts --no-audit --no-fund');
const build=verifyBuild();
const dir='.runtime/release-tests';
mkdirSync(dir,{recursive:true});
mkdirSync('qa/fixtures',{recursive:true});
const report={
  schema:'roadster.release-validation.v2',...build,mode,createdAt:new Date().toISOString(),status:'running',
  platform:process.platform,node:process.version,domAvailable,domRun:mode!=='quick',
  sourceHashes:MODEL_SOURCE_HASHES,runner:identity('scripts/validate-release.mjs'),
  scope:'Numerical integration, geometry, input, history, interface and publication contracts. Browser pixels, downloads and timing are measured separately.',
  jobs:[]
};
const sha=b=>createHash('sha256').update(b).digest('hex');
const scripts=new Map(jobs.map(([script])=>[script,identity(script).sha256]));
const start=Date.now();
for(const [i,args] of jobs.entries()){
  const script=args[0],path=dir+'/'+String(i).padStart(2,'0')+'.log';
  const fd=openSync(path,'w'),before=Date.now();
  const options=script.startsWith('qa/')?['--experimental-vm-modules',...args]:args;
  let result;
  try{
    result=spawnSync(process.execPath,options,{stdio:['ignore',fd,fd],windowsHide:true,
      env:{...process.env,REPLAY:'1'},timeout:360000});
  }finally{closeSync(fd);}
  const bytes=readFileSync(path),ok=result.status===0&&!result.error;
  report.jobs.push({script,command:['node',...options].join(' '),status:ok?'passed':'failed',
    durationMs:Date.now()-before,outputSha256:sha(bytes),sourceSha256:scripts.get(script),error:result.error?.message??null});
  console.log((ok?'PASS ':'FAIL ')+args.join(' '));
  if(!ok)console.error(bytes.toString().slice(-4000));
  writeFileSync(dir+'/validation.json',json(report));
}
report.durationMs=Date.now()-start;
const passes=report.jobs.filter(job=>job.status==='passed').length;
report.status=passes===report.jobs.length?'passed':'failed';
try{
  verifyBuild();
  for(const [script,sha256] of scripts)if(identity(script).sha256!==sha256)throw Error('Test changed '+script);
  if(identity(report.runner.path).sha256!==report.runner.sha256)throw Error('Runner changed');
}catch(error){
  report.status='failed';
  report.sourceError=error.message.slice(0,600);
  console.error('Source changed during validation. Rebuild and retest.');
}
writeFileSync(dir+'/validation.json',json(report));
console.log(report.status+' '+passes+'/'+jobs.length+' in '+Math.round(report.durationMs/1000)+' s ('+mode+')');
if(report.status!=='passed')process.exitCode=1;
else if(publish)writeFileSync('dist/release-validation.json',json(report));
