import {CITY_STREETS} from '../city-plan.js';
import {halfPi,pose} from './mesh-kit.js';

// Derive the public walking surface from the actual street edge. All current
// footways meet orthogonal streets. The upper-level bridges, large courts,
// stairs and private sidewalk pads keep their own finish.
const finishes={weave:4,foundry:5,forum:6,connector:7};
const eps=1e-4;
function bounds(g) {
  const [w,,d]=g.size,[x,,z]=g.position,f=pose(g);
  const [a,,b]=f(w,0,0);
  if(Math.min(Math.abs(a-x),Math.abs(b-z))>eps)return null;
  const [c,,e]=f(w*.5,0,d*.5),dx=Math.abs(c-x),dz=Math.abs(e-z);
  return [x-dx,z-dz,x+dx,z+dz];
}

function walk(g,rect) {
  const [x,y,z]=g.position,height=g.size[1];
  const w=rect[2]-rect[0],d=rect[3]-rect[1],north=d>w;
  const length=Math.max(w,d),width=Math.min(w,d);
  if(length<width*2||width<2||height>.13)return null;
  const ax=north?0:2,az=2-ax,mid=north?z:x;
  for(const {points,width:road,district} of CITY_STREETS)for(let j=1;j<points.length;j++){
    const a=points[j-1],b=points[j];
    if(!finishes[district])continue;
    if(a[ax]!==b[ax]||Math.abs(a[1]+height*.5-y)>eps||
      mid<Math.min(a[az],b[az])||mid>Math.max(a[az],b[az]))continue;
    const facing=a[ax]-(north?x:z),gap=Math.abs(facing)-(width+road)*.5;
    // A half-metre flush strip separates the north market gates from the paint.
    if(gap<-eps||gap>.5+eps)continue;
    return {position:g.position,size:[length,height,width],texture:finishes[district],
      yaw:north?Math.sign(facing)*halfPi:facing>0?0:Math.PI};
  }
}

// Several existing supports coincide exactly in height. Let the public walk
// own their shared area so different surface finishes cannot fight in depth.
// Only draw boxes are cut. Each collider keeps its full dimensions and identity.
function subtract(rect,cut) {
  const [a,b,c,d]=rect;
  const x=Math.max(a,cut[0]),z=Math.max(b,cut[1]),u=Math.min(c,cut[2]),v=Math.min(d,cut[3]);
  if(u-x<eps||v-z<eps)return [rect];
  return [[a,b,x,d],[u,b,c,d],[x,b,u,z],[x,v,u,d]].filter(([i,j,m,n])=>m-i>eps&&n-j>eps);
}
export function footwayLayout(geometry) {
  const layout=new Map(),walks=[];
  for(const g of geometry){
    if(!g.id.endsWith('-pavement')&&!['corridor-paving','plan-walkway','continuity-paving'].includes(g.kind))continue;
    const rect=bounds(g),p=rect&&walk(g,rect);
    if(!p)continue;
    layout.set(g.id,[p]);
    walks.push({rect,y:g.position[1],height:g.size[1]});
  }
  for(const g of geometry){
    if(g.kind!=='sidewalk'&&g.kind!=='continuity-kerb')continue;
    const rect=bounds(g);
    if(!rect)continue;
    let parts=[rect];
    for(const cut of walks){
      if(Math.abs(cut.y-g.position[1])>eps||Math.abs(cut.height-g.size[1])>eps)continue;
      if(cut.rect[0]>=rect[2]||cut.rect[2]<=rect[0]||cut.rect[1]>=rect[3]||cut.rect[3]<=rect[1])continue;
      parts=parts.flatMap(r=>subtract(r,cut.rect));
    }
    if(parts.length===1&&parts[0]===rect)continue;
    layout.set(g.id,parts.map(([a,b,c,d])=>({
      position:[(a+c)*.5,g.position[1],(b+d)*.5],size:[c-a,g.size[1],d-b],texture:2,yaw:0
    })));
  }
  return layout;
}

// Local +Z faces the street. Replace the unused solid-box UVs with metres
// from the kerb and station along each run. The extent travels in the two
// unused channels of the finish, without another per-instance allocation.
export const footwayVertex=`
  #ifdef USE_INSTANCING
    if(hFx.w>3.5){
      hFx.yz=vec2(length(instanceMatrix[2].xyz),length(instanceMatrix[0].xyz));
      hUv=vec2(.5-position.z,.5+position.x)*hFx.yz;
    }
  #endif
`;

