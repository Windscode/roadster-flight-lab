import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {RoadsterSim} from '../dist/physics.js';
import {createRoadster,VEHICLE_GEOMETRY as spec,VEHICLE_STEERING_PRESENTATION as steering} from '../dist/vehicle.js';
import {DRIVER_HEAD_LIMITS} from '../dist/driver-feedback.js';
import {VEHICLE_DRIVER_VIEW,INSTRUMENT_FACE,cockpitAltitude,cockpitGroundSpeed,cockpitFlightCue,cockpitDriveCue} from '../dist/roadster-cabin.js';
import {bonnet,glassPoint} from '../dist/roadster-body.js';
import {createWaterFilm,WATER_BUDGET,WIPER} from '../dist/roadster-water.js';
import {differential} from '../dist/automotive-mesh.js';
import {ROD_LENGTH} from '../dist/roadster-suspension.js';
import {SKIRT_BASE_Y,SEAL_OUTLINE} from '../dist/vehicle-layout.js';
import {frontWheelSteer,rearWingPose} from '../dist/vehicle-models.js';
import {visualJetOutlets} from '../dist/jet-outlets.js';
import {createThrustStudy} from '../dist/roadster-thrust.js';
import {buildDesign,STOCK,DESIGNS} from '../dist/design-study.js';
import {packagingEnvelope} from '../dist/packaging-envelope.js';
import {captureVehicleOrbit} from '../dist/vehicle-study-capture.js';

function close(a,b,eps=1e-6){
  assert.ok(Math.abs(a-b)<eps,`${a} differs from ${b}, limit ${eps}`);
}
// Cross-check the exact AABB volumes consumed by the graphics against the
// car's authored trim, well openings, battery tray and lift-jet envelope.
const litres=b=>1000*b.hi.reduce((v,x,i)=>v*(x-b.lo[i]),1);
const overlap=(a,b)=>1000*a.hi.reduce((v,x,i)=>v*Math.max(0,Math.min(x,b.hi[i])-Math.max(a.lo[i],b.lo[i])),1);
function validateBays(input,twoSeat){
  const before=JSON.stringify(input);
  const report=packagingEnvelope(input,{twoSeat});
  assert.equal(JSON.stringify(input),before);
  assert.equal(report.bays.length,twoSeat?4:5);
  assert.ok(report.minLitres>0&&report.maxLitres>report.minLitres);
  close(report.fillRatio,report.tankLitres/report.maxLitres);
  close(report.excessLitres,Math.max(0,report.tankLitres-report.maxLitres));
  const outer=report.bays.flatMap(b=>b.outer);
  for(const [key,n] of [['inner',report.minLitres],['outer',report.maxLitres]]){
    const boxes=report.bays.flatMap(b=>b[key]);
    close(boxes.reduce((v,b)=>v+litres(b),0),n);
    for(const [index,b] of boxes.entries()){
      assert.ok(litres(b)>0);
      close(outer.reduce((v,o)=>v+overlap(b,o),0),litres(b));
      for(const other of [...boxes.slice(index+1),...report.lift])close(overlap(b,other),0);
      for(const reserved of [
        {lo:[-.635,-.267,-.87],hi:[.635,-.127,.87]},
        {lo:[twoSeat?-.65:.07,-.16,-.79],hi:[.65,.64,.71]}
      ])close(overlap(b,reserved),0);
      if(Math.abs(b.lo[2])<.9)continue;
      for(const z of [b.lo[2],b.hi[2],(b.lo[2]+b.hi[2])/2]){
        for(const x of [b.lo[0],b.hi[0],0]){
          assert.ok(Math.abs(x)<.542,'Equipment reaches a wheel well');
          const roofY=bonnet(x/bonnet(1,z)[0],z)[1];
          assert.ok(b.hi[1]<roofY,'Equipment protrudes above the cover');
        }
      }
    }
  }
  return report;
}
const stock=validateBays(STOCK,false);
assert.equal(stock.status,'uncertain');
assert.equal(validateBays(STOCK,true).status,'exceeds');
assert.equal(validateBays({...STOCK,tankLitres:200},false).status,'within');
assert.equal(Math.round(stock.maxLitres),657);
assert.equal(Math.round(stock.minLitres),294);
const longRange=validateBays(DESIGNS.endurance,false);
assert.equal(longRange.status,'exceeds');close(longRange.excessLitres,842.8888);
assert.ok(validateBays(DESIGNS.compact,false).maxLitres<stock.maxLitres);
const survey=validateBays(DESIGNS.survey,false);
assert.deepEqual(survey.payload.map(p=>p.zone),Array(4).fill('wheel'));
assert.equal(survey.payload.reduce((s,p)=>s+p.kg,0),DESIGNS.survey.payloadKg);
for(const design of Object.values(DESIGNS)){
  const onboard=buildDesign(design,'finite','heos').params;
  const bench=buildDesign(design,'bench','heos').params;
  const p=validateBays(bench,false);
  assert.equal(p.supplyMode,'bench');
  assert.deepEqual(p.bays,validateBays(onboard,false).bays);
  close(new RoadsterSim(bench,{world:'windlab'}).telemetry().mass,
    new RoadsterSim(onboard,{world:'windlab'}).telemetry().mass);
}
for(const liftArmX of [.4,.5,.59,.65])for(const liftArmZ of [1.05,1.143,1.18,1.265,1.55]){
  validateBays({...STOCK,liftArmX,liftArmZ},false);
}
assert.throws(()=>packagingEnvelope({...STOCK,tankLitres:NaN}));
assert.throws(()=>packagingEnvelope({...STOCK,liftArmZ:-1.4}));
assert.throws(()=>packagingEnvelope({...STOCK,supplyMode:'invalid'}));
const vector=p=>new T.Vector3(p.x,p.y,p.z);
const world=new T.Vector3();
const workshop=createRoadster({inspection:true,quality:'balanced'});
const profiles=['balanced','high','ultra'],costs=[];
const sim=new RoadsterSim({}, {world:'windlab'});
for(let i=0;i<180;i++)sim.advanceFixed({throttle:.87,steer:.23});
const rolling=sim.telemetry(),before=JSON.stringify(rolling);
assert.ok(rolling.speedKmh>20&&rolling.steeringCentreDeg>0);
assert.notEqual(rolling.wheelStates[0].suspensionLength,rolling.wheelStates[1].suspensionLength);
let minSkinGap=Infinity,worstNormal=1,worstHeight=0;

