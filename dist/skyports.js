// Deck markings and flight targets share world coordinates. Only the
// matching top tier may host the station. Site/sweep tests still apply.
export const SKYPORTS=Object.freeze([
  ['roof',-237.70,-321.56,'织桥屋顶','Weave rooftop','market-front--1-1',0xff7439,'WEAVE'],
  ['relay',-164.63,-323.02,'光桥通信','Optical relay','market-front-1-1',0x51cfff,'RELAY'],
  ['grove',-342.01,41.72,'林岛观景台','Grove lookout','block--4-0',0x8cd352,'GROVE'],
  ['forge',-42.60,442.00,'机造货站','Forge freight','block--1-4',0xffb32e,'FORGE'],
  ['summit',363.04,192.64,'议庭高台','Forum terrace','terrace-365-200',0x68f5ce,'FORUM'],
  ['cape',155.10,-453.13,'海岬气象站','Cape weather station','block-1--5',0xff727a,'CAPE']
].map(([id,x,z,name,label,building,tint,word],index)=>{
  const code='R'+String(index+1).padStart(2,'0');
  return Object.freeze({id,x,z,zh:code+' · '+name,en:code+' · '+label,
    index,code,name,label,word,tint,support:building+'-tier-4'});
}));
export const deckFor=id=>SKYPORTS.find(station=>station.support===id);
