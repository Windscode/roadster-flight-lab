import * as T from './vendor/three.module.js';
import {PI,cos,sin,abs,max,mix,clamp,ramp,steps,part,node,Batch,turn} from './automotive-mesh.js';
import {bonnet} from './roadster-body.js';

export const VEHICLE_DRIVER_VIEW=Object.freeze({
  position:Object.freeze([.322,.47,-.407]),target:Object.freeze([.322,-1.47,20]),
  scope:'Left-seat eye point in the experimental cockpit. Authored sightline, not a visibility certification.'
});
export const VEHICLE_STEERING_PRESENTATION=Object.freeze({
  ratio:12,maxRoadWheelAngleRad:.49,
  scope:'Display linkage only, driven by measured steering.'
});

// Shared datums for the rendered screen, bezel, steering column and
// line-of-sight checks. Coordinates refer to the centre of the active face.
export const INSTRUMENT_FACE=Object.freeze({
  x:.322,y:.235,z:.433,width:.375,height:.103,tilt:.251
});
const column={x:.322,y:.058,z:.241,tilt:.20};

// A missed downward range can retain world Y in legacy telemetry.
// Never label that fallback as measured height above the local surface.
export function cockpitAltitude({altitude,altitudeHit}){
  return altitudeHit!==false&&Number.isFinite(altitude)&&altitude>=0&&altitude<=200.0001
    ?altitude.toFixed(1)+' m':'—';
}

// The main HUD reports speed over the ground. In particular, gaining
// altitude over a fixed pad should only move the vertical-speed readout.
export function cockpitGroundSpeed(t){
  const {x,z}=t.velocity??{};
  if(Number.isFinite(x)&&Number.isFinite(z))return Math.hypot(x,z)*3.6;
  const magnitude=t.speedKmh??0,vertical=(t.verticalSpeed??0)*3.6;
  return Math.sqrt(max(0,magnitude*magnitude-vertical*vertical));
}

// Orthographic attitude ball. The unit world-up vector expressed in body
// coordinates fixes both the roll and the signed height of the projected
// horizon. This remains continuous through inverted and nose-vertical poses.
export function cockpitFlightCue({quaternion:q,velocity:v}) {
  if(!q||![q.x,q.y,q.z,q.w].every(Number.isFinite))return null;
  const attitude=new T.Quaternion(q.x,q.y,q.z,q.w);
  const norm=attitude.lengthSq();
  if(!Number.isFinite(norm)||norm<1e-12)return null;
  const forward=new T.Vector3(0,0,1).applyQuaternion(attitude.normalize());
  const up=new T.Vector3(0,1,0).applyQuaternion(attitude.conjugate());
  const heading=Math.hypot(forward.x,forward.z);
  const roll=heading>1e-8?Math.atan2(up.x,up.y):0,horizon=clamp(up.z,-1,1);
  // Ground track relative to the horizontal projection of the nose. Hide
  // it near vertical, where arbitrarily small errors can flip the bearing.
  const valid=heading>sin(2*PI/180)&&Number.isFinite(v?.x)&&Number.isFinite(v?.z);
  const steady=valid&&Math.hypot(v.x,v.z)<.05;
  const track=valid&&!steady?Math.atan2(v.z*forward.x-v.x*forward.z,v.x*forward.x+v.z*forward.z):null;
  return {roll,horizon,track,steady};
}

// Positive body X is the driver's left. Use the steering rack, not the
// handwheel's apparent orientation after the 12:1 linkage wraps around.
export function cockpitDriveCue(t,brakeLight=false) {
  const steer=Number.isFinite(t.steeringCentreDeg)?(Math.round(t.steeringCentreDeg*10)/10||0):null;
  const recovered=t.energyAccounting?.chargePowerW??t.driveAccounting?.chargePowerW;
  const regen=Number.isFinite(recovered)&&recovered>=50?(recovered/1000).toFixed(1):null;
  const direction=t.mode==='hover'?'H':t.mode==='manual'?'M':t.forwardSpeedKmh<-.5?'R':'D';
  const service=(t.brake??t.brakeInput??t.driverInput?.brake??0)>.02;
  return {direction,steer,regen,braking:brakeLight?(service?'BRAKE':'DECEL'):null};
}

