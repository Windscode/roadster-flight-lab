// Original cut numerals in a 68 × 100 box. Hand-drawn contours keep the
// same weight, counter shapes and spacing in photos and offline exports.
const figures=[
  'M16 0H52L68 16V84L52 100H16L0 84V16ZM22 25V75L27 80H41L46 75V25L41 20H27Z',
  'M10 14L35 0H54V100H30V28L10 38Z',
  'M0 16L16 0H52L68 16V45L55 58L23 68V80H68V100H0V66L13 53L46 42V25L41 20H27L22 25V34H0Z',
  'M0 0H52L68 16V39L57 50L68 61V84L52 100H0V80H41L46 75V65L41 60H12V40H41L46 35V25L41 20H0Z',
  'M29 0H52L21 56H40V31H61V56H68V75H61V100H39V75H0V50Z',
  'M3 0H67V20H24L23 38H52L68 54V84L52 100H16L0 84V72H22V76L26 80H41L46 75V62L41 57H1Z',
  'M16 0H61V20H27L22 25V40H53L68 55V84L52 100H16L0 84V16ZM22 58V76L26 80H42L46 76V62L42 58Z',
  'M0 0H68V21L33 100H8L44 21H0Z',
  'M16 0H52L67 15V39L56 50L68 62V84L52 100H16L0 84V62L12 50L1 39V15ZM22 24V37L26 41H42L46 37V24L42 20H26ZM22 63V76L26 80H42L46 76V63L42 59H26Z',
  'M16 0H52L68 16V84L52 100H7V80H41L46 75V60H15L0 45V16ZM22 24V38L26 42H46V24L42 20H26Z'
];

// Single-stroke inscriptions, spaced in cap-height units. No font request
// or machine-dependent Canvas text metrics enter the saved texture.
const letters={
  A:'M0 12L4.3 0H5.7L10 12M2 7.5H8', B:'M0 0H7L9 2V4L7 6H0M7 6L9 8V10L7 12H0V0',
  C:'M9 3V2L7 0H2L0 2V10L2 12H7L9 10V9',D:'M0 0H6L9 3V9L6 12H0Z',
  E:'M9 0H0V12H9M0 6H7',F:'M9 0H0V12M0 6H7',G:'M9 2L7 0H2L0 2V10L2 12H7L9 10V6H5',
  H:'M0 0V12M0 6H9M9 0V12',I:'M1 0V12',L:'M0 0V12H9',M:'M0 12V0L5 7L10 0V12',
  N:'M0 12V0L9 12V0',O:'M2 0H7L9 2V10L7 12H2L0 10V2Z',P:'M0 12V0H7L9 2V5L7 7H0',
  R:'M0 12V0H7L9 2V5L7 7H0M5 7L9 12',S:'M9 2L7 0H2L0 2V4L2 6H7L9 8V10L7 12H2L0 10',
  T:'M0 0H10M5 0V12',U:'M0 0V10L2 12H7L9 10V0',V:'M0 0L4 12H6L10 0',X:'M0 0L9 12M9 0L0 12',
  ' ':''
};
const width=c=>c==='I'?2:c===' '?6:9;

export function numerals(ctx,value,x,y,h,ink,{side=1,skew=.16,angle=0,stretch=1,outline=0}={}){
  if(!value)return;
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);
  ctx.scale(side*h*.01*stretch,h*.01);ctx.transform(1,0,-skew,1,0,0);
  ctx.translate(-73,-50);ctx.fillStyle=ctx.strokeStyle=ink;
  ctx.lineJoin='round';ctx.lineWidth=outline;
  for(const digit of value){
    const p=new Path2D(figures[digit]);
    if(outline)ctx.stroke(p);
    else ctx.fill(p,'evenodd');
    ctx.translate(78,0);
  }
  ctx.restore();
}
export function inscription(ctx,text,x,y,h,ink,{side=1,tracking=5,weight=2.35,skew=.16,angle=0}={}){
  const length=[...text].reduce((n,c)=>n+width(c)+tracking,-tracking);
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(side*h/12,h/12);
  ctx.transform(1,0,-skew,1,0,0);ctx.translate(-length/2,-6);
  ctx.lineWidth=weight;ctx.strokeStyle=ink;ctx.lineJoin='bevel';ctx.lineCap='square';
  for(const c of text){
    ctx.stroke(new Path2D(letters[c]));ctx.translate(width(c)+tracking,0);
  }
  ctx.restore();
}

// The project's own angled R, redrawn here at its print proportions.
export function marque(ctx,x,y,size,ink,side=1,angle=0){
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(side*size/46,size/46);
  ctx.fillStyle=ink;ctx.fill(new Path2D('M-23 14L-6 -14H23L10 5H2L11 14H-1L-13 1H5L10 -6H-3L-15 14Z'));
  ctx.restore();
}
