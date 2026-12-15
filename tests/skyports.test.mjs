import assert from 'node:assert/strict';
import {SKYPORTS} from '../dist/skyports.js';
import {AIR_ROUTE_STATIONS,AIR_ROUTE_LIMITS,planAirRoute} from '../dist/air-route.js';
import {nearestStation} from '../dist/air-chart.js';
import {AIRFRAME_RADIUS_M,CityAirspace} from '../dist/airspace.js';
import {CITY_BUILDINGS,buildingMassing} from '../dist/city-data.js';
import {RoadsterSim} from '../dist/physics.js';
import {roof} from '../dist/harbor/rooftops.js';

const sim=new RoadsterSim();
sim.reset('city');
const world=new CityAirspace(sim.getWorldGeometry());
const equal=(a,b,e=1e-7)=>assert.ok(Math.abs(a-b)<e,a+' ≠ '+b);
const unique=field=>assert.equal(new Set(SKYPORTS.map(s=>s[field])).size,SKYPORTS.length);
for(const key of ['support','id','word','code','index','tint'])unique(key);
assert.equal(SKYPORTS.length,6);
assert.equal(AIR_ROUTE_STATIONS.length,16);
assert.equal(nearestStation(-237.70,-321.56,1).id,'roof');
assert.equal(nearestStation(-200,-345,.128).id,'weave');
assert.equal(nearestStation(-164.63,-323.02,.112).id,'relay');
assert.equal(nearestStation(-163,-317,4),null);

for(const p of SKYPORTS){
  assert.ok(AIR_ROUTE_STATIONS.includes(p));
  assert.ok(p.en.includes(p.code)&&p.zh.includes(p.code));
  const site=world.site(p.x,p.z,AIRFRAME_RADIUS_M+AIR_ROUTE_LIMITS.marginM[1]);
  assert.equal(site.support,p.support);
  const plan=planAirRoute(sim,p);
  assert.equal(plan.goal.support,p.support);
  const b=CITY_BUILDINGS.find(b=>p.support.startsWith(b.id+'-tier-'));
  const tiers=buildingMassing(b),t=tiers.at(-1);
  const y=t.top+b.baseY,c=Math.cos(t.yaw),s=Math.sin(t.yaw);
  equal(y,site.ground.y);
  assert.equal(p.support,b.id+'-tier-'+(tiers.length-1));
  const pos=[b.x+t.x,y,b.z+t.z],panels=[],signs=[];
  const local=([x,h,z])=>[(x-pos[0])*c-(z-pos[2])*s,h-y,(x-pos[0])*s+(z-pos[2])*c];
  const capture={
    block(){},
    mesh(name,points,uvs,color,fx){
      assert.equal(name,'roof');
      const [w,d,id,kind]=fx;
      const path=points.map(local);
      assert.ok(path.every(([x,h,z])=>Math.abs(x)<t.w/2+.151&&h<1e-7&&Math.abs(z)<t.d/2+.151));
      if(kind===5||kind===4){
        assert.equal(color,p.tint);
        assert.equal(id,p.index);
      }
      if(kind===5)signs.push({path,uvs});
      if(!path.every(q=>Math.abs(q[1])<1e-7))return;
      const twice=path.reduce((a,v,i)=>{
        const u=path.at(i-1);
        return a+v[0]*u[2]-u[0]*v[2];
      },0);
      assert.ok(twice>0);
      if(kind!==0)equal(twice*.5,w*d);
      panels.push({path,points,uvs,area:twice*.5,kind});
    }
  };
  roof(capture,pos,t,b.seed,true,p.tint,0x191f21,p.support,.132);
  equal(panels.reduce((a,b)=>a+b.area,0),t.w*t.d-2*.132**2);
  assert.equal(signs.length,4);
  // The painted wing is centred on the actual target, even when the
  // collision roof is off centre (R01) or the final floor is rotated (R06).
  const pads=panels.filter(v=>v.kind===4);
  assert.equal(pads.length,1);
  const [{points,path,uvs,area}]=pads;
  equal(area,196);
  for(const [i,q] of path.entries()){
    const [u,v]=uvs[i];
    equal(q[0]-path[0][0],-u*14);
    equal(q[2]-path[0][2],v*14);
  }
  equal((points[0][0]+points[2][0])*.5,p.x);
  equal((points[0][2]+points[2][2])*.5,p.z);
  for(const {path,uvs} of signs){
    const corner=(u,v)=>path[uvs.findIndex(q=>q[0]===u&&q[1]===v)];
    const a=corner(0,0),b=corner(1,0),c=corner(0,1);
    if(c[1]>a[1])assert.ok((b[0]-a[0])*a[2]>0);
    else assert.ok((a[0]-b[0])*(c[2]-a[2])>0);
  }
  console.log('PASS',p.code,p.support,'/',panels.length,'non-degenerate covers, original projection and landing height');
}
