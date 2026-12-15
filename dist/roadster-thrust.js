import * as T from './vendor/three.module.js';
import {TYRE} from './roadster-wheels.js';
import {trayGap,wheelGap} from './roadster-proximity.js';

// Snapshot indexed outlet batches in the body frame. Use the actual cut
// edges at the uncut tray plane and wheel samples on all triangle edges.
// Real geometry is retained for capsule queries in the motion study.
export function readLift(jet,trayY){
  jet.updateMatrix();
  const samples=[],points=[],faces=[],section=[];
  for(const mesh of jet.children){
    const {geometry:g}=mesh,p=g.attributes.position,indices=g.index.array;
    mesh.updateMatrix();
    const transform=jet.matrix.clone().multiply(mesh.matrix);
    const vertices=[],edges=new Set(),offset=points.length/3;
    for(let i=0;i<p.count;i++){
      const v=new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(transform);
      vertices.push(v);points.push(v.x,v.y,v.z);samples.push(v.x,v.y,v.z);
    }
    for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++){
      const u=indices[i+j],v=indices[i+(j+1)%3];
      faces.push(offset+u);
      const key=Math.max(u,v)*p.count+Math.min(u,v);
      if(edges.has(key))continue;
      edges.add(key);
      const a=vertices[u],b=vertices[v];
      const n=Math.ceil(a.distanceTo(b)/.004);
      for(let k=1;k<n;k++){
        const t=k/n;
        samples.push(a.x+t*(b.x-a.x),a.y+t*(b.y-a.y),a.z+t*(b.z-a.z));
      }
      if((a.y>trayY)!==(b.y>trayY)){
        const t=(trayY-a.y)/(b.y-a.y);
        section.push(a.x+t*(b.x-a.x),a.z+t*(b.z-a.z));
      }
    }
  }
  return {id:jet.name.slice(5),jet:jet.position.toArray(),trayY,tyre:TYRE,
    points:new Float64Array(points),faces:new Uint32Array(faces),
    samples:new Float64Array(samples),section:new Float64Array(section)};
}

export function createThrustStudy(scene){
  // Kept separate from the car to include the annotation in PNG/WebM only.
  const root=new T.Group();
  root.name='Workshop / lift axes';root.visible=false;scene.add(root);
  const material=(color,opacity=1)=>new T.MeshBasicMaterial({
    color,transparent:true,opacity,depthTest:false,depthWrite:false,toneMapped:false
  });
  const shaft=new T.CylinderGeometry(.009,.009,.955,10).translate(0,.4775,0);
  // A cone seen from its base can read as a second dot. A flat tip
  // turning only around the measured axis stays legible from below.
  const head=new T.BufferGeometry();
  head.setAttribute('position',new T.Float32BufferAttribute([-.041,.923,0,.041,.923,0,0,1.092,0],3));
  const pivot=new T.SphereGeometry(.024,12,8);
  const dash=new T.CylinderGeometry(.0058,.0058,.045,6);
  const ring=new T.TorusGeometry(.089,.0105,6,32).rotateX(Math.PI/2);
  const ink=material(0x61fff1),warning=material(0xff8f60),reference=material(0xeff5ff,.78);
  const vertical=new T.InstancedMesh(dash,reference,48);
  const translation=new T.Matrix4();vertical.frustumCulled=false;root.add(vertical);
  const arrows=Array.from({length:4},()=>{
    const anchor=new T.Mesh(pivot,ink),body=new T.Mesh(shaft,ink);
    const halo=new T.Mesh(ring,warning),tip=new T.Mesh(head,ink);
    anchor.add(body);body.add(tip,halo);root.add(anchor);
    anchor.renderOrder=halo.renderOrder=4;body.renderOrder=tip.renderOrder=3;
    return {anchor,body,halo,tip};
  });
  let savedQuality,report,ports;
  function update(car){
    const jets=car.propulsion.jets;
    // Steering and travel never change the fixed tray penetration.
    const changed=car.quality!==savedQuality||jets.some((jet,i)=>
      !arrows[i].anchor.position.equals(jet.position)||!arrows[i].body.quaternion.equals(jet.quaternion));
    if(changed)ports=jets.map(jet=>readLift(jet,car.chamber.roof.position.y));
    const tray=changed?[]:report.tray,wheel=[];
    for(const [i,jet] of jets.entries()){
      const id=jet.name.slice(5),w=car.wheels.find(w=>w.id===id);
      const {samples,section,trayY}=ports[i];
      if(changed&&trayGap(section,trayY)?.gapM<=0)tray.push(id);
      if(wheelGap(samples,w.assembly.position.toArray(),w.assembly.rotation.y,TYRE).gapM<=0)wheel.push(id);
      const {anchor,body,halo}=arrows[i];
      anchor.position.copy(jet.position);body.quaternion.copy(jet.quaternion);
      halo.visible=tray.includes(id)||wheel.includes(id);
      anchor.material=halo.visible?warning:ink;
      if(changed){
        const {x,y,z}=jet.position;
        for(let k=0;k<12;k++)vertical.setMatrixAt(12*i+k,translation.makeTranslation(x,y+.086*(k+1),z));
      }
    }
    const first=jets[0],d=new T.Vector3(0,1,0).applyQuaternion(first.quaternion);
    vertical.visible=d.y<1-1e-10;
    if(changed)vertical.instanceMatrix.needsUpdate=true;
    const deg=T.MathUtils.radToDeg;
    report={
      lateralDeg:deg(Math.atan2(Math.sign(first.position.x)*d.x,d.y)),
      longitudinalDeg:deg(Math.atan2(Math.sign(first.position.z)*d.z,d.y)),
      resultantDeg:deg(Math.acos(Math.min(1,d.y))),verticalFraction:d.y,tray,wheel,
      scope:'Body axes. Tray section and sampled wheel envelope at the current pose only. Other interference is not checked.'
    };
    savedQuality=car.quality;
    return report;
  }
  const eye=new T.Vector3(),inverse=new T.Quaternion();
  function face(camera){
    if(!root.visible)return;
    for(const {anchor,body,tip} of arrows){
      eye.subVectors(camera.position,anchor.position).applyQuaternion(inverse.copy(body.quaternion).invert());
      tip.rotation.y=Math.atan2(eye.x,eye.z);
    }
  }
  function dispose(){
    scene.remove(root);root.clear();ports=null;report=null;savedQuality=null;
    for(const item of [vertical,dash,shaft,head,pivot,ring,ink,warning,reference])item.dispose();
  }
  return {root,update,face,dispose,snapshot:()=>report,get ports(){return ports;}};
}
