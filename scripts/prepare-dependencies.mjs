// Launch checks never write into a source tree. A development checkout owns
// its files. The historical recovery plan only governs the original release.
import {fileURLToPath} from 'node:url';
import {resolve,relative,isAbsolute} from 'node:path';
import {readFileSync,existsSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import * as build from '../dist/model-build.js';

export function prepareDependencies({root=fileURLToPath(new URL('../',import.meta.url)),purpose='runtime'}={}){
  const legacy=resolve(root,'publication/recovery-plan.json');
  const original=existsSync(legacy)?JSON.parse(readFileSync(legacy,'utf8')):null;
  const development=MODEL_VERSION!==original?.source?.modelVersion;
  const manifestPath=resolve(root,'dist/asset-manifest.json');
  let runtime;
  if(development&&build.MODEL_SOURCE_HASHES){
    const assets=JSON.parse(readFileSync(manifestPath,'utf8'));
    if(assets.schema!=='roadster.assets.v1'||!assets.items?.length)throw Error('Invalid asset inventory. Run npm run model:build.');
    runtime=[...Object.keys(build.MODEL_SOURCE_HASHES).map(name=>({path:'dist/'+name})),...assets.items];
  }else{
    if(original?.schema!=='roadster.recovered-publication'||original.version!==1)throw Error('Unsupported recovery manifest');
    runtime=original.runtime;
  }
  let assets=0;
  const modifiedAssets=[];
  for(const entry of runtime){
    if(typeof entry.path!=='string'||!entry.path.startsWith('dist/')||entry.path.includes('\\')||
       entry.path.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('Unsafe dependency path');
    const path=resolve(root,entry.path),local=relative(resolve(root,'dist'),path);
    if(local.startsWith('..')||isAbsolute(local))throw Error('Unsafe dependency path');
    const stat=lstatSync(path,{throwIfNoEntry:false});
    if(!stat?.isFile()||stat.isSymbolicLink())throw Error('Missing runtime dependency: '+entry.path);
    if(!entry.path.startsWith('dist/assets/'))continue;
    const data=readFileSync(path);
    const current={path:entry.path,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
    if(current.bytes!==entry.bytes||current.sha256!==entry.sha256){
      if(!development)throw Error('Recovered asset changed: '+entry.path);
      modifiedAssets.push(current);
    }
    assets++;
  }
  return {scope:development?'development-runtime-files':'existing-runtime-files',purpose,
    restoration:{restored:0},verification:{runtimeFiles:runtime.length,assetsChecked:assets,
    originalAssetsMatched:assets-modifiedAssets.length,modifiedAssets},historicalArchiveVerified:false};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  console.log(JSON.stringify(prepareDependencies({purpose:process.argv[2]||'test'})));
}
