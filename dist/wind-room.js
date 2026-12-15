import * as THREE from './vendor/three.module.js';

// All room geometry uses metres. The collision shells come from the same
// box list as Cannon. Finish geometry stays close to those surfaces.
function deckMap() {
  if(typeof document==='undefined'||!globalThis.CanvasRenderingContext2D){
    const t=new THREE.DataTexture(new Uint8Array([92,106,116,255]),1,1);
    t.needsUpdate=true;
    return t;
  }
  const canvas=document.createElement('canvas');
  canvas.width=2048;canvas.height=3072;
  const c=canvas.getContext('2d'),sx=canvas.width/70,sy=canvas.height/110;
  c.scale(sx,sy);c.translate(35,55);
  c.fillStyle='#657582';c.fillRect(-35,-55,70,110);
  // Narrow expansion joints and alternating epoxy panels.
  for(let i=-7;i<7;i++)for(let j=-11;j<11;j++){
    c.fillStyle=(i+j)%2?'#637280':'#60707c';
    c.fillRect(i*5,j*5,5,5);
    c.strokeStyle='#24344265';c.lineWidth=.025;c.strokeRect(i*5,j*5,5,5);
    c.fillStyle='#172c3d6e';
    for(const u of [.1,4.9])for(const v of [.1,4.9])
      c.fillRect(i*5+u-.035,j*5+v-.035,.07,.07);
  }
  for(const dir of [-1,1]){
    for(let j=-2;j<=2;j++){
      const shade=c.createRadialGradient(dir*34,j*22,0,dir*34,j*22,15);
      shade.addColorStop(0,'#101d2edd');shade.addColorStop(1,'#0b1c3100');
      c.fillStyle=shade;c.fillRect(dir*34-15,j*22-15,30,30);
    }
    c.fillStyle='#273b4b';c.fillRect(dir*21-1.2,-54,2.4,108);
    c.fillStyle='#ed7846';c.fillRect(dir*22.5-.12,-54,.24,108);
    c.fillStyle='#bcdae2';c.fillRect(dir*19.5-.08,-54,.16,108);
    for(let i=-49;i<=49;i++){
      const w=i%5===0?1.7:.62;
      c.fillRect(dir*(19.95+w*.12)-(dir<0?w:0),i-.04,w,.08);
      if(i%5===0){
        c.save();c.translate(dir*18.25,i);c.rotate(-Math.PI/2);
        c.font='bold .85px Arial';c.textAlign='center';c.fillText(String(-i),0,.25);c.restore();
      }
    }
  }
  const line=(style,width,dash)=>{
    c.strokeStyle=style;c.lineWidth=width;c.setLineDash(dash);
  };
  line('#e7f2f396',.07,[.5,.26]);c.strokeRect(-24,-42,48,84);
  line('#182f40',.16,[]);c.strokeRect(-8,-42,16,84);
  line('#ffc38d',.045,[]);c.strokeRect(-7.75,-41.75,15.5,83.5);
  c.fillStyle='#425766';c.beginPath();c.arc(0,0,6.3,0,Math.PI*2);c.fill();
  for(const [r,w,color,dash] of [[6.28,.075,'#c6eaf0',[]],[5.92,.22,'#39505e',[]],
    [5.8,.10,'#ddf7ffab',[.055,.254]],[4.7,.07,'#ff9058',[2,.35]],[3.2,.04,'#c5e0ec',[]]]){
    line(color,w,dash);c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.stroke();
  }
  for(let i=0;i<4;i++){
    c.fillStyle='#f7f9fa';c.fillRect(-.044,3.3,.088,1.3);c.fillRect(-.27,4.12,.54,.07);
    c.rotate(Math.PI/2);
  }
  for(const i of [-1,1]){
    c.save();c.translate(0,8.5*i);if(i<0)c.rotate(Math.PI);
    c.textAlign='center';c.fillStyle='#d8e6ed';c.font='bold 1.05px Arial';c.fillText('VECTOR     /     07',0,0);
    c.restore();
    for(let k=1;k<9;k++){
      c.fillStyle='#ecf6f8';c.fillRect(-.04,i*(k*4.2+5),.08,2.1*i);
      for(const dir of [-1,1])c.fillRect(6.7*dir,k*5*i,.68*dir,.11);
    }
  }
  const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;
  t.name='Wind room • metric epoxy deck';
  return t;
}

