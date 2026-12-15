import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {root, safe, verifyBuild, verifyReport, identity, hash} from '../scripts/publication.mjs';

const build=verifyBuild();
for(const path of ['/outside','../escape','x/../../outside','C:/file','x/.git/config','a\\b','tests/node_modules/x.js','x//z']){
  assert.throws(()=>safe(path));
}
assert.equal(safe('dist/index.html'),resolve(root,'dist/index.html'));
const entry=identity('dist/index.html');
assert.equal(entry.sha256,hash(readFileSync(safe(entry.path))));
const valid={...build,status:'passed'};
verifyReport(valid,build,'Fixture');
for(const key of ['status','modelVersion','modelBuildId','assetManifestSha256']){
  assert.throws(()=>verifyReport({...valid,[key]:'wrong'},build,'Fixture'));
}
console.log('PASS runtime inventory, path containment and evidence identity');

import {expected,verifySession} from '../scripts/browser-plan.mjs';
import {verifyBrowser} from '../scripts/publication.mjs';
const sha=file=>identity('tests/browser/'+file).sha256;
const channel='msedge';
const sessionFixture=(name,driver)=>({
  name,driver,channel,...build,status:'passed',driverSha256:sha(driver),supportSha256:sha('session.mjs'),
  evidence:[],errors:[],startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T00:02:00Z',
  checks:[...'ABBA'].map(key=>({key,renderer:'fixture'}))
});
const sessions=Array.from(expected,([n,d])=>sessionFixture(n,d));
const plan={...valid,channel,schema:'roadster.browser.v1',plan:identity('scripts/browser-plan.mjs'),
  collector:identity('scripts/record-browser.mjs'),sessions,files:[]};
verifyBrowser(plan,build);
assert.throws(()=>verifyBrowser({...plan,sessions:sessions.slice(1)},build));
const compare=sessions.find(t=>t.name==='compare');
for(const patch of [{supportSha256:'changed'},{driverSha256:'changed'},{name:'tampered'},{checks:compare.checks.slice(0,2)},
  {channel:'wrong'},{evidence:['..']},{errors:['page failure']},{driver:'other.mjs'}]){
  assert.throws(()=>verifySession({...compare,...patch},'compare',{build,sha,channel}));
}
console.log('PASS browser plan rejects missing sessions, stale scripts, unsafe files and incomplete A/B runs');
