import * as T from './vendor/three.module.js';
import {SEAL_OUTLINE,SKIRT_BASE_Y,SKIRT_RETRACTED_EXTENSION,SKIRT_MAX_EXTENSION} from './vehicle-layout.js';
import {REAR_EXIT_X,REAR_EXIT_Y,REAR_EXIT_Z,FRONT_EXIT_Y,FRONT_EXIT_Z} from './jet-outlets.js';
import {rearWingPose} from './vehicle-models.js';
import {LINK_GEOMETRY as G,TRAY_EDGE_RADIUS,TRAY_EDGES} from './roadster-linkage.js';
import {PI,tau,cos,sin,abs,max,min,sqrt,mix,clamp,steps,turn,pivot,part,node,patch,Batch} from './automotive-mesh.js';
import {paintPanel} from './roadster-uv.js';

function makeWing(parent,m,lod){
  const wing=node(parent,'Air brake · active rear wing');
  const batch=new Batch(wing,'Airfoil',lod>0);
  const n=[14,24,40][lod],w=.82;
  const section=(u,v,face)=>{
    const x=2*u-1,q=abs(x),a=.5-.5*cos(PI*v),chord=.247-.061*q**3;
    // Negative centre-line camber on the inverted foil. The upright tip
    // curvature belongs to the endplate and does not change with incidence.
    const y=-.013*a*(1-a)+.061*q**5;
    const radius=.011*sqrt(a)*(1-a)*(3.0-1.1*a)+.002;
    return [w*x,y+face*radius,.125-chord*a-.059*q*q];
  };
  for(const f of [-1,1]){
    batch.grid(m.carbon,2*n,10,(u,v)=>section(u,v,f),[0,f,0]);
    batch.grid(m.graphite,8,1,(u,v)=>section((f+1)/2,u,2*v-1),[f,0,0]);
    batch.grid(m.piano,2*n,1,(u,v)=>section(u,(f+1)/2,2*v-1),[0,0,-f]);
    // The swept endplate encloses the foil tip. Its inner face crosses
    // the section and the outer face rolls over a narrow graphite edge.
    const end=(u,v,h)=>{
      const y=mix(.031+.015*u-.009*sin(PI*u),.071+.041*u+.007*sin(PI*u),v);
      const z=mix(.098-.029*v,-.12-.011*v,u);
      return [f*(.811+.007*v+.011*h+.002*sin(PI*v)),y,z];
    };
    for(const i of [0,1]){
      const g=batch.grid(i?m.paint:m.graphite,10,3,(u,v)=>end(u,v,i),[i?f:-f,0,0]);
      if(i)paintPanel(g,'tip');
      batch.grid(m.graphite,10,1,(u,h)=>end(u,i,h),[0,2*i-1,0]);
      batch.grid(m.graphite,3,1,(v,h)=>end(i,v,h),[0,0,1-2*i]);
    }
    batch.block(m.graphite,[f*.506,-.006,.05],.079,.026,.083,.01);
  }
  batch.grid(m.tailLight,n,1,(u,v)=>{
    const p=section(.346+.308*u,1,2*v-1);return [p[0],p[1]+.003*v,p[2]-.003];
  },[0,0,-1]);
  batch.finish();
  const mounts=new Batch(parent,'Wing pedestal');
  const rods=[-.506,.506].map(x=>{
    const base=[x,.256,-2.011];
    mounts.block(m.piano,[x,.27,-2.032],.112,.038,.174,.018);
    const shaft=part(parent,'Wing actuator',turn([[.019,-.5],[.025,-.47],[.025,-.09],[.016,-.05],[.016,.5]],'y',12),m.metal,undefined,lod>0);
    return {shaft,base,x};
  });
  mounts.finish();
  function update(state){
    const deployment=clamp(state?.deployment??0);
    const measured=Number.isFinite(state?.incidenceRad)&&state?.position;
    const pose=measured?state:rearWingPose(deployment);
    const {position:p,incidenceRad:a}=pose;
    if(wing.position.x===p.x&&wing.position.y===p.y&&wing.position.z===p.z&&wing.rotation.x===a&&wing.userData.deployment===deployment)return false;
    wing.position.set(p.x,p.y,p.z);wing.rotation.x=a;wing.userData.deployment=deployment;
    wing.userData.source=measured?'telemetry.wing.position/incidenceRad':'telemetry.wing.deployment';
    for(const {shaft,base,x} of rods){
      pivot(shaft,base,[p.x+x,p.y-.005*cos(a)-.053*sin(a),p.z-.005*sin(a)+.053*cos(a)]);
    }
    return true;
  }
  update();
  return {wing,update,rods};
}