export const footwayFragment=`
  bool market=coarse<4.5;
  bool mill=!market&&coarse<5.5;
  bool civic=coarse>5.5&&coarse<6.5;
  // Return the kerb around the exposed ends of each occupied block.
  float endRun=min(hUv.y,hFx.z-hUv.y);
  vec2 rim=vec2(min(hUv.x,endRun),endRun<hUv.x?hUv.x:hUv.y);
  float aa=clamp(.61*fwidth(rim.x),.002,.096);
  float front=1.-smoothstep(.263-aa,.263+aa,rim.x);
  float width=mill?.553:civic?.802:market?.738:.57;
  float strip=1.-smoothstep(width-aa,width+aa,rim.x);
  // Recessed masonry joints, dark service course, pale exposed arris.
  vec2 unit=mill?vec2(1.22,1.88):civic?vec2(1.02,1.57):market?vec2(.51,.93):vec2(.615,1.24);
  vec2 tile=(hUv-vec2(width,0.))/unit;
  if(!mill&&!civic)tile.y+=.5*mod(floor(tile.x),2.);
  float joint=hGrid(tile,vec2(.007));
  // Round the interpolated lengths to half metres. Flooring directly
  // would make a 45 m slab alternate between two seeds on a moving lens.
  vec2 runSeed=floor(2.*hFx.yz+.5);
  float repair=hHash(floor(tile)+runSeed);
  float used=.78+.26*repair+.13*g+.11*fine;
  float settled=1.-smoothstep(.0,.65,hFx.y-hUv.x);
  vec3 base=diffuseColor.rgb*used*(1.-.477*joint)*(1.-.29*settled);
  base*=mill?vec3(.91,.84,.75):market?vec3(1.045,.938,.864):vec3(1.);
  float coping=hGrid(vec2(.5,rim.y/1.14),vec2(.008));
  vec3 edge=vec3(.347,.324,.277)*(.68+.33*g+.15*fine)*(1.-.58*coping);
  float closeUp=1.-smoothstep(9.,29.,hDistance);
  float wear=clamp(.46+fine*.81+.32*(g-.5),.37,1.21);
  vec3 border=vec3(.055,.061,.071)*wear;
  float metal=.0;
  if(market){
    // Broken-bond kiln brick with occasional slate repairs in the older market.
    vec2 brick=vec2((rim.x-.263)/.2375,rim.y/.356);
    brick.y+=.5*floor(brick.x);
    float firing=hHash(floor(brick)+runSeed+vec2(.37,3.2));
    float mortar=hGrid(brick,vec2(.025,.016));
    vec3 clay=mix(vec3(.231,.113,.065),vec3(.093,.082,.078),smoothstep(.61,.95,firing));
    border=clay*(.57+.46*firing+.28*wear)*(1.-.49*mortar);
  }else if(mill){
    // A service duct with bar stock, a dark slot and worn steel edges.
    float louvre=hGrid(vec2(.5,rim.y*11.),vec2(.029,.16));
    float flange=hBand(rim.x,.408,.098);
    float hatch=hGrid(vec2(.5,rim.y/1.28),vec2(.016));
    border=vec3(.133,.123,.109)*wear*(1.-.86*louvre*flange)*(1.-.41*hatch);
    border+=vec3(.068,.035,.017)*smoothstep(.51,.84,g);
    metal=.62;
  }else if(civic){
    float ribbon=hBand(rim.x,.714,.028)+hBand(rim.x,.338,.016);
    border=vec3(.11,.128,.13)*wear+vec3(.32,.17,.044)*ribbon;
    metal=.11+.45*ribbon;
  }else border*=1.48-.57*hGrid(vec2(.5,rim.y*2.5),vec2(.019));
  float reveal=hBand(rim.x,width,.019)+hBand(rim.x,.263,.013);
  float lip=1.-smoothstep(.007,.029+aa,rim.x);
  float top=smoothstep(.0,.98,hN.y);
  edge*=mix(.46,1.+.21*lip*closeUp,top);
  diffuseColor.rgb=mix(mix(base,border,strip),edge,front)*(1.-.54*reveal*min(1.,.025/aa));
  metalnessFactor=.034+metal*strip*(1.-front);
  roughnessFactor=clamp(.849-.23*harborNight-.37*metalnessFactor+.22*(fine-.5)+.11*joint,.21,.98);
`;
