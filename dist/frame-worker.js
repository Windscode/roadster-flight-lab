import {recomputeFrame,runTrial} from './frame-protocol.js';

self.onmessage=({data})=>{
  try{
    const output=data.check?recomputeFrame(data.check):{result:runTrial(data.recipe)};
    self.postMessage(output);
  }catch(error){self.postMessage({error:error.message});}
};
