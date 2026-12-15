import {architectureFamily} from '../skyline.js';
import {mix} from './mesh-kit.js';

// A section has a construction system and a glazing pattern. All seven
// constructions share the same ray/room intersection and material pass.
// The units digit is also used by the shops with real interior fittings.
const glass=0,limestone=1,ceramic=2,sunCell=3,vent=4,truss=5,residential=6;
const palette=[0x8293a0,0xd3ccbb,0xb05d3e,0x415a69,0x69727b,0x96acb8,0xc2b69f];
const familyWalls={
  crane:vent,gate:limestone,pier:sunCell,drum:ceramic,prism:sunCell,fold:glass,
  loom:ceramic,terminal:vent,anchor:sunCell,tower:glass,terrace:residential,
  garden:limestone,cantilever:residential,fork:vent
};
export function construction(b,t,side,tier,style,base,trim){
  const family=architectureFamily(b),key=Math.floor(b.seed*239),across=side%2!==key%2;
  let skin=familyWalls[family]??glass;
  if(tier===1){
    if(b.hero)skin=family==='gate'?limestone:glass;
    else skin=key%3===0?vent:key%3===1?limestone:glass;
  }
  if(t.role==='bridge')skin=truss;
  else if(t.role==='belt')skin=key%2===1?vent:truss;
  else if(t.role==='pier'&&['gate','pier'].includes(family)){
    const outer=(family==='gate')===(side%2===0);
    skin=outer?(b.hero?limestone:truss):glass;
  }else if(t.role==='crown'){
    if(family==='terminal')skin=across?glass:ceramic;
    else if(!across&&family!=='tower')skin=key%3===0?glass:sunCell;
    else if(family==='tower')skin=truss;
  }else if(across&&t.role==='spine')skin=vent;
  else if(across&&t.role!=='plinth')skin=[glass,limestone,glass,glass,ceramic,vent,ceramic][skin];
  const single=skin===limestone||skin===residential;
  const spacing=single?3.54:skin===vent?4.32:style===1?2.35:style===2?3.91:3.13;
  const color=skin===glass?base:mix(palette[skin],single?trim:base,.13+.29*(key%7)/7);
  return {color,spacing,variant:style+10*skin,skin};
}

