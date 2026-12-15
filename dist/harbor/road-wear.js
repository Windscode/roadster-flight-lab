import {LANES} from '../traffic-path.js';
import {TRAFFIC_SPEC} from '../traffic-spec.js';

// The two directions follow concentric rounded rectangles. At station 0
// and half a lap the rear axle is at opposite tangent points. Recover the
// half-extents of the inner rectangle and the radii of the two arc paths.
export function laneWear(name) {
  const inner=LANES.find(l=>l.name===name&&l.direction<0);
  const outer=LANES.find(l=>l.name===name&&l.direction>0);
  const a=outer.sample(0),b=outer.sample(outer.length*.5);
  return {
    bounds:[(a.x+b.x)*.5,(a.z+b.z)*.5,(b.x-a.x)*.5-outer.radius,(b.z-a.z)*.5],
    radii:[inner.radius,outer.radius],level:outer.y
  };
}
const lower=laneWear('weave'),upper=laneWear('forum');
const halfTrack=(TRAFFIC_SPEC.sedan.track+TRAFFIC_SPEC.shuttle.track)*.25;
export const deckPaint=Object.freeze({edgeInset:.66,fourLaneWidth:17,divider:3.8});
const vector=xs=>'vec'+xs.length+'('+xs.map(x=>x.toFixed(4)).join(',')+')';

// This is static weathering, independent of live traffic and tire forces.
// Use local transverse UVs on elevated ramps, including the curved approaches.
// Do not stamp a world-space lane grid across gardens and open test aprons.
export const asphaltWear=`
  bool raised=hFx.w<-.5;
  float axle;
  if(raised){
    float halfSpan=-.5*hFx.w;
    float side=abs(hUv.x)*halfSpan;
    float divider=halfSpan>${deckPaint.fourLaneWidth*.5}?${deckPaint.divider}:.0;
    float middle=side<divider?.5*divider:.5*(halfSpan+divider-${deckPaint.edgeInset});
    axle=abs(side-middle);
  }else{
    bool terrace=hWorld.y>${((lower.level+upper.level)*.5).toFixed(2)};
    vec4 loopBox=terrace?${vector(upper.bounds)}:${vector(lower.bounds)};
    vec2 radii=terrace?${vector(upper.radii)}:${vector(lower.radii)};
    float radius=length(max(abs(point-loopBox.xy)-loopBox.zw,vec2(.0)));
    vec2 delta=abs(vec2(radius)-radii);
    axle=min(delta.x,delta.y);
  }
  float exposed=(1.-paved)*(1.-plate)*(1.-resurface);
  float closeRoad=exposed*(1.-smoothstep(23.,90.,hDistance));
  float tyre=abs(axle-${halfTrack.toFixed(4)}+.24*(stain.a-.5)+.14*(chips.a-.5));
  float track=(1.-smoothstep(.114,.562,tyre))*closeRoad;
  float polish=track*(.46+.68*chips.a+.38*grit.a);
  // Interrupted bitumen seals have a slightly darker, smoother finish than
  // exposed aggregate. Broken edges fade before they can shimmer at speed.
  vec2 cut=point*vec2(.047,.062)+vec2(.298,.723);
  cut+=vec2(chips.a,stain.a)*.023+.005*grit.a;
  // The bridge top has a narrow transverse joint above each girder.
  if(raised)cut=vec2(.5,hFx.x*hUv.y/hFx.y);
  float seal=hGrid(cut,vec2(raised?.0024:.0017))*closeRoad;
  if(!raised)seal*=smoothstep(.44,.68,stain.a);
  float fracture=hBand(chips.a+grit.a*.153,.59,.011);
  fracture*=smoothstep(.54,.688,stain.a)*(1.-smoothstep(12.,34.,hDistance))*exposed;
  diffuseColor.rgb*=asphaltColor*(1.-.27*polish)*(1.-.4*seal-.33*fracture)*(1.-.39*dampness);
  baseRough-=.069*polish+.104*seal;
`;
