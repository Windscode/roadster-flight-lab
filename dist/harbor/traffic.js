import * as T from '../vendor/three.module.js';
import {TRAFFIC_SPEC} from '../traffic-spec.js';
import {trafficBody} from './traffic-body.js';
import {trafficWheel} from './traffic-mesh.js';

// Road users are read-only render instances. Time, attitude and wheel travel
// come from the simulation, including while scrubbing or reversing.
const visiblePose=v=>{
  if(!v?.position||!v.quaternion||!Object.hasOwn(TRAFFIC_SPEC,v.kind))return false;
  const {x,y,z,w}=v.quaternion,n=x*x+y*y+z*z+w*w;
  return Number.isFinite(n)&&n>1e-12&&Number.isFinite((v.steer??0)+(v.wheelAngle??0))&&
    (v.suspension==null||v.suspension.length===4&&v.suspension.every?.(Number.isFinite));
};
const budgets={
  balanced:{near:29,middle:96,closeCount:3,mediumCount:8},
  high:{near:47,middle:147,closeCount:5,mediumCount:11},
  ultra:{near:68,middle:189,closeCount:8,mediumCount:14}
};
const paints={
  sedan:[0x9aabbc,0xcedeeb,0xe5dbc9,0x665e70,0x417475,0x1e495e,0xb26645,0x7a3640],
  shuttle:[0xf4e5bc,0xf7f6ea,0xc9d8de,0xa6ced1]
};
function paintIndex(id) {
  const text=String(id);let hash=0;
  for(let i=0;i<text.length;i++)hash=(Math.imul(hash,31)+text.charCodeAt(i))>>>0;
  return hash;
}
function coachwork() {
  const material=new T.MeshStandardMaterial({name:'Harbor / traffic',vertexColors:true});
  material.customProgramCacheKey=()=>'Vesper vehicles';
  material.onBeforeCompile=shader=>{
    shader.vertexShader=`
      attribute vec4 trafficFinish;
      attribute vec3 vehiclePaint;
      attribute vec4 vehicleLights;
      varying vec3 coachMaterial;
      `+shader.vertexShader.replace('#include <color_vertex>',`
      #include <color_vertex>
      vColor.rgb*=mix(vec3(1.),vehiclePaint,trafficFinish.z);
      float circuit=trafficFinish.w,level=.0;
      if(circuit==1.)level=.11+vehicleLights.x*4.3;
      if(circuit==2.)level=.09+vehicleLights.x*.74+vehicleLights.y*4.01;
      if(circuit==3.||circuit==4.){
        float turn=circuit==3.?vehicleLights.z:vehicleLights.w;
        vColor.rgb*=.23+.77*turn;level=turn*5.2;
      }
      if(circuit==5.)level=.76+vehicleLights.x*1.75;
      if(circuit==6.)level=1.57;
      if(circuit==7.)level=.027+vehicleLights.y*4.01;
      coachMaterial=vec3(trafficFinish.xy,level);`);
    shader.fragmentShader='varying vec3 coachMaterial;\n'+shader.fragmentShader.replace('#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      roughnessFactor=coachMaterial.x;
      metalnessFactor=coachMaterial.y;
      totalEmissiveRadiance=diffuseColor.rgb*coachMaterial.z;`)
      .replace('#include <aomap_fragment>',`
      #include <aomap_fragment>
      #if NUM_SPOT_LIGHTS > 0
        // A neighbouring lamp can reflect straight back at the camera.
        // Compress only very bright direct light, before adding the car's
        // own turn and brake emissions so both remain legible at night.
        vec3 direct=reflectedLight.directDiffuse+reflectedLight.directSpecular;
        float glare=max(max(direct.r,direct.g),direct.b);
        float rolloff=1./(1.+.78*max(0.,glare-.47));
        reflectedLight.directDiffuse*=rolloff;
        reflectedLight.directSpecular*=rolloff;
      #endif
      `);
  };
  return material;
}

// A single translucent batch adds short-range light spill and contact shade
// only on a level supporting road. The rest of the scene keeps its light pool.
function footprint() {
  return new T.ShaderMaterial({
    name:'Harbor / traffic contact',transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-.3,
    vertexShader:`
      attribute vec4 vehicleLights;
      varying vec3 power;
      varying vec2 q;
      void main(){
        q=vec2(position.x*1.92,.48-position.y*2.06);
        power=vehicleLights.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(q.x,0.,q.y,1.);
      }`,
    fragmentShader:`
      varying vec3 power;
      varying vec2 q;
      void main(){
        vec2 v=abs(q);
        vec2 d=max(v-vec2(.64,.69),vec2(.0));
        float shade=.93*exp(-dot(d,d)*14.);
        float track=exp(-dot(v-vec2(.82,.62),v-vec2(.82,.62))*61.);
        shade+=.93*track*(1.-shade);
        float strip=exp(-pow((abs(v.x-.647))/.563,2.));
        float front=smoothstep(.81,1.17,q.y)*(1.-smoothstep(1.21,2.49,q.y))*strip*power.y;
        float rear=smoothstep(.87,1.0,-q.y)*(1.-smoothstep(1.,1.56,-q.y))*strip*power.z;
        vec3 glow=vec3(.46,.64,.74)*front+vec3(.84,.046,.012)*rear;
        float opacity=clamp(shade+front+rear,.0,1.);
        gl_FragColor=vec4(glow/max(.01,opacity),opacity*power.x);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

function batch(root,name,geometry,material,capacity,contact=false) {
  const mesh=new T.InstancedMesh(geometry,material,capacity);
  mesh.name='Harbor / '+name;mesh.count=0;mesh.visible=false;mesh.frustumCulled=!contact;
  mesh.receiveShadow=mesh.castShadow=!contact;
  if(contact){mesh.userData.skipContactAO=true;mesh.renderOrder=6;}
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  function channel(key,n) {
    const a=new T.InstancedBufferAttribute(new Float32Array(n*capacity),n);
    geometry.setAttribute(key,a);a.setUsage(T.DynamicDrawUsage);return a;
  }
  const opaque=!material.transparent;
  const paint=opaque?channel('vehiclePaint',3):null,lamp=opaque||contact?channel('vehicleLights',4):null;
  root.add(mesh);
  return {mesh,paint,lamp,triangles:geometry.index.count/3,dispose(){
    mesh.removeFromParent();mesh.dispose();geometry.dispose();
  }};
}

export function createTraffic(root,registerTree,roadHeight) {
  let states=null,simTime=0,capacity=0,disposed=false,changed=false;
  let material,glass,projector,contact;
  const stats={enabled:false,count:0,near:0,middle:0,far:0,batches:0,triangles:0};
  const groups=[],bodies={},windows={},wheels=[],ordered=[],saved=[];
  const group=new T.Group();group.name='Harbor / road users';
  const tint=new T.Color(),matrix=new T.Matrix4(),stance=new T.Quaternion(),turn=new T.Quaternion(),spin=new T.Quaternion();
  const local=new T.Matrix4(),world=new T.Matrix4(),rotation=new T.Quaternion(),ground=new T.Quaternion();
  const hub=new T.Vector3(),p=new T.Vector3(),extents=new T.Vector3();
  const xAxis=new T.Vector3(1,0,0),yAxis=new T.Vector3(0,1,0),otherSide=new T.Quaternion(0,1,0,0);
  function allocate(n) {
    if(!material){
      material=coachwork();projector=footprint();root.add(group);
      glass=new T.MeshStandardMaterial({name:'Harbor / service glass',color:0x293948,
        roughness:.131,metalness:.42,transparent:true,opacity:.624,depthWrite:false,side:T.DoubleSide});
      glass.forceSinglePass=true;
    }
    for(const g of groups)g.dispose();groups.length=0;
    capacity=Math.max(n,24);
    for(const kind of Object.keys(TRAFFIC_SPEC)){
      const forms=[0,1,2].map(i=>trafficBody(kind,i));
      bodies[kind]=forms.map((g,i)=>batch(group,kind+' L'+i,g.opaque,material,capacity));
      windows[kind]=batch(group,kind+' panes',forms[0].glass,glass,capacity);
      windows[kind].mesh.castShadow=false;
      windows[kind].mesh.userData.skipContactAO=true;
      groups.push(...bodies[kind],windows[kind]);
    }
    wheels[0]=batch(group,'sedan wheels',trafficWheel('sedan'),material,capacity*4);
    wheels[1]=batch(group,'shuttle wheels',trafficWheel('shuttle'),material,capacity*4);
    wheels[2]=batch(group,'distant wheels',trafficWheel(),material,capacity*4);
    contact=batch(group,'traffic pools',new T.PlaneGeometry(2,2),projector,capacity,true);
    groups.push(...wheels,contact);
    registerTree(group);
  }
  function bindProbe(texture,night) {
    // Share the player's filtered environment. The standard material path
    // reads Three's PMREM cache, never the bound render target itself.
    if(texture!==material.envMap){
      material.envMap=glass.envMap=texture;
      material.needsUpdate=glass.needsUpdate=true;
    }
    material.envMapIntensity=night?1.38:1.39;glass.envMapIntensity=night?1.72:1.61;
  }
  function releaseProbe(){if(material)bindProbe(null,false);}
  function setTraffic(next,timeS=0) {
    if(disposed||next!=null&&!Array.isArray(next))return false;
    if(!next?.length){
      if(stats.enabled){
        for(const g of groups){g.mesh.visible=false;g.mesh.count=0;}
        releaseProbe();group.visible=false;states=null;saved.length=ordered.length=0;changed=true;
        Object.assign(stats,{enabled:false,count:0,near:0,middle:0,far:0,batches:0,triangles:0});
      }
      return true;
    }
    if(next.length>capacity)allocate(next.length);
    changed||=next.length!==stats.count;
    stats.enabled=true;group.visible=true;states=next;simTime=Number.isFinite(timeS)?timeS:0;
    return true;
  }
  function draw(state,level,night,dusk) {
    const {kind,position,quaternion,id}=state;
    const {length,width,wheelbase,track,radius}=TRAFFIC_SPEC[kind];
    p.copy(position);stance.copy(quaternion).normalize();
    matrix.makeRotationFromQuaternion(stance).setPosition(p);
    const body=bodies[kind][level],index=body.mesh.count++;
    body.mesh.setMatrixAt(index,matrix);
    if(level===0){
      const panes=windows[kind].mesh;
      panes.setMatrixAt(panes.count++,matrix);
    }
    const palette=paints[kind];
    tint.setHex(palette[paintIndex(id)%palette.length]);
    body.paint.setXYZ(index,tint.r,tint.g,tint.b);
    const on=state.lights==null?!!(night||dusk):state.lights===true||state.lights==='low-beam';
    const brake=T.MathUtils.clamp(state.brake||0,0,1);
    const blink=Math.floor(simTime*2.5)%2===0,signal=state.signal;
    const left=blink&&(signal==='left'||signal==='hazard'),right=blink&&(signal==='right'||signal==='hazard');
    body.lamp.setXYZW(index,+on,brake,+left,+right);
    const rim=wheels[level>0?2:kind==='sedan'?0:1],tyreWidth=kind==='sedan'?.112:.128;
    extents.set(tyreWidth,radius,radius);
    spin.setFromAxisAngle(xAxis,state.wheelAngle||0);
    turn.setFromAxisAngle(yAxis,state.steer||0);
    let wheel=0;
    for(const axle of [1,-1])for(const s of [-1,1]){
      const lift=state.suspension?.[wheel++]??0;
      hub.set(s*track*.5,radius+lift,axle*wheelbase*.5);
      rotation.copy(spin);
      if(axle>0)rotation.premultiply(turn);
      if(s<0)rotation.multiply(otherSide);
      local.compose(hub,rotation,extents);
      rim.mesh.setMatrixAt(rim.mesh.count++,world.multiplyMatrices(matrix,local));
    }
    if(level===2||state.suspension?.every(x=>x<=-.1049))return;
    const upright=1-2*(stance.x*stance.x+stance.z*stance.z);
    if(upright<.992)return;
    const y=p.y>.25?roadHeight({x:p.x,y:p.y+.45,z:p.z}):0;
    const support=Math.abs(p.y-y);
    if(!(support<.109))return;
    const opacity=(1-T.MathUtils.smoothstep(support,.017,.109))*T.MathUtils.smoothstep(upright,.992,.999);
    ground.set(0,stance.y,0,stance.w).normalize();p.y=y+.022;
    extents.set(width*.5,1,length*.5);
    const stamp=contact.mesh.count++;
    contact.mesh.setMatrixAt(stamp,local.compose(p,ground,extents));
    const dark=night?1:dusk?.35:.073;
    contact.lamp.setXYZW(stamp,opacity,+on*.204*dark,(+on*.057+brake*.22)*dark,0);
  }
  function update(camera,quality,night,dusk,environment=null){
    let moved=changed;changed=false;
    if(!states)return moved;
    bindProbe(environment,night);
    const budget=budgets[quality]??budgets.balanced,eye=camera.position;
    let n=0;
    for(const v of states){
      if(!visiblePose(v))continue;
      const distance=eye.distanceToSquared(v.position);
      if(!Number.isFinite(distance))continue;
      const slot=ordered[n]??={};
      const last=saved[n]??={p:new T.Vector3(),q:new T.Quaternion(),level:2};
      if(last.id!==v.id){last.id=v.id;last.level=2;moved=true;}
      if(distance<96*96&&(last.p.distanceToSquared(v.position)>.0001||
        1-Math.abs(last.q.dot(stance.copy(v.quaternion)))>.000001))moved=true;
      last.p.copy(v.position);last.q.copy(v.quaternion);
      slot.item=v;slot.last=last;slot.distance=distance;n++;
    }
    ordered.length=n;ordered.sort((a,b)=>a.distance-b.distance);
    stats.count=n;stats.near=stats.middle=stats.far=stats.triangles=stats.batches=0;
    for(const g of groups)g.mesh.count=0;
    for(const {item,distance,last} of ordered){
      // A small exit margin keeps a stopped vehicle from changing its
      // silhouette on every suspension movement near an LOD boundary.
      const near=budget.near+(last.level===0?3:0),middle=budget.middle+(last.level<2?8:0);
      let level=2;
      if(distance<near**2&&stats.near<budget.closeCount){level=0;stats.near++;}
      else if(distance<middle**2&&stats.near+stats.middle<budget.mediumCount){level=1;stats.middle++;}
      else stats.far++;
      if(level!==last.level&&distance<96*96)moved=true;
      last.level=level;draw(item,level,night,dusk);
    }
    for(const {mesh,paint,lamp,triangles} of groups){
      mesh.visible=mesh.count>0;
      if(!mesh.visible)continue;
      stats.batches++;stats.triangles+=triangles*mesh.count;
      if(mesh.frustumCulled)mesh.computeBoundingSphere();
      mesh.instanceMatrix.needsUpdate=true;
      if(paint)paint.needsUpdate=true;
      if(lamp)lamp.needsUpdate=true;
    }
    return moved;
  }
  function dispose(){
    if(disposed)return;
    setTraffic(null);disposed=true;
    for(const g of groups)g.dispose();
    material?.dispose();glass?.dispose();projector?.dispose();group.removeFromParent();
    groups.length=wheels.length=0;
    for(const k of Object.keys(bodies)){delete bodies[k];delete windows[k];}
    material=glass=projector=contact=null;
  }
  return {setTraffic,stats,update,releaseProbe,dispose};
}
