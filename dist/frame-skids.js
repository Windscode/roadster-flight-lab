// Four independent struts in the airframe mounting frame (+Y up). Distances
// are in metres. The solver owns all contact forces and travel limits.
import * as T from './vendor/three.module.js';

const stroke=.16,axes=[[-.66,.92],[.66,.92],[-.66,-.92],[.66,-.92]];
const upperY=-.647,lowerY=-.877,hingeX=-.0545,link=.1185;
const seatY=-.838,capY=-.485,wire=.0072,radius=.065;
const {PI,sin,cos}=Math,tau=PI*2;
const orange=0xff671e,ceramic=0xcbd5de,graphite=0x3d495b,black=0x10151c;
const alloy=0xb8c7ce,brass=0xc08145,chrome=0xe0ecf1;

// One indexed mesh per rigid assembly and surface finish. Vertex colours
// carry the painted bands, bushings and fasteners without texture files.
class Bundle{
  positions=[];normals=[];colours=[];indices=[];
  add(g,colour,x=0,y=0,z=0){
    const {position:p,normal:n}=g.attributes,c=new T.Color(colour);
    const base=this.positions.length/3;
    for(let i=0;i<p.count;i++){
      this.positions.push(p.getX(i)+x,p.getY(i)+y,p.getZ(i)+z);
      this.normals.push(n.getX(i),n.getY(i),n.getZ(i));
      this.colours.push(c.r,c.g,c.b);
    }
    if(g.index)for(const i of g.index.array)this.indices.push(base+i);
    else for(let i=0;i<p.count;i++)this.indices.push(base+i);
    g.dispose();
  }
  turn(colour,profile,count=24){
    this.add(new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),count),colour);
  }
  box(colour,pos,w,h,d){
    this.add(new T.BoxGeometry(w,h,d),colour,...pos);
  }
  pin(colour,pos,r,h,n=12,axis='y'){
    const g=new T.CylinderGeometry(r,r,h,n);
    if(axis==='z')g.rotateX(PI/2);
    if(axis==='x')g.rotateZ(-PI/2);
    this.add(g,colour,...pos);
  }
  plate(colour,outline,thickness,pos,alongX=false){
    const shape=Array.isArray(outline)?new T.Shape(outline.map(([x,y])=>new T.Vector2(x,y))):outline;
    const edge=.0012,depth=thickness-2*edge;
    const g=new T.ExtrudeGeometry(shape,{depth,bevelThickness:edge,bevelSize:edge,bevelSegments:1,curveSegments:6});
    g.translate(0,0,-depth/2);
    if(alongX)g.rotateY(-PI/2);
    this.add(g,colour,...pos);
  }
  pack(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.normals,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.colours,3));
    g.setIndex(this.indices);g.normalizeNormals();return g;
  }
}

function pivot(b,y,from,to,x=hingeX){
  b.pin(graphite,[x,y,(from+to)/2],.0054,to-from,12,'z');
  b.pin(graphite,[x,y,to],.0105,.0018,16,'z');
  b.pin(alloy,[x,y,to+.0013],.009,.001,16,'z');
  b.pin(brass,[x,y,to+.0026],.006,.0018,6,'z');
  b.pin(black,[x,y,to+.0037],.003,.0006,6,'z');
}

