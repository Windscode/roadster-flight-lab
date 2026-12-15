import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {RoadsterSim} from '../dist/physics.js';
import {LANDMARK_WATER_VOLUMES} from '../dist/city-landmarks.js';
import {cityMeshKit} from '../dist/harbor/mesh-kit.js';
import {printAtlas} from '../dist/harbor/print.js';
import {bindFoliage,canopyAtlas,flora,foliageUV} from '../dist/harbor/canopy.js';
import {tree,planter} from '../dist/harbor/planting.js';
import {buildFurniture} from '../dist/harbor/furniture.js';
import {buildLandscape} from '../dist/harbor/landscape.js';
import {pavementPixels} from '../dist/harbor/pavement.js';
import {quay,pumpHouse} from '../dist/harbor/quayside.js';
import {gardenGlass} from '../dist/harbor/promenade.js';
import {forumDetail} from '../dist/harbor/forum.js';
import {tidalPaving} from '../dist/harbor/tidal-plaza.js';
import {coastRelief} from '../dist/harbor/coast-relief.js';

const solids=new RoadsterSim().getWorldGeometry(),atlas=printAtlas();
const k=cityMeshKit(),garden=LANDMARK_WATER_VOLUMES.find(w=>w.id==='botanical-water');
const fixture=id=>solids.find(b=>b.id===id);
const box=g=>new T.Box3().setFromCenterAndSize(new T.Vector3(...g.position),new T.Vector3(...g.size));
const plan=pavementPixels(1536);
const cover=(x,z)=>plan[4*(Math.floor((x+640)*1.2)+1536*Math.floor((z+640)*1.2))+3];
const pump=box(fixture('landmark-pump-station'));
const roots=solids.filter(g=>/^landmark-tree-|^street-.*-trunk-/.test(g.id));
const roofs=solids.filter(g=>g.id.startsWith('plan-forum-arcade-roof-')).map(box);
const point=new T.Vector3();
let palms=0,covered=0,beds=0,flowers=0,buried=0;

// The physical trunk is the source of each sapling. Upper leaves are soft,
// but avoid the glazing, existing roof chords and the crane even in a gust.
for(const g of roots){
  let solid=false,cards=0;
  const [x,,z]=g.position,h=g.size[1];
  const at=(p,u)=>Math.hypot(p[0]-x,p[1]-g.position[1]-u,p[2]-z)<1e-5;
  const arcade=x===387||x===413;
  const glass=(x===-478||x===-508)&&z>237&&z<319;
  const sink=pump.containsBox(box(g));
  const sample={
    ...k,
    tube(a,b,d,c,o){
      if(at(a,-h/2)&&at(b,h/2)&&d>=g.size[0]*.98)solid=true;
      k.tube(a,b,d,c,o);
    },
    block(p,d,c,q,o){
      assert.notEqual(o?.shape,'crown',g.id+' must not have a solid ball inside the leaves');
      if(p===g.position&&d===g.size)solid=true;
      k.block(p,d,c,q,o);
    },
    mesh(kind,pts,uv,c,fx,layer,normal){
      if(kind==='leaves'){
        cards++;
        const [id,,wind]=fx;
        for(const [a,b,t] of pts){
          if(glass&&id===flora.palm)assert.ok(Math.hypot(a+493,b-3)+wind<21.6);
          if(arcade){
            assert.ok(b<15.67);
            if(b>9)assert.ok(a-wind>385.24&&a+wind<414.76);
          }
          if(x===-525&&z===-469)assert.ok(t-wind> -471.35);
          if(x===-311)assert.ok(a+wind< -306.51);
        }
      }
      k.mesh(kind,pts,uv,c,fx,layer,normal);
    }
  };
  tree(sample,g);
  assert.ok(solid,g.id+' has no visible shaft');
  assert.equal(cards===0,sink,g.id+' crown disagrees with the pump building');
  if(sink)buried++;
  if(glass)palms++;
  if(arcade)covered++;
}
assert.equal(roots.length,98);
assert.equal(palms,6);
assert.equal(covered,12);
assert.equal(buried,1);

