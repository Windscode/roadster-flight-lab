// Authored in the continuous 02 flat pattern, in mm. The same paths print
// the colour pass and a smaller, linear texture of coating properties.
import {archStation,ductStation} from './roadster-body.js';
import {WRAP,PANELS,sideX} from './roadster-uv.js';
import {numerals,inscription,marque} from './roadster-livery-type.js';

const {PI,sin}=Math;
const front=1.42,rear=-1.42;
const paint='#ff4636',porcelain='#d6571e',satin='#7c6028',foil='#e546d2',silk='#96674e';
function mix(a,b,t){
  const channel=i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t);
  return '#'+[1,3,5].map(i=>channel(i).toString(16).padStart(2,'0')).join('');
}
function pigments(colour,packed){
  const ink=(base,coat)=>packed?coat:base;
  const light=['#edf0ed','#96aab4'].includes(colour);
  const p={
    body:ink(colour,paint),shade:ink(mix(colour,'#101627',.48),paint),
    shine:ink(mix(colour,'#fff1d4',.44),paint),
    white:ink('#fffdfa',porcelain),pearl:ink('#e3e6e1',porcelain),bone:ink('#f7edda',porcelain),
    ink:ink('#101723',satin),blue:ink('#192b47',silk),
    silver:ink('#bacad9',foil),gold:ink('#e7bd72',foil),champagne:ink('#ffdf99',foil),
    steel:ink('#66778b',foil),teal:ink('#056b8b',paint),sea:ink('#06bdcd',porcelain),
    mint:ink('#8effe4',porcelain),abyss:ink('#0e1633',paint),indigo:ink('#293d82',paint)
  };
  p.contrast=light?p.ink:p.white;
  p.key=light?p.shade:p.body;
  p.dial=light||colour==='#ff6425'?p.ink:p.pearl;
  return p;
}

// Both sets of curved tracery follow the same physical lip and intake
// construction as the model. Extend full arcs down the upright returns.
function arch(axle,inside,outside,a=0,b=1){
  const p=new Path2D(),n=Math.ceil(88*(b-a)),full=a===0&&b===1;
  function rail(d,start,end){
    const [s]=archStation(axle,start*PI,d*.001);
    if(full)p.lineTo(sideX(s,1),1660);
    for(let i=0;i<=n;i++){
      const f=start+(end-start)*i/n,[z,t]=archStation(axle,f*PI,d*.001);
      p.lineTo(sideX(z,t),1000+640*t);
      if(full&&i===n)p.lineTo(sideX(z,1),1660);
    }
  }
  rail(inside,a,b);rail(outside,b,a);p.closePath();
  return p;
}
function duct(inside,outside){
  const p=new Path2D();
  const point=t=>{const [z,v]=ductStation(t,0);return [-z*1000,1000+640*v];};
  for(const d of [inside,outside])for(let i=0;i<=64;i++){
    const t=d===inside?i/64:1-i/64,[x,y]=point(t),[u,v]=point(t+.0001);
    const k=d*sin(PI*t)**.47/Math.hypot(u-x,v-y);
    p.lineTo(x-(v-y)*k,y+(u-x)*k);
  }
  p.closePath();return p;
}

