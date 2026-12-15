import * as T from './vendor/three.module.js';

// Reuse the original vertex buffers without touching the live geometries.
// Only textured primitives need UVs in the exported file. Sharing a stripped
// geometry per source keeps mirrored wheels instanced across the GLB.
export function exportModel(root,info){
  const model=root.clone(true),plain=new Map();
  if(info)model.userData.workshop=info;
  model.traverse(node=>{if(node.userData.weatherOnly||node.isPoints)node.visible=false;});
  model.traverseVisible(obj=>{
    if(!obj.isMesh||obj.morphTargetInfluences?.length||Array.isArray(obj.material)||Object.values(obj.material).some(v=>v?.isTexture&&v.mapping===T.UVMapping))return;
    const g=obj.geometry;
    if(!plain.has(g)){
      const compact=new T.BufferGeometry();
      compact.name=g.name;compact.setIndex(g.index);
      compact.setAttribute('position',g.attributes.position);
      compact.setAttribute('normal',g.attributes.normal);
      if(g.attributes.color&&obj.material.vertexColors)compact.setAttribute('color',g.attributes.color);
      plain.set(g,compact);
    }
    obj.geometry=plain.get(g);
  });
  return model;
}
