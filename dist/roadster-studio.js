// Compact product studio with authored light cards, a continuous cyclorama
// and a rough planar floor reflection. The studio is independent of the city.
import * as T from './vendor/three.module.js';

const rigs={
  studio:{
    wall:0x161c28,horizon:0x758092,floor:0x3e4856,key:0xfff1de,fill:0xc8dfff,
    env:0x363e4b,keyPower:1.49,fillPower:.77,rimPower:2.21,exposure:.97,intensity:.88,reflection:.21,
    cards:[
      [2.31,8.7,[-1.83,4.1,0],0xfff8e8,5.4],
      [.42,8.2,[1.77,3.86,0],0xf1f6ff,7.1],
      [8.5,.66,[-4.62,.95,0],0xb3d5ff,3.95],
      [8.5,.61,[4.3,1.44,0],0xfff1e5,4.8],
      [8.5,.26,[4.3,.82,0],0xfff1e5,1.7],
      [4.7,.49,[0,.82,-4.11],0xb1d2ff,3.68],
      [6.1,.74,[0,2.08,4.63],0xffede4,4.31],
      [6,5,[0,-4.04,0],0xe5edff,.20]
    ]
  },
  daylight:{
    wall:0xa5b7c7,horizon:0xf4f5f5,floor:0x8c999f,key:0xfff4e6,fill:0xc5e1ff,
    env:0xa4b6c8,keyPower:1.92,fillPower:.68,rimPower:1.28,exposure:.91,intensity:.79,reflection:.16,
    cards:[
      [5.83,11,[-1.58,4.1,0],0xe7f2ff,4.21],
      [8,2.8,[4,1.85,0],0xf8f3e8,3.2],
      [8,1.08,[-4,1.02,0],0xf1faff,2.65],
      [6.1,1.48,[0,1.34,-4.35],0xdaeaff,2.46],
      [5.4,1.41,[0,1.41,4.17],0xfff9ef,4.69],
      [6,.22,[0,.48,4.8],0xffedda,1.92],
      [8,8,[0,-4.13,0],0x535758,.63]
    ]
  },
  night:{
    wall:0x080c18,horizon:0x2c3e5a,floor:0x181f30,key:0xffb391,fill:0x79eaff,
    env:0x1c263e,keyPower:.57,fillPower:.72,rimPower:2.24,exposure:.98,intensity:.88,reflection:.36,
    cards:[
      [.75,9.8,[-1.7,4,0],0x5ffff4,6.92],
      [.51,9.1,[1.6,4,0],0xb2d6ff,5.5],
      [9.2,.86,[-4.36,1.14,0],0x8463ff,4.09],
      [7.42,.36,[4.13,.95,0],0xff5727,5.55],
      [7.42,.28,[4.13,1.53,0],0xff9966,3.64],
      [6.4,.74,[0,2.35,-4.52],0xff6d31,6.19],
      [6.43,.34,[0,1.52,4.2],0x65d8ff,9.51],
      [6,6,[0,-3.79,0],0x66a3dd,.11]
    ]
  }
};

export function lightMap(renderer,rig=rigs.studio){
  const stage=new T.Scene();stage.background=new T.Color(rig.env);
  for(const [w,h,p,color,power] of rig.cards){
    const g=new T.PlaneGeometry(w,h);
    const face=new T.MeshBasicMaterial({color:new T.Color(color).multiplyScalar(power),side:T.DoubleSide});
    const box=new T.Mesh(g,face);
    box.position.set(...p);box.lookAt(0,0,0);
    if(Math.abs(p[0])>3)box.rotateZ(.008);
    stage.add(box);
  }
  const generator=new T.PMREMGenerator(renderer);
  const result=generator.fromScene(stage,.018,.1,40,{size:256});
  generator.dispose();
  for(const card of stage.children){card.material.dispose();card.geometry.dispose();}
  return result;
}

