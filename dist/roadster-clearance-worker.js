import {scanMotion} from './roadster-clearance.js';

// One worker per requested scan. Cancelling the job never changes the car.
self.onmessage=({data})=>{
  try{
    const run=scanMotion(data);
    let result;
    do{
      result=run.next();
      self.postMessage(result);
    }while(!result.done);
  }catch(error){
    self.postMessage({error:error.message});
  }
};
