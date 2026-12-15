// Flight Lab 02. The main skin is trimmed by four arches and one cockpit
// opening. All graphics attached to the compound surfaces use the same
// parameterization, including the seams, glazing, lamps and sill finishes.
import {PI,abs,cos,sin,sqrt,pow,exp,max,min,ease,mix,clamp,ramp,spline,blend,move,bez,steps,differential,Batch,node,turn} from './automotive-mesh.js';
import {paintPoint,paintSide,paintEnd,paintPanel} from './roadster-uv.js';

const FRONT=2.30,REAR=-2.28,GLASS=.807,DECK_FRONT=1.015,DECK_REAR=-1.74;
const width=spline([
  [-2.28,.926],[-2.138,.996],[-1.85,1.044],[-1.45,1.076],[-1.02,1.038],
  [-.56,.974],[-.05,.948],[.56,.973],[1.12,1.032],[1.48,1.049],[1.86,1.028],[2.16,.982],[2.30,.92]
]);
const deck=spline([
  [-2.28,.268],[-2.09,.271],[-1.76,.29],[-1.44,.32],[-.70,.324],[.2,.263],
  [.83,.22],[1.18,.184],[1.61,.139],[1.95,.105],[2.20,.066],[2.30,.028]
]);
const crown=spline([
  [-2.28,.302],[-2.04,.315],[-1.68,.381],[-1.37,.40],[-1.03,.366],[-.60,.298],[-.15,.25],
  [.36,.225],[.81,.24],[1.17,.28],[1.45,.297],[1.73,.265],[2.04,.184],[2.24,.111],[2.3,.078]
]);
const sill=spline([[-2.28,-.335],[-1.9,-.365],[-.9,-.366],[.13,-.393],[.95,-.392],[1.91,-.385],[2.30,-.365]]);
const glassFoot=(front,q)=>front?DECK_FRONT-.268*q*q:DECK_REAR+.35*q*q;
const lerpS=(t,q)=>mix(glassFoot(true,q),glassFoot(false,q),t);
// Round the outer corners in plan. At the end station, the derivative
// of z(s) on the flank must match the tangent of the transverse parabola
// z(u) = s + depth*u². A power-law setback folds over at the nose.
function corner(start,end,depth,shape){
  const slope=(width(end)-width(end-.0001))/.0001;
  const m=(2*depth*slope/width(end)-1)*(end-start)/depth;
  return s=>{
    const t=(s-start)/(end-start);
    return depth*t*t*(3-m+(m-2)*t+shape*(1-t)**2);
  };
}
const noseCorner=corner(1.866,FRONT,-.29,1),tailCorner=corner(-1.862,REAR,.194,0);
const setback=s=>s>1.866?noseCorner(s):s< -1.862?tailCorner(s):0;
const sq=x=>x*x;
const bell=(x,c,s)=>exp(-sq((x-c)/s));
const lampCentre=t=>2.244-.126*t-.321*t**3;

export function bonnet(u,s){
  const w=abs(u),f=deck(s),delta=crown(s)-f;
  // A deep valley between bonnet and haunches, with the accent shoulder
  // continuing over both axles. Turn down into the bodyside on an ellipse.
  const shelf=ramp(.39,.91,w),q=clamp((w-.895)/.105);
  const valley=.025*bell(w,.575,.104)*(bell(s,1.26,.9)+.68*bell(s,-1.38,.62));
  const y=f-.038*w*w+(delta+.032)*shelf-.059*(1-sqrt(1-q*q))-valley;
  // Lift the shoulder just behind the three projector cells. Evaluate the
  // fairing on the parent skin so the near lamp remains visible off axis.
  const t=clamp((w-.455)/.483),back=lampCentre(t)-s;
  const relief=.056*pow(sin(PI*t),1.8)*ramp(-.011,.216,back)*(1-ramp(.215,.55,back));
  return [u*width(s),y+relief,s+setback(s)*u*u];
}
function sideSpan(s,t){
  const wedge=bell(s,-.24,.99);
  const belt=.015*bell(t,.245,.15)+.11*bell(t,.692,.294);
  const scoop=.060*bell(t,.68,.16)*bell(s,-.67,.46);
  return width(s)-.059*(t*t*(1.6-.6*t))-ramp(0,.12,t)*(wedge*belt+scoop)+.025*bell(t,.925,.08)*wedge;
}
export function flank(side,s,t){
  const edge=bonnet(side,s);
  return [side*sideSpan(s,t),mix(edge[1],sill(s),t),edge[2]];
}
function verticalFraction(s,y){
  const edge=bonnet(1,s)[1];
  return (edge-y)/(edge-sill(s));
}
function sideAt(side,s,y,painted=false){
  const t=verticalFraction(s,y),p=[side*sideSpan(s,t),y,s+setback(s)];
  return painted?paintSide(p,side,s,t):p;
}