// Validate actual buffers as well as the spline, including hidden members
// used by cutaways. A zero-area face in a tapered part should not reach GLB.
function validateMeshes(root){
  const seen=new Set(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  root.traverse(o=>{
    if(!o.isMesh||seen.has(o.geometry))return;
    const g=o.geometry,{position:p,normal:n,uv}=g.attributes;
    seen.add(g);assert.equal(n.count,p.count);assert.equal(uv.count,p.count);
    for(const attr of [p,n,uv])assert.ok(attr.array.every(Number.isFinite),g.name);
    for(let i=0;i<n.count;i++)close(a.fromBufferAttribute(n,i).length(),1,5e-5);
    const index=g.index.array;
    assert.equal(index.length%3,0);
    for(let j=0;j<index.length;j+=3){
      a.fromBufferAttribute(p,index[j]);
      b.fromBufferAttribute(p,index[j+1]).sub(a);
      c.fromBufferAttribute(p,index[j+2]).sub(a);
      assert.ok(b.cross(c).lengthSq()>1e-20,o.name);
    }
  });
}

// At a former nose fold, increasing the longitudinal station could
// move a point backwards at fixed lateral x. Test the horizontal Jacobian
// close to, but not on, the intentionally vertical edge.
for(const [end,dir] of [[2.30,-1],[-2.28,1]]){
  for(let i=0;i<=45;i++)for(const u of [.7,.96,.999]){
    const s=end+dir*i*.01,d=.00001;
    const p=bonnet(u,s),a=bonnet(u+d,s),b=bonnet(u,s+d);
    const jacobian=((a[0]-p[0])*(b[2]-p[2])-(b[0]-p[0])*(a[2]-p[2]))/(d*d);
    assert.ok(jacobian>0,'Shoulder projection folded at '+[u,s]);
  }
}
function validatePanelJoins(shell,materials){
  const part=m=>shell.children.find(o=>o.material===m);
  const {position:p,normal:n}=part(materials.paint).geometry.attributes;
  // A junction needs *both* vertices. Merely checking the shared analytic
  // curve cannot reveal a T-junction or a pinhole in a coarser render mesh.
  for(const end of [2.30,-2.28]){
    const seam=new Map(),width=bonnet(1,end)[0];
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),u=x/width;
      if(Math.abs(u)>=.9999||Math.abs(p.getZ(i)-end)>.3)continue;
      const [_,y,z]=bonnet(u,end);
      if(Math.hypot(p.getY(i)-y,p.getZ(i)-z)>.000002)continue;
      const key=Math.round(x*1e6),point=seam.get(key),normal=new T.Vector3().fromBufferAttribute(n,i);
      if(point){point.count++;assert.ok(point.normal.dot(normal)>.99999);}
      else seam.set(key,{normal,count:1});
    }
    assert.ok(seam.size>60);
    for(const {count} of seam.values())assert.ok(count>=2,'Dangling bonnet to bumper edge');
  }
  const glass=part(materials.lens),light=part(materials.emitter);
  const emitters=light.geometry.attributes.position;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(let i=0;i<emitters.count;i+=7){
    const a=world.fromBufferAttribute(emitters,i);
    ray.ray.origin.set(a.x,1,a.z);
    const cover=ray.intersectObject(glass,false)[0];
    assert.ok(cover&&cover.point.y>a.y+.006,'Projector outside the lens');
  }
}

function triangles(mesh,check){
  const {attributes,index}=mesh.geometry,p=attributes.position;
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  for(let i=0;i<index.count;i+=3){
    a.fromBufferAttribute(p,index.getX(i));b.fromBufferAttribute(p,index.getX(i+1));
    c.fromBufferAttribute(p,index.getX(i+2));check(a,b,c);
  }
}

