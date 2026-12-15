import {calculateRange} from './range-record.js';

self.onmessage=({data})=>{
  try{
    const {recipes,records,allowRecompute}=data;
    const rows=records||recipes;
    if(!Array.isArray(rows)||rows.length<1||rows.length>2)throw Error('Expected one or two trials');
    const results=rows.map(value=>records?calculateRange(null,value,{allowRecompute:allowRecompute===true}):calculateRange(value));
    self.postMessage({results});
  }catch(error){self.postMessage({error:error.message});}
};