function lettering(batch,m){
  // Raised 24 mm custom vector lettering. Avoids a fetched font or a decal
  // plane that can flicker against the curved aperture.
  const glyphs={
    R:[[0,0],[0,1],[.75,1],[1,.82],[1,.56],[.82,.43],[0,.43],null,[.55,.43],[1,0]],
    O:[[.18,0],[0,.2],[0,.8],[.18,1],[.82,1],[1,.8],[1,.2],[.82,0],[.18,0]],
    A:[[0,0],[.48,1],[.52,1],[1,0],null,[.19,.39],[.81,.39]],
    D:[[0,0],[0,1],[.61,1],[1,.72],[1,.28],[.61,0],[0,0]],
    S:[[1,1],[.14,1],[0,.87],[0,.62],[.17,.5],[.84,.5],[1,.37],[1,.12],[.85,0],[0,0]],
    T:[[0,1],[1,1],null,[.5,1],[.5,0]],
    E:[[1,1],[0,1],[0,0],[1,0],null,[0,.5],[.79,.5]]
  };
  for(const [i,letter] of [...'ROADSTER'].entries()){
    let previous;
    for(const p of glyphs[letter]){
      if(!p){previous=null;continue;}
      const x=.235-.063*i-.027*p[0],point=[x,.087+.026*p[1],-2.276];
      if(previous)batch.rail(m.metal,previous,point,.0028,5);
      previous=point;
    }
  }
}