// A corner-only check missed the broad rear shelf: its middle used to
// cross the wheel-well liner even though its four corners were outside.
function validateCabin(car){
  const fascia=car.group.getObjectByName('Fascia and controls');
  const q=new T.Vector3();
  fascia.traverse(o=>{
    if(!o.isMesh||!o.name.startsWith('Dashboard'))return;
    triangles(o,(a,b,c)=>{
      if(Math.max(Math.abs(a.z),Math.abs(b.z),Math.abs(c.z))<.999)return;
      for(let i=0;i<=8;i++)for(let j=0;j<=8-i;j++){
        q.copy(a).multiplyScalar(i/8).addScaledVector(b,j/8).addScaledVector(c,1-(i+j)/8).applyMatrix4(o.matrixWorld);
        const dz=Math.abs(Math.abs(q.z)-1.42);
        if(Math.abs(q.x)<.542||dz>.421)continue;
        assert.ok(q.y>-.188+.405*Math.sqrt(1-(dz/.421)**2),'Interior trim visible through wheel tub');
      }
    });
  });
}

// The maximum vertical extent of each rotating vertex is reached as
// it crosses the top of its circle. A horizontal line through the lower
// edge of the active screen is conservative at all lateral head offsets.
function validateYokeClearance(car){
  const control=car.cockpitSteering[0],phi=control.rotation.x;
  const low=INSTRUMENT_FACE.y-.5*INSTRUMENT_FACE.height*Math.cos(INSTRUMENT_FACE.tilt);
  const edge=INSTRUMENT_FACE.z-.5*INSTRUMENT_FACE.height*Math.sin(INSTRUMENT_FACE.tilt);
  const {position}=VEHICLE_DRIVER_VIEW;
  for(const dy of [-DRIVER_HEAD_LIMITS.y,DRIVER_HEAD_LIMITS.y]){
    for(const dz of [-DRIVER_HEAD_LIMITS.z,DRIVER_HEAD_LIMITS.z]){
      const y=position[1]+dy,z=position[2]+dz;
      control.traverse(o=>{
        if(!o.isMesh)return;
        const p=o.geometry.attributes.position;
        for(let i=0;i<p.count;i++){
          world.fromBufferAttribute(p,i).multiply(control.scale);
          const r=Math.hypot(world.x,world.y);
          const top=control.position.y+r*Math.cos(phi)-world.z*Math.sin(phi);
          const near=control.position.z+r*Math.sin(phi)+world.z*Math.cos(phi);
          const line=y+(low-y)*(near-z)/(edge-z);
          assert.ok(line-top>.004,'Steering grip can obscure the instruments');
        }
      });
    }
  }
}

function validateBrake(car){
  const wheel=car.wheels[0],brake=wheel.upright.getObjectByName('brake caliper');
  // A separating axis in the plane of each wheel gives a lower bound
  // on the radius of *every* point on a triangular face as the disc spins.
  const radialBound=(a,b,c)=>{
    const y=a.y+b.y+c.y,z=a.z+b.z+c.z;
    return Math.min(a.y*y+a.z*z,b.y*y+b.z*z,c.y*y+c.z*z)/Math.hypot(y,z);
  };
  const disc=new T.Box3(),point=new T.Vector3();
  let caliperX=0,caliperRadius=0,discRadius=0;
  wheel.spin.traverse(o=>{
    if(o.material!==car.materials.disc)return;
    const p=o.geometry.attributes.position;
    for(let i=0;i<p.count;i++){
      point.fromBufferAttribute(p,i);disc.expandByPoint(point);
      discRadius=Math.max(discRadius,Math.hypot(point.y,point.z));
    }
  });
  close(discRadius,.223);
  brake.traverse(o=>{
    if(!o.isMesh)return;
    triangles(o,(a,b,c)=>{
      const lo=Math.min(a.x,b.x,c.x),hi=Math.max(a.x,b.x,c.x);
      if(lo<disc.max.x+.002&&hi>disc.min.x-.002){
        assert.ok(radialBound(a,b,c)>discRadius+.002,'Bridge cuts into rotor');
      }
      caliperX=Math.max(caliperX,hi);
      for(const p of [a,b,c])caliperRadius=Math.max(caliperRadius,Math.hypot(p.y,p.z));
    });
  });
  wheel.spin.traverse(o=>{
    if(![car.materials.alloy,car.materials.wheelBarrel].includes(o.material))return;
    triangles(o,(a,b,c)=>{
      if(Math.min(a.x,b.x,c.x)>caliperX+.002)return;
      assert.ok(radialBound(a,b,c)>caliperRadius+.002,'Spoke or barrel cuts into caliper');
    });
  });
}