function brushes(ctx,p,value){
  function draw(ink,shape,line=0){
    const path=typeof shape==='string'?new Path2D(shape):shape;
    if(line){ctx.strokeStyle=ink;ctx.lineWidth=line;ctx.stroke(path);}
    else{ctx.fillStyle=ink;ctx.fill(path);}
  }
  function rect(ink,x,y,w,h){ctx.fillStyle=ink;ctx.fillRect(x,y,w,h);}
  function disc(ink,x,y,r,line){
    const shape=new Path2D();shape.arc(x,y,r,0,2*PI);draw(ink,shape,line);
  }
  function gradient(x1,y1,x2,y2,...inks){
    const g=ctx.createLinearGradient(x1,y1,x2,y2);
    inks.forEach((ink,i)=>g.addColorStop(i/(inks.length-1),ink));
    return g;
  }
  function place(x,y,angle,work){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);work();ctx.restore();
  }
  function paired(work){
    for(const side of [1,-1]){
      ctx.save();ctx.scale(1,side);work(side);ctx.restore();
    }
  }
  function clip(path,work){
    ctx.save();ctx.clip(new Path2D(path));work();ctx.restore();
  }
  // A quartered registration disc and break marks for camera alignment.
  function target(x,y,r,ink,field,stretch=1){
    place(x,y,0,()=>{
      ctx.scale(stretch*r/100,r/100);
      disc(field,0,0,78);disc(ink,0,0,78,7);
      draw(ink,'M0 0H70A70 70 0 0 0 0 -70ZM0 0H-70A70 70 0 0 0 0 70Z');
      draw(ink,'M-110 0H-90M90 0H110M0 -110V-90M0 90V110',8);
    });
  }
  function flag(ink,x,y,size,cols,rows,skew=0,stretch=1){
    ctx.save();ctx.translate(x,y);ctx.transform(stretch,0,skew,1,0,0);
    for(let j=0;j<rows;j++)for(let i=j%2;i<cols;i+=2)rect(ink,i*size,j*size,size,size);
    ctx.restore();
  }
  const mark=(...args)=>marque(ctx,...args);
  const word=(...args)=>inscription(ctx,...args);
  const number=(...args)=>numerals(ctx,value,...args);
  return {ctx,p,value,draw,rect,disc,gradient,place,paired,clip,target,flag,mark,word,number};
}

// Datum · offset optical lane, two-colour gauge blocks and calibration
// targets. The little index tabs count outwards from the hood latch.
function datum(b){
  const {p,draw,rect,place,paired,target,flag,mark,word,number,value}=b;
  rect(p.pearl,-2700,-1800,5600,3600);
  paired(side=>{
    // Outer blade in front of the headlight, flowing over the front fender.
    draw(p.body,'M-2700 402C-2432 421 -2234 543 -2034 663C-1540 960 -1138 801 -814 777L-1221 1690H-2700Z');
    draw(p.blue,'M-2528 428C-2290 447 -2160 560 -1955 663C-1710 795 -1433 739 -1144 712L-1446 791C-1748 864 -2068 648 -2285 594Z');
    draw(p.ink,'M-2474 1630Q-2273 1469 -1841 1400L-1490 1424L-773 1495L-628 1700H-2699Z');
    // Rear shell, cropped by the intake instead of an applied flat decal.
    draw(p.body,'M334 1559L1118 673Q1190 595 1340 592L2278 567L2830 468V1700H310Z');
    draw(p.ink,'M711 1197L1172 692Q1216 645 1309 643L2139 620L1679 770L1107 827Z');
    draw(p.white,'M793 1133L1189 707Q1229 666 1325 662L1875 646L1305 694Q1250 699 1213 731Z');
    draw(p.ink,'M-2120 1664L-880 1534L-150 1552L855 1265L1341 1516L1952 1427L2796 1427V1720H-2120Z');
    draw(p.blue,arch(rear,-8,64));
    draw(p.white,arch(rear,25,33));
    draw(p.dial,arch(rear,72,81,.153,.682));
    for(let i=0;i<19;i++){
      const start=.155+i*.028;
      draw(p.dial,arch(rear,80,i%3===0?124:99,start,start+.006));
    }
    draw(p.ink,duct(-8,35));draw(p.body,duct(39,60));
    draw(p.body,'M-1078 1316L-948 1124L-708 1551L-438 1591H-1095Z');
    draw(p.blue,arch(front,-12,47));draw(p.white,arch(front,25,33));
    for(let i=0;i<3;i++)draw(p.blue,arch(front,58,77,.115+i*.049,.154+i*.049));
    // Diagonal blocks on the heel of the door and beside the tail lamp.
    flag(p.contrast,-964,1468,32,5,3,.23);
    draw(p.ink,'M1755 1508L1988 1141H2099L1936 1500Z');
    draw(p.white,'M2028 1178H2056L1932 1419H1902Z');
    flag(p.dial,2128,1176,29,4,3,-.38,1.82);
    target(2161,1352,47,p.ink,p.white,1.99);
    draw(p.ink,'M-625 1093H-540L-644 1452H-682Z');
    draw(p.key,'M-524 1093H-485L-589 1452H-628Z');
    if(value)number(-206,1260,302,p.ink,{side,skew:.16});
    else target(-200,1258,168,p.ink,p.pearl,.91);
    draw(p.steel,'M104 1124H355M104 1220H355',5);
    word('FLIGHT LAB',233,1175,22,p.ink,{side,tracking:3.7});
    mark(207,1303,127,p.key,side);
    target(-1374,836,51,p.ink,p.white);
    // Bumper scuff markers and tapered shut-line tape on both decks.
    draw(p.key,'M-2630 0H-2428L-2415 362L-2486 460L-2630 415Z');
    draw(p.ink,'M-2137 510L-843 579V589L-2137 526Z');
    draw(p.ink,'M1639 521L2234 554L2279 579L1639 536Z');
    draw(p.ink,'M2160 0H2756V532L2328 551L2160 452Z');
    draw(p.silver,'M1705 481L2287 513V523L1705 492Z');
  });
  draw(p.ink,'M-2170 -502L-818 -571L-816 -51L-2166 265Z');
  draw(p.body,'M-2166 283L-841 -24V218L-2166 478Z');
  draw(p.ink,'M-2148 498L-856 256V279L-2147 507Z');
  if(value)number(-1590,-193,305,p.white,{angle:PI/2,stretch:1.03});
  else target(-1587,-193,181,p.white,p.ink);
  place(-1992,-117,PI/2,()=>{
    for(let i=-10;i<=10;i++)rect(i===0?p.body:p.white,i*32,-14,i%5===0?11:6,i%5===0?64:28);
  });
  word('DATUM',-1240,-240,44,p.white,{angle:PI/2,tracking:9});
  target(-1180,400,66,p.ink,p.white);
  draw(p.body,'M1678 -502L2151 -470L2340 0V203L1880 31Z');
  draw(p.ink,'M1698 -405L2165 -402L2227 61L1794 3Z');
  word('DATUM',1900,267,40,p.ink,{angle:-PI/2,tracking:8});
  return {rail:p.ink,pillar:p.ink,blade:p.body,tip:p.body,vane:p.body,mirror:p.body,
    minor:p.ink,bright:p.white,wing:p.ink,end:p.body};
}

