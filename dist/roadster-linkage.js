import {SEAL_OUTLINE} from './vehicle-layout.js';

// The seal follows SEAL_OUTLINE. Its round stiffener sits inboard.
export const TRAY_EDGE_RADIUS=.013;
export const TRAY_EDGES=SEAL_OUTLINE.map(([x,z])=>[
  x-Math.sign(x)*.014,-.31,z-(Math.abs(z)>1.83?Math.sign(z)*.014:0)
]);

// Shared by the visual mechanism and its geometric inspection. Coordinates
// are metres, with local +X outboard. Keep physical wheel poses independent.
export const ROD_LENGTH=.49,ROCKER_RADIUS=.127;
export const LINK_GEOMETRY=Object.freeze({
  pivotX:.39,pivotY:-.03,rockerZ:-.086,innerX:.041,innerY:.038,
  shaftX:.327,shaftY:-.063,driveLift:.128,driveInset:.061,
  tieX:.423,tieY:-.168,tieZ:.187,baseX:.373,
  upperHeight:.058,lowerHeight:-.105,upperInY:-.033,lowerInY:-.194,
  lowerBase:.159,upperBase:.173,lowerRatio:.82,upperRatio:.60,lowerBend:.104,upperBend:.134
});

export function rockerPose(lower,z){
  const {pivotX:x,pivotY:y}=LINK_GEOMETRY;
  const dx=lower[0]-x,dy=lower[1]-y,dz=lower[2]-z,d=Math.hypot(dx,dy);
  const projection=(d*d+dz*dz+ROCKER_RADIUS**2-ROD_LENGTH**2)/(2*d*ROCKER_RADIUS);
  const angle=Math.atan2(dy,dx)+Math.acos(Math.max(-1,Math.min(1,projection)));
  const joint=(a,r)=>[x+r*Math.cos(a),y+r*Math.sin(a),z];
  return {pivot:[x,y,z],eye:joint(angle,ROCKER_RADIUS),springSeat:joint(angle+1.31,.102),angle,projection};
}

// Each arm uses two straight legs around the lift unit. The rocker is
// offset behind the half-shaft and the lower arm carries its pushrod.
// The arms articulate with the prescribed upright; unlike the pushrod,
// the telescoping links do not enforce rigid lengths or a camber curve.
export function createLinkage(side,axleZ){
  const spec=LINK_GEOMETRY,rockerZ=axleZ+spec.rockerZ;
  const arms=[],links=[];
  const add=(id,a,b,radius)=>{const line={id,a,b,radius};links.push(line);return line;};
  for(const upper of [false,true])for(const sign of [-1,1]){
    const id=(upper?'upper-':'lower-')+(sign===1?'fore':'aft');
    const h=upper?spec.upperHeight:spec.lowerHeight;
    const base=[spec.baseX,upper?spec.upperInY:spec.lowerInY,axleZ+sign*(upper?spec.upperBase:spec.lowerBase)];
    const knee=[0,0,axleZ+sign*(upper?spec.upperBend:spec.lowerBend)],tip=[0,0,0];
    const radius=upper?.013:.016;
    arms.push({id,h,sign,base,knee,tip,ratio:upper?spec.upperRatio:spec.lowerRatio});
    add(id,base,knee,radius);add(id,knee,tip,radius);
  }
  const lower=arms[0].knee;
  const pushrod=add('pushrod',lower,[0,0,0],.013);
  const shaft=add('halfshaft',[spec.shaftX,spec.shaftY,axleZ],[0,0,0],.022);
  const toe=add('tie',[spec.tieX,spec.tieY,axleZ+spec.tieZ],[0,0,0],.011);
  const inner=[spec.innerX,spec.innerY,rockerZ];
  function solve(x,y,z,angle){
    const c=Math.cos(angle),s=Math.sin(angle)*side;
    const anchor=(out,inset,height,dz=0)=>{
      out[0]=x*side-inset*c+dz*s;
      out[1]=y+height;
      out[2]=z+inset*s+dz*c;
    };
    for(const {knee,base,tip,h,sign,ratio} of arms){
      anchor(tip,.119,h,sign*.015);
      for(let i=0;i<2;i++)knee[i]=base[i]+ratio*(tip[i]-base[i]);
    }
    anchor(shaft.b,spec.driveInset,spec.driveLift);
    anchor(toe.b,.111,-.017,.109);
    const pose=rockerPose(lower,rockerZ);
    pushrod.b=pose.eye;
    return pose;
  }
  return {solve,links,arms,inner,pushrod,shaft,toe};
}