// Sample the upper paint from outside. Here z is inside the trim-free span
// of the bonnet, so the inverse parameterization is exact. Check interpolated
// shading normals, not just the flat triangle normals.
function validateSkin(car){
  const shell=car.group.getObjectByName('02 / monocoque');
  validatePanelJoins(shell,car.materials);validateBrake(car);validateCabin(car);validateYokeClearance(car);
  const paint=shell.children.find(o=>o.material===car.materials.paint);
  assert.ok(paint.material.isMeshPhysicalMaterial&&paint.material.clearcoat>.9);
  for(const z of [1.19,1.43,1.72])for(const u of [-.911,-.754,-.58,-.33,0,.33,.58,.754,.911]){
    const [x,y]=bonnet(u,z),expected=new T.Vector3(...differential(bonnet,u,z,-1));
    const cast=new T.Raycaster(new T.Vector3(x,1,z),new T.Vector3(0,-1,0));
    const hit=cast.intersectObject(paint,false)[0];assert.ok(hit);
    worstHeight=Math.max(worstHeight,Math.abs(hit.point.y-y));
    worstNormal=Math.min(worstNormal,expected.dot(hit.normal.clone().normalize()));
    close(hit.point.y,y,.006);assert.ok(worstNormal>.989);
  }
}

function validateWheels(car,t,checkClearance){
  for(const [i,w] of car.wheels.entries()){
    const s=t.wheelStates[i];
    assert.equal(w.id,s.id);close(w.spin.rotation.x,s.rotation);
    close(w.assembly.rotation.y,s.steer);close(w.upright.rotation.x,0);
    close(w.assembly.position.y,spec.suspensionMountY-s.suspensionLength);
    close(w.assembly.position.z,Math.sign(w.z)*spec.wheelbaseHalf);
    close(w.assembly.position.x,w.side*spec.wheelTrackHalf);
    close(car.suspensions[i].rod.scale.y,ROD_LENGTH);
    const suspension=car.suspensions[i];
    assert.ok(suspension.seatSpanM>0);
    close(suspension.coil.scale.y*.231,suspension.seatSpanM);
    close(suspension.actuator.scale.y-suspension.seatSpanM,.046);
    const tyre=w.spin.children[0].children.find(o=>o.material===car.materials.rubber);
    const p=tyre.geometry.attributes.position;
    let radius=0,halfWidth=0;
    for(let j=0;j<p.count;j++){
      world.fromBufferAttribute(p,j);
      radius=Math.max(radius,Math.hypot(world.y,world.z));halfWidth=Math.max(halfWidth,Math.abs(world.x));
      if(!checkClearance)continue;
      world.applyMatrix4(tyre.matrixWorld);
      const {x,y,z}=world;
      assert.ok(Math.abs(x)>=.542&&Math.abs(Math.abs(z)-1.42)<=.41,'Tyre outside the reserved sweep envelope');
      if(y<0)continue;
      const u=x/bonnet(1,z)[0];
      if(Math.abs(u)>1)continue;
      minSkinGap=Math.min(minSkinGap,bonnet(u,z)[1]-y);
    }
    close(radius,spec.tyreRadius);close(2*halfWidth,w.z>0?spec.frontTyreWidth:spec.rearTyreWidth);
    const barrels=[];
    w.spin.traverse(o=>{if(o.material===car.materials.wheelBarrel)barrels.push(o);});
    const hits=r=>new T.Raycaster(w.spin.localToWorld(new T.Vector3(1,r,0)),
      new T.Vector3(-1,0,0).transformDirection(w.spin.matrixWorld)).intersectObjects(barrels,false);
    assert.equal(hits(.265).length,0);assert.ok(hits(.286).length>0);
  }
  close(car.cockpitSteering[0].rotation.z,-t.steeringCentreDeg*Math.PI/180*steering.ratio);
}

// The emitted gas travels opposite the reported thrust. Transform the real
// hub lip into the vehicle frame, then check it against the plume interface.
function validateExits(car,t){
  for(const nozzle of t.nozzles){
    const exits=visualJetOutlets(nozzle,t);
    assert.equal(exits.length,nozzle.id==='rear-boost'?4:1);
    for(const outlet of exits){
      const p=vector(outlet.position),d=vector(outlet.direction);
      close(d.length(),1);
      if(nozzle.kind==='lift'){
        const bell=car.propulsion.jets.find(o=>o.name===nozzle.id);
        close(p.distanceTo(bell.position),0);close(p.distanceTo(vector(nozzle.position)),0);
        const x=(t.mounts.liftCantXDeg??0)*Math.PI/180,z=(t.mounts.liftCantZDeg??0)*Math.PI/180;
        const expected=new T.Vector3(Math.sign(p.x)*Math.tan(x),1,Math.sign(p.z)*Math.tan(z)).normalize();
        close(d.distanceTo(expected),0);
        close(d.distanceTo(vector(nozzle.direction)),0);
        close(d.distanceTo(new T.Vector3(0,1,0).transformDirection(bell.matrixWorld)),0);
        if(!x&&!z)assert.ok(bell.quaternion.equals(new T.Quaternion()),'Stock outlet was not restored');
        if(car.group.userData.cutaway){
          const pipe=car.group.getObjectByName('Distribution line / '+nozzle.id);
          const socket=bell.localToWorld(new T.Vector3(0,.108,0));
          close(socket.distanceTo(pipe.localToWorld(new T.Vector3(0,.5,0))),0);
          close(socket.distanceTo(p.clone().addScaledVector(d,.108)),0);
        }
      }else if(nozzle.kind==='roll'){
        const w=car.wheels.find(w=>nozzle.id==='roll-'+w.id);
        const rim=w.upright.children.find(o=>o.material===car.materials.metal);
        const pts=rim.geometry.attributes.position;
        let forward=-Infinity;
        for(let i=0;i<pts.count;i++)forward=Math.max(forward,pts.getX(i));
        close(p.distanceTo(w.upright.localToWorld(new T.Vector3(forward,0,0))),0);
        close(d.dot(new T.Vector3(-1,0,0).transformDirection(w.upright.matrixWorld)),1);
      }else{
        const manifold=car.group.children[0].children.find(o=>o.material===car.materials.metal&&o.name.startsWith('Vectored manifold'));
        assert.ok(manifold);const pts=manifold.geometry.attributes.position;
        let count=0;
        for(let i=0;i<pts.count;i++){
          world.fromBufferAttribute(pts,i).sub(p);
          if(Math.abs(world.z)<.006&&Math.abs(Math.hypot(world.x,world.y)-(p.z>0?.028:.081))<.006)count++;
        }
        assert.ok(count>=12);close(d.z,-Math.sign(p.z));
      }
    }
  }
}