// The greenhouse has a shallow arc within each physical pane. Check both
// long edges against that pane in its own frame, including chord joins.
let end,panes=0;
for(const g of solids.filter(g=>g.id.startsWith('landmark-glasshouse-glass-'))){
  const q=new T.Quaternion(...g.quaternion).invert(),p=new T.Vector3(...g.position);
  gardenGlass({mesh(kind,pts){
    assert.equal(kind,'glass');
    if(end)assert.ok(point.fromArray(pts[0]).distanceTo(end)<1e-6,g.id+' has a gap');
    for(const v of pts){
      point.fromArray(v).sub(p).applyQuaternion(q);
      assert.ok(Math.abs(point.x)<=g.size[0]/2+.001);
      assert.ok(Math.abs(point.y)<.024&&Math.abs(point.y)<g.size[1]/2);
      assert.ok(Math.abs(Math.abs(point.z)-g.size[2]/2)<1e-6);
    }
    end=new T.Vector3(...pts[1]);
    panes++;
  }},g);
}
assert.ok(panes>=24);

for(const g of solids.filter(g=>/-planter-|-garden-corner-|-glasshouse-bed-|-quay-pot-/.test(g.id)))planter(k,g);
const island=solids.filter(g=>g.id.includes('garden-water-island-')).map(box);
buildLandscape({
  ...k,mesh(kind,pts,uv,c,fx,layer,normal){
    if(kind==='leaves'){
      const a=pts[0],b=pts[1],rootY=(a[1]+b[1])/2;
      if(rootY<0){
        assert.equal(cover((a[0]+b[0])/2,(a[2]+b[2])/2),255,'A swale is rooted in pavement');
        beds++;
      }else{
        for(const p of pts){
          assert.ok(p[0]>garden.minX&&p[0]<garden.maxX&&p[2]>garden.minZ&&p[2]<garden.maxZ,
            'A water plant cuts through a pool wall at '+p);
          if(fx[0]===flora.pad){
            assert.ok(p[1]>garden.surfaceY&&p[1]<garden.surfaceY+.08);
            assert.ok(!island.some(b=>b.containsPoint(point.fromArray(p))));
          }
        }
        if(fx[0]===flora.lotus)flowers++;
      }
    }
    k.mesh(kind,pts,uv,c,fx,layer,normal);
  }
},LANDMARK_WATER_VOLUMES);
assert.ok(beds>0&&flowers>0);
console.log('PASS Ground cover, waterline, buried trunks and the conservatory envelope agree with the scene');

for(const g of solids){
  if(g.id.startsWith('plan-forum-walk-'))forumDetail(k,g,atlas);
  if(g.id.startsWith('plan-forum-column-')){
    let contact=false;
    forumDetail({...k,block(p,d,c,q,opts){
      const cap=box({position:p,size:d});
      if(roofs.some(r=>r.intersectsBox(cap))&&box(g).intersectsBox(cap))contact=true;
      k.block(p,d,c,q,opts);
    }},g,atlas);
    assert.ok(contact,g.id+' is disconnected from the arcade');
  }
  if(/quay-(north|south|west|east)$/.test(g.id))quay(k,g);
  if(g.id.endsWith('pump-station'))pumpHouse(k,g);
}
tidalPaving(k);
coastRelief(k);

// Sample the actual visible foot of each cabinet, seat and planting box.
// The terrace, the raised market sidewalks and the courts are not level.
const supports=solids.filter(g=>g.id==='upper-city-terrace'||g.id.includes('sidewalk')||g.id.endsWith('-pavement'))
  .map(g=>({g,q:new T.Quaternion(...g.quaternion).invert()}));