function instruments(parent,m){
  // Render telemetry directly on the binnacle. No additional simulation tick.
  if(typeof document==='undefined'||typeof CanvasRenderingContext2D==='undefined')return null;
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=256;
  const c=canvas.getContext('2d');if(!c)return null;
  c.scale(canvas.width/960,canvas.height/264);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  map.name='Live instrument display';
  const panel=new T.MeshBasicMaterial({map,toneMapped:false});
  const {x,y,z,width,height,tilt}=INSTRUMENT_FACE;
  const screen=part(parent,'Instruments',new T.PlaneGeometry(width,height).rotateY(PI),panel,[x,y,z],false);
  screen.rotation.x=tilt;
  screen.receiveShadow=false;
  const ink='#f2f8f6',teal='#55e7db',dim='#b1c3d1',orange='#ff7441';
  const label=(s,x,y,size,color=ink,align='left',weight=500)=>{
    c.fillStyle=color;c.font=weight+' '+size+'px Arial, sans-serif';c.textAlign=align;c.fillText(s,x,y);
  };
  const line=(x,y,x2,y2,width,color)=>{
    c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.strokeStyle=color;c.lineWidth=width;c.stroke();
  };
  function flightInstruments({roll,horizon,track,steady}) {
    const circle=(r,fill,edge)=>{
      c.beginPath();c.arc(0,0,r,0,2*PI);
      if(fill){c.fillStyle=fill;c.fill();}
      if(edge){c.lineWidth=3;c.strokeStyle=edge;c.stroke();}
    };
    c.save();c.translate(280,143);
    const radius=53,h=radius*horizon;
    circle(radius,'#196383');
    c.save();c.clip();c.rotate(-roll);
    c.beginPath();c.moveTo(-radius,0);
    if(abs(h)<.1)c.lineTo(radius,0);
    else c.ellipse(0,0,radius,abs(h),0,PI,0,h>0);
    c.lineTo(radius,60);c.lineTo(-radius,60);c.closePath();
    c.fillStyle='#814634';c.fill();
    c.lineWidth=3;c.strokeStyle=ink;c.stroke();
    c.restore();circle(radius,null,'#7994a6');
    for(const sign of [-1,1]){
      line(sign*42,0,sign*21,0,10,'#15181a');line(sign*42,0,sign*21,0,6,'#ffc680');
    }
    circle(7,'#ffc680','#15181a');c.restore();
    c.save();c.translate(680,143);
    circle(radius,'#10202c','#708a9b');
    for(let i=0;i<4;i++){
      line(0,-51,0,-40,i===0?7:4,i===0?ink:'#94a8b5');
      c.rotate(PI/2);
    }
    if(track!=null){
      c.rotate(track);
      line(0,19,0,-32,8,teal);
      line(-16,-13,2,-34,8,teal);line(16,-13,-2,-34,8,teal);
    }else if(steady)circle(9,teal);
    else line(-19,0,19,0,6,dim);
    c.restore();
    label('ATT',280,234,24,dim,'center',700);
    label('TRK',680,234,24,dim,'center',700);
  }
  function driveInstruments({direction,steer,regen,braking}){
    if(regen)label('REGEN   +'+regen+' kW',480,36,26,teal,'center',700);
    label(direction,280,168,58,orange,'center',700);
    if(braking)label(braking,280,234,24,'#ff9866','center',700);
    if(steer===null)return;
    const limit=VEHICLE_STEERING_PRESENTATION.maxRoadWheelAngleRad*180/PI;
    const px=480-184*clamp(steer/limit,-1,1);
    line(296,74,664,74,4,'#3d5665');
    for(let i=-4;i<=4;i++){
      const x=480+i*46,h=i===0?10:i%2===0?7:4;
      line(x,74-h,x,74+h,4,dim);
    }
    line(480,74,px,74,6,teal);line(px,62,px,86,10,teal);
    const angle=steer===0?'0°':(steer>0?'L ':'R ')+abs(steer).toFixed(1)+'°';
    label(angle,680,163,36,steer?teal:ink,'center',700);
    label('STEER',680,234,24,dim,'center',700);
  }
  let last=-Infinity,stamp=null,sample=null;
  function update(t={},force=false,brake=false){
    const time=t.simTime??0;
    if(!force&&time>=last&&time-last<.05)return;
    last=time;
    const speed=cockpitGroundSpeed(t),drive=(t.mode??'drive').toUpperCase();
    const energy=(t.energyKWh??0).toFixed(1),pressure=Math.round(t.pressureBar??0);
    const altitude=cockpitAltitude(t),level=t.supplyMode==='bench'?1:clamp(t.usableGasFraction??t.gasFraction??0);
    const flight=(t.contactCount??4)===0&&drive!=='DRIVE';
    const cue=flight?cockpitFlightCue(t):null;
    const decimals=flight&&speed<30?1:0;
    const v=decimals?speed.toFixed(decimals):Math.round(speed);
    const rack=flight?null:cockpitDriveCue(t,brake);
    const bench=t.supplyMode==='bench',bars=Math.ceil(21*level);
    const climb=flight?(abs(t.verticalSpeed??0)<.05?0:t.verticalSpeed).toFixed(1):'';
    // The HUD can reuse the exact sample even when the texture is unchanged.
    sample=Object.freeze({simTime:time,speedKmh:Number(v),worldHeightM:t.heightWorld,
      climbMps:t.verticalSpeed,decimals});
    const identity=[v,drive,energy,pressure,altitude,rack?.direction,rack?.steer,rack?.regen,rack?.braking,bench,bars,climb,
      cue?.roll.toFixed(2),cue?.horizon.toFixed(2),cue?.track?.toFixed(2),cue?.steady].join('/');
    if(stamp===identity)return;stamp=identity;
    c.fillStyle='#081018';c.fillRect(0,0,960,264);
    label('FLIGHT LAB     /     02',24,36,23,dim,'left',700);
    label(rack?.direction==='R'?'REVERSE':drive,936,36,23,teal,'right',700);
    line(24,53,936,53,1,'#385065');
    if(flight){
      label('V/S   '+(+climb>0?'+':'')+climb+' m/s',480,83,30,teal,'center',700);
      if(cue)flightInstruments(cue);
    }else driveInstruments(rack);
    label(String(v),480,193,flight?119:131,ink,'center',700);label(flight?'GS  km/h':'km/h',480,234,25,dim,'center',700);
    label('BATTERY',26,98,23,dim,'left',700);label(energy+' kWh',26,138,34);
    label('PRESSURE',26,188,23,dim,'left',700);label(pressure+' bar',26,228,34);
    label('CG AGL',936,98,23,dim,'right',700);label(altitude,936,138,34,ink,'right');
    label(bench?'SUPPLY':'GAS',936,188,23,dim,'right',700);
    if(bench)label('EXTERNAL',936,228,30,teal,'right',700);
    else for(let i=0;i<21;i++)line(751+i*9,210,751+i*9,228,5,i<bars?(bars<=4?orange:teal):'#2b414e');
    map.needsUpdate=true;
  }
  update({},true);
  return {screen,update,get sample(){return sample;}};
}