export const facade=`
  // Each plane's UV is measured in bays and storeys. Intersect the view ray
  // with an inset cuboid instead of scrolling a flat window image.
  vec2 bay=floor(hUv),f=fract(hUv);
  // Hashing non-integer interpolants produces changing per-fragment flecks.
  float construction=floor(hFx.y*.1+.01);
  float style=mod(floor(hFx.y+.5),10.),seed=floor(hFx.x+.5);
  vec2 cell=bay+vec2(seed,seed*.81);
  float rand=hHash(cell),row=hHash(vec2(bay.y,seed));
  float shop=step(4.5,style),plant=step(3.5,style)*(1.-shop);
  float office=1.-step(1.5,style);
  float suite=hHash(vec2(floor(bay.x*.5)+seed,bay.y*.79+seed*2.));
  vec3 tint=mix(vec3(.48,.77,1.),vec3(.78,1.,.94),step(.23,suite));
  tint=mix(tint,vec3(1.,.64,.33),step(.41,suite));
  if(shop>.5)tint=mix(vec3(1.,.51,.28),vec3(.21,.74,.86),step(.63,row));
  if(style>5.5)tint=style>6.5?vec3(.42,.67,1.):vec3(1.,.41,.135);
  vec2 rim=mix(vec2(.067,.13),vec2(.012,.047),office);
  rim=mix(rim,vec2(.029,.087),shop);
  if(plant>.5)rim=vec2(.019,.083);
  float shaft=hHash(vec2(bay.x,seed*.013));
  vec2 ss=max(fwidth(hUv),vec2(.00001));
  float aa=max(ss.x,ss.y);
  float nearWall=1.-smoothstep(.046,.197,aa);
  vec3 masonry=diffuseColor.rgb;
  float service=0.,rough=.66,shiny=.23;
  vec3 fixtures=vec3(0.);
  float sunset=.082+harborNight+.4*harborDusk;
  if(construction==1.)rim=vec2(.19,.093);
  if(construction==2.)rim=vec2(.112,.16);
  if(construction==3.)rim=vec2(.015,.058);
  if(construction==4.)rim=vec2(.062,.216);
  if(construction==5.)rim=vec2(.014,.09);
  if(construction==6.)rim=vec2(.094,.13);
  vec2 edge=min(f,1.-f);
  vec2 glazing=smoothstep(rim-ss*.44,rim+ss*.44+.00001,edge);
  float pane=glazing.x*glazing.y;
  float mullion=hBand(f.x,.5,.009)*(1.-smoothstep(.14,.38,ss.x));
  float sill=hBand(f.y,.79,.011)*(1.-smoothstep(.16,.41,ss.y));
  float frameLine=max(mullion,style>1.?sill:.0);
  pane*=1.-frameLine*.97;
  if(construction==1.||construction==6.){
    // Chamfered limestone reveal. Both sides of the mullion have different
    // reflectance, and the recessed sloping sill faces the sky.
    float inset=dot(max(rim+vec2(.073,.067)-edge,0.),vec2(1.));
    pane*=1.-smoothstep(.092-aa*.41,.103+aa*.41,inset);
    float edgeD=min(edge.x-rim.x,edge.y-rim.y);
    float reveal=smoothstep(-.049-aa,-.034+aa,edgeD);
    float litSide=step(f.x,.5)*.23+step(.5,f.y)*.17;
    masonry*=1.-reveal*(.6+litSide);
    float flute=hGrid(vec2(hUv.x*21.,0.5),vec2(.085));
    float bronze=hBand(f.x,.046,.028)+hBand(f.x,.954,.028);
    masonry*=.97+.14*row-.19*flute;
    masonry=mix(masonry,vec3(.26,.159,.08),bronze*.93);
    float joint=hGrid(hUv*vec2(1.,3.),vec2(.011,.007));
    masonry*=1.-.45*joint;
    if(construction==1.){
      fixtures=vec3(.97,.79,.58)*hBand(f.x,.059,.009)*step(.44,shaft)*sunset;
      // Group the opaque pilasters independently of the office rhythm.
      service=step(.85,shaft);
    }else{
      float occupied=step(.12,rand);
      float parapet=1.-smoothstep(.14,.27,f.y);
      pane*=occupied*(1.-parapet*.92);
      float planting=smoothstep(.24,.35,rand)*step(.08,f.y)*parapet;
      masonry=mix(masonry,vec3(.034,.099,.071)*(.57+rand),planting*.66);
    }
  }else if(construction==2.){
    // Staggered refractory tile courses and a continuous external screen.
    vec2 tiles=hUv*vec2(5.,12.);
    tiles.x+=mod(floor(tiles.y),2.)*.5;
    float score=hGrid(tiles,vec2(.012,.028));
    masonry*=.63+.48*hHash(floor(tiles))-.29*score;
    float ledge=hBand(f.y,.83,.075)+hBand(f.y,.13,.036);
    float pressed=hGrid(vec2(f.x*19.,.5),vec2(.125));
    masonry=mix(masonry,vec3(.097,.118,.131)*(.94-.64*pressed),ledge);
    float shade=step(.68,suite)*smoothstep(.55,.56,f.y);
    float slats=hGrid(vec2(.5,hUv.y*22.),vec2(.19));
    pane*=1.-min(1.,ledge+shade*(.42+.47*slats));
    fixtures=vec3(.99,.53,.25)*hBand(f.y,.078,.009)*step(.51,row)*sunset;
    service=step(.83,shaft);
  }else if(construction==3.){
    // Folded BIPV panels on different diagonals. Distant fine etching
    // filters to a continuous sky-blue field.
    float wave=(fract((hUv.x+floor(seed*.2))*.25)-.5)*2.;
    float course=abs(fract(hUv.y*.25+.468*abs(wave))-.5);
    float silkscreen=1.-smoothstep(.133-aa*.3,.143+aa*.3,course);
    float bus=hGrid(hUv*vec2(11.,16.),vec2(.022));
    float finger=hGrid(hUv*vec2(32.,4.),vec2(.014));
    masonry=mix(vec3(.012,.028,.059),vec3(.05,.145,.24),.5+.5*wave);
    masonry+=vec3(.13,.19,.22)*min(.75,bus*.46+finger*.32);
    pane*=1.-silkscreen*.94;
    fixtures=vec3(.21,.81,.98)*(.47+.78*shaft)*hBand(course,.122,.009)*sunset;
    shiny=.52;rough=.237;
  }else if(construction==4.){
    // Zinc cassettes, service intakes and shuttered plant floors.
    float horizontal=step(.5,row);
    float fin=hGrid(hUv*vec2(18.,1.),vec2(.129,.042));
    float rebate=hGrid(hUv*vec2(3.,1.),vec2(.014,.033));
    masonry*=(.77+.32*row-.37*fin)*(1.-.64*rebate);
    float caution=step(.82,row)*hBand(f.y,.107,.041);
    masonry=mix(masonry,vec3(.927,.282,.04),caution);
    service=max(step(.71,shaft),step(.84,row));
    float trunk=step(.61,shaft)*hBand(f.x,.24,.13);
    pane*=1.-trunk;
    masonry=mix(masonry,vec3(.18,.21,.23)*(.22+.78*smoothstep(.1,.24,f.x)),trunk);
    fixtures=vec3(.79,.92,1.)*sunset*horizontal*hBand(f.y,.85,.014)*step(.11,edge.x);
    shiny=.41;rough=.49;
  }else if(construction==5.){
    // Diagrid splice plates. Separate the shadow of the raised steel
    // web from its pale chamfer and the pair of inlaid guide tracks.
    vec2 grid=hUv*.25;
    float chord=abs(abs(fract(grid.x)-.5)-abs(fract(grid.y)-.5));
    float aa2=aa*.38;
    float shadow=1.-smoothstep(.055-aa2,.069+aa2,chord);
    float girder=1.-smoothstep(.037-aa2,.043+aa2,chord);
    float rib=1.-smoothstep(.018-aa2,.022+aa2,chord);
    float lum=hBand(chord,.029,.004);
    float boss=1.-smoothstep(.04-aa2,.068+aa2,length(fract(grid)-.5));
    masonry=mix(masonry,vec3(.036,.049,.06),shadow);
    masonry=mix(masonry,diffuseColor.rgb*(1.34-.56*rib),girder);
    masonry=mix(masonry,vec3(.085,.114,.144),boss);
    pane*=1.-max(shadow*.83,max(girder,boss));
    fixtures=mix(vec3(.22,.76,.92),vec3(1.,.54,.21),step(4.,mod(seed,9.)))*lum*sunset;
    shiny=.43;rough=.39;
  }
  if(service>.5){
    float louver=step(.12,edge.x)*step(.09,edge.y);
    float mask=hGrid(hUv*vec2(3.,28.),vec2(.034,.166));
    masonry=mix(masonry,vec3(.047,.068,.075)*(.29+mask*.91),louver);
    fixtures+=vec3(.97,.40,.18)*hBand(f.x,.10,.014)*hBand(f.y,.75,.069)*sunset*2.;
    pane=0.;
  }
  vec3 tangent=vec3(hN.z,0.,-hN.x);
  vec3 ray=vec3(-dot(tangent,hV)/hFx.z,-hV.y/hFx.w,max(.02,dot(hN,hV))/(shop>.5?6.:4.2));
  vec3 ro=vec3(f,.00001);
  // Distances to whichever wall lies in each ray direction. Perturbing a
  // signed divisor can flip tiny negative components and select a wall far
  // behind the lens. That single HDR outlier contaminates the bloom pyramid.
  vec3 toWall=mix(ro,1.-ro,step(vec3(.0),ray));
  vec3 t=toWall/max(abs(ray),vec3(1e-7));
  float depth=min(min(t.x,t.y),t.z);
  vec3 hit=clamp(ro+ray*depth,.0,1.);
  float wall=step(.0001,hit.y)*step(hit.y,.9999);
  float back=step(.9999,hit.z);
  float ceiling=step(.9999,hit.y);
  float illum=.024+.976*smoothstep(.46,.74,rand*.55+row*.45);
  float trim=hGrid(vec2(hit.x*3.,hit.z*3.),vec2(.012));
  float strip=ceiling*(1.-trim)*max(hBand(hit.z,.19,.034),hBand(hit.z,.64,.036));
  float glassLight=wall*mix(.25+hit.z*.3,.54,back)+ceiling*.44+(1.-wall-ceiling)*.21;
  glassLight*=.52+.48*hit.y+.15*(1.-hit.z);
  if(shop>.5){
    // Each back or side wall has a plinth, four stocked shelves and a
    // backlit fascia. Fade the item silhouettes before they undersample.
    float u=mix(hit.z,hit.x,back);
    vec2 rack=vec2(u*21.,hit.y*7.9);
    float item=hHash(floor(rack)+cell);
    float detail=1.-smoothstep(.018,.07,max(ss.x,ss.y));
    float stock=step(.13,fract(rack.x))*step(fract(rack.y),.28+.57*item);
    float rail=hGrid(vec2(u*3.,rack.y),vec2(.023,.061));
    float shelf=step(.135,hit.y)*step(hit.y,.636);
    float content=mix(.68,.53+stock*(item-.31)*.82,detail);
    float cabinet=wall*shelf;
    glassLight*=mix(1.,content*(1.-rail*.71),cabinet);
    glassLight*=.72+.28*smoothstep(.11,.29,f.y);
    float framing=hBand(hit.y,.646,.012)+hBand(hit.y,.129,.022);
    strip+=wall*(framing*.34+hBand(hit.y,.755,.012)*.43);
    if(style>6.5)glassLight*=.61+.25*stock*detail;
    float desk=smoothstep(.21,.217,f.y)*(1.-smoothstep(.237,.245,f.y));
    glassLight+=desk*.084;
  }else{
    float blind=step(.72,suite)*smoothstep(.78-.49*rand,.81-.49*rand,f.y);
    float screen=(1.-smoothstep(.16,.18,abs(hit.x-.46)))*(1.-smoothstep(.09,.11,abs(hit.y-.39)));
    float desk=step(hit.y,.26)*smoothstep(.05,.18,hit.x)*step(hit.x,.87);
    glassLight*=1.-wall*(screen*.58+desk*.44)*(1.-smoothstep(.08,.22,ss.x));
    float folds=.5+.5*cos(110.*f.y);
    glassLight=mix(glassLight,.43+.13*folds,blind*(1.-smoothstep(.01,.05,ss.y)));
    strip*=1.-blind;
  }
  float lit=mix(illum,style>6.5?.41:style>5.5?.87:.43,shop);
  vec3 emission=(glassLight+strip*2.)*tint*mix(.075+.055*shop,.93+.32*shop,harborNight+harborDusk*.31);
  emission*=lit*pane;
  vec3 reflection=reflect(-hV,hN);
  float vertical=reflection.y;
  vec2 city=vec2(dot(tangent,reflection)*8.+mod(seed,9.),vertical*15.);
  float cityHeight=.8+1.9*hHash(vec2(floor(city.x),floor(seed)));
  float reflectedCity=(1.-smoothstep(cityHeight-.04,cityHeight+.04,city.y))*(1.-smoothstep(.03,.26,ss.x));
  vec3 reflected=mix(vec3(.15,.29,.42),vec3(.35,.44,.53),smoothstep(.0,.7,vertical));
  if(harborDusk>.5){
    float glow=pow(max(0.,dot(reflection,harborSun)),9.);
    reflected=mix(vec3(.12,.14,.26),vec3(.66,.33,.28)+glow*vec3(1.1,.32,.056),
                  1.-smoothstep(.02,.47,vertical));
  }
  reflected*=.15+.85*smoothstep(-.28,.37,vertical);
  reflected*=1.-reflectedCity*(.61+.19*sin(city.y*23.));
  reflected*=mix(.49,.11,harborNight);
  vec3 glazeTint=style<.5?vec3(.86,1.,.96):style<1.5?vec3(.62,.81,1.):
    style<2.5?vec3(1.,.78,.62):style<3.5?vec3(.9,.73,.86):vec3(.83,.89,.96);
  reflected*=glazeTint;
  reflected+=vec3(.37,.22,.14)*step(.85,hHash(floor(city*vec2(5.,6.))))*reflectedCity*(harborNight+harborDusk*.31)*.3;
  vec3 tile=masonry;
  vec3 glass=mix(vec3(.022,.060,.087),vec3(.055,.117,.119),rand);
  glass*=glazeTint*(.45+.51*f.y);
  if(style<4.5){
    float band=step(.93,hHash(vec2(bay.y,seed+17.)));
    float split=step(.82,suite)*smoothstep(.22,.28,f.y);
    glass*=1.-band*.58;
    emission*=1.-band*.96;
    glass=mix(glass,tile*.54,split*.51);
    reflected*=1.-band*.63-split*.18;
  }
  float panel=hGrid(hUv*vec2(2.,1.),vec2(.011));
  float spandrel=step(.5,style)*step(style,4.)*step(rand,.12);
  glass=mix(glass,tile*.58,spandrel);
  emission*=1.-spandrel;
  reflected*=1.-spandrel*.93;
  float weathering=texture2D(harborGrain,hWorld.xz*.055+hWorld.y*.009).a;
  tile*=(.77+.19*row+.22*weathering)*(1.-panel*.40);
  diffuseColor.rgb=mix(tile,glass,pane);
  diffuseColor.rgb*=1.-.19*frameLine;
  totalEmissiveRadiance+=emission*(1.-hFresnel*.75)+reflected*pane*(.51+.41*hFresnel);
  totalEmissiveRadiance+=max(fixtures,vec3(0.))*mix(.39,1.,nearWall);
  roughnessFactor=mix(rough,.157+.07*rand,pane);
  metalnessFactor=mix(shiny,.54,pane);
`;