const scene=new T.Scene(),thrust=createThrustStudy(scene);
thrust.root.visible=true;
function validateStudy(car,t){
  const state=thrust.update(car);scene.updateMatrixWorld(true);
  close(state.lateralDeg,t.mounts.liftCantXDeg);close(state.longitudinalDeg,t.mounts.liftCantZDeg);
  const up=t.nozzles.find(n=>n.kind==='lift').direction.y;
  close(state.verticalFraction,up);close(state.resultantDeg,Math.acos(up)*180/Math.PI);
  const marks=thrust.root.children.filter(m=>!m.isInstancedMesh);
  assert.equal(marks.length,4);
  assert.equal(thrust.root.children.find(m=>m.isInstancedMesh).visible,up<1);
  for(const [i,jet] of car.propulsion.jets.entries()){
    const mark=marks[i],arrow=mark.children[0],id=jet.name.slice(5);
    close(mark.position.distanceTo(jet.position),0);
    const d=new T.Vector3(0,1,0).transformDirection(arrow.matrixWorld);
    close(d.distanceTo(vector(t.nozzles.find(n=>n.id===jet.name).direction)),0);
    assert.equal(arrow.children.find(m=>m.geometry.type==='TorusGeometry').visible,
      state.tray.includes(id)||state.wheel.includes(id));
  }
  assert.equal(car.group.getObjectByName(thrust.root.name),undefined,'Annotation in exported hardware');
  return state;
}

