// UVs follow the physical panel, including rotated top storeys. Width and
// depth are metres, z identifies a board on the stencil, w selects the finish.
export const roofHeader=`
  uniform sampler2D harborDeck;
  uniform float harborWetness;
  float deckStroke(float distanceToEdge,float halfWidth){
    float aa=max(fwidth(distanceToEdge)*.55,.00001);
    return (1.-smoothstep(halfWidth-aa,halfWidth+aa,abs(distanceToEdge)))
      *min(1.,halfWidth/aa);
  }
  vec3 deckInk(vec2 uv,float board){
    vec2 origin=board<-.5?vec2(0.):vec2(1024.,board*128.);
    vec2 size=board<-.5?vec2(1024.):vec2(512.,128.);
    if(board>7.5){origin=vec2(1536.,(board-8.)*64.);size=vec2(512.,64.);}
    vec2 xy=origin+vec2(2.)+vec2(uv.x,1.-uv.y)*(size-4.);
    return texture2D(harborDeck,vec2(xy.x/2048.,1.-xy.y/1024.)).rgb;
  }
`;
export const roofFragment=`
  vec2 dim=hFx.xy;
  vec2 q=(hUv-.5)*dim;
  vec2 edge=(.5-abs(hUv-.5))*dim;
  float wallD=min(edge.x,edge.y);
  vec3 tone=diffuseColor.rgb;
  float finish=hFx.w;
  float grit=texture2D(harborGrain,hWorld.xz*.64).a;
  float wash=texture2D(harborGrain,hWorld.xz*.082).a;
  float mottling=.79+.26*wash+.17*grit;
  vec3 enamel=vec3(.82,.84,.79);
  vec3 alloy=vec3(.22,.27,.31);
  vec3 dark=vec3(.012,.024,.037);
  float brushed=texture2D(harborGrain,hWorld.xz*vec2(1.2,.045)).a;
  float wet=harborWetness*(.35+.65*wash);
  float led=.032+.94*harborNight+.38*harborDusk;
  if(finish<.5){
    // Welded roofing membrane, drainage rebate and folded metal edging.
    vec2 seam=hUv*floor(dim/vec2(1.43,3.17)+.5);
    vec2 tile=floor(seam);
    float collect=1.-smoothstep(.0,.67,wallD);
    float batten=hGrid(seam,vec2(.007,.003));
    float flashing=1.-smoothstep(.18,.2,wallD);
    float gutter=deckStroke(wallD-.32,.065);
    float drain=deckStroke(wallD-.44,.011);
    float fleck=hHash(tile+floor(hWorld.y));
    float stain=smoothstep(.48,.75,grit*.28+wash*.68+collect*.18);
    diffuseColor.rgb=tone*(.86+.23*fleck)*(1.-.22*stain)*(1.-.34*batten);
    diffuseColor.rgb=mix(diffuseColor.rgb,alloy*(.71+.5*brushed),flashing);
    diffuseColor.rgb*=1.-gutter*.72-drain*.62;
    metalnessFactor=.16+.45*flashing;
    roughnessFactor=.69+.12*grit-.26*stain-.28*flashing-wet*.24;
  }else if(finish<1.5){
    // Monocrystalline cells with clipped corners, silver fingers, bypass
    // channels between submodules and a brushed perimeter extrusion.
    vec2 count=2.*max(vec2(1.),floor(dim/vec2(.411,.414)+.5));
    vec2 uv=hUv*count;
    vec2 unitCell=abs(fract(uv)-.5);
    float aa=max(fwidth(uv.x),fwidth(uv.y));
    float chamfer=smoothstep(.86-aa,.905+aa,unitCell.x+unitCell.y);
    float gleam=hGrid(uv,vec2(.016));
    float finger=hGrid(uv*vec2(4.,1.),vec2(.019,.011));
    float cool=hHash(floor(uv)+hFx.z);
    float seam=hGrid(uv/4.,vec2(.013));
    float detail=1.-smoothstep(.13,.66,aa);
    float flange=1.-smoothstep(.024,.034,wallD);
    vec3 cell=mix(vec3(.012,.026,.061),vec3(.023,.062,.115),.26+.28*cool+.23*hFresnel+.16*brushed);
    float traces=detail*(.14*finger+.49*gleam+.55*chamfer);
    diffuseColor.rgb=mix(cell,alloy,clamp(traces+.63*seam+flange,0.,1.));
    diffuseColor.rgb+=vec3(.002,.016,.022)*hFresnel*cool;
    metalnessFactor=.30+.21*seam+.18*flange;
    roughnessFactor=.115+.053*wash+.028*cool+.16*flange;
    totalEmissiveRadiance+=vec3(.013,.053,.082)*(.06+traces)*led;
  }else if(finish<2.5){
    // Flush fan well under a mesh. The blades are behind the grille.
    vec2 fan=hUv-.5;
    float r=length(fan),a=atan(fan.y,fan.x+.000001);
    float phase=harborTime*(.57+fract(hFx.z))*(mod(hFx.z,2.)<1.?1.:-1.);
    float blade=smoothstep(-.19,.05,sin(9.*(a-phase+.9*r)));
    float shroud=1.-smoothstep(.401,.42,r);
    float hub=1.-smoothstep(.092,.106,r);
    float ring=deckStroke(r-.42,.011)+deckStroke(r-.109,.013);
    float brace=deckStroke(min(abs(fan.x),abs(fan.y)),.012);
    float grille=hGrid(hUv*vec2(24.),vec2(.058));
    float outer=hGrid(hUv*vec2(8.,23.),vec2(.07));
    float lid=1.-smoothstep(.035,.049,wallD);
    diffuseColor.rgb=mix(alloy*(1.-outer*.5),dark+blade*vec3(.048,.066,.077)*(.38+r),shroud);
    diffuseColor.rgb=mix(diffuseColor.rgb,alloy*.64,grille*.73);
    diffuseColor.rgb=mix(diffuseColor.rgb,alloy*(.8+.46*brushed),clamp(ring+brace+hub+lid,0.,1.));
    float lug=length(abs(fan)-.439);
    diffuseColor.rgb*=1.-.78*deckStroke(lug,.018);
    metalnessFactor=.52;roughnessFactor=.44+.13*grit;
  }else if(finish<3.5){
    // Sealed service aperture with hinge strips, recess and edge bolts.
    float lip=deckStroke(wallD-.046,.025);
    float rail=deckStroke(abs(hUv.y-.5)-.338,.027);
    float rim=deckStroke(wallD-.106,.01);
    float screw=deckStroke(length((abs(hUv-.5)-.431)*dim),.021);
    float grip=hGrid(vec2(q.x+q.y,q.x-q.y)*13.,vec2(.12));
    diffuseColor.rgb=tone*(.68+.39*brushed+grip*.21);
    diffuseColor.rgb=mix(diffuseColor.rgb,alloy,clamp(lip+rail+screw,0.,1.));
    diffuseColor.rgb*=1.-rim*.83;
    metalnessFactor=.56;roughnessFactor=.39+.24*grit;
  }else if(finish<4.5){
    // The painted pad has a centred guidance mark with tactile chevrons.
    vec3 ink=deckInk(hUv,-1.);
    float r=length(q);
    float bowl=1.-smoothstep(5.76,5.85,r);
    float channel=deckStroke(r-5.35,.064);
    float gutter=deckStroke(wallD-.15,.055);
    float grate=hGrid(q*vec2(7.),vec2(.092));
    float plate=hGrid(q*.66,vec2(.005));
    float edgeZone=1.-smoothstep(.08,.14,wallD);
    float wipe=1.-.24*smoothstep(.41,.88,grit*.48+.68*wash);
    diffuseColor.rgb=mix(vec3(.047,.068,.085),vec3(.093,.123,.137),bowl)*(.89+.19*brushed);
    diffuseColor.rgb=mix(diffuseColor.rgb,alloy,edgeZone);
    diffuseColor.rgb=mix(diffuseColor.rgb,dark*(.36+.94*grate),max(gutter,channel));
    diffuseColor.rgb=mix(diffuseColor.rgb,enamel,ink.r*wipe);
    diffuseColor.rgb=mix(diffuseColor.rgb,tone,ink.g*wipe);
    diffuseColor.rgb*=1.-plate*.34;
    roughnessFactor=.70+.16*grit-.48*wet;metalnessFactor=.18+.33*edgeZone;
    totalEmissiveRadiance+=ink.b*vec3(.56,.98,1.)*3.8*led+tone*ink.g*.44*led+ink.r*enamel*.14*led;
  }else if(finish<6.5){
    vec3 ink=deckInk(hUv,hFx.z);
    float lip=1.-smoothstep(.017,.027,wallD);
    diffuseColor.rgb=mix(dark,alloy,lip);
    diffuseColor.rgb+=tone*ink.g+enamel*ink.r;
    float brightness=finish<5.5?led*1.87+.37:led*.26+.13;
    totalEmissiveRadiance+=(ink.g*tone+ink.r*enamel+ink.b*vec3(.62,.97,1.)*2.)*brightness;
    metalnessFactor=.25;roughnessFactor=.37;
  }else{
    // Underside of the overhang, in local metres. Luminous transverse
    // bars mark the real pass-throughs on the two-sided bearing cores.
    float arch=step(-.5,hFx.z);
    vec2 bays=hUv*floor(dim/vec2(3.,3.7)+.5);
    vec2 folded=abs(fract(bays)-.5);
    float wide=hGrid(bays,vec2(.033,.058));
    float channel=hGrid(bays,vec2(.018,.023));
    float channels=hGrid(bays*vec2(1.,23.),vec2(.01,.08));
    float rail=deckStroke(folded.x-.25,.017);
    float bulb=rail*smoothstep(.08,.094,folded.y)*(1.-smoothstep(.38,.395,folded.y));
    float housing=deckStroke(folded.x-.25,.061);
    float outline=deckStroke(wallD-.32,.092);
    float grille=1.-smoothstep(.219,.238,folded.x);
    float variation=hHash(floor(bays));
    float slat=arch*deckStroke(abs(q.x)-4.6,.24);
    float blade=deckStroke(abs(q.x)-4.6,.072);
    diffuseColor.rgb=alloy*(.43+.21*brushed+.31*variation);
    diffuseColor.rgb=mix(diffuseColor.rgb,dark*.87,clamp(grille*(.44+.62*channels)+channel+housing+slat,0.,1.));
    diffuseColor.rgb=mix(diffuseColor.rgb,alloy*.82,wide*(1.-channel));
    totalEmissiveRadiance+=mix(vec3(.033,.048,.057),vec3(.014,.019,.026),harborNight)*(1.-.8*channel);
    totalEmissiveRadiance+=bulb*enamel*(.38+1.11*arch)*step(.18,variation)*(1.-slat);
    totalEmissiveRadiance+=(outline+blade*arch)*tone*(.148+arch*1.14+led*1.81);
    metalnessFactor=.32;roughnessFactor=.44;
  }
  diffuseColor.rgb*=mottling;
  roughnessFactor=clamp(roughnessFactor,.09,.94);
`;
