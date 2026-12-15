import * as T from '../vendor/three.module.js';
import {rng,TAU} from './mesh-kit.js';

// A single original print run. Numbered shop and wayfinding marks stay in the
// world at metre scale in both languages. Runtime labels never fetch web fonts.
const shops=[
  ['织桥夜市','WEAVE MARKET','#fb6741','#291c24'],
  ['远海通信','SOUNDWAVE','#5ee8ec','#132e45'],
  ['茶日','CHA / RI','#cff66c','#133833'],
  ['晴空列车','CIRRUS RAIL','#fff1d3','#c63b24'],
  ['小满面馆','MILL NOODLES','#e44d27','#ffdfaa'],
  ['湛蓝潜水','TIDELINE','#83c9ff','#102658'],
  ['风洞仪器','FLOW LAB','#f6f8ec','#1c6b79'],
  ['熔点工场','MELT WORKS','#f1d467','#232225'],
  ['浅滩咖啡','SHOAL COFFEE','#22162f','#daa573'],
  ['汐月酒店','LUNA HOTEL','#ffc494','#661c41'],
  ['极光放映','AURORA CINEMA','#ff9bc9','#281551'],
  ['昼夜联络','24H RELAY','#efefdb','#086850'],
  ['七弦唱片','SEVEN RECORDS','#ffd29e','#431932'],
  ['飞轮机电','FLYWHEEL','#4ee5cf','#172629'],
  ['白鹭药房','CRANE PHARMACY','#154338','#8deddc'],
  ['慢行书房','PALM BOOKS','#eef3e3','#033e5e'],
  ['云端观测','SKY WATCH','#9ac1ff','#17233a'],
  ['渡船码头','FERRY OFFICE','#203139','#ffbe58'],
  ['光桥照相','IMAGE BRIDGE','#b1f8ff','#233948'],
  ['港湾花店','BAY FLORA','#f6c8de','#25534a'],
  ['织桥新报','WQ / DAILY','#ffd9a6','#512a26'],
  ['新港快运','PORT EXPRESS','#ff572e','#231827'],
  ['磁轨数据','MAGNETIC','#a0e5ff','#2b2952'],
  ['赤霞食堂','SUNSET DINER','#ff6249','#31191d']
];
const stations=[
 ['织桥街','WEAVE QUARTER','01','#ff683c'],
 ['交换厅','THE EXCHANGE','⇆','#57f0dc'],
 ['环城高架','CROSS CITY','↔','#ffd174'],
 ['中央横街','CENTRAL AVENUE','↰','#8ed9ff'],
 ['机造里','FOUNDRY ROW','02','#ffae2e'],
 ['上城议庭','SKY FORUM','03','#8ce9cf'],
 ['南岸水庭','SOUTH QUAY','04','#57e1fd'],
 ['潮汐广场','TIDAL PLAZA','05','#ffa38f'],
 ['穹顶植物园','BOTANICAL','06','#c5f491'],
 ['车辆试验中心','ROADSTER  /  FIELD TEST','07','#fc5823'],
 ['空中长廊','SKYWAY','08','#b4d8ff'],
 ['山脊环线','EAST RIDGE','09','#a5f3b4'],
 ['进港维护','SERVICE BAY','M2','#ffbe43'],
 ['城界','CITY LIMIT','!','#ff5d39'],
 ['减速','SLOW  /  GIVE WAY','30','#fff6bc'],
 ['西侧入口','FORUM WEST','↱','#f7cf9c'],
 ['第一货场','FREIGHT TERMINAL',' A','#ff6337'],
 ['鸣沙仓库','DUNE LOGISTICS',' B','#ffac50'],
 ['轨道休整','RAIL WORKS',' C','#f4d74b'],
 ['出发层','DEPARTURES','↑','#87d1ff'],
 ['到达层','ARRIVALS','↓','#79f3c7'],
 ['南岸联络道','SOUTH LINK','↗','#75caff'],
 ['测试跑道','RUNWAY  /  KEEP CLEAR','↑','#ffb03c'],
 ['停车区','PARKING','P','#5cbbfc']
];
const colors=['#42ecf0','#ff5e40','#f6ac45','#d76eee','#baff5a','#ceddff','#fa658d','#50f4bc'];
const names=['TIDE','PULSE','KITE','ORBIT','FLUX','WAVE','NOVA','DRIFT'];
const labels=['南岸潮讯','声波放送','向风而行','环线夜航','流变材料','碧海之上','夏日祭典','海岸巡游'];

