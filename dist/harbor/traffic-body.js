import {TRAFFIC_SPEC} from '../traffic-spec.js';
import {bodyBuilder,samples} from './traffic-mesh.js';

// Local body coordinates are in metres. The sill, sill return, tyre well
// and upper skin share the same outboard section at any longitudinal station.
const coat=[0xffffff,.193,.405,1],skirt=[0xa5a8ae,.34,.33,1],edge=[0xb2bec5,.23,.71];
const trim=[0x25282e,.42,.18],well=[0x12161b,.82,.03],seal=[0x14181d,.34,.1];
const window=[0x1b3046,.127,.37],darkGlass=[0x141b29,.114,.43];
const stripe=[0xfba343,.31,.26],ocean=[0x206779,.41,.22],lettering=[0xf6f5e8,.38,.21];
const head=[0xe6f5ff,.21,.23,0,1],tail=[0xef2013,.24,.2,0,2];
const stopLamp=[0xdc160e,.22,.16,0,7];
const dayLamp=[0xe1faff,.19,.13,0,5],destination=[0xffc569,.42,.1,0,6];
const indicator=s=>[0xfd9225,.32,.1,0,s>0?3:4];
const sides=[-1,1],up=[0,1,0],unit=[0,1];
const mix=(a,b,t)=>a+(b-a)*t;
const interpolate=(p,q,t)=>p.map((x,i)=>mix(x,q[i],t));
const sq=x=>x*x;
const steps=(n,a,b)=>samples(n,a,b);

