import * as T from './vendor/three.module.js';
import {OrbitControls} from './vendor/addons/controls/OrbitControls.js';

export const VIEWS=[
  ['front-quarter','前侧','Front ¾',[5.15,1.18,6.18],[0,-.031,0],24],
  ['side','侧面','Side',[8,.23,0],[0,-.03,0],23],
  ['rear-quarter','后侧','Rear ¾',[-4.78,1.09,-6.56],[0,-.03,-.08],23.5],
  ['front','正前','Front',[0,.34,6.6],[0,-.016,0],20.8],
  ['rear','正后','Rear',[0,.30,-6.24],[0,-.03,0],21.2],
  ['top','俯视','Top',[.03,8.08,0],[0,0,0],23.2],
  ['cockpit','座舱','Cabin',[.315,.435,-.25],[.294,.171,.633],65],
  ['rear-wheel','轮组','Wheel',[3.29,-.007,-2.48],[.914,-.163,-1.36],28],
  ['front-lamp','灯组','Lamp',[1.97,.81,3.64],[.51,.045,1.89],24.2],
  ['under','底盘','Floor',[1.42,-7.88,-.17],[0,-.16,0],24.4],
  ['mounts','挂点','Mounts',[1.42,7.99,.12],[0,-.095,0],23.8],
  ['space','空间','Bays',[4.91,6.84,1.24],[0,-.07,0],23.5],
  ['thrust','推力轴','Lift axes',[4.4,-6.21,-2.14],[0,.005,0],24.9],
  ['suspension','悬架','Linkage',[.934,.881,2.53],[.35,-.05,1.42],34],
  ['clearance','间隙','Clearance',[1.15,-5.26,1.58],[0,-.15,.02],36]
].map(([id,zh,en,eye,target,fov])=>({id,zh,en,eye,target,fov}));

export function createRig(camera,canvas,changed){
  const controls=new OrbitControls(camera,canvas);
  controls.enableDamping=true;controls.dampingFactor=.13;controls.autoRotateSpeed=1.16;
  controls.maxPolarAngle=Math.PI-.004;controls.minPolarAngle=.003;
  let current=VIEWS[0],free=false;
  controls.addEventListener('change',changed);
  controls.addEventListener('start',()=>{
    controls.autoRotate=false;free=true;changed();
  });
  function fit(){
    // Keep the same composition on narrow screens, including portrait.
    const aspect=Math.max(.01,camera.aspect),radians=T.MathUtils.degToRad(current.fov);
    const reference=current.id==='cockpit'?1.22:current.id==='clearance'?1.18:1.74;
    const scale=Math.max(current.id==='thrust'?1.31:1,reference/aspect);
    camera.fov=Math.min(100,T.MathUtils.radToDeg(2*Math.atan(Math.tan(.5*radians)*scale)));
    camera.updateProjectionMatrix();
  }
  function view(id,closeup){
    current=VIEWS.find(v=>v.id===id)??VIEWS[0];
    if(id==='clearance'&&closeup)current={...current,...closeup};
    controls.autoRotate=false;controls.enableDamping=false;controls.update();
    camera.position.set(...current.eye);controls.target.set(...current.target);
    const inside=current.id==='cockpit';
    if(inside){
      controls.target.sub(camera.position).setLength(.043).add(camera.position);
    }
    controls.minDistance=inside?.042:.24;controls.maxDistance=inside?.048:16;
    controls.enablePan=!inside;controls.enableZoom=!inside;
    controls.update();controls.enableDamping=true;
    free=false;fit();camera.updateMatrixWorld(true);changed();
  }
  function setAutoRotate(enabled){
    controls.autoRotate=!!enabled;free=free||enabled;changed();
  }
  function captureOrbit(angle,focus){
    if(focus){
      const {target:[x,y,z],radius}=focus;
      camera.position.set(x+radius*Math.sin(angle),y+.23*radius,z+radius*Math.cos(angle));
      camera.lookAt(x,y,z);
    }else{
      camera.position.set(8.22*Math.sin(angle),1.22,8.22*Math.cos(angle));
      camera.lookAt(0,-.01,0);
    }
    camera.updateMatrixWorld(true);
  }
  return {controls,view,fit,setAutoRotate,captureOrbit,
    get viewId(){return current.id;},get free(){return free;},
    get interior(){return current.id==='cockpit';},
    get floating(){return current.id==='under'||current.id==='clearance';},
    snapshot(){
      return {view:free?'orbit':current.id,position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),
        fovY:camera.fov,aspect:camera.aspect,near:camera.near,far:camera.far,focalLengthMm:camera.getFocalLength(),
        filmGaugeMm:camera.filmGauge,projectionMatrix:camera.projectionMatrix.toArray()};
    }
  };
}
