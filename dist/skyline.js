import {deckFor} from './skyports.js';

// Y-up local sections. Each level boundary belongs to a real floor.
// Two wings may share a floor range without sharing an x-z footprint.
// All vertices must remain inside the street parcel. OBBs, the outdoor
// shadow atlas and visible storeys consume this same list.
function annex(b,metrics){
  const {floorCount,floorH,shopH}=metrics;
  const level=i=>i===floorCount?b.height:shopH+i*floorH;
  return function section(base,top,width,depth,dx=0,dz=0,yaw=0,role='wall'){
    const c=Math.abs(Math.cos(yaw)),s=Math.abs(Math.sin(yaw));
    let w=b.w*width,d=b.d*depth;
    const scale=Math.min(1,b.w/(w*c+d*s),b.d/(w*s+d*c));
    w*=scale;d*=scale;
    const ex=(b.w-w*c-d*s)*.5,ez=(b.d-w*s-d*c)*.5;
    const x=Math.min(ex,Math.max(-ex,dx*b.w)),z=Math.min(ez,Math.max(-ez,dz*b.d));
    return {bottom:level(base),top:level(top),w,d,x,z,yaw,role};
  };
}

// Pure parcel-level selection avoids a dependence on building iteration
// order. The same structure can have a different skin on either waterfront.
export function architectureFamily(b) {
  if(b.archetype==='foundry')return 'kiln';
  if(b.id.startsWith('arcology'))return 'anchor';
  if(deckFor(b.id+'-tier-4'))return 'terminal';
  if(b.archetype==='civic')return b.height>48?'gate':'garden';
  if(/^market-(front|gate)-/.test(b.id))return ['loom','cantilever','terrace','garden'][Math.floor(b.seed*61)%4];
  if(b.id.startsWith('market-back-'))return b.height<62?'fold':'tower';
  const family=Math.floor(b.seed*997+b.style*5);
  if(b.height<42)return ['garden','terrace','drum','cantilever'][family%4];
  const palette=b.z>260?['gate','crane','prism','fork','drum','tower','fold']:
    b.x>200?['prism','fold','garden','gate','pier','tower','fork']:
    ['crane','prism','tower','fold','drum','pier','fork','gate','cantilever'];
  return palette[family%palette.length];
}