function grade(o){
  let y=0;
  for(const {g,q} of supports){
    point.fromArray(o.position).sub(new T.Vector3(...g.position)).applyQuaternion(q);
    if(Math.abs(point.x)<=g.size[0]/2&&Math.abs(point.z)<=g.size[2]/2)y=Math.max(y,g.position[1]+g.size[1]/2);
  }
  return y;
}
let seats=0;
for(const g of solids){
  const upper=g.id.startsWith('continuity-forum-side-bench-');
  if(!upper&&(g.kind!=='street-prop'||/pavement|-trunk-/.test(g.id)))continue;
  let sole=Infinity;
  const contact={...k,parts:new Set(),cover(){},mesh(){},shade(){},sign(){},emit(){},panel(){},
    block(p,d){sole=Math.min(sole,p[1]-d[1]*.5);},
    tube(p,q,d){sole=Math.min(sole,p[1]-d/2,q[1]-d/2);}
  };
  if(upper)forumDetail(contact,g,atlas);
  else buildFurniture(contact,[g],atlas);
  assert.ok(Math.abs(sole-grade(g))<.016,g.id+' has a visible gap at '+sole);
  seats++;
}
assert.ok(seats>0);
console.log('PASS Street fittings and arcade columns meet their actual support surfaces');

const texture=canopyAtlas(),foliage=new T.MeshStandardMaterial();
bindFoliage(foliage,texture);
assert.equal(foliage.map,texture);
assert.ok(foliage.alphaTest>0&&foliage.alphaTest<1);
const opaque=new T.MeshStandardMaterial(),root=new T.Group();
const scene=k.compile(root,{leaves:foliage,structure:opaque,panel:opaque,marking:opaque});
const kinds=new Set(),normal=new T.Vector3(),tri=new T.Triangle();
let bytes=0,casters=0;
for(const {object,layer,shadow} of scene.groups){
  if(object.material!==foliage)continue;
  assert.equal(shadow,layer==='trees');
  if(shadow)casters++;
  const geom=object.geometry,{position,uv,color,harborSurface}=geom.attributes;
  assert.ok(position.array instanceof Float32Array&&harborSurface.array instanceof Float32Array);
  assert.ok(uv.array instanceof Uint16Array&&uv.normalized);
  assert.ok(color.array instanceof Uint8Array&&color.normalized);
  assert.ok(geom.attributes.normal.array instanceof Int8Array&&geom.attributes.normal.normalized);
  bytes+=geom.index.array.byteLength;
  for(const a of Object.values(geom.attributes)){
    bytes+=a.array.byteLength;
    assert.equal(a.count,position.count);
    assert.ok(a.array.every(Number.isFinite));
  }
  for(let j=0;j<position.count;j++){
    const id=harborSurface.getX(j),tile=foliageUV(id);
    kinds.add(id);
    assert.ok(tile);
    const u=uv.getX(j),v=uv.getY(j);
    assert.ok(u>=tile[0][0]-.00001&&u<=tile[1][0]+.00001);
    assert.ok(v>=tile[0][1]-.00001&&v<=tile[2][1]+.00001);
    normal.fromBufferAttribute(geom.attributes.normal,j);
    assert.ok(Math.abs(normal.length()-1)<.007);
  }
  const idx=geom.index.array;
  for(let i=0;i<idx.length;i+=3){
    tri.setFromAttributeAndIndices(position,idx[i],idx[i+1],idx[i+2]);
    assert.ok(tri.getArea()>1e-9,'Degenerate leaf in '+object.name);
  }
}
assert.deepEqual(kinds,new Set(Object.values(flora)));
assert.ok(bytes>0&&bytes<18*1024*1024);
assert.ok(casters>0);
scene.dispose();
assert.equal(root.children.length,0);

// A future species may use tiled UVs or overbright colour. Packing must
// preserve these rather than wrapping around at the integer limit.
const alternate=cityMeshKit();
alternate.mesh('leaves',[[0,0,0],[1,0,0],[1,1,0]],[[0,0],[2,0],[2,1]],new T.Color(1.6,.4,.2),
  [0,1,0,0],'trees');
const fallback=alternate.compile(root,{leaves:foliage});
const a=root.children[0].geometry.attributes;
assert.equal(a.uv.getX(1),2);
assert.ok(Math.abs(a.color.getX(0)-1.6)<1e-6);
fallback.dispose();
texture.dispose();atlas.texture.dispose();opaque.dispose();foliage.dispose();
console.log('PASS Leaf cutouts, shadow policy, atlas margins, packed normals and geometry budget');
