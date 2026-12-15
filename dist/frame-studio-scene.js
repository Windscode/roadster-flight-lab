import * as T from './vendor/three.module.js';
import {OrbitControls} from './vendor/addons/controls/OrbitControls.js';
import {attachWorkLight} from './frame-studio-light.js';
import {createFrameModel} from './frame-model.js';
import {AIRFRAME_LIMITS} from './airframe-lab.js';
import {createDiagram} from './frame-diagram.js';

const V=(...args)=>new T.Vector3(...args);
const axes={x:V(1,0,0),y:V(0,1,0),z:V(0,0,1)};
const vectors={
  orbit:V(5.5,4.2,6.7).normalize(),top:V(0,1,0),side:V(1,0,0),rear:V(0,0,-1)
};
const planes={top:'y',side:'x',rear:'z'};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const svgNS='http://www.w3.org/2000/svg';
const makeSvg=(name,parent,attrs={})=>{
  const el=document.createElementNS(svgNS,name);
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
  parent.append(el);return el;
};

// This grid is a scale reference. It fades on both sides of the zero
// plane. There is no rendered or simulated ground in the free-flight rig.
function grid(){
  const g=new T.PlaneGeometry(600,600);
  g.rotateX(-Math.PI/2);
  const material=new T.ShaderMaterial({
    transparent:true,side:T.DoubleSide,depthWrite:false,
    uniforms:{origin:{value:V()}},
    vertexShader:`
      varying vec3 p;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec3 p;
      uniform vec3 origin;
      float lattice(vec2 q){
        vec2 unit=max(fwidth(q),vec2(.0001));
        vec2 dist=abs(fract(q-.5)-.5)/unit;
        return (1.-smoothstep(.17,1.,min(dist.x,dist.y)))*(1.-smoothstep(.17,.75,max(unit.x,unit.y)));
      }
      void main(){
        vec2 w=p.xz;
        float nearGrid=lattice(w*2.);
        float farGrid=lattice(w*.5);
        float a=(nearGrid*.085+farGrid*.16);
        vec2 crossHair=abs(w)/max(fwidth(w),vec2(.00001));
        a+=.21*(1.-smoothstep(.5,1.5,min(crossHair.x,crossHair.y)));
        a*=1.-smoothstep(1.6,12.,length(w-origin.xz));
        a*=1.-smoothstep(.5,9.,abs(p.y-origin.y));
        gl_FragColor=vec4(.21,.43,.60,a);
      }`
  });
  const mesh=new T.Mesh(g,material);mesh.position.y=-1.25;
  return mesh;
}

function trace(color){
  const geometry=new T.BufferGeometry();
  const attribute=new T.BufferAttribute(new Float32Array(620*3),3);
  attribute.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',attribute);
  const line=new T.Line(geometry,new T.LineBasicMaterial({color,transparent:true,opacity:.79,depthWrite:false}));
  line.frustumCulled=false;line.visible=false;
  let points,count=0;
  return {line,show(rows){
    line.visible=!!rows&&rows.length>1;
    if(!line.visible){points=null;return;}
    if(rows===points&&rows.length===count)return;
    const start=rows===points?count:0;
    points=rows;count=rows.length;
    for(let k=start;k<count;k++){
      const p=rows[k].position;
      attribute.setXYZ(k,p.x,p.y,p.z);
    }
    attribute.needsUpdate=true;
    geometry.setDrawRange(0,count);
  }};
}