function fixedParts(){
  const body=new Bundle(),metal=new Bundle();
  // At each chamfered corner the ceramic shell terminates at y = −.3705.
  // The two webs reach inboard to that face, below the angled nozzle rail.
  body.box(black,[0,-.374,-.101],.068,.007,.032);
  for(const s of [-1,1]){
    body.plate(graphite,[[-.115,-.378],[-.088,-.378],[.022,-.418],[.033,-.438],
      [-.069,-.438],[-.115,-.396]],.015,[s*.024,0,0],true);
    metal.pin(alloy,[s*.032,-.39,-.097],.007,.005,8,'x');
    body.plate(orange,[[-.089,-.39],[-.061,-.4],[-.037,-.418],[-.056,-.418]],.003,[s*.032,0,0],true);
  }
  body.pin(graphite,[0,-.441,0],.074,.029,16);
  body.turn(graphite,[[.071,-.455],[.082,-.454],[.084,-.451],[.084,-.433],[.079,-.428],[.073,-.428]],16);
  body.turn(ceramic,[[.06,-.478],[.078,-.47],[.079,-.459],[.076,-.455],[.068,-.455]]);
  metal.turn(alloy,[[.052,-.481],[.077,-.48],[.08,-.478],[.08,-.475],[.076,-.473],[.058,-.472]]);
  body.turn(black,[[.046,-.485],[.077,-.485],[.078,-.481],[.073,-.48]]);
  for(let i=0;i<6;i++){
    const a=tau*(i+.5)/6,x=.063*sin(a),z=.063*cos(a);
    metal.pin(alloy,[x,-.426,z],.008,.003,8);
    metal.pin(graphite,[x,-.423,z],.0055,.004,6);
  }
  // Annular cylinder. Leave a real bore around the chrome slider.
  body.turn(graphite,[[.047,-.629],[.05,-.626],[.05,-.5],[.054,-.493],[.054,-.481]]);
  body.turn(orange,[[.049,-.546],[.051,-.544],[.051,-.501],[.05,-.498]]);
  metal.turn(brass,[[.05,-.583],[.051,-.583],[.051,-.574],[.05,-.574]]);
  metal.turn(alloy,[[.031,-.661],[.039,-.661],[.051,-.649],[.051,-.63],[.048,-.626],[.044,-.626]]);
  body.turn(black,[[.032,-.628],[.031,-.659],[.029,-.663],[.035,-.663],[.036,-.659]]);
  metal.turn(graphite,[[.049,-.651],[.054,-.649],[.054,-.637],[.049,-.634]],12);

  // A keyed guard bridges the upper link pin to the fixed collar. It
  // stays outside the coil through the entire stroke.
  body.plate(graphite,[[.032,-.437],[.072,-.437],[.089,-.447],[.089,-.466],
    [.074,-.48],[.033,-.468]],.034,[hingeX,0,0],true);
  metal.pin(alloy,[hingeX,-.455,.091],.008,.004,12,'z');
  metal.pin(black,[hingeX,-.455,.093],.004,.002,6,'z');
  body.plate(ceramic,[[.062,-.462],[.083,-.462],[.088,-.489],[.088,-.646],
    [.081,-.655],[.074,-.655],[.072,-.503],[.062,-.487]],.024,[hingeX,0,0],true);
  body.box(black,[hingeX,-.552,.09],.018,.122,.003);
  metal.box(alloy,[hingeX,-.571,.092],.004,.069,.0015);
  for(let i=0;i<3;i++)body.add(new T.BoxGeometry(.013,.004,.002).rotateZ(.28),orange,hingeX,-.501-.011*i,.092);
  metal.pin(alloy,[hingeX,upperY,.09],.0105,.0054,12,'z');
  pivot(metal,upperY,.07,.104);
  return [body.pack(),metal.pack()];
}