function font(g,txt,x,y,size,max,color,weight=700,align='left') {
  g.fillStyle=color;
  g.font=weight+' '+size+'px Arial, "Microsoft YaHei", "PingFang SC", sans-serif';
  g.textAlign=align;g.textBaseline='middle';
  g.fillText(txt,x,y,max);
}
function rect(g,x,y,w,h,color) {g.fillStyle=color;g.fillRect(x,y,w,h);}
function disc(g,x,y,r,color) {g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();}
function line(g,pts,width,color) {
  g.strokeStyle=color;g.lineWidth=width;
  g.beginPath();for(const [x,y] of pts)g.lineTo(x,y);
  g.stroke();
}
const glyphs=[0,1,2,3,4,0,5,3,4,2,3,1,1,3,2,5,5,0,5,2,3,3,1,4];
function symbol(g,shop,x,y,s,fg,bg) {
  const id=glyphs[shop];
  g.save();g.translate(x,y);g.scale(s,s);g.lineJoin='round';
  if(id%6===0) {
    for(let j=-1;j<=1;j++)line(g,[[-40,j*21+9],[-12,j*21-10],[12,j*21+10],[40,j*21-9]],9,fg);
  } else if(id%6===1) {
    disc(g,0,0,38,fg);disc(g,0,0,28,bg);
    for(let j=-2;j<=2;j++)rect(g,j*9-2,-21+Math.abs(j)*6,5,42-Math.abs(j)*12,fg);
  } else if(id%6===2) {
    for(let j=0;j<6;j++){g.rotate(TAU/6);disc(g,0,22,15,fg);}
    disc(g,0,0,14,bg);
  } else if(id%6===3) {
    g.rotate(-.32);for(let j=-1;j<=1;j++)line(g,[[-39,j*20],[39,j*20]],13,fg);
    line(g,[[-50,37],[20,-37]],12,bg);
  } else if(id%6===4) {
    disc(g,0,8,34,fg);rect(g,-40,-34,80,36,bg);
    for(let j=-1;j<=1;j++)line(g,[[j*16,-6],[j*16-4,-17],[j*16+3,-29]],6,fg);
    line(g,[[-27,38],[27,38]],6,fg);
  } else {
    line(g,[[-39,29],[0,-36],[39,29],[-39,29]],8,fg);disc(g,0,7,9,fg);
  }
  g.restore();
}
function shop(g,i) {
  const [cn,en,fg,bg]=shops[i];
  rect(g,0,0,512,128,bg);symbol(g,i,66,63,1.1,fg,bg);
  if(i%3===0){
    font(g,en,119,47,46,367,fg,900);
    font(g,[...cn].join('   '),121,94,25,297,fg);
    rect(g,389,92,93,4,fg);
  }else{
    font(g,[...cn].join(' '),117,47,53,316,fg,i%2?900:600);
    font(g,en,120,95,24,314,fg,700);
    font(g,String(i+1).padStart(2,'0'),479,94,22,50,fg,900,'right');
  }
  rect(g,12,10,4,108,fg);rect(g,496,10,4,108,fg);
}
// The deck edge is 38 cm high. Split the bilingual departure boards at
// its lower arris. From the street, the second line reads on the soffit.
function header(g,i){
  const [cn,en,icon,accent]=stations[i];
  const bg='#0a1929',paper='#f1fbff';
  rect(g,0,0,512,128,bg);
  rect(g,4,2,75,44,accent);
  font(g,icon,42,24,39,64,bg,900,'center');
  font(g,[...cn].join('    '),277,24,39,365,paper,900,'center');
  for(const x of [472,483,494])rect(g,x,6,6,36,accent);
  font(g,en,256,88,52,450,accent,900,'center');
  for(const x of [7,497])rect(g,x,60,8,56,paper);
}
function wayfinding(g,i) {
  const [cn,en,icon,accent]=stations[i];
  rect(g,0,0,512,128,'#0c1d2a');rect(g,10,9,105,110,accent);
  font(g,icon,63,65,66,89,'#071821',900,'center');
  font(g,[...cn].join(' '),139,46,47,344,'#f0f9fa',700);
  font(g,en,142,94,25,347,accent,800);
  for(let k=0;k<3;k++)rect(g,477+k*6,16,3,30,accent);
}
// The direction is in the driver's frame, with positive vehicle X to the left.
export const directions=[
  [3,'left',40],[4,'left',45],[21,'left',39],[0,'left',41],
  [0,'right',39],[3,'right',42],[4,'right',50],[15,'right',40]
];
function advance(g,i){
  const [id,turn,metres]=directions[i],[cn,en,,color]=stations[id];
  const bg='#091c2b',paper='#edf5ef';
  if(i===0){
    rect(g,0,0,512,48,bg);rect(g,4,2,75,44,color);
    line(g,[[60,39],[60,20],[50,15],[20,15]],7,bg);
    line(g,[[32,5],[20,15],[32,25]],6,bg);
    font(g,[...cn].join('  '),242,24,40,280,paper,900,'center');
    font(g,metres+' m',447,24,39,104,color,900,'center');
    return;
  }
  rect(g,0,0,512,128,bg);rect(g,3,3,506,122,color);rect(g,6,6,500,116,bg);
  rect(g,10,10,110,108,color);
  g.save();g.translate(65,63);g.scale(turn==='right'?-1:1,1);
  g.lineJoin='round';
  line(g,[[22,42],[22,8],[1,-13],[-32,-13]],14,bg);
  line(g,[[-11,-39],[-36,-13],[-11,13]],14,bg);
  g.restore();
  font(g,[...cn].join(' '),139,47,43,241,paper,900);
  font(g,en,141,94,24,262,color,700);
  if(metres){
    font(g,String(metres),468,53,55,81,paper,900,'right');
    font(g,'m',469,64,27,29,paper);
    rect(g,400,94,91,4,color);
  }
}
function vertical(g,i) {
  const [cn,en,fg,bg]=shops[i];
  rect(g,0,0,128,640,bg);
  rect(g,6,6,116,628,fg);rect(g,10,10,108,620,bg);
  symbol(g,i,64,70,1,fg,bg);
  const rows=[...cn];
  for(let j=0;j<rows.length;j++)font(g,rows[j],64,140+416*(j+.5)/rows.length,81,94,fg,900,'center');
  font(g,en.split(' ')[0],64,591,24,93,fg,800,'center');
  rect(g,23,123,82,4,fg);
}
function poster(g,i) {
  const bg=['#003448','#541527','#3b2235','#2c2057','#0c403f','#0a3264','#711938','#16373c'][i],accent=colors[i];
  rect(g,0,0,256,512,bg);
  const grad=g.createLinearGradient(0,50,120,408);
  grad.addColorStop(0,bg);grad.addColorStop(.74,accent);grad.addColorStop(1,bg);
  rect(g,0,0,256,512,grad);
  const r=rng(581+i);
  if(i%4===0) {
    disc(g,145,226,85,'#ffebcd');
    for(let k=0;k<46;k++){
      const wave=[];for(let j=-1;j<31;j++)wave.push([j*10,199+k*4+Math.sin(j*.4+k*.14)*17+Math.cos(j*.24-k*.15)*11]);
      line(g,wave,3,k%3?bg:accent);
    }
  } else if(i%4===1){
    disc(g,119,240,99,bg);
    for(let k=0;k<29;k++){
      const wave=[];for(let j=0;j<41;j++)wave.push([9+6*j,160+5.7*k+Math.sin(j*.39+k*.11)*43*Math.sin(TAU*j/80)**3]);
      line(g,wave,1.8,'#fff2d9');
    }
  } else if(i%4===2) {
    for(let j=0;j<14;j++){
      const x=r()*260,y=r()*460;
      line(g,[[x,y],[x+50,y-30],[x+84,y-14]],3,bg);
    }
    g.save();g.translate(129,249);g.rotate(.51);
    g.beginPath();g.moveTo(0,-130);g.lineTo(-88,105);g.lineTo(0,60);g.lineTo(88,105);g.closePath();g.fillStyle='#fff8e4';g.fill();
    line(g,[[0,-124],[0,63]],4,bg);g.restore();
  } else {
    disc(g,113,244,92,bg);disc(g,134,217,71,accent);
    for(let j=0;j<120;j++)disc(g,r()*260,r()*460,1.2*r(),'#fff6eb');
    for(let j=0;j<4;j++){g.beginPath();g.ellipse(120,240,155,22+5*j,-.6,0,TAU);g.strokeStyle='#f6dacb';g.lineWidth=2;g.stroke();}
  }
  font(g,'VESPER    /    20'+String(50+i),20,27,14,214,'#f9eed2',700);
  font(g,names[i],14,81,67,222,'#fff7e8',900);
  font(g,[...labels[i]].join(' '),128,427,31,216,'#ffffff',800,'center');
  rect(g,22,462,210,3,'#fff4eb');font(g,'0'+i+'  /  CITY PROGRAM',21,484,15,213,'#ffffff',800);
}
// The narrow final row of the atlas holds details that read at walking speed.
function machine(g,id) {
  const color=['#ef633b','#70ece3','#ffa95c','#f8d998','#f7ca4e','#cffdb4','#f36d51','#94bdc7'][id];
  const paper=id===2||id===3,ink=paper?'#edd8b3':'#112132',text=paper?'#2e1813':color;
  rect(g,0,0,128,128,ink);
  if(id===7) {
    disc(g,64,64,55,'#425060');disc(g,64,64,51,'#111721');
    g.save();g.translate(64,64);
    for(let j=0;j<9;j++) {
      g.rotate(TAU/9);
      g.beginPath();g.moveTo(-3,7);g.quadraticCurveTo(-3,37,-21,41);
      g.quadraticCurveTo(-9,58,6,44);g.lineTo(3,7);g.fillStyle='#647481';g.fill();
    }
    g.restore();
    for(let j=1;j<6;j++){g.beginPath();g.arc(64,64,j*10,0,TAU);g.strokeStyle='#313b46';g.lineWidth=2;g.stroke();}
    disc(g,64,64,10,'#253443');return;
  }
  if(id===4){
    rect(g,0,0,128,128,'#fbb228');
    for(let i=0;i<2;i++)for(let j=0;j<7;j++)line(g,[[17*j,118*i],[17*j+11,118*i+12]],8,ink);
    symbol(g,6,32,56,.48,ink,color);font(g,'HV',62,55,33,62,ink,900);
    font(g,'高压设备',10,94,23,108,ink);return;
  }
  font(g,['START','TICKET','手打拉麵','本日精选','','ID-01','ZONE 3'][id],8,16,20,108,text,900);
  rect(g,8,31,111,2,text);
  if(paper){
    for(let i=0;i<4;i++){
      font(g,[['豚骨面','炸虾饭','担担面','冷泡茶'],['海盐拿铁','手冲咖啡','红茶吐司','椰奶卷']][id-2][i],8,47+i*22,14,80,text,600);
      font(g,String(26-i*3),119,47+i*22,14,31,'#8f321f',800,'right');
    }
  }else{
    const rand=rng(423+id);
    for(let j=0;j<10;j++)rect(g,8,43+j*5,24+rand()*76,3,text);
    font(g,'ORBIT  /  '+id+'4',8,110,14,111,'#edefdd');
  }
}
function concourse(g,index) {
  const colors=['#47e0dd','#feb66e','#c1ee96','#ff7057'],c=colors[index];
  rect(g,0,0,512,128,'#101c2a');
  if(index===0||index===1){
    font(g,index?'候车区  •  B':'轨道  /  A',16,21,28,198,c,850);
    font(g,index?'NORTHBOUND':'SOUTHBOUND',480,21,15,208,'#cadad8',800,'right');
    const stations=index?['织桥街','交换厅','机造里','植物园']:['织桥街','南岸','水庭','潮汐广场'];
    line(g,[[45,64],[179,64],[207,76],[462,76]],6,c);
    for(let j=0;j<4;j++){
      const x=45+139*j,y=j>1?76:64;
      disc(g,x,y,11,c);disc(g,x,y,6,j===0?'white':'#101c2a');
      font(g,stations[j],x,101,17,96,'#efefee',700,'center');
    }
  }else{
    font(g,index===2?'运行调度  /  SERVICE':'货台  /  SORT',12,23,23,256,c);
    for(let j=0;j<3;j++){
      const y=54+j*26;
      font(g,['W 02','L 11','B 36'][j],14,y,16,69,c,800);
      font(g,(index===2?['北岸环站','机造里','中央横街']:['质检','轨道维护','温控包装'])[j],112,y,17,110,'#f0efe5');
      for(let k=0;k<14;k++)rect(g,272+11*k,y-7,8,14,k<11-j*3?c:'#304257');
      font(g,['02','06','12'][j],484,y,19,46,'#fbf9ea',700,'right');
    }
  }
}
export function printAtlas() {
  const w=3072,h=2304,canvas=typeof document!=='undefined'?document.createElement('canvas'):null;
  if(canvas){canvas.width=w;canvas.height=h;}
  const g=canvas?.getContext('2d'),tiles={};
  function place(name,i,x,y,width,height,draw) {
    const a=(x+2)/w,b=(x+width-2)/w,c=1-(y+height-2)/h,d=1-(y+2)/h;
    tiles[name+i]={uv:[[a,c],[b,c],[b,d],[a,d]]};
    if(g){g.save();g.translate(x,y);g.beginPath();g.rect(0,0,width,height);g.clip();draw(g,i);g.restore();}
  }
  for(let i=0;i<24;i++){
    place('shop',i,i%4*512,Math.floor(i/4)*128,512,128,shop);
    const x=i%4*512,y=768+Math.floor(i/4)*128;
    if(i===0||i===3){
      place('node',i,x,y,512,128,header);
      // Both sub-regions get their own inset, including at the fold.
      const range=(a,b)=>({uv:tiles['node'+i].uv.map(([u],j)=>[u,1-(y+(j<2?b-2:a+2))/h])});
      tiles['node'+i]=range(0,48);
      tiles['under'+i]=range(48,128);
    }else place('node',i,x,y,512,128,wayfinding);
    place('flag',i,2048+i%8*128,Math.floor(i/8)*640,128,640,vertical);
  }
  for(let i=0;i<8;i++)place('poster',i,i*256,1536,256,512,poster);
  for(let i=0;i<8;i++)place('machine',i,2048+i*128,1920,128,128,machine);
  for(let i=0;i<directions.length;i++)place('direction',i,i%6*512,2048+Math.floor(i/6)*128,512,i===0?48:128,advance);
  for(let i=0;i<4;i++)place('concourse',i,1024+i*512,2176,512,128,concourse);
  const texture=canvas?new T.CanvasTexture(canvas):new T.Texture();
  texture.name='Harbor / printed signs and original transit artwork';
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  return {texture,tiles,shopColors:shops.map(s=>s[2]),posterColors:colors};
}