function manipulator(svg){
  const group=makeSvg('g',svg,{'class':'move-handles'});
  const list=Object.keys(axes).map(axis=>{
    const g=makeSvg('g',group,{'data-axis':axis});
    const line=makeSvg('line',g,{'stroke-width':2});
    const tip=makeSvg('g',g);
    makeSvg('circle',tip,{r:11});
    const label=makeSvg('text',tip,{x:0,y:4,'text-anchor':'middle'});
    label.textContent=axis.toUpperCase();
    makeSvg('circle',tip,{r:18,'class':'handle-hit'});
    return {axis,g,line,tip,label};
  });
  const aim=new Map();
  return {aim,update(anchor,unit,project,width,height){
    group.style.display=anchor?'':'none';aim.clear();
    if(!anchor)return;
    const a=project(anchor);
    if(!a){group.style.display='none';return;}
    const reserved=[];
    for(const {axis,g,line,tip,label} of list){
      const b=project(anchor.clone().addScaledVector(axes[axis],unit));
      const dx=b?b.x-a.x:0,dy=b?b.y-a.y:0;
      const length=Math.hypot(dx,dy);
      g.style.display=length<24?'none':'';
      if(length<24)continue;
      // Prefer the positive half-axis. Near a screen edge, use the
      // corresponding negative ray while preserving the world-space sign.
      const sizes=[clamp(length,52,90),57,39];
      const options=[1,-1].flatMap(sign=>sizes.map(size=>({
        x:a.x+sign*size*dx/length,y:a.y+sign*size*dy/length,sign
      })));
      const inBounds=p=>p.x>=19&&p.x<=width-19&&p.y>=58&&p.y<=height-57;
      const fits=p=>inBounds(p)&&!reserved.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<35);
      const option=options.find(fits)??options.find(inBounds)??options.find(p=>
        p.x>=16&&p.x<=width-16&&p.y>=16&&p.y<=height-16);
      if(!option){g.style.display='none';continue;}
      const {x,y,sign}=option;
      reserved.push(option);
      label.textContent=(sign<0?'−':'')+axis.toUpperCase();
      line.setAttribute('x1',a.x);line.setAttribute('y1',a.y);
      line.setAttribute('x2',x);line.setAttribute('y2',y);
      aim.set(axis,{dx:dx/unit,dy:dy/unit});
      tip.setAttribute('transform','translate('+x+' '+y+')');
    }
  }};
}