export function buildWindRoom({group,geometry,keepGeometry,keepMaterial,textures,detailMeshes,standard,basic,renderer}){
  const floorMap=deckMap();textures.add(floorMap);
  const shell=standard(0x536674,.66,.26),deck=standard(0xffffff,.33,.16),blue=standard(0x182733,.46,.45),
    white=standard(0xb6c6cd,.46,.19),black=standard(0x0b141c,.65,.1),titanium=standard(0x657684,.33,.65),
    amber=standard(0xf56728,.47,.17),glass=standard(0x173747,.16,.36);
  const cold=basic(new THREE.Color(2.6,3.2,3.55)),warm=basic(new THREE.Color(3.7,1.15,.33)),
    blueWhite=basic(new THREE.Color(.48,1.55,1.9));
  deck.map=floorMap;deck.envMapIntensity=.75;
  // Three's cube top maps v=1 to -Z. World-aligned metric markings use that
  // convention, including when the geometry is drawn as a single instance.
  const batches=new Map(),matrixObject=new THREE.Object3D();
  const box=(size,pos,material,angles=[0,0,0],id=null,detail=false)=>{
    const key=material.uuid+detail;
    if(!batches.has(key))batches.set(key,{material,detail,items:[]});
    batches.get(key).items.push({size,pos,angles,id});
  };
  for(const item of geometry) {
    const map={'floor':deck,'lab-structure':blue,'lab-wall':shell,'lab-ceiling':blue,'lab-service':black};
    box(item.size,item.position,map[item.kind]||blue,item.rotation,item.id);
  }
  // Long-span roof lights, interleaved skylight louvres and conduit rails.
  for(let j=-10;j<=10;j++){
    for(const side of [-1,1]){
      box([27,.38,4.6],[16*side,25.72,j*5],shell);
      box([11,.12,2.9],[9*side,25.42,j*5],cold);
      box([11,.13,.07],[9*side,25.28,j*5],blue);
      box([8,.09,.18],[23*side,25.42,j*5],cold);
    }
  }
  for(const x of [-26,-15,-2,2,15,26]){
    box([.32,.44,108],[x,24.93,0],titanium);
    box([.09,.12,108],[x,24.69,0],Math.abs(x)===26?warm:blueWhite);
  }
  for(const side of [-1,1]){
    const rail=(size,p,m,rot,detail)=>box(size,[p[0]*side,p[1],p[2]],m,rot,null,detail);
    for(const j of [-44,-22,0,22,44]){
      rail([1.33,.34,1.48],[32,2.1,j],amber);
      rail([.11,14.3,.25],[31.38,12.7,j],blueWhite);
      rail([1.1,6.8,1],[30.15,22,j],white,[0,0,side*.62]);
      rail([1.06,.8,1.03],[29.17,23.35,j],amber,[0,0,side*.62]);
    }
    for(const z of [-33,-11,11,33]){
      rail([.42,7.8,20],[34.12,4.2,z],blue);
      rail([.52,5.4,20.8],[34.05,12,z],glass);
      rail([.78,.4,20.8],[33.88,9,z],white);
      rail([.08,.11,19.8],[33.46,9.22,z],blueWhite);
      rail([.68,.62,20.8],[33.88,14.8,z],white);
      rail([.4,6.8,20.8],[34.16,19.15,z],titanium);
      rail([.2,.6,20.8],[33.71,4.6,z],amber);
      for(let i=-4;i<=4;i++){
        rail([.24,5.6,.13],[33.66,12,z+2.25*i],blue);
        rail([.2,.135,1.63],[33.69,13.78,z+i*2.25],cold);
        rail([.4,6.55,.12],[33.84,19.2,z+i*2.25],blue);
        rail([.31,4.2,.08],[33.77,2.1,z+i*2.25],titanium);
        for(let k=0;k<6;k++)rail([.08,.085,1.68],[33.7,16.94+.47*k,z+i*2.25],blue,undefined,true);
      }
    }
    for(const x of [26.7,31.3]){
      rail([.08,.085,84],[x,.318,0],warm);
      rail([.14,.04,84],[x-.18,.306,0],titanium);
    }
    for(let i=-7;i<=7;i++)rail([3.68,.03,.18],[29,.295,i*5.85],white);
  }
  // Acoustic door and motor bay on the downstream wall.
  for(let i=-6;i<=6;i++){
    box([4.74,24,.64],[i*5,12.4,53.98],blue);
    box([4.18,15.8,.76],[i*5,10.3,53.82],Math.abs(i)<3?white:titanium);
    box([3.65,1.02,.16],[i*5,6.82,53.36],glass);
    box([4.1,.3,.16],[i*5,3.06,53.36],amber);
    box([.18,21,.34],[i*5+2.42,12,53.45],cold);
    for(let j=0;j<19;j++)box([3.8,.1,.19],[i*5,8.7+j*.48,53.36],blue,undefined,null,true);
  }
  for(const z of [-51,53]){
    box([60,.25,.26],[0,21,z],cold);
    box([60,.1,.27],[0,20.6,z],warm);
  }
  // Embedded service rails and white instrument index strips around each cell.
  for(let i=-3;i<=3;i++){
    box([.22,19.1,.3],[9.4*i,10,-51.05],titanium);
    box([.105,1.05,.32],[9.4*i,10,-50.93],warm);
    for(const y of [1,4.6,15.6,19.2])box([.105,1.24,.31],[9.4*i,y,-50.93],cold);
  }
  for(const y of [.63,10.08,19.58])box([57,.19,.36],[0,y,-51.03],shell);
  if(globalThis.CanvasRenderingContext2D){
    const c=document.createElement('canvas');c.width=2048;c.height=256;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#1e303e';ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle='#fe723a';ctx.fillRect(0,0,235,256);
    ctx.fillStyle='#121a22';ctx.font='900 150px Arial';ctx.fillText('07',34,178);
    ctx.fillStyle='#e6f5ff';ctx.font='bold 107px Arial';ctx.fillText('VECTOR    /    AERODYNAMICS',295,133);
    ctx.fillStyle='#7eb7c4';ctx.font='bold 45px monospace';ctx.fillText('VESPER   •   VEHICLE RESEARCH DIVISION        +Z   /   FLOW',302,205);
    const signMap=new THREE.CanvasTexture(c);signMap.colorSpace=THREE.SRGBColorSpace;
    textures.add(signMap);
    const signMat=basic(0xffffff,{map:signMap,toneMapped:false});
    const sign=keepGeometry(new THREE.PlaneGeometry(17.6,2.2));
    for(const side of [-1,1])for(const z of [-11,11]){
      const placard=new THREE.Mesh(sign,signMat);
      placard.position.set(33.46*side,4.4,z);placard.rotation.y=-side*Math.PI/2;group.add(placard);
    }
  }
  const cube=keepGeometry(new THREE.BoxGeometry());
  for(const {items,material,detail} of batches.values()){
    const set=new THREE.InstancedMesh(cube,material,items.length);
    set.name=detail?'Ventilation slats':'Wind room shell';
    set.userData.colliders=[];
    set.receiveShadow=true;
    for(const [i,{size,pos,angles,id}] of items.entries()){
      matrixObject.position.fromArray(pos);matrixObject.scale.fromArray(size);matrixObject.rotation.set(...angles);matrixObject.updateMatrix();
      set.setMatrixAt(i,matrixObject.matrix);
      if(id)set.userData.colliders.push({id,instance:i});
    }
    set.computeBoundingSphere();group.add(set);
    if(detail)detailMeshes.push(set);
  }
  const fanCenters=[];
  for(const y of [5.25,14.85])for(const x of [-23.5,-14.1,-4.7,4.7,14.1,23.5])fanCenters.push([x,y,-50.88]);
  const instances=(g,m,name,offset=0)=>{
    const o=new THREE.InstancedMesh(keepGeometry(g),m,fanCenters.length);
    fanCenters.forEach(([x,y,z],i)=>o.setMatrixAt(i,new THREE.Matrix4().makeTranslation(x,y,z+offset)));
    o.name=name;o.computeBoundingSphere();group.add(o);return o;
  };
  instances(new THREE.CircleGeometry(3.86,52),black,'Acoustic baffle',-.35);
  instances(new THREE.RingGeometry(4.25,4.31,60),blueWhite,'Inlet illuminated band',.02);
  instances(new THREE.RingGeometry(.40,.47,26),warm,'Hub signal',.49);
  const inlet=instances(new THREE.RingGeometry(3.8,4.22,44),titanium,'Intake shroud');
  const rotors=instances(new THREE.CircleGeometry(.68,24),titanium,'prescribed wind instrument fan rotors',.065);
  // A self-contained GLB delivers two closed meshes. Only this room needs
  // the loader. Any download error remains visible in the diagnostic record.
  async function load(isDisposed){
    if(!renderer?.domElement||!globalThis.window)return 'no graphics';
    const {GLTFLoader}=await import('./vendor/addons/loaders/GLTFLoader.js');
    const gltf=await new GLTFLoader().loadAsync(new URL('./assets/wind/impeller.glb',import.meta.url).href);
    const meshes=[['Impeller',rotors],['Inlet',inlet]];
    for(const [name,target] of meshes){
      const entry=gltf.scene.getObjectByName(name);
      if(!entry?.isMesh)throw new Error('Missing wind-room mesh '+name);
      if(isDisposed()){entry.geometry.dispose();entry.material.dispose();continue;}
      target.geometry=keepGeometry(entry.geometry);target.material=keepMaterial(entry.material);
      target.computeBoundingSphere();target.receiveShadow=true;
    }
    return 'impeller.glb';
  }
  // A short-range ground term covers the sub-texel contact area of the
  // chassis and tyres. Fade it with actual height above the lab datum.
  const contact=new THREE.Mesh(keepGeometry(new THREE.PlaneGeometry(3.6,6.5)),keepMaterial(new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{amount:{value:0}},
    vertexShader:`varying vec2 vUV;
      void main(){vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec2 vUV;uniform float amount;
      void main(){
        vec2 p=abs(vUV-.5)*vec2(3.6,6.5);
        float underside=1.0-smoothstep(.05,.91,length(max(p-vec2(.71,1.5),0.)));
        float tyres=1.0-smoothstep(.02,.52,length((p-vec2(.89,1.42))*vec2(1.5,1.)));
        gl_FragColor=vec4(.008,.014,.021,amount*min(.85,underside*.57+tyres*.35));
      }`
  })));
  contact.name='Wind tunnel ground contact';contact.userData.skipContactAO=true;contact.visible=false;
  group.add(contact);
  function updateFloor({position:p,headingDeg=0}){
    contact.visible=!!p&&p.y<2.4;
    if(!contact.visible)return;
    contact.position.set(p.x,.012,p.z);contact.rotation.set(-Math.PI/2,headingDeg*Math.PI/180,0,'YXZ');
    contact.material.uniforms.amount.value=Math.exp(-Math.max(p.y-.60,0)*2.4);
  }
  return {floorMap,rotors,fanCenters,matrixObject,load,updateFloor};
}
