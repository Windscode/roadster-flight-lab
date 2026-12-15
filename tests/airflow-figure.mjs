// The figure uses a separate display raster. The measurements in the
// table come from the sub-millimetre union in the audit, not this path.
import {setupProjection,silhouette,PLANES,centreSection} from './vehicle-projection.mjs';

function simplify(points,a=0,b=points.length-1){
  const [x,y]=points[a],dx=points[b][0]-x,dy=points[b][1]-y;
  let far=.65**2,cut;
  for(let i=a+1;i<b;i++){
    const u=points[i][0]-x,v=points[i][1]-y;
    const t=Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy||1)));
    const d=(u-t*dx)**2+(v-t*dy)**2;
    if(d>far){cut=i;far=d;}
  }
  return cut?simplify(points,a,cut).concat(simplify(points,cut,b)):[points[a]];
}

// Trace exposed cell edges and keep cut-outs via even-odd fill. The
// display-only simplification removes staircase detail below 0.65 cells.
function contour({mask,width:w,height:h,ox,oy}){
  const edges=new Map(),stride=w+1;
  function add(a,b){
    if(!edges.has(a))edges.set(a,[]);
    edges.get(a).push(b);
  }
  for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){
    const k=j*w+i,a=j*stride+i;
    if(!mask[k])continue;
    if(!mask[k-w])add(a,a+1);
    if(!mask[k+1])add(a+1,a+stride+1);
    if(!mask[k+w])add(a+stride+1,a+stride);
    if(!mask[k-1])add(a+stride,a);
  }
  let path='';
  for(const start of edges.keys())while(edges.get(start).length){
    let k=start;
    const points=[];
    do{
      points.push([k%stride+ox-.5,Math.floor(k/stride)+oy-.5]);
      k=edges.get(k).pop();
    }while(k!==start);
    points.push(points[0]);
    const reduced=simplify(points);
    if(reduced.length<3)continue;
    path+='M'+reduced[0]+'l';
    for(let i=1;i<reduced.length;i++){
      const [x,y]=reduced[i-1],[u,v]=reduced[i];
      path+=(i>1?' ':'')+(u-x)+','+(v-y);
    }
    path+='Z';
  }
  return path;
}

