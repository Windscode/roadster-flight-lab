// Verify a deployed build against the checked-out sources, independently of
// the local Pages staging directory. Use HOST_URL for a local Pages preview.
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {hash,json,readPlan,root} from './publication.mjs';

const site=new URL(process.env.HOST_URL||'https://windscode.github.io/roadster-flight-lab/');
if(!site.pathname.endsWith('/'))site.pathname+='/';
const git=ref=>execFileSync('git',['rev-parse',ref],{encoding:'utf8',cwd:root}).trim();
const commit=git('HEAD'),tree=git('HEAD^{tree}'),{plan}=readPlan();
const digest=bytes=>({sha256:hash(bytes),bytes:bytes.length});
const records=[],failures=[];

async function get(name,expected){
  for(let attempt=0;attempt<3;attempt++){
    try{
      const url=new URL(name,site);
      if(attempt>0)url.searchParams.set('revision',commit.slice(0,12));
      const response=await fetch(url,{signal:AbortSignal.timeout(45000),cache:'no-store'});
      if(!response.ok)throw Error(name+' HTTP '+response.status);
      const bytes=Buffer.from(await response.arrayBuffer());
      const actual=digest(bytes);
      if(expected)assert.equal(actual.sha256,expected.sha256,'Bytes differ for '+name);
      records.push({name,...actual,attempt:attempt+1});
      return bytes;
    }catch(error){
      if(attempt===2)throw error;
    }
  }
}
const metadata=JSON.parse(await get('deployment.json'));
assert.equal(metadata.sourceCommit,commit);
assert.equal(metadata.sourceTree,tree);
assert.equal(metadata.publicationCommit,commit);
assert.equal(metadata.publicationTree,tree);
for(const [key,value] of Object.entries(plan.source))assert.equal(metadata[key],value,key);
const manifest=JSON.parse(await get('evidence-manifest.json',metadata.evidenceManifest));
assert.equal(manifest.publicationCommit,commit);
assert.equal(manifest.publicationTree,tree);
assert.deepEqual(manifest.currentBuild,plan.source);
assert.deepEqual(manifest.runtime,plan.runtime.map(e=>({...e,sitePath:e.path.slice(5)})));
assert.deepEqual(manifest.files,plan.onlineEvidence);
await get('availability.json',digest(Buffer.from(json(plan))));
const page=(await get('availability.html')).toString();
assert.ok(page.includes(commit)&&page.includes(plan.source.modelBuildId));
const checks=JSON.parse(await get('publication-check.json'));
assert.equal(checks.publication.planSha256,hash(json(plan)));
assert.equal(checks.integration.status,'passed');
const index=plan.runtime.find(e=>e.path==='dist/index.html');
await get('',index);
const queue=[...manifest.runtime,...manifest.files];
async function verify(){
  while(queue.length){
    const next=queue.shift(),name=next.sitePath??next.path;
    try{await get(name,next);}catch(error){failures.push({name,error:error.message});}
  }
}
await Promise.all(Array.from({length:4},verify));
const status=failures.length?'failed':'passed';
const summary={status,site:site.href,commit,tree,...plan.source,
  runtime:manifest.runtime.length,evidence:manifest.files.length,checked:records.length,
  retries:records.filter(r=>r.attempt>1).length,failures};
mkdirSync('.runtime',{recursive:true});
writeFileSync('.runtime/live-check.json',json({...summary,records:records.sort((a,b)=>a.name.localeCompare(b.name))}));
console.log(json(summary));
assert.equal(failures.length,0,'See .runtime/live-check.json');
