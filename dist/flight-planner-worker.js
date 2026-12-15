import {approachBatch} from './flight-planner.js';

self.onmessage=({data})=>{
  try{
    const batch=approachBatch(data.design,data.settings,data.mode,
      (done,total)=>self.postMessage({done,total}));
    self.postMessage({batch});
  }catch(err){self.postMessage({error:err.message});}
};
