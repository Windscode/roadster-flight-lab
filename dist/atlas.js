import {CITY_BUILDINGS,CITY_LOCATIONS} from './city-data.js';
import {CITY_NAV_ROADS} from './city-navigation.js';
import {pavementPixels} from './harbor/pavement.js';

const extent=640;
const size=1536;
const ratio=size/(2*extent);
const ramps=CITY_NAV_ROADS.filter(r=>r.source==='CITY_ROUTES'||r.id==='skyway');

// The same ground plan is used in the material atlas, the district view and
// the cockpit. The overlay is cartographic only. Navigation uses 3-D roads.
export function atlasPoint(x,z){
  return [(extent-x)*ratio,(extent-z)*ratio];
}

function createBackdrop(document){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const g=canvas.getContext('2d');
  const image=g.createImageData?.(size,size);
  if(!image||!image.data)return null;
  const ground=pavementPixels(size);
  const data=image.data;
  // Vehicle +Z (north) points up, vehicle +X points to the left.
  for(let i=0,j=ground.length-4;i<data.length;i+=4,j-=4){
    const a=ground[j+3],r=ground[j],b=ground[j+2];
    const rgb=a===255?0x1b4740
      :a===0?(b>r+12?0x163a53:r===68?0x425c71:0x344b5a)
      :a===148?0x192c3b:0x213542;
    data[i]=rgb>>16;data[i+1]=(rgb>>8)&255;data[i+2]=rgb&255;data[i+3]=255;
  }
  g.putImageData(image,0,0);
  g.lineWidth=1.2;
  for(const b of CITY_BUILDINGS){
    const [x,z]=atlasPoint(b.x+b.w/2,b.z+b.d/2);
    g.fillStyle=b.height>90?'#142230':'#192937';
    g.strokeStyle='#3a5162';
    g.fillRect(x,z,b.w*ratio,b.d*ratio);g.strokeRect(x,z,b.w*ratio,b.d*ratio);
    g.fillStyle='#273e50';g.fillRect(x+4,z+4,(b.w*ratio-8),(b.d*ratio-8));
  }
  return canvas;
}

function drawLine(c,points,x,z,color,width,dash=[]){
  c.strokeStyle=color;c.lineWidth=width;c.setLineDash(dash);c.beginPath();
  points.forEach((p,i)=>i?c.lineTo(x(p[0]),z(p[2])):c.moveTo(x(p[0]),z(p[2])));
  c.stroke();c.setLineDash([]);
}

export function trafficMarkers(context,cars,px,pz,scale=1){
  if(!cars)return;
  for(const car of cars){
    const {position:p,quaternion:q}=car;
    const yaw=Math.atan2(2*(q.x*q.z+q.y*q.w),1-2*(q.x*q.x+q.y*q.y));
    const length=car.kind==='shuttle'?14:11;
    context.save();
    context.translate(px(p.x),pz(p.z));context.rotate(-yaw);context.scale(scale,scale);
    context.fillStyle=car.signal==='hazard'?'#ffa268':'#64ebff';
    context.strokeStyle='#112331';context.lineWidth=1.8;
    context.beginPath();context.moveTo(0,-length*.62);context.lineTo(4,-length*.2);
    context.lineTo(4,length*.5);context.lineTo(-4,length*.5);context.lineTo(-4,-length*.2);
    context.closePath();context.fill();context.stroke();
    if(car.brake>.18){context.fillStyle='#ff6743';context.fillRect(-3,length*.5-2,6,2);}
    context.restore();
  }
}
export function carMarker(g,x,z,heading,scale=1){
  g.save();g.translate(x,z);g.rotate(-heading*Math.PI/180);
  g.fillStyle='#ffffff';g.strokeStyle='#0c1723';g.lineWidth=3*scale;
  g.beginPath();g.moveTo(0,-17*scale);g.lineTo(-10*scale,10*scale);
  g.lineTo(0,6*scale);g.lineTo(10*scale,10*scale);g.closePath();g.stroke();g.fill();
  g.restore();
}

export function createAtlas(canvas){
  const mini=canvas.getContext('2d'),w=canvas.width;
  let backdrop;
  function layer(c,x,z,scale){
    if(backdrop===undefined)backdrop=createBackdrop(canvas.ownerDocument);
    if(!backdrop)return;
    const [u,v]=atlasPoint(x,z),span=c.canvas.width/scale*ratio;
    c.drawImage(backdrop,u-span/2,v-span/2,span,span,0,0,c.canvas.width,c.canvas.height);
  }
  function drawLocal(data,nav,route){
    const c=mini,{x,z}=data.position;
    const range=Math.max(90,Math.min(245,89+Math.abs(data.forwardSpeedKmh||0)*.55+Math.max(0,data.position.y-12)*1.4));
    const scale=w/(2*range),px=v=>w/2+(x-v)*scale,pz=v=>w/2+(z-v)*scale;
    c.save();c.fillStyle='#0c1927';c.fillRect(0,0,w,w);
    layer(c,x,z,scale);
    c.lineCap='round';c.lineJoin='round';
    for(const road of CITY_NAV_ROADS){
      const elevated=ramps.includes(road);
      drawLine(c,road.points,px,pz,elevated?'#946b3d':'#668193',road.width*scale);
      drawLine(c,road.points,px,pz,elevated?'#f1c990':'#baccda',2,elevated?[7,6]:[3,9]);
    }
    for(const s of CITY_LOCATIONS){
      const dx=px(s.position[0]),dz=pz(s.position[2]);
      if(dx<0||dz<0||dx>w||dz>w)continue;
      c.fillStyle='#8ad9ba';c.strokeStyle='#122431';c.lineWidth=3;
      c.beginPath();c.arc(dx,dz,6,0,Math.PI*2);c.fill();c.stroke();
    }
    const path=route?.route.waypoints.map(p=>[p.x,0,p.z])??nav.path;
    if(path?.length>1){
      const off=!route&&(nav.offRoute||nav.status==='airborne');
      const color=off?'#ffb477':'#6bf1e0';
      drawLine(c,path,px,pz,'#142234',12);
      drawLine(c,path,px,pz,color,7,off?[9,8]:[]);
      const last=path.at(-1),dx=px(last[0]),dy=pz(last[2]);
      c.fillStyle=color;c.beginPath();c.arc(dx,dy,10,0,Math.PI*2);c.fill();
      c.fillStyle='#0d1a24';c.beginPath();c.arc(dx,dy,5,0,Math.PI*2);c.fill();
    }
    c.beginPath();c.arc(w/2,w/2,24,0,Math.PI*2);c.fillStyle='#0c182aa6';c.fill();
    trafficMarkers(c,data.serviceVehicles,px,pz,1.12);
    carMarker(c,w/2,w/2,data.headingDeg,1.2);
    c.lineWidth=2;c.strokeStyle='#fff';c.beginPath();
    const bar=range>160?50:25;
    c.moveTo(12,w-12);c.lineTo(12+bar*scale,w-12);c.stroke();
    c.font='bold 16px Consolas,monospace';c.textAlign='left';c.fillStyle='#f1f8fe';
    c.fillText(bar+' m',12,w-19);
    c.restore();
  }
  return {drawLocal,drawOverview:(g,scale)=>layer(g,0,0,scale)};
}