for(const quality of profiles){
  workshop.setQuality(quality);workshop.setAssemblyView(false);workshop.setCutaway(false);
  workshop.setDisplayConfiguration('two-seat');workshop.setDisplayConfiguration('experimental');
  workshop.update(rolling,0);workshop.group.updateMatrixWorld(true);
  validateMeshes(workshop.group);validateSkin(workshop);validateWheels(workshop,rolling,false);
  validateExits(workshop,rolling);costs.push(workshop.getRenderCost().triangles);
  assert.equal(JSON.stringify(rolling),before);
  for(const [display,n] of [['experimental',1],['two-seat',2]]){
    workshop.setDisplayConfiguration(display);
    workshop.setAssemblyView(true,{seats:true});
    let buckets=0;
    workshop.group.traverseVisible(o=>{
      assert.ok(!['Fascia and controls','Dual cylinder carrier'].includes(o.name));
      if(o.name==='Composite bucket')buckets++;
    });
    assert.equal(buckets,n);
    workshop.setAssemblyView(true);
    assert.equal(workshop.group.getObjectByName('Left hand driver cell').visible,false);
    workshop.setCutaway(false);assert.equal(workshop.group.userData.seatReference,false);
    assert.equal(workshop.group.getObjectByName('Fascia and controls').visible,true);
  }
  workshop.setDisplayConfiguration('experimental');
  for(const suspensionLength of [spec.suspensionMinimum,.30,spec.suspensionMaximum]){
    for(const angle of [-spec.maxSteer,-.245,0,.245,spec.maxSteer]){
      const measure={...rolling,steeringCentreDeg:angle*180/Math.PI,
        wheelStates:rolling.wheelStates.map(w=>({id:w.id,suspensionLength,rotation:0,
          steer:w.position.z>0?frontWheelSteer(angle,w.position.x):0}))};
      workshop.update(measure,0);workshop.group.updateMatrixWorld(true);
      validateWheels(workshop,measure,suspensionLength===spec.suspensionMinimum);validateExits(workshop,measure);
    }
  }
  for(const [liftArmX,liftArmZ,liftCantXDeg,liftCantZDeg] of [
    [.4,1.05,0,0],[.65,1.55,0,0],[.4,1.05,10,10],[.4,1.55,10,-10],[.65,1.05,-10,-10],[.65,1.55,-10,10],
    [.59,1.42,0,-10],[.59,1.42,10,0],[.58,1.42,-10,10],[.58,1.42,10,10],[.59,1.42,1,-2],[.59,1.42,0,0]
  ]){
    const design=buildDesign({...STOCK,liftArmX,liftArmZ,liftCantXDeg,liftCantZDeg,payloadKg:240,payloadArmX:.45,payloadArmZ:.82});
    const t=new RoadsterSim(design.params,{world:'windlab'}).telemetry();
    workshop.setAssemblyView(true);workshop.update(t,0);workshop.group.updateMatrixWorld(true);
    validateExits(workshop,t);
    const check=validateStudy(workshop,t);
    assert.deepEqual(check.wheel,[]);
    if(liftArmX===.4||liftArmX===.58&&liftCantXDeg<0)assert.equal(check.tray.length,4);
    else assert.deepEqual(check.tray,[]);
    const revision=workshop.group.userData.shadowShapeRevision;
    workshop.update(t,0);assert.equal(workshop.group.userData.shadowShapeRevision,revision);
    if(liftArmX===.65&&liftArmZ===1.55){
      for(const suspensionLength of [spec.suspensionMinimum,spec.suspensionMaximum]){
        for(const steer of [-spec.maxSteer,spec.maxSteer]){
          const fullLock={...t,wheelStates:workshop.wheels.map(w=>({id:w.id,suspensionLength,rotation:0,
            steer:w.z>0?frontWheelSteer(steer,w.assembly.position.x):0}))};
          workshop.update(fullLock,0);workshop.group.updateMatrixWorld(true);
          assert.deepEqual(validateStudy(workshop,fullLock).wheel,[steer>0?'FR':'FL']);
          validateExits(workshop,fullLock);
        }
      }
      workshop.update(t,0);workshop.group.updateMatrixWorld(true);
      assert.deepEqual(validateStudy(workshop,t).wheel,[]);
    }
    const envelope=validateBays(design.params,false);
    for(const jet of workshop.propulsion.jets){
      const bounds=new T.Box3().setFromObject(jet,true);
      const zone=envelope.lift.find(({lo,hi})=>
        lo.every((x,i)=>x<=bounds.min.getComponent(i)&&hi[i]>=bounds.max.getComponent(i)));
      assert.ok(zone,'Lift geometry outside the allowance used in the volume estimate');
    }
    let markers=0;
    workshop.group.traverseVisible(o=>{
      if(o.name!=='Payload centre')return;
      markers++;close(Math.abs(o.position.x),.45);close(Math.abs(o.position.z),.82);
    });
    assert.equal(markers,4);
  }
}
thrust.dispose();assert.equal(scene.children.length,0);
assert.ok(costs[0]<costs[1]&&costs[1]<costs[2]);
assert.ok(minSkinGap>.015,'Tyre should clear the upper body at full compression');

// Exercise the profile switch and actuator paths. An unchanged pose should
// not keep invalidating shadows or uploading the seal vertex buffer.
workshop.setAssemblyView(false);workshop.setCutaway(false);
const extensions=SEAL_OUTLINE.map((_,i)=>.152+.001*i);
const actuation={...rolling,wing:{deployment:.74,...rearWingPose(.74)},
  electricalSupply:{fanSpinFraction:.78},sealLipExtensions:extensions,brake:1};
workshop.update(actuation,.016);const angle=workshop.propulsion.fans[0].rotation.z;
assert.ok(angle>0&&workshop.group.userData.brakeSignal.active);
const calls=workshop.chamber.root.userData.sealGeometryUpdates;
const version=workshop.group.userData.shadowShapeRevision;
workshop.update(actuation,0);assert.equal(workshop.group.userData.shadowShapeRevision,version);
assert.equal(workshop.chamber.root.userData.sealGeometryUpdates,calls);
const skirt=workshop.chamber.skirt,coords=skirt.geometry.attributes.position;
for(const [i,extension] of extensions.entries()){
  close(skirt.position.y+coords.getY(coords.count-extensions.length-1+i),SKIRT_BASE_Y-extension);
}
close(workshop.wing.position.distanceTo(vector(actuation.wing.position)),0);
close(workshop.wing.rotation.x,actuation.wing.incidenceRad);
workshop.setQuality('balanced');close(workshop.propulsion.fans[0].rotation.z,angle);
workshop.update({...actuation,electricalSupply:{fanSpinFraction:0}},.05);
close(workshop.propulsion.fans[0].rotation.z,angle);

// Measure the actual blade contact line against the authored windscreen,
// including both reversals. Project into the sweep plane to check the
// inverse mapping independently from the curve interpolation.
const film=createWaterFilm(),pivot=film.surface(WIPER.park,0).p;
for(let i=0;i<=20;i++)for(let j=0;j<=24;j++){
  const theta=WIPER.park+(WIPER.stop-WIPER.park)*i/20,r=WIPER.outer*j/24;
  const {p,n,u,v}=film.surface(theta,r);
  assert.ok(u>=0&&u<=1&&v>=0&&v<=1);
  close(n.length(),1);
  close(p.distanceTo(new T.Vector3(...glassPoint('front',u,v))),0,.001);
  close(p.x-pivot.x,-r*Math.cos(theta));
  close((5*(p.y-pivot.y)-12*(p.z-pivot.z))/13,r*Math.sin(theta));
}