function movingParts(){
  const body=new Bundle(),metal=new Bundle();
  metal.pin(chrome,[0,-.738,0],.026,.2,28);
  // Twenty millimetre witness marks retract with the polished shaft.
  for(let i=0;i<8;i++){
    const n=i%2?4:6,angle=tau*n/28;
    const mark=new T.CylinderGeometry(.0264,.0264,.003,n,1,true,-angle/2,angle);
    metal.add(mark,i===7?orange:graphite,0,-.673-.02*i,0);
  }
  metal.turn(alloy,[[.024,-.85],[.036,-.838],[.031,-.831],[.026,-.831]]);
  body.turn(black,[[.045,-.842],[.076,-.842],[.077,seatY],[.028,seatY]]);
  body.turn(orange,[[.039,-.869],[.077,-.852],[.08,-.846],[.078,-.842],[.036,-.842]]);
  metal.turn(graphite,[[.05,-.897],[.05,-.862],[.046,-.86]],12);
  metal.turn(brass,[[.047,-.887],[.051,-.886],[.051,-.878],[.047,-.877]]);
  body.plate(graphite,[[-.062,-.886],[-.065,-.87],[-.046,-.855],[-.023,-.855],
    [-.012,-.87],[-.029,-.884]],.035,[0,0,.048]);
  metal.pin(brass,[-.035,-.865,.067],.005,.004,6,'z');
  body.pin(black,[hingeX,lowerY,.067],.016,.019,16,'z');
  metal.pin(alloy,[hingeX,lowerY,.0775],.0105,.0023,12,'z');
  pivot(metal,lowerY,.069,.09);

  // A spherical tread terminates exactly on the solver's point at (0,-1,0).
  const sole=footPad();
  body.turn(black,[[.066,-.934],[.075,-.934],[.083,-.926],[.084,-.9],[.052,-.89],[.047,-.89]]);
  metal.turn(alloy,[[.08,-.923],[.085,-.92],[.085,-.916],[.083,-.915]]);
  body.turn(orange,[[.082,-.901],[.085,-.9],[.085,-.895],[.055,-.886],[.049,-.888]]);
  const signal=new Bundle();
  for(let i=0;i<8;i++){
    const arc=new T.CylinderGeometry(.0848,.0848,.009,4,1,true,i*tau/8+.044,tau/8-.088);
    signal.add(arc,0xffffff,0,-.908,0);
  }
  return [body.pack(),metal.pack(),sole,signal.pack()];
}

function footPad(){
  // Shallow circumferential grooves cut into the rubber surface. Keep the
  // centre of the sole and all points below the grooves on the sphere.
  const latitude=[0,.12,.16,.195,.23,.29,.39,.43,.47,.58,.75,.94,1.16,1.37,PI/2];
  const segments=24,rows=latitude.length-1,pad=new T.SphereGeometry(.067,segments,rows,0,tau,PI/2,PI/2);
  const {position,normal}=pad.attributes,colour=[];
  const profile=latitude.map((a,i)=>[.067*cos(a)-(i===3||i===7 ? .003 : 0),-.933-.067*sin(a)]);
  for(let i=0;i<=rows;i++){
    const [r,y]=profile[i],dark=i===3||i===7 ? .45 : 1;
    const [a,b]=profile[Math.max(0,i-1)],[c,d]=profile[Math.min(rows,i+1)];
    const length=Math.hypot(c-a,d-b);
    for(let j=0;j<=segments;j++){
      const x=-cos(tau*j/segments),z=sin(tau*j/segments),k=i*(segments+1)+j;
      position.setXYZ(k,r*x,y,r*z);
      if(i===rows)normal.setXYZ(k,0,-1,0);
      else normal.setXYZ(k,x*(b-d)/length,(c-a)/length,z*(b-d)/length);
      colour.push(dark,dark,dark);
    }
  }
  pad.setAttribute('color',new T.Float32BufferAttribute(colour,3));return pad;
}

function articulatedParts(){
  const path=(a,b,r,Shape)=>{
    const p=new Shape();
    p.moveTo(a,-r);p.lineTo(b,-r);p.absarc(b,0,r,-PI/2,PI/2);
    p.lineTo(a,r);p.absarc(a,0,r,PI/2,PI*1.5);
    return p;
  };
  const web=path(0,link,.012,T.Shape);
  web.holes.push(path(.026,link-.026,.005,T.Path));
  for(const x of [0,link]){
    const eye=new T.Path();eye.absarc(x,0,.0075,0,tau,true);
    web.holes.push(eye);
  }
  const arm=new Bundle(),elbow=new Bundle();
  arm.plate(0xffffff,web,.01,[0,0,0]);
  elbow.pin(black,[0,0,.077],.01,.003,12,'z');
  elbow.pin(brass,[0,0,.091],.01,.003,12,'z');
  pivot(elbow,0,.075,.104,0);
  return [arm.pack(),elbow.pack()];
}