const nose=spline([[0,0],[.075,.038],[.19,.041],[.34,.025],[.51,-.035],[.69,-.032],[.91,.021],[1,.044]]);
const tail=spline([[0,0],[.07,.033],[.16,.041],[.235,.004],[.32,-.043],[.56,-.076],[.765,-.056],[.9,-.014],[1,-.006]]);
function cap(front,u,t){
  const s=front?FRONT:REAR,a=bonnet(u,s),w=abs(u),curve=front?nose:tail;
  const y=mix(a[1],sill(s),t),z=a[2]+(front?1:-1)*curve(t)*(1-pow(w,5));
  return [u*sideSpan(s,t),y,z];
}

const canopyLine=spline([
  [0,0],[.08,.084],[.19,.222],[.295,.334],[.39,.41],[.486,.44],[.56,.436],
  [.68,.378],[.785,.263],[.906,.097],[1,0]
]);
function roof(u,t){
  const w=abs(u),h=canopyLine(t),s=lerpS(t,w);
  const base=bonnet(GLASS*u,s);
  const shoulder=ramp(0,.37,t)*ramp(1,.64,t);
  const y=base[1]+h*(1-.147*u*u)-.019*pow(w,6)*shoulder;
  return [u*(GLASS*width(s)-.384*h),y,s-.19*w*w*shoulder];
}
function lightwell(side,t,v){
  const lower=bonnet(side*GLASS,lerpS(t,1));
  const upper=roof(side,t);
  const p=blend(lower,upper,v);
  p[0]+=side*.033*4*v*(1-v)*ramp(0,.18,t)*ramp(1,.8,t);
  return p;
}
const archVertical=-.188,archTop=.405,archRadius=.421;
const tyreArch=(s,delta=0)=>archVertical+(archTop+delta)*sqrt(max(0,1-sq((abs(s)-1.42)/(archRadius+delta))));
const sStart=1.42-archRadius,sEnd=1.42+archRadius;
// Shared physical tooling for lip returns and paint masks. The offset is
// radial in the longitudinal / vertical plane, before mapping onto the car.
function archProfile(axle,angle,offset){
  return [axle-(archRadius+offset)*cos(angle),archVertical+(archTop+offset)*sin(angle)];
}
export function archStation(axle,angle,offset){
  const [s,y]=archProfile(axle,angle,offset);
  return [s,verticalFraction(s,y)];
}

function opening(front,u){
  const top=front?.433+.06*bell(u,.483,.179)-.188*bell(u,.829,.102)+.165*ramp(.90,1,u)
    :.212+.063*bell(u,.72,.17)+.116*ramp(.815,.963,u);
  const bottom=front?.849+.039*bell(u,.46,.121)+.028*bell(u,.88,.099):.88+.027*bell(u,.72,.19);
  return [0,top,bottom,1];
}

// Matching boundary samples prevent T-junctions where highly curved
// shoulder patches turn into bumpers and where the wheel tubs return.
function chart(lod){
  const n=[14,22,34][lod],arch=3*n/2,shoulder=Math.round(.7*n);
  const regions=[
    [REAR,-sEnd,n/2],[-sEnd,-sStart,arch,true],[-sStart,sStart,2*n],
    [sStart,sEnd,arch,true],[sEnd,FRONT,n/2]
  ];
  const station=(a,b,u,curved)=>mix(a,b,curved?.5-.5*cos(PI*u):u);
  const stations=regions.flatMap(([a,b,count,curve])=>steps(count,t=>station(a,b,t,curve)).slice(0,count));
  stations.push(FRONT);
  const widths=steps(3*n,(_,i)=>i<=2*n?GLASS*i/(2*n):GLASS+(1-GLASS)*sin(PI*.5*(i/n-2)));
  const rows=[Math.round(.33*n),Math.round(.49*n)];
  rows.push(n-rows[0]-rows[1]);
  const endT=(front,i)=>{
    const c=opening(front,1);
    for(let j=0;j<rows.length;j++){
      if(i<=rows[j])return mix(c[j],c[j+1],i/rows[j]);
      i-=rows[j];
    }
  };
  return {n,arch,regions,station,stations,widths,rows,endT,shoulder};
}