function makePropulsion(parent,m,lod){
  const n=[18,32,52][lod],manifold=new Batch(parent,'Vectored manifold'),fans=[],jets=[];
  const z=-2.286,y=-.221;
  // An equipment cassette bridges the two rear frame rails. Upper tiles
  // flare around each nozzle and converge on the smaller extractor below.
  manifold.block(m.graphite,[0,-.089,-2.207],1.211,.419,.111,.031,null,2);
  manifold.block(m.piano,[0,.099,-2.259],.596,.052,.028,.014);
  for(const sx of [-1,1]){
    manifold.block(m.piano,[sx*.306,-.108,-2.254],.601,.382,.031,.015);
    manifold.block(m.carbon,[sx*.326,-.133,-2.27],.577,.011,.024,.005);
    if(lod)for(let i=0;i<5;i++){
      const x=sx*(.355+i*.047);
      manifold.block(m.graphite,[x,.096,-2.269],.024,.031,.018,.005,[0,0,sx*.56]);
    }
  }
  // Continuous sill and narrow dividers keep the chassis paint out of
  // the recessed cassette even from below the outlet centreline.
  manifold.block(m.graphite,[0,-.301,-2.269],1.199,.029,.052,.01);
  manifold.block(m.carbon,[0,-.307,-2.292],1.145,.007,.009,.003);
  for(const x of [0,-.32,.32]){
    manifold.block(m.graphite,[x,-.112,-2.268],.036,.367,.029,.011);
    if(lod){
      manifold.block(m.piano,[x,-.105,-2.282],.021,.318,.008,.004);
      for(const v of [-.251,-.132,.036])manifold.cylinder(m.rotor,[x,v,-2.287],.006,.006,'z',6);
    }
  }
  function tile(x,centre,spanY,radius,depth){
    // Round opening to a rectangular cutout, with continuous tangent on
    // the outer bevel. Share the same recess in the cutaway and full car.
    const shoulder=(a,b,c)=>{
      const f=cos(a),g=sin(a);
      return (Math.abs(f/b)**5+Math.abs(g/c)**5)**(-.2);
    };
    const shape=(u,t)=>{
      const a=tau*u,r=mix(radius,shoulder(a,.139,spanY),t);
      return [x+r*cos(a),centre+r*sin(a),mix(depth,-2.266,t*t)-.009*sin(PI*t)];
    };
    manifold.grid(m.graphite,n,4,shape,[0,0,-1]);
    if(lod)manifold.pipe(m.carbon,steps(n,i=>shape(i,.884)),.0036,5,n);
  }
  for(const x of REAR_EXIT_X){
    // Deep bronze-throat bells with concentric retaining rings. The closed
    // apex occludes the black rear fascia through each tapered throat.
    const p=[x,REAR_EXIT_Y,REAR_EXIT_Z];
    tile(x,p[1],.101,.089,-2.305);
    manifold.add(m.graphite,turn([[.076,.14],[.092,.108],[.098,.057],[.097,.015],[.085,.006]],'z',n),p);
    manifold.add(m.nozzle,turn([[.029,.094],[.035,.074],[.066,.01],[.076,.001],[.082,.002],[.075,.019],[.037,.093]],'z',n),p);
    manifold.ring(m.metal,p,.081,.004,'z',n,5);
    manifold.cylinder(m.black,[x,p[1],p[2]+.052],.054,.012,'z',n);
    if(lod){
      // Machined throat step and recessed liner behind the main bell.
      // Keep the visible exit plane and the open centre unchanged.
      manifold.add(m.rotor,turn([[.05,.047],[.048,.043],[.044,.04],[.041,.04],[.038,.045]],'z',n),p);
      manifold.add(m.graphite,turn([[.043,.045],[.038,.042],[.034,.039],[.031,.041],[.029,.047]],'z',n),p);
      manifold.ring(m.graphite,[x,p[1],p[2]+.024],.097,.003,'z',n);
      for(let i=0;i<8;i++)manifold.cylinder(m.metal,[x+.091*cos(i*PI/4),p[1]+.091*sin(i*PI/4),p[2]+.014],.004,.004,'z',6);
    }
    // Extraction fans have an independent drive and spin-down state.
    tile(x,y,.082,.075,-2.282);
    manifold.add(m.piano,turn([[.069,.085],[.069,.011],[.074,-.003],[.081,-.004],[.083,.006],[.083,.101]],'z',n),[x,y,z]);
    manifold.ring(m.graphite,[x,y,z],.078,.004,'z',n);
    manifold.cylinder(m.black,[x,y,z+.046],.08,.008,'z',n);
    const fan=node(parent,'Extraction fan rotor',[x,y,z+.013]),rotor=new Batch(fan,'Rotor');
    for(let i=0;i<11;i++){
      const a=i*tau/11;
      rotor.grid(m.rotor,5,2,(u,v)=>{
        const f=a+.69*u+.31*v,r=.011+.055*u;
        return [r*cos(f),r*sin(f),.014*v-.004];
      },[0,0,-1]);
    }
    rotor.cylinder(m.rotor,[0,0,0],.017,.017,'z',12);
    rotor.finish();fans.push(fan);
    if(lod)for(let i=0;i<3;i++){
      const a=i*PI/3;
      manifold.rail(m.graphite,[x-.074*cos(a),y-.074*sin(a),z],[x+.074*cos(a),y+.074*sin(a),z],.0028,6);
    }
  }
  lettering(manifold,m);
  // A single forward brake outlet is set in the centre of the nose.
  manifold.add(m.graphite,turn([[.014,-.052],[.039,-.041],[.041,-.014],[.034,-.002],[.026,0],[.023,-.004],[.012,-.039]],'z',n),[0,FRONT_EXIT_Y,FRONT_EXIT_Z]);
  manifold.ring(m.metal,[0,FRONT_EXIT_Y,FRONT_EXIT_Z],.028,.002,'z',n);
  manifold.cylinder(m.black,[0,FRONT_EXIT_Y,FRONT_EXIT_Z-.003],.026,.004,'z',n);
  for(const s of [-1,1]){
    // Slim titanium tips continue the brake outlet's lip onto the nose.
    const crest=(u,v)=>{
      const x=.027+.087*u;
      const h=.018*(1-u)**1.3;
      return [s*x,.003+.017*u+h*(v-.5),2.344-.012*u-.002*u*u+.003*sin(PI*v)];
    };
    manifold.grid(m.graphite,10,4,crest,[0,0,1]);
    manifold.pipe(m.metal,steps(10,u=>crest(u,.88)),.0026,5);
  }
  manifold.finish();
  const nozzle=node(null,'Lift bell'),outlet=new Batch(nozzle,'Lift unit');
  outlet.add(m.metal,turn([[.034,.106],[.041,.067],[.069,.021],[.075,.004],[.071,0],[.064,.004],[.025,.083]],'y',n));
  outlet.add(m.graphite,turn([[.081,.094],[.081,.032],[.077,.013],[.071,.017],[.058,.081]],'y',n));
  outlet.cylinder(m.black,[0,.01,0],.063,.006,'y',n);
  outlet.ring(m.nozzle,[0,.005,0],.073,.004,'y',n);
  outlet.ring(m.gold,[0,.003,0],.078,.0042,'y',n);
  outlet.cylinder(m.graphite,[0,.097,0],.048,.042,'y',12);
  outlet.ring(m.gold,[0,.109,0],.045,.007,'y',n,4);
  if(lod)for(let i=0;i<6;i++)outlet.cylinder(m.metal,[.068*cos(i*PI/3),0,.068*sin(i*PI/3)],.004,.006,'y',6);
  outlet.finish();
  for(const z of [1.42,-1.42])for(const s of [-1,1]){
    const port=nozzle.clone(true);
    port.name='lift-'+(z>0?'F':'R')+(s>0?'L':'R');
    port.position.set(s*.59,-.32,z);parent.add(port);jets.push(port);
  }
  const up=new T.Vector3(0,1,0),axis=new T.Vector3(),target=new T.Quaternion();
  return {fans,jets,update(t,dt){
    let moved=false;
    const speed=36*dt*clamp(t.electricalSupply?.fanSpinFraction??t.inspectionFanFraction??0);
    if(speed)for(const fan of fans)fan.rotation.z+=speed;
    if(t.nozzles)for(const jet of jets){
      const state=t.nozzles.find(n=>n.id===jet.name);
      if(!state)continue;
      // Local +Y points into the bell (thrust). Its origin is the exit
      // plane, so changing the inclination cannot change the moment arm.
      const {position:p,direction:d}=state;
      if(p&&!jet.position.equals(p)){jet.position.copy(p);moved=true;}
      target.setFromUnitVectors(up,d?axis.copy(d).normalize():up);
      if(!jet.quaternion.equals(target)){jet.quaternion.copy(target);moved=true;}
      jet.userData.actualForce=state.force;
    }
    return moved;
  }};
}