export function vehicleFigure({rows},language='zh-CN'){
  const en=language==='en',tr=(cn,english)=>en?english:cn;
  const ink='#132f45',muted='#496377',accent='#006d71',wing='#ea7844',line='#c8d6de';
  const paper='#f6f9fa',scale=120,dpi=240,parts=[];
  const put=s=>parts.push(s);
  const label=(x,y,value,size=19,fill=ink,anchor='start',weight=400)=>
    put(`<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" text-anchor="${anchor}" font-weight="${weight}">${value}</text>`);
  const rule=(d,stroke=line,extra='')=>put(`<path d="${d}" stroke="${stroke}" fill="none" ${extra}/>`);
  const fmt=n=>n.toFixed(3);
  const m=setupProjection();
  m.pose(1);
  put('<svg xmlns="http://www.w3.org/2000/svg" xml:lang="'+language+'" width="1200" height="940" viewBox="0 0 1200 940" role="img" aria-labelledby="title desc">');
  const title=tr('车体投影与尾翼截面','Vehicle silhouettes and wing section');
  const description=tr('比较收翼和展翼时的投影面积和模型阻力面积。橙色是单独投影的尾翼。',
    'Projected areas and model drag areas with the wing stowed and fully deployed. Orange shows the wing in isolation.');
  put('<title id="title">Roadster · '+title+'</title><desc id="desc">'+description+'</desc>');
  put(`<rect width="1200" height="940" fill="${paper}"/><g font-family="Arial, Microsoft YaHei, PingFang SC, sans-serif">`);
  label(40,51,title,32,ink,'start',700);
  label(1160,46,'ROADSTER  /  AERODYNAMICS',18,muted,'end',700);
  label(40,86,tr('原厂构型 · 尾翼全展 · 三视图同一比例 · 主要部件分层投影','Stock car · Full deployment · Same scale in all three views'),19,muted);
  put(`<rect x="735" y="72" width="18" height="14" fill="${wing}"/>`);
  label(765,86,tr('单独投影的尾翼，含与车身重叠的部分','Wing projection includes hidden areas'),19,muted);
  rule('M40 107H1160M40 365H1160M40 695H1160M717 107V695');
  function view(name,x,y){
    const group=material=>m.meshes.filter(o=>o.material===m.car.materials[material]);
    const details=name==='side'?[[group('rubber'),'#31526a'],[group('alloy'),'#91aabd']]:
      [[group('lens'),'#91aabd']];
    for(const [meshes,color] of [[m.meshes,ink],[group('glass'),'#52738b'],...details,[m.wing,wing]]){
      const d=contour(silhouette(m.view(PLANES[name],meshes),dpi));
      put(`<path transform="translate(${x} ${y}) scale(${scale/dpi} ${-scale/dpi})" fill="${color}" fill-rule="evenodd" d="${d}"/>`);
    }
  }
  label(40,143,tr('侧面   ZY','Side   ZY'),21,accent,'start',700);
  label(751,143,tr('正面   XY','Front   XY'),21,accent,'start',700);
  label(40,397,tr('俯视   ZX','Top   ZX'),21,accent,'start',700);
  label(680,143,tr('车头向右   +Z','Forward   +Z'),17,muted,'end');
  rule('M48 344H682M755 344H1155');
  view('side',360,272);view('front',948,272);view('top',360,546);
  rule('M560 388v10h120v-10',muted,'stroke-width="2"');
  label(620,389,'1 m',16,muted,'middle');
  label(751,397,tr('中剖面   X = 0','Centre section   X = 0'),21,accent,'start',700);
  label(1160,397,tr('局部放大','Enlarged'),17,muted,'end');
  const {points,outline,chordAngleDeg,frontMinusRearM}=centreSection(m.foil);
  const x=783,y=478,mag=1400;
  const loc=([u,v])=>[+(x+mag*(u-points[0][0])).toFixed(1),+(y-mag*(v-points[0][1])).toFixed(1)];
  const [a,b]=loc(points.at(-1));
  rule(`M${x} ${y}H${a+16}M${a} ${y}V${b}`,muted,'stroke-dasharray="6 5"');
  put(`<path d="M${outline.map(loc).join(' ')}Z" fill="${wing}"/>`);
  rule(`M${x} ${y}L${a} ${b}`,ink,'stroke-width="2"');
  label(x,460,tr('后缘','Trailing edge'),18,muted);
  label(en?a-18:a,604,tr('前缘','Leading edge'),18,muted,'middle');
  label(1150,465,tr('水平参考','Horizontal'),16,muted,'end');
  label(755,637,tr('弦线倾角   ','Chord angle   ')+chordAngleDeg.toFixed(2)+'°',23,ink,'start',700);
  label(755,670,tr('前缘低于后缘   ','Leading edge sits ')+(-frontMinusRearM*1000).toFixed(1)+tr(' mm',' mm lower'),20,muted);
  const columns=[40,257,445,649,849,1005,1160];
  const row=(y,data,color=ink,weight=400)=>data.forEach((v,i)=>label(columns[i],y,v,19,color,i?'end':'start',weight));
  row(735,en?['View','A stowed','A deployed','CdA stowed','CdA deployed','Cd stowed','Cd deployed']:['投影','收起 A','全展 A','收起 CdA','全展 CdA','收起 Cd','全展 Cd'],muted,700);
  for(const [i,key] of ['front','side','top'].entries()){
    const pair=[rows[0][key],rows[2][key]],line=[(en?['Front','Side','Top']:['正面','侧面','俯视'])[i]];
    for(const f of ['areaM2','dragAreaM2','CdOnSilhouette'])line.push(...pair.map(r=>fmt(r[f])));
    row(773+38*i,line,i?ink:accent,i?400:700);
  }
  rule('M40 750H1160M40 869H1160');
  label(40,911,tr('A 为几何并集面积，CdA 为模型阻力面积（均为 m²）。Cd 由两者相除，未做风洞标定。',
    'A is projected area. CdA is model drag area. Both use m². Cd = CdA / A. No wind tunnel calibration.'),19,muted);
  put('</g></svg>');
  m.dispose();
  return parts.join('\n')+'\n';
}
