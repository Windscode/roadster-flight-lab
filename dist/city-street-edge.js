// Low, occupied-looking public frontages give the original open Crosstown
// forecourts a street edge. These are sealed exterior pavilions, not rooms.
// Every raised mass/column/roof is returned as the same visual/physics solid;
// the 18 m authored street and inherited 28 m crossing roads stay untouched.
export const CITY_STREET_EDGE_VERSION='crosstown-public-frontage-3.17-1';
export function createCrosstownStreetEdge(){
  const solids=[];
  const add=(id,size,position,material,kind='continuity-structure')=>solids.push({id:'street-edge-'+id,kind,size,position,rotation:[0,0,0],data:{material,project:CITY_STREET_EDGE_VERSION}});
  const rows=[
    {id:'north-reading',from:-70,to:-24,z:-117,depth:4,height:4.35,side:-1,wall:'civic-plaster',trim:'weathered-steel'},
    {id:'north-daily',from:24,to:70,z:-117,depth:4,height:3.90,side:-1,wall:'sandstone-plaster',trim:'weathered-steel'},
    {id:'south-workshop',from:-66,to:-25,z:-148.8,depth:5,height:4.10,side:1,wall:'oxide-plaster',trim:'weathered-steel'},
    {id:'south-gallery',from:24,to:57,z:-148.8,depth:5,height:4.65,side:1,wall:'civic-plaster',trim:'weathered-steel'},
  ];
  for(const row of rows){
    const {id,from,to,z,depth,height:h,side}=row,w=to-from,x=(from+to)/2,front=z+side*depth/2;
    // Solid backing is 32 cm behind the optical face. Shop recesses never
    // imply a drive-through opening in this explicitly non-enterable shell.
    add(id+'-core',[w,h,depth-.64],[x,h/2,z-side*.32],row.wall);
    add(id+'-foot',[w,.22,depth],[x,.11,z],row.trim);
    add(id+'-roof',[w+.32,.25,depth+.38],[x,h+.125,z],row.trim);
    const count=Math.round(w/6.6),bay=w/count;
    for(let i=0;i<=count;i++)add(id+'-pier-'+i,[.36,h-.35,.70],[from+i*bay,h/2,front-.12*side],row.wall);
    for(let i=0;i<count;i++){
      const u=from+(i+.5)*bay;
      const canopyDepth=side<0?.85:1.45,canopyZ=front+side*canopyDepth*.38;
      add(id+'-awning-'+i,[bay-.10,.13,canopyDepth],[u,h-.62,canopyZ],i%2===0?'aged-copper':row.trim);
      for(const edge of [-1,1])add(id+'-brace-'+i+'-'+edge,[.075,.55,.28],[u+edge*bay*.40,h-.84,front+side*.10],row.trim);
    }
  }
  return {solids};
}
