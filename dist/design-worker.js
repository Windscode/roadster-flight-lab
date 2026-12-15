import {compareDesigns,sweepDesign} from './design-study.js';

self.onmessage=({data:{a,b,conditions,key}})=>{
  try{
    if(key){
      const sweep=sweepDesign(b,key,conditions,(done,total)=>self.postMessage({done,total}));
      self.postMessage({sweep});
    }else self.postMessage({archive:compareDesigns(a,b,conditions)});
  }catch(error){
    self.postMessage({error:error.message});
  }
};