// Identical constant motion should leave the same film across render
// rates. A vehicle moving backwards should collect water on the rear,
// and the dry front must not trigger a sweep.
const driving={velocity:{x:0,y:0,z:28}};
function rainRun(t,hz){
  film.reset();
  for(let i=0;i<2*hz;i++)film.update(t,1/hz,1);
  return film.snapshot();
}
const forward=rainRun(driving,60);
assert.ok(forward.drops.front>0&&forward.wiped>0&&forward.count<=WATER_BUDGET);
for(const hz of [30,120,165])assert.deepEqual(rainRun(driving,hz),forward);
const reverse=rainRun({...driving,quaternion:{x:0,y:1,z:0,w:0}},60);
assert.ok(reverse.drops.rear>0&&!reverse.drops.front&&!reverse.wiped);
assert.equal(rainRun({quaternion:{x:0,y:0,z:1,w:0}},60).count,0);
film.reset();
for(let i=0;i<180&&film.angle===WIPER.park;i++)film.update(driving,1/60,1);
const stopped=film.snapshot();assert.ok(stopped.sweeping);
film.update(driving,0,1);assert.deepEqual(film.snapshot(),stopped);
film.update(driving,1/120,1);assert.ok(film.angle>stopped.angleRad);
for(let i=0;i<300;i++){
  const count=film.count;
  film.update(driving,1/60,0);
  assert.ok(film.count<=count);
}
assert.ok(!film.active&&!film.count);close(film.angle,WIPER.park);
assert.equal(workshop.setRainExposure(1),0);
assert.equal(workshop.rainState,null);
assert.equal(workshop.group.getObjectByName('Wet glass'),undefined);

const bridge=new RoadsterSim();
bridge.body.position.set(200,14.597,0);bridge.body.velocity.set(0,3.4,0);
const rising=bridge.telemetry();
close(rising.heightWorld,14.597);assert.ok(rising.altitudeHit);assert.equal(cockpitAltitude(rising),'0.6 m');
close(cockpitGroundSpeed(rising),0);close(cockpitGroundSpeed({velocity:{x:3,y:7,z:4}}),18);
bridge.body.position.y=450;
const lost=bridge.telemetry();
assert.equal(lost.altitudeHit,false);assert.equal(cockpitAltitude(lost),'—');
assert.equal(cockpitAltitude({altitudeHit:false,altitude:18}),'—');

// The steering tape follows the rack sign, even when 12:1 yoke rotation
// appears nearly straight. Brake-light deceleration can occur off-pedal.
const braking={steeringCentreDeg:28.074,forwardSpeedKmh:-2,energyAccounting:{chargePowerW:1234}};
assert.deepEqual(cockpitDriveCue(braking,true),{steer:28.1,direction:'R',regen:'1.2',braking:'DECEL'});
assert.deepEqual(cockpitDriveCue({...braking,brake:1,steeringCentreDeg:-12.36},true),
  {steer:-12.4,direction:'R',regen:'1.2',braking:'BRAKE'});
assert.deepEqual(cockpitDriveCue({forwardSpeedKmh:-.4,regenForceN:600}),
  {steer:null,direction:'D',regen:null,braking:null});
assert.equal(cockpitDriveCue({steeringCentreDeg:-.001}).steer,0);

