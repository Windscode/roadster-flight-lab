"""Render a recorded Roadster motion GLB on a separate Cycles soundstage.

The source stays on its 120 Hz clock. Each output frame selects one
integer simulation tick. Slow motion comes only from the playback rate.
All measurements, mechanisms and transforms belong to the exported GLB.
The test pavilion, cameras and lighting are original offline art direction.
No exhaust, scene physics, audio or editable telemetry is reconstructed.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy
import shutil
import struct
import subprocess
import sys
import time
import uuid

import bpy
from mathutils import Vector

PI = math.pi
TAU = 2 * PI
SHUTTER = .42
FPS = 30
V = Vector
VERIFY = Path(__file__).resolve().parents[1] / "scripts" / "verify-motion-glb.py"

# (first, exclusive end, source ticks per frame, camera)
EDITS = {
    "roll": [(0, 144, 2, "lift"), (144, 288, 1, "barrel"),
             (288, 480, 4, "drift"), (480, 584, 1, "contact"), (584, 901, 4, "park")],
    "strike": [(0, 74, 1, "drop")],
    "braking": [(0, 280, 4, "track"), (280, 430, 1, "stop"), (430, 561, 2, "runout")],
}


def material(name, rgb, rough=.4, metal=.1, glow=0):
    mat = bpy.data.materials.new(name)
    if not mat.node_tree:
        mat.use_nodes = True
    graph = mat.node_tree
    surface = next(n for n in graph.nodes if n.type == "BSDF_PRINCIPLED")
    surface.inputs["Base Color"].default_value = (*rgb, 1)
    surface.inputs["Roughness"].default_value = rough
    surface.inputs["Metallic"].default_value = metal
    if glow:
        surface.inputs["Emission Color"].default_value = (*rgb, 1)
        surface.inputs["Emission Strength"].default_value = glow
        mat.cycles.emission_sampling = "NONE"
    return mat


def deck_finish():
    mat = material("Milled basalt", (.037, .049, .065), .305, .175)
    graph = mat.node_tree
    surface = next(n for n in graph.nodes if n.type == "BSDF_PRINCIPLED")
    tex = graph.nodes.new("ShaderNodeTexCoord")
    noise = graph.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 62
    noise.inputs["Detail"].default_value = 3
    bump = graph.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = .14
    bump.inputs["Distance"].default_value = .0019
    grain = graph.nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 2
    grain.inputs["Detail"].default_value = 5
    limits = graph.nodes.new("ShaderNodeMapRange")
    limits.inputs["To Min"].default_value = .275
    limits.inputs["To Max"].default_value = .418
    link = graph.links.new
    link(tex.outputs["Object"], noise.inputs["Vector"])
    link(noise.outputs["Fac"], bump.inputs["Height"])
    link(bump.outputs["Normal"], surface.inputs["Normal"])
    link(tex.outputs["Object"], grain.inputs["Vector"])
    link(grain.outputs["Fac"], limits.inputs["Value"])
    link(limits.outputs[0], surface.inputs["Roughness"])
    return mat


class Fabrication:
    """Batch the architecture by finish without touching the imported meshes."""
    def __init__(self, studio, name):
        self.studio, self.name = studio, name
        self.vertices, self.faces, self.finishes, self.indices = [], [], [], []

    def add(self, mat, vertices, faces):
        if mat not in self.finishes:
            self.finishes.append(mat)
        i = self.finishes.index(mat)
        base = len(self.vertices)
        self.vertices.extend(vertices)
        for face in faces:
            self.indices.append(i)
            self.faces.append(tuple(base + k for k in face))

    def box(self, mat, centre, size, angle=0):
        x, y, z = centre
        a, b, c = (v / 2 for v in size)
        u, v = math.cos(angle), math.sin(angle)
        self.add(mat, [(x + u*i - v*j, y + v*i + u*j, z+k)
                       for k in (-c, c) for i, j in ((-a, -b), (a, -b), (a, b), (-a, b))],
                 [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5),
                  (2, 3, 7, 6), (3, 0, 4, 7)])

    def band(self, mat, x, r, width, z, start=0, sweep=TAU):
        n = max(2, int(96*sweep))
        angles = [start + sweep*i/n for i in range(n+1)]
        self.add(mat, [(x+s*math.cos(a), s*math.sin(a), z) for a in angles
                       for s in (r-width*.5, r+width*.5)],
                 [(k, k+1, k+3, k+2) for k in range(0, n*2, 2)])

    def build(self, bevel=0):
        geo = bpy.data.meshes.new(self.name)
        geo.from_pydata(self.vertices, [], self.faces)
        for m in self.finishes:
            geo.materials.append(m)
        geo.polygons.foreach_set("material_index", self.indices)
        geo.update()
        obj = bpy.data.objects.new(self.name, geo)
        self.studio.objects.link(obj)
        if bevel:
            edge = obj.modifiers.new("Edge light", "BEVEL")
            edge.width = bevel
            edge.segments = 2
            edge.harden_normals = True
        return obj


def panel(collection, name, centre, aim, size, colour, watts, glossy=True):
    lamp = bpy.data.lights.new(name, "AREA")
    lamp.shape = "RECTANGLE"
    lamp.size, lamp.size_y = size
    lamp.energy = watts
    lamp.color = colour
    lamp.specular_factor = 1 if glossy else 0
    light = bpy.data.objects.new(name, lamp)
    light.visible_glossy = glossy
    collection.objects.link(light)
    light.location = centre
    light.rotation_euler = (V(aim)-V(centre)).to_track_quat("-Z", "Y").to_euler()


def pavilion(scene, centre):
    studio = bpy.data.collections.new("Arc / Calibration pavilion")
    scene.collection.children.link(studio)
    floor = Fabrication(studio, "Deck")
    skin = Fabrication(studio, "Gallery / fins")
    light = Fabrication(studio, "Gallery / diffusers")
    frame = Fabrication(studio, "Gallery / steel")
    base = material("Gunmetal", (.038, .055, .079), .31, .66)
    zinc = material("Satin nickel", (.32, .39, .47), .34, .67)
    stone = material("Indigo cement", (.051, .075, .108), .62, .025)
    seam = material("Gasket", (.009, .015, .021), .55)
    white = material("Ceramic inlay", (.48, .54, .58), .43, .24)
    amber = material("Oxide", (.81, .15, .024), .365, .31)
    soft = material("Diffused skylight", (.158, .41, .78), glow=.725)
    cold = material("Distant worklights", (.44, .74, 1), glow=6.3)
    ice = material("Datum", (.17, .73, 1), glow=3.8)
    warm = material("Signal", (1, .26, .032), glow=4.85)
    floor.box(deck_finish(), (centre, 0, -.0751), (40, 40, .15))
    for radius, width, mat in ((3.63, .015, seam), (4.09, .034, white),
                               (4.17, .013, white), (5.35, .048, seam),
                               (5.4, .019, zinc), (6.91, .019, seam),
                               (8.82, .04, white), (9.06, .132, amber)):
        floor.band(mat, centre, radius, width, -.00005)
    for i in range(144):
        angle = TAU*i/144
        length = .235 if not i % 12 else .095 if not i % 3 else .049
        d = 4.23 + length*.5
        floor.box(amber if not i % 12 else white,
                  (centre+d*math.cos(angle), d*math.sin(angle), -.000051),
                  (length, .041 if not i % 12 else .017, .00008), angle)
        if not i % 36:
            floor.band(amber, centre, 3.975, .104, -.00004, angle-.23, .46)
    for i in range(16):
        theta = TAU*i/16
        floor.band(seam, centre, 6.55, .164, -.000045, theta+.021, .351)
        floor.band(soft, centre, 6.55, .066, -.000032, theta+.033, .327)
        floor.band(ice if i%4 else warm, centre, 6.55, .066, -.000032, theta+.024, .006)
    for i in range(40):
        theta = TAU*i/40 + .057
        co, si = math.cos(theta), math.sin(theta)

        def bay(batch, mat, r, t, z, w, d, h, turn=0):
            batch.box(mat, (centre+r*co-t*si, r*si+t*co, z), (d, w, h), theta+turn)

        bay(skin, stone, 13.58, 0, 5.4, 2.21, .36, 11)
        bay(frame, base, 12.07, 0, .297, 1.882, .4, .596)
        bay(frame, zinc, 11.852, 0, .498, 1.853, .045, .083)
        bay(skin, seam, 12.49, 0, 1.1, 2, .11, .963)
        bay(light, warm if i%5 == 0 else ice, 11.832, 0, .202, 1.758, .022, .024)
        for j in range(4):
            bay(skin, base, 12.31, 0, .81+.151*j, 1.799, .215, .061, .059)
        for side in (-1, 1):
            bay(frame, base, 12.135, .77*side, 1.05, .136, .35, .831)
        if not i % 4:
            for j in range(3):
                bay(light, warm, 12.14, .13*j-.13, .89, .095, .039, .049)
        bay(frame, base, 12.27, 0, 1.51, 1.918, .49, .186)
        bay(frame, zinc, 12.046, 0, 1.586, 1.9, .06, .033)
        if i%5 in (0, 1):
            bay(light, soft, 13.25, 0, 4.13, 2.06, .071, 4.77)
            for j in range(7):
                bay(skin, base, 12.87, (j-3)*.278, 4.1, .064, .53, 5.1, .31)
        else:
            bay(frame, base, 12.775, 0, 4.17, 1.926, .69, 4.93)
            bay(skin, stone, 12.381, 0, 4.06, 1.66, .14, 4.55)
            for j in range(4):
                bay(skin, seam, 12.301, 0, 2.83+j*.817, 1.62, .027, .022)
            for j in range(5):
                bay(skin, base, 12.285, -.31+j*.156, 2.132, .065, .072, .78, -.48)
            if i%5 == 3:
                for side in (-1, 1):
                    bay(light, cold, 12.29, .66*side, 4.03, .066, .023, 4.08)
                    bay(light, warm, 12.29, .66*side, 1.825, .066, .023, .18)
                for j in range(3):
                    bay(frame, base, 12.127, 0, 5.832-j*.112, 1.08, .374, .064)
            else:
                bay(frame, seam, 12.221, .475, 4.152, .22, .169, 3.494)
                bay(frame, zinc, 12.115, .412, 4.16, .029, .054, 3.216)
                for j in range(3):
                    bay(light, warm if i%10 == 4 else soft, 12.116, .501, 3.951+j*.216, .07, .059, .16)
        bay(frame, base, 12.48, .965, 4.19, .178, .882, 8.57)
        bay(frame, zinc, 12.047, .964, 3.244, .069, .07, 5.045)
        bay(frame, base, 11.89, 0, 6.742, 1.88, 1.9, .328)
        bay(light, cold, 10.934, 0, 6.692, 1.663, .019, .037)
        bay(frame, zinc, 11.075, 0, 7.618, 1.748, .041, .057)
        bay(frame, zinc, 11.075, .71, 7.23, .035, .036, .74)
        bay(light, soft, 13.045, 0, 8.335, 1.98, .031, 1.91)
        bay(frame, base, 12.67, 0, 8.98, 1.974, .18, .042)
        bay(frame, zinc, 11.075, 0, 7.249, 1.748, .029, .035)
        bay(skin, base, 11.806, .865, 8.723, .257, 1.523, 4.32)
        for side in (-1, 1):
            bay(frame, base, 11.553, .688*side, 9.444, .082, .359, 2.572, -.31*side)
        bay(frame, base, 12.124, 0, 9.497, 1.914, .823, .331)
        if not i%2:
            bay(light, warm, 11.704, 0, 9.361, .296, .054, .065)
        if i % 5 == 3:
            lamp = bpy.data.lights.new("Grazing beam", "SPOT")
            lamp.color = (.47, .7, 1.0)
            lamp.energy = 842
            lamp.spot_size, lamp.spot_blend = 1.058, .76
            spot = bpy.data.objects.new("Grazing beam", lamp)
            studio.objects.link(spot)
            spot.location = (centre+10.54*co, 10.54*si, 6.41)
            spot.rotation_euler = V((1.63*co, 1.63*si, -3.476)).to_track_quat("-Z", "Y").to_euler()
    frame.box(stone, (centre, 0, 11.12), (32, 32, .31))
    light.band(cold, centre, 7.43, .29, 10.88)
    light.band(soft, centre, 7.94, .056, 10.88)
    floor.build()
    skin.build()
    frame.build(.013)
    light.build()

    def bank(name, offset, focus, size, rgb, watts, glossy=True):
        point = lambda p: (p[0]+centre, p[1], p[2])
        panel(studio, name, point(offset), point(focus), size, rgb, watts, glossy)

    bank("Key", (3.85, -4.55, 7.4), (1.2, 0, 1.9), (5.42, 3.9), (1, .91, .77), 1310, False)
    for side in (-1, 1):
        bank("Crown", (side*1.88, .0, 9.31), (0, 0, 1.6), (7.68, .97), (.76, .87, 1), 735)
    bank("Cool return", (-6.71, .23, 3.54), (0, 0, 1.3), (7.43, .44), (.53, .72, 1), 603)
    bank("Warm return", (6.59, .1, 3.08), (0, 0, 1.3), (7.13, .39), (1, .78, .59), 438)
    bank("Soft front", (1.5, -6.9, 2.2), (0, 0, 1.4), (6.45, .831), (.82, .92, 1), 695)
    bank("Rim", (-1.9, 5.64, 4.8), (0, 0, 2), (5.55, .73), (.49, .69, 1), 843)
    bank("Footlights", (-1.5, 4.8, .54), (0, 0, 1.5), (5.6, .23), (.49, .67, 1), 236, False)
    bank("Undercut", (-4.73, -.57, 1.11), (-1.7, 0, .26), (5.68, .45), (.91, .956, 1), 139)
    bank("Low strip", (0, -6.38, .04), (0, 0, 3.2), (6.27, .145), (.68, .86, 1), 178)
    return studio

def tunnel(scene):
    """A 125-metre proving aisle. All alignment stripes and lights stay fixed."""
    studio = bpy.data.collections.new("Vector / Brake lane")
    scene.collection.children.link(studio)
    slab = Fabrication(studio, "Vector / wearing surface")
    shell = Fabrication(studio, "Vector / concrete")
    lamps = Fabrication(studio, "Vector / diffuser panels")
    steel = Fabrication(studio, "Vector / support frames")
    graphite = material("Carbon steel", (.025, .038, .056), .35, .61)
    rail = material("Cold zinc", (.23, .285, .34), .32, .52)
    stone = material("Shuttered concrete", (.079, .105, .132), .67, .04)
    dark = material("Shadow gaps", (.013, .018, .027), .51)
    amber = material("Test boundary", (.749, .223, .033), .52)
    white = material("Lane registration", (.53, .57, .59), .43)
    frost = material("Translucent panels", (.193, .449, .687), glow=.94)
    cold = material("White strips", (.62, .81, 1), glow=5.8)
    warm = material("Tracking marks", (1, .282, .046), glow=4.9)
    slab.box(deck_finish(), (3, -27, -.0751), (32, 128, .15))
    shell.box(stone, (3, -27, 9.12), (32, 128, .42))
    for y, face in ((-89, 1), (35, -1)):
        shell.box(stone, (3, y, 4.5), (32, .51, 9.2))
        shell.box(dark, (3, y+.395*face, 2.6), (11.4, .54, 5.2))
        for side in (-1, 1):
            for k in range(9):
                steel.box(graphite, (3+side*2.855, y+.687*face, .286+k*.574), (5.661, .119, .554))
            steel.box(rail, (3+side*5.82, y+.543*face, 2.641), (.235, .72, 5.282))
            lamps.box(frost, (3+6*side, y+.652*face, 2.58), (.111, .714, 4.91))
            lamps.box(warm, (3+5.811*side, y+.911*face, 1.574), (.117, .044, 2.486))
        steel.box(rail, (3, y+.7*face, 5.338), (12.417, .981, .297))
        lamps.box(cold, (3, y+1.21*face, 5.267), (5.391, .044, .065))
    for x in (-2.3, 8.3):
        slab.box(white, (x, -27, -.000058), (.069, 125, .000072))
        slab.box(amber, (x+.15, -27, -.000058), (.105, 125, .000072))
    for x in (-6.04, -.87, 6.81, 11.92):
        slab.box(dark, (x, -27, -.000068), (.017, 125, .00005))
    for k in range(31):
        y = 33-4*k
        slab.box(white, (3, y, -.000056), (.088, 1.55, .000072))
        for j in range(4):
            slab.box(white if j else amber, (7.85, y+j-.33, -.000056),
                     (.23 if j else .56, .067, .000072))
        shell.box(graphite, (3, y, 8.37), (25.9, .412, 1.31))
        for side in (-1, 1):
            x = 3 + side*12.2
            shell.box(stone, (x, y, 4), (.58, 4, 8.4))
            steel.box(graphite, (x-side*.47, y, 4.34), (.76, .257, 8.56))
            shell.box(dark, (x-side*.51, y-2, 1.54), (.54, 3.984, 1.09))
            lamps.box(frost, (x-side*.34, y-2, 4.71), (.095, 3.81, 4.15))
            for j in range(5):
                steel.box(rail, (x-side*.81, y-2, .34+.13*j), (.155, 3.994, .065))
            steel.box(graphite, (x-side*.46, y-2, .54), (.53, 3.993, 1.09))
            steel.box(rail, (x-side*.73, y-2, 1.904), (.38, 3.992, .23))
            steel.box(graphite, (x-side*.54, y-2, 3.71), (.32, 3.99, .14))
            for j in range(6):
                steel.box(graphite, (x-side*.574, y-.345-.662*j, 4.71),
                          (.357, .076, 5.2), .385*side)
            if k % 3 == 0:
                steel.box(amber, (x-side*.88, y, 2.478), (.08, .411, 4.96))
                lamps.box(warm, (x-side*.938, y, 3.75), (.049, .233, 2.32))
            lamps.box(cold if k%3 else warm, (x-side*.748, y-2, 1.431), (.19, 3.841, .068))
            lamps.box(cold, (3+side*4.55, y-2, 7.976), (2.33, 3.14, .161))
    slab.build()
    shell.build()
    steel.build(.014)
    lamps.build()
    for k in range(11):
        y = 12-k*8.5
        panel(studio, "Roof array", (3.41, y, 7.8), (3.41, y+.37, 0),
              (10.48, 2.13), (.833, .927, 1), 1480)
        for side in (-1, 1):
            x = 3 + 8.56*side
            panel(studio, "Side array", (x, y, 2.36), (3.1, y, 1.36),
                  (7.96, .634), (.624, .787, 1) if side < 0 else (1, .851, .676), 827)
    return studio


def camera_path(name, u, p):
    # Coordinates after glTF import. The nose points towards Blender -Y.
    x, y, z = p
    s = u*u*(3-2*u)
    if name == "lift":
        return ((6.05+1.07*u, -5.86+1.91*u, 1.05+2.08*s),
                (x, -.09, .55+.69*(z-.6)), 50-6*s, 2.9)
    if name == "barrel":
        angle = .44-1.06*u
        return ((-.58+9.64*math.sin(angle), -9.64*math.cos(angle), 1.14+1.53*u),
                (x-.076, -.05, z+.136+.086*max(0, z-2.8)), 48+1.7*math.cos(TAU*u), 2.65)
    if name == "drift":
        return ((5.07-1.13*u, 7.13-1.25*u, 5.76-2.92*u),
                (x-.38+.39*u, .09, .81*z), 48+3*u, 4.1)
    if name == "contact":
        return ((-6.42-.47*u, -3.61+1.04*u, .247+.177*u),
                (x-.86, -1.283, .396+.064*(1-u)), 46+3*u, 3.7)
    if name == "park":
        return ((x-6.67+2.63*u, -5.41-2.27*u, 1.75-.84*u),
                (x-.06, -.11, .583), 49+3*u, 3.9)
    if name == "drop":
        return ((2.25+.14*u, -7.81, .45), (x+.16, y-.045, .903), 47, 4.1)
    if name == "track":
        return ((x+5.92+1.28*s, y-6.578+2.06*s, 1.128-.51*s),
                (x+.071, y-.11, .572), 48.5+1.8*u, 3.5)
    if name == "stop":
        return ((x+3.55+.146*u, y-3.17+2.524*u, .398-.14*u),
                (x+1.039, y-1.31, .431), 43+4*u, 3.58)
    if name == "runout":
        return ((x+6.481-2.789*u, y+5.642+1.843*u, 1.451-.68*s),
                (x+.165, y+.25, .58), 49+2*u, 3.74)
    raise ValueError("Missing shot " + name)


def camera(studio, name):
    data = bpy.data.cameras.new(name)
    data.sensor_width = 36
    data.clip_start, data.clip_end = .021, 90
    data.dof.use_dof = True
    data.dof.aperture_blades = 8
    obj = bpy.data.objects.new(name, data)
    obj.rotation_mode = "QUATERNION"
    studio.objects.link(obj)
    return obj


def camera_rig(studio, edit, positions):
    rig = {}
    for a, b, step, name in edit:
        obj = camera(studio, name)
        rig[name] = obj
        previous = None
        for tick in range(max(0, a-step), min(len(positions), b+step)):
            u = (tick-a)/(b-a)
            pos, target, lens, aperture = camera_path(name, u, positions[tick])
            direction = V(target)-V(pos)
            orientation = direction.to_track_quat("-Z", "Y")
            if previous is not None:
                orientation.make_compatible(previous)
            previous = orientation
            obj.location = pos
            obj.rotation_quaternion = orientation
            obj.data.lens = lens
            obj.data.dof.aperture_fstop = aperture
            obj.data.dof.focus_distance = direction.length
            for prop in ("rotation_quaternion", "location"):
                obj.keyframe_insert(data_path=prop, frame=tick)
            obj.data.keyframe_insert(data_path="lens", frame=tick)
            obj.data.keyframe_insert(data_path="dof.focus_distance", frame=tick)
    return rig


def setup(scene, args):
    render = scene.render
    render.engine = "CYCLES"
    render.resolution_percentage = 100
    render.resolution_x, render.resolution_y = args.width, args.width // 2
    render.image_settings.file_format = "PNG"
    render.image_settings.color_mode = "RGB"
    render.image_settings.color_depth = "8"
    render.image_settings.compression = 21
    render.use_persistent_data = True
    render.use_motion_blur = True
    if hasattr(render, "motion_blur_position"):
        render.motion_blur_position = "CENTER"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -1.18
    scene.world = bpy.data.worlds.new("North light")
    if not scene.world.node_tree:
        scene.world.use_nodes = True
    sky = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    sky.inputs["Color"].default_value = (.35, .54, .83, 1)
    sky.inputs["Strength"].default_value = .26
    settings = scene.cycles
    settings.samples = args.samples
    settings.max_bounces = 5
    settings.transparent_max_bounces = 7
    settings.diffuse_bounces = 2
    settings.glossy_bounces = 3
    settings.use_denoising = True
    settings.denoiser = "OPENIMAGEDENOISE"
    settings.denoising_use_gpu = args.device == "OPTIX"
    settings.use_adaptive_sampling = True
    settings.adaptive_threshold = .008
    settings.adaptive_min_samples = min(args.samples, 24)
    settings.sample_clamp_indirect = 3.5
    if args.device == "CPU":
        settings.device = "CPU"
        render.threads_mode = "FIXED"
        render.threads = 8
        return
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = args.device
    prefs.get_devices_for_type(args.device)
    for device in prefs.devices:
        device.use = device.type == args.device
    if not any(d.use for d in prefs.devices):
        raise RuntimeError("Cycles device unavailable: " + args.device)
    settings.device = "GPU"


def args_for_render():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("input", type=Path, help="Browser-exported motion GLB")
    p.add_argument("--output", "-o", type=Path, required=True, help="New directory for the render")
    p.add_argument("--take", choices=list(EDITS), default="roll")
    p.add_argument("--ticks", help="Comma-separated source ticks for stills only")
    p.add_argument("--device", choices=("CPU", "OPTIX", "CUDA", "METAL", "HIP"), default="CPU")
    p.add_argument("--width", type=int, default=1920, help="Output width in pixels, 2:1 gate")
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--checker", type=Path, default=VERIFY, help="Path to verify-motion-glb.py")
    p.add_argument("--frames-only", action="store_true", help="Skip MP4 encoding")
    p.add_argument("--ffmpeg", type=Path, help="Path to an FFmpeg executable with libx264")
    p.add_argument("--resume", action="store_true", help="Reuse finished frames from an identical run")
    args = p.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else None)
    if args.width < 64 or args.width % 4 or args.samples < 1:
        p.error("Width must be a multiple of four. Use at least one sample.")
    args.output = args.output.resolve()
    args.input = args.input.resolve(strict=True)
    args.checker = args.checker.resolve(strict=True)
    if args.output.exists() and not args.resume:
        p.error("Expected a new output directory. Use --resume after an interrupted render.")
    return args


def locate_encoder(path):
    if path:
        return str(path.resolve(strict=True))
    encoder = shutil.which("ffmpeg")
    if not encoder:
        try:
            from imageio_ffmpeg import get_ffmpeg_exe
            encoder = get_ffmpeg_exe()
        except ImportError as exc:
            raise RuntimeError("Supply --ffmpeg, install imageio-ffmpeg, or use --frames-only") from exc
    return encoder


def plan(take, info, ticks):
    edit = EDITS[take]
    kind, event = {
        "roll": ("roadster", "air"),
        "strike": ("range", "contact"),
        "braking": ("roadster", "brake"),
    }[take]
    if (info["states"] != edit[-1][1] or info["kind"] != kind or
            not info.get("travel", kind == "range") or
            not any(mark["kind"] == event for mark in info["events"])):
        raise ValueError("This edit requires the matching complete motion GLB with travel enabled.")
    if ticks is None:
        return [(i, step, name) for a, b, step, name in edit for i in range(a, b, step)]
    values = [int(k) for k in ticks.split(",")]
    if not values or len(set(values)) != len(values) or min(values) < 0 or max(values) >= info["states"]:
        raise ValueError("Expected unique in-range preview ticks.")
    return [(i, step, name) for i in values for a, b, step, name in edit if a <= i < b]


def encode(encoder, directory, take, manifest, movie):
    sequence = manifest["frames"]
    fps = manifest["outputFps"]
    cuts = [f"{i/fps:.9f}" for i, row in enumerate(sequence)
            if i == 0 or row[2] != sequence[i-1][2]]
    args = [encoder, "-v", "error", "-nostdin", "-n", "-framerate", str(fps),
            "-start_number", "0", "-i", "f%05d.png", "-frames:v", str(len(sequence)),
            "-map", "0:v:0", "-an", "-map_metadata", "-1",
            "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p",
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "iec61966-2-1",
            "-color_range", "tv", "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-threads", "8",
            "-g", str(fps*2), "-force_key_frames", ",".join(cuts), "-movflags", "+faststart",
            "-metadata", "title=Roadster Flight Lab / " + take,
            "-metadata", "comment=Source glTF SHA-256 " + manifest["glbSha256"]]
    temporary = directory / ("encode-" + uuid.uuid4().hex + ".mp4")
    try:
        subprocess.run([*args, temporary.name], cwd=directory, check=True)
        # Require a complete decode with the expected frame count.
        run = subprocess.run([encoder, "-v", "error", "-xerror", "-nostdin", "-i", temporary.name,
                              "-map", "0:v:0", "-progress", "pipe:1", "-f", "null", "-"],
                             cwd=directory, check=True, capture_output=True, text=True)
        frames = [int(line.split("=")[1]) for line in run.stdout.splitlines() if line.startswith("frame=")]
        if not frames or frames[-1] != len(sequence):
            raise RuntimeError("Unexpected number of decoded frames")
        temporary.rename(movie)
    finally:
        temporary.unlink(missing_ok=True)


def png_valid(path, width):
    if not path.is_file() or path.stat().st_size < 64:
        return False
    with path.open("rb") as f:
        header = f.read(24)
        f.seek(-12, 2)
        end = f.read()
    return (header[:8] == b"\x89PNG\r\n\x1a\n" and
            struct.unpack(">II", header[16:]) == (width, width // 2) and
            end == b"\x00\x00\x00\x00IEND\xaeB\x60\x82")


def run_render(args, scene, rig, sequence):
    for i, (tick, step, name) in enumerate(sequence):
        path = args.output / ("tick%04d.png" % tick if args.ticks else "f%05d.png" % i)
        if args.resume and png_valid(path, args.width):
            continue
        if path.exists():
            raise FileExistsError(path)
        start = time.monotonic()
        scene.camera = rig[name]
        scene.render.motion_blur_shutter = step*SHUTTER
        scene.frame_set(tick)
        pending = args.output / ("render-" + uuid.uuid4().hex + ".png")
        scene.render.filepath = str(pending)
        try:
            result = bpy.ops.render.render(write_still=True)
            if "FINISHED" not in result or not png_valid(pending, args.width):
                raise RuntimeError("Failed to render " + str(path))
            pending.rename(path)
        finally:
            pending.unlink(missing_ok=True)
        print("SHOT", i+1, name, tick, f"{time.monotonic()-start:.2f}s", flush=True)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    args = args_for_render()
    verifier = runpy.run_path(str(args.checker))
    data, binary, info, digest = verifier["read_glb"](args.input)
    edit = EDITS[args.take]
    sequence = plan(args.take, info, args.ticks)
    movie = args.output / ("roadster-flight-lab-" + args.take + ".mp4")
    if movie.exists():
        raise FileExistsError(movie)
    encoder = None if args.frames_only or args.ticks else locate_encoder(args.ffmpeg)
    manifest = {
        "take": args.take, "glbSha256": digest, "modelBuildId": info["modelBuildId"],
        "modelVersion": info["modelVersion"], "blender": bpy.app.version_string,
        "scriptSha256": sha256(Path(__file__)), "checkerSha256": sha256(args.checker),
        "width": args.width, "height": args.width//2, "samples": args.samples,
        "device": args.device, "recordStart": info["first"], "recordEnd": info["last"],
        "events": info["events"], "sourceHz": info["frequencyHz"], "outputFps": FPS,
        "preview": args.ticks is not None, "frameColumns": ["glbTick", "tickStride", "camera"],
        "shutterFraction": SHUTTER, "frames": sequence,
        "scope": info["scope"], "edit": EDITS[args.take],
    }
    filename = args.output / "manifest.json"
    if args.resume:
        if json.loads(filename.read_text(encoding="utf8")) != json.loads(json.dumps(manifest)):
            raise ValueError("Resume requires identical inputs, scripts, Blender and render settings.")
    else:
        args.output.mkdir(parents=True)
        filename.write_text(json.dumps(manifest, indent=2), encoding="utf8")

    # This import verifies every tick of a movie, or a spread of poses and
    # event ticks for stills. The source objects are never keyed or moved here.
    verifier["verify"](args.input, argparse.Namespace(all=not args.ticks, blend=None))
    scene = bpy.context.scene
    setup(scene, args)
    keys = verifier["load_keys"](data, binary)
    root = data["scenes"][data.get("scene", 0)]["nodes"][0]
    positions = []
    for tick in range(info["states"]):
        x, y, z = verifier["sample"](keys, root, "translation", tick/120, [0, 0, 0])
        positions.append((x, -z, y))
    studio = tunnel(scene) if args.take == "braking" else pavilion(scene, -1.71 if args.take == "roll" else 0)
    rig = camera_rig(studio, edit, positions)
    run_render(args, scene, rig, sequence)
    if encoder:
        encode(encoder, args.output, args.take, manifest, movie)
        print("MOVIE", movie.name, sha256(movie), flush=True)


if __name__ == "__main__":
    main()
