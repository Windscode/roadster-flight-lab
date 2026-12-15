import {createCrosstownStreetEdge} from './city-street-edge.js';
// Raised public structures are part of the simulation layout. Decorative
// finishes and optical lighting live under harbor/ and do not enter collision.
const distance=(p,a,b)=>{const dx=b[0]-a[0],dz=b[2]-a[2],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[2]-a[2])*dz)/(dx*dx+dz*dz)));return{distance:Math.hypot(p[0]-a[0]-dx*t,p[2]-a[2]-dz*t),y:a[1]+(b[1]-a[1])*t,t};};

export function createCityContinuity(streets,routes,buildings){
  const solids=[];
  const box=(id,size,position,material='continuity-stone',rotation=[0,0,0],kind='continuity-structure')=>{const item={id:'continuity-'+id,kind,size,position,rotation,data:{material,project:'city-continuity-3.16-1'}};solids.push(item);return item;};
  const existingEdges=new Set(['weave-main','foundry-main','canal-link','crosstown-link']);
  for(const street of streets){
    if(existingEdges.has(street.id))continue;
    for(let index=1;index<street.points.length;index++){
      const a=street.points[index-1],b=street.points[index],length=Math.hypot(b[0]-a[0],b[2]-a[2]);if(length<.1)continue;
      const forward=[(b[0]-a[0])/length,(b[2]-a[2])/length],right=[forward[1],-forward[0]],yaw=Math.atan2(forward[0],forward[1]),h=street.width/2;
      const point=(u,v,y=a[1])=>[a[0]+forward[0]*u+right[0]*v,y,a[2]+forward[1]*u+right[1]*v];
      const blocked=(u,v)=>[...streets,...routes].some(other=>other!==street&&other.points.slice(1).some((p,j)=>{const projected=distance(point(u,v),other.points[j],p);return Math.abs(projected.y-a[1])<1&&projected.distance<other.width/2+2;}));
      const runs=[];for(const side of [-1,1]){
        let start=null;
        for(let u=0;u<=length+2;u+=2){const usable=u<length-2&&u>=2&&!blocked(u,side*(h+.12));
          if(usable&&start===null)start=u;
          if(!usable&&start!==null){if(u-start>2)runs.push({side,from:start,to:Math.min(u,length-2)});start=null;}
        }
      }
      for(const run of runs){
        const {side,from,to}=run,mid=(from+to)/2;
        const id=street.id+'-kerb-'+index+'-'+side+'-'+from;
        box(id,[.22,.12,to-from],point(mid,side*(h+.12),a[1]+.06),street.district==='forum'?'continuity-stone':'basalt',[0,yaw,0],'continuity-kerb');
      }
    }
  }

  // Footways stop short of the 28 metre crossings.
  for(const [start,end]of [[-84,-16],[16,84],[116,138]])for(const side of [-1,1]){
    const id='foundry-inner-walk-'+side+'-'+start;
    box(id,[3,.12,end-start],[100+side*10.5,.06,(start+end)/2],'basalt',[0,0,0],'continuity-paving');
  }
  // A sheltered seat marks the long cross-town transition. All structural
  // volumes share the existing 3 m footway; no column enters the road.
  for(const x of [-79,-73])box('crosstown-shelter-post-'+x,[.12,3.0,.12],[x,1.62,-144.05],'weathered-steel');
  box('crosstown-shelter-roof',[6.6,.18,1.65],[-76,3.15,-143.64],'weathered-steel');
  box('crosstown-shelter-back',[6.1,2.30,.08],[-76,1.60,-144.08],'glazing');
  box('crosstown-shelter-seat',[3.5,.10,.48],[-76,.63,-143.72],'corridor-wood');
  for(const x of [-77.3,-74.7])box('crosstown-shelter-seat-leg-'+x,[.08,.46,.38],[x,.35,-143.72],'steel');
  solids.push(...createCrosstownStreetEdge().solids);

  // South approach: vehicle apron and parking stay north of the inherited
  // 12 m accessible ramp. A walking/service route is stated, not blocked off.
  for(const side of [-1,1]){
    box('south-arrival-edge-'+side,[.22,.12,17],[-430+side*12.4,.06,-420.3],'continuity-stone',[0,0,0],'continuity-kerb');
    box('south-arrival-stone-'+side,[6.5,.10,13.5],[-430+side*16,.05,-421],'continuity-stone',[0,0,0],'continuity-paving');
  }
  box('south-parking-post',[.10,2.2,.10],[-443,1.1,-420.08],'steel');
  box('south-guidance-post',[.10,1.8,.10],[-440.6,.9,-429.5],'steel');

  // Industrial maintenance pocket uses the real gap between the east halls;
  // a 4.6 m open bay, external work apron and supported service rail.
  box('foundry-bay-back',[.35,4.8,10.5],[142.6,2.4,245.5],'oxide');
  for(const z of [240.55,250.45])box('foundry-bay-post-'+z,[.22,4.6,.22],[131,2.3,z],'steel');
  box('foundry-bay-roof',[12.2,.24,10.7],[136.8,4.72,245.5],'oxide');
  box('foundry-bay-rail',[11.8,.26,.18],[136.8,4.33,245.5],'steel');
  box('foundry-power-base',[1.8,.18,1.2],[140.9,.09,249.2],'basalt');
  box('foundry-power-cabinet',[1.55,1.55,.8],[140.9,.955,249.2],'weathered-steel');
  // A planted/plinth-scaled threshold at the two connector corners; every
  // column lies beyond both crossing carriageways, leaving sight triangles.
  for(const x of [69,132]){
    box('cross-portal-foot-'+x,[1.5,.24,1.5],[x,.12,-150.7],'basalt');
    box('cross-portal-pier-'+x,[.36,4.9,.36],[x,2.45,-150.7],'oxide');
    box('cross-portal-canopy-'+x,[9.8,.22,3.2],[x,4.9,-151.8],'weathered-steel');
  }

  for(const z of [335.5,394.5]){
    box('forum-side-bench-'+z,[4.2,.45,.58],[500.4,8.345,z],'continuity-stone');
  }
  for(const t of [{x:500,z:337},{x:500,z:393}]){
    for(const side of [-1,1]){box('forum-tree-kerb-x-'+t.z+'-'+side,[.18,.20,5.8],[t.x+side*2.8,8.1,t.z],'continuity-stone');box('forum-tree-kerb-z-'+t.z+'-'+side,[5.6,.20,.18],[t.x,8.1,t.z+side*2.8],'continuity-stone');}
  }
  for(const side of [-1,1]){
    // Outside the route slab: terraced abutments clarify ramp support.
    for(let i=0;i<5;i++)box('ramp-abutment-'+side+'-'+i,[17.8,(i+.5)*1.6,1.15],[190+i*18,(i+.5)*.8,300+side*8.65],'continuity-stone');
  }

  // The four previously isolated luminous plates now have backing and a
  // hanger to their actual exchange roof / viaduct underside.
  for(const [x,z]of [[-203.2,-279],[-196.8,-255],[-201.8,-230],[-198.2,-218]]){
    box('pendant-backing-'+z,[.94,.10,.38],[x,7.43,z],'steel');
    for(const dx of [-.30,.30]){
      // Match the actual one-metre roof chords and their normal thickness,
      // at each hanger rather than approximating the curved lamp centre.
      const localX=x+dx+200,x0=Math.floor(localX),x1=x0+1;
      const y0=6.4+2.1*(1-(x0/11)**2),y1=6.4+2.1*(1-(x1/11)**2);
      const top=z<-238?y0+(localX-x0)*(y1-y0)-.18*Math.hypot(1,y1-y0)+.015:19.365;
      box('pendant-hanger-'+z+'-'+dx,[.045,top-7.48,.045],[x+dx,(top+7.48)/2,z],'steel');
    }
  }
  // Purposeful roof equipment on the original industrial parcels. Major
  // silhouettes survive balanced mode and share physical/light envelopes.
  for(const id of ['industrial-1-2','industrial--1-5']){
    const b=buildings.find(x=>x.id===id);if(!b)continue;
    box(id+'-service-core',[6.2,5.4,9],[b.x+9,b.height+2.7,b.z+8],'weathered-steel');
    box(id+'-exhaust-stack',[1.1,12,1.1],[b.x+9,b.height+11.4,b.z+8],'oxide').data.renderDetail='mass';
    for(const yy of [b.height+7,b.height+13])box(id+'-stack-collar-'+yy,[1.5,.35,1.5],[b.x+9,yy,b.z+8],'weathered-steel');
  }
  for(const id of ['arcology-west','arcology-east','arcology-spire']){
    const b=buildings.find(x=>x.id===id);if(!b)continue;
    const offset={'arcology-west':[-8,4],'arcology-east':[10,10],'arcology-spire':[-7,5]}[id];
    box(id+'-crown',[b.w*.34,2.1,b.d*.35],[b.x+offset[0],b.baseY+b.height+1.05,b.z+offset[1]],'weathered-steel');
  }
  // The existing 620 m physical perimeter and 700 m flight working limit
  // stay put. Shared mineral embankments cover the old outside-floor gap;
  // their upper surfaces descend from the wall footing to distant geography.
  const bankSlope=Math.atan2(2,80);
  for(const [id,position,size,rotation]of [
    ['east',[660,-2,0],[80.1,2,1400],[0,0,-bankSlope]],
    ['west',[-660,-2,0],[80.1,2,1400],[0,0,bankSlope]],
    ['north',[0,-2,660],[1240,2,80.1],[bankSlope,0,0]],
    ['south',[0,-2,-660],[1240,2,80.1],[-bankSlope,0,0]],
  ])box('perimeter-bank-'+id,size,position,'boundary-aggregate',rotation,'boundary-bank');
  for(const [id,position]of [['east',[615,3,18],-Math.PI/2],['west',[-615,3,18],Math.PI/2],['north',[18,3,615],Math.PI],['south',[18,3,-615],0]]){
    box('boundary-sign-'+id,[.16,3,.16],[position[0],1.5,position[2]],'steel');
  }
  return {solids};
}