// Blend the shading derivatives only across the short rolled transitions.
// All points on both sides of the shared seam have the same unit normal.
const unit=p=>{const r=Math.hypot(...p);return p.map(q=>q/r);};
const sideNormal=(side,s,t)=>differential((s,v)=>flank(side,s,v),s,t,side);
const upperNormal=(u,s)=>differential(bonnet,clamp(u,-.99985,.99985),s,-1);
function bumperNormal(front,u,t){
  const sign=front?1:-1,side=u<0?-1:1;
  const a=clamp(u,-.99985,.99985);
  const n=differential((w,v)=>cap(front,w,v),a,t,-sign);
  if(abs(u)<.913)return n;
  return unit(blend(n,sideNormal(side,front?FRONT:REAR,t),ramp(.913,1,abs(u))));
}
function shoulderNormal(front,u){
  const end=front?FRONT:REAR;
  const b=bumperNormal(front,u,0);
  return unit(blend(upperNormal(u,end),b,.37+.63*ramp(.955,1,abs(u))));
}
function skin(batch,m,layout){
  const {n,arch,regions,station,stations,widths,endT,shoulder}=layout;
  function topPatch(nu,nv,coords){
    const point=(u,v,i,j)=>{
      const [a,s]=coords(u,v,i,j);
      return paintPoint(bonnet(a,s),-1000*s,1000*a);
    };
    batch.grid(m.paint,nu,nv,point,[0,1,0],(u,v,i,j)=>{
      const [a,s]=coords(u,v,i,j);
      const top=upperNormal(a,s),d=min(s-REAR,FRONT-s);
      if(d>.066)return top;
      return unit(blend(top,shoulderNormal(s>0,a),ramp(.066,0,d)));
    });
  }
  for(const front of [false,true]){
    topPatch(4*n,n,(u,v)=>{
      const q=u*2-1,s=glassFoot(front,q);
      return [GLASS*q,front?mix(s,FRONT,v):mix(REAR,s,v)];
    });
  }
  const skirt=[REAR,glassFoot(false,1),glassFoot(true,1),FRONT];
  const stationNearGlass=i=>i<=n?mix(skirt[0],skirt[1],i/n):i>=5*n?mix(skirt[2],skirt[3],i/n-5):mix(skirt[1],skirt[2],(i/n-1)/4);
  for(const side of [-1,1]){
    topPatch(n,6*n,(u,v,i,j)=>[side*widths[2*n+i],mix(stationNearGlass(j),stations[j],u)]);
    const fn=(s,t)=>flank(side,s,t);
    for(const [a,b,nz,curved] of regions){
      const coords=(u,v,i,j)=>{
        const s=station(a,b,u,curved),edge=bonnet(1,s)[1];
        const limit=(edge-(curved?tyreArch(s):archVertical))/(edge-sill(s));
        const t=j<=shoulder?limit*j/shoulder:mix(limit,1,(j-shoulder)/(n-shoulder));
        if(a===REAR||b===FRONT)return [s,mix(t,endT(s>0,j),ease(s>0?u:1-u))];
        return [s,t];
      };
      batch.grid(m.paint,nz,curved?shoulder:n,(...p)=>{
        const [s,t]=coords(...p);
        return paintSide(fn(s,t),side,s,t);
      },[side,0,0],(...p)=>differential(fn,...coords(...p),side));
    }
    // Deep, separately returned wheel lips and light-tight inner tubs.
    for(const axle of [-1.42,1.42]){
      const crownY=(x,z,y)=>min(y,bonnet(abs(x)/width(z),z)[1]-.014);
      const archP=(u,offset=0,painted=false)=>sideAt(side,...archProfile(axle,PI*u,offset),painted);
      const lip=(u,v)=>{
        const p=archP(u,v*.023,true);
        p[0]+=side*(.002+.010*sin((1-v)*PI*.63));
        return p;
      };
      batch.grid(m.paint,arch,4,lip,[side,0,0]);
      batch.grid(m.graphite,arch,3,(u,v)=>move(lip(u,0),-side*v*.034,-.006*sin(v*PI/2),0),[0,-1,0]);
      batch.grid(m.black,arch,4,(u,v)=>{
        const p=archP(u);
        p[0]=mix(p[0],side*.542,v);p[1]=crownY(p[0],p[2],p[1]+.002*sin(v*PI));return p;
      },[0,-1,0]);
      batch.grid(m.black,arch,2,(u,v)=>{
        const p=archP(u);return [side*.542,mix(-.325,crownY(.542,p[2],p[1]),v),p[2]];
      },[side,0,0]);
      for(const sign of [-1,1]){
        const s=axle+sign*archRadius;
        batch.grid(m.black,1,4,(u,v)=>[mix(sideAt(side,s,mix(sill(s),archVertical,v))[0],side*.542,u),mix(sill(s),archVertical,v),s],[0,0,-sign]);
        batch.grid(m.paint,2,4,(u,v)=>{
          const a=s+sign*u*.023;
          const p=move(sideAt(side,a,mix(sill(a),archVertical,v)),side*(.002+.010*sin((1-u)*PI*.63)),0,0);
          return paintSide(p,side,a,verticalFraction(a,p[1]));
        },[side,0,0]);
      }
    }
    // Join the rocker to the underside, including distinct opening returns.
    for(const [a,b,nz] of regions.filter(r=>!r[3])){
      const rocker=(s,v)=>move(flank(side,s,1),side*(.041*sin(PI*v)+.015*v),-.048*v,0);
      batch.grid(m.carbon,nz,4,(u,v)=>rocker(mix(a,b,u),v),[side,0,0]);
      for(const s of [a,b]){
        if(s===REAR||s===FRONT)continue;
        batch.grid(m.black,3,4,(u,v)=>blend(rocker(s,v),[side*.5,-.324,s],u),[0,0,s===a?-1:1]);
      }
      batch.grid(m.graphite,nz,3,(u,v)=>{
        const s=mix(a,b,u),p=flank(side,s,1);
        return [mix(p[0]+side*.015,side*.5,v),mix(p[1]-.048,-.324,v),p[2]];
      },[0,-1,0]);
    }
  }
}

