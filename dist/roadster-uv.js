// Flat pattern of the 02. x runs from the front towards the tail in mm,
// y from right to left. The deck uses bonnet station and normalised width.
// The sides continue over the shoulder at |y| = 1000. Each corner of the
// bumper shares a straight edge with the last flank station, even at LOD 0.
export const WRAP={width:5440,height:3456,cx:2620,cy:1728};
export const PANELS={
  mirror:[-520,-630,230,200],pillar:[-220,-630,430,200],
  vane:[296,-630,212,200],tip:[694,-616,248,98],
  rail:[-520,-343,1640,70],blade:[-520,540,1250,94]
};

export function paintPoint(p,x,y){
  p[3]=(x+WRAP.cx)/WRAP.width;p[4]=(y+WRAP.cy)/WRAP.height;
  return p;
}
export function sideX(s,t){
  const corner=s>1.84?(s-1.84)/.46:s< -1.84?(s+1.84)/.44:0;
  return -1000*s-160*corner*t;
}
export function paintSide(p,side,s,t){
  return paintPoint(p,sideX(s,t),side*(1000+640*t));
}
export function paintEnd(p,front,u,t){
  const w=Math.abs(u)**6;
  const x=front?-2300-(270-110*w)*t:2280+(460-300*w)*t;
  return paintPoint(p,x,1000*u+Math.sign(u)*640*w*t);
}

// A painted trim part keeps its own (u,v) chart, packed inside the unused
// glass opening. Map in place before batching. No extra mesh or attribute.
export function paintPanel(geometry,panel){
  const [x,y,w,h]=PANELS[panel],uv=geometry.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setXY(i,
    (x+w*uv.getX(i)+WRAP.cx)/WRAP.width,(y+h*uv.getY(i)+WRAP.cy)/WRAP.height);
}