// Tide · pressure streaks narrow at the inlet, widen across the shoulder
// and turn back through the two wheel openings. The deck stays asymmetric.
function tide(b){
  const {p,draw,rect,gradient,paired,clip,mark,word,number,value}=b;
  rect(gradient(-2500,0,2500,0,p.indigo,p.abyss,p.abyss,p.blue,p.indigo),-2700,-1800,5600,3600);
  paired(side=>{
    // Converge on the inner corners of the headlight apertures.
    draw(gradient(-2440,0,-860,0,p.teal,p.sea,p.mint),
      'M-2660 216Q-2401 291 -2080 515C-1788 715 -1371 732 -765 409L-709 656C-1764 930 -2210 578 -2656 361Z');
    draw(p.abyss,'M-2276 483Q-1740 837 -909 622Q-1618 835 -2276 483Z');
    draw(p.mint,'M-2445 369Q-2122 596 -1834 650Q-2122 621 -2445 369Z');
    draw(gradient(-2598,0,-1249,0,p.shade,p.body,p.shine),
      'M-2595 831Q-2043 937 -1738 810C-1458 694 -1224 748 -975 891Q-1191 800 -1371 889L-1570 1662H-2681Z');
    draw(p.abyss,'M-2510 1639Q-2254 1462 -1824 1355L-1479 1685H-2540Z');
    draw(p.sea,'M-2517 1573Q-2205 1402 -1854 1321Q-2281 1459 -2517 1636Z');
    draw(p.abyss,arch(front,-12,154));
    draw(gradient(-980,0,-1841,0,p.teal,p.sea,p.mint),arch(front,-8,42));
    draw(p.abyss,arch(front,2,14));
    for(let i=0;i<5;i++){
      const r=55+23*i;
      draw(i===0?p.mint:p.sea,arch(front,r,r+13-i*1.8,.032+i*.048,.55+i*.059));
    }
    // Leave open sky between the thin comb and the upper haunch vents.
    const flow='M-220 778C736 949 924 439 1462 383C1986 334 2212 764 2780 848V1268C2165 1168 1929 638 1494 602C1020 561 664 1029 -220 778Z';
    draw(gradient(380,0,2610,0,p.teal,p.mint,p.sea,p.teal),flow);
    clip(flow,()=>{
      for(let j=0;j<9;j++){
        const a=1254+j*91;
        draw(p.abyss,'M'+a+' 265l30 0l-221 475h-7Z');
      }
    });
    draw(p.abyss,'M575 749C1223 652 1271 95 2022 687C1443 336 1129 759 575 749Z');
    draw(p.sea,'M777 690Q1413 113 2028 641Q1406 156 777 690Z');
    // Sill, intake and tail form one uninterrupted rising sweep.
    draw(p.teal,'M-1000 1462C205 1789 659 1096 1287 866L1958 1114L2260 1658H-1000Z');
    draw(p.ink,'M-1006 1604C333 1706 654 1158 1393 893L1797 1380Q2247 1573 2816 1471V1720H-1006Z');
    draw(p.mint,'M-999 1454Q-663 1561 -326 1522L-612 1596L-1044 1584Z');
    draw(p.body,'M175 1444C876 1252 1048 552 1690 769Q2205 949 2348 1673H2036Q1914 852 1375 924Q1124 970 750 1243Z');
    draw(p.abyss,arch(rear,-18,211));
    draw(p.mint,arch(rear,-12,20));
    draw(p.sea,arch(rear,23,39));
    for(let i=0;i<6;i++){
      const r=67+24*i;
      draw(i===0?p.mint:p.sea,arch(rear,r,r+15-i*1.7,.052+i*.045,.678-i*.02));
    }
    draw(p.body,duct(-24,32));draw(p.mint,duct(34,51));
    if(value){
      number(-271,1280,303,p.sea,{side,skew:.27,outline:3.5});
      number(-261,1268,303,p.white,{side,skew:.27});
      word('TIDE',178,1173,47,p.mint,{side,tracking:6,skew:.25});
      draw(p.sea,'M44 1234H289L210 1251H37Z');
      mark(137,1305,119,p.white,side);
    }else{
      word('TIDE',-97,1244,69,p.mint,{side,tracking:9,skew:.25});
      draw(gradient(-370,0,92,0,p.teal,p.mint),'M-437 1338Q-120 1332 289 1283Q127 1326 -437 1351Z');
    }
  });
  // Bound all three arcs to the same centreline. Width is measured
  // normal to its tangent so the thin separation survives the crest.
  function wave(lo,hi){
    const path=new Path2D();
    for(const d of [lo,hi])for(let i=0;i<=64;i++){
      const t=d===lo?i/64:1-i/64,g=t*t*(3-2*t);
      const x=-2270+1610*t,y=637-1337*g,slope=-8022*t*(1-t)/1610;
      const distance=d*(.62+.38*sin(PI*t))/Math.hypot(1,slope);
      path.lineTo(x-distance*slope,y+distance);
    }
    path.closePath();return path;
  }
  draw(p.body,wave(-143,-94));
  draw(gradient(-1905,-542,-1232,559,p.sea,p.mint,p.teal),wave(-68,68));
  draw(p.mint,wave(99,133));
  for(let i=0;i<4;i++){
    const y=-380-i*31;
    draw(p.sea,'M-2148 '+y+'q154 -89 533 -102q-318 25 -533 115Z');
  }
  mark(-1430,350,198,p.white,1,PI/2);
  word('FLIGHT LAB',-1280,350,30,p.mint,{tracking:4.5,angle:PI/2});
  draw(p.mint,'M1637 -428C2010 -187 2190 341 2489 449C2189 405 1966 -143 1637 -428Z');
  draw(p.body,'M1626 -516C1950 -76 2252 -97 2564 -20C2211 -48 1916 -53 1626 -516Z');
  return {rail:p.abyss,pillar:p.abyss,blade:p.mint,tip:p.body,vane:p.sea,mirror:p.body,
    minor:p.abyss,bright:p.mint,wing:p.abyss,end:p.sea};
}

