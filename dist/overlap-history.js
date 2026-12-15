// Cannon allocates global object IDs but its standard OverlapKeeper stores
// two 16-bit integers in one key. An urban world allocates thousands of IDs.
// Keep ordered pairs of full numbers so repeated trials, contact events and
// snapshots keep agreeing. The number of current overlaps is usually tiny.
export class OverlapHistory{
  current=[];
  previous=[];
  getKey(i,j){return i<j?[i,j]:[j,i];}
  compare(a,b){return a[0]-b[0]||a[1]-b[1];}
  set(i,j){
    const pair=this.getKey(i,j),list=this.current;
    let k=0;
    while(k<list.length&&this.compare(list[k],pair)<0)k++;
    if(k===list.length)list.push(pair);
    else if(this.compare(list[k],pair)!==0)list.splice(k,0,pair);
  }
  tick(){
    const last=this.previous;
    this.previous=this.current;
    this.current=last;
    last.length=0;
  }
  getDiff(additions,removals){
    // World.emitContactEvents shares scratch arrays between worlds and event
    // types. Cannon 0.20 leaves shape results there after partial subscriptions.
    additions.length=removals.length=0;
    let i=0,j=0;
    while(i<this.current.length||j<this.previous.length){
      const a=this.current[i],b=this.previous[j];
      const cmp=!a?1:!b?-1:this.compare(a,b);
      if(cmp<0)additions.push(a[0],a[1]);
      if(cmp>0)removals.push(b[0],b[1]);
      if(cmp<=0)i++;
      if(cmp>=0)j++;
    }
  }
}
