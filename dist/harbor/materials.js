import * as T from '../vendor/three.module.js';
import {distantSunParameters,distantSun} from './horizon-shadow.js';
import {facade} from './curtain-walls.js';
import {marineHaze,oceanFade} from './sea-haze.js';
import {deckStencil} from './skyport-print.js';
import {roofHeader,roofFragment} from './roof-surface.js';
import {canopyAtlas,bindFoliage,foliageFragment as leaves,foliageVertex,turfFragment} from './canopy.js';
import {footwayVertex,footwayFragment} from './footways.js';
import {asphaltWear} from './road-wear.js';
import {pavementPlan} from './pavement.js';
import {prepareRouteSurface,routeSurfaceHash} from '../route-surface.js';

// All static shaders share a metre-scale co-ordinate system. In the vertex
// shader this is derived from each INSTANCED local-to-world transform.
const varyings=`
  varying vec4 hFx;
  varying vec2 hUv;
  varying vec3 hWorld;
  uniform float harborNight,harborTime,harborDusk;
  uniform vec3 harborSun;
`;
const common=`
  uniform vec2 harborAir;
  uniform sampler2D harborGrain;
  float hHash(vec2 p) {
    vec3 v=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
    v+=dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
  }
  float hGrid(vec2 p,vec2 w) {
    vec2 d=abs(fract(p+.5)-.5);
    vec2 fw=max(fwidth(p),vec2(.0001));
    vec2 k=1.-smoothstep(w-.4*fw,w+.65*fw,d);
    k*=1.-smoothstep(vec2(.18),vec2(.78),fw);
    return max(k.x,k.y);
  }
  float hBand(float p,float c,float width) {
    float aa=max(.0001,fwidth(p));
    return 1.-smoothstep(width-.5*aa,width+.5*aa,abs(p-c));
  }
`;
const surface=`
  roughnessFactor=hFx.y;
  metalnessFactor=hFx.z;
  vec3 hN=inverseTransformDirection(normal,viewMatrix);
  vec3 hV=normalize(cameraPosition-hWorld);
  float hDistance=length(vViewPosition);
  float hFresnel=pow(1.-clamp(dot(hN,hV),.0,1.),3.);
`;
const structure=instanced=>`
  vec2 coord=abs(hN.y)>.7?hWorld.xz:vec2(abs(hN.z)>.7?hWorld.x:hWorld.z,hWorld.y);
  float g=texture2D(harborGrain,coord*.047).a;
  float fine=texture2D(harborGrain,coord*.61).a;
  float coarse=hFx.w;
  diffuseColor.rgb*=.86+.22*g+.06*fine;
  ${instanced?`if(coarse>3.5){
    ${footwayFragment}
  }else`:''}
  if(coarse>.5) {
    vec2 tile=coarse>2.5?vec2(.17,7.6):coarse>1.5?vec2(.82,1.52):vec2(.23,.38);
    vec2 grid=coord*tile;
    if(coarse>1.5)grid.x+=mod(floor(grid.y),2.)*.5;
    float joint=hGrid(grid,vec2(.008));
    float stain=hHash(floor(grid));
    diffuseColor.rgb*=(.69+.32*stain+.16*fine+.13*g)*(1.-joint*.42);
    if(coarse>2.5)diffuseColor.rgb*=.74+.46*texture2D(harborGrain,coord*vec2(.07,1.)).a;
    roughnessFactor=clamp(roughnessFactor+(fine-.5)*.24+joint*.2-.25*harborNight,.15,1.);
  }
  if(hFx.x!=0.) {
    float strength=abs(hFx.x)*mix(hFx.x>0.?.35:.013,1.,harborNight+harborDusk*.31);
    totalEmissiveRadiance+=diffuseColor.rgb*strength;
  }
`;
const claddingAndTerrain=`
  if(hFx.w<8.5){
    ${structure(false)}
  }else{
    vec2 uv=hWorld.xz;
    float grove=texture2D(harborGrain,uv*.0038).a;
    float strata=texture2D(harborGrain,uv*.012+vec2(.4,hWorld.y*.002)).a;
    float steep=1.-smoothstep(.668,.928,hN.y+strata*.21);
    float shoreline=1.-smoothstep(1.7,6.6,hWorld.y+grove*3.9);
    vec3 stone=vec3(.121,.13,.157)*(.5+grove*.6+strata*.61);
    vec3 land=diffuseColor.rgb*(.21+grove*.9+strata*.57);
    diffuseColor.rgb=mix(land,stone,steep);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.224,.203,.159)*(.56+.83*grove),shoreline);
    float continental=smoothstep(1360.,1530.,abs(hWorld.x));
    float winding=abs(hWorld.x+1002.+41.*sin(hWorld.z*.027));
    float service=(1.-continental)*(1.-smoothstep(1.28,2.24,winding))*smoothstep(5.,11.,hWorld.y);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.22,.191,.16)*(.64+.54*strata),service);
    float mist=continental*(1.-.41*smoothstep(30.,204.,hWorld.y));
    diffuseColor.rgb*=.87-.42*mist;
    totalEmissiveRadiance+=mix(vec3(.193,.249,.311),vec3(.014,.019,.044),harborNight)*mist;
  }
`;
// Integrate the change in marine haze between receiver and lens with
// Simpson's three samples. Range is radial so panning the camera cannot
// make a distant tower clear up as it approaches the image edge.
const marineFog=`
  #if defined(USE_FOG) && defined(FOG_EXP2)
    vec3 heights=vec3(cameraPosition.y,(cameraPosition.y+hWorld.y)*.5,hWorld.y);
    float upper=dot(smoothstep(vec3(25.),vec3(260.),heights),vec3(1.,4.,1.))/6.;
    float opticalDepth=mix(harborAir.x,harborAir.y,upper)*hDistance;
    float fogFactor=1.-exp(-opticalDepth*opticalDepth);
    vec3 mist=fogColor;
    if(harborNight>.5){
      float roof=smoothstep(36.,326.,hWorld.y)*smoothstep(.03,.28,-hV.y);
      mist=mix(vec3(.043,.065,.147),vec3(.023,.039,.086),roof);
    }else if(harborDusk>.5){
      float scattering=pow(max(.0,dot(-hV,harborSun)),8.);
      mist+=scattering*vec3(.34,.092,.008);
    }
    gl_FragColor.rgb=mix(gl_FragColor.rgb,mist,fogFactor);
  #else
    #include <fog_fragment>
  #endif
`;
const print=`
  vec3 ink=texture2D(harborInk,hUv).rgb;
  // Directional LED louvres in the two Weave soffits. Only the text
  // facing the oncoming direction is visible, even at a grazing angle.
  if(hFx.w<-.5)ink=mix(vec3(.004,.011,.019),ink,smoothstep(.0,.51,hV.z*(hFx.w<-1.5?-1.:1.)));
  float motion=1.;
  if(hFx.w>.5)motion=.94+.06*sin(.85*hWorld.y+harborTime*1.38);
  diffuseColor.rgb=ink*.62;
  totalEmissiveRadiance+=ink*hFx.x*mix(.64,1.83,harborNight+harborDusk*.31)*motion;
  roughnessFactor=hFx.y;metalnessFactor=.06;
`;
const glass=`
  roughnessFactor=.16;metalnessFactor=.46;
  diffuseColor.a=.21+.43*hFresnel;
  if(hFx.w>9.){
    vec2 seam=vec2(hUv.x*.518,hUv.y*.273);
    float line=hGrid(seam,vec2(.0036,.002));
    diffuseColor.a=.056+.29*hFresnel+.23*line;
    roughnessFactor=.123;metalnessFactor=.45;
    if(hFx.w>10.5){
      // Slightly hazier laminated glazing on ground-floor and transit bays.
      float close=1.-smoothstep(2.7,10.,hDistance);
      diffuseColor.a=.127+.31*hFresnel+.19*line+.089*close;
      roughnessFactor=.187+.067*close;metalnessFactor=.32;
    }
  }
`;
const markings=`
  vec4 dust=texture2D(harborGrain,hWorld.xz*.32);
  float worn=dust.a;
  diffuseColor.rgb*=.62+.54*worn;
  roughnessFactor=.76-.29*harborNight;metalnessFactor=.02;
  if(hFx.w>1.5){
    // Narrow, non-luminous road paint wears from its two long edges.
    float margin=min(hUv.x,1.-hUv.x);
    float fringe=1.-smoothstep(.03,.29,margin);
    float loss=smoothstep(.48,.74,worn*.62+dust.r*.38+fringe*.16);
    float closeUp=1.-smoothstep(9.,34.,hDistance);
    diffuseColor.rgb*=1.+(.082-loss*(.19+.52*fringe))*closeUp;
  }else if(hFx.w>.5) {
    // One recessed rectangular grate per inlet. The UVs follow the kerb
    // on both street axes and on the short diagonal approach to Forum.
    vec2 a=abs(hUv-.5);
    float edge=max(a.x,(a.y-.404)*4.8);
    float rim=hBand(edge,.421,.043);
    float mouth=hGrid(vec2(.5,(hUv.y-.5)*9.),vec2(.21));
    mouth*=smoothstep(.025,.061,a.x)*(1.-smoothstep(.309,.346,a.x))*(1.-smoothstep(.384,.409,a.y));
    float stud=hBand(length((a-vec2(.26,.44))*vec2(.17,.75)),.0,.012);
    diffuseColor.rgb*=(.81+.625*rim+.88*stud)*(1.-.91*mouth)*(1.-.74*smoothstep(.414,.493,edge));
    metalnessFactor=.57*(1.-mouth);
    roughnessFactor=.54-.23*harborNight+.24*mouth;
  }else if(hFx.w<-.5){
    // Cast-iron tread, gasket, fasteners and paired drainage slots.
    float r=length(hUv);
    vec2 axis=abs(hUv);
    float bolt=length(axis-vec2(.548));
    vec2 tread=vec2(hUv.x+hUv.y,hUv.x-hUv.y)*8.;
    float treadGain=1.-.38*hGrid(tread,vec2(.085));
    float lip=hBand(r,.899,.023)+hBand(r,.667,.012);
    float seal=hBand(r,.944,.022)+hBand(r,.63,.012)+hBand(bolt,.05,.015);
    float wear=hBand(bolt,.0,.037)*.76+.64*lip;
    float pair=smoothstep(.039,.065,axis.x)*(1.-smoothstep(.573,.6,r));
    float slot=hBand(fract(hUv.y*4.73+.5),.5,.185)*pair;
    float edge=hBand(fract(hUv.y*4.73+.5),.717,.034)*pair;
    diffuseColor.rgb*=treadGain*(.73+.26*worn)+wear*1.94+edge*.77;
    diffuseColor.rgb*=1.-.91*min(1.,slot+seal);
    roughnessFactor=clamp(.63-.26*harborNight-.37*wear+.14*slot,.12,.85);
    metalnessFactor=.63*(1.-slot);
  }
  if(hFx.x>0.)totalEmissiveRadiance+=diffuseColor.rgb*hFx.x*(.13+.87*harborNight+.27*harborDusk);
`;
const reflecting=`
  uniform sampler2D harborMirror;
  uniform mat4 harborReflectionTransform;
  uniform vec2 harborReflectionTexel;
  uniform float harborMirrorHeight,harborMirrorWeight;
  vec3 harborMirrored(vec3 p,vec2 distortion,float blur,out float weight) {
    vec4 projected=harborReflectionTransform*vec4(p,1.);
    vec2 uv=projected.xy/max(projected.w,.00001)+distortion;
    vec2 distanceToEdge=min(uv,1.-uv);
    weight=harborMirrorWeight*smoothstep(.003,.052,min(distanceToEdge.x,distanceToEdge.y))*
      (1.-smoothstep(.015,.34,abs(harborMirrorHeight-p.y)))*step(.0001,projected.w);
    vec2 d=harborReflectionTexel*blur;
    vec3 rgb=texture2D(harborMirror,uv).rgb*.32;
    rgb+=texture2D(harborMirror,uv+vec2(d.x,d.y)*.67).rgb*.17;
    rgb+=texture2D(harborMirror,uv-vec2(d.x,d.y)*.67).rgb*.17;
    rgb+=texture2D(harborMirror,uv+vec2(-.38*d.x,1.5*d.y)).rgb*.17;
    rgb+=texture2D(harborMirror,uv-vec2(-.38*d.x,1.5*d.y)).rgb*.17;
    return min(rgb,vec3(8.));
  }
`;
const water=`
  vec2 coords=hWorld.xz;
  vec4 ripple=texture2D(harborGrain,coords*vec2(.048,.18)+harborTime*vec2(.007,.016));
  vec4 chop=texture2D(harborGrain,coords*vec2(.13,.38)-harborTime*vec2(.02,.025));
  vec2 delta=vec2(ripple.a+chop.a-1.,chop.a-ripple.a);
  float reflectionWeight=.0;
  vec3 reflected=harborMirrored(hWorld,delta*.044,.92,reflectionWeight);
  if(harborDusk>.5&&hWorld.y< -4.) {
    vec2 swell=coords*vec2(.0018,.0041);
    delta+=vec2(texture2D(harborGrain,swell+harborTime*.00051).a-.5,
                texture2D(harborGrain,swell*1.87-harborTime*.00083).a-.5);
  }
  normal=normalize(normal+mat3(viewMatrix)*vec3(delta.x,.0,delta.y)*.21);
  roughnessFactor=.13+.066*harborDusk;metalnessFactor=.48;
  diffuseColor.rgb*=.54+ripple.a*.67;
  totalEmissiveRadiance+=reflectionWeight*reflected*(.15+.49*hFresnel);
  if(hWorld.y< -4.){
    // Resolve the nearest of the four straight channels with the same local
    // basis as the ferries. Wake energy decays with their speed on approach.
    bool eastWest=abs(coords.x)>abs(coords.y);
    bool positive=(eastWest?coords.x:coords.y)>0.;
    float slide=eastWest?-coords.y:coords.x;
    float distanceFromShore=max(abs(coords.x),abs(coords.y));
    float x=eastWest?(positive?harborBoats.y:harborBoats.w):(positive?harborBoats.x:harborBoats.z);
    float speed=eastWest?(positive?harborWake.y:harborWake.w):(positive?harborWake.x:harborWake.z);
    float stern=sign(speed)*(x-(positive?slide:-slide));
    float across=abs(distanceFromShore-716.);
    vec2 wave=coords*vec2(.011,.062)+harborTime*vec2(-.011,.006);
    float pattern=texture2D(harborGrain,wave).a;
    float rippleLine=across-stern*.16-2.44+(pattern-.5)*1.72;
    float wing=(1.-smoothstep(.26,1.73,abs(rippleLine)))*(1.-smoothstep(21.,57.,stern));
    float stream=(1.-smoothstep(1.1,5.75,across))*(1.-smoothstep(11.,36.,stern));
    float wake=clamp((wing+stream)*smoothstep(-9.,8.,stern),.0,1.)*abs(speed);
    float foam=wake*smoothstep(.17,.74,pattern*.48+ripple.a*.39+chop.a*.26);
    float tide=exp(-.16*max(.0,distanceFromShore-700.));
    diffuseColor.rgb*=.76+.44*pattern+.47*tide;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.61,.89,.91),foam);
    roughnessFactor+=foam*.5;metalnessFactor*=1.-foam;
    totalEmissiveRadiance+=foam*vec3(.061,.137,.16);
  }
`;
const roadUniforms=`
  uniform int routeCount;
  uniform vec4 routeBounds[12];
  uniform vec4 routeValues[12];
  uniform vec2 routeHeight;
  uniform float harborWetness;
  uniform sampler2D harborPlan;
`;
const asphalt=`
  vec2 point=hWorld.xz;
  vec4 grit=texture2D(harborGrain,point*.16);
  vec4 chips=texture2D(harborGrain,point*.066+.31);
  vec4 stain=texture2D(harborGrain,point*.022);
  float aggregate=texture2D(harborGrain,point*.035+.19).r;
  float damp=smoothstep(.35,.77,stain.a*.63+chips.a*.37);
  float fine=clamp(.87*(grit.r-.5)+.37*(aggregate-.5)+.21*(grit.a-.5),-.4,.52);
  float dampness=harborWetness*(.36+.64*damp);
  float baseRough=.82;
  float plate=0.,resurface=0.;
  float paved=.0,turf=.0;
  if(hFx.w>9.5){
    vec4 plan=texture2D(harborPlan,point/1280.+.5);
    diffuseColor.rgb=plan.rgb;
    paved=smoothstep(.07,.46,plan.a);
    turf=smoothstep(.81,.98,plan.a);
    baseRough+=.11*paved;
    dampness*=1.-.79*turf;
  }
  if(abs(hWorld.y-routeHeight.x)<=routeHeight.y&&hN.y>=.85) {
    for(int i=0;i<12;i++) {
      if(i>=routeCount)break;
      vec4 bounds=routeBounds[i];
      if(point.x>=bounds.x&&point.x<=bounds.y&&point.y>=bounds.z&&point.y<=bounds.w) {
        vec4 profile=routeValues[i];
        // Moisture breaks up *inside* its exact contact rectangle, while
        // metal and patch boundaries remain mechanically readable at scale.
        vec2 edge=min(point-bounds.xz,bounds.yw-point);
        float edgeM=min(edge.x,edge.y);
        float feather=1.73+(chips.a-.5)*2.33+(stain.a-.5)*1.28;
        float blend=profile.z+profile.w>.5?1.:smoothstep(.0,max(.29,feather),edgeM);
        float pooled=.41+.59*smoothstep(.25,.73,.51*stain.a+.49*chips.a);
        dampness=mix(dampness,profile.x*pooled,blend);
        baseRough=mix(baseRough,profile.y,blend);
        plate=profile.z;
        resurface=profile.w;
      }
    }
  }
  float asphaltColor=(.53+.57*chips.a+.32*stain.a)*(.92+fine+.23*grit.a);
${asphaltWear}
  if(paved>.01){
    // Joint stain and fine roughness keep the large yards legible in flight.
    vec2 bricks=point*vec2(.38,.63);
    bricks.x+=mod(floor(bricks.y),2.)*.5;
    float line=hGrid(bricks,vec2(.005));
    float slab=hHash(floor(bricks));
    diffuseColor.rgb*=mix(1.,(.86+.27*slab)*(1.-line*.48),paved*(1.-turf));
${turfFragment}
  }
  diffuseColor.rgb*=1.-.32*resurface;
  if(plate>.5) {
    vec2 rotated=vec2(point.x+point.y,point.x-point.y);
    float diamonds=hGrid(rotated*vec2(7.,7.),vec2(.06));
    diffuseColor.rgb=vec3(.18,.216,.22)*(.68+.44*diamonds+.25*grit.a);
  }
  float pooling=smoothstep(.47,.63,.51*stain.a+.37*chips.a+.12*grit.a)*dampness;
  roughnessFactor=clamp(mix(baseRough,.27,dampness)+fine*.17-pooling*.17,.09,.94);
  metalnessFactor=.04+.63*plate;
  vec2 d=(grit.gb-.5)*(.13-.11*pooling)+(chips.gb-.5)*.063;
  normal=normalize(normal+mat3(viewMatrix)*vec3(d.x,.0,d.y));
  if(hFx.w<-.5){
    // Analytic throw of the paired edge guides. Keep the end intervals
    // finite so that a short span cannot invent a fixture on the next slab.
    float end=floor((hFx.y-.9)/3.);
    float bay=3.*clamp(floor((hUv.y+1.)/3.),.0,end)+.5;
    float along=(hUv.y-bay)*hFx.z;
    float inward=max(.0,(1.-abs(hUv.x))*(-.5*hFx.w)-.37);
    float spill=1./(1.+.61*inward*inward+.23*along*along);
    vec3 tint=mix(vec3(.174,.71,1.),vec3(1.,.484,.143),smoothstep(-.06,.06,hUv.x));
    diffuseColor.rgb*=.58+.42*smoothstep(.0,.47,inward);
    totalEmissiveRadiance+=tint*spill*spill*(.118*harborNight+.031*harborDusk)*(.7+.51*chips.a);
  }
  if(harborMirrorWeight>.001&&dampness>.02) {
    float w=.0;
    vec2 dist=(d*.12+(vec2(grit.a,chips.a)-.5)*.009)*vec2(.38,1.4);
    vec3 reflected=harborMirrored(hWorld,dist,2.8-pooling*2.1,w);
    float strength=w*dampness*(.053+.35*hFresnel+.22*pooling);
    totalEmissiveRadiance+=reflected*strength;
  }
`;

