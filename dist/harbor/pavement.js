import * as T from '../vendor/three.module.js';
import {CITY_BUILDINGS} from '../city-data.js';
import {CITY_STREETS} from '../city-plan.js';
import {rng} from './mesh-kit.js';

// The game has a single continuous driveable ground collider. Several
// near-coplanar floor meshes become indistinguishable in the depth buffer at
// flight altitudes, so large flush finishes share one plan and one receiver.
// RGB is albedo in sRGB. Alpha distinguishes asphalt, paving and planted beds.
// These optical zones deliberately carry no friction or collision data.
export function pavementPixels(n) {
  const pixels=new Uint32Array(n*n),scale=n/1280;
  const color=(hex,amount=0)=>new Uint32Array(new Uint8Array([hex>>16,hex>>8,hex,amount]).buffer)[0];
  const edge=x=>Math.max(0,Math.min(n,Math.round((x+640)*scale)));
  const rect=(x,z,w,d,c)=>{
    const a=edge(x-w*.5),b=edge(x+w*.5),i0=edge(z-d*.5),i1=edge(z+d*.5);
    for(let i=i0;i<i1;i++)pixels.fill(c,i*n+a,i*n+b);
  };
  const road=color(0x444346),roadside=color(0x9f9887,147),apron=color(0x8a8783,125);
  const basalt=color(0x686764,148),silt=color(0x656565),tile=color(0xb1aa9b,149);
  const moss=color(0x56794e,255),cedar=color(0x3f6651,255),meadow=color(0x688956,255);
  const random=rng(202610),yards=[color(0x727070,129),color(0x646363,157),color(0x686563,102)];
  pixels.fill(basalt);
  for(let i=-600;i<=600;i+=100) {
    rect(i,0,22,1238,road);rect(0,i,1238,22,road);
  }
  for(let i=-550;i<600;i+=100)for(let j=-550;j<600;j+=100) {
    rect(i,j,76,76,roadside);
    rect(i,j,69,69,yards[Math.floor(random()*yards.length)]);
    const occupied=CITY_BUILDINGS.some(b=>Math.abs(b.x-i)<40&&Math.abs(b.z-j)<40);
    if(occupied)continue;
    // Split open parcels into crossing service aisles and collection plots.
    rect(i,j,69,13,silt);rect(i,j,13,69,silt);
    for(const x of [-1,1])for(const z of [-1,1]){
      const cx=i+x*21,cz=j+z*21;
      rect(cx,cz,25,25,apron);
      rect(cx,cz,22,22,random()>.51?cedar:moss);
      for(let a=-2;a<=2;a++)rect(cx+a*4.39,cz,1.8,20,meadow);
    }
  }
  for(const b of CITY_BUILDINGS.filter(b=>b.id.startsWith('block-'))){
    rect(b.x,b.z,b.w+15,b.d+15,roadside);
    rect(b.x,b.z,b.w+13,b.d+13,apron);
    rect(b.x,b.z,b.w+3.6,b.d+3.6,basalt);
  }
  // Weave's narrow service lanes sit between the deep retail blocks.
  rect(-204,-194,202,433,basalt);
  for(const s of [-1,1])rect(-200+s*53,-191,9,404,road);
  for(const z of [-345,-295,-245,-195,-51,-17,17])rect(-200,z,206,6.35,silt);
  rect(-50,-132.5,490,53,apron);
  rect(-50,-132.5,493,35,basalt);
  for(const x of [-100,0])rect(x,-132.5,24,58,road);
  for(const x of [-50,50])for(const z of [-164,-102])rect(x,z,58,7,cedar);
  // Foundry pads are weathered red slab with dark service ways.
  rect(102,311,114,363,color(0x836c5a,157));
  for(let j=0;j<7;j++)rect(101,139+j*53,115,9,silt);
  rect(126.8,245.5,30,10.5,apron);
  rect(49,295,7,308,cedar);
  rect(230,300,108,20,silt);
  // The terrace is eight metres above zero but has the same XZ convention.
  rect(420,285,280,270,tile);
  for(const x of [313,391,409,485,531])rect(x,284,x===391||x===409?6:9,262,apron);
  for(const z of [234,319,405])rect(422,z,250,33,basalt);
  for(const x of [354,446])for(const z of [198,281,365]){
    rect(x,z,59,63,meadow);
    rect(x,z,52,59,roadside);
  }
  for(const x of [312,499]){
    rect(x,280,40,47,apron);
    rect(x,280,35,42,tile);
  }
  rect(526,365,60,66,apron);
  rect(526,365,54,58,tile);
  // Botanical, industrial quay and civic forecourt.
  rect(-441,278,252,224,moss);
  rect(-403,290,59,145,tile);
  rect(-402,295,32,96,color(0x385761));
  rect(-493,278,44,82,apron);
  for(const z of [234,322])rect(-438,z,234,3.5,roadside);
  for(const x of [-554,-443,-345])rect(x,277,3.2,166,tile);
  for(const x of [-560,-428,-324])rect(x,277,12,178,silt);
  for(const z of [190,368])rect(-440,z,244,12,silt);
  rect(-400,178,22,29,silt);
  for(const x of [-534,-347])for(const z of [259,296,341])rect(x,z,21,28,cedar);
  rect(-434,-512,252,154,apron);
  rect(-434,-522,227,121,basalt);
  rect(-434,-527,204,92,color(0x324557));
  rect(-430,-416,46,37,roadside);
  rect(-430,-421,23,51,road);
  for(const s of [-1,1])rect(-430+s*89,-437,50,18,basalt);
  rect(0,220,160,134,tile);
  rect(0,224,65,52,basalt);
  rect(0,224,52,40,color(0x35545c));
  for(const x of [-52,52])rect(x,220,12,130,silt);
  for(const z of [163,279])rect(0,z,116,12,silt);
  for(const x of [-70,70])for(const z of [179,206,235,263])rect(x,z,16,23,cedar);
  // Open test apron, collector taxiway and twin instrument pads.
  rect(0,0,180,180,apron);
  rect(0,0,19,181,road);
  for(const x of [-36,36]){
    rect(x,-39,43,43,basalt);
    rect(x,-39,41,41,silt);
  }
  for(const z of [-72,75])rect(0,z,182,12,silt);
  for(const x of [-70,70])rect(x,0,10,150,silt);
  // Carriageways always win over the surrounding yard materials. Use the
  // actual polyline, including the short diagonal at the east ramp.
  for(const {points,width} of CITY_STREETS)for(let j=1;j<points.length;j++){
    const [ax,,az]=points[j-1],[bx,,bz]=points[j];
    if(ax===bx||az===bz)rect((ax+bx)/2,(az+bz)/2,Math.abs(ax-bx)+width,Math.abs(az-bz)+width,road);
    else {
      const steps=Math.ceil(Math.hypot(ax-bx,az-bz)*scale);
      for(let i=0;i<=steps;i++)rect(ax+(bx-ax)*i/steps,az+(bz-az)*i/steps,width,width,road);
    }
  }
  return new Uint8Array(pixels.buffer);
}

export function pavementPlan(n=1536) {
  const map=new T.DataTexture(pavementPixels(n),n,n,T.RGBAFormat,T.UnsignedByteType);
  map.name='Harbor / flush paving and carriageways';
  map.colorSpace=T.SRGBColorSpace;
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.generateMipmaps=true;
  map.anisotropy=4;map.needsUpdate=true;
  return map;
}
