// Read a historical blob without managed-runner pipe handles. This still
// fails on an execution error or nonzero status; callers retain byte hashes.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,openSync,closeSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,basename,posix,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export function readGitObject(object){
  const directory=mkdtempSync(join(tmpdir(),'roadster-git-object-'));
  const stdout=join(directory,'stdout'),stderr=join(directory,'stderr');let outFd,errFd;
  try{
    outFd=openSync(stdout,'w');errFd=openSync(stderr,'w');
    const result=spawnSync('git',['show',object],{stdio:['ignore',outFd,errFd]});
    const bytes=readFileSync(stdout),errorText=readFileSync(stderr,'utf8');
    if(result.error||result.status!==0)throw new Error('Cannot read historical git object '+object+': '+errorText,{cause:result.error});
    return bytes;
  }finally{
    if(outFd!==undefined)closeSync(outFd);if(errFd!==undefined)closeSync(errFd);
    if(dirname(resolve(directory))===resolve(tmpdir())&&basename(directory).startsWith('roadster-git-object-'))rmSync(directory,{recursive:true,force:true});
  }
}

// Snapshot the whole historical solver dependency graph. Loading even one
// physical component from the current tree can silently change the baseline.
export function historicalModules(revision,entries){
  if(!/^[a-f0-9]{40}$/.test(revision))throw Error('Expected full historical commit hash');
  const base=resolve('.runtime');
  mkdirSync(base,{recursive:true});
  const folder=mkdtempSync(join(base,'baseline-'+revision.slice(0,8)+'-'));
  const found=new Map();
  function visit(name){
    if(found.has(name))return found.get(name);
    if(!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.js$/.test(name))throw Error('Unsupported historical module '+name);
    const data=readGitObject(revision+':dist/'+name),path=join(folder,name);
    found.set(name,pathToFileURL(path).href);
    mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data);
    for(const [,dep] of data.toString().matchAll(/(?:\bfrom\s*|\bimport\s*)['"](\.\.?\/[^'"]+)['"]/g)){
      visit(posix.join(posix.dirname(name),dep));
    }
    return found.get(name);
  }
  try{
    writeFileSync(join(folder,'package.json'),'{"type":"module"}');
    for(const entry of entries)visit(entry);
    return found;
  }finally{process.once('exit',()=>{
    if(dirname(resolve(folder))===base&&basename(folder).startsWith('baseline-'))rmSync(folder,{force:true,recursive:true});
  });}
}