// Check the actual projected horizon against world-space rays. A sign flip
// in either roll or pitch is particularly hard to spot in a level ground test.
{
  const radians=d=>d*Math.PI/180;
  const pose=(pitch,roll,heading=0)=>new T.Quaternion().setFromEuler(
    new T.Euler(radians(-pitch),radians(heading),radians(roll),'YXZ'));
  const cue=(pitch,roll,x,z,heading)=>cockpitFlightCue({quaternion:pose(pitch,roll,heading),velocity:{x,z}});
  for(const pitch of [-110,-89,-42,0,31,85,96])for(const roll of [-178,-55,0,39,90,180]){
    const q=pose(pitch,roll,27),a=cue(pitch,roll,1,3,27);
    const c=Math.cos(a.roll),s=Math.sin(a.roll);
    for(const x of [-.75,-.2,.51])for(const y of [-.46,.1,.56]){
      const sky=new T.Vector3(-x,-y,Math.sqrt(1-x*x-y*y)).applyQuaternion(q).y>0;
      const xp=c*x-s*y,yp=s*x+c*y;
      assert.equal(yp<a.horizon*Math.sqrt(1-xp*xp),sky);
    }
  }
  close(cue(0,0,1,0).track,-Math.PI/2);close(cue(0,0,-1,0).track,Math.PI/2);
  close(cue(0,0,2,0,90).track,0);
  close(cue(0,180,1,0).track,-Math.PI/2);
  assert.equal(cue(0,0,.03,.02).steady,true);assert.equal(cue(0,0,0,0).track,null);
  for(const sign of [-1,1]){
    for(const d of [89,90,91])assert.equal(cue(sign*d,37,2,3).track,null);
    close(cue(sign*90,37,2,3).horizon,sign);
    close(cue(sign*87,0,0,1).track,0);
    close(Math.abs(cue(sign*93,0,0,1).track),Math.PI);
  }
  assert.equal(cockpitFlightCue({quaternion:{x:0,y:0,z:0,w:0}}),null);
  assert.equal(cockpitFlightCue({quaternion:{x:NaN}}),null);
}
const city=createRoadster({quality:'balanced'});
assert.throws(()=>city.setDisplayConfiguration('two-seat'));
assert.throws(()=>city.setAssemblyView(true));
const clean=city.getRenderCost(),revision=city.group.userData.shadowShapeRevision;
for(const v of [0,-1,NaN])assert.equal(city.setRainExposure(v),0);
assert.equal(city.rainState,null);
assert.equal(city.setRainExposure(2),1);
for(let i=0;i<75;i++)city.update(driving,1/60);
const wet=city.group.getObjectByName('Wet glass'),beads=wet.getObjectByName('Exterior beads');
assert.ok(wet.visible&&city.rainState.count);
assert.equal(beads.geometry.instanceCount,city.rainState.count);
assert.ok(beads.geometry.attributes.seat.data.array.every(Number.isFinite));
const blade=wet.getObjectByName('Curved squeegee and drive link');
assert.ok(blade.geometry.attributes.position.array.every(Number.isFinite));
const normals=blade.geometry.attributes.normal;
for(let i=0;i<normals.count;i++)close(world.fromBufferAttribute(normals,i).length(),1);
assert.equal(city.getRenderCost().drawables,clean.drawables+3);
assert.equal(city.group.userData.shadowShapeRevision,revision);
city.setInteriorView(true);assert.ok(beads.material.uniforms.inside.value);
city.setQuality('high');city.setQuality('balanced');
assert.equal(city.group.getObjectByName('Wet glass'),wet);
city.setInteriorView(false);city.resetRain();
assert.equal(city.rainState.count,0);
assert.deepEqual(city.getRenderCost(),clean);
// Node has no canvas. Attach a texture to exercise the same tangent
// construction and ownership paths used by the generated tyre normal map.
const relief=city.materials.rubber.normalMap=new T.Texture();
city.setQuality('ultra');
const [a,b]=city.wheels.slice(0,2).map(w=>w.spin.children[0].children
  .find(o=>o.material===city.materials.rubber).geometry.attributes.tangent);
assert.ok(a.count>0&&a.count===b.count);
for(let i=0;i<a.count;i++){
  close(world.fromBufferAttribute(a,i).length(),1);
  close(world.fromBufferAttribute(b,i).length(),1);
  close(a.getW(i),-b.getW(i));
}
let freed=0;
for(const map of [relief,city.materials.disc.map])map.addEventListener('dispose',()=>freed++);
const probe=new T.Texture();let releases=0;
probe.addEventListener('dispose',()=>releases++);
city.materials.glass.envMap=city.materials.paint.envMap=probe;city.dispose();
assert.equal(releases,0);assert.equal(freed,2);probe.dispose();
workshop.dispose();

// Simulate a 165 Hz display and an abort while no frame callbacks arrive.
// These are encoder lifecycle tests. Playback itself needs a real browser.
let clock=0,tracksStopped=0;
class Recorder {
  static isTypeSupported(type){return type==='video/webm';}
  start(){this.state='recording';}
  stop(){
    this.state='inactive';this.ondataavailable({data:new Blob(['test'])});this.onstop();
  }
}
const orbit={
  renderer:{domElement:{captureStream:()=>({getTracks:()=>[{stop(){tracksStopped++;}}]})}},
  requestFrame:fn=>queueMicrotask(()=>fn((clock++)*1000/165)),MediaRecorderClass:Recorder,
  renderAt(){},snapshot:frame=>frame,archiveWriter:async files=>files
};
const video=await captureVehicleOrbit(orbit);
assert.equal(video.report.status,'completed');
assert.equal(video.report.frameConditions.length,361);
close(video.report.frameConditions.at(-1).angleRad,2*Math.PI);
assert.deepEqual(video.blob.map(f=>f.name),['orbit.webm','orbit.json']);
const stop=new AbortController();
const job=captureVehicleOrbit({...orbit,signal:stop.signal,requestFrame:()=>{}});
stop.abort();
assert.equal((await job).report.status,'cancelled');
const failed=await captureVehicleOrbit({...orbit,renderAt(){throw Error('Synthetic WebGL loss');}});
assert.equal(failed.report.status,'failed');assert.equal(tracksStopped,3);

console.log('PASS vehicle art',JSON.stringify({profiles,costs,minSampledUpperSkinGapM:minSkinGap,
  maxBonnetHeightErrorM:worstHeight,minPaintNormalDot:worstNormal}));