const frontHead=.386,rearHead=.675,sideEnd=.615;
// The rain solver uses the same trimmed surface as all three mesh levels.
// On each pane v=0 is the lower seal. u increases towards body left on the
// front and rear screens and towards the B pillar on each side window.
export function glassPoint(pane,u,v){
  if(pane==='front')return roof(2*u-1,frontHead*v);
  if(pane==='rear')return roof(2*u-1,mix(1,rearHead,v));
  return lightwell(pane==='left'?1:-1,sideEnd*u,v);
}

function greenhouse(batch,m,lod){
  const n=[10,18,30][lod];
  // Matching trim curves give the windscreen, glazed roof and rear light
  // independent surfaces without blanking off the cabin from the inside.
  for(const [start,end,mat] of [[0,frontHead,m.glass],[frontHead,.397,m.piano],[.397,.663,m.piano],[.663,rearHead,m.piano],[rearHead,1,m.glass]]){
    batch.grid(mat,n*3,max(2,Math.round((end-start)*n*3)),(u,v)=>roof(2*u-1,mix(start,end,v)),[0,1,0]);
  }
  for(const t of [0,frontHead,rearHead,1])batch.pipe(m.black,steps(n*3,u=>roof(2*u-1,t)),.009,6);
  for(const side of [-1,1]){
    const sideTop=t=>roof(side,t);
    const pillar=t=>lightwell(side,t,0);
    for(const [mat,p,q] of [[m.glass,0,sideEnd],[m.piano,sideEnd,.639],[m.glass,.639,.764],[m.paint,.764,1]]){
      const g=batch.grid(mat,max(2,Math.round((q-p)*n*3)),8,(u,v)=>lightwell(side,mix(p,q,u),v),[side,0,0]);
      if(mat===m.paint)paintPanel(g,'pillar');
    }
    batch.pipe(m.piano,steps(n*3,t=>sideTop(t)),.018,8);
    paintPanel(batch.pipe(m.paint,steps(n*3,t=>move(sideTop(t),side*.006,.007,0)),.014,8),'rail');
    batch.pipe(m.black,steps(n*3,pillar),.011,6);
    batch.pipe(m.graphite,steps(n*3,t=>move(pillar(t),side*.011,0,0)),.0045,5);
    // The C pillar broadens into the rear buttress.
    paintPanel(batch.grid(m.paint,n,8,(u,v)=>{
      const p=lightwell(side,mix(.718,.784,u),v);
      p[0]+=side*.012*sin(PI*u);return p;
    },[side,0,0]),'pillar');
  }
}

