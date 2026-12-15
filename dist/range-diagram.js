import {Quaternion} from './vendor/cannon-es.js';
import {RANGE,targetAt} from './range-program.js';

const gold='#ff995b',teal='#67eee1';
const tau=2*Math.PI;
// Orthographic +Z-up plan and elevation are also available without WebGL.
// Plotted points always refer to O, not a projected silhouette or GPS.
export function createDiagram(canvas,wake){
  const g=canvas.getContext('2d');
  let project, w=1,h=1,route,tracks,design,visible=true,draws=0;
  function resize(){
    w=Math.max(1,canvas.clientWidth);h=Math.max(1,canvas.clientHeight);
    const d=Math.min(devicePixelRatio||1,2);
    canvas.width=w*d;canvas.height=h*d;g.setTransform(d,0,0,d,0,0);
    wake();
  }
  function stroke(x,y,u,v,color,width=1){
    g.beginPath();g.moveTo(x,y);g.lineTo(u,v);
    g.strokeStyle=color;g.lineWidth=width;g.stroke();
  }
  function ring(x,y,r,color,fill=false){
    g.beginPath();g.arc(x,y,r,0,tau);
    if(fill){g.fillStyle=color;g.fill();}else{g.strokeStyle=color;g.lineWidth=1.4;g.stroke();}
  }
  function draw(frame){
    draws++;
    const {position:p,legs}=frame;
    const q=new Quaternion(...['x','y','z','w'].map(k=>frame.quaternion[k]));
    g.fillStyle='#0e1d27';g.fillRect(0,0,w,h);
    const main=w>=640?.68*w:w;
    const lower=Math.min(84,.22*h),upper=Math.min(74,.21*h);
    const x0=Math.min(-4,route.x-3.6,p.x-3.6),x1=Math.max(4,route.x+3.6,p.x+3.6);
    const z0=Math.min(-4,route.z-3.6,p.z-3.6),z1=Math.max(4,route.z+3.6,p.z+3.6);
    const scale=Math.max(2,Math.min((main-20)/(x1-x0),(h-lower-upper)/(z1-z0)));
    const X=x=>main*.5+((x1+x0)/2-x)*scale,Z=z=>(h+upper-lower)*.5+((z1+z0)/2-z)*scale;
    project=r=>({x:X(r.x),y:Z(r.z)});
    const step=scale>=18?1:5,units=scale*step;
    for(let i=X(0)%units;i<main;i+=units)stroke(i,0,i,h,'#253849');
    for(let j=Z(0)%units;j<h;j+=units)stroke(0,j,main,j,'#253849');
    g.font='600 12px Consolas, monospace';g.fillStyle='#b9ccdc';
    g.fillText('+Z ↑     ← +X',15,upper);
    stroke(16,upper+12,16+units,upper+12,'#a5bac9',2);
    g.fillText(step+' m',21+units,upper+16);
    for(const [x,z,c] of [[0,0,gold],[route.x,route.z,teal]]){
      ring(X(x),Z(z),RANGE.padM*scale,c+'0f',true);
      ring(X(x),Z(z),RANGE.padM*scale,c);
      ring(X(x),Z(z),3,c,true);
    }
    if(visible){
      if(route.control!=='drop'&&route.control!=='manual'){
        g.setLineDash([4,5]);stroke(X(0),Z(0),X(route.x),Z(route.z),'#e9f2fc');g.setLineDash([]);
      }
      tracks.forEach((track,j)=>{
        g.beginPath();
        for(const {position:r} of track.frames)g.lineTo(X(r.x),Z(r.z));
        g.strokeStyle=j?gold:teal;g.lineWidth=1.75;g.stroke();
      });
    }
    const screen=local=>{
      const r=q.vmult(local);return [X(p.x+r.x),Z(p.z+r.z)];
    };
    for(const n of [...design.payloads,...design.nozzles]){
      const [x,y]=screen(n.position);
      stroke(X(p.x),Z(p.z),x,y,'#9daeca',2);
      ring(x,y,Math.max(3,(n.massKg?.25:.13)*scale),n.massKg?'#d5e4f4':teal,true);
    }
    g.beginPath();
    for(const [x,z] of [[-.8,1.1],[.8,1.1],[.8,-1.1],[-.8,-1.1]])g.lineTo(...screen({x,y:0,z}));
    g.closePath();g.fillStyle='#473727';g.fill();g.strokeStyle=gold;g.lineWidth=2;g.stroke();
    for(const leg of legs)ring(...screen({...leg,y:leg.compressionM-1}),3.2,leg.normalN>0?teal:white,true);
    ring(X(p.x),Z(p.z),2.5,white,true);
    if(main===w)return;
    const dh=h-lower-upper,dw=w-main;
    const top=Math.max(3,route.height+2,p.y+1.75);
    const Y=y=>h-lower-y*dh/top;
    const P=z=>main+16+(z1-z)*(dw-32)/(z1-z0);
    g.fillStyle='#10212b';g.fillRect(main,0,dw,h);
    g.fillStyle=white;g.fillText('↑ Y      ← Z',main+16,upper);
    for(let j=0;j<top;j+=top>=12?3:1)stroke(main+16,Y(j),w-16,Y(j),j?'#2f424f':white);
    if(visible){
      if(route.control!=='drop'&&route.control!=='manual'){
        g.setLineDash([4,4]);g.beginPath();
        for(let i=0;i<=100;i++){
          const {position:r}=targetAt(route,route.duration*i/100);
          g.lineTo(P(r.z),Y(r.y));
        }
        g.strokeStyle=white;g.lineWidth=1;g.stroke();g.setLineDash([]);
      }
      tracks.forEach((track,j)=>{
        g.beginPath();
        for(const {position:r} of track.frames)g.lineTo(P(r.z),Y(r.y));
        g.strokeStyle=j?gold:teal;g.lineWidth=2;g.stroke();
      });
    }
    stroke(P(p.z),Y(p.y),P(p.z),Y(0),'#75e3ec',1);
    ring(P(p.z),Y(p.y),4,teal,true);
    g.fillText(p.y.toFixed(2)+' m',P(p.z)-18,Y(p.y)-10);
  }
  const white='#edf5f8';
  resize();
  return {webgl:false,resize,draw,project:r=>project?.(r),paths:v=>{visible=v;wake();},
    mount(recipe,rows){route=recipe.program;tracks=rows;design=recipe.design;wake();},
    dispose(){},inspect:()=>({webgl:false,frames:draws})};
}
