import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync, lstatSync, copyFileSync, mkdirSync} from 'node:fs';
import {resolve, dirname, relative, isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {expected,verifySession} from './browser-plan.mjs';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {MODEL_BUILD_ID, MODEL_SOURCE_HASHES} from '../dist/model-build.js';

export const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
export const release = MODEL_VERSION.split('.').slice(0,2).join('.');
export const browserDir = 'qa/browser-' + release;
export const scienceDir = 'qa/science-' + release;
export const hash = value => createHash('sha256').update(value).digest('hex');
export const json = object => JSON.stringify(object,null,2)+'\n';
export function safe(name, base=root) {
  assert.ok(typeof name==='string' && name.length && !/[\\:\0]/.test(name)
    && !name.split('/').some(x=>!x||x.startsWith('.')||x==='node_modules'),'Unsafe publication path '+name);
  const full=resolve(base,name), part=relative(base,full);
  assert.ok(!part.startsWith('..')&&!isAbsolute(part),'Outside root');
  return full;
}
export function files(folder) {
  return readdirSync(safe(folder),{withFileTypes:true}).flatMap(entry=>{
    if(entry.name==='node_modules') return [];
    const path=folder+'/'+entry.name;
    safe(path);
    assert.ok(!entry.isSymbolicLink(),'Symlink in publication '+path);
    return entry.isDirectory()?files(path):[path];
  }).sort();
}
export function identity(path) {
  const file=safe(path);
  assert.ok(lstatSync(file).isFile(),'Expected regular file '+path);
  const bytes=readFileSync(file);
  return {path,bytes:bytes.length,sha256:hash(bytes)};
}
export const readJSON=path=>JSON.parse(readFileSync(safe(path),'utf8'));
export function verifyBuild() {
  const paths=files('dist'), digest={};
  assert.equal(readJSON('package.json').version,MODEL_VERSION,'npm and solver versions disagree');
  assert.ok(!paths.includes('dist/deployment.json'),'Only Pages can assign a deployment identity');
  for(const path of paths) {
    if(path!=='dist/model-build.js'&&/\.(js|css|html)$/.test(path)) digest[path.slice(5)]=identity(path).sha256;
  }
  const changed=Array.from(new Set([...Object.keys(digest),...Object.keys(MODEL_SOURCE_HASHES)])).filter(name=>digest[name]!==MODEL_SOURCE_HASHES[name]);
  assert.deepEqual(changed,[],'Stale source inventory. Run npm run model:build');
  assert.equal(hash(JSON.stringify(digest)),MODEL_BUILD_ID,'Aggregate source hash');
  const inventory=readJSON('dist/asset-manifest.json');
  assert.equal(inventory.schema,'roadster.assets.v1');
  assert.deepEqual(inventory.items,files('dist/assets').map(identity),'Asset bytes changed. Rebuild and review the inventory');
  return {modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,assetManifestSha256:identity('dist/asset-manifest.json').sha256};
}
export function verifyReport(report, expected, label) {
  assert.equal(report.status,'passed',label+' failed or incomplete');
  for(const [key,value] of Object.entries(expected)) assert.equal(report[key],value,label+' stale '+key);
}
export function verifyBrowser(acceptance,source){
  verifyReport(acceptance,source,'Browser acceptance');
  assert.equal(acceptance.schema,'roadster.browser.v1');
  assert.deepEqual(acceptance.plan,identity('scripts/browser-plan.mjs'));
  assert.deepEqual(acceptance.collector,identity('scripts/record-browser.mjs'));
  assert.deepEqual(acceptance.sessions.map(row=>row.name),[...expected.keys()],'Incomplete sessions');
  const paths=new Set(acceptance.files.map(row=>row.path));
  assert.equal(paths.size,acceptance.files.length,'Repeated artifact');
  const sha=file=>identity('tests/browser/'+file).sha256;
  for(const row of acceptance.sessions){
    verifySession(row,row.name,{build:source,channel:acceptance.channel,sha});
    for(const file of row.evidence)assert.ok(paths.has(browserDir+'/'+row.name+'/'+file),'Missing evidence '+file);
  }
}
export function verifyDrive(drive){
  assert.equal(drive.status,'passed','Incomplete long drive');
  assert.ok(drive.complete && !drive.changed && drive.noFaults && drive.errors.length===0);
  assert.ok(drive.steady?.elapsedMs>=150000,'Incomplete capture window');
  assert.equal(drive.driverSha256,identity('tests/browser/harbor-drive.mjs').sha256);
  assert.equal(drive.runtime.modelBuildId,MODEL_BUILD_ID,'Stale long drive');
  assert.equal(drive.runtime.modelVersion,MODEL_VERSION);
}
export function verifyScience(manifest,source){
  verifyReport(manifest,source,'Numerical experiments');
  assert.equal(manifest.schema,'roadster.experiments.v1');
  assert.deepEqual(manifest.collector,identity('scripts/record-science.mjs'));
  const outputs=[scienceDir+'/index.json'];
  const names=new Set();
  for(const job of manifest.jobs){
    assert.deepEqual(job.driver,identity(job.driver.path));
    for(const output of job.files){
      assert.ok(output.path.startsWith(scienceDir+'/'));
      const data=readJSON(output.path);
      assert.equal(data.modelBuildId,source.modelBuildId,'Experiment build changed '+output.path);
      assert.deepEqual(output,identity(output.path));
      outputs.push(output.path);
      names.add(output.path.slice(scienceDir.length+1));
    }
  }
  for(const name of ['dynamics','wheel-coupling-sweep','allocation','hover','range-matrix','arrivals','harbor-city','jump-grid','identification']){
    assert.ok(names.has(name+'.json'),'Missing experiment '+name);
  }
  assert.deepEqual(outputs.sort(),files(scienceDir),'Unreviewed experiment data');
  return outputs;
}
export function readPlan() {
  const source=verifyBuild(), suite=readJSON('dist/release-validation.json');
  verifyReport(suite,source,'Numerical and integration checks');
  assert.equal(suite.mode,'all');
  assert.deepEqual(suite.runner,identity('scripts/validate-release.mjs'));
  assert.equal(suite.domRun,true);
  assert.equal(suite.domAvailable,true,'A DOM run is required');
  assert.ok(suite.jobs.length>0 && suite.jobs.every(job=>job.status==='passed'));
  for(const job of suite.jobs) assert.equal(identity(job.script).sha256,job.sourceSha256,'Changed check '+job.script);
  const acceptance=readJSON(browserDir+'/acceptance.json');
  verifyBrowser(acceptance,source);
  verifyDrive(readJSON(browserDir+'/harbor-drive.json'));
  const evidence=acceptance.files.map(item=>{
    assert.ok(item.path.startsWith(browserDir+'/'),'Foreign browser evidence');
    assert.deepEqual(identity(item.path),item,'Browser artifact changed');
    return item.path;
  });
  assert.ok(evidence.includes(browserDir+'/harbor-drive.json'),'Missing long drive');
  evidence.push(browserDir+'/acceptance.json');
  assert.deepEqual(evidence.sort(),files(browserDir),'Unreviewed browser artifact');
  const science=verifyScience(readJSON(scienceDir+'/index.json'),source);
  const docs=files('docs').filter(name=>name.endsWith('.md'));
  assert.ok(docs.includes('docs/release-'+release+'.md'),'Missing release notes');
  const plan={schema:'roadster.publication',version:2,source,
    runtime:files('dist').map(identity),
    onlineEvidence:[...docs,...evidence,...science].sort().map(identity),
    history:'https://github.com/Windscode/roadster-flight-lab/tree/v1.4.0'};
  return {plan,verification:{status:'passed',runtimeFiles:plan.runtime.length,onlineEvidence:plan.onlineEvidence.length,...source}};
}
export function copyTo(output, entry, target=entry.path) {
  const dest=safe(target,output);
  mkdirSync(dirname(dest),{recursive:true});
  copyFileSync(safe(entry.path),dest);
  assert.equal(hash(readFileSync(dest)),entry.sha256,'Copy changed '+target);
}
