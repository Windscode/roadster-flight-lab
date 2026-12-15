// Each experiment is an independent entry. Prune in the same write
// transaction, so a tab cannot erase another tab's concurrently added trial.
function database(name){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open(name,1);
    let pending=true;
    const timer=setTimeout(()=>{pending=false;reject(Error('Storage timeout'));},5000);
    open.onupgradeneeded=()=>{
      open.result.createObjectStore('trials',{autoIncrement:true});
    };
    open.onsuccess=()=>{
      clearTimeout(timer);
      if(!pending){open.result.close();return;}
      resolve(open.result);
    };
    open.onerror=()=>{clearTimeout(timer);reject(open.error);};
  });
}
async function transaction(name,mode,run){
  const db=await database(name);
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('trials',mode);
      const request=run(tx.objectStore('trials'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error||Error('Storage transaction aborted'));
    });
  }finally{db.close();}
}

export function appendTrial(name,row,limit){
  return transaction(name,'readwrite',store=>{
    const append=store.add(row),keys=store.getAllKeys();
    keys.onsuccess=()=>{
      for(const id of keys.result.slice(0,Math.max(0,keys.result.length-limit)))store.delete(id);
    };
    return append;
  });
}
export async function recentTrials(name){
  const rows=await transaction(name,'readonly',store=>store.getAll());
  return rows.reverse();
}