function makeSeal(parent,m,lod){
  const root=node(parent,'Variable skirt and low pressure chamber');
  const shape=new T.Shape(SEAL_OUTLINE.map(([x,z])=>new T.Vector2(x,z)));
  const cover=part(root,'Pressure tray',new T.ShapeGeometry(shape).rotateX(PI/2),m.graphite,[0,-.297,0],false);
  const count=SEAL_OUTLINE.length,cols=count+1,detail=new Batch(root,'Underside');
  for(let i=0;i<count;i++){
    const p=TRAY_EDGES[i];
    detail.rail(m.carbon,p,TRAY_EDGES[(i+1)%count],TRAY_EDGE_RADIUS,8);
    if(lod)detail.cylinder(m.metal,[p[0],-.326,p[2]],.009,.011,'y',6);
  }
  for(const side of [-1,1]){
    for(const z of [-.66,.66]){
      const x=side*.34;
      detail.block(m.black,[x,-.303,z],.242,.015,.337,.007);
      for(let i=0;i<8;i++)detail.block(m.rotor,[x,-.312,z+.035*(i-3.5)],.20,.016,.009,0,[.42,0,0]);
    }
    for(let j=0;j<5;j++){
      const x=side*(.082+j*.08);
      detail.block(m.carbon,[x,-.307,0],.017,.019,3.68,.007);
    }
  }
  for(let i=0;i<7;i++){
    const z=-1.68+.56*i;
    detail.block(m.graphite,[0,-.302,z],abs(z)>1?.864:1.26,.022,.035,.01);
    if(lod)for(const x of [-.195,.195])detail.cylinder(m.metal,[x,-.313,z],.008,.012,'y',6);
  }
  detail.finish();
  const folds=lod?8:3;
  const g=patch(count,folds,(u,v,i,j)=>{
    const [x,z]=SEAL_OUTLINE[i%count],distance=j%2===0?0:.006;
    return [x-Math.sign(x)*distance,-v*SKIRT_RETRACTED_EXTENSION,z-Math.sign(z)*distance];
  },false);
  const skirt=part(root,'Continuous seal',g,m.graphite,[0,SKIRT_BASE_Y,0],lod>0);
  g.boundingSphere=new T.Sphere(new T.Vector3(0,-.22,0),2.36);
  const extensions=new Float64Array(count).fill(NaN);
  root.userData.sealGeometryUpdates=0;
  function update(t){
    let changed=false,extent=0;
    for(let i=0;i<count;i++){
      const carry=t.suctionEnabled&&t.contactCount>0?.255:SKIRT_RETRACTED_EXTENSION;
      const current=clamp(t.sealLipExtensions?.[i]??carry,.04,SKIRT_MAX_EXTENSION);
      if(!Number.isFinite(extensions[i])||abs(extensions[i]-current)>1e-6){
        extensions[i]=current;changed=true;
      }
      extent=max(extent,current);
    }
    if(!changed)return false;
    skirt.userData.extensionMetres=extent;
    const position=g.attributes.position;
    for(let j=1;j<=folds;j++)for(let i=0;i<cols;i++)position.setY(j*cols+i,-extensions[i%count]*j/folds);
    position.needsUpdate=true;g.computeVertexNormals();root.userData.sealGeometryUpdates++;
    return true;
  }
  update({});
  return {root,roof:cover,skirt,update};
}