// Short-range diffuse contact estimate on horizontal receivers. The inverse of
// the displayed pose transports the receiver into the sprung frame, where the
// four wheel heights include suspension travel. Lift-off fades the imprint.
const contactParams=`
  uniform mat4 harborBody;
  uniform vec4 harborTyres[4];
`;
const contact=`
  if(hN.y>.68){
    vec3 local=(harborBody*vec4(hWorld,1.)).xyz;
    if(dot(local,local)<17.){
      vec2 edge=max(abs(local.xz)-vec2(.71,1.77),vec2(0.));
      float belt=exp(-dot(edge,edge)*3.7)*(1.-smoothstep(.6,1.62,abs(local.y)));
      float tyres=1.;
      for(int i=0;i<4;i++){
        vec3 tire=local-harborTyres[i].xyz;
        float travel=abs(tire.y+harborTyres[i].w);
        vec2 footprint=max(abs(tire.xz)-vec2(.12,.09),vec2(0.));
        float shape=exp(-dot(footprint,footprint)*46.);
        tyres*=1.-.94*shape*(1.-smoothstep(.03,.23,travel));
      }
      outgoingLight*=mix(1.,(1.-.88*belt)*tyres,smoothstep(.68,.91,hN.y));
    }
  }
`;
const areaLight=`
  uniform sampler2D harborField,harborAO;
  uniform vec2 harborSize;
  uniform float harborOcclusion;
  varying vec3 harborPoint;
`;
const illuminate=`
  vec4 transport=texture2D(harborField,harborPoint.xz/1280.+.5);
  float groundLevel=step(280.,harborPoint.x)*step(harborPoint.x,560.)*
    step(150.,harborPoint.z)*step(harborPoint.z,420.)*8.;
  float aboveGround=max(harborPoint.y-groundLevel,.0);
  float falloff=1.-smoothstep(1.2,15.,aboveGround);
  float ambient=1.-.71*transport.a*falloff;
  if(harborOcclusion>.5) {
    float contact=texture2D(harborAO,gl_FragCoord.xy/harborSize).r;
    ambient*=mix(.22,1.,contact);
  }
  reflectedLight.indirectDiffuse*=ambient;
  reflectedLight.indirectSpecular*=mix(.49,1.,ambient);
  vec3 bounce=transport.rgb*falloff*(.29+harborNight*1.61+harborDusk*.63);
  reflectedLight.indirectDiffuse+=bounce*diffuseColor.rgb*(.58+.42*ambient);
  reflectedLight.indirectSpecular+=bounce*.023*(1.-roughnessFactor);
`;

