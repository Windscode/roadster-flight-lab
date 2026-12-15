import {MODEL_BUILD_ID} from './model-build.js';

// A few personal bests only. Experiment data stays with the pilot as
// a standard downloadable record. Never replace an unreadable scorebook.
export function courseLog(kind='tower'){
  const jump=kind==='jump';
  const key=jump?'roadster-jump-times-1':'roadster-tower-times-1';
  const format=jump?/^(dry|wet)$/:/^tower-G\d\d-(out|back)\/(calm|breeze|squall)$/;
  let book={},saved=true;
  const read=()=>{
    const raw=globalThis.localStorage?.getItem(key);
    if(!raw)return {};
    const data=JSON.parse(raw);
    if(!data||data.schema!==1||!data.rows||typeof data.rows!=='object'||Array.isArray(data.rows))throw Error('scorebook');
    if(data.build!==MODEL_BUILD_ID)return {};
    for(const [id,value] of Object.entries(data.rows)){
      if(!format.test(id)||
        !Number.isFinite(value.seconds)||value.seconds<=0||typeof value.precise!=='boolean')throw Error('score');
    }
    return data.rows;
  };
  try{book=read();}catch{saved=false;}
  const id=r=>jump?r.id:r.id+'/'+r.wind;
  const info=r=>({saved,best:book[id(r)]??null,completed:Object.keys(book).filter(k=>jump||k.endsWith('/'+r.wind)).length});
  function submit(r){
    if(r.status!=='completed')return info(r);
    if(saved)try{book=read();}catch{saved=false;}
    const prev=book[id(r)];
    const seconds=Math.min(r.timeS,prev?.seconds??Infinity);
    book[id(r)]={seconds,precise:!!(prev?.precise||r.precise)};
    if(saved)try{
      if(!globalThis.localStorage)throw Error('no storage');
      localStorage.setItem(key,JSON.stringify({schema:1,build:MODEL_BUILD_ID,rows:book}));
    }catch{saved=false;}
    return {...info(r),faster:!prev||prev.seconds>seconds,firstPrecise:r.precise&&!prev?.precise};
  }
  return {info,submit};
}