function steering(parent,m,lod){
  const yoke=node(parent,'Steering yoke',[column.x,column.y,column.z]);
  yoke.rotation.x=column.tilt;yoke.scale.set(.89,.89,1);
  const grip=new Batch(yoke,'Yoke');
  grip.block(m.leather,[0,0,0],.142,.071,.058,.022,null,2);
  grip.block(m.piano,[0,-.002,-.031],.094,.05,.009,.004);
  grip.cylinder(m.graphite,[0,0,.065],.041,.102,'z',24);
  for(const side of [-1,1]){
    grip.pipe(m.leather,[
      [side*.099,.107,0],[side*.129,.106,.001],[side*.159,.067,.003],[side*.166,.025,.004],
      [side*.158,-.055,.001],[side*.127,-.09,0],[side*.024,-.103,0]
    ],.018,lod?10:6,lod?28:16);
    grip.block(m.graphite,[side*.1,.107,0],.026,.036,.036,.011);
    grip.block(m.amber,[side*.1,.107,-.017],.013,.009,.003,0);
    grip.pipe(m.metal,[[side*.023,-.028,.007],[side*.066,-.061,0],[side*.096,-.093,0]],.009,6,8);
    grip.block(m.graphite,[side*.107,.0,0],.107,.04,.032,.013,[0,0,side*.05]);
    grip.cylinder(m.metal,[side*.103,0,-.021],.013,.012,'z',12);
    grip.cylinder(m.black,[side*.103,0,-.029],.01,.003,'z',12);
    grip.block(m.cockpitLight,[side*.132,.003,-.019],.013,.003,.002,0);
    for(const y of [-.004,.004])grip.block(m.metal,[side*.103,y,-.031],.012,.001,.002,0);
    if(lod){
      // Thumb-rest inlays and tactile shift marks.
      grip.pipe(m.graphite,[[side*.126,.105,-.015],[side*.157,.066,-.015],[side*.166,.022,-.014],[side*.158,-.047,-.014]],.0027,5,11);
      grip.block(m.metal,[side*.131,.059,.024],.014,.002,.002,0);
      if(side<0)grip.block(m.metal,[side*.131,.059,.024],.002,.014,.002,0);
      for(let i=0;i<4;i++)grip.block(m.graphite,[side*(.101+.007*i),-.101+.002*i,-.011],.002,.009,.004,0);
    }
    grip.block(m.graphite,[side*.13,.027,.037],.041,.086,.009,.004,[.22,0,0]);
  }
  const crest=[[.023,-.012],[.009,.012],[-.016,.012],[-.009,0],[.007,0],[-.007,-.013]];
  for(let i=1;i<crest.length;i++)grip.rail(m.strap,[...crest[i-1],-.037],[...crest[i],-.037],.0027,6);
  grip.block(m.leather,[0,-.103,0],.067,.036,.034,.014);
  grip.finish();
  return yoke;
}

