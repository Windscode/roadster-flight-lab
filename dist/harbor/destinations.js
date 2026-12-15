import {courtPost,monument,theatreSeat,tidalPaving} from './tidal-plaza.js';
import {accessRamp,pontoons,pumpHouse,quay,quayRail} from './quayside.js';
import {gardenArrival,gardenFittings,gardenGlass,poolEdge,winterGarden} from './promenade.js';
import {buildLandscape} from './landscape.js';
import {LANDMARK_WATER_VOLUMES} from '../city-landmarks.js';
import {inset,surface,stripe} from './streets.js';
import {stationRegion} from './inlay.js';
import {slattedRail} from './districts.js';
import {buildFurniture} from './furniture.js';
import {frame,halfPi,TAU,pose,stone,deck,steel,light,timber,nightStrip} from './mesh-kit.js';

const iron=0x1f303d,zinc=0x82949d,bronze=0xaf6646,warm=0xffbf70,cool=0x46e2ee;
const mass={layer:'mass',...stone},metal={layer:'mass',...steel};
const tile={layer:'mass',...deck},fine={layer:'detail',...steel},bar={layer:'street',...steel};
const timberDeck={layer:'structure',...timber};
function pool(k,w) {
  const {minX,maxX,minZ,maxZ,surfaceY:y}=w;
  const f=frame([(minX+maxX)/2,y,(minZ+maxZ)/2]);
  surface(k,f,maxX-minX,maxZ-minZ,0,0x177283,{layer:'mass',material:'water'});
  for(const s of [-1,1]){
    const x=s===1?maxX:minX,z=s===1?maxZ:minZ;
    k.block([x,y+.22,(minZ+maxZ)/2],[.13,.12,maxZ-minZ],cool,0,nightStrip(2.63));
    k.block([(minX+maxX)/2,y+.22,z],[maxX-minX,.12,.13],warm,0,nightStrip(2.19));
  }
}
// Compact quay launches use removable flush hatches, rubbing strips and
// a timber walk-around deck. The moored hull is the only collision body.
function launch(k,g) {
  const f=pose(g),[w,h,l]=g.size,t=h/2,q=g.quaternion;
  function piece(x,y,z,a,b,c,col,opts=metal){k.block(f(x,y,z),[a,b,c],col,q,opts);}
  piece(0,-.024,0,w,h-.048,l,iron);
  piece(0,t-.041,0,w-.057,.082,l-.042,0xc5c5b4);
  const tip=(x,z)=>f(x,t+.006,z);
  for(const s of [-1,1]){
    piece(s*(w/2-.067),.08,0,.169,.511,l-.082,0xe2dfcd);
    piece(s*w/2,-.139,0,.093,.134,l-.034,bronze);
    piece(s*(w/2-.043),t-.063,0,.106,.149,l,iron);
    piece(s*(w/2-.11),t+.003,-.94,.034,.021,l*.58,cool,nightStrip(2.38));
    piece(0,t-.075,s*(l/2-.051),w,.187,.102,iron);
    const x=s*(w*.5+.034);
    piece(x,.129,0,.046,.311,10.43,iron);
    for(let i=0;i<8;i++){
      const z=-4.52+i*1.29;
      piece(x+s*.026,.127,z,.047,.172,1.01,i%4?0x406274:0xffaf49,steel);
      if(i%2)piece(x+s*.044,.046,z-.61,.068,.694,.174,iron,bar);
    }
    piece(0,.043,s*(l*.5+.026),2.75,.361,.072,bronze);
    for(let i=0;i<6;i++)piece((i-2.5)*.426,.079,s*(l*.5+.068),.317,.193,.069,iron);
    for(let j=0;j<3;j++)piece(x+s*.017,.113,5.34+.173*j,.051,.247,.09,0xc9572e,steel);
    for(const sign of [-1,1]){
      const x=sign*(w/2-.318),z=s*(l/2-.512);
      piece(x,t+.033,z,.167,.064,.34,zinc);
      piece(x,t+.067,z,.089,.051,.402,iron);
    }
    k.panel([tip(s*.29,4.93),tip(s*.36,5.57),tip(s*1.15,4.81)],0xef6021,metal);
  }
  for(let i=0;i<17;i++)piece((i-8)*.149,t+.006,-.15,.142,.019,l*.808,0x956540,timberDeck);
  for(let i=0;i<3;i++){
    const z=-2.99+i*2.93;
    piece(0,t+.027,z,1.875,.033,2.71,iron);
    piece(0,t+.047,z,1.73,.023,2.53,0x28516c);
    for(const side of [-1,1]){
      piece(side*.94,t+.052,z,.083,.081,2.61,zinc,steel);
      for(let j=0;j<4;j++)piece(side*.954,t+.093,z-.87+.58*j,.129,.039,.196,iron,bar);
    }
    for(let j=-2;j<=2;j++)piece(0,t+.06,z+j*.423,1.72,.019,.035,zinc,bar);
  }
  for(const s of [-1,1]){
    piece(s*.66,t+.006,-5.292,1.11,.057,.671,iron);
    for(let j=0;j<5;j++)piece(s*.66,t+.041,-5.53+.12*j,1.01,.034,.047,zinc,steel);
    piece(s*1.31,t+.052,5.68,.106,.093,.23,s<0?0xff4926:0x43ff9e,light(3.31));
  }
}
function serviceCrane(k,g) {
  const f=pose(g),[w,h,d]=g.size,q=g.quaternion;
  const part=(x,y,z,a,b,c,tint,opts=steel)=>k.block(f(x,y,z),[a,b,c],tint,q,opts);
  const safety=0xff9246;
  part(0,0,0,w,h,d,0xde7232,metal);
  if(g.id.endsWith('-boom')){
    // The winch is stowed in the end of the real box girder. Strengthening
    // webs and inspection lanes follow its pitch, clear of the open water.
    for(const s of [-1,1]){
      const x=s*w/2;
      part(x,0,0,.043,h-.29,d-.18,iron,metal);
      part(x,-h*.372,0,.074,.07,d-.31,safety);
      for(let j=0;j<16;j++){
        const z=d*(j/16-.5),rise=j%2===1?1:-1;
        k.beam(f(x+s*.043,rise*.567,z+.051),f(x+s*.043,-rise*.567,z+d/16-.051),.084,safety,steel);
        if(j%2)part(x+s*.068,0,z,.053,h-.093,.129,bronze);
      }
      part(s*.47,-h/2,0,.089,.11,d-.21,iron);
      for(const a of [-1,1])part(s*.48,h*.387,a*(d*.5+.016),.17,.138,.067,0xff4d29,light(2.58));
    }
    part(0,-h/2,-d*.416,.77,.081,3.06,iron);
    for(let j=0;j<11;j++)part(0,-h/2-.048,-d*.451+j*.215,.63,.066,.109,bronze);
  }else if(g.id.includes('-leg-')){
    for(const s of [-1,1]){
      part(s*w/2,0,0,.025,h,.62,iron);
      part(s*w/2,0,.181,.048,h,.075,safety);
      for(let j=0;j<5;j++)part(s*(w*.5+.034),h*(-.427+.186*j),0,.059,.326,d-.04,safety);
      part(0,h*.261,-d*.5,w-.33,h*.43,.043,iron);
      for(let j=0;j<6;j++)part(0,h*.098+j*.754,-d*.5-.044,w-.44,.179,.059,0xf4cc73);
      part(0,h*-.36,s*d*.5,w-.071,.452,.123,iron);
    }
  }else{
    for(const s of [-1,1])part(0,0,s*d/2,w-.3,h-.142,.089,bronze);
    for(let j=0;j<12;j++)part((j-5.5)*.94,.067,-d*.5-.052,.824,h*.618,.065,j%3?iron:0x405764);
  }
}
// Furled canvas and the channel lights follow each physical mast including
// its own footing. The ramp and the air between masts remain unobstructed.
function sail(k,g){
  const f=pose(g),h=g.size[1],anchor=g.id.includes('-anchor-');
  const t=+g.id.split('-')[3],tint=t%2?cool:warm;
  const ring=(r,y,d,c,opts=bar)=>k.block(f(0,y,0),[r,d,r],c,0,{shape:'rod',...opts});
  k.block(g.position,g.size,bronze,g.quaternion,metal);
  ring(.39,-h/2+.062,.12,iron);
  ring(.314,-h/2+.34,.48,zinc);
  ring(.327,-h/2+.61,.061,tint,nightStrip(2));
  if(anchor){
    k.block(f(0,h*.17,.109),[.126,h*.56,.034],tint,0,light(1.78));
    for(const s of [-1,1]){
      ring(.295,s*h*.437,.123,iron);
      k.block(f(s*.109,h*.23,0),[.04,h*.44,.122],tint,0,nightStrip(2.69));
    }
  }else{
    const point=(j,y,r)=>f(Math.cos(TAU*j/10)*r,y,Math.sin(TAU*j/10)*r);
    for(let j=0;j<10;j++)k.panel([
      point(j,-1.55,j%2?.222:.171),point(j+1,-1.55,j%2?.171:.222),
      point(j+1,h/2-.11,.134),point(j,h/2-.11,.134)],j%2?0xd37548:0xeadfc7,bar);
    for(const y of [-1.57,1.64,h/2-.12])ring(.386,y,.099,tint,nightStrip(2.05));
    k.emit(f(0,-h/2,0),tint,11,.91);
  }
}
function waterCourt(k,atlas) {
  // The lintel is half a metre tall. Set type in one row so the two
  // languages and route number keep their proportions under the canopy.
  k.block([-430,6.14,-434.48],[6.81,.556,.053],iron,0,steel);
  const part=(x,w,t)=>k.sign([-430+x,6.14,-434.449],w,.495,0,t,{glow:1.14,layer:'structure'});
  const tile=atlas.tiles.node6.uv;
  part(-2.52,.492,stationRegion(tile,6,6,119,122));
  part(-.89,2.079,stationRegion(tile,132,10,386,76));
  part(1.634,2.356,stationRegion(tile,136,73,332,115));
  for(const s of [-1,1]){
    const x=-430+s*9.6;
    k.block([x,1.034,-438],[.69,1.971,1.08],iron,0,steel);
    for(let i=0;i<4;i++)k.block([x,.65+i*.281,-437.446],[.603,.126,.059],i%2?bronze:warm,0,bar);
    k.block([x,3.949,-437.47],[.147,3.191,.106],cool,0,nightStrip(2.36,'structure'));
    const y=-430+s*6.51;
    k.block([y,6.148,-434.49],[5.79,.119,.043],iron,0,steel);
    for(let i=0;i<14;i++)k.block([y-.33*s+i*.088*s,6.148,-434.449],[.042,.292,.042],i%2?warm:bronze,0,bar);
    k.block([y-s*1.773,6.148,-434.452],[1.655,.061,.032],cool,0,nightStrip(1.96));
  }
  k.block([-443,4.29,-432.65],[.37,8.28,.05],cool,0,nightStrip(2.64));
  for(const s of [-1,1]) {
    for(let j=0;j<5;j++) {
      const x=-430+s*(1+j*1.95);
      k.block([x,6.39,-438],[.17,.052,6.68],zinc,0,steel);
      k.block([x,6.35,-439.85],[.079,.033,2.83],warm,0,light(2.61));
    }
    k.lamp('quay-entry-'+s,[-430+s*5,5.74,-436],[-430+s*3,.12,-430],0xffce84,573);
    for(let i=0;i<4;i++)stripe(k,frame([-430,0,-426]),s*(7.84+2.26*i),0,.13,6.2,0xffc777);
  }
  for(const s of [-1,1]){
    const x=-523+s*4;
    k.block([x,11.72,-471.338],[.81,15.52,.069],iron,0,steel);
    for(let i=0;i<14;i++)k.block([x,4.49+i*1.106,-471.293],[.71,.103,.058],zinc,0,steel);
    k.block([x,20.24,-470.757],[3.47,.817,.073],iron,0,metal);
    for(let j=0;j<4;j++)k.block([x+(j-1.5)*.811,20.24,-470.707],[.661,.663,.036],0x79b8cb,0,nightStrip(1.67));
  }

}
function conservatory(k,atlas) {
  winterGarden(k);gardenArrival(k);
  for(const x of [-560,-428,-324]){
    const a=frame([x,0,279]);
    for(const s of [-1,1])stripe(k,a,s*5.69,0,.12,165,0xebe0c4,'structure');
  }
  for(const z of [190,368]) {
    const p=frame([-440,0,z],halfPi);
    for(const s of [-1,1])for(const u of [-57,59])stripe(k,p,s*5.72,u,.135,113,0xf4e2ba,'structure');
  }
  // The garden launch point lies directly between the entry piers.
  // Its legend is embedded in the paving so the whole ascent stays open.
  inset(k,atlas.tiles.node8,[-400,0,166.45],Math.PI,9.89,7.96);
  for(const x of [-416,-384]){
    for(const s of [-1,1]){
      k.block([x+s*.642,3.61,173.076],[.127,6.72,.082],0xcbf597,0,nightStrip(2.2));
      for(let i=0;i<5;i++)k.block([x,3.06+i*.573,174+s*.913],[.86,.174,.074],0x24574d,0,steel);
    }
  }
  // The ribs sit on the end points of the physical chords. The shallower
  // arc between ribs is generated by gardenGlass within each collision box.
  const glasshouse=(i,z,offset=0)=>[-493+(22+offset)*Math.cos(i*Math.PI/24),3+(22+offset)*Math.sin(i*Math.PI/24),z];
  for(let i=0;i<24;i++) {
    for(let j=0;j<=10;j++) {
      const z=237+8.2*j;
      k.tube(glasshouse(i,z),glasshouse(i+1,z),.197,bronze,{...steel,layer:'mass'});
      if(i%2===0&&j<10){
        k.tube(glasshouse(i,z),glasshouse(i,z+8.2),.138,zinc,steel);
        if(j%2===1)k.tube(glasshouse(i,z),glasshouse(i+2,z+8.2),.061,iron,bar);
      }
    }
    if(i%3===0)k.tube(glasshouse(i,237,.072),glasshouse(i,319,.072),.089,0x93f3c1,nightStrip(2.64));
  }
  for(let j=0;j<10;j++){
    const z=240+8.2*j;
    for(let i=8;i<16;i++)k.tube(glasshouse(i,z,-.089),glasshouse(i+1,z,-.089),.098,0xaedfc9,nightStrip(1.84));
    k.emit([-493,.08,z],0x85d8b7,20,1.29);
  }
  for(const x of [-425,-379])for(let z=251;z<343;z+=12){
    k.block([x,.033,z],[.46,.056,6.2],cool,0,nightStrip(1.74));
    k.emit([x,0,z],0x77dcec,6,.49);
  }
}
function tidal(k,atlas) {
  tidalPaving(k);
  for(const x of [-52,52]){
    const p=frame([x,0,220]);
    for(const s of [-1,1])stripe(k,p,s*5.69,0,.12,105,0xf2dcaa,'structure');
  }
  for(const x of [-40,40]){
    const p=frame([x,0,183]);
    for(const s of [-1,1]){
      for(const z of [-7,7]){
        k.block(p(s*6,2.46,z),[.263,3.67,.263],bronze,0,steel);
        k.block(p(s*6,4.21,z),[.292,.35,.292],warm,0,light(2.31));
      }
      stripe(k,p,s*6,0,.076,13.58,warm,'structure',.91);
      for(let i=-3;i<=3;i++)stripe(k,p,s*5.37,i*1.78,.76,.173,zinc,'street');
    }
    inset(k,atlas.tiles.node7,p(0,0,-4.52),Math.PI,7.36,4.94);
    k.emit([x,0,183],warm,11,1.21);
  }
  for(const s of [-1,1])k.emit([s*5,.72,224],s>0?0xff6b39:0x40dcfb,24,1.49);
  for(let j=0;j<8;j++){
    const x=-19+j*5.45;
    k.block([x,1.08,203.72],[3.27,.08,.18],j%2?warm:cool,0,nightStrip(2.42));
    k.emit([x,0,203],j%2?warm:cool,7,.59);
  }
}
function helix(k,g) {
  // Each segment's long axis is local Y. The physical chord includes its
  // twist, so a radial ribbon drawn from the centre line alone is too narrow.
  const f=pose(g),[w,h,d]=g.size,blue=g.id.includes('helix-1-');
  const color=blue?0x40dcfb:0xff6b39;
  k.block(g.position,g.size,blue?0x6c97a8:0xb97845,g.quaternion,metal);
  for(const s of [-1,1]){
    const u=s*w*.5,v=s*d*.5;
    k.block(f(u,0,v),[.107,h,.107],color,g.quaternion,light(3.6,'mass'));
    k.block(f(u,0,-v*.73),[.09,h,.074],iron,g.quaternion,metal);
    k.block(f(u,0,-v*.48),[.057,h,.052],color,g.quaternion,light(1.91,'structure'));
    k.block(f(0,0,v),[w*.74,h*.88,.061],blue?0x37657a:0x713724,g.quaternion,steel);
    k.block(f(0,0,v+s*.027),[w*.66,.066,.034],zinc,g.quaternion,steel);
  }
}
export function buildDestinations(k,geometry,atlas) {
  buildFurniture(k,geometry,atlas);
  for(const g of geometry) {
    if(k.parts.has(g.id))continue;
    if(g.kind!=='landmark')throw Error('Unhandled urban fixture '+g.id);
    const {id,size,position:p,quaternion:q}=g;
    if(id.includes('-helix-'))helix(k,g);
    else if(id.includes('-rail-')||id.includes('quay-approach'))slattedRail(k,g,true);
    else if(id.includes('glasshouse-glass'))gardenGlass(k,g);
    else if(id.includes('electric-launch'))launch(k,g);
    else if(id.includes('crane-'))serviceCrane(k,g);
    else if(id.includes('sail-'))sail(k,g);
    else if(id.includes('pergola-')||id.includes('glasshouse-column'))k.block(p,size,bronze,q,metal);
    else if(/pontoon-(pile|bollard)/.test(id))k.block(p,size,zinc,q,metal);
    else if(id.includes('pontoon')||id.includes('skywalk-')||id.includes('garden-stair'))k.block(p,size,0x986e4e,q,timberDeck);
    else {
      const color=id.includes('monument-base')?iron:id.includes('quay-entry')?0x4e6266:id.includes('quay')?0xa49988:0xc2b8a4;
      k.block(p,size,color,q,size[1]>.8?mass:tile);
      if(size[1]>.4)k.shade(p,size[0],size[2],.63,1.6);
    }
    if(id.includes('-pool-')||id.includes('-canal-'))poolEdge(k,g);
    else if(id.includes('quay-water-rail-'))quayRail(k,g);
    else if(id.includes('-pontoon-'))pontoons(k,g);
    else if(id.endsWith('pump-station'))pumpHouse(k,g);
    else if(id.endsWith('quay-access-ramp'))accessRamp(k,g);
    else if(/quay-(north|south|west|east)$/.test(id))quay(k,g);
    if(id.includes('garden-')||id.includes('glasshouse-'))gardenFittings(k,g);
    else if(id.includes('theatre-seat-'))theatreSeat(k,g);
    else if(id.includes('monument-base'))monument(k,g);
    else if(id.includes('-pergola-post-'))courtPost(k,g);
    k.cover(g);
  }
  for(const w of LANDMARK_WATER_VOLUMES)pool(k,w);
  buildLandscape(k,LANDMARK_WATER_VOLUMES);
  waterCourt(k,atlas);conservatory(k,atlas);tidal(k,atlas);
}
