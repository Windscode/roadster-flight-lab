// Re-run the experiments behind published figures. Keep the local reports
// writable by npm test and the selected release data in a separate folder.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {root,release,scienceDir,safe,hash,identity,verifyBuild,verifyScience,json} from './publication.mjs';

const jobs=[
  ['tests/dynamics-2.0.test.mjs','dynamics'],
  ['tests/contact-energy-2.0.test.mjs','contact-energy'],
  ['tests/contact-time-2.0.test.mjs','contact-time-sweep','--sweep'],
  ['tests/wheel-coupling-2.0.test.mjs','wheel-coupling-sweep','--sweep'],
  ['tests/wheel-stop-impact-2.0.test.mjs','wheel-impacts-sweep','--sweep'],
  ['tests/aerodynamics-2.0.test.mjs','aerodynamics'],
  ['tests/coast-1.4.test.mjs','coast-study'],
  ['tests/design-2.0.test.mjs','design'],
  ['tests/harbor-city.test.mjs','harbor-city'],
  ['tests/identification.test.mjs','identification identification-summary identification-sweep','--sweep'],
  ['tests/airframe.test.mjs','airframe'],
  ['tests/frame-sensing.test.mjs','frame-sensing','--sweep'],
  ['tests/range-pilot.test.mjs','range-pilot','--sweep'],
  ['tests/long-flight.test.mjs','long-flight'],
  ['scripts/verify-hover.py','hover'],
  ['scripts/verify-allocation.py','allocation'],
  ...['arrivals','air-network','control-delays','jump','range','short-hops','tower-network']
    .map(name=>['scripts/verify-'+name+'.mjs',({jump:'jump-grid',range:'range-matrix'})[name]??name])
];
const source=verifyBuild();
const report={schema:'roadster.experiments.v1',status:'passed',...source,
  collector:identity('scripts/record-science.mjs'),node:process.version,
  scope:'Reproducible calculations for this model. A successful check may include unsuccessful flights. The Python solvers use the same test inputs, with independently computed reference solutions.',jobs:[]};
const artifacts=new Map();
for(const [script,labels,...args] of jobs){
  const driver=identity(script),python=script.endsWith('.py');
  console.log('Running',script,...args);
  const result=spawnSync(python?(process.env.PYTHON||'python'):process.execPath,[script,...args],{
    cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:32*1024*1024,env:{...process.env,OPENBLAS_NUM_THREADS:'1'}
  });
  if(result.error)throw result.error;
  assert.equal(result.status,0,script+'\n'+result.stdout.slice(-1200)+'\n'+result.stderr.slice(-1500));
  const files=[];
  for(const name of labels.split(' ')){
    const local=name==='harbor-city'?'qa/harbor-city-'+release+'.json':'qa/release-'+release+'/'+name+'.json';
    const bytes=python?Buffer.from(json({...source,...JSON.parse(result.stdout)})):readFileSync(safe(local));
    const data=JSON.parse(bytes);
    assert.equal(data.modelBuildId,source.modelBuildId,local);
    if(data.status)assert.ok(['passed','identified'].includes(data.status),local);
    const path=scienceDir+'/'+name+'.json';
    assert.ok(!artifacts.has(path));
    artifacts.set(path,bytes);files.push({path,bytes:bytes.length,sha256:hash(bytes)});
  }
  report.jobs.push({driver,args,files});
}
assert.deepEqual(verifyBuild(),source);
for(const job of report.jobs)assert.deepEqual(job.driver,identity(job.driver.path));
mkdirSync(safe(scienceDir),{recursive:true});
for(const [path,bytes] of artifacts)writeFileSync(safe(path),bytes);
writeFileSync(safe(scienceDir+'/index.json'),json(report));
verifyScience(report,source);
console.log(scienceDir,artifacts.size,'checked experiment files');