export function vesperMassing(b,metrics,reference){
  const family=architectureFamily(b);
  // The three historic anchor towers support physical crown machinery,
  // and the foundries still carry the load-bearing sawtooth pitches.
  if(family==='kiln'||family==='anchor')return reference;
  const {floorCount:n,shopH}=metrics;
  const section=annex(b,metrics);
  const floor=(ratio,lo=1,hi=n-1)=>Math.min(hi,Math.max(lo,Math.round(n*ratio)));
  const ref=reference[1];
  const base={bottom:0,top:shopH,w:b.w,d:b.d,x:0,z:0,yaw:0,role:'shops'};
  const hand=b.seed>.5?1:-1,bank=b.z>0?-1:1;
  const street=Math.sign(b.x+200)||1;
  const core=/^market-(front|gate)-/.test(b.id);
  const podium=core||family==='terminal'?Math.round((ref.top-shopH)/metrics.floorH):
    floor(.145+.105*((b.seed*23)%1),1,n-3);
  const lo=floor(.49,podium+1,n-2),hi=floor(.82,lo+1,n-1);
  const plinth=section(0,podium,1,1,0,0,0,'plinth');
  const tower=(...levels)=>[base,plinth,...levels];
  switch(family){
    case 'terminal':{
      // Surveyed deck dimensions and coordinates stay independent of the
      // setbacks and twin banks that bear the terminal below it.
      const cap=reference.at(-1);
      const top=Math.round((cap.bottom-shopH)/metrics.floorH);
      const supportSign=cap.x>0?1:-1;
      const bearing=core?.33:.318;
      return tower(
        section(podium,top,bearing,.856,supportSign*.272,-.022,0,'pier'),
        section(podium,top,.288,.858,-supportSign*.148,.021,0,'pier'),
        {...cap,role:'crown'});
    }
    case 'gate':
    case 'pier':{
      // A single horizontal truss crosses two independent cores. Open
      // space below the bridge is flyable and must be empty in the solver.
      const span=family==='gate';
      const top=floor(.84,lo+1,n-1),wide=.242+(b.seed*19%1)*.057;
      return tower(
        section(podium,top,span?wide:.73,span?.74:wide,span?-.321:.073*hand,span?.05*bank:-.329,0,'pier'),
        section(podium,top,span?.264:.56,span?.58:.249,span?.326:-.045*hand,span?-.053*bank:.326,0,'pier'),
        section(top,n,span?.952:.612,span?.592:.943,0,.017*bank,0,'bridge'));
    }
    case 'fork':{
      const end=floor(.63,podium+2,hi-1);
      return tower(
        {...section(podium,end,.398,.69,-hand*.246,-bank*.12,0,'pier'),openTop:true},
        section(podium,hi,.356,.828,hand*.218,bank*.051,0,'pier'),
        section(hi,n,.34,.58,hand*.223,bank*.139,0,'crown'));
    }
    case 'crane':{
      const joint=floor(.69,lo,n-2);
      return tower(section(podium,joint,.427,.70,hand*.203,bank*.053,0,'spine'),
        section(joint,n-1,.924,.43,.02,-bank*.069,0,'bridge'),
        section(n-1,n,.45,.32,hand*.206,-bank*.067,0,'crown'));
    }
    case 'prism':
    case 'drum':{
      const spiral=family==='drum',theta=hand*(.11+(b.seed*79%1)*.17);
      return tower(section(podium,lo,.784,.674,.029*hand,.018,theta*.72),
        section(lo,hi,.674,.681,.01,.024,theta*1.74,'belt'),
        section(hi,n,spiral?.721:.458,spiral?.581:.39,.036,.014,theta*2.57,'crown'));
    }
    case 'tower':{
      const shelf=floor(.78,lo+1,n-1);
      return tower(section(podium,lo,.824,.774,-hand*.046,-bank*.091),
        section(lo,shelf,.47,.74,hand*.113,-bank*.083,0,'spine'),
        section(shelf,n,.381,.419,hand*.143,-bank*.176,.052*bank,'crown'));
    }
    case 'fold':
      return tower(section(podium,lo,.556,.794,-hand*.118,bank*.07,.15*hand),
        section(lo,hi,.51,.826,hand*.101,-bank*.061,-.137*hand,'belt'),
        section(hi,n,.724,.47,.076*hand,-bank*.134,.085*bank,'crown'));
    case 'loom':
      return tower(section(podium,lo,.901,.631,.04*street,.161*hand,0,'belt'),
        section(lo,hi,.693,.704,.142*street,.09*hand,0,'pier'),
        section(hi,n,.716,.922,.137*street,0,0,'bridge'));
    case 'terrace':{
      const side=core?street:hand;
      return tower(section(podium,lo,.852,.968,.072*side,.009*bank),
        section(lo,hi,.692,.948,.152*side,.008*bank,0,'belt'),
        section(hi,n,.481,.907,.253*side,.018*bank,0,'crown'));
    }
    case 'cantilever':
      return tower(section(podium,lo,.532,.914,.136*(core?street:hand),.032*bank,0,'spine'),
        section(lo,hi,.936,.673,.024*hand,.138*bank,0,'bridge'),
        section(hi,n,.614,.531,.092*hand,.167*bank,0,'crown'));
    case 'garden':
      return tower(section(podium,lo,.862,.68,.042*hand,-.131*bank,.059*hand),
        section(lo,hi,.745,.609,.103*hand,-.065*bank,.019*bank,'belt'),
        section(hi,n,.644,.73,.148*hand,.092*bank,-.141*hand,'crown'));
    default:throw Error('Unknown parcel '+b.id);
  }
}