export function trafficBody(kind,level) {
  const spec=TRAFFIC_SPEC[kind],van=kind==='shuttle',near=level===0,far=level===2;
  const b=bodyBuilder(),glass=near?bodyBuilder():b,w=spec.width/2,h=spec.height,l=spec.length/2;
  const axle=spec.wheelbase/2,r=spec.radius,sill=van?.158:.144;
  const arch=r+(van?.071:.062),corner=van?.189:.253,end=l-corner;
  const shelter=van?end:1.73,screen=van?end:1.204;
  const shoulder=z=>van?.943:.885-z*.024-.102*Math.pow(Math.max(0,z/end),7);
  function section(z,y) {
    const f=Math.abs(z)/end;
    const cut=van?.027*f**8:.056*f**5+.022*(1-Math.exp(-sq((Math.abs(z)-axle)*2.7)));
    const fold=van?0:.024*Math.exp(-sq((y-.385+.058*z)/.118))*Math.max(0,1-(z/1.07)**8);
    const rim=van?0:.039*sq(Math.max(0,(y-.721)/.21));
    return w-.022-cut-(van?.102:.159)*sq(y-.691)-fold-rim;
  }
  function edgeZ(u,z,t){
    const a=Math.max(0,Math.min(1,(Math.abs(z)-axle-arch)/(end-axle-arch)));
    const low=(van?.048:.103)*sq(Math.max(0,1-t/.34));
    const high=(van?.028:z>0?.108:.082)*sq(Math.max(0,(t-.68)/.32));
    const offset=(corner-.031)*(1-u**6)-low-high;
    return z+Math.sign(z)*offset*a*a*(3-2*a);
  }
  const deck=(u,z)=>{
    const fender=van?0:.022*(1-u**8)*Math.exp(-sq((Math.abs(u)-.761)*9)-sq((Math.abs(z)-axle)*1.7));
    const crown=(van?.029:.071)*(1-Math.abs(u)**3)+fender;
    return [u*section(z,shoulder(z)),shoulder(z)+crown,edgeZ(u,z,1)];
  };
  const side=(s,z,y,offset=0)=>[s*(section(z,y)+offset),y,edgeZ(1,z,(y-sill)/(shoulder(z)-sill))];
  const face=(s,x,t,offset=0)=>{
    const z=end*s,p=deck(x,z),y=mix(sill,p[1],t);
    return [x*section(z,mix(sill,shoulder(z),t)),y,edgeZ(x,z,t)+s*offset];
  };
  const cap=near?[-1,-.96,-.905,-.83,-.748,-.656,-.51,-.36,-.23,0,.23,.36,.51,.656,.748,.83,.905,.96,1]:
    far?[-1,-.67,0,.67,1]:[-1,-.905,-.7,0,.7,.905,1];
  // Cross sections span the lower windshield, roof crown and rear hatch.
  // The end sections have no lift and join the deck at identical coordinates.
  const carRoof=[[-shelter,0],[-1.598,.131],[-1.245,.503],[-.951,.781],[-.704,.924],
    [-.471,.985],[-.17,1],[.174,.995],[.397,.955],[.56,.836],[.79,.567],[1.044,.243],[screen,0]];
  const busRoof=[[-end,0],[-end+.051,.588],[-end+.117,.872],[-end+.177,.973],[-end+.261,1],
    [-1.24,1],[0,1],[1.24,1],[end-.262,1],[end-.193,.964],[end-.129,.848],[end-.056,.51],[end,0]];
  const keys=van?busRoof:carRoof;
  const deckStations=near?[-end,-end+.09,-axle-arch,-shelter,-axle,-axle+.4,-.48,0,.53,screen,
    axle,axle+arch,end-.095,end]:[-end,-shelter,-axle,-.1,screen,axle,end];
  const middle=far?[keys[4],keys[6],keys[8]]:keys.slice(4,9);
  const windows=far?[keys[0],...middle,keys[12]]:keys;
  const sorted=list=>list.sort((a,b)=>a-b).filter((v,i,r)=>!i||v-r[i-1]>1e-7);
  const stations=sorted([...deckStations.filter(z=>z<=-shelter||z>=screen),...windows.map(k=>k[0])]);
  for(const s of sides){
    const outward=[s,0,0];
    const rail=[];
    const skin=(curve,rows)=>{
      for(const [z] of curve)rail.push(z);
      b.grid(curve,rows,([z,base],t)=>side(s,z,mix(base,shoulder(z),t)),outward,coat);
    };
    const rows=near?[0,.097,.205,.324,.48,.666,.746,.836,.923,1]:far?[0,.51,1]:[0,.27,.71,.84,1];
    for(const [a,c] of [[-end,-axle-arch],[-axle+arch,axle-arch],[axle+arch,end]]){
      const n=near?Math.max(2,Math.ceil((c-a)*5)):far?1:2;
      // Match the arc's endpoint row at the hub centreline. At the two
      // bumper corners the same row instead coincides with the sill.
      const base=steps(n,a,c).map(z=>[z,Math.abs(z)>end-1e-6?sill:r]);
      skin(base,rows);
      b.grid(base,unit,([z,y],t)=>side(s,z,mix(sill,y,t)),outward,coat);
      if(near)b.grid(steps(n,a,c),[sill,sill+.065],(z,y)=>side(s,z,y,.004),outward,trim);
      if(!far)b.grid(steps(n,a,c),[0,.297],(z,d)=>side(s,z,sill,-d),[0,-1,0],well);
    }
    for(const center of [-axle,axle]){
      const arc=steps(near?17:far?5:8,0,Math.PI);
      const lip=(a,radius)=>[center-radius*Math.cos(a),r+radius*Math.sin(a)];
      const opening=arc.map(a=>lip(a,arch));
      skin(opening,rows);
      b.grid([center-arch-.015,center+arch+.015],[sill,r+arch+.016],
        (z,y)=>[s*(spec.track*.5-.176),y,z],outward,well);
      if(!far){
        // The cavity follows the actual semicircular cutout, including its
        // vertical return at sill height. No dark decals over a solid flank.
        const contour=[[center-arch,sill],...opening,[center+arch,sill]];
        b.grid(contour,[0,.252],([z,y],inset)=>side(s,z,y,-inset),
          ([z,y])=>[0,r-y,center-z],well);
        if(near)b.grid(arc,[arch,arch+.026],(a,R)=>{
          const [z,y]=lip(a,R);return side(s,z,y,.004);
        },outward,van?trim:skirt);
      }
    }
    b.grid(cap,rows,(u,t)=>face(s,u,t),[0,0,s],coat);
    if(!far)b.grid(cap,unit,(u,t)=>{
      const p=face(s,u,0);
      return interpolate(p,[p[0]*.774,sill,s*(end-.19)],t);
    },[0,-1,0],well);
    // Join two polylines with unequal station spacing. Insertions on
    // either boundary follow its chord so no cracks open beside the glass.
    const outer=sorted(rail);
    b.grid(near?[.905,.96,1]:[.905,1],sorted([...outer,...stations]),(u,z)=>{
      if(u===.96)return deck(s*u,z);
      const base=u===1?outer:stations;
      let i=0;while(i<base.length-2&&base[i+1]<z)i++;
      const a=base[i],c=base[i+1];
      return interpolate(deck(s*u,a),deck(s*u,c),(z-a)/(c-a));
    },up,coat);
  }
  const centerCap=cap.filter(v=>Math.abs(v)<.905);
  if(!van)for(const [a,c] of [[-end,-shelter],[screen,end]])
    b.grid([-.905,...centerCap,.905],stations.filter(z=>z>=a&&z<=c),deck,up,coat);
  if(far)b.grid(sides,[-end,end],(s,z)=>side(s,z,sill),[0,-1,0],well);
  else b.box([0,sill+.235,0],[spec.track-.27,.494,2*end+.12],well);

  const beltAt=z=>{
    let i=0;while(i<keys.length-2&&keys[i+1][0]<z)i++;
    const [a,c]=keys[i],[d,f]=keys[i+1];
    return [z,mix(c,f,(z-a)/(d-a))];
  };
  const span=(a,c)=>[beltAt(a),...keys.filter(([z])=>z>a&&z<c),beltAt(c)];
  function roof(u,[z,lift],offset=0) {
    const foot=deck(u*.905,z);
    const peak=[u*w*(van?.895:.762),h-(van?.164:.012)-(van?.081:.066)*u*u,z];
    const p=interpolate(foot,peak,lift);
    p[1]+=offset;
    return p;
  }
  function glazing(s,section,t,offset=0) {
    const base=deck(s*.905,section[0]);
    const p=interpolate(base,roof(s,section),t);
    p[0]+=s*(offset+.022*t*(1-t)*section[1]);
    return p;
  }
  const roofCross=near?[-1,-.91,-.82,-.57,-.29,0,.29,.57,.82,.91,1]:far?[-1,0,1]:[-1,-.82,0,.82,1];
  const glassCross=roofCross.filter(x=>Math.abs(x)<.82);
  b.grid(roofCross,middle,roof,up,coat);
  if(near)b.grid(roofCross,middle,(u,k)=>roof(u,k,-.02),[0,-1,0],well);
  if(near&&!van){
    b.grid([-.736,...glassCross,.736],span(-.51,.274),(u,k)=>roof(u,k,.011),up,darkGlass);
  }
  if(van&&far)b.box([0,h-.087,-.446],[1.25,.17,2.14],trim);
  if(van&&!far){
    // Roof HVAC, louvres and the pair of low-profile receiver domes.
    b.box([0,h-.115,-.446],[1.253,.172,2.144],skirt);
    b.box([0,h-.033,-.446],[1.149,.022,2.017],trim);
    if(near)for(let j=0;j<10;j++)b.box([0,h-.012,-1.333+.189*j],[1.087,.024,.044],edge);
    for(const z of [-1.989,1.915]){
      b.box([0,h-.126,z],[.507,.141,.379],seal);
      b.box([0,h-.045,z],[.489,.039,.331],coat);
    }
  }
  for(const s of sides){
    const top=keys[s===-1?4:8],bottom=keys[s===-1?0:12];
    const mainPane=far?[bottom,top]:s===-1?keys.slice(0,5):keys.slice(8);
    const normal=van?[0,.1,s]:[0,1,s];
    if(far)b.grid(roofCross,mainPane,roof,normal,window);
    else{
      glass.grid([-.82,...glassCross,.82],mainPane,roof,normal,window);
      if(near){
        const edge=t=>s===1?interpolate(bottom,keys[11],t):interpolate(bottom,keys[1],t);
        const sealAt=(u,t,offset)=>{
          const p=roof(u,edge(t),offset);p[2]+=s*offset;return p;
        };
        b.grid(roofCross,[0,van?.048:.21],(u,t)=>sealAt(u,t,.006),normal,seal);
        if(s>0)for(const j of sides){
          const blade=steps(9,-.36,.36).map(u=>sealAt(j*.394+u,(van?.087:.31)+u*.053,.011));
          b.strip(blade,normal,.015,trim);
        }
        if(s<0){
          const stop=(u,t)=>{
            const p=interpolate(roof(u,top,.012),roof(u,keys[3],.012),t);
            p[2]-=.013;return p;
          };
          b.grid(steps(8,-.38,.38),[.423,.688],stop,normal,stopLamp);
        }
      }
      for(const j of sides){
        b.grid([j*.82,j*.892],mainPane,roof,normal,seal);
        b.grid([j*.892,j],mainPane,roof,normal,coat);
        if(near)b.grid([j*.811,j],mainPane,(u,k)=>roof(u,k,-.017),[0,-1,-s],well);
      }
    }
    const wall=[s,0,0];
    if(far)b.grid(windows,unit,(k,t)=>glazing(s,k,t),wall,window);
    else{
      const panes=van?[[0,.064,trim],[.064,.872,window],[.872,1,seal]]:
        [[0,.063,trim],[.063,.902,window],[.902,1,darkGlass]];
      for(const [a,c,m] of panes)(m===window?glass:b).grid(windows,[a,c],(k,t)=>glazing(s,k,t),wall,m);
      const divider=(a,c,m)=>b.grid(span(a,c),[0,.5,1],(k,t)=>glazing(s,k,t,.009),wall,m);
      if(van){
        for(const z of [-1.81,-1.04,-.13,.761,1.57,2.27])divider(z-.044,z+.044,seal);
        divider(-end,-end+.16,coat);divider(end-.241,end,coat);
      }else{
        divider(-shelter,-1.316,coat);divider(-.211,-.062,seal);divider(.986,screen,coat);
      }
      if(near){
        for(const t of [0,.948])b.strip(keys.map(k=>glazing(s,k,t,.009)),wall,.017,edge);
        // The mirror cameras remain inside the declared width.
        const y=van?1.433:1.009,z=van?2.227:.855;
        b.box([s*(w-.106),y,z],[.174,.033,.052],seal);
        b.box([s*(w-.046),y+.029,z],[.092,.073,.169],trim);
        b.box([s*(w-.044),y+.028,z+.039],[.087,.019,.103],indicator(s));
      }
    }
  }


  // A split LED mask wraps around the four-door nose. The shuttle has a
  // separate arrangement with upright lamp towers flanking a narrow light bar.
  for(const s of sides){
    const front=s>0,normal=[0,0,s];
    const h0=van?.735:.695;
    function band(x0,x1,y0,y1,m,d=.013){
      const n=near?Math.max(1,Math.ceil(Math.abs(x1-x0)*9)):far?2:Math.max(1,Math.ceil(Math.abs(x1-x0)*3.5));
      const rows=near?Math.max(1,Math.ceil(Math.abs(y1-y0)*9)):1;
      b.grid(steps(n,x0,x1),steps(rows,y0,y1),(x,y)=>face(s,x,y,d),normal,m);
    }
    const bar=(j,a,c,u,v,m,d)=>band(j*a,j*c,u,v,m,d);
    if(!far){
      const low=van?.102:.085;
      b.grid(steps(near?22:7,-1,1),near?[0,.22,.56,.91,1]:unit,(u,v)=>{
        const upper=front?.374:.282;
        const y=mix(low+.027*u**4,upper-.043*u**4,v);
        return face(s,u*(van?.705:.741-.092*v),y,.014);
      },normal,seal);
      if(near){
        for(const t of [0,.064,.136])band(-.642,.642,.132+t,.148+t,trim,.017);
        band(-.196,.196,.168,.295,trim,.024);
        band(-.185,.185,.18,.285,edge,.026);
        for(const dx of [-.121,-.064,-.035,.023,.071,.12])
          band(dx-.012,dx+.012,.204,.259,seal,.028);
        if(!van)for(const j of sides){
          const intake=(u,t)=>face(s,j*(.848+u*(.111-.035*t)+.014*t),.215+.201*t-.039*u,.016);
          b.grid(steps(4,-1,1),[0,.5,1],intake,normal,seal);
          for(const t of [.212,.545]){
            const slat=steps(6,-.72,.72).map(u=>{
              const p=intake(u,t);p[2]+=.004*s;return p;
            });
            b.strip(slat,normal,.012,front?trim:tail);
          }
        }
      }
    }
    if(van){
      if(!far)band(-.711,.711,.573,.786,seal,.014);
      band(-.671,.671,h0-.018,h0+.018,front?dayLamp:tail,.021);
      for(const j of sides){
        if(!far)bar(j,.631,.945,.299,.866,darkGlass,.012);
        bar(j,.756,.894,.631,.794,front?head:tail,.019);
        bar(j,.84,.895,.429,.63,front?dayLamp:tail,.021);
        if(!far){
          bar(j,.697,.805,.401,.498,indicator(j),.019);
          bar(j,.694,.814,.554,.615,front?head:tail,.021);
        }
      }
    }else{
      const wing=(x,v)=>mix((front?.603:.661)-.042*x*x-.105*x**8,
        (front?.737:.79)+.079*x*x-.053*x**8,v);
      const sliver=(a,c,u,v,m,d)=>b.grid(steps(near?Math.max(2,Math.ceil(Math.abs(a-c)*12)):4,a,c),
        near&&v-u>.6?[u,.365,.674,v]:[u,v],(x,t)=>face(s,x,wing(x,t),d),normal,m);
      if(!far)sliver(-.943,.943,0,1,darkGlass,.012);
      sliver(-.923,.923,.701,.846,front?dayLamp:tail,.019);
      for(const j of sides){
        sliver(.488*j,.827*j,.306,.615,front?head:tail,.018);
        if(!far){
          sliver(.86*j,.922*j,.145,.698,indicator(j),.021);
          if(near)for(const u of [.576,.663,.757])sliver(j*u,j*(u+.014),.292,.631,seal,.023);
        }
      }
    }
    if(near){
      band(-.089,.089,.564,.774,seal,.025);
      const v=(x,y)=>face(s,x,y,.027);
      b.strip([v(-.059,.705),v(0,.611),v(.059,.705)],normal,.014,edge);
      const seam=steps(24,-.81,.81).map(x=>face(s,x,van?.823:.892-.03*(1-x*x),.006));
      b.strip(seam,normal,.007,trim);
    }
  }
  if(!far)for(const s of sides){
    const out=[s,0,0];
    const line=(points,m=seal,width=.014,offset=.014)=>{
      const path=[points[0]];
      for(let i=1;i<points.length;i++){
        const [z,y]=points[i-1],[a,c]=points[i],n=Math.ceil(Math.hypot(a-z,c-y)*12);
        for(let j=1;j<=n;j++)path.push(interpolate(points[i-1],points[i],j/n));
      }
      b.strip(path.map(([z,y])=>side(s,z,y,offset)),out,width,m);
    };
    const panel=(from,to,a,c,m,inset=.007,n=2)=>{
      const rows=steps(Math.max(1,Math.ceil(Math.abs(c-a)*12)),a,c);
      b.grid(steps(n,from,to),rows,(z,y)=>side(s,z,y,inset),out,m);
    };
    if(van){
      panel(-end,end,.891,.937,ocean,.007,near?18:7);
      panel(-end,end,.846,.89,stripe,.007,near?18:7);
      panel(-axle+arch,axle-arch,.231,.417,ocean,.005,near?7:2);
      // A pair of centre-opening low-floor doors, with a matching split
      // through the tinted window band. Handrails frame the outer edges.
      for(const z of [-1.04,-.13,.761]){
        panel(z-.022,z+.022,.186,.945,seal,.016,1);
        if(near&&z!==-.13)panel(z-.012,z+.012,.471,.766,stripe,.018,1);
      }
      if(near){
        // A split sail on each door, above the low-floor kick plate.
        for(const z of [-.587,.31]){
          line([[z-.112,.616],[z,.478],[z+.057,.546]],ocean,.037,.009);
          line([[z-.053,.677],[z+.015,.586],[z+.126,.731]],stripe,.033,.011);
          line([[z-.119,.314],[z+.116,.314]],lettering,.018,.009);
        }
        line([[-1.045,.187],[.764,.187]],edge,.015);
        for(const z of [-1.81,1.57])line([[z,.862],[z,.938]],trim,.018);
        for(const t of [-1,1]){
          const z=t*(axle+.736);
          panel(z-.044,z+.044,.429,.493,indicator(s),.011,1);
        }
      }
    }else{
      if(near){
        line([[-.954,.194],[-.95,.473],[-1.008,.655],[-1.182,.783],[-1.307,shoulder(-1.307)]]);
        line([[-.154,.203],[-.124,.558],[-.135,shoulder(-.135)]]);
        line([[.912,.203],[.891,.52],[.851,shoulder(.851)]]);
        line([[-.961,.211],[-.47,.209],[.227,.215],[.917,.221]],trim,.019);
        for(const z of [-.816,.035]){
          panel(z-.093,z+.093,.677,.723,seal,.007,1);
          panel(z-.091,z+.091,.685,.719,edge,.012,1);
        }
        line(steps(9,-1.585,1.438).map(z=>[z,shoulder(z)-.035]),edge,.008);
      }
      const seam=steps(7,-1.252,1.165).map(z=>side(s,z,shoulder(z)-.012,.008));
      b.strip(seam,out,.014,seal);
    }
  }
  if(near){
    // The service fleet is autonomous. Seats, a dashboard, partitions,
    // handrails and interior lamps sit behind the actual window geometry.
    const seat=[0x354857,.76,.1],lining=[0x303337,.74,.05];
    b.box([0,.701,-.09],[1.54,.128,van?4.86:2.69],lining);
    const cabinHeight=van?2.166:1.338;
    const lamp=[0xffdeb1,.35,.16,0,6];
    if(van){
      b.box([0,cabinHeight+.016,0],[1.797,.032,4.69],lining);
      for(const s of sides){
        b.box([s*.448,cabinHeight-.009,0],[.082,.019,4.38],lamp);
        for(const z of [-1.98,-1.44,1.19,1.79]){
          b.box([s*.519,.926,z],[.43,.16,.467],seat);
          b.box([s*.709,1.188,z],[.143,.534,.456],ocean);
          b.grid([-1,-.87,0,.87,1],[-1,0,.75,1],(u,t)=>[
            s*(.583+.057*(u**4+t**4)),1.226+t*.21-.025*u**4,z+u*.217],[-s,0,0],seat);
          b.box([s*.708,1.48,z],[.135,.043,.442],stripe);
        }
        for(const z of [-1.071,.82]){
          b.grid(steps(7,0,Math.PI*2),[.768,2.143],(a,y)=>[s*.554+.022*Math.cos(a),y,z+.022*Math.sin(a)],
            a=>[Math.cos(a),0,Math.sin(a)],stripe);
          b.box([s*.556,1.689,z],[.059,.064,.059],trim);
          b.box([s*.699,1.186,z],[.313,.799,.051],lining);
        }
      }
      b.box([0,.854,-2.107],[1.749,.147,.049],stripe);
      b.box([0,.851,-2.312],[1.681,.26,.433],trim);
      b.box([0,.907,2.319],[1.658,.273,.36],trim);
      b.box([0,1.077,2.263],[.429,.111,.177],seal);
    }else{
      for(const x of [-.365,.365])for(const z of [-.92,.072]){
        b.box([x,.897,z],[.51,.368,.134],seat);
        b.box([x,1.069,z+.003],[.418,.072,.142],seat);
        b.box([x,1.122,z-.026],[.119,.153,.069],edge);
        b.grid(steps(10,0,Math.PI*2),[[-1,.52],[-.73,.96],[.59,1],[.933,.72],[1,0]],
          (a,[height,k])=>[x+.143*Math.sin(a)*k,1.193+.084*height,z-.031+.078*Math.cos(a)*k],
          a=>[Math.sin(a),0,Math.cos(a)],trim);
      }
      b.box([0,.873,-1.247],[1.376,.192,.653],trim);
      b.box([0,.871,.835],[1.466,.118,.472],trim);
      b.box([0,.983,.776],[.346,.168,.049],seal);
      b.box([0,.989,.745],[.31,.128,.02],[0x5d9bb3,.38,.1,0,5]);
    }
  }
  if(van&&near){
    // A small independent amber matrix above the windshield. It reads
    // VESPER on the same curved glass, without an additional atlas or pass.
    const glyphs={
      V:['101','101','101','101','010'], E:['111','100','110','100','111'],
      S:['111','100','111','001','111'], P:['111','101','111','100','100'],
      R:['110','101','110','101','101']
    };
    const pixel=(x,y,d)=>{
      const f=(x-11.5)*.042;
      const p=interpolate(roof(f,keys[11]),roof(f,keys[10]),.36+y*.097);
      p[2]+=d;
      return p;
    };
    b.grid(steps(10,-1.4,24.4),[-.81,5.74],(x,y)=>pixel(x,y,.02),[0,0,1],seal);
    [...'VESPER'].forEach((letter,i)=>glyphs[letter].forEach((line,j)=>{
      for(let k=0;k<line.length;k++)if(line[k]==='1'){
        const x=i*4+k,y=4-j;
        b.grid([x,x+.815],[y,y+.817],(a,c)=>pixel(a,c,.024),[0,0,1],destination);
      }
    }));
  }
  return {opaque:b.finish(),glass:near?glass.finish():null};
}
