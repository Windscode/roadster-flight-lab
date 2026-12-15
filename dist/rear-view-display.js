import * as T from './vendor/three.module.js';

// Body metres. The display hangs just below the curved windscreen, tilted
// towards the left-hand seat. Its own layer is visible only to the driver.
export const REAR_DISPLAY=Object.freeze({x:.322,y:.553,z:.026,width:.156,height:.039,tilt:-.19,layer:29});

function panel(w,h,r) {
  const a=w/2-r,b=h/2-r;
  const shape=new T.Shape();
  shape.moveTo(-a,-b-r);
  shape.lineTo(a,-b-r);shape.absarc(a,-b,r,-Math.PI/2,0);
  shape.lineTo(a+r,b);shape.absarc(a,b,r,0,Math.PI/2);
  shape.lineTo(-a,b+r);shape.absarc(-a,b,r,Math.PI/2,Math.PI);
  shape.lineTo(-a-r,-b);shape.absarc(-a,-b,r,Math.PI,1.5*Math.PI);
  return shape;
}

function housing() {
  const positions=[],colors=[];
  const graphite=new T.Color();
  function finish(geometry,x,y,z,base,light) {
    const {position:p,normal:n}=geometry.attributes;
    for(let i=0;i<p.count;i++){
      const brightness=Math.max(0,.55*n.getY(i)+.2*n.getX(i)-.22*n.getZ(i));
      graphite.setHex(base).multiplyScalar(.62+.8*brightness);
      graphite.addScalar(Math.pow(brightness,4)*light);
      positions.push(p.getX(i)+x,p.getY(i)+y,p.getZ(i)+z);
      colors.push(graphite.r,graphite.g,graphite.b);
    }
    geometry.dispose();
  }
  function shell(w,h,r,depth,bevel) {
    return new T.ExtrudeGeometry(panel(w,h,r),{
      depth,bevelSegments:3,bevelSize:bevel,bevelThickness:bevel,curveSegments:5
    });
  }
  // The back shell, metal perimeter and knuckle share a single draw.
  finish(shell(.163,.046,.006,.009,.0017),0,0,.002,0x2f3a43,.55);
  finish(shell(.16,.043,.005,.0008,.0005),0,0,.0002,0x111921,.12);
  // Pivot and support end in a rubber pad tangent to the windscreen.
  const pad=shell(.034,.004,.0018,.018,.0008);
  pad.translate(0,0,-.009).rotateX(.535);
  finish(pad,0,.0516,.0282,0x152029,.16);
  const stalk=shell(.011,.035,.003,.007,.0012);
  stalk.translate(0,0,-.0035).rotateX(.637);
  finish(stalk,0,.0368,.0172,0x313841,.43);
  const insert=shell(.005,.026,.002,.0005,.0004);
  insert.translate(0,0,-.0051).rotateX(.637);
  finish(insert,0,.0368,.0172,0x121822,.1);
  finish(shell(.021,.008,.003,.008,.001),0,.024,.004,0x3b4248,.31);
  finish(new T.CircleGeometry(.00064,12).toNonIndexed().rotateY(Math.PI),-.07,-.0212,-.0007,0x73e3d7,.05);
  const result=new T.BufferGeometry();
  result.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  result.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  return result;
}

export function createRearDisplay(texture) {
  const {x,y,z,width:w,height:h,layer}=REAR_DISPLAY;
  const screen=new T.ShapeGeometry(panel(w,h,.0038),6);
  const {position:p,uv}=screen.attributes;
  // After turning the panel towards the driver, local +U points to screen
  // right. The rear sensor sees body +X on its right. Reverse U once so a
  // vehicle on the driver's left also appears on the left of the mirror.
  for(let i=0;i<p.count;i++)uv.setXY(i,.5-p.getX(i)/w,.5+p.getY(i)/h);
  screen.rotateY(Math.PI);
  const root=new T.Group(),bracket=new T.Group();
  root.name='Rear vision · cabin accessory';root.userData.renderAuditGroup='vehicle';
  bracket.position.set(x,y,z);bracket.rotation.x=REAR_DISPLAY.tilt;
  root.add(bracket);
  const screenMaterial=new T.MeshBasicMaterial({map:texture,toneMapped:false,fog:false});
  const rimMaterial=new T.MeshBasicMaterial({vertexColors:true,toneMapped:false,fog:false});
  for(const [name,geometry,material,depth] of [
    ['Graphite visor',housing(),rimMaterial,0],['Rear vision',screen,screenMaterial,-.0006]
  ]){
    const mesh=new T.Mesh(geometry,material);
    mesh.name=name;mesh.position.z=depth;mesh.userData.skipContactAO=true;
    mesh.layers.set(layer);bracket.add(mesh);
  }
  return {root,dispose(){
    root.removeFromParent();
    for(const mesh of bracket.children){mesh.geometry.dispose();mesh.material.dispose();}
    screenMaterial.map=null;
  }};
}