export function createViewport(stage,events){
  const canvas=stage.querySelector('canvas');
  const attributes={antialias:true,alpha:true,powerPreference:'high-performance'};
  const context=canvas.getContext('webgl2',attributes);
  const renderer=context?new T.WebGLRenderer({canvas,context,...attributes}):null;
  renderer?.setClearColor(0,0);
  const scene=new T.Scene(),lighting=renderer?attachWorkLight(renderer,scene):null;
  const layer=stage.querySelector('#mass-view'),diagram=createDiagram(layer);
  let mass=!renderer,currentPath=null,comparisonPath=null,comparisonPoint=null;
  layer.hidden=!mass;
  diagram.group.visible=false;
  const perspective=new T.PerspectiveCamera(34,1,.04,400);
  const orthogonal=new T.OrthographicCamera(-1,1,1,-1,.01,300);
  const controls=new OrbitControls(perspective,canvas);
  controls.enablePan=false;controls.enableDamping=true;controls.dampingFactor=.13;
  controls.minDistance=1.6;controls.maxDistance=80;
  const modelRoot=new T.Group(),reference=grid(),guideRoot=new T.Group();
  const lineA=trace(0x7de5ee),lineB=trace(0xff8545);
  const cursorA=new T.Mesh(new T.SphereGeometry(.08,16,10),new T.MeshBasicMaterial({color:0x73e5eb}));
  cursorA.visible=false;
  modelRoot.add(guideRoot,diagram.group);
  scene.add(modelRoot,reference,lineA.line,lineB.line,cursorA);
  const cursor=stage.querySelector('[data-center]'),overlay=stage.querySelector('svg[data-handles]');
  const handles=manipulator(overlay),probe=stage.querySelector('[data-probe]');
  const ray=new T.Raycaster(),ndc=new T.Vector2();
  const arrows=new Map(),center=V(),base=V(),last=V();
  let camera=perspective,view='orbit',dirty=true,model=null,design=null;
  let showAxes=false,showCenter=true,editing=true,selected=null,session=null;
  let moving=null,snap=.05,width=1,height=1,halfSpan=2.9,follow=true;
  let partHint=null;
  function invalidate(){dirty=true;}
  controls.addEventListener('change',invalidate);
  function focusDistance(){
    const aspect=width/height;
    return Math.max(halfSpan,halfSpan/Math.min(1.1,aspect))/(Math.tan(perspective.fov*Math.PI/360));
  }
  function scaleOrtho(){
    const aspect=width/height;
    const h=halfSpan/Math.min(1,aspect);
    Object.assign(orthogonal,{left:-h*aspect,right:h*aspect,top:h,bottom:-h});
    orthogonal.updateProjectionMatrix();
  }
  function resize(){
    const lastFit=focusDistance();
    const rect=stage.getBoundingClientRect();
    width=Math.max(1,Math.round(rect.width));height=Math.max(1,Math.round(rect.height));
    const density=Math.min(window.devicePixelRatio||1,1.75);
    renderer?.setPixelRatio(density);
    renderer?.setSize(width,height,false);
    diagram.resize(width,height,density);
    perspective.aspect=width/height;perspective.updateProjectionMatrix();scaleOrtho();
    // Keep the user's orbit and relative zoom when rotating a phone or
    // switching between the build dock and the larger timeline.
    const distance=perspective.position.distanceTo(controls.target);
    if(view==='orbit'&&distance<1)home();
    else if(view==='orbit'&&lastFit>0){
      const offset=perspective.position.clone().sub(controls.target).multiplyScalar(focusDistance()/lastFit);
      perspective.position.copy(controls.target).add(offset);
    }
    invalidate();
  }
  function home(name='orbit'){
    view=name;
    const p=follow?modelRoot.position:base;
    controls.enabled=false;controls.enableDamping=false;controls.update();
    controls.enableDamping=true;
    if(view==='orbit'){
      camera=perspective;
      controls.target.copy(p);
      camera.position.copy(p).addScaledVector(vectors.orbit,focusDistance());
      camera.up.set(0,1,0);camera.lookAt(p);controls.enabled=true;controls.update();
    }else{
      camera=orthogonal;
      camera.zoom=1;scaleOrtho();
      camera.up.set(0,view==='top'?0:1,view==='top'?1:0);
      camera.position.copy(p).addScaledVector(vectors[view],90);
      camera.lookAt(p);
    }
    last.copy(p);invalidate();
  }
  function frameCraft(){
    halfSpan=2.23;
    if(design)for(const c of [...design.nozzles,...design.payloads]){
      const {x,y,z}=c.position;
      halfSpan=Math.max(halfSpan,Math.hypot(x,z)+.5,Math.abs(y)+.9);
    }
    home(view);
  }
  function positionRay(e){
    const r=canvas.getBoundingClientRect();
    ndc.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);
    ray.setFromCamera(ndc,camera);
  }
  function pick(e){
    if(!design)return null;
    positionRay(e);
    const [hit]=ray.intersectObject(mass?diagram.group:model.group,true).filter(h=>h.object.visible&&h.object.userData.partId);
    return hit?.object.userData.partId??null;
  }
  function project(world){
    const point=world.clone().project(camera);
    if(Math.abs(point.z)>1)return null;
    return {x:width*(point.x+1)/2,y:height*(1-point.y)/2};
  }
  function partLocation(id){
    const part=(mass?diagram:model).parts.get(id);
    return part?part.getWorldPosition(V()):null;
  }
  // A drag captures one immutable reference point. Reconfiguring geometry
  // during the drag never changes the origin used for the next sample.
  function press(e){
    if(!design||moving||e.button!==0)return;
    const axis=e.target.closest('[data-axis]')?.getAttribute('data-axis');
    if(!axis&&e.target!==canvas)return;
    const id=axis?selected:pick(e);
    if(!id)return;
    const movable=editing&&id!=='core'&&(!!axis||selected===id||view!=='orbit');
    if(!movable){partHint={id,x:e.clientX,y:e.clientY};return;}
    const origin=partLocation(id);
    if(!origin)return;
    const normal=axes[planes[view]??'y'];
    const plane=new T.Plane().setFromNormalAndCoplanarPoint(normal,origin);
    positionRay(e);
    const grab=ray.ray.intersectPlane(plane,V());
    if(!axis&&(!grab||Math.abs(ray.ray.direction.dot(normal))<.12))return;
    e.preventDefault();e.stopImmediatePropagation();
    mouseFinish();
    moving={axis,id,origin,grab,plane,pointer:e.pointerId,x:e.clientX,y:e.clientY,aim:handles.aim.get(axis),changed:false};
    controls.enabled=false;stage.setPointerCapture(e.pointerId);
    stage.dataset.dragging='true';events.pick(id);events.begin();
  }
  function move(e){
    if(!moving||moving.pointer!==e.pointerId)return;
    const {origin,axis,aim,id}=moving,dx=e.clientX-moving.x,dy=e.clientY-moving.y;
    if(!moving.changed&&Math.hypot(dx,dy)<3)return;
    const next=origin.clone();
    if(axis){
      next[axis]+=(dx*aim.dx+dy*aim.dy)/(aim.dx**2+aim.dy**2);
    }else{
      positionRay(e);
      const hit=ray.ray.intersectPlane(moving.plane,V());
      if(!hit)return;
      next.add(hit.sub(moving.grab));
    }
    for(const k of ['x','y','z']){
      const range=AIRFRAME_LIMITS.extent[k];
      if(Math.abs(next[k]-origin[k])<1e-9){next[k]=origin[k];continue;}
      const increment=e.altKey?.005:snap;
      next[k]=clamp(Number((Math.round(next[k]/increment)*increment).toFixed(4)),-range,range);
    }
    moving.changed=true;
    events.move(id,{x:next.x,y:next.y,z:next.z});
  }
  function mouseFinish(){
    if(!moving)return;
    if(stage.hasPointerCapture(moving.pointer))stage.releasePointerCapture(moving.pointer);
    stage.dataset.dragging='false';moving=null;controls.enabled=view==='orbit';
  }
  function lift(e){
    if(moving&&moving.pointer===e.pointerId){
      mouseFinish();events.end(e.type!=='pointerup');
    }else if(partHint&&e.type==='pointerup'&&Math.hypot(e.clientX-partHint.x,e.clientY-partHint.y)<4){
      events.pick(partHint.id);
    }
    partHint=null;
  }
  function zoom(e){
    if(view==='orbit'||moving||e.target!==canvas)return;
    e.preventDefault();
    camera.zoom=clamp(camera.zoom*Math.exp(-.001*e.deltaY),.42,5);
    camera.updateProjectionMatrix();invalidate();
  }
  stage.addEventListener('pointerdown',press,true);
  stage.addEventListener('pointermove',move,true);
  stage.addEventListener('pointerup',lift,true);
  stage.addEventListener('pointercancel',lift,true);
  stage.addEventListener('lostpointercapture',lift);
  stage.addEventListener('wheel',zoom,{passive:false});
  const observer=new ResizeObserver(resize);observer.observe(stage);
  resize();home();
  function vectorsForDesign(){
    for(const arrow of arrows.values()){guideRoot.remove(arrow);arrow.dispose();}
    arrows.clear();
    for(const n of design.nozzles){
      const axis=V().copy(n.direction);
      const arrow=new T.ArrowHelper(axis,V().copy(n.position).addScaledVector(axis,.14),.54,
        n.kind==='lift'?0x61f1dc:0x8dc5ff,.108,.066);
      guideRoot.add(arrow);arrows.set(n.id,arrow);
    }
  }
  function guides(){
    for(const [id,a] of arrows){
      const jet=session?.nozzles.find(n=>n.id===id);
      a.visible=showAxes||editing&&selected===id;
      a.setColor(jet?.health===0?0xed5f51:design.nozzles.find(n=>n.id===id).kind==='lift'?0x61f1dc:0x8dc5ff);
      if(jet)a.setLength(.22+.64*Math.min(1,jet.forceN/Math.max(1,jet.maxN)),.09,.055);
      else a.setLength(.54,.108,.066);
    }
    invalidate();
  }
  function assemble(next,{fit=false}={}){
    if(mass)diagram.build(next);
    if(!renderer){
      design=next;
      if(fit)frameCraft();
      invalidate();return;
    }
    const changed=!model||!model.reconfigure(next);
    if(changed){
      if(model){modelRoot.remove(model.group);model.dispose();}
      model=createFrameModel(next);
      modelRoot.add(model.group);
      model.select(selected==='core'?null:selected);
    }
    design=next;
    if(changed)vectorsForDesign();
    else for(const nozzle of next.nozzles){
      const arrow=arrows.get(nozzle.id),axis=V().copy(nozzle.direction);
      arrow.position.copy(nozzle.position).addScaledVector(axis,.14);
      arrow.setDirection(axis);
    }
    guides();
    if(fit)frameCraft();
  }
  function show(t,localCenter,rows=null,other=null,pointA=null){
    session=t;
    currentPath=rows;comparisonPath=other;comparisonPoint=pointA;
    if(t){
      modelRoot.position.copy(t.position);modelRoot.quaternion.copy(t.quaternion);
    }else{
      modelRoot.position.set(0,0,0);modelRoot.quaternion.identity();
    }
    model?.update(t);
    center.copy(localCenter??base).applyQuaternion(modelRoot.quaternion).add(modelRoot.position);
    lineA.show(other);lineB.show(rows);
    cursorA.visible=!!pointA;
    if(pointA)cursorA.position.copy(pointA.position);
    const p=modelRoot.position;
    if(follow&&!last.equals(p)){
      const delta=p.clone().sub(last);
      camera.position.add(delta);
      controls.target.add(delta);
      last.copy(p);
    }
    lighting?.aim(p);
    reference.material.uniforms.origin.value.copy(p);
    guides();
  }
  function render(){
    if(view==='orbit'&&!moving&&controls.update())dirty=true;
    if(!dirty||!design)return;
    dirty=false;
    if(mass){
      camera.updateMatrixWorld();
      modelRoot.updateMatrixWorld(true);
      diagram.draw({project,camera,root:modelRoot,axes:showAxes,selected:editing?selected:null,
        t:session,rows:currentPath,other:comparisonPath,pointA:comparisonPoint,view});
    }else renderer.render(scene,camera);
    const pos=project(center);
    const visible=showCenter&&pos&&pos.x>0&&pos.x<width&&pos.y>0&&pos.y<height;
    cursor.hidden=!visible;
    if(visible)cursor.style.transform='translate('+pos.x+'px,'+pos.y+'px)';
    // The optical target and IMU are a virtual, massless point. Project
    // the same part centre for the 3D assembly and the numerical diagram.
    const marker=!editing&&session?.sensing?.mountId;
    const location=marker&&partLocation(marker),spot=location&&project(location);
    probe.hidden=!(spot&&spot.x>0&&spot.x<width&&spot.y>0&&spot.y<height);
    cursor.toggleAttribute('data-coincident',!!visible&&!probe.hidden&&Math.abs(pos.x-spot.x)<16&&Math.abs(pos.y-spot.y)<17);
    if(!probe.hidden){
      probe.style.transform='translate('+spot.x+'px,'+spot.y+'px)';
      probe.dataset.right=String(spot.x<52||!!visible&&spot.x>pos.x+39&&spot.x<pos.x+92);
      probe.dataset.below=String(spot.y<58);
    }
    const anchor=editing&&selected&&selected!=='core'?partLocation(selected):null;
    const unit=camera===perspective?
      2*Math.tan(camera.fov*Math.PI/360)*camera.position.distanceTo(anchor??base)*80/height:
      (camera.top-camera.bottom)*80/(camera.zoom*height);
    handles.update(anchor,unit,project,width,height);
  }
  function dispose(){
    observer.disconnect();controls.dispose();model?.dispose();diagram.dispose();lighting?.dispose();
    stage.removeEventListener('pointerdown',press,true);
    stage.removeEventListener('pointermove',move,true);
    stage.removeEventListener('pointerup',lift,true);
    stage.removeEventListener('pointercancel',lift,true);
    stage.removeEventListener('lostpointercapture',lift);
    stage.removeEventListener('wheel',zoom);
    overlay.replaceChildren();
    for(const arrow of arrows.values())arrow.dispose();
    for(const m of [lineA.line,lineB.line,reference,cursorA]){m.geometry.dispose();m.material.dispose();}
    renderer?.dispose();
  }
  return {assemble,show,home,frameCraft,render,dispose,webgl:!!renderer,
    cancelDrag(){if(!moving)return false;mouseFinish();events.end(true);return true;},
    edit(value){editing=value;if(!editing)model?.select(null);else model?.select(selected==='core'?null:selected);guides();},
    select(id){selected=id;model?.select(editing&&id!=='core'?id:null);guides();},
    flags(opts){
      showAxes=opts.axes;showCenter=opts.center;snap=opts.snap;
      const nextMass=!renderer||opts.mass;
      if(mass!==nextMass){
        mass=nextMass;layer.hidden=!mass;
        if(mass&&design)diagram.build(design);
      }
      if(follow!==opts.follow){follow=opts.follow;home(view);}
      guides();
    },
    inspect(){return {view,width,height,webgl:!!renderer,mass,
      drawCalls:mass?0:renderer.info.render.calls,triangles:mass?0:renderer.info.render.triangles,
      memory:{...renderer?.info.memory},parts:design?[...(mass?diagram:model).parts.keys()].map(id=>({id,screen:project(partLocation(id))})):[]};}
  };
}