// Car paint and static city meshes both receive the same diffuse spill.
// Pre-existing material hooks and CSM declarations are preserved by the owner.
export function injectHarborLight(shader,uniforms,day) {
  for(const key of ['harborAO','harborSize','harborField','harborOcclusion','harborNight','harborDusk'])shader.uniforms[key]=uniforms[key];
  shader.vertexShader='varying vec3 harborPoint;\n'+shader.vertexShader.replace('#include <project_vertex>',`
    #include <project_vertex>
    harborPoint=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz+cameraPosition;
  `);
  const night=shader.fragmentShader.includes('uniform float harborNight,')?'':'uniform float harborNight,harborDusk;\n';
  if(day)for(const key of ['harborHorizon','harborShear','harborShadowDistance'])shader.uniforms[key]=uniforms[key];
  shader.fragmentShader=night+areaLight+(day?distantSunParameters:'')+
    shader.fragmentShader.replace('#include <aomap_fragment>','#include <aomap_fragment>\n'+illuminate+(day?distantSun:''));
}

export function cityMaterials({field,grain,ink,horizon}) {
  const shared={
    harborHorizon:{value:horizon.map},harborShear:{value:horizon.shear},harborShadowDistance:{value:104},
    harborDeck:{value:deckStencil()},harborPlan:{value:pavementPlan()},harborLeaves:{value:canopyAtlas()},
    harborBody:{value:new T.Matrix4().makeTranslation(0,10000,0)},
    harborTyres:{value:[[-.89,1.42],[.89,1.42],[-.89,-1.42],[.89,-1.42]].map(([x,z])=>new T.Vector4(x,-.24,z,.372))},
    harborSun:{value:new T.Vector3()},harborDusk:{value:0},harborAir:{value:new T.Vector2()},
    harborNight:{value:0},harborRain:{value:0},harborWetness:{value:0},harborTime:{value:0},
    harborGrain:{value:grain},harborField:{value:field},harborInk:{value:ink},
    harborAO:{value:null},harborOcclusion:{value:0},harborSize:{value:new T.Vector2(1,1)},
    harborBoats:{value:new T.Vector4()},harborWake:{value:new T.Vector4()},
    harborMirror:{value:null},harborReflectionTransform:{value:new T.Matrix4()},
    harborReflectionTexel:{value:new T.Vector2()},harborMirrorHeight:{value:0},harborMirrorWeight:{value:0},
    routeHeight:{value:new T.Vector2(0,.08)},routeCount:{value:0},
    routeBounds:{value:Array.from({length:12},()=>new T.Vector4())},
    routeValues:{value:Array.from({length:12},()=>new T.Vector4())}
  };
  const materials={};
  const recipes={structure:structure(true),panel:claddingAndTerrain,roof:roofFragment,facade,print,glass,water,asphalt,marking:markings,leaves};
  for(const [id,program] of Object.entries(recipes)) {
    const clear=id==='glass';
    const m=new T.MeshStandardMaterial({
      name:'Harbor / '+id,roughness:.71,metalness:.09,
      vertexColors:id!=='structure',transparent:clear,depthWrite:!clear,
      side:['glass','leaves','panel','water'].includes(id)?T.DoubleSide:T.FrontSide
    });
    if(id==='leaves')bindFoliage(m,shared.harborLeaves.value);
    if(id==='marking'||id==='print') {m.polygonOffset=true;m.polygonOffsetFactor=-.36;m.polygonOffsetUnits=-4;}
    if(clear)m.forceSinglePass=true;
    m.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,shared);
      shader.vertexShader=varyings+'attribute vec4 harborSurface;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        ${id==='leaves'?foliageVertex:''}
        #include <project_vertex>
        hWorld=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz+cameraPosition;
        hFx=harborSurface;
        hUv=uv;
        ${id==='structure'?footwayVertex:''}
      `);
      const header=varyings+common+(id==='roof'?roofHeader:'')+(id==='leaves'?'uniform sampler2D harborLeaves;\n':'')+(id==='print'?'uniform sampler2D harborInk;\n':'')+
        (id==='water'?marineHaze+'uniform vec4 harborBoats,harborWake;uniform float harborRain;\n':'')+(id==='water'||id==='asphalt'?reflecting:'')+(id==='asphalt'?roadUniforms:'');
      shader.fragmentShader=header+shader.fragmentShader.replace('#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n'+surface+program);
      shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',id==='water'?marineFog+oceanFade:marineFog);
      if(['asphalt','structure','marking','panel','roof'].includes(id))shader.fragmentShader=contactParams+shader.fragmentShader.replace('#include <opaque_fragment>',contact+'\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey=()=>'harbor-surface-'+id;
    materials[id]=m;
  }
  let descriptor=null;
  const routeState={hash:null,regions:0,presetId:null};
  function setRouteSurfaceDescription(value) {
    descriptor=value?prepareRouteSurface(value):null;
    const regions=descriptor?[...descriptor.regions].sort((a,b)=>a.priority-b.priority):[];
    shared.routeCount.value=regions.length;
    shared.routeHeight.value.set(descriptor?.groundY??0,descriptor?.contactToleranceM??.08);
    regions.forEach(({bounds:b,materialId},i)=>{
      shared.routeBounds.value[i].set(b.minX,b.maxX,b.minZ,b.maxZ);
      const m=descriptor.materials[materialId];
      shared.routeValues.value[i].set(m.opticalWetness,m.roughness,Number(m.kind==='metal'),Number(m.kind==='patch'));
    });
    Object.assign(routeState,{hash:descriptor?routeSurfaceHash(descriptor):null,regions:regions.length,presetId:descriptor?.presetId??null});
  }
  return {shared,materials,setRouteSurfaceDescription,getRouteSurfaceDescription:()=>descriptor,routeState,dispose(){
    for(const material of Object.values(materials))material.dispose();
    grain.dispose();field.dispose();ink.dispose();shared.harborPlan.value.dispose();shared.harborDeck.value.dispose();horizon.map.dispose();shared.harborLeaves.value.dispose();
  }};
}