function seat(parent,m,lod,x,restraints){
  const shell=node(parent,'Composite bucket',[x,0,0]),b=new Batch(shell,'Seat');
  const back=(u,v)=>{
    const q=2*u-1,w=.201+.041*sin(v*PI)-.099*ramp(.643,.89,v);
    const y=mix(-.08,.463,v),z=-.419-.221*v+.096*q*q+.041*sin(PI*v);
    return [q*w,y,z];
  };
  const n=lod?18:10;
  b.grid(m.stone,n,n,back,[0,0,1]);
  b.grid(m.carbon,n,n,(u,v)=>{const [x,y,z]=back(u,v);return [x,y,z-.048];},[0,0,-1]);
  b.block(m.leather,[0,-.079,-.122],.443,.108,.605,.047,[.07,0,0],2);
  // Fluted squab over a compact carbon shell with a contrasting welt.
  const pad=(u,v,dy=0)=>{
    const f=2*u-1,z=.148-.538*v;
    return [.163*f*(1-.07*v),-.012+.043*v+.023*f*f+.005*sin(v*PI*10)+dy,z];
  };
  b.grid(m.stone,n,n*2,(u,v)=>pad(u,v),[0,1,0]);
  for(const side of [0,1]){
    b.grid(m.stone,2,n*2,(u,v)=>pad(side,v,-.046*u),[2*side-1,0,0]);
    b.grid(m.stone,n,2,(u,v)=>pad(u,side,-.048*v),[0,0,1-2*side]);
    b.pipe(m.leather,steps(n*2,v=>pad(side,v,.002)),.004,5);
  }
  if(lod)for(let i=0;i<5;i++){
    const v=.146+i*.183;
    b.pipe(m.leather,steps(n,u=>pad(.04+.92*u,v,.002)),.00125,4);
  }
  b.block(m.stone,[0,.472,-.64],.241,.172,.154,.056,[-.31,0,0],3);
  b.pipe(m.leather,steps(8,t=>back(t,1)),.012,6);
  for(const side of [-1,1]){
    const u=side>0?1:0;
    b.pipe(m.leather,steps(n,v=>back(u,v)),.028,8);
    b.pipe(m.graphite,steps(n,v=>{const [x,y,z]=back(u,v);return [x,y,z-.03];}),.024,8);
    b.pipe(m.leather,[[side*.204,-.037,.12],[side*.205,.005,-.211],[side*.213,.064,-.37]],.048,8,13);
    b.block(m.black,[side*.092,.332,-.526],.083,.031,.07,.013);
    if(lod){
      b.block(m.graphite,[side*.144,-.126,-.104],.04,.017,.628,.005);
      b.block(m.metal,[side*.144,-.115,-.104],.022,.009,.631,.003);
      for(const z of [.167,-.38])b.cylinder(m.graphite,[side*.144,-.108,z],.009,.011,'y',6);
      b.pipe(m.strap,steps(n,v=>{const [x,y,z]=back(u,v);return [x-side*.011,y,z+.026];}),.00225,5);
      b.block(m.graphite,[side*.215,-.038,-.308],.021,.122,.155,.01,[-.23,0,0]);
      b.cylinder(m.metal,[side*.228,-.021,-.321],.031,.009,'x',18);
      b.cylinder(m.graphite,[side*.236,-.021,-.321],.023,.008,'x',9);
    }
    if(restraints){
      const strap=(u,v)=>[side*(.021+.078*v+.046*(u-.5)),.058+.277*v,-.246-.277*v-.036*sin(PI*v)];
      b.grid(m.strap,2,16,strap,[0,0,1]);
      b.grid(m.strap,3,12,(u,v)=>[side*(.014+.178*v),.058+.019*sin(PI*v)-.041*v,
        -.242-.037*v+.044*(u-.5)],[0,1,0]);
      const [a,y,z]=strap(.5,.47);
      b.block(m.metal,[a,y,z],.061,.035,.013,.004,[-.78,0,side*-.18]);
      b.block(m.graphite,[a,y+.005,z+.006],.043,.013,.009,.002,[-.78,0,side*-.18]);
      if(lod===2)for(const f of [.074,.926]){
        b.pipe(m.leather,steps(n,v=>strap(f,v)),.00087,4);
      }
    }
  }
  if(restraints){
    b.cylinder(m.graphite,[0,.055,-.245],.045,.027,'z',24);
    b.cylinder(m.metal,[0,.055,-.229],.034,.01,'z',24);
    b.cylinder(m.caliper,[0,.055,-.221],.028,.012,'z',24);
  }
  if(lod)for(let i=0;i<5;i++){
    const v=.138+.096*i;
    b.pipe(m.leather,steps(13,u=>back(.112+.776*u,v)),.0018,4);
  }
  b.finish();return shell;
}