// Wound at full extension, mid-stroke and full compression. End turns
// flatten on the seats. Interpolating adjacent states keeps the wire
// section almost circular as the pitch changes.
function coil(){
  const steps=174,sides=8,angle=tau*7.25,run=angle*radius,flat=.03,ease=.03;
  const g=new T.BufferGeometry(),indices=[];
  const vertex=(i,j)=>i*sides+j%sides;
  for(let i=0;i<steps;i++)for(let j=0;j<sides;j++){
    const a=vertex(i,j),b=vertex(i+1,j),c=vertex(i,j+1),d=vertex(i+1,j+1);
    indices.push(a,b,c,c,b,d);
  }
  for(const i of [0,steps])for(let j=1;j<sides-1;j++){
    const a=vertex(i,0),b=vertex(i,j),c=vertex(i,j+1);
    if(i)indices.push(a,c,b);
    else indices.push(a,b,c);
  }
  function wound(c){
    const span=capY-seatY-c-2*wire,points=[],normals=[];
    for(let i=0;i<=steps;i++){
      const u=i/steps,t=Math.max(0,Math.min(u,1-u)-flat),ramp=Math.min(t/ease,1);
      const s=(t<ease?t*ramp*.5:t-ease*.5)/(1-2*flat-ease);
      const y=seatY+c+wire+span*(u<.5?s:1-s);
      const rise=span*ramp/(1-2*flat-ease),speed=Math.hypot(run,rise);
      const x=sin(PI*.75+angle*u),z=cos(PI*.75+angle*u);
      for(let j=0;j<sides;j++){
        const a=tau*j/sides,tilt=rise/speed*sin(a);
        const nx=x*cos(a)-z*tilt,ny=run/speed*sin(a),nz=z*cos(a)+x*tilt;
        points.push(radius*x+wire*nx,y+wire*ny,radius*z+wire*nz);
        normals.push(nx,ny,nz);
      }
    }
    return [new T.Float32BufferAttribute(points,3),new T.Float32BufferAttribute(normals,3)];
  }
  const [p,n]=wound(0),[mid,m]=wound(stroke/2),[end,normal]=wound(stroke);
  g.setAttribute('position',p);g.setAttribute('normal',n);g.setIndex(indices);
  g.morphAttributes.position=[mid,end];g.morphAttributes.normal=[m,normal];return g;
}