// Apex · touring enamel, a hand-lined split keel and fine foil inlays.
// Its roundels have breaks on the leading edges of the long door creases.
function apex(b){
  const {ctx,p,draw,rect,disc,paired,place,gradient,mark,word,number,value}=b;
  rect(p.body,-2700,-1800,5600,3600);
  const gold=gradient(-2044,870,1831,1093,p.gold,p.champagne,p.gold);
  paired(side=>{
    draw(p.ink,'M-2644 0H-2377C-2165 454 -1936 509 -921 559L-278 500V0Z');
    draw(gold,'M-2385 0C-2167 450 -1976 501 -921 551L-672 518L-917 571C-1974 524 -2184 479 -2400 0Z');
    draw(p.bone,'M-2355 0C-2152 431 -1964 488 -917 534L-916 540C-1953 496 -2161 437 -2362 0Z');
    draw(p.shade,'M-768 0L-750 526Q-1860 475 -2097 230Q-1770 425 -1181 301Z');
    draw(p.body,'M-611 0L-682 344Q-1792 344 -2054 162L-2265 0Z');
    draw(p.bone,'M-2782 0H-2323C-2087 391 -1675 309 -839 161V0Z');
    draw(p.ink,'M-2750 60H-2274Q-1990 314 -885 85V0H-2750Z');
    draw(gold,'M-2485 0H-2241Q-1915 175 -1337 120V0Z');
    draw(p.ink,'M-2402 0H-2254Q-1895 131 -1338 99V0Z');
    draw(p.ink,'M1530 0L1530 522L2297 570Q2394 562 2824 206V0Z');
    draw(gold,'M1554 510L2225 546Q2366 568 2718 307Q2381 581 2221 565L1555 526Z');
    draw(p.bone,'M1549 0V158Q2231 237 2419 105L2594 0Z');
    draw(p.ink,'M1651 0V75Q2263 151 2432 27L2477 0Z');
    // Slim blade hugging the outer shoulder just below the handle.
    draw(p.ink,'M-2112 1630Q-1882 895 -1609 848C-713 652 -75 1551 1083 697Q1621 286 2317 897Q1974 726 1595 846Q1256 918 931 1180L9 1503L-1209 1477Z');
    draw(gold,'M-2124 1601Q-1882 881 -1609 834C-710 632 -66 1539 1079 684Q1624 270 2325 883L2240 846Q1586 328 1093 707C-66 1572 -710 673 -1609 860Q-1882 909 -2124 1601Z');
    draw(p.bone,'M-1912 1150Q-1762 914 -1532 898C-724 793 3 1519 1130 739Q1721 334 2270 1008Q1679 426 1138 753C-11 1551 -726 810 -1533 909Q-1760 918 -1912 1150Z');
    draw(p.body,'M-2002 1661Q-1868 1014 -1509 972L-744 981Q48 1408 879 932Q1363 692 2007 737L2791 1644Z');
    draw(p.ink,'M-1992 1661C-1764 1444 -1297 1352 -997 1405C-168 1579 486 1358 1014 1178Q1390 1093 2030 1388L2782 1556V1700H-2700Z');
    draw(gold,'M-1720 1457C-1614 1350 -1245 1285 -1025 1335C-247 1523 460 1338 998 1142Q1477 917 2044 1382L2768 1531V1562L2037 1410Q1505 1137 1035 1206C531 1346 -104 1636 -1043 1412Q-1443 1300 -1720 1457Z');
    draw(p.bone,'M-1620 1263Q-1166 1179 -702 1387Q-1197 1182 -1623 1272Z');
    draw(p.bone,duct(18,31));draw(gold,duct(-12,17));
    for(const axle of [front,rear]){
      draw(p.ink,arch(axle,-12,54));
      draw(gold,arch(axle,16,38));
      draw(p.bone,arch(axle,58,66));
    }
    for(let i=0;i<5;i++){
      const x=603+i*93,y=944-i*42;
      draw(gold,'M'+x+' '+y+'l144 -139l-111 130Z');
    }
    if(value){
      place(-229,1240,0,()=>{
        ctx.scale(.86,1);
        disc(p.ink,0,0,245);disc(gold,0,0,236);disc(p.ink,0,0,219);disc(p.bone,0,0,211);
        number(0,0,194,p.ink,{side,skew:.095});
      });
    }
    const monogram=value?196:-162;
    mark(monogram,1237,value?139:164,p.contrast,side);
    word('ROADSTER',monogram,1313,value?23:29,p.contrast,{side,tracking:4});
  });
  if(value){
    disc(p.ink,-1592,0,299);disc(gold,-1592,0,287);disc(p.ink,-1592,0,271);disc(p.bone,-1592,0,262);
    number(-1592,0,251,p.ink,{angle:PI/2,skew:.095});
  }else mark(-1567,0,237,p.bone,1,PI/2);
  word('APEX',-1142,0,41,p.champagne,{angle:PI/2,tracking:6});
  return {rail:p.gold,pillar:p.ink,blade:p.gold,tip:p.gold,vane:p.gold,mirror:p.ink,
    minor:p.ink,bright:p.champagne,wing:p.ink,end:p.gold};
}

