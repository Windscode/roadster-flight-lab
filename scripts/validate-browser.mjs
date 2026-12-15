import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,openSync,closeSync,statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {verifyBuild,identity,hash,json} from './publication.mjs';
import {cases,verifySession} from './browser-plan.mjs';

const build=verifyBuild();
const base=new URL(process.env.HOST_URL||'http://127.0.0.1:8210/');
const results=resolve(process.env.RFL_QA_ROOT||'.runtime/browser-acceptance');
const channel=process.env.BROWSER_CHANNEL||'msedge';
const args=process.argv.slice(2);
const resume=args.includes('--resume'),inspect=args.includes('--inspect');
const only=args.filter(a=>!a.startsWith('--'));
const active=cases.filter(c=>!only.length||only.some(n=>c.names.includes(n)||n+'.mjs'===c.driver));
assert.ok(only.every(n=>active.some(c=>c.names.includes(n)||n+'.mjs'===c.driver)),'Unknown browser case');
assert.ok(args.every(a=>!a.startsWith('--')||['--resume','--inspect'].includes(a)),'Unknown option');
mkdirSync(results,{recursive:true});
const status={...build,channel,startedAt:new Date().toISOString(),results:[],status:'running'};
const persist=()=>writeFileSync(join(results,'matrix.json'),json(status));
const manifest=identity('scripts/browser-plan.mjs').sha256;
const test=name=>identity('tests/browser/'+name).sha256;
const inputs=new Map(['session.mjs',...active.map(c=>c.driver)].map(f=>[f,test(f)]));
async function verifyHost(){
  for(const name of ['model-build.js','asset-manifest.json']){
    // Browser drivers run synchronously for minutes. Do not leave a pooled
    // socket idle across spawnSync and try to reuse it after the host closed it.
    const res=await fetch(new URL(name,base),{
      signal:AbortSignal.timeout(30000),cache:'no-store',headers:{connection:'close'}
    });
    assert.ok(res.ok,'Start npm run serve and check HOST_URL');
    assert.equal(hash(Buffer.from(await res.arrayBuffer())),identity('dist/'+name).sha256,'Stale hosted '+name);
  }
}
function check({names,driver},started=0){
  for(const name of names){
    const file=join(results,name,'report.json');
    const actual=JSON.parse(readFileSync(file,'utf8'));
    verifySession(actual,name,{build,channel,sha:file=>inputs.get(file),started,base:base.href});
    for(const item of actual.evidence){
      const f=statSync(join(results,name,item));
      assert.ok(f.isFile()&&f.size>0,'Missing '+item);
    }
  }
}
if(!inspect)await verifyHost();
for(const [i,c] of active.entries()){
  const name=c.names[0],start=Date.now();
  const entry={name,driver:c.driver,sessions:c.names,status:'running'};
  status.results.push(entry);persist();
  const message='['+(i+1)+'/'+active.length+'] '+name;
  try{
    if(resume||inspect){
      try{check(c);entry.status='passed';entry.cached=true;console.log(message+' verified');continue;}
      catch(error){if(inspect)throw error;}
    }
    console.log(message+' running');
    const log=join(results,name+'.log'),fd=openSync(log,'w');
    let r;
    try{
      r=spawnSync(process.execPath,['tests/browser/'+c.driver],{
        windowsHide:true,timeout:600000,stdio:['ignore',fd,fd],
        env:{...process.env,RFL_QA_ROOT:results,ARCHIVE_OUTPUT:join(results,'landing-archive'),...c.env}
      });
    }finally{closeSync(fd);}
    if(r.error)throw r.error;
    if(r.status!==0)throw Error(readFileSync(log,'utf8').slice(-1400));
    check(c,start);entry.status='passed';
    console.log(message+' passed '+Math.round((Date.now()-start)/1000)+' s');
  }catch(error){
    entry.status='failed';entry.error=error.message;
    console.error(message+' failed',error.message);
  }finally{
    entry.durationMs=Date.now()-start;persist();
  }
}
if(!inspect)await verifyHost();
assert.deepEqual(verifyBuild(),build);
assert.equal(identity('scripts/browser-plan.mjs').sha256,manifest);
for(const [file,sha] of inputs)assert.equal(test(file),sha,'Changed driver '+file);
const failed=status.results.filter(c=>c.status!=='passed').map(c=>c.name);
status.status=failed.length?'failed':'passed';
status.finishedAt=new Date().toISOString();persist();
console.log(status.status,active.length+' drivers / '+active.flatMap(c=>c.names).length+' sessions',failed);
if(failed.length)process.exitCode=1;