function makeFrame(parent,m,lod,jets){
  const frame=node(parent,'Internal structure'),batch=new Batch(frame,'Frame and drive units');
  const length=1.74;
  for(const side of [-1,1]){
    // Front structure, brake outlet and the rear deck support each have
    // a continuous path to the cell. Hidden with the uncut body in play.
    const x=side*.691;
    batch.block(m.carbon,[x,-.201,0],.116,.181,1.93,.025);
    for(const sign of [-1,1]){
      const z=1.42*sign,rocker=z+G.rockerZ;
      batch.rail(m.graphite,[side*.349,-.13,z],[side*.526,-.138,sign*2.068],.046,10);
      batch.rail(m.graphite,[side*.356,-.129,z+.207*sign],[side*.141,-.091,sign*2.042],.026,10);
      batch.rail(m.metal,[side*.389,-.035,rocker],[side*.454,-.156,sign*1.87],.018,8);
      batch.block(m.graphite,[side*G.innerX,.008,rocker],.066,.107,.065,.018);
      batch.cylinder(m.metal,[side*G.innerX,G.innerY,rocker],.022,.078,'z',12);
      batch.rail(m.graphite,[side*G.innerX,-.014,rocker],[side*.17,-.054,z],.033);
      batch.cylinder(m.graphite,[side*G.shaftX,G.shaftY,z],.043,.093,'x',14);
      batch.cylinder(m.metal,[side*(G.shaftX+.048),G.shaftY,z],.034,.016,'x',14);
      if(lod){
        batch.block(m.graphite,[side*.396,G.tieY,z+G.tieZ],.092,.059,.059,.012);
        batch.cylinder(m.metal,[side*G.tieX,G.tieY,z+G.tieZ],.023,.067,'y',12);
        batch.cylinder(m.gold,[side*G.tieX,-.13,z+G.tieZ],.012,.012,'y',6);
        for(const f of [-1,1]){
          batch.cylinder(m.graphite,[side*G.pivotX,G.pivotY,rocker+f*.051],.036,.023,'z',12);
          batch.cylinder(m.metal,[side*G.pivotX,G.pivotY,rocker+f*.066],.023,.009,'z',16);
          batch.cylinder(m.gold,[side*G.pivotX,G.pivotY,rocker+f*.076],.013,.011,'z',6);
        }
      }
      for(const f of [-1,1]){
        const lo=[side*G.baseX,G.lowerInY,z+f*G.lowerBase];
        const hi=[side*G.baseX,G.upperInY,z+f*G.upperBase];
        batch.rail(m.graphite,lo,hi,.024,10);
        for(const p of [lo,hi])batch.cylinder(m.metal,p,.021,.062,'z',8);
      }
    }
    batch.block(m.carbon,[side*.504,.049,-2.016],.086,.427,.115,.021,[-.067,0,0]);
    batch.rail(m.metal,[side*.506,.197,-2.02],[side*.373,-.095,-1.606],.021);
    batch.rail(m.graphite,[side*.501,-.119,-2.044],[side*.501,-.08,-2.173],.052);
    batch.rail(m.graphite,[side*.496,-.11,2.033],[side*.086,-.022,2.233],.034,10);
    batch.pipe(m.nozzle,[[side*.28,-.162,1.522],[side*.242,-.048,1.793],[side*.081,-.034,2.047],[0,0,2.19]],.015,7,13);
    for(const sx of [.16,.48]){
      batch.pipe(m.nozzle,[[side*.286,-.161,-1.52],[side*.304,-.04,-1.83],[side*sx,-.035,-1.949],[side*sx,-.035,-2.2]],.025,10,18);
      batch.cylinder(m.graphite,[side*sx,-.035,-2.136],.054,.108,'z',12);
      batch.ring(m.gold,[side*sx,-.035,-2.095],.05,.007,'z',12,4);
    }
    for(const z of [-1.42,1.42]){
      batch.rail(m.graphite,[x,-.174,Math.sign(z)*.89],[side*.298,-.12,z],.051,12);
      batch.rail(m.metal,[side*.07,-.033,z],[side*.386,-.033,z],.033,12);
      batch.rail(m.graphite,[side*.39,-.035,z-.215],[side*.39,-.035,z+.215],.024,10);
      batch.block(m.graphite,[side*.32,-.157,z],.141,.119,.394,.031);
    }
  }
  batch.block(m.carbon,[0,-.132,2.019],1.095,.083,.102,.017);
  batch.block(m.carbon,[0,-.137,-2.028],1.098,.079,.091,.017);
  batch.rail(m.graphite,[0,-.13,2.015],[0,0,2.234],.046,12);
  batch.cylinder(m.graphite,[0,0,2.231],.059,.154,'z',16);
  batch.cylinder(m.metal,[0,0,2.275],.065,.034,'z',16);
  // The installation is a packaging study. The gas model's volume and
  // electrical model's capacity are not inferred from these display meshes.
  for(const z of [-1.43,1.43]){
    batch.cylinder(m.graphite,[0,-.121,z],.104,.641,'x',24);
    for(let j=0;j<8;j++)batch.ring(m.metal,[.054*(j-3.5),-.121,z],.104,.006,'x',lod?28:16,4);
    if(lod)for(const s of [-1,1]){
      batch.ring(m.rotor,[.239*s,-.121,z],.104,.012,'x',28,6);
      batch.ring(m.metal,[.273*s,-.121,z],.104,.004,'x',28,5);
      batch.block(m.graphite,[.234*s,-.114,z+.104],.057,.094,.024,.009);
      for(const h of [-.025,.025])batch.cylinder(m.metal,[.234*s,-.114+h,z+.119],.009,.007,'z',6);
      batch.block(m.graphite,[.389*s,-.104,z+G.lowerBase],.071,.215,.041,.012);
      for(const y of [G.upperInY,G.lowerInY])batch.cylinder(m.gold,[.378*s,y,z+.204],.011,.015,'z',6);
      batch.cylinder(m.graphite,[.071*s,.008,z],.029,.073,'z',16);
      batch.cylinder(m.metal,[.071*s,.008,z+.041],.021,.011,'z',12);
      batch.cylinder(m.gold,[.071*s,.008,z+.051],.012,.013,'z',6);
    }
  }
  batch.block(m.graphite,[0,-.213,0],1.27,.108,length,.021);
  // Repeating underfloor modules. Identical outlines across display
  // capacities keep their geometric meaning separate from battery mass.
  for(let i=0;i<9;i++){
    const z=-.75+i*.1875;
    batch.block(m.rotor,[0,-.145,z],1.19,.035,.154,.009);
    if(!lod)continue;
    for(const side of [-1,1]){
      batch.block(m.graphite,[side*.536,-.126,z],.085,.009,.13,.004);
      batch.block(m.metal,[side*.536,-.119,z],.024,.006,.093,.002);
      for(const dz of [-.031,.031])batch.cylinder(m.gold,[side*.536,-.113,z+dz],.008,.006,'y',6);
      for(const u of [.012,.427]){
        batch.block(m.graphite,[side*u,-.127,z],.014,.006,.138,.002);
      }
      if(lod===2)for(const d of [-1,1]){
        batch.block(m.graphite,[side*.218,-.128,z+d*.049],.354,.0025,.004,0);
      }
    }
  }
  if(lod){
    batch.block(m.graphite,[0,-.127,.704],.523,.032,.241,.015);
    batch.block(m.carbon,[0,-.111,.704],.501,.019,.217,.009);
    for(let i=0;i<12;i++)batch.block(m.graphite,[-.174+.0315*i,-.098,.704],.013,.013,.154,.004);
    for(const side of [-1,1]){
      batch.pipe(m.strap,[[side*.251,-.112,.692],[side*.335,-.112,.69],[side*.398,-.093,.781],
        [side*.482,-.125,.842],[side*.571,-.134,.82]],.009,6,16);
      batch.cylinder(m.gold,[side*.256,-.113,.692],.017,.029,'x',10);
      for(const f of [-1,1])batch.cylinder(m.metal,[side*.221,-.1,.704+f*.073],.009,.007,'y',6);
    }
  }
  for(const side of [-1,1]){
    const x=side*.563;
    // Keep the long manifold inboard of both moving wishbones.
    batch.pipe(m.nozzle,[
      [side*.501,-.119,-2.044],[side*.254,-.247,-1.812],[side*.245,-.248,-1.18],
      [x,-.169,-.921],[x,-.169,-.811],[x,-.169,.811],[x,-.169,.921],
      [side*.245,-.248,1.18],[side*.254,-.247,1.812],[side*.503,-.131,2.019]
    ],.021,8,42);
    for(const sg of [-1,1]){
      batch.cylinder(m.graphite,[x,-.169,sg*.921],.038,.091,'z',12);
      batch.ring(m.gold,[x,-.169,sg*.929],.037,.004,'z',12,4);
      batch.rail(m.graphite,[side*.141,-.091,sg*2.042],[side*.198,-.142,sg*2.016],.022);
      batch.rail(m.nozzle,[x,-.169,sg*.921],[side*.304,-.251,sg*1.112],.016,8);
      batch.cylinder(m.graphite,[side*.304,-.251,sg*1.112],.022,.039,'z',10);
    }
    batch.pipe(m.strap,[[side*.312,-.214,-1.45],[side*.399,-.144,-.971],[side*.61,-.115,-.842],[side*.61,-.115,.848],[side*.319,-.214,1.47]],.012,7,18);
  }
  batch.finish();
  const feeds=jets.map(jet=>{
    const p=jet.position;
    const pipe=part(frame,'Distribution line / '+jet.name,new T.CylinderGeometry(.016,.016,1,8),m.nozzle,undefined,false);
    const elbow=part(frame,'Inboard feed / '+jet.name,pipe.geometry,m.nozzle,undefined,false);
    const joint=part(frame,'Manifold joint / '+jet.name,new T.CylinderGeometry(.023,.023,.041,8),m.graphite,undefined,false);
    return {jet,pipe,elbow,joint,start:[Math.sign(p.x)*.304,-.251,Math.sign(p.z)*1.112],
      bend:[Math.sign(p.x)*.335,-.251,p.z]};
  });
  const payloads=[],socket=new T.Vector3(),end=[0,0,0];
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const mark=node(frame,'Payload centre'),shell=new Batch(mark,'Payload');
    shell.block(m.gold,[0,0,0],.124,.113,.12,.013);
    shell.block(m.graphite,[0,0,0],.04,.123,.128,.006);shell.finish();
    mark.visible=false;payloads.push({sx,sz,mark});
  }
  return {frame,payloads,update(t){
    if(!frame.visible)return;
    for(const {jet,pipe,elbow,joint,start,bend} of feeds){
      socket.set(0,.108,0).applyQuaternion(jet.quaternion).add(jet.position);
      bend[2]=socket.z;
      joint.position.set(...bend);
      pivot(elbow,start,bend);
      pivot(pipe,bend,socket.toArray(end));
    }
    const mounts=t.mounts;
    for(const {sx,sz,mark} of payloads){
      mark.visible=mounts?.payloadKg>0;
      if(mark.visible)mark.position.set(sx*mounts.payloadArmX,0,sz*mounts.payloadArmZ);
    }
  }};
}

export function makeMechanics(parent,m,lod){
  const foil=makeWing(parent,m,lod),propulsion=makePropulsion(parent,m,lod),chamber=makeSeal(parent,m,lod);
  const structure=makeFrame(parent,m,lod,propulsion.jets);
  return {foil,propulsion,chamber,structure,update(t,dt){
    const wingMoved=foil.update(t.wing),skirtMoved=chamber.update(t);
    const liftMoved=propulsion.update(t,dt);structure.update(t);
    return liftMoved||lod>0&&(wingMoved||skirtMoved);
  }};
}