export function createLandingGear(){
  const group=new T.Group();group.name='Landing struts';
  const bases=axes.map(([x,z])=>new T.Matrix4()
    .makeRotationY(Math.atan2(Math.sign(x),Math.sign(z))).setPosition(x,0,z));
  const standard=(name,metalness,roughness,extra={})=>new T.MeshStandardMaterial({
    name,vertexColors:true,metalness,roughness,...extra
  });
  const shell=standard('Strut · enamel',.38,.29),metal=standard('Strut · machined alloy',.82,.265);
  const rubber=standard('Strut · sole',.06,.69,{color:0x343d49});
  const spring=standard('Strut · spring',.46,.255,{color:orange,vertexColors:false});
  const lamp=new T.MeshBasicMaterial({name:'Strut · contact',toneMapped:false});
  const all=[],moving=[];
  function add(name,g,m,animated=false,count=4){
    const mesh=new T.InstancedMesh(g,m,count);
    mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=m!==lamp;
    // The same conservative sphere covers every angle and compression.
    mesh.boundingSphere=new T.Sphere(new T.Vector3(0,-.685,0),1.32);
    if(animated){
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);moving.push(mesh);
    }else for(let i=0;i<4;i++)mesh.setMatrixAt(i,bases[i]);
    group.add(mesh);all.push(mesh);return mesh;
  }
  const [casework,fittings]=fixedParts(),[carrier,rod,foot,sensor]=movingParts();
  const [bar,bearing]=articulatedParts();
  add('Cylinder and saddle',casework,shell);
  add('Head and gland',fittings,metal);
  const lights=add('Reaction indicators',sensor,lamp,true);
  const sliders=[add('Spring perch',carrier,shell,true),add('Piston',rod,metal,true),
    add('Tread',foot,rubber,true),lights];
  const arms=add('Torque links',bar,shell,true,8),pin=add('Knee pins',bearing,metal,true);
  const springs=add('Coils',coil(),spring);
  const upper=new T.Color(orange),lower=new T.Color(ceramic);
  for(let i=0;i<4;i++){arms.setColorAt(i,upper);arms.setColorAt(4+i,lower);}
  const dark=new T.Color(0x132b35),on=new T.Color(0x5afaff),signal=new T.Color();
  const local=new T.Matrix4(),morph={morphTargetInfluences:[0,0]},samples=new Array(4);
  const travel=new Float64Array(4).fill(NaN),reaction=new Float64Array(4).fill(NaN);
  let disposed=false;
  function pose(i,c){
    const base=bases[i];
    local.makeTranslation(0,c,0).premultiply(base);
    for(const mesh of sliders)mesh.setMatrixAt(i,local);
    const t=2*c/stroke;
    morph.morphTargetInfluences[0]=1-Math.abs(t-1);
    morph.morphTargetInfluences[1]=Math.max(0,t-1);
    springs.setMorphAt(i,morph);
    // The two 118.5 mm links meet at the external solution of the
    // circle intersection. Each plate pivots in a separate depth plane.
    const half=(upperY-lowerY-c)/2,dx=Math.sqrt(link*link-half*half);
    const angle=Math.atan2(half,dx);
    arms.setMatrixAt(i,local.makeRotationZ(-angle).setPosition(hingeX,upperY,.098).premultiply(base));
    arms.setMatrixAt(4+i,local.makeRotationZ(angle).setPosition(hingeX,lowerY+c,.084).premultiply(base));
    pin.setMatrixAt(i,local.makeTranslation(hingeX+dx,upperY-half,0).premultiply(base));
  }

  function update(legs){
    if(disposed)return;
    samples.fill(null);
    if(Array.isArray(legs))for(let i=0;i<4;i++){
      const s=legs[i];if(!s)continue;
      const atMount=Number.isFinite(s.x)&&Number.isFinite(s.z)&&s.x!==0&&s.z!==0;
      const index=atMount?(s.x>0?1:0)+(s.z<0?2:0):i;
      samples[index]=s;
    }
    let moved=false,lit=false;
    for(let i=0;i<4;i++){
      const s=samples[i];
      const c=Number.isFinite(s?.compressionM)?Math.max(0,Math.min(stroke,s.compressionM)):0;
      const n=Number.isFinite(s?.normalN)?Math.max(0,s.normalN):0;
      if(c!==travel[i]){travel[i]=c;pose(i,c);moved=true;}
      if(n!==reaction[i]){
        // Smooth display scale only. No contact threshold or added light.
        reaction[i]=n;lit=true;
        lights.setColorAt(i,signal.lerpColors(dark,on,n/(n+1400)));
      }
    }
    if(moved){
      for(const mesh of moving){mesh.instanceMatrix.needsUpdate=true;mesh.boundingBox=null;}
      springs.morphTexture.needsUpdate=true;
    }
    if(lit)lights.instanceColor.needsUpdate=true;
  }
  function dispose(){
    if(disposed)return;
    disposed=true;group.removeFromParent();group.clear();
    for(const mesh of all){mesh.dispose();mesh.geometry.dispose();}
    for(const material of [shell,metal,spring,rubber,lamp])material.dispose();
    all.length=moving.length=samples.length=0;
  }
  update();
  return {group,update,dispose};
}
