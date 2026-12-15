import {add,pose,light,rng,steel,street,timber,TAU} from './mesh-kit.js';
import {tree,planter} from './planting.js';

const iron=0x1f2c34,alloy=0x7d8990,cedar=0xad7241,cream=0xe2d6c5;
const metal={layer:'street',...steel};
const fine={layer:'detail',...steel};
const boards={layer:'street',...timber};
const round={layer:'street',shape:'rod',...steel};

// The old market has a 12 cm sidewalk and the two civic courts open
// directly on the 8 m terrace. Use the authored base, not the road datum.
function footing(g){
  if(g.id.startsWith('street-court'))return 8;
  if(g.id.startsWith('street-connector-')&&g.position[0]>-100)return 0;
  if(g.id.startsWith('street-terrace-'))return 8.12;
  return .12;
}
function plinth(k,g){
  const [w,h,d]=g.size,y=g.position[1]-h*.5,gap=y-footing(g);
  if(gap>.001)k.block(add(g.position,[0,-(h+gap)*.5,0]),[w-.086,gap,d-.058],iron,g.quaternion,metal);
}

// The plaza has thin seat plates whereas the market uses closed furniture
// plinths. Only plinths get high backs. A thin plate is an open stool.
function seat(k,g,wideBench) {
  const [w,h,d]=g.size,f=pose(g);
  const turn=wideBench&&d>w,width=turn?d:w,depth=turn?w:d;
  const solid=h>.5,base=solid?-h/2:-Math.min(.55,g.position[1]);
  const seatY=solid?base+.467:0,thick=solid?.107:h;
  const at=(x,v,z)=>turn?f(z,v,x):f(x,v,z);
  function piece(x,v,z,dx,dy,dz,c,o){k.block(at(x,v,z),turn?[dz,dy,dx]:[dx,dy,dz],c,g.quaternion,o);}
  if(solid){
    plinth(k,g);
    piece(0,base+.197,0,width-.021,.396,depth-.012,iron,metal);
    const height=h/2-seatY;
    piece(0,seatY+height/2,-depth*.37,width,height,depth*.26,iron,metal);
    // Side cheeks frame the slatted timber and follow the seat envelope.
    for(const s of [-1,1])piece(s*(width/2-.021),seatY+height/2,0,.042,height,depth,alloy,metal);
    for(let j=0;j<4;j++)piece(0,seatY+height*(j+.5)/4,-depth*.22,width-.096,height*.21,.052,cedar,boards);
  }else{
    for(const s of [-1,1])piece(s*width*.42,base/2,0,.071,-base,depth*.89,iron,metal);
  }
  for(let j=0;j<5;j++)piece(0,seatY,depth*(j-2)*.2,width,thick,depth*.194,cedar,boards);
  k.shade(g.position,w,d,.61,wideBench?1.01:.56);
}
function table(k,g) {
  const [w,h,d]=g.size,f=pose(g),solid=h>.5;
  // The full-depth market table is a fixed, rectangular service cabinet.
  if(solid){
    plinth(k,g);
    k.block(f(0,-.054,0),[w-.024,h-.108,d-.024],iron,g.quaternion,metal);
    for(const s of [-1,1]){
      k.block(f(s*(w*.5-.009),-.058,0),[.034,h*.72,d-.14],alloy,g.quaternion,metal);
      k.block(f(s*(w*.5+.01),.094,0),[.038,.043,d-.20],iron,g.quaternion,fine);
    }
  }else{
    k.block(f(0,-.383,0),[.083,.776,.083],alloy,g.quaternion,round);
    k.block(f(0,-.766,0),[w*.51,.092,d*.51],iron,g.quaternion,round);
  }
  const top=solid?.114:h;
  k.block(f(0,(h-top)*.5,0),[w,top,d],cedar,g.quaternion,boards);
  for(const s of [-1,1]) {
    k.block(f(s*.16,h/2+.059,-.04),[.081,.109,.081],cream,0,{shape:'pot',...fine});
    k.block(f(s*.17,h/2+.012,-.035),[.143,.016,.143],alloy,0,{shape:'rod',...fine});
  }
  k.shade(g.position,w,d,.66,.71);
}
function parasol(k,g) {
  // Only the mast is solid. Store the fabric furled around that mast.
  const p=g.position,top=g.size[1]/2;
  k.tube(add(p,[0,-top,0]),add(p,[0,top,0]),.099,alloy,metal);
  const f=(i,h,rad)=>add(p,[Math.cos(i*TAU/12)*rad,h,Math.sin(i*TAU/12)*rad]);
  for(let j=0;j<12;j++){
    const color=j%2?cream:0xfb5e34;
    const pleat=i=>f(i,-.183+.033*(i%2),i%2?.178:.146);
    const band=i=>f(i,.353,.081);
    k.panel([f(j,top-.078,0),band(j+1),band(j)],color,street);
    k.panel([band(j),band(j+1),pleat(j+1),pleat(j)],color,street);
  }
  k.block(add(p,[0,.353,0]),[.178,.062,.178],cedar,0,round);
  k.shade(p,.44,.44,.43,.73);
}
function kiosk(k,g,atlas) {
  const f=pose(g),[w,h,d]=g.size,q=g.quaternion;
  const r=rng(8751+g.position[0]*41+g.position[2]*211);
  const id=[2,4,8,23][Math.floor(r()*4)],tint=atlas.shopColors[id];
  const yaw=2*Math.atan2(q[1],q[3]),top=h/2;
  const base=footing(g)-g.position[1],radius=(-top-base)*.436;
  const part=(x,y,z,a,b,c,color,opts=metal)=>k.block(f(x,y,z),[a,b,c],color,q,opts);
  // Low pushcarts occupy one closed 3.65 x 0.90 x 0.78 m body each.
  // Drawers and cold-plate inserts replace tall unsupported shop awnings.
  part(0,-.03,0,w-.054,h-.06,d-.022,iron);
  part(0,top-.041,0,w,.082,d,cedar,boards);
  for(const s of [-1,1]){
    part(s*(w/2-.019),-.011,0,.041,h-.027,d-.043,alloy);
    part(s*(w/2-.51),-.006,d*.487,.891,.569,.049,tint);
    part(s*(w/2-.139),-.117,0,.077,.69,d+.081,alloy);
    for(let i=0;i<3;i++){
      const x=s*(w/2-.537),y=-.216+i*.182;
      part(x,y,d*.527,.644,.159,.048,i===2?tint:0x344755);
      part(x,y+.031,d*.568,.291,.023,.052,alloy,fine);
    }
    for(const sign of [-1,1]){
      const x=s*(w/2-.225);
      const z=sign*d*.337,y=base+radius;
      k.tube(f(x-.039,y,z),f(x+.039,y,z),2*radius,iron,metal);
      part(x,y+radius*.97,z,.092,radius*.91,.056,alloy,metal);
      k.tube(f(x-.043,y,z),f(x+.043,y,z),radius*.69,alloy,fine);
    }
  }
  // The service face is visible when approaching from the back.
  for(const side of [-1,1]){
    const x=side*w*.226;
    part(x,-.049,-d*.5,w*.421,.55,.032,0x445058);
    for(let j=0;j<4;j++)part(x,.106-j*.101,-d*.5-.024,w*.363,.054,.021,iron,fine);
    part(x,-.283,-d*.5-.035,.403,.047,.054,alloy,fine);
  }
  k.sign(f(0,-.065,d*.509),1.57,.38,yaw,atlas.tiles['shop'+id],{glow:.97});
  for(let i=0;i<15;i++)part((i-7)*w/15,top-.127,d*.507,w/15-.009,.118,.054,i%2?tint:cream);
  part(0,-top+.024,d*.493,w*.91,.028,.04,0xffeaac,light(1.68));
  k.emit(f(0,.1,.78),0xffaf58,4.2,.89);
  for(let i=0;i<5;i++){
    const x=-w*.381+i*.437;
    part(x,top+.009,.016,.399,.047,.543,alloy);
    part(x,top+.031,.016,.351,.018,.483,iron);
    for(let j=0;j<8;j++)k.block(f(x+r()*.236-.118,top+.062+r()*.029,r()*.354-.161),
      [.105,.081,.114],r()>.5?0xe5a745:0xab5f2b,0,{...fine,shape:'crown'});
  }
  for(let j=0;j<2;j++){
    const x=.822+j*.513;
    part(x,top+.024,.023,.46,.049,.51,iron);
    part(x,top+.058,.023,.377,.044,.377,alloy,round);
    part(x,top+.091,.023,.128,.053,.128,iron,round);
  }
  k.shade(g.position,w,d,.88,1.27);
}

export function buildFurniture(k,geometry,atlas) {
  for(const g of geometry) {
    if(k.parts.has(g.id))continue;
    const id=g.id;
    if(id.includes('-tree-')||id.includes('-trunk-'))tree(k,g);
    else if(/-planter-|-garden-corner-|-glasshouse-bed-|-quay-pot-/.test(id))planter(k,g);
    else if(id.includes('cafe-seat-')||id.includes('-chair-'))seat(k,g,false);
    else if(id.includes('-table-'))table(k,g);
    else if(id.includes('-bench-')||id.includes('connector-seat-'))seat(k,g,true);
    else if(id.includes('cafe-parasol'))parasol(k,g);
    else if(g.kind==='street-prop')kiosk(k,g,atlas);
    else continue;
    k.cover(g);
  }
}
