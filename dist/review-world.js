// Instrument view. All paths and mechanisms are read from the tape. The
// translucent environment shows the solver's boxes in the same world frame.
import {createReviewCity} from './review-city.js';
import * as T from './vendor/three.module.js';
import {OrbitControls} from './vendor/addons/controls/OrbitControls.js';
import {createRoadster} from './vehicle.js';
import {attachWorkLight} from './frame-studio-light.js';
import {HUES,WHEELS,vehicleFrame,traceBounds} from './review-tape.js';
import {stripLights} from './jump-lights.js';
import {JUMP_CONDITIONS} from './jump-course.js';
import {TRAFFIC_SPEC} from './traffic-spec.js';

function grid(){
  const base=new T.PlaneGeometry(1600,1600);
  base.rotateX(-Math.PI/2);
  const material=new T.ShaderMaterial({
    uniforms:{elevation:{value:false}},
    vertexShader:`varying vec3 wp;
      void main(){wp=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec3 wp;
      uniform bool elevation;
      float stripes(vec2 uv){
        vec2 w=fwidth(uv)+0.000001;
        vec2 s=abs(fract(uv-0.5)-0.5)/w;
        vec2 a=(1.-smoothstep(vec2(.08),vec2(.96),s))*(1.-smoothstep(vec2(.12),vec2(.7),w));
        return max(a.x,a.y);
      }
      void main(){
        float l=stripes(wp.xz)*.5+stripes(wp.xz*.2)*.6+stripes(wp.xz*.04)*.7;
        vec3 color=vec3(.012,.023,.039)+vec3(.021,.050,.074)*l;
        if(elevation){
          float aa=max(.00001,fwidth(wp.x));
          color*=mix(.50,1.,smoothstep(-aa,aa,wp.x));
          color+=vec3(.16,.26,.38)*(1.-smoothstep(.24,1.45,abs(wp.x/aa)));
        }else{
          color=mix(color,vec3(.006,.012,.022),smoothstep(20.,175.,length(cameraPosition-wp)));
        }
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(base,material);mesh.position.y=-.005;
  const shadow=new T.Mesh(base,new T.ShadowMaterial({color:0,opacity:.56,depthWrite:false}));
  shadow.receiveShadow=true;
  const elevation=new T.Mesh(base,material.clone());
  elevation.position.x=680;elevation.rotation.z=Math.PI/2;
  elevation.material.uniforms.elevation.value=true;elevation.visible=false;
  return [mesh,shadow,elevation];
}
function wireCity(tape){
  const {boxes}=tape;
  const cube=new T.BoxGeometry(),edges=new T.EdgesGeometry(cube);
  const shape=edges.attributes.position;
  const points=new Float32Array(boxes.length*shape.count*3);
  const p=new T.Vector3(),matrix=new T.Matrix4();
  let j=0;
  for(const [x,y,z,w,h,d,qx,qy,qz,qw] of boxes){
    matrix.compose(new T.Vector3(x,y,z),new T.Quaternion(qx,qy,qz,qw),new T.Vector3(w,h,d));
    for(let k=0;k<shape.count;k++){
      p.fromBufferAttribute(shape,k).applyMatrix4(matrix);
      points[j++]=p.x;points[j++]=p.y;points[j++]=p.z;
    }
  }
  edges.dispose();cube.dispose();
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(points,3));
  const lines=new T.LineSegments(geo,new T.LineBasicMaterial({color:0x6797bc,transparent:true,depthWrite:false,opacity:.33,toneMapped:false}));
  lines.frustumCulled=false;
  return lines;
}
function track(tape,color){
  const {c,steps,breaks}=tape;
  const positions=new Float32Array(steps*6);
  for(let i=1;i<=steps;i++){
    const from=breaks[i]?i:i-1;
    positions.set([c.x[from],c.y[from],c.z[from],c.x[i],c.y[i],c.z[i]],(i-1)*6);
  }
  const make=opacity=>{
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(positions,3));
    const line=new T.LineSegments(geo,new T.LineBasicMaterial({color,opacity,transparent:true,
      depthWrite:false,toneMapped:false,fog:false}));
    line.renderOrder=2;return line;
  };
  const ahead=make(.34),behind=make(1);
  return {ahead,behind,update(k){behind.geometry.setDrawRange(0,2*k);}};
}
function partnerSkin(){
  return new T.ShaderMaterial({
    vertexShader:`varying vec3 normalV,positionV;
    void main(){
      vec4 mv=modelViewMatrix*vec4(position,1.);
      positionV=mv.xyz;
      normalV=normalMatrix*normal;
      gl_Position=projectionMatrix*mv;
    }`,
    fragmentShader:`varying vec3 normalV,positionV;
    void main(){
      vec3 n=normalize(normalV);
      float edge=pow(1.-abs(dot(n,normalize(positionV))),2.);
      float light=.35+.65*max(0.,dot(n,normalize(vec3(-.4,.8,.53))));
      float scan=smoothstep(.72,.99,fract(gl_FragCoord.y/5.));
      vec3 c=vec3(.045,.57,.57)*light+vec3(.16,.50,.52)*edge+scan*.035;
      gl_FragColor=vec4(c,.65+.32*edge);
      #include <colorspace_fragment>
    }`,
    transparent:true,depthWrite:true,polygonOffset:true,polygonOffsetUnits:1,polygonOffsetFactor:1
  });
}
function bodyFor(scene,partner){
  const car=createRoadster({quality:partner?'balanced':'high'});
  const skin=partner?partnerSkin():null;
  if(partner){
    car.group.traverse(o=>{if(o.isMesh){o.material=skin;o.castShadow=false;o.renderOrder=1;}});
  }else car.setColor('#ef582b');
  scene.add(car.group);
  return {car,update(frame){
    car.group.visible=!!frame;
    if(!frame)return;
    const g=car.group;
    g.position.copy(frame.position);g.quaternion.copy(frame.quaternion).normalize();
    car.update(frame,0);
  },dispose(){scene.remove(car.group);skin?.dispose();car.dispose();}};
}
function arrowsFor(scene){
  const arrow=(i)=>{
    const a=new T.ArrowHelper(new T.Vector3(0,1,0),new T.Vector3(),1,i<4?0xffd265:0x8cc7ff,.2,.105);
    for(const o of [a.cone,a.line]){
      o.material.toneMapped=false;o.material.transparent=true;
      o.material.depthTest=false;o.material.depthWrite=false;o.renderOrder=10;
    }
    a.visible=false;scene.add(a);return a;
  };
  const arrows=Array.from({length:14},(_,i)=>arrow(i));
  const pos=new T.Vector3(),dir=new T.Vector3(),q=new T.Quaternion();
  function show(i,n){
    const a=arrows[i];
    if(!(n>20)||dir.lengthSq()<.25)return;
    a.visible=true;a.position.copy(pos);a.setDirection(dir.normalize());
    const length=n/10000;
    a.setLength(length,Math.min(.19,length*.35),Math.min(.105,length*.20));
  }
  return {update(tape,k,frame){
    for(const a of arrows)a.visible=false;
    if(!frame)return;
    q.copy(frame.quaternion).normalize();
    for(let i=0;i<4;i++){
      const offset=24*k+6*i;
      pos.fromArray(tape.normals,offset);dir.fromArray(tape.normals,offset+3);
      show(i,tape.c[WHEELS[i]+'N'][k]*1000);
    }
    for(const [j,n] of frame.nozzles.entries()){
      pos.copy(n.position).applyQuaternion(q).add(frame.position);
      dir.copy(n.direction).applyQuaternion(q);show(4+j,n.force);
    }
  },dispose(){arrows.forEach(a=>{scene.remove(a);a.dispose();});}};
}

function serviceFleet(scene){
  const cube=new T.BoxGeometry(),edges=new T.EdgesGeometry(cube);cube.dispose();
  const material=new T.LineBasicMaterial({color:0xe9d6bb,transparent:true,opacity:.85,toneMapped:false});
  const vehicles=[];
  const center=new T.Vector3();
  return {update(tape,k){
    const {traffic}=tape;
    for(const o of vehicles)o.visible=false;
    if(k===null||!traffic||!tape.c.hasTraffic[k])return;
    const {models,track}=traffic;
    for(let i=0;i<models.length;i++){
      if(!vehicles[i]){vehicles[i]=new T.LineSegments(edges,material);scene.add(vehicles[i]);}
      const o=vehicles[i],j=7*(k*models.length+i);
      const {width,height,length}=TRAFFIC_SPEC[models[i]];
      o.visible=true;o.quaternion.fromArray(track,j+3).normalize();
      o.scale.set(width,height,length);
      o.position.fromArray(track,j).add(center.set(0,height/2,0).applyQuaternion(o.quaternion));
    }
  },dispose(){vehicles.forEach(o=>scene.remove(o));edges.dispose();material.dispose();}};
}
function remove(scene,objects){
  const geometry=new Set(),materials=new Set();
  for(const o of objects){
    scene.remove(o);geometry.add(o.geometry);materials.add(o.material);
  }
  geometry.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
}

export function createReviewWorld(canvas,{redraw,onLost}){
  const context=canvas.getContext('webgl2',{alpha:false,antialias:true});
  if(!context)throw Error('WebGL 2 unavailable');
  const renderer=new T.WebGLRenderer({canvas,context,antialias:true});
  renderer.setPixelRatio(Math.min(1.7,devicePixelRatio||1));
  const scene=new T.Scene();
  scene.background=new T.Color(0x0f1928);scene.fog=new T.FogExp2(0x0f1928,.019);
  const floor=grid();scene.add(...floor);
  const light=attachWorkLight(renderer,scene);
  const perspective=new T.PerspectiveCamera(38,1,.08,3000),follow=new T.PerspectiveCamera(),partnerRotation=new T.Quaternion();
  const orthographic=new T.OrthographicCamera(-10,10,10,-10,.05,2600);
  const controls=new OrbitControls(perspective,canvas);
  controls.enablePan=false;controls.enableDamping=false;controls.minDistance=4.2;
  controls.maxDistance=820;controls.maxPolarAngle=Math.PI*.496;controls.screenSpacePanning=false;
  const bodies=[bodyFor(scene,false)],arrows=arrowsFor(scene),fleet=serviceFleet(scene);
  const target=new T.Vector3(),cameraAt=new T.Vector3(),oldTarget=new T.Vector3(),size=new T.Vector2();
  let view='orbit',mode='both',tracks=[],city=null,world=null,tapes=[],bounds,dirty=false,closed=false;
  const request=()=>{if(!dirty&&!closed)redraw();};
  controls.addEventListener('change',request);
  canvas.addEventListener('webglcontextlost',onLost);
  let harbor=null,removeStrip=null;
  function leaveStreet(){harbor?.dispose();harbor=null;}
  function clear(){
    removeStrip?.();removeStrip=null;
    if(city){remove(scene,[city]);city=null;world=null;}
    remove(scene,tracks.flatMap(t=>[t.ahead,t.behind]));tracks=[];
  }
  function load(next){
    clear();tapes=next;
    if(tapes.length&&tapes.every(t=>t.strip)){
      const same=tapes.every(t=>t.strip===tapes[0].strip);
      removeStrip=stripLights(scene,same?JUMP_CONDITIONS[tapes[0].strip]:null);
    }
    bounds=traceBounds(tapes);
    if(tapes.length>1&&bodies.length<2)bodies.push(bodyFor(scene,true));
    tracks=tapes.map((t,i)=>{
      const trail=track(t,HUES[i]);
      scene.add(trail.ahead,trail.behind);return trail;
    });
    reset();
  }
  function reset(){
    harbor?.reset();view='orbit';mode='both';
    controls.enabled=true;controls.target.set(0,0,0);
    perspective.position.set(-7.2,3.7,7.3);perspective.lookAt(controls.target);
    controls.update();
  }
  function render(steps,options){
    if(closed||!tapes.length)return;
    dirty=true;
    try{
      const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
      renderer.getSize(size);
      if(size.x!==w||size.y!==h)renderer.setSize(w,h,false);
      const aspect=w/h;
      view=options.view;mode=options.focus;
      const street=view==='city';
      const frames=tapes.map((t,i)=>vehicleFrame(t,steps[i]));
      const index=mode==='B'&&tapes.length>1||mode==='both'&&!frames[0]&&frames[1]?1:0;
      const frame=frames[index],tape=tapes[index],k=steps[index],other=frames[1-index];
      const both=mode==='both'&&other;
      target.copy(frame?.position??{x:bounds.center[0],y:bounds.center[1],z:bounds.center[2]});
      let separation=0;
      if(both)separation=target.distanceTo(other.position);
      if(street&&!frame){
        canvas.style.visibility='hidden';return null;
      }
      canvas.style.visibility='';
      if(!street&&world!==tape.world){
        if(city)remove(scene,[city]);
        world=tape.world;city=wireCity(tape);scene.add(city);
      }
      if(city)city.visible=options.boxes;
      fleet.update(tape,!street&&options.boxes?k:null);
      // The selected vehicle is solid. A second vehicle is cyan and
      // translucent. Hide it only when the two transforms coincide.
      bodies[0].car.setColor(index===0?'#ef582b':'#29c8c0');
      bodies[0].update(frame);
      if(bodies[1]){
        const same=both&&separation<.009&&Math.abs(
          bodies[0].car.group.quaternion.dot(partnerRotation.copy(other.quaternion).normalize()))>.999995;
        bodies[1].update(both&&!same?other:null);
      }
      if(!street&&both)target.lerp(other.position,.5);
      if(street){
        harbor??=createReviewCity(renderer,redraw);
        controls.enabled=options.rig==='orbit';
        oldTarget.copy(controls.target);controls.target.copy(target);
        perspective.position.sub(oldTarget).add(target);perspective.aspect=aspect;
        controls.update();
        const point=harbor.draw(tape,k,frame,options,perspective,bodies[1]?.car.group);
        return {...point,index,tick:k};
      }
      tracks.forEach((trail,i)=>{
        trail.ahead.visible=trail.behind.visible=options.tracks&&(mode==='both'||i===index);
        trail.update(steps[i]??0);
      });
      arrows.update(tape,k,options.forces?frame:null);
      light.aim(bodies[0].car.group.position);
      const span=Math.max(7,7+separation);
      controls.enabled=view==='orbit';
      let camera;
      if(controls.enabled){
        perspective.aspect=aspect;
        // Translate the orbit rig with the reference. On paired traces the
        // adjustable baseline distance remains independent of separation.
        oldTarget.copy(controls.target);
        perspective.position.sub(oldTarget);
        const needed=span*.65/Math.min(1,aspect)/Math.tan(perspective.fov*Math.PI/360);
        const base=perspective.position.length();
        cameraAt.copy(perspective.position).setLength(Math.max(base,needed*(both ? .86 : .47)));
        perspective.position.add(target);controls.target.copy(target);controls.update();
        // The render camera accounts for the other car without permanently
        // zooming out the manual orbit.
        camera=follow.copy(perspective);
        camera.position.copy(target).add(cameraAt);camera.lookAt(target);
      }else{
        camera=orthographic;
        const side=view==='side',all=view==='overview';
        const half=all?Math.max(bounds.size[0]/aspect,bounds.size[2])*.64:span/Math.min(1,aspect)*.83;
        if(all)target.fromArray(bounds.center);
        Object.assign(camera,{left:-half*aspect,right:half*aspect,top:half,bottom:-half});
        if(side){
          camera.up.set(0,1,0);camera.position.copy(target);camera.position.x-=Math.max(16,span*1.4);
        }else{
          camera.up.set(0,0,1);camera.position.copy(target);camera.position.y+=Math.max(42,half*2+10,all?bounds.max[1]-target.y+12:14);
        }
        camera.lookAt(target);
      }
      floor[2].visible=view==='side';
      floor[0].visible=floor[1].visible=view!=='side';
      scene.fog.density=controls.enabled?Math.min(.023,.16/span):Math.min(.012,.23/(camera.top+1));
      camera.updateProjectionMatrix();
      renderer.render(scene,camera);
    }finally{dirty=false;}
  }
  function dispose(){
    if(closed)return;closed=true;
    controls.removeEventListener('change',request);
    canvas.removeEventListener('webglcontextlost',onLost);
    leaveStreet();clear();arrows.dispose();fleet.dispose();light.dispose();
    bodies.forEach(b=>b.dispose());remove(scene,floor);controls.dispose();renderer.dispose();
    renderer.forceContextLoss();tapes=[];
  }
  return{render,load,reset,leaveStreet,dispose};
}
