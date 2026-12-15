import {buildTape,exampleRecord} from './review-solver.js';
import {parseExperimentArchive} from './experiment-records.js';

self.onmessage=async({data})=>{
  try{
    if(data.file){
      const records=parseExperimentArchive(await data.file.text());
      self.postMessage({type:'archive',records});
      return;
    }
    const record=data.example?exampleRecord(data.example):data.record;
    const progress=value=>self.postMessage({type:'progress',value});
    const tape=buildTape(record,{progress,recompute:data.recompute});
    const buffers=[...Object.values(tape.c),tape.breaks,tape.normals,tape.traffic?.track,tape.traffic?.parts,tape.seals]
      .filter(Boolean).map(a=>a.buffer);
    self.postMessage({type:'result',tape,example:data.example?record:null},buffers);
  }catch(error){self.postMessage({type:'error',message:error.message});}
};