function dashboard(parent,m,lod){
  const batch=new Batch(parent,'Dashboard');
  const top=(u,v)=>{
    const f=2*u-1,w=abs(f),z=.49+.521*v-.231*v*f*f;
    return [f*(.742+.078*v),.185+.038*sin(v*PI)-.014*w*w+.009*cos(3*PI*u),z];
  };
  batch.grid(m.leather,48,16,top,[0,1,0]);
  if(lod){
    // Piping and individual lock stitches follow the compound dash pad.
    // Trace the trim in parameter space so the two rows stay parallel.
    const stitch=(u,v,h)=>{
      const [x,y,z]=top(u,v);
      return [x,y+h,z];
    };
    batch.pipe(m.graphite,steps(52,u=>stitch(u,.137,.0005)),.0039,6);
    for(let j=0;j<(lod===2?2:1);j++){
      const v=.116-.028*j;
      for(let i=0;i<132;i++){
        batch.rail(m.rotor,stitch((i+.11)/132,v,.0016),stitch((i+.8)/132,v,.0016),.00079,4);
      }
    }
    // Contrasting trim at the ends and a recessed centre light sensor.
    batch.cylinder(m.graphite,[.02,.233,.766],.025,.005,'y',22);
    batch.cylinder(m.piano,[.02,.237,.766],.018,.005,'y',22);
    batch.ring(m.metal,[.02,.238,.766],.020,.0011,'y',20,4);
  }
  batch.grid(m.black,32,4,(u,v)=>{
    const [x,y,z]=top(u,1),q=2*u-1,a=bonnet(.807*q,1.015-.268*q*q);
    return [mix(x,a[0],v),mix(y,a[1],v),mix(z,a[2],v)];
  },[0,1,0]);
  batch.grid(m.graphite,32,8,(u,v)=>{
    const [x,y,z]=top(u,0);
    return [x,y-.20*v,z+.088*v-.013*sin(v*PI)];
  },[0,0,-1]);
  for(const [material,v,r] of [[m.cockpitLight,.021,.003],[m.metal,.057,.0048],[m.black,.075,.015]]){
    batch.pipe(material,steps(36,u=>{
      const [x,y,z]=top(u,0);return [x,y-v,z+.24*v-.004];
    }),r,6);
  }
  // Recessed demister slots under the windscreen, fascia vents and the
  // dark footwell close the view around the left-hand steering column.
  for(const side of [-1,1]){
    const grille=(u,v,q=.0013)=>{
      const p=top(.5+side*(.049+.315*u),.55+.13*v);p[1]+=q;
      return p;
    };
    batch.grid(m.black,14,4,(u,v)=>grille(u,v),[0,1,0]);
    for(const f of [.28,.59,.86])batch.pipe(m.graphite,steps(14,u=>grille(u,f,.0032)),.0023,5);
    if(lod)for(let i=0;i<14;i++)batch.rail(m.graphite,grille(i/14,.08),grille(i/14,.94),.0018,4);
  }
  for(const [x,w] of [[.606,.126],[.029,.157],[-.506,.289]]){
    batch.block(m.leather,[x,.09,.519],w+.031,.077,.048,.015,[.17,0,0]);
    batch.block(m.black,[x,.09,.494],w,.049,.017,.008,[.17,0,0]);
    for(const y of [-.014,0,.014])batch.block(m.graphite,[x,.09+y,.486+.17*y],w-.014,.005,.017,.002,[.28,0,0]);
    batch.block(m.metal,[x+.014,.09,.478],.012,.025,.011,.004,[.17,0,0]);
  }
  batch.block(m.black,[.351,-.075,.673],.571,.163,.108,.028,[.12,0,0]);
  for(const [x,w] of [[.246,.063],[.414,.112]]){
    batch.block(m.metal,[x,-.086,.54],w,.11,.016,.006,[.35,0,0]);
    for(const h of [-.032,0,.032])batch.block(m.graphite,[x,-.082+h,.53+.36*h],w-.007,.013,.011,.003,[.35,0,0]);
  }
  const {x,y,z,tilt}=INSTRUMENT_FACE;
  batch.block(m.leather,[x,y-.046,z+.086],.387,.136,.111,.035,[.21,0,0]);
  batch.block(m.piano,[x,y-.006,z+.026],.414,.136,.046,.021,[tilt,0,0],2);
  const shaft=t=>[column.x,column.y-t*sin(column.tilt),column.z+t*cos(column.tilt)];
  // The fixed bearing sleeve is coaxial with the rotating hub.
  batch.rail(m.graphite,shaft(.096),shaft(.342),.041,18);
  batch.rail(m.metal,shaft(.109),shaft(.115),.043,18);
  batch.add(m.graphite,turn([[.041,.116],[.045,.116],[.046,.142],[.055,.148],[.058,.19],[.078,.324]],'z',26),
    shaft(0),[column.tilt,0,0]);
  batch.rail(m.piano,shaft(.154),shaft(.18),.058,24);
  batch.block(m.leather,[column.x,.072,.526],.277,.154,.106,.039,[column.tilt,0,0],2);
  batch.block(m.piano,[0,.004,.286],.151,.224,.04,.012,[.84,0,0]);
  batch.block(m.graphite,[0,-.081,.082],.146,.118,.674,.021);
  batch.cylinder(m.metal,[0,-.008,.073],.036,.03,'y',32);
  batch.cylinder(m.black,[0,.009,.073],.03,.007,'y',32);
  if(lod){
    batch.ring(m.graphite,[0,.011,.073],.023,.0011,'y',22,4);
    batch.block(m.amber,[0,.013,.091],.002,.001,.015,0);
    for(let i=0;i<26;i++){
      const a=i*PI/13;
      batch.rail(m.graphite,[.036*cos(a),-.019,.073+.036*sin(a)],[.036*cos(a),.005,.073+.036*sin(a)],.001,5);
    }
  }
  for(let i=0;i<4;i++){
    const y=.069-i*.03,z=.308-i*.034;
    batch.block(m.graphite,[0,y,z],.123,.033,.009,.003,[.84,0,0]);
    batch.block(m.leather,[0,y+.003,z-.003],.111,.024,.005,.002,[.84,0,0]);
    // Small inlaid symbols on the console face.
    const mark=(x,h)=>[x,y+.008+.668*h,z-.007+.744*h];
    const glyphs=[
      [[-.034,-.004],[-.03,.005],[-.018,.005],[-.014,-.004],[-.034,-.004]],
      [[-.034,.003],[-.027,-.004],[-.02,.003],[-.017,.003]],
      [[-.034,.002],[-.026,.005],[-.019,.002],[-.016,-.005],[-.024,-.002],[-.034,-.005]],
      [[-.035,-.003],[-.028,.004],[-.022,-.003],[-.016,.004]]
    ];
    const path=glyphs[i];
    for(let k=1;k<path.length;k++)batch.rail(m.metal,mark(...path[k-1]),mark(...path[k]),.00115,5);
    for(let j=0;j<=i;j++)batch.rail(m.cockpitLight,mark(.006+.005*j,-.0018),mark(.006+.005*j,.0018),.001,4);
    batch.block(i===1?m.amber:m.cockpitLight,[.043,.070-i*.03,.292-i*.034],.012,.004,.005,0,[.84,0,0]);
  }
  for(const side of [-1,1]){
    const trim=t=>{
      const z=mix(.745,-1.395,t),[x,y]=bonnet(side*.807,z);
      return [x,y-.012,z];
    };
    // Fold the rear edge onto a parcel shelf above the swept wheel tub.
    // A full-depth door card here would show through the arch.
    const sidePanel=(u,v)=>{
      const [x,y,z]=trim(u);
      const bottom=mix(y-.391,.239,ramp(-.864,-1.168,z));
      return [x-side*(.084*sin(PI*v)+.063*v),mix(y,bottom,v),z];
    };
    batch.grid(m.leather,22,6,sidePanel,[-side,0,0]);
    batch.grid(m.graphite,6,3,(u,v)=>{
      const [x,y,z]=sidePanel((16+6*u)/22,1);
      return [mix(side*.5,x,v),mix(.241,y,v),z];
    },[0,1,0]);
    batch.pipe(m.graphite,steps(22,t=>trim(t)),.021,7);
    batch.pipe(m.cockpitLight,steps(22,t=>{
      const [x,y,z]=trim(t);return [x-side*.069,y-.084,z];
    }),.0026,5);
    batch.block(m.leather,[side*.643,-.003,-.054],.13,.054,.62,.022);
    batch.block(m.leather,[side*.661,.028,.205],.184,.076,.307,.025,[.145,0,0]);
    batch.block(m.graphite,[side*.639,.065,.247],.133,.019,.196,.008,[.15,0,0]);
    batch.pipe(m.graphite,[[side*.654,.058,.074],[side*.621,.088,.112],[side*.607,.102,.15],[side*.606,.102,.164]],.012,7,11);
    for(const dx of [-.028,.028]){
      batch.block(m.black,[side*(.635+dx),.074,.245],.041,.012,.126,.005,[.15,0,0]);
      batch.block(m.metal,[side*(.635+dx),.082,.265],.032,.013,.069,.005,[.06,0,0]);
      batch.block(m.graphite,[side*(.635+dx),.09,.242],.021,.003,.007,0);
    }
  }
  batch.block(m.leather,[0,.062,-.897],1.47,.46,.126,.048,[.14,0,0]);
  batch.block(m.graphite,[0,.196,-1.233],1.034,.092,.885,.04,[.04,0,0]);
  batch.block(m.black,[0,-.159,-.06],1.425,.028,1.798,.009);
  batch.finish();
}