export function ductStation(a,b){
  const tail=-.944+.051*(1-b)**4+.063*b**3;
  const s=mix(tail,.331,a);
  const lo=.194+.627*pow(max(0,sin(a*PI*.5)),.76);
  return [s,mix(lo,.924-.103*a,b)];
}
function sideDetail(batch,m,lod,side){
  const n=[16,28,40][lod];
  const gap=[.0046,.0034,.0032][lod];
  const surface=(s,t,d=gap)=>move(flank(side,s,t),d*side,0,0);
  const front=.793,rear=-.708;
  // The two door edges end at the air channel. Rounding the corners in
  // the surface parameterization keeps both lips attached at every LOD.
  const channel=ductStation;
  const duct=(a,b,extra=0)=>surface(...channel(a,b),gap+extra);
  const [jointX,jointT]=channel(.389,0);
  const upper=[
    ...steps(n,t=>surface(mix(jointX,rear,pow(t,.77)),jointT*(1-t))),
    ...steps(14,t=>move(bonnet(side*mix(GLASS,1,cos(t*PI/2)),mix(rear,-.77,t)),side*gap*(1-t),.002,0))
  ];
  const lower=[
    ...steps(14,t=>move(bonnet(side*mix(GLASS,1,sin(t*PI/2)),mix(.64,front,t)),side*gap*t,.0021,0)),
    ...steps(n,u=>surface(front+.019*sin(PI*u)-u**3*.111,u*.796)),
    ...steps(7,u=>surface(front-.111-.061*u,.796+.058*sin(u*PI*.5))),
    ...steps(n,u=>surface(mix(front-.172,.331,u),mix(.854,.821,u)))
  ];
  for(const line of [upper,lower])batch.pipe(lod===2?m.black:m.gap,line,[.0064,.0054,.00295][lod],6,line.length*2);
  // Closed return from the black recess to the lower carbon blade.
  batch.grid(m.piano,n,14,(u,v)=>duct(u,v,.002),[side,0,0]);
  batch.grid(m.black,n,10,(u,v)=>duct(u*.936,.066+.886*v,.006),[side,0,0]);
  for(let i=0;i<(lod?7:4);i++){
    const a=.042+i*(lod?.022:.042);
    batch.grid(m.graphite,3,12,(u,v)=>duct(a+.012*u+.039*v,.092+.813*v,.01+u*.02),[side,0,0]);
  }
  const blade=(u,v)=>{
    const a=duct(u,.976+.024*v,.006),h=sin(PI*u);
    return move(a,side*h*.112*v,-.036*h*v,0);
  };
  batch.grid(m.carbon,n,5,blade,[0,1,0]);
  paintPanel(batch.grid(m.paint,n,8,(u,v)=>{
    const [s,t]=channel(u,1),h=sin(PI*u),drop=ramp(0,.146,u)*ramp(1,.817,u);
    const p=surface(s,mix(t,.999,v*drop),gap+.006*(1-v));
    return move(p,side*.112*h*(1-ease(v)),-.036*h*(1-v),0);
  },[side,0,0]),'blade');
  batch.pipe(m.graphite,steps(n,t=>duct(t,0,.004)),.0043,5);
  // Flush handle.
  for(const [mat,diam,offset] of [[m.black,.011,.002],[m.graphite,.006,.011]]){
    batch.pipe(mat,steps(5,t=>surface(-.588+.179*t,.093-.011*t,offset)),diam,6);
  }
  // Rear-facing mirror pod with an edge indicator and dark cradle.
  const centre=[side*1.044,.285,.519];
  const stalk=bonnet(side*.869,.554);
  batch.pipe(m.graphite,[move(stalk,0,-.025,0),move(stalk,side*.035,.025,0),[side*.973,.247,.55],[side*1.015,.286,.541]],.022,8,15);
  batch.block(m.piano,stalk,.101,.029,.151,.014,[0,.28*side,0],2);
  const mirror=(u,v)=>{
    const a=u*PI*2,w=cos(PI*(v-.21)*.63);
    const x=.121*w*cos(a)-.027*v,y=.047*w*sin(a);
    return move(centre,side*x,y,.157*(v-.38)-x*(side>0?.27:.36)+y*.059);
  };
  batch.grid(m.piano,20,9,(u,v)=>mirror(.475+.55*u,.17+.83*v),[0,-1,0]);
  paintPanel(batch.grid(m.paint,16,9,(u,v)=>mirror(.025+.45*u,.17+.83*v),[0,1,0]),'mirror');
  // A shallow convex mirror aimed back towards the lane. Its reflections
  // come from the car's existing probe, so close objects have parallax error.
  batch.grid(m.mirror,28,6,(u,v)=>{
    const point=blend(mirror(u,.17),move(centre,0,0,-.033),v);
    point[2]-=.007*v*(2-v);
    return point;
  },[0,0,-1]);
  batch.pipe(m.piano,steps(27,u=>mirror(u,.17)),.006,6);
  batch.pipe(m.amber,steps(9,t=>move(mirror(.011,.25+.46*t),side*.001,0,0)),.0035,5);
}

