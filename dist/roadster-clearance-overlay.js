import * as T from './vendor/three.module.js';
import {SEAL_OUTLINE} from './vehicle-layout.js';

const vector=p=>new T.Vector3(...p);
const up=new T.Vector3(0,1,0);
const middle=r=>vector(r.a).lerp(vector(r.b),.5);

// Choose an inboard oblique view. Bias it across the gap so the two
// witness points rarely project on top of one another.
export function contactView(reading,occlusion){
  if(!reading)return;
  const {id,key,source,target}=reading;
  const side=id[1]==='L'?1:-1;
  const n=vector(reading.b).sub(vector(reading.a)).normalize();
  const fore=key.includes('aft')||key==='pushrod'?-1:key.includes('fore')?1:id[0]==='F'?1:-1;
  const aim=middle(reading);
  const distance=Math.min(1.36,(source?1.06:key==='wheel'?.83:.92)+1.28*Math.abs(reading.gapM));
  let best=Infinity,eye;
  const first=source&&target?.id==='pushrod'?[.23,-.36,.95]:
    key==='halfshaft'||key.startsWith('upper-')?[.54,-.37,.52]:[.54,-.88,.52];
  const choices=[first,[.26,-.95,.36],[.45,-.41,.89],[.16,-.82,-.58],[.67,-.55,-.58],
    [.23,.36,.86],[.12,.08,-.97],[-.33,-.95,.28],[-.42,-.64,-.69],[.74,-.42,.33]];
  for(const [i,[x,y,z]] of choices.entries()){
    const dir=new T.Vector3(-side*x,y,z*fore);
    dir.addScaledVector(n,-.71*dir.dot(n)).normalize();
    const score=(occlusion?.(aim,dir,distance)??0)+i*.015+.23*Math.abs(dir.dot(n));
    if(score<best){best=score;eye=dir.multiplyScalar(distance).add(aim);}
    if(score<.18)break;
  }
  return {eye:eye.toArray(),target:aim.toArray(),fov:33};
}

function setAxis(object,a,b,radius){
  const line=vector(b).sub(vector(a));
  object.position.copy(vector(a)).addScaledVector(line,.5);
  object.scale.set(radius,line.length(),radius);
  object.quaternion.setFromUnitVectors(up,line.normalize());
}

