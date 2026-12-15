// Visual preferences only. The design, run records and controller settings
// have separate schemas and never consume this data.
export const PAINT_KEY='rfl.paint.v1',LIVERY_KEY='rfl.livery.v1';
export const SCHEMES=[
  {id:'factory',zh:'原厂',en:'Factory'},
  {id:'datum',zh:'标定',en:'Datum'},
  {id:'tide',zh:'潮汐',en:'Tide'},
  {id:'apex',zh:'弧锋',en:'Apex'}
];
export const RIMS=[
  {id:'alloy',zh:'亮银',en:'Silver'},
  {id:'bronze',zh:'缎光铜',en:'Bronze'},
  {id:'graphite',zh:'石墨黑',en:'Graphite'},
  {id:'ring',zh:'同色轮缘',en:'Painted lip'}
];
export const ORIGINAL=Object.freeze({scheme:'factory',number:'02',wheels:'alloy'});

export function normalizeLivery(value){
  const scheme=SCHEMES.some(s=>s.id===value?.scheme)?value.scheme:ORIGINAL.scheme;
  const wheels=RIMS.some(r=>r.id===value?.wheels)?value.wheels:ORIGINAL.wheels;
  const raw=value?.number;
  const digits=typeof raw==='string'||Number.isInteger(raw)?String(raw):ORIGINAL.number;
  const number=digits===''?'':/^\d{1,2}$/.test(digits)?digits.padStart(2,'0'):ORIGINAL.number;
  if(scheme==='factory'&&wheels==='alloy')return ORIGINAL;
  return Object.freeze({scheme,number:scheme==='factory'?ORIGINAL.number:number,wheels});
}
export function readLivery(storage){
  try{return normalizeLivery(JSON.parse((storage??localStorage).getItem(LIVERY_KEY)));}
  catch{return ORIGINAL;}
}
export function saveFinish(colour,value,storage=localStorage){
  const next=normalizeLivery(value),previous=storage.getItem(LIVERY_KEY);
  const put=content=>content===null?storage.removeItem(LIVERY_KEY):storage.setItem(LIVERY_KEY,content);
  put(next===ORIGINAL?null:JSON.stringify(next));
  try{storage.setItem(PAINT_KEY,colour);}
  catch(error){put(previous);throw error;}
}

// Previews are deterministic across browsers. An incomplete link starts
// with the original finish instead of inheriting the viewer's local edits.
export function readFinishPreview(params,paints){
  const scheme=params.get('livery');
  if(!SCHEMES.some(s=>s.id===scheme))return null;
  const hex=(params.get('paint')??'').toLowerCase();
  const paint=paints.find(p=>p.color==='#'+hex)??paints[0];
  const style=normalizeLivery({scheme,number:params.get('number'),wheels:params.get('wheels')});
  return {paint,style};
}

export function finishURL(source,paint,value){
  // Never propagate a draft, diagnostics, camera, fragment or other
  // unrelated fields from the address the visitor originally opened.
  const url=new URL(source);
  url.username='';url.password='';url.search='';url.hash='';
  const {scheme,number,wheels}=normalizeLivery(value);
  url.searchParams.set('livery',scheme);
  url.searchParams.set('paint',paint.color.slice(1));
  if(scheme!=='factory')url.searchParams.set('number',number);
  if(wheels!==ORIGINAL.wheels)url.searchParams.set('wheels',wheels);
  return url.href;
}