function panelDetail(batch,m,lod,side){
  const n=[15,27,45][lod];
  const seam=(u,s)=>move(bonnet(side*u,s),0,lod?.0028:.004,0);
  const radius=[.0064,.0054,.003][lod],colour=lod===2?m.black:m.gap;
  batch.pipe(colour,[
    ...steps(n,t=>seam(mix(.536,.602,t),mix(2.163,glassFoot(true,.602/GLASS),t))),
    ...steps(6,t=>seam(mix(.602,.805,t),glassFoot(true,mix(.602,.805,t)/GLASS)))
  ],radius,6);
  batch.pipe(colour,steps(n,t=>seam(.536*t,2.185-.022*t*t)),radius,6);
  batch.pipe(colour,steps(n,t=>seam(mix(.553,.586,t),mix(glassFoot(false,.553/GLASS),-2.235,t))),radius,5);
  // Narrow louvres on top of the rear haunch.
  for(let i=0;i<(lod?6:4);i++){
    const s=-1.947+.045*i;
    batch.grid(m.black,8,2,(u,v)=>seam(mix(.668,.828,u),s+.083*u+.03*v),[0,1,0]);
    batch.grid(m.graphite,8,2,(u,v)=>move(seam(mix(.668,.828,u),s+.083*u+.016*v),0,.003+.005*sin(PI*u)*v,0),[0,1,0]);
  }
}

function lamps(batch,m,lod,side){
  const n=[18,29,44][lod],segments=[10,18,28][lod];
  const point=(t,f,h=0)=>{
    const u=mix(.455,.938,t);
    const span=.009+.205*pow(max(0,sin(t*PI)),.72);
    return move(bonnet(side*u,lampCentre(t)-span*f),0,h,0);
  };
  const dome=(u,v)=>.008+.039*pow(max(0,sin(PI*u)*sin(PI*v)),.68);
  // The black seat suppresses glare from the reflector well. A convex
  // cover and a separate seal carry the specular edge over the optics.
  batch.grid(m.black,n,7,(u,v)=>point(u,v,.005),[0,1,0]);
  batch.grid(m.lens,n,10,(u,v)=>point(u,v,dome(u,v)),[0,1,0]);
  const edge=h=>[...steps(n,u=>point(u,0,h)),...steps(n,u=>point(1-u,1,h))];
  batch.pipe(m.piano,edge(.005),.006,6,2*n+2,true);
  if(lod)batch.pipe(m.graphite,edge(.009),.0024,5,2*n+2,true);
  // Three recessed projector cells with a stepped barrel, a rolled
  // reflector rim and an independently switched convex emitter.
  for(const [i,t] of [.32,.444,.565].entries()){
    const p=point(t,.462+.012*i,.0125),rot=[-.699+.067*i,side*.06,0];
    const shell=(mat,section)=>batch.add(mat,turn(section,'z',segments),p,rot);
    shell(m.graphite,[[.024,-.016],[.027,.003],[.025,.007],[.021,.008],[.016,.002],[.014,.003]]);
    shell(m.metal,[[.023,.007],[.022,.009],[.020,.009],[.018,.006]]);
    shell(m.emitter,[[.015,.004],[.012,.008],[.006,.011],[0,.0115]]);
  }
  // Two separate tapered light guides. Their side faces keep the running
  // lights legible across the bonnet at a low three-quarter angle.
  const guide=(start,length,f,span)=>{
    const led=(u,v)=>{
      const t=start+length*u,k=f(u)+span*(v-.5);
      return point(t,k,min(dome(t,k)-.002,.008+(.011+.004*sin(PI*v))*sin(PI*u)**.45));
    };
    batch.grid(m.whiteLight,n,3,led,[0,1,0]);
    for(const v of [0,1])batch.grid(m.whiteLight,n,1,(u,q)=>move(led(u,v),0,-.005*q,0),[0,0,1]);
  };
  guide(.017,.894,u=>.142+.05*pow(u,4),.109);
  guide(.056,.822,u=>.841-.586*pow(u,6),.088);
  for(let j=0;j<(lod?5:3);j++){
    const t=.648+j*(lod?.03:.056);
    batch.grid(m.graphite,2,4,(u,v)=>point(t+.011*u+.03*v,.302+v*(.269-.036*j),.007+.008*u),[0,1,0]);
  }
  batch.grid(m.amber,6,2,(u,v)=>point(.883+.097*u,.47+.236*v,.012),[0,1,0]);
}