// Reuse the actual selected geometry in isolation. Clones only borrow
// meshes and materials, never dispose or alter a vehicle resource.
export function createClearanceOverlay(scene,car){
  const root=new T.Group(),solids=new T.Group(),resources=[];
  root.name='Inspection / closest pair';root.visible=false;
  root.add(solids);scene.add(root);
  const own=item=>(resources.push(item),item);
  const mat=(color,opacity=1)=>own(new T.MeshBasicMaterial({
    color,transparent:true,opacity,depthTest:false,depthWrite:false,toneMapped:false
  }));
  const lineMat=color=>own(new T.LineBasicMaterial({
    color,transparent:true,opacity:.77,depthTest:false,depthWrite:false,toneMapped:false
  }));
  const mesh=(g,m,parent,order)=>{
    const o=new T.Mesh(g,m);
    o.renderOrder=order;parent.add(o);
    return o;
  };
  const cylinder=own(new T.CylinderGeometry(1,1,1,40));
  const sphere=own(new T.SphereGeometry(1,20,14));
  const edges=[];
  for(const h of [-.5,.5])for(let j=0;j<48;j++){
    for(const k of [j,j+1])edges.push(Math.cos(k*Math.PI/24),h,Math.sin(k*Math.PI/24));
    if(h<0&&j%8===0)for(const y of [-.5,.5])edges.push(Math.cos(j*Math.PI/24),y,Math.sin(j*Math.PI/24));
  }
  const cage=own(new T.BufferGeometry());
  cage.setAttribute('position',new T.Float32BufferAttribute(edges,3));
  function tint(color){
    const g=new T.Group(),fill=mat(color,.27),end=mat(color,.23),ink=lineMat(color);
    const body=mesh(cylinder,fill,g,22);
    const outline=new T.LineSegments(cage,ink);
    outline.renderOrder=23;body.add(outline);
    const start=mesh(sphere,end,g,22),finish=mesh(sphere,end,g,22);
    root.add(g);
    return {g,fill,ink,draw(line,rounded=true){
      setAxis(body,line.a,line.b,line.radius);
      start.visible=finish.visible=rounded;
      start.position.set(...line.a);finish.position.set(...line.b);
      start.scale.setScalar(line.radius);finish.scale.setScalar(line.radius);
    }};
  }
  const source=tint(0x55fbe6),target=tint(0xff9a62);
  const jet=new T.Group(),shell=mat(0x55fbe6,.19);
  root.add(jet);
  const plate=mesh(own(new T.ShapeGeometry(new T.Shape(SEAL_OUTLINE.map(([x,z])=>new T.Vector2(x,z)))).rotateX(Math.PI/2)),
    mat(0xff9752,.23),root,21);
  plate.material.side=T.DoubleSide;
  const rim=new T.LineLoop(own(new T.BufferGeometry().setFromPoints(SEAL_OUTLINE.map(([x,z])=>new T.Vector3(x,0,z)))),target.ink);
  rim.renderOrder=23;plate.add(rim);

  const white=mat(0xffffff),ink=mat(0x08121e,.92);
  const rule=mesh(cylinder,white,root,27),dotA=mesh(sphere,mat(0x66ffea),root,28),dotB=mesh(sphere,mat(0xff8e4a),root,28);
  const halo=mesh(own(new T.RingGeometry(.85,.93,48)),white,root,31);
  const shadow=mesh(own(new T.RingGeometry(.76,1,48)),ink,root,30);
  let currentJet,reading,borrowed=[],identity;
  function borrow(original){
    // Clone only ordinary meshes, not the whole suspension hierarchy.
    original.traverse(o=>{
      if(!o.isMesh)return;
      const copy=new T.Mesh(o.geometry,o.material);
      copy.matrixAutoUpdate=false;
      solids.add(copy);borrowed.push([copy,o]);
    });
  }
  function sync(){
    for(const [copy,original] of borrowed){
      original.updateWorldMatrix(true,false);
      copy.matrix.copy(original.matrixWorld);copy.material=original.material;
      copy.matrixWorldNeedsUpdate=true;
    }
  }
  function update(r,port){
    reading=r;root.visible=true;
    const index=car.wheels.findIndex(w=>w.id===r.id);
    const outlet=car.propulsion.jets.find(o=>o.name==='lift-'+r.id);
    const wheel=r.key==='wheel';
    const tag=[r.id,r.key,r.source?.index,r.target?.index].join('/');
    if(currentJet!==outlet||tag!==identity){
      identity=tag;currentJet=outlet;
      solids.clear();borrowed=[];jet.clear();
      const connected=rod=>{
        for(const m of car.suspensions[index].hardware)if(m.userData.linkId===rod.id)borrow(m);
      };
      if(!r.source){
        borrow(outlet);
        for(const child of outlet.children){
          const o=mesh(child.geometry,shell,jet,21);
          o.position.copy(child.position);o.quaternion.copy(child.quaternion);o.scale.copy(child.scale);
        }
      }else connected(r.source);
      if(wheel)borrow(car.wheels[index].assembly);
      else if(r.key==='tray')borrow(car.chamber.roof);
      else if(r.target?.id==='rail'){
        setAxis(mesh(cylinder,car.materials.carbon,solids,0),r.target.a,r.target.b,r.target.radius);
      }else if(r.target)connected(r.target);
    }
    jet.visible=!r.source;source.g.visible=!!r.source;
    jet.position.copy(outlet.position);jet.quaternion.copy(outlet.quaternion);
    if(r.source)source.draw(r.source);
    plate.visible=r.key==='tray';plate.position.y=port.trayY;
    target.g.visible=!plate.visible;
    if(wheel){
      const span=port.tyre.halfWidth;
      const axis=new T.Vector3(span,0,0).applyAxisAngle(up,r.wheelAngleRad);
      target.draw({a:vector(r.centre).sub(axis).toArray(),b:vector(r.centre).add(axis).toArray(),radius:port.tyre.radius},false);
    }else if(r.target)target.draw(r.target);
    const size=Math.min(.0039,Math.max(.0012,Math.abs(r.gapM)*.29));
    setAxis(rule,r.a,r.b,.001);
    dotA.position.set(...r.a);dotB.position.set(...r.b);
    dotA.scale.setScalar(size);dotB.scale.setScalar(size);
    halo.position.copy(middle(r));shadow.position.copy(halo.position);
  }
  function draw(camera,solo,render){
    if(!root.visible||!reading)return render();
    const size=halo.position.distanceTo(camera.position)*Math.tan(camera.fov*Math.PI/360)*.047;
    for(const ring of [halo,shadow]){ring.quaternion.copy(camera.quaternion);ring.scale.setScalar(size);}
    const shown=car.group.visible;
    solids.visible=solo;
    if(solo){sync();car.group.visible=false;}
    try{return render();}
    finally{car.group.visible=shown;}
  }
  function closeup(){
    // Probe the assembled vehicle only on explicit selection or view reset.
    // A crossmember or battery tray must not fill the entire close-up.
    car.group.updateWorldMatrix(true,true);
    const peers=new Set(borrowed.map(([,real])=>real)),objects=[];
    car.group.traverseVisible(o=>{if(o.isMesh)objects.push(o);});
    const ray=new T.Raycaster(),hits=[];
    return contactView(reading,(aim,dir,distance)=>{
      ray.set(aim,dir);ray.near=.009;ray.far=distance+.02;
      hits.length=0;ray.intersectObjects(objects,false,hits);
      const first=hits.at(-1);
      if(!first)return 0;
      return (peers.has(first.object)?.16:.9)+2*first.distance;
    });
  }
  function dispose(){
    scene.remove(root);root.clear();solids.clear();jet.clear();borrowed=[];
    resources.forEach(item=>item.dispose());
  }
  return {root,update,draw,dispose,closeup};
}
