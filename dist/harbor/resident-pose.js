import {halfPi} from './mesh-kit.js';

// The demonstration keyboard is built in shop floor coordinates.
export const whiteKeyHeight=.746;
export const whiteKeyPitch=.0235;
export const handPitchSin=.25;
export const handPitchCos=Math.sqrt(1-handPitchSin**2);

// Local wrist target for the paper cups. The hand and cup lid rotate
// together so a turn of the head does not move the fingers through the cup.
export const cupWrist=[.067,-.006,-.063];
const cupTilt=.58;
const clamp=t=>Math.min(1,Math.max(0,t));
const ease=t=>t*t*(3-2*t);
const phase=(t,width)=>((t%width)+width)%width;

// The walking track is measured in metres. 'offset' is relative to the
// middle of the lane. Foot offsets are measured forwards from the pelvis.
// The support foot is stationary even for actors of different heights.
export function walkCycle(halfSpan,seed,time) {
  const step=.438+.082*((seed%23)/22);
  const length=halfSpan*2,count=1+Math.ceil(length/.568);
  const stride=length/(count-1),duration=count*step;
  const rest=1.94+(seed%13)*.24;
  const period=duration+rest,t=phase(time+seed*.5197,period*2);
  const reverse=t>=period,local=reverse?t-period:t;
  const u=Math.min(count,local/step),i=Math.floor(u),v=u-i;
  const stance=stride*Math.min(i,count-1);
  const a=Math.max(0,(i-1)*stride),b=Math.min(length,(i+1)*stride);
  const distance=(stance+a+(b-a)*v)*.5;
  const swing=a+(b-a)*ease(v),arch=Math.sin(v*Math.PI);
  const moving=i%2,dir=reverse?-1:1,offset=dir*(distance-halfSpan);
  const pivot=clamp((local-duration-rest*.24)/(1.34+(seed%4)*.057));
  const turn=dir*(halfPi+ease(pivot)*Math.PI);
  const pace=clamp(Math.min(u,count-u));
  return {offset,turn,pivot,dir,pace,
    left:(moving?swing:stance)-distance,right:(moving?stance:swing)-distance,
    liftLeft:moving ? .094*arch:0,liftRight:moving?0:.094*arch,
    toeLeft:moving ? .38*arch*Math.cos(v*Math.PI):0,
    toeRight:moving?0:.38*arch*Math.cos(v*Math.PI),
    sway:-Math.sin(u*Math.PI)*.027,up:.038*arch};
}

// Five short steps turn the walker through 180 degrees. Each foot stays
// fixed in local floor space while the other is in swing. Angles here are
// relative to the moving pelvis.
function pivotStep(gait,side){
  if(!gait||gait.pivot<=0||gait.pivot>=1)return {yaw:0,lift:0};
  const q=gait.pivot*5;
  const lead=side===gait.dir;
  const index=lead?Math.floor(q/2)*2:Math.floor((q+1)/2)*2-1;
  const a=clamp((index-1)*.25),b=clamp((index+1)*.25);
  const u=clamp(q-index),heading=a+(b-a)*ease(u);
  return {yaw:gait.dir*(heading-ease(gait.pivot))*Math.PI,lift:Math.sin(Math.PI*u)*.046};
}

function gesture(clock,period,start,end){
  const t=phase(clock,period);
  return ease(clamp((t-start)*1.67))*ease(clamp((end-t)*1.36));
}

// Link A ends at the elbow/knee, B at the wrist/ankle. The pole vector
// defines a preferred bend direction orthogonalised against the reach.
function hinge(a,b,start,end,px,py,pz){
  const x=end[0]-start[0],y=end[1]-start[1],z=end[2]-start[2];
  const d2=x*x+y*y+z*z,t=.5+.5*(a*a-b*b)/d2;
  const projection=(x*px+y*py+z*pz)/d2;
  px-=x*projection;py-=y*projection;pz-=z*projection;
  const bend=Math.sqrt(Math.max(0,a*a-d2*t*t)/Math.max(1e-8,px*px+py*py+pz*pz));
  return [start[0]+x*t+px*bend,start[1]+y*t+py*bend,start[2]+z*t+pz*bend];
}

