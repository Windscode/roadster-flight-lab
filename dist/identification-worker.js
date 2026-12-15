import {runIdentification,reproduceIdentification} from './identification.js';

self.onmessage=({data})=>{
  try{
    const report=data.archive?reproduceIdentification(data.archive):runIdentification(data.config);
    self.postMessage({report});
  }catch(error){
    self.postMessage({error:error.message});
  }
};
