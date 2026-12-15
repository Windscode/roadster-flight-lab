import {readFileSync,existsSync,mkdirSync,writeFileSync,openSync,closeSync} from 'node:fs';
import {resolve,posix} from 'node:path';
import {spawnSync} from 'node:child_process';
import {root,readPlan,copyTo,hash} from './publication.mjs';
import assert from 'node:assert/strict';
const {plan,verification}=readPlan(),out=resolve(root,'.pages-site');
assert(!existsSync(out),'Use a fresh output directory; existing output is preserved');
const check=JSON.parse(readFileSync(resolve(root,'.runtime/publication-check.json'),'utf8'));
assert.equal(check.integration.status,'passed');assert.equal(check.modelBuildId,plan.source.modelBuildId);
assert.equal(check.publication.planSha256,hash(JSON.stringify(plan,null,2)+'\n'),'Release files changed after static validation');
// Use file descriptors rather than captured pipes (Windows process wrapper),
// and enumerate the committed tree once instead of spawning Git per file.
mkdirSync(resolve(root,'.runtime'),{recursive:true});
const git=args=>{const path=resolve(root,'.runtime/git-output.txt'),fd=openSync(path,'w');try{const p=spawnSync('git',args,{cwd:root,stdio:['ignore',fd,'inherit']});if(p.error)throw p.error;assert.equal(p.status,0,'Git inspection failed');}finally{closeSync(fd);}return readFileSync(path,'utf8').trim();};
const commit=git(['rev-parse','HEAD']),tree=git(['rev-parse','HEAD^{tree}']);
const entries=new Map(git(['ls-tree','-r','-t','-z',commit]).split('\0').filter(Boolean).map(row=>{
  const tab=row.indexOf('\t'),[,type,id]=row.slice(0,tab).split(' ');
  return [row.slice(tab+1),{type,id}];
}));
import {createHash} from 'node:crypto';
function committedBytes(path){
  const b=readFileSync(resolve(root,path));
  const id=createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex');
  assert.equal(entries.get(path)?.id,id,'Not committed: '+path);
  return b;
}
for(const e of [...plan.runtime,...plan.onlineEvidence])committedBytes(e.path);
// Markdown links are case-sensitive on GitHub even on Windows checkouts.
const documents=['AGENTS.md','README.md','README.en.md','THIRD-PARTY-NOTICES.md','dist/CREDITS.md',
  ...plan.onlineEvidence.map(x=>x.path).filter(p=>p.endsWith('.md'))];
for(const path of documents){
  const markdown=committedBytes(path).toString('utf8');
  for(const [,href] of markdown.matchAll(/\]\(([^()\s]+)\)/g)){
    const local=href.split(/[?#]/)[0];
    if(!local||/^[a-z]+:/i.test(local))continue;
    const target=posix.join(posix.dirname(path),decodeURIComponent(local));
    const match=entries.get(target.replace(/\/$/,''));
    assert.ok(match&&(!target.endsWith('/')||match.type==='tree'),
      'Missing document target '+target+' from '+path);
  }
}
mkdirSync(out);
for(const entry of plan.runtime)copyTo(out,entry,entry.path.slice(5));
for(const entry of plan.onlineEvidence)copyTo(out,entry);
const put=(file,value)=>writeFileSync(resolve(out,file),typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');
const release=plan.source.modelVersion.split('.').slice(0,2).join('.');
const manifest={
  schema:'roadster.release-evidence',version:2,publicationCommit:commit,publicationTree:tree,currentBuild:plan.source,
  runtime:plan.runtime.map(e=>({...e,sitePath:e.path.slice(5)})),files:plan.onlineEvidence,
  fileCount:plan.onlineEvidence.length,bytes:plan.onlineEvidence.reduce((total,e)=>total+e.bytes,0)
};
put('availability.json',plan);
const project='https://github.com/Windscode/roadster-flight-lab';
const docs=project+'/blob/'+commit+'/docs/';
put('availability.html',`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Roadster ${release} · 构建与验收</title>
<style>
*{box-sizing:border-box}
body{background:#0d151e;color:#e8edf6;max-width:51rem;margin:9vh auto;padding:1.5rem;font:16px/1.65 system-ui}
a{color:#88e5d7;text-underline-offset:4px}header{color:#ff905b;letter-spacing:.15em;font-size:.75rem}
code{font-size:.85rem;color:#d3e1ea;overflow-wrap:anywhere}h1{margin:.3em 0 .9em;line-height:1.24}
h2{font-size:1.07rem;margin:1.6em 0 .5em}dd{margin:0}dt,small{font-size:.83rem;color:#a9bdcd}
li{margin:.55rem 0}ul{padding-left:1.3rem}section{padding:1rem 1.25rem;margin-top:1.5rem;border:1px solid #334251;background:#121e2a}
dl{margin:0}dt+dd+dt{margin-top:.8rem}img{width:100%;display:block;margin:1.8em 0}
</style>
<header>ROADSTER　/　FLIGHT LAB</header>
<h1>${plan.source.modelVersion}　构建与验收</h1>
<p><a href="index.html">进入试验场</a>　<a href="${docs}release-${release}.md">版本说明</a>　<a href="${docs}validation.md">复现步骤</a>　<a href="${project}/blob/${commit}/README.en.md" lang="en">English</a></p>
<section><dl>
<dt>发布提交 · Git commit</dt><dd><a href="${project}/commit/${commit}"><code>${commit}</code></a></dd>
<dt>运行时代码 · Runtime SHA-256</dt><dd><code>${plan.source.modelBuildId}</code></dd>
<dt>素材清单 · Asset manifest SHA-256</dt><dd><code>${plan.source.assetManifestSha256}</code></dd>
</dl></section>
<h2>可复查的结果 · Evidence</h2>
<ul><li><a href="release-validation.json">数值与集成检查</a></li>
<li><a href="qa/science-${release}/index.json">独立实验与工况数据</a></li>
<li><a href="qa/browser-${release}/acceptance.json">浏览器操作与实验记录</a></li>
<li><a href="qa/browser-${release}/harbor-drive.json">持续驾驶与帧时间</a></li>
<li><a href="evidence-manifest.json">部署清单与文件哈希</a></li>
<li><a href="${plan.history}">1.4.0 与较早的存档</a></li></ul>
<a href="./?view=photo&amp;district=garden&amp;weather=dusk&amp;shot=tail"><img loading="lazy" width="1600" style="aspect-ratio:16/9" alt="Vesper · Roadster 02" src="qa/browser-${release}/photo/garden.png"></a></html>`);
put('evidence-manifest.json',manifest);
put('publication-check.json',check);
put('deployment.json',{application:'roadster-flight-lab',...plan.source,sourceCommit:commit,sourceTree:tree,
  publicationCommit:commit,publicationTree:tree,evidenceManifest:{path:'evidence-manifest.json',sha256:hash(JSON.stringify(manifest,null,2)+'\n')},
  availability:{path:'availability.json',page:'availability.html'}});
console.log(JSON.stringify({status:'ready',commit,tree,...verification}));