function parts(b,style,colours){
  const {p,rect,draw,place,word,mark,flag,number,value}=b;
  for(const [id,[x,y,w,h]] of Object.entries(PANELS)){
    // A 16 mm ink bleed leaves a gutter for the first mip levels.
    rect(colours[id],x-16,y-16,w+32,h+32);
    if(id==='mirror'){
      rect(colours.minor,x-16,y+h-47,w+32,63);
      rect(colours.bright,x-16,y+h-67,w+32,10);
    }
    if(id==='blade')rect(colours.minor,x+97,y+52,1061,9);
    if(id==='tip'){
      draw(colours.minor,'M808 -632H956V-504H918Z');
      draw(colours.bright,'M772 -632H787L896 -504H880Z');
    }
  }
  // Coordinates are local to the wing. The upper inscription reads
  // forwards to an observer behind the vehicle even with the foil raised.
  place(300,320,0,()=>{
    rect(colours.minor,-850,-155,1700,310);
    for(const x of [-700,642])rect(colours.end,x,-155,58,310);
    mark(0,0,156,colours.bright);
  });
  place(300,0,0,()=>{
    rect(colours.wing,-850,-155,1700,310);
    if(style.scheme==='datum'){
      draw(colours.end,'M-852 -155H-545L-720 155H-852ZM852 155H549L723 -155H852Z');
      flag(p.white,-574,-55,29,5,3,-.54);
      if(value)number(510,-1,100,p.white);
      else mark(510,-1,148,p.white);
      word('FLIGHT LAB',-21,-2,75,p.white,{tracking:4,weight:2.7});
      rect(p.steel,-392,86,731,7);
    }else if(style.scheme==='tide'){
      draw(p.sea,'M-859 -149Q-503 252 72 97Q662 -38 859 80V187H-859Z');
      draw(p.indigo,'M-840 -138Q-645 119 -304 111L-529 149H-840Z');
      draw(p.body,'M192 120Q626 -12 878 120L841 170H439Z');
      word('FLIGHT LAB',0,-32,64,p.white,{tracking:7});
      mark(-626,11,127,p.white);
      number(557,-22,93,p.white,{skew:.20});
    }else{
      draw(p.gold,'M-889 -163H-718L-627 161H-842ZM899 -163H715L637 163H897Z');
      for(const y of [-96,91])rect(p.champagne,-770,y,1540,8);
      if(value){
        mark(-562,0,123,p.champagne);
        word('ROADSTER',0,0,83,p.bone,{tracking:8,weight:1.95,skew:.07});
        number(557,0,88,p.champagne,{skew:.095});
      }else word('ROADSTER',0,0,92,p.bone,{tracking:9,weight:1.8,skew:.07});
    }
  });
}

export function drawLivery(ctx,style,colour,packed){
  const scaleX=ctx.canvas.width/WRAP.width,scaleY=ctx.canvas.height/WRAP.height;
  ctx.save();
  try{
    ctx.setTransform(scaleX,0,0,scaleY,scaleX*WRAP.cx,scaleY*WRAP.cy);
    const b=brushes(ctx,pigments(colour,packed),style.number);
    const colours={datum,tide,apex}[style.scheme](b);
    parts(b,style,colours);
  }finally{ctx.restore();}
}
