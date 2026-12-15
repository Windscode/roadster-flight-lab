import * as T from './vendor/three.module.js';
import {tau,cos,sin,node,part,path,steps,pivot,Batch,blend,turn} from './automotive-mesh.js';
import {createLinkage,ROCKER_RADIUS} from './roadster-linkage.js';

export {ROD_LENGTH,ROCKER_RADIUS,rockerPose} from './roadster-linkage.js';
const SPRING_LENGTH=.231,INBOARD_SEAT=.027,ROCKER_SEAT=.019;

function strut(root,lod,name,material,r,knee=false){
  const n=lod===2?14:8;
  let geometry;
  if(!lod)geometry=new T.CylinderGeometry(r,r,1,n);
  else{
    const profile=[[.9,-.5],[1.29,-.488],[1.29,-.43],[1,-.42]];
    if(name==='Driveshaft'&&lod===2){
      // Rolled dust covers at both CV joints, outside the nominal barrel.
      for(const s of [-1,1])for(let k=0;k<4;k++){
        const h=s*.366+(k-1.5)*.022;
        profile.push([1.21,h-.008],[1.21,h],[1.02,h+.009]);
      }
    }
    if(knee){
      // Join both legs with a rounded forged elbow. The small cap stretches
      // with the inboard link and conceals the angled ends of both tubes.
      profile.push([1,.408],[1.24,.42],[1.24,.446],[1.12,.455],
        [1.29,.477],[1.35,.50],[1.19,.534],[.82,.554],[.32,.566],[.012,.568]);
    }else profile.push([1,.406],[1.3,.42],[1.3,.483],[.9,.50]);
    geometry=turn(profile.map(([width,t])=>[width*r,t]),'y',n);
  }
  return part(root,name,geometry,material,undefined,false);
}
export function makeSuspension(parent,w,m,lod){
  const group=node(parent,w.id+' / inboard suspension');
  group.scale.x=w.side;
  const {z,side}=w;
  const linkage=createLinkage(side,z);
  const {inner,links}=linkage;
  const hardware=links.map(l=>{
    const id=l.id;
    const name=id==='pushrod'?'Titanium pushrod':id==='halfshaft'?'Driveshaft':id==='tie'?'Toe link':'A-arm';
    const knee=linkage.arms.some(a=>a.knee===l.b);
    const mesh=strut(group,lod,name,id==='pushrod'||id==='tie'?m.metal:m.graphite,l.radius,knee);
    mesh.userData.linkId=id;
    return mesh;
  });
  const rod=hardware[links.indexOf(linkage.pushrod)];
  const actuator=strut(group,lod,'Damper shaft',m.metal,.009);
  const coil=part(group,'Spring · chromium silicon',
    path(steps(lod===2?120:72,t=>[.031*cos(8*tau*t),SPRING_LENGTH*(t-.5),.031*sin(8*tau*t)]),.006,lod===2?8:5),
    m.gold,undefined,false);
  const bell=node(group,'Bell crank'),link=new Batch(bell,'Rocker');
  link.cylinder(m.metal,[0,0,0],.031,.056,'z',16);
  link.cylinder(m.gold,[0,0,0],.017,.07,'z',6);
  for(const f of [-.016,.016]){
    const b=[ROCKER_RADIUS,0,f],c=[.102*cos(1.31),.102*sin(1.31),f];
    link.rail(m.metal,[0,0,f],b,.015);link.rail(m.metal,[0,0,f],c,.015);link.rail(m.graphite,b,c,.013);
    for(const p of [b,c])link.cylinder(m.gold,p,.021,.018,'z',10);
  }
  if(lod)for(const f of [-1,1]){
    for(const [x,y] of [[ROCKER_RADIUS,0],[.102*cos(1.31),.102*sin(1.31)]]){
      link.cylinder(m.metal,[x,y,.028*f],.013,.009,'z',14);
      link.cylinder(m.graphite,[x,y,.034*f],.008,.006,'z',6);
    }
  }
  link.finish();
  const head=node(group,'Spring seat'),barrel=node(group,'Damper body'),perch=new Batch(head,'Moving perch'),sleeve=new Batch(barrel,'Sleeve');
  perch.cylinder(m.metal,[0,-.018,0],.042,.009,'y',20);
  perch.cylinder(m.graphite,[0,-.009,0],.017,.022,'y',12);
  sleeve.cylinder(m.gold,[0,.065,0],.02,.123,'y',18);
  sleeve.cylinder(m.metal,[0,.024,0],.042,.011,'y',20);
  if(lod){
    perch.cylinder(m.graphite,[0,-.029,0],.019,.015,'y',10);
    sleeve.cylinder(m.graphite,[0,.016,0],.036,.009,'y',12);
    sleeve.cylinder(m.metal,[0,.127,0],.022,.012,'y',16);
    for(let i=0;i<(lod===2?7:3);i++)sleeve.ring(m.metal,[0,.093+.004*i,0],.02,.00125,'y',14,4);
    for(let i=0;i<10;i++){
      const a=tau*i/10;
      sleeve.cylinder(m.gold,[.034*cos(a),.03,.034*sin(a)],.003,.003,'y',6);
    }
  }
  perch.finish();sleeve.finish();
  let previousSteer=null,previousHeight=null,previousX=null,previousZ=null;
  function update(){
    const p=w.assembly.position,steer=w.assembly.rotation.y;
    if(previousSteer===steer&&previousHeight===p.y&&previousX===p.x&&previousZ===p.z)return;
    previousSteer=steer;previousHeight=p.y;previousX=p.x;previousZ=p.z;
    const pose=linkage.solve(p.x,p.y,p.z,steer);
    for(let i=0;i<links.length;i++)pivot(hardware[i],links[i].a,links[i].b);
    bell.position.set(...pose.pivot);bell.rotation.z=pose.angle;
    pivot(actuator,inner,pose.springSeat);
    head.position.set(...pose.springSeat);barrel.position.set(...inner);
    for(const part of [head,barrel])part.quaternion.copy(actuator.quaternion);
    const length=actuator.scale.y;
    pivot(coil,blend(inner,pose.springSeat,INBOARD_SEAT/length),blend(inner,pose.springSeat,1-ROCKER_SEAT/length));
    coil.scale.y/=SPRING_LENGTH;
  }
  update();
  return {group,update,rod,coil,actuator,bell,head,hardware,
    get seatSpanM(){return actuator.scale.y-INBOARD_SEAT-ROCKER_SEAT;}
  };
}