// A compact palette of rigid local frames. Long bones run up the local
// Y axis. The final rotation places the whole pose in its storefront.
// Torso 0, head 1, then two six-frame chains (upper arm, forearm,
// hand, thigh, shin, shoe). Props use 14 and foot penumbrae use 15–16.
// residents-mesh.js assigns this same order to the source vertices.
export function pose(palette,person,time,seat,handDepth){
  const {seed,walk,origin,yaw,heading,action,role}=person;
  const seated=action==='seated',serving=action==='serve',pianist=role==='pianist';
  const reading=role==='reader'||role==='book';
  const gait=walk?walkCycle(walk,seed,time):null;
  const offset=gait?.offset||0,angle=yaw+heading+(gait?.turn||0);
  const scale=seated?1:.914+(seed%73)/491;
  const sn=Math.sin(angle),cs=Math.cos(angle);
  const ax=origin[0]+offset*Math.cos(yaw),az=origin[2]-offset*Math.sin(yaw);
  function frame(id,p,xx,xy,xz,yx,yy,yz,zx,zy,zz){
    const i=id*12;
    palette[i]=cs*xx+sn*xz;palette[i+1]=cs*yx+sn*yz;palette[i+2]=cs*zx+sn*zz;
    palette[i+3]=ax+scale*(p[0]*cs+p[2]*sn);
    palette[i+4]=xy;palette[i+5]=yy;palette[i+6]=zy;palette[i+7]=origin[1]+scale*p[1];
    palette[i+8]=cs*xz-sn*xx;palette[i+9]=cs*yz-sn*yx;palette[i+10]=cs*zz-sn*zx;
    palette[i+11]=az+scale*(p[2]*cs-p[0]*sn);
  }
  function turn(id,x,y,z,bearing=0,pitch=0,roll=0){
    const c=Math.cos(bearing),s=Math.sin(bearing),b=Math.sin(pitch),a=Math.cos(pitch);
    const r=Math.cos(roll),q=Math.sin(roll);
    frame(id,[x,y,z],r*c+q*s*b,q*a,-r*s+q*c*b,r*s*b-c*q,r*a,r*c*b+s*q,s*a,-b,c*a);
  }
  function segment(id,from,to,length){
    const x=to[0]-from[0],y=to[1]-from[1],z=to[2]-from[2];
    const h=Math.sqrt(y*y+z*z)||1e-9,d=Math.sqrt(x*x+h*h);
    frame(id,from,h/d,-x*y/(h*d),-x*z/(h*d),x/length,y/length,z/length,0,-z/h,y/h);
  }

  const pulse=time*(.83+seed%7*.057)+seed,breath=.003*Math.sin(pulse*1.81);
  const beat=time+(person.cue??seed*.137);
  const shift=Math.sin(pulse*.61),glance=Math.sin(pulse*.87);
  const chat=person.motion==='talk',listen=person.motion==='listen';
  const checking=role==='guest'&&!walk&&!seated&&!serving&&!chat&&!listen&&seed%3!==1?
    gesture(beat,8.57+seed%5,.62,3.76):0;
  const board=reading?gesture(beat,7.41+seed%3,.34,2.862):0;
  const offer=gesture(beat,8.77,.52,2.89),nod=gesture(beat,8.77,2.82,5.37);
  const answer=(chat?offer:listen?nod:0);
  const sip=role==='drinker'?gesture(beat,10.4,2.52,5.03):0;
  const reach=serving?gesture(beat,5.77+(seed%4)*.39,.08,3.15):0;
  const sway=gait?.sway??(seated ? .008:.026)*shift;
  const roll=gait?gait.sway*1.6:seated ? .032*glance:.047*shift;
  let lean=.016+.029*answer;
  if(pianist)lean=.123+.016*shift;
  else if(reading)lean=.107;
  else if(seated)lean=.073;
  else if(serving)lean=.06+.065*reach;
  else if(walk)lean=.038;
  let hip=gait ? .961+gait.pace*(-.051+gait.up):.961;
  if(seated){
    // Match the lowest transformed seat ring to the support at 461 mm.
    // Both legs are then solved between that hip and the planted heels.
    const a=Math.sin(roll)*Math.cos(lean),b=Math.cos(roll)*Math.cos(lean),c=-Math.sin(lean);
    let bottom=0;
    for(let v=0;v<seat.length;v+=3)bottom=Math.min(bottom,a*seat[v]+b*seat[v+1]+c*seat[v+2]);
    hip=.461-bottom-breath;
  }
  const twist=gait?(gait.right-gait.left)*.219:(chat||listen ? .073:.048)*glance;
  const headYaw=reading ? .09+.062*glance-.246*board:chat||listen ? .08*glance:
    gait ? .17*Math.sin(pulse*.66):.31*glance+.078*Math.sin(pulse*1.81);
  let tilt=.042+.035*Math.sin(pulse*1.32);
  if(pianist)tilt=.273+.041*Math.sin(beat*7.91);
  else if(reading)tilt=.378+.046*shift-.469*board;
  else if(checking)tilt+=.411*checking;
  else if(serving)tilt+=.24*reach+.052;
  else if(chat||listen)tilt+=.087*(chat?nod:offer)*Math.sin(beat*6.46);
  else if(sip)tilt-=.143*sip;
  const rootY=hip+breath;
  const headY=rootY+.681-.33*lean*lean,headZ=.025+lean*.637;
  turn(0,sway,rootY,0,twist,lean,roll);
  turn(1,sway-roll*.585,headY,headZ,headYaw,tilt,roll*.72);

  // Hand props and their grip targets share one frame. Table and counter
  // heights are in scene metres, personal items follow the wearer's scale.
  const cupYaw=headYaw*sip;
  let grip=null;
  if(role==='reader'||role==='book'){
    const wide=role==='book';
    grip=[wide?0:.122,hip+(wide ? .258:.337)+.018*glance-.043*board,.39];
    turn(14,...grip,wide ? .023:.21,wide ? .93:.58);
  }else if(role==='caller'){
    grip=[sway-roll*.585+.096*Math.cos(headYaw),headY-.021,headZ-.096*Math.sin(headYaw)];
    turn(14,...grip,headYaw+halfPi,-.052);
  }else if(role==='drinker'){
    // The mouth sits 63 mm below the head frame at 108 mm depth. The
    // near rim of a tilted lid is 81 mm behind and 38 mm above its grip.
    const a=Math.cos(tilt),b=Math.sin(tilt),depth=.108*a-.063*b+.082;
    const x=sway-roll*.585+Math.sin(headYaw)*depth;
    const y=headY-.063*a-.108*b-.038;
    const z=headZ+Math.cos(headYaw)*depth;
    grip=[.158+(x-.158)*sip,hip+.246+(y-hip-.246)*sip,.36+(z-.36)*sip];
    turn(14,...grip,cupYaw,-cupTilt*sip);
  }else if(role==='runner'){
    grip=[0,hip+.183,.334];
    turn(14,...grip,twist*.43);
  }else if(role==='chef'||role==='barista'){
    grip=[.112*Math.sin(beat*1.38),1.203/scale+.069*(1-reach),.334+.131*reach];
    turn(14,...grip);
  }else if(role==='courier'){
    grip=[0,hip+.23,.287+.054*reach];
    turn(14,...grip,twist*.51);
  }else if(role==='traveler'){
    grip=[.346,.883,-.144];
    turn(14,.346,0,-.176);
  }else if(role==='florist'){
    grip=[.068,hip+.196,.361];
    turn(14,...grip,-.06,-.247+.14*reach);
  }else turn(14,0,hip+.173,0);

  for(let i=0;i<2;i++){
    const id=2+6*i,s=i?1:-1;
    // Step targets include no body scaling. Otherwise short and tall
    // pedestrians slide backwards or forwards during the support phase.
    const pivot=pivotStep(gait,s);
    const z=seated ? .461:(gait?(i?gait.right:gait.left)/scale:s*(.066+.024*Math.sin(seed)));
    const lift=(gait?(i?gait.liftRight:gait.liftLeft):0)+pivot.lift;
    const toe=gait?(i?gait.toeRight:gait.toeLeft):0;
    const spread=walk ? .097:.104+.018*Math.cos(seed);
    const fx=s*spread*Math.cos(pivot.yaw),fz=z-s*spread*Math.sin(pivot.yaw);
    const heel=[fx,.088+lift,fz],pelvis=[s*.089+sway,hip,0];
    const knee=hinge(.444,.443,pelvis,heel,s*.137,0,1);
    segment(id+3,knee,pelvis,.444);
    segment(id+4,heel,knee,.443);
    const footYaw=pivot.yaw+s*(walk ? .041:.127);
    turn(id+5,fx,lift,fz,footYaw,toe);
    turn(15+i,fx,0,fz,footYaw);

    const shoulder=[sway+s*.18*Math.cos(twist)-roll*.431,rootY+.449+s*.18*roll,lean*.448-s*.18*Math.sin(twist)];
    let x=s*.221+sway,y=hip-.084,zHand=.07+.021*glance;
    let handYaw=0,handPitch=.147;
    if(gait){
      const swing=-.768*z;
      zHand+=swing;y+=swing*swing*1.67;
      handPitch=.19+swing*1.05;
    }else if(seated){
      x=s*.14;y=hip+.062;zHand=.342;handPitch=1.32;
    }
    if(pianist){
      // The left hand outlines roots, the right travels twice as quickly.
      // Lift between white keys and settle over the next note.
      const phrase=s>0?[0,2,3,2]:[0,2,4,5,3,1,2,1];
      const u=phase(beat*(s>0?1.663:3.326),phrase.length),note=Math.floor(u);
      const v=clamp((u-note-.169)/.756),next=phrase[(note+1)%phrase.length];
      x=s*(4.5+phrase[note]+(next-phrase[note])*ease(v))*whiteKeyPitch;
      y=whiteKeyHeight+handDepth+.032*Math.sin(v*Math.PI);
      zHand=.294+.014*glance;
    }else if(role==='book'||(role==='reader'&&s>0)){
      x=grip[0]+s*(role==='book' ? .161:.061);
      y=grip[1]-.067;zHand=grip[2]-.016;
      handPitch=2.47;handYaw=-s*.27;
    }else if(role==='caller'&&s>0){
      const c=Math.cos(headYaw),d=Math.sin(headYaw);
      x=grip[0]+.038*c+.045*d;y=grip[1]-.075;zHand=grip[2]+.045*c-.038*d;
      handPitch=3.59;handYaw=headYaw-.32;
    }else if((role==='barista'||role==='drinker')&&s>0){
      const [u,v,w]=cupWrist,c=Math.cos(cupYaw),d=Math.sin(cupYaw);
      const a=Math.cos(cupTilt*sip),b=Math.sin(cupTilt*sip),depth=w*a-v*b;
      x=grip[0]+u*c+depth*d;y=grip[1]+v*a+w*b;zHand=grip[2]+depth*c-u*d;
      handPitch=halfPi+cupTilt*sip;handYaw=cupYaw;
    }else if(role==='chef'||role==='runner'||role==='courier'||role==='florist'){
      x=grip[0]+s*(role==='chef' ? .127:role==='courier'||role==='runner' ? .195:.066);
      y=grip[1]-(role==='courier' ? .081:.011);zHand=grip[2]-.067;
      handPitch=1.71;handYaw=-s*.25;
    }else if(role==='traveler'&&s>0){
      [x,y,zHand]=grip;y+=.068;handPitch=-.35;
    }else if(serving){
      x=s*(.171+.073*Math.cos(beat*2.13));
      y=role==='barista'?(1.21+.024*shift)/scale:1.157/scale+.057*shift;
      zHand=.329+.098*reach;handPitch=role==='barista'?1.352:1.12;
    }else if(checking&&s>0){
      x-=.18*checking;y+=.29*checking;zHand+=.278*checking;
      handPitch+=1.497*checking;handYaw=-.945*checking;
    }else if((chat||listen)&&s===(role==='drinker'||seed%2===0?-1:1)){
      const k=answer*(.91+.09*Math.cos(beat*4.11));
      x+=s*.064*k;y+=k*(seated ? .266:.41);zHand+=k*(seated?-.117:.311);
      handPitch+=k*(seated ? .36:1.72);handYaw=-s*.12;
    }
    const wrist=[x,y,zHand];
    const call=role==='caller'&&s>0;
    const elbow=hinge(.308,.27,shoulder,wrist,.274*s,-1,call?1:-.51);
    segment(id,elbow,shoulder,.308);
    segment(id+1,wrist,elbow,.27);
    if(pianist){
      frame(id+2,wrist,0,s*handPitchCos,s*handPitchSin,0,handPitchSin,-handPitchCos,-s,0,0);
    }else turn(id+2,x,y,zHand,handYaw,-handPitch);
  }
  return scale;
}
