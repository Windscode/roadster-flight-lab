import * as T from './vendor/three.module.js';

export const PAINTS=Object.freeze([
  {color:'#ff6425',zh:'日落橙',en:'Ember'},
  {color:'#edf0ed',zh:'冰川白',en:'Glacier'},
  {color:'#96aab4',zh:'雾银',en:'Titanium'},
  {color:'#9b1929',zh:'石榴红',en:'Garnet'},
  {color:'#126164',zh:'深海绿',en:'Petrol'},
  {color:'#222b3c',zh:'午夜蓝',en:'Midnight'}
]);

// A small, tileable 2 × 2 twill. Vary both yarn direction and fibre intensity
// within a tow. This texture is original, generated in linear colour.
function twill(){
  const n=128,a=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=4*(n*y+x),u=(x+y+n*2)%n,v=(x-y+n*2)%n;
    const warp=((u>>3)+(v>>3))%4<2,f=warp?u:v;
    const value=(warp?126:79)+32*Math.sin(((f%8)+.5)*Math.PI/8)+9*(f%2);
    a.set([value,value,value,255],i);
  }
  const map=new T.DataTexture(a,n,n);
  map.name='Bias-cut twill';map.wrapS=map.wrapT=T.RepeatWrapping;
  map.minFilter=T.LinearMipMapLinearFilter;map.magFilter=T.LinearFilter;
  map.generateMipmaps=true;map.anisotropy=4;map.repeat.set(7,3);map.needsUpdate=true;
  return map;
}

// Seamless fine-grained hide. Keep the relief in the base colour to avoid
// introducing a second normal convention or an optional texture extension.
function leatherGrain(){
  const n=128,pixels=new Uint8Array(n*n*4);
  let state=489;
  const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
  const cell=4,count=n/cell;
  const seeds=Array.from({length:count*count},()=>[random(),random(),random()]);
  for(let i=0;i<n*n;i++){
    const u=(i%n)/cell,v=Math.floor(i/n)/cell;
    let first=9,next=9,shade=0;
    for(let x=Math.floor(u)-1;x<=Math.floor(u)+1;x++)for(let y=Math.floor(v)-1;y<=Math.floor(v)+1;y++){
      const [a,b,c]=seeds[((x+count)%count)+count*((y+count)%count)];
      const distance=(x+a-u)**2+(y+b-v)**2;
      if(distance<first){next=first;first=distance;shade=c;}
      else if(distance<next)next=distance;
    }
    const value=185+24*shade+37*Math.min(1,6*(next-first))+8*random();
    pixels.set([value,value,value,255],4*i);
  }
  const grain=new T.DataTexture(pixels,n,n);
  grain.name='Grained hide';grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.minFilter=T.LinearMipmapLinearFilter;grain.magFilter=T.LinearFilter;
  grain.generateMipmaps=true;grain.anisotropy=4;grain.repeat.set(5,2);grain.needsUpdate=true;
  return grain;
}

export function createFinish(){
  const m={};
  const surface=(id,name,color,metalness,roughness,options={})=>{
    const Kind=options.clearcoat?T.MeshPhysicalMaterial:T.MeshStandardMaterial;
    const value=new Kind({name,color,metalness,roughness,...options});m[id]=value;
    return value;
  };
  surface('paint','Flight Lab · ceramic clearcoat',PAINTS[0].color,.21,.275,{clearcoat:1,clearcoatRoughness:.105,side:T.DoubleSide});
  surface('graphite','Satin graphite',0x232831,.52,.36,{side:T.DoubleSide});
  surface('piano','Obsidian lacquer',0x10141a,.32,.155,{side:T.DoubleSide});
  surface('carbon','Woven carbon',0x373e48,.36,.33,{map:twill(),side:T.DoubleSide});
  surface('gap','Panel reveal',0x06070a,.03,.84,{transparent:true,opacity:.57,depthWrite:false});
  surface('black','Recess',0x07080b,.06,.68,{side:T.DoubleSide});
  surface('rubber','High silica rubber',0x212329,.02,.665,{side:T.DoubleSide});
  surface('metal','Brushed titanium',0xaab4bd,.83,.255,{side:T.DoubleSide});
  surface('wheelBarrel','Rim · bead seat',0x303743,.74,.32,{side:T.DoubleSide});
  surface('alloy','Rim · diamond cut',0xd2d5d9,.89,.21,{side:T.DoubleSide});
  surface('rotor','Brushed steel',0x5d5c5b,.68,.54,{side:T.DoubleSide});
  surface('disc','Brake · carbon ceramic',0xffffff,.67,.465,{side:T.DoubleSide});
  surface('caliper','Brake · vermilion',0xd7300f,.51,.273);
  surface('gold','Anodized damper',0xd69533,.75,.33,{side:T.DoubleSide});
  surface('nozzle','Thermal bronze',0x967157,.76,.36,{side:T.DoubleSide});
  surface('glass','Smoke · canopy',0x0f1b2a,.21,.078,{transparent:true,opacity:.68,depthWrite:false,clearcoat:.86,clearcoatRoughness:.068});
  surface('mirror','Mirror · silver backing',0xe0ebf5,1,.03);
  surface('lens','Headlamp · cover',0x2a455d,.14,.08,{transparent:true,opacity:.226,depthWrite:false});
  surface('whiteLight','Headlamp · guide',0x718c9e,.24,.19,{emissive:0xddf5ff,emissiveIntensity:2.4,side:T.DoubleSide});
  surface('emitter','Headlamp · projector',0x152533,.36,.115,{emissive:0xc4e6ff,emissiveIntensity:1.2,side:T.DoubleSide});
  surface('tailLight','Rear · light pipe',0xd50813,.12,.22,{emissive:0xff0608,emissiveIntensity:1,side:T.DoubleSide});
  surface('redLens','Rear · reflector',0x860515,.32,.16,{side:T.DoubleSide});
  surface('amber','Marker',0xd9660d,.26,.24,{emissive:0xff7614,emissiveIntensity:.48,side:T.DoubleSide});
  surface('leather','Basalt leather',0x2b2e35,.035,.64,{map:leatherGrain(),side:T.DoubleSide});
  surface('stone','Porcelain seat',0xcbc4b6,.04,.67,{side:T.DoubleSide});
  surface('cockpitLight','Cabin · light guide',0x7adee9,.11,.28,{emissive:0x31bccc,emissiveIntensity:1.12,side:T.DoubleSide});
  surface('strap','Restraint webbing',0xef4b25,.06,.74,{side:T.DoubleSide});
  return m;
}