function makeCyclorama(){
  const mat=new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{
      wall:{value:new T.Color()},floorColor:{value:new T.Color()},horizon:{value:new T.Color()},
      resolution:{value:new T.Vector2()},floorY:{value:-.597},reflection:{value:0},floorEnabled:{value:1},image:{value:null}
    },
    vertexShader:`
      varying vec3 direction;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.);
        direction=world.xyz-cameraPosition;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:`
      varying vec3 direction;
      uniform vec3 wall, floorColor, horizon;
      uniform vec2 resolution;
      uniform float floorY,reflection,floorEnabled;
      uniform sampler2D image;
      float softBox(vec2 p,vec2 size,vec2 fade){
        vec2 d=max(abs(p)-size,0.)/fade;
        return exp(-dot(d,d));
      }
      void main(){
        vec3 ray=normalize(direction);
        float band=exp(-pow(abs(ray.y)*6.5,1.5));
        vec3 shade=mix(wall,horizon,band);
        if(floorEnabled>.5&&ray.y<-.001){
          float distanceToPlane=(cameraPosition.y-floorY)/-ray.y;
          vec2 p=(cameraPosition+distanceToPlane*ray).xz;
          float radius=length(p);
          float spread=exp(-.049*radius*radius);
          vec3 concrete=mix(floorColor,horizon,.49*spread);
          vec2 corner=abs(p)-vec2(.89,1.42);
          // Analytic occlusion lobes sit at tyre contacts. The reflected car
          // uses the current articulated pose, including compression and yaw.
          float car=softBox(p,vec2(.63,1.74),vec2(.62,.75));
          float base=softBox(p,vec2(.72,1.84),vec2(.29,.37));
          float wheel=softBox(corner,vec2(.062,.083),vec2(.12,.24));
          float contactPad=softBox(corner,vec2(.119,.13),vec2(.028,.056));
          float occlusion=(1.-.54*car)*(1.-.76*base)*(1.-.92*wheel)*(1.-.78*contactPad);
          concrete*=occlusion;
          if(reflection>.0){
            vec2 uv=gl_FragCoord.xy/resolution;
            float bias=clamp((1.-base)*2.4+1.15,0.,4.);
            vec4 reflected=textureLod(image,vec2(1.-uv.x,uv.y),bias);
            float fresnel=.45+.55*pow(1.-abs(ray.y),3.);
            concrete=mix(concrete,min(vec3(3.),reflected.rgb),reflected.a*reflection*fresnel);
          }
          shade=mix(concrete,shade,smoothstep(3.3,14.5,radius));
        }
        vec2 ndc=gl_FragCoord.xy/resolution-.5;
        shade*=1.-.69*dot(ndc,ndc);
        gl_FragColor=vec4(shade,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float dither=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
        gl_FragColor.rgb+=dither*.008;
      }`
  });
  const sphere=new T.Mesh(new T.SphereGeometry(32,28,14),mat);
  sphere.name='Studio / cyclorama';sphere.renderOrder=-1;
  return sphere;
}

export function createStudio(scene,renderer){
  const sky=makeCyclorama(),u=sky.material.uniforms;
  const mirrored=new T.PerspectiveCamera(),mirror=new T.WebGLRenderTarget(1,1,{
    depthBuffer:true,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
  });
  const clear=new T.Color(),dir=new T.Vector3(),lut=new Map();
  const key=new T.DirectionalLight(),fill=new T.DirectionalLight(),rim=new T.DirectionalLight();
  const ground=new T.HemisphereLight(0xe3e9ef,0x989baa,.18);
  const under=new T.DirectionalLight(0xd8e6fc,4.8);
  key.position.set(-3.4,5.1,3.73);key.castShadow=true;
  key.shadow.mapSize.set(2048,2048);
  Object.assign(key.shadow.camera,{left:-3.6,right:3.6,top:3.6,bottom:-3.6,near:.1,far:20});
  key.shadow.camera.updateProjectionMatrix();key.shadow.normalBias=.0028;key.shadow.bias=-.00012;
  key.shadow.radius=3;
  fill.position.set(4.25,3.63,1.7);rim.position.set(-.89,2.13,-4.2);under.position.set(2.1,-4.8,1.35);
  scene.background=null;scene.add(sky,key,fill,rim,ground,under);
  let rig,mode,underside=false,cockpit=false;
  function setMode(name){
    if(!Object.hasOwn(rigs,name))throw RangeError('Unknown studio lighting mode');
    mode=name;rig=rigs[name];
    if(!lut.has(mode))lut.set(mode,lightMap(renderer,rig));
    scene.environment=lut.get(mode).texture;
    scene.environmentIntensity=rig.intensity;renderer.toneMappingExposure=rig.exposure;
    key.color.set(rig.key);fill.color.set(rig.fill);rim.color.set(rig.fill);
    key.intensity=rig.keyPower;fill.intensity=rig.fillPower;rim.intensity=rig.rimPower;
    u.wall.value.set(rig.wall);u.horizon.value.set(rig.horizon);u.floorColor.value.set(rig.floor);
  }
  function setPose({under:below=false,interior=false,floorY=-.597}={}){
    underside=!!below;cockpit=!!interior;under.visible=underside;
    u.floorY.value=floorY;
    ground.intensity=underside?.71:.18;
  }
  function prepare(camera,reflect=true){
    const {x:w,y:h}=renderer.getDrawingBufferSize(u.resolution.value);
    const floorY=u.floorY.value;
    const visible=!underside&&camera.position.y>floorY+.019;
    u.floorEnabled.value=visible?1:0;
    sky.position.copy(camera.position);
    u.reflection.value=0;
    if(!visible||cockpit||!reflect)return;
    const alpha=renderer.getClearAlpha(),current=renderer.getRenderTarget();
    renderer.getClearColor(clear);
    const ratio=Math.min(.56,1080/w);
    mirror.setSize(Math.max(1,Math.floor(w*ratio)),Math.max(1,Math.floor(h*ratio)));
    mirrored.copy(camera);
    mirrored.position.y=2*floorY-camera.position.y;
    mirrored.up.set(0,1,0).applyQuaternion(camera.quaternion);
    mirrored.up.y*=-1;
    camera.getWorldDirection(dir);dir.y*=-1;
    mirrored.lookAt(dir.add(mirrored.position));mirrored.updateMatrixWorld(true);
    sky.visible=false;
    try{
      renderer.setRenderTarget(mirror);renderer.setClearColor(0,0);
      renderer.render(scene,mirrored);
    }finally{
      sky.visible=true;renderer.setRenderTarget(current);renderer.setClearColor(clear,alpha);
    }
    u.image.value=mirror.texture;u.reflection.value=rig.reflection;
  }
  return {
    setMode,setPose,prepare,get mode(){return mode;},
    dispose(){
      sky.geometry.dispose();sky.material.dispose();mirror.dispose();
      key.shadow.dispose();scene.environment=null;
      for(const target of lut.values())target.dispose();
      scene.remove(sky,key,fill,rim,ground,under);
    }
  };
}
