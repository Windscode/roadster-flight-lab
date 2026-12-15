"""Rebuild the Vector wind-room impeller with Blender 5.2 LTS (bpy 5.2.5).

Run from a disposable background session with python art/wind-rotor.py.
Lengths are metres in the exported right-handed Y-up frame.
"""
from math import cos, sin, pi, radians
from pathlib import Path
import bpy
import bmesh

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "dist" / "assets" / "wind" / "impeller.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)


def mesh(name, vertices, faces, color, metal, rough):
    geo = bpy.data.meshes.new(name)
    geo.from_pydata([(x, -z, y) for x, y, z in vertices], [], faces)
    bm = bmesh.new()
    bm.from_mesh(geo)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    assert all(e.is_manifold for e in bm.edges), name
    bm.to_mesh(geo)
    bm.free()
    geo.update()
    assert all(p.area > 1e-7 for p in geo.polygons)
    for poly in geo.polygons:
        poly.use_smooth = len(poly.vertices) == 4
    material = bpy.data.materials.new(name + "-finish")
    inputs = material.node_tree.nodes.get("Principled BSDF").inputs
    inputs["Base Color"].default_value = (*color, 1.0)
    inputs["Metallic"].default_value = metal
    inputs["Roughness"].default_value = rough
    geo.materials.append(material)
    obj = bpy.data.objects.new(name, geo)
    bpy.context.collection.objects.link(obj)


def bridge(faces, a, b, count):
    for i in range(count):
        j = (i + 1) % count
        faces.append((a+i, a+j, b+j, b+i))


def turned(vertices, faces, sections, count, close=False):
    base = len(vertices)
    for k, (r, z) in enumerate(sections):
        for i in range(count):
            a = 2*pi*i/count
            vertices.append((r*cos(a), r*sin(a), z))
        if k:
            bridge(faces, base+(k-1)*count, base+k*count, count)
    last = len(vertices)-count
    if close:
        bridge(faces, last, base, count)
    else:
        faces.append(tuple(range(base, base+count)))
        faces.append(tuple(reversed(range(last, last+count))))


# Each closed section twists progressively from root to tip. Sweep and tip
# thinning are visible in silhouette even after instancing at the far wall.
verts, polys = [], []
N = 8
for blade in range(11):
    offset = blade*2*pi/11
    start = len(verts)
    for k in range(7):
        u = k/6
        r = .72 + u*2.98
        center = offset + .24*u*u - .12*sin(pi*u)
        chord = .30 + .27*sin(.8*pi*u) - .04*u
        theta = radians(46-28*u)
        for point in range(N):
            t = point*2*pi/N
            s = chord*cos(t)
            thickness = (.068-.035*u)*sin(t)
            z = s*sin(theta) + thickness*cos(theta) + .07*sin(t)**2
            a = center + (s*cos(theta)-thickness*sin(theta))/r
            verts.append((r*cos(a), r*sin(a), z))
        if k:
            bridge(polys, start+(k-1)*N, start+k*N, N)
    polys.append(tuple(range(start, start+N)))
    polys.append(tuple(reversed(range(start+6*N, start+7*N))))
turned(verts, polys, [(.76,-.25),(.86,-.19),(.86,.14),(.78,.24),(.53,.36),(.24,.41)], 36)
mesh("Impeller", verts, polys, (.21, .28, .35), .58, .32)

verts, polys = [], []
turned(verts, polys, [(3.78,-.25),(4.24,-.25),(4.24,.17),(4.17,.29),
                       (4.02,.32),(3.86,.27),(3.79,.16)], 72, True)
mesh("Inlet", verts, polys, (.11, .14, .17), .54, .28)

TARGET.parent.mkdir(exist_ok=True, parents=True)
bpy.ops.export_scene.gltf(filepath=str(TARGET), export_format="GLB",
                          export_yup=True, export_materials="EXPORT",
                          export_animations=False, export_cameras=False,
                          export_lights=False, export_texcoords=False,
                          export_normals=True)
print(TARGET, TARGET.stat().st_size)