// A stamped centre grille. Share the projected depth of the intake
// opening and preserve the same cell spacing on all three mesh levels.
function screen(batch,m,lod,inset){
  const cells=13,rows=5;
  for(let row=0;row<rows;row++){
    const odd=row%2;
    for(let i=0;i<cells+odd;i++){
      batch.grid(m.graphite,6,lod?2:1,(u,v)=>{
        const a=u*2*PI,r=1-.126*(lod?min(1,2*v):v);
        const x=clamp((i+(1-odd)*.5+sin(a)*r/sqrt(3))/cells);
        const t=.048+.904*(1+1.5*row-cos(a)*r)/(1.5*(rows-1)+2);
        const depth=lod&&v===1?-.002:.009+.002*v;
        return inset((.553-.095*t)*x,t,depth);
      },[0,0,1]);
    }
  }
}

function ends(batch,m,lod,front,layout){
  const n=[20,34,50][lod],sign=front?1:-1;
  const {widths,rows}=layout,last=widths.length-1;
  const split=widths.findIndex(w=>w>=(front?.935:.955)),rim=widths[split];
  for(const side of [-1,1]){
    const surface=(u,t,d=0)=>move(cap(front,side*u,t),0,0,d*sign);
    const inset=(u,v,d=0)=>{
      const [,a,b]=opening(front,u);
      return surface(u,mix(a,b,v),d);
    };
    function strip(mat,row,start=0,end=last){
      const coords=(v,i)=>{
        const w=widths[start+i],c=opening(front,w);
        return [w,mix(c[row],c[row+1],v)];
      };
      batch.grid(mat,end-start,rows[row],(u,v,i)=>{
        const [w,t]=coords(v,i);
        const depth=row===1&&mat===m.black?-.05*ramp(0,.18,v)*ramp(1,.82,v)*ramp(rim,rim-.116,w):0;
        const p=surface(w,t,depth);
        return mat===m.paint?paintEnd(p,front,side*w,t):p;
      },[0,0,sign],(u,v,i)=>{
        const [w,t]=coords(v,i),a=side*w;
        const normal=bumperNormal(front,a,t);
        if(t>.14)return normal;
        return unit(blend(normal,shoulderNormal(front,a),ramp(.14,0,t)));
      });
    }
    strip(m.paint,0);strip(m.paint,2);strip(m.paint,1,split);strip(m.black,1,0,split);
    for(const v of [0,1])batch.pipe(m.graphite,steps(2*n,u=>inset(rim*u,v,.006)),.008,6);
    // A painted return reaches around each corner, with a bevel on the
    // underside that carries the reflected horizon into the sill.
    const splitter=(u,v)=>{
      const p=surface(u,1);
      return move(p,side*u*(.041*sin(v*PI)+.015*v),-.048*v,sign*(.035+.052*bell(u,.794,.209))*sin(v*PI*.75)*(1-ramp(.87,1,u)));
    };
    batch.grid(m.carbon,last,4,(u,v,i)=>splitter(widths[i],v),[0,0,sign]);
    batch.grid(m.graphite,last,2,(u,v,i)=>blend(splitter(widths[i],1),[side*.54*widths[i],-.321,sign*1.84],v),[0,-1,0]);
    if(front){
      // Inset corner intake with folded blades.
      const lip=(u,v,d)=>inset(.598+.305*u-.095*(.08+.854*v)*(1-u),.08+.854*v,d);
      screen(batch,m,lod,inset);
      for(let i=0;i<3;i++){
        const vane=(u,v)=>lip(u,.194+.255*i+.071*v+.055*u,.001+.023*sin(PI*v*.52)*ramp(0,.15,u));
        batch.grid(m.graphite,17,3,vane,[0,1,0]);
        if(lod)batch.pipe(m.graphite,steps(17,u=>vane(u,1)),.0038,5);
      }
      const arch=(u,v)=>{
        const roll=ramp(0,.082,v)*ramp(1,.918,v);
        return inset(mix(.54,.602,u)-.095*v,v,.001+(.014+.026*sin(u*PI))*roll);
      };
      paintPanel(batch.grid(m.paint,7,n,arch,[0,0,1]),'vane');
      for(const u of [0,1])batch.grid(m.graphite,n,1,(v,t)=>move(arch(u,v),0,0,-.041*t),[2*u-1,0,0]);
      batch.grid(m.graphite,8,n,(u,v)=>inset(mix(.858,rim,u),v,.002+.053*sin(u*PI)*sin(v*PI)**.54),[0,0,1]);
    }else{
      const light=(u,v,d)=>{
        const t=.105+.026*u*u-.054*bell(u,.77,.16)+.048*pow(u,8);
        return surface(.986*u,t+v*(.032+.036*ramp(.42,.89,u)),d);
      };
      batch.grid(m.piano,2*n,5,(u,v)=>light(u,v*2.65-.54,.012),[0,0,-1]);
      batch.grid(m.redLens,2*n,4,(u,v)=>light(u,v*1.53-.08,.017),[0,0,-1]);
      batch.grid(m.tailLight,2*n,3,(u,v)=>light(u,.61*v,.021),[0,0,-1]);
      batch.grid(m.tailLight,n,2,(u,v)=>light(.572+.406*u,1.31+.226*v,.021),[0,0,-1]);
      for(let k=0;k<8;k++){
        batch.grid(m.redLens,3,2,(u,v)=>light(.627+.038*k+.018*u+.015*v,.62+.59*v,.021),[0,0,-1]);
      }
      for(let k=0;k<5;k++){
        const f=.742+.044*k;
        // Keep the blades recessed behind the lamp bezel at grazing angles.
        const fin=(u,v)=>inset(f+.014*u-.072*v,v,(.045*u-.026)*sin(PI*v)**.73);
        batch.grid(m.graphite,2,12,fin,[0,0,-1]);
        if(lod)batch.pipe(m.graphite,steps(14,v=>fin(1,v)),.0033,5);
      }
      paintPanel(batch.grid(m.paint,6,n,(u,v)=>inset(mix(.665,.718,u)-.077*v,v,.001+.05*sin(u*PI)*sin(v*PI)**.68),[0,0,-1]),'vane');
      // A diffusing rear floor, six vertical fences and corner reflectors.
      for(const x of [.105,.36,.632]){
        const edge=(u,v)=>[side*(x+.017*u),-.303-.054*u-(.049+.052*u)*v,-1.89-.379*u+.019*v+.187*x*x];
        batch.grid(m.carbon,5,2,edge,[side,0,0]);
        batch.pipe(m.graphite,[edge(0,1),edge(1,1),edge(1,0)],.008,6);
      }
      batch.grid(m.redLens,12,2,(u,v)=>surface(.74+.193*u,.919+.026*v,.008),[0,0,-1]);
    }
  }
}

export function makeBody(parent,m,lod){
  const shell=node(parent,'02 / monocoque');
  const batch=new Batch(shell,'Shell',mat=>mat===m.paint||mat===m.piano||mat===m.black);
  const layout=chart(lod);
  skin(batch,m,layout);
  greenhouse(batch,m,lod);
  for(const side of [-1,1]){
    panelDetail(batch,m,lod,side);
    sideDetail(batch,m,lod,side);
    lamps(batch,m,lod,side);
  }
  ends(batch,m,lod,true,layout);ends(batch,m,lod,false,layout);
  batch.finish();
  return shell;
}
