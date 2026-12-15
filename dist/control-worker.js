import {runControlPair} from './control-pair.js';

// Created on demand. Termination cancels both runs, with no side effects
// on the live world, editor or archive.
self.onmessage=async({data})=>{
  self.onmessage=null;
  try{
    const result=await runControlPair(data,{onProgress:progress=>self.postMessage({progress})});
    self.postMessage({result});
  }catch(error){
    self.postMessage({error:error.message});
  }finally{self.close();}
};
