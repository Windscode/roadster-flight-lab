// Publish the measured checks and a small, explicit set of photographs.
// Large authoring files and redundant viewport permutations remain local.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {expected,verifySession} from './browser-plan.mjs';
import {root,browserDir,hash,safe,json,verifyBuild,verifyReport,verifyBrowser,verifyDrive,identity,files} from './publication.mjs';

const gallery={
  menu:'zh-fresh-1440 en-fresh-1440',
  streets:'dusk waterfront cockpit night-rain deck-air garden',
  'rear-view':'night',
  traffic:'commute',
  livery:'tide foil',
  clearance:'rocker-clearance',
  airframe:'assembly inertia-diagram',
  'frame-sensing':'delayed-feedback',
  range:'preflight strut evening body-strike',
  'range-touch':'ready',
  'range-grid':'envelope',
  control:'response',
  review:'touch',
  'review-city':'delta tripod',
  manual:'braking',
  jump:'dry-gate wet-descent aligned',
  'jump-touch':'wet-gate',
  tower:'crossing',
  'air-transit':'roof',
  'road-pilot':'corner',
  'short-hop':'landed',
  'route-dry-day':'turn',
  photo:'studio'
};
const selected=new Set(Object.entries(gallery).flatMap(([name,labels])=>labels.split(' ').map(label=>name+'/'+label+'.jpg')));
selected.add('photo/garden.png');
const results=resolve(root,process.env.RFL_QA_ROOT||'.runtime/browser-acceptance');
const longDrive=resolve(root,process.env.HARBOR_OUTPUT||'.runtime/harbor-drive');
const build=verifyBuild(),matrix=JSON.parse(readFileSync(join(results,'matrix.json'),'utf8'));
verifyReport(matrix,build,'Browser matrix');
assert.deepEqual(matrix.results.flatMap(t=>t.sessions),[...expected.keys()],'Run the whole browser plan with --resume');
const {channel}=matrix;
const sha=file=>identity('tests/browser/'+file).sha256;
const sessions=[],artifacts=new Map();
function stage(path,source){
  const bytes=readFileSync(source);
  path=browserDir+'/'+path;
  assert.ok(bytes.length&&!artifacts.has(path));
  artifacts.set(path,{source,identity:{path,bytes:bytes.length,sha256:hash(bytes)}});
}
for(const name of expected.keys()){
  const dir=join(results,name),report=JSON.parse(readFileSync(join(dir,'report.json'),'utf8'));
  verifySession(report,name,{build,channel,sha});
  const retained=[];
  for(const file of report.evidence){
    const path=name+'/'+file;
    const full=join(dir,file),stat=statSync(full);
    assert.ok(stat.isFile()&&stat.size>0);
    if(selected.delete(path)||file.endsWith('.json.gz')){
      stage(path,full);
      retained.push(file);
    }
  }
  sessions.push({...report,evidence:retained});
}
assert.deepEqual([...selected],[],'Gallery capture missing');
const drive=join(longDrive,'harbor-drive.json');
verifyDrive(JSON.parse(readFileSync(drive,'utf8')));
stage('harbor-drive.json',drive);
const acceptance={
  schema:'roadster.browser.v1',status:'passed',...build,channel,
  plan:identity('scripts/browser-plan.mjs'),collector:identity('scripts/record-browser.mjs'),
  scope:'Production browser checks. Screenshots selected for inspection. Compressed records and timing traces are in the named session directories. Full local outputs can be regenerated with npm run test:browser.',
  sessions,files:[...artifacts.keys()].sort().map(path=>artifacts.get(path).identity)
};
verifyBrowser(acceptance,build);
const output=browserDir+'/acceptance.json';
mkdirSync(safe(browserDir),{recursive:true});
const extra=files(browserDir).filter(p=>p!==output&&!artifacts.has(p));
assert.deepEqual(extra,[],'Archive previous unreferenced evidence first');
for(const [path,item] of artifacts){
  const dest=safe(path);
  mkdirSync(dirname(dest),{recursive:true});
  writeFileSync(dest,readFileSync(item.source));
  assert.deepEqual(identity(path),item.identity);
}
writeFileSync(safe(output),json(acceptance));
console.log(output,sessions.length,'sessions,',artifacts.size,'files,',
  acceptance.files.reduce((v,f)=>v+f.bytes,0),'bytes');