function tankBank(parent,m,lod){
  const bank=node(parent,'Dual cylinder carrier'),batch=new Batch(bank,'Passenger bay');
  for(const x of [-.523,-.244]){
    batch.add(m.carbon,turn([[.01,-.65],[.077,-.62],[.12,-.555],[.128,-.473],[.128,.412],[.104,.484],[.05,.533],[.013,.545]],'z',lod?24:12),[x,.045,-.189]);
    for(const z of [-.54,-.032,.151])batch.ring(m.metal,[x,.045,z],.129,.009,'z',lod?24:12,5);
    batch.cylinder(m.gold,[x,.045,.361],.031,.039,'z',10);
    batch.block(m.amber,[x,.173,-.254],.05,.003,.183,.001);
  }
  batch.finish();
  return bank;
}

export function makeCabin(parent,m,lod){
  const root=node(parent,'Left hand driver cell');
  const fittings=node(root,'Fascia and controls');
  dashboard(fittings,m,lod);
  const yoke=steering(fittings,m,lod),display=instruments(fittings,m);
  const driver=seat(root,m,lod,.322,true),bank=tankBank(root,m,lod);
  let passenger;
  const ratio=VEHICLE_STEERING_PRESENTATION.ratio;
  function configuration(displayMode,seatsOnly=false){
    const twin=displayMode==='two-seat';
    if(twin&&!passenger)passenger=seat(root,m,lod,-.322,false);
    fittings.visible=!seatsOnly;
    bank.visible=!twin&&!seatsOnly;
    if(passenger)passenger.visible=twin;
  }
  function update(t,interior,inspection=false,brake=false){
    const wheels=t.wheelStates??t.wheels;
    let steer=0,source='neutral inspection pose';
    if(Number.isFinite(t.steeringCentreDeg)){
      steer=t.steeringCentreDeg*PI/180;
      source='telemetry.steeringCentreDeg';
    }else if(wheels?.length>=2){
      steer=((wheels[0]?.steer??0)+(wheels[1]?.steer??0))/2;
      source='mean front wheel steer';
    }
    const limit=VEHICLE_STEERING_PRESENTATION.maxRoadWheelAngleRad;
    steer=clamp(steer,-limit,limit);
    yoke.rotation.z=-steer*ratio;
    yoke.userData.roadWheelAngleRad=steer;yoke.userData.source=source;
    // A paused step or an exported snapshot may be the last sample ever
    // received. Do not leave the instruments one refresh interval behind.
    if(interior||inspection)display?.update(t,inspection||t.paused===true||t.simTime===0,brake);
  }
  return {root,yoke,driver,bank,display,configuration,update};
}
