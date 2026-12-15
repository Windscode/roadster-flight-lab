import * as T from '../vendor/three.module.js';
import {AIR_GATES} from '../air-gates.js';
import {SKYPORTS} from '../skyports.js';

// An RGB stencil, independent of paint colour. Red is ivory paint,
// green carries the station colour and blue is a recessed light lens.
// 1,024² deck, six 512 × 128 destination boards, two maintenance stencils.
// The right column holds 512 × 64 flight corridor plates.
const chalk='#f00',colour='#0f0',light='#00f',blank='#000',tau=2*Math.PI;
function label(g,value,x,y,px,maxWidth,ink=chalk,align='center',bold=700){
  g.textAlign=align;g.textBaseline='middle';g.fillStyle=ink;
  g.font=bold+' '+px+'px Barlow, Arial, "Microsoft YaHei", sans-serif';
  g.fillText(value,x,y,maxWidth);
}
function bar(g,x,y,w,h,ink){
  g.fillStyle=ink;g.fillRect(x,y,w,h);
}
function chevron(g,x,y,w,depth,weight,ink){
  g.beginPath();g.moveTo(x-w/2,y+depth);g.lineTo(x,y);g.lineTo(x+w/2,y+depth);
  g.lineWidth=weight;g.strokeStyle=ink;g.stroke();
}
function ring(g,radius,weight,ink,start=0,length=tau){
  g.beginPath();g.arc(0,0,radius,start,start+length);g.strokeStyle=ink;g.lineWidth=weight;g.stroke();
}
function deck(g){
  g.save();g.translate(512,512);
  ring(g,472,4,chalk);ring(g,416,5,colour);ring(g,290,6,chalk);
  for(let i=0;i<32;i++){
    const a=i*tau/32;
    ring(g,459,13,i%4===0?light:colour,a+.02,tau/32-.04);
  }
  for(let i=0;i<8;i++){
    g.save();g.rotate(i*tau/8);
    ring(g,391,17,i%2?colour:chalk,-.29,.58);
    ring(g,214,6,chalk,-.33,.66);
    ring(g,207,3,colour,-.33,.66);
    for(let j=-3;j<=3;j++){
      g.save();g.rotate(j*.084);
      bar(g,-2,-442,4,j===0?20:10,chalk);
      g.restore();
    }
    if(i%2){
      for(let j=-4;j<=4;j++){
        g.save();g.rotate(j*.053);
        bar(g,-4,-366,8,j%2?18:42,chalk);g.restore();
      }
      for(let j=0;j<3;j++)bar(g,-25,-245-13*j,50,7,colour);
    }else{
      bar(g,-68,-377,136,9,colour);
      label(g,['01','02','03','04'][i/2],0,-337,65,118,chalk,'center',800);
      chevron(g,0,-265,144,32,17,colour);
    }
    g.restore();
  }
  // Split wing mark. Its leading edge points along local +Z.
  for(const side of [1,-1]){
    g.save();g.scale(side,1);
    g.beginPath();g.moveTo(8,-135);g.lineTo(155,18);g.lineTo(56,1);
    g.lineTo(8,72);g.lineTo(8,16);g.lineTo(55,-24);g.lineTo(8,-71);
    g.closePath();g.fillStyle=chalk;g.fill();
    bar(g,11,112,82,9,colour);g.restore();
  }
  label(g,'VESPER',0,92,34,194,colour);
  for(let i=0;i<4;i++){
    g.rotate(Math.PI/2);
    bar(g,-473,-476,151,9,chalk);bar(g,-476,-476,9,156,chalk);
    bar(g,-467,-456,79,11,colour);bar(g,-456,-447,9,72,colour);
    for(let j=0;j<8;j++)bar(g,-442+12*j,-429,6,21,j<3?light:colour);
  }
  g.restore();
}
function board(g,port){
  bar(g,5,5,502,4,colour);bar(g,5,120,502,3,colour);
  bar(g,11,15,150,99,colour);
  label(g,port.code,86,65,78,134,blank,'center',800);
  label(g,port.name,176,45,40,236,chalk,'left');
  label(g,port.word+'   /   VESPER',176,94,25,224,colour,'left');
  for(let j=0;j<3;j++){
    g.save();g.translate(479-18*j,64);g.rotate(Math.PI*.5);
    chevron(g,0,-8,68,16,8,j===0?light:chalk);g.restore();
  }
}
function arch(g,gate){
  bar(g,2,1,508,3,colour);bar(g,2,60,508,3,colour);
  bar(g,4,7,91,50,colour);
  label(g,gate.code,50,32,41,84,blank,'center',800);
  label(g,gate.zh,110,34,32,78,chalk,'left');
  label(g,gate.en.toUpperCase(),196,33,26,132,colour,'left',800);
  bar(g,342,16,2,32,colour);
  label(g,'↔ '+(Math.floor(gate.width*10)/10).toFixed(1)+' m',358,33,26,109,chalk,'left');
  for(let i=0;i<3;i++)bar(g,485,10+i*16,19,13,i===1?light:colour);
}
function service(g){
  const strip=()=>{
    g.fillStyle=colour;
    for(let i=0;i<16;i++){
      const x=i*32;g.beginPath();g.moveTo(x,26);g.lineTo(x+14,4);
      g.lineTo(x+30,4);g.lineTo(x+16,26);g.fill();
    }
  };
  strip();
  label(g,'净 空  /  KEEP CLEAR',256,62,48,454,chalk);
  label(g,'VESPER   •   DECK   SERVICES     /     04',256,103,23,413,colour);
  g.translate(0,128);strip();
  label(g,'PV   /   GRID  MODULE',24,59,38,366,chalk,'left');
  label(g,'LUMEN    10.6    /    RFL   02',24,100,27,351,colour,'left');
  for(let i=0;i<24;i++)bar(g,400+4*i,41,(i%5)%3+1,58,i%3?chalk:colour);
}
export function deckStencil(){
  if(typeof document==='undefined')return new T.Texture();
  const c=document.createElement('canvas');c.width=2048;c.height=1024;
  const g=c.getContext('2d',{alpha:false});bar(g,0,0,c.width,c.height,blank);
  deck(g);
  for(const p of SKYPORTS){
    g.save();g.translate(1024,p.index*128);board(g,p);g.restore();
  }
  g.save();g.translate(1024,768);service(g);g.restore();
  for(const a of AIR_GATES){
    g.save();g.translate(1536,64*a.index);arch(g,a);g.restore();
  }
  const texture=new T.CanvasTexture(c);
  texture.name='Vesper / Skyport enamel, address and inset lights';
  texture.anisotropy=8;
  return texture;
}
