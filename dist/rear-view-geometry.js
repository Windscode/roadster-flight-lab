import * as T from './vendor/three.module.js';

const vector=p=>new T.Vector3(p.x,p.y,p.z);
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z);

// The wide image is useful even when no reliable guide can be drawn.
// Measure a local plane from the current contact patches and use it only
// for short, slow, approximately rolling manoeuvres.
export function reverseSurvey(t) {
  const speed=-t.forwardSpeedKmh;
  if(t.mode!=='drive'||!(speed>.5&&Number.isFinite(speed))||!(t.contactCount>0))return null;
  const sample={guide:null},w=t.wheelStates,q=t.quaternion;
  const angle=t.steeringCentreDeg;
  if(speed>=20||t.contactCount!==4||t.rigidContactCount!==0||w?.length!==4||!finite(q)||!Number.isFinite(q.w)||
     !Number.isFinite(angle)||Math.abs(angle)>30)return sample;
  let lateral=0;
  for(const a of w){
    if(!a?.contact||!(a.normalLoadN>100)||!finite(a.position)||
       !finite(a.contactPointWorld)||!finite(a.contactNormalWorld))return sample;
    lateral=Math.max(lateral,Math.abs(a.lateralSpeedMps));
  }
  if(!(lateral<.27))return sample;

  const [fr,fl,rr,rl]=w;
  const wheelbase=(fr.position.z+fl.position.z-rr.position.z-rl.position.z)/2;
  const halfTrack=(rl.position.x-rr.position.x)/2;
  const origin=vector(rr.contactPointWorld).lerp(rl.contactPointWorld,.5);
  const up=vector(rr.contactNormalWorld).normalize();
  if(!(wheelbase>0&&halfTrack>0)||up.y<.93)return sample;
  if(Math.abs(q.x*q.x+q.y*q.y+q.z*q.z+q.w*q.w-1)>.001||
     new T.Vector3(0,1,0).applyQuaternion(q).dot(up)<.95)return sample;
  for(const {contactNormalWorld:n,contactPointWorld:p} of w){
    if(up.dot(vector(n).normalize())<.999||Math.abs(up.dot(vector(p).sub(origin)))>.025)return sample;
  }
  const forward=new T.Vector3(0,0,1).applyQuaternion(q).projectOnPlane(up);
  if(forward.lengthSq()<.9)return sample;
  const left=new T.Vector3().crossVectors(up,forward.normalize());
  const orientation=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(left,up,forward));
  sample.guide={origin,orientation,halfTrack,curvature:Math.tan(angle*Math.PI/180)/wheelbase,
    strength:(1-T.MathUtils.smoothstep(speed,14,20))*(1-T.MathUtils.smoothstep(lateral,.19,.27))};
  return sample;
}

// +X left, +Z forward. Integrate the rear axle of a no-slip bicycle at
// constant rack angle for reverse travel s, then rotate the wheel offset.
// 2 sin²(a/2) avoids subtractive cancellation at small steering angles.
export function reversePoint(k,s,offset,out=new T.Vector3()) {
  const a=k*s,half=Math.sin(a/2);
  const x=k?2*half*half/k:0,z=k?-Math.sin(a)/k:-s;
  return out.set(x+offset*Math.cos(a),0,z+offset*Math.sin(a));
}

export function createReverseLines(){
  const samples=[],indices=[],colors=[];
  const amber=new T.Color(0xffac54),teal=new T.Color(0x55fbea);
  function ribbon(side,from,to,steps,tab=false){
    for(let i=0;i<=steps;i++){
      const distance=from+(to-from)*i/steps;
      const j=samples.length,ink=distance<3?amber:teal;
      // Scale the stroke at the far end to resist perspective shrinkage.
      const half=.021*Math.sqrt(distance/2.5);
      samples.push([side,distance,tab?-half:half,true],[side,distance,tab?-.19:-half,!tab]);
      colors.push(ink.r,ink.g,ink.b,ink.r,ink.g,ink.b);
      if(i)indices.push(j-2,j-1,j,j,j-1,j+1);
    }
  }
  // Short tabs mark 3, 4, 5 metres of axle travel, not object distance.
  for(const side of [-1,1]){
    ribbon(side,1.5,5.5,40);
    for(const d of [3,4,5])ribbon(side,d-.046,d+.046,1,true);
  }
  const geometry=new T.BufferGeometry();
  const position=new T.BufferAttribute(new Float32Array(samples.length*3),3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',position);
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,fog:false,
    transparent:true,depthWrite:false,toneMapped:false});
  material.forceSinglePass=true;
  const root=new T.Mesh(geometry,material),p=new T.Vector3();
  root.name='Rear wheel paths';root.userData.renderAuditGroup='vehicle';
  root.frustumCulled=false;root.renderOrder=4;
  function update({origin,orientation,curvature,halfTrack,strength},blend,screenPixels){
    root.position.copy(origin);root.quaternion.copy(orientation);
    material.opacity=.82*strength*blend;
    // A subpixel far rail would flicker on a narrow display. Keep the
    // centreline fixed and adapt the stroke, including the tab junctions.
    const scale=T.MathUtils.clamp(370/screenPixels,1,2.45);
    for(let i=0;i<samples.length;i++){
      const [side,s,inset,adaptive]=samples[i];
      reversePoint(curvature,s,side*(halfTrack+(adaptive?scale*inset:inset)),p);
      // Lift the drawing above the paint and asphalt, retain depth testing.
      position.setXYZ(i,p.x,.028,p.z);
    }
    position.needsUpdate=true;
  }
  return {root,update,dispose(){root.removeFromParent();geometry.dispose();material.dispose();}};
}
