import {studyRoute} from './air-study.js';
self.onmessage=event=>{
  try{
    const result=studyRoute(event.data,{onProgress:progress=>self.postMessage({progress})});
    self.postMessage({result});
  }catch(error){self.postMessage({error:error.message});}
};