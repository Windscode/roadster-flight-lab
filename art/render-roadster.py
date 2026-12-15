"""Render the workshop GLB in an independent, self-contained Cycles studio.

Use Python with bpy, or launch Blender in a separate background process.
See docs/vehicle-art.md for command examples and the coordinate convention.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy
import sys

import bpy
from mathutils import Vector


# Vehicle frame after Blender import. Distances in metres, lenses in mm.
# A camera-facing cyclorama keeps the same horizon in all six views.
VIEWS = {
    "front": ((5.32, -6.65, 1.15), (0, -.10, -.024), 49),
    "rear": ((-4.9, 7.12, 1.22), (0, .095, -.036), 51),
    "low": ((5.34, -6.41, .47), (0, -.10, -.032), 49),
    "side": ((8.17, -.18, .225), (0, 0, .005), 48),
    "nose": ((0, -7.48, .46), (0, 0, .023), 62),
    "wheel": ((3.09, 2.23, .06), (.998, 1.26, -.13), 44),
}
BACKENDS = ("OPTIX", "CUDA", "METAL", "HIP", "ONEAPI")
VERIFY = Path(__file__).resolve().parents[1] / "scripts" / "verify-roadster-glb.py"


def choose_device(scene, requested):
    if requested != "CPU":
        prefs = bpy.context.preferences.addons["cycles"].preferences
        supported = {item[0] for item in prefs.get_device_types(bpy.context)}
        prefs.refresh_devices()
        for backend in BACKENDS:
            if requested not in ("AUTO", backend) or backend not in supported:
                continue
            if not any(device.type == backend for device in prefs.devices):
                continue
            prefs.compute_device_type = backend
            for device in prefs.devices:
                device.use = device.type == backend
            scene.cycles.device = "GPU"
            return backend
        if requested != "AUTO":
            raise RuntimeError(f"No Cycles device available for {requested}")
    scene.cycles.device = "CPU"
    return "CPU"


def setup_render(scene, args):
    scene.render.engine = "CYCLES"
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = .009
    scene.cycles.max_bounces = 8
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 4
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = args.width
    scene.render.resolution_y = round(args.width * 9 / 16)
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -1.35
    return choose_device(scene, args.device)


def floor_material():
    material = bpy.data.materials.new("Trowelled basalt")
    if not material.node_tree:
        material.use_nodes = True
    nodes = material.node_tree.nodes
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (.045, .052, .072, 1)
    shader.inputs["Metallic"].default_value = .084
    shader.inputs["Roughness"].default_value = .417
    shader.inputs["Specular IOR Level"].default_value = .35
    tex = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 42
    noise.inputs["Detail"].default_value = 3.5
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = .24
    bump.inputs["Distance"].default_value = .0042
    tex.location = (-1050, 100)
    noise.location = (-830, 100)
    bump.location = (-565, 100)
    links = material.node_tree.links
    links.new(tex.outputs["Object"], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    return material


def add_cyclorama(collection, coord, floor):
    # Place the bend beyond every light to avoid cutting a reflection in half.
    profile = [(-20, floor), (6.59, floor)]
    for i in range(41):
        angle = math.pi * i / 80
        profile.append((6.60 + 2.55 * math.sin(angle),
                        floor + 2.55 * (1 - math.cos(angle))))
    profile.extend([(9.15, floor + 2.57), (9.15, 12)])
    points = [coord(x, d, z) for d, z in profile for x in (-22, 22)]
    faces = [(i, i + 1, i + 3, i + 2) for i in range(0, len(points) - 2, 2)]
    mesh = bpy.data.meshes.new("Cyclorama")
    mesh.from_pydata(points, [], faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.materials.append(floor_material())
    collection.objects.link(bpy.data.objects.new("Cyclorama", mesh))


def orient(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def build_studio(scene, view, floor):
    studio = bpy.data.collections.new("Roadster / Cycles studio")
    scene.collection.children.link(studio)
    eye, target, lens = VIEWS[view]
    cam = bpy.data.cameras.new("36 mm gate")
    cam.lens = lens
    cam.sensor_width = 36
    cam.clip_start = .01
    cam.clip_end = 80
    camera = bpy.data.objects.new("Camera / " + view, cam)
    studio.objects.link(camera)
    camera.location = eye
    orient(camera, target)
    scene.camera = camera

    depth = Vector((-eye[0], -eye[1], 0)).normalized()
    side = Vector((depth.y, -depth.x, 0))

    def coord(x, y, z):
        return x * side + y * depth + Vector((0, 0, z))

    add_cyclorama(studio, coord, floor)
    scene.world = bpy.data.worlds.new("Cool ambient")
    if not scene.world.node_tree:
        scene.world.use_nodes = True
    background = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs["Color"].default_value = (.278, .356, .505, 1)
    background.inputs["Strength"].default_value = .42

    def panel(name, width, height, position, aim, rgb, watts, glossy=True):
        data = bpy.data.lights.new(name, "AREA")
        data.shape = "RECTANGLE"
        data.size = width
        data.size_y = height
        data.color = rgb
        data.energy = watts
        light = bpy.data.objects.new(name, data)
        studio.objects.link(light)
        light.location = position
        orient(light, aim)
        light.visible_glossy = glossy

    # World-fixed strip lights trace the panel edges. Broad fill sources
    # avoid printing an extra white rectangle on the canopy.
    panel("Loft", .64, 7.66, (-2.42, .01, 5.94), (.76, 0, 0), (1, .95, .819), 715)
    panel("Top ribbon", .32, 8.4, (1.72, .01, 5.29), (-.31, 0, 0), (.79, .90, 1), 277, False)
    panel("Passenger shoulder", 6.58, .35, (-4.09, .03, .99), (.07, 0, .33), (.82, .91, 1), 204)
    panel("Driver shoulder", 7.09, .336, (4.25, .011, 1.41), (0, 0, .28), (1, .89, .81), 334)
    panel("Nose fill", 3.78, .55, (.13, -5.12, 1.12), (0, -.15, .13), (.81, .875, 1), 309)
    panel("Rear seam", 2.82, .34, (.11, 4.13, .71), (0, .12, .08), (.652, .81, 1), 233)
    # These five rotate with the selected view and the backdrop.
    panel("Key", 2.16, 3.53, coord(2.68, -4.19, 4.33), (0, 0, .18), (1, .955, .829), 282, False)
    panel("Sweep", 5.73, .21, coord(.1, 5.93, .24), coord(.1, 9.14, 1.86), (.277, .471, 1), 252, False)
    panel("Rim edge", 3.94, .44, coord(-2.23, 2.95, 3.55), (0, 0, 0), (.822, .924, 1), 196)
    panel("Rim wash", 4.85, 2.57, coord(-2.97, -2.4, 2.59), (0, 0, -.23), (.942, .961, 1), 275, False)
    panel("Silver edge", .74, 5.79, coord(2.3, 1.49, 5.08), (0, 0, .036), (.67, .82, 1), 170)


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Workshop GLB")
    parser.add_argument("--output", "-o", type=Path, required=True, help="New PNG")
    parser.add_argument("--blend", type=Path, help="Optional new .blend including the studio")
    parser.add_argument("--view", choices=VIEWS, default="front")
    parser.add_argument("--width", type=int, default=1920, help="Width in pixels, 16:9 aspect")
    parser.add_argument("--samples", type=int, default=64, help="Maximum Cycles samples")
    parser.add_argument("--device", choices=("AUTO", "CPU", *BACKENDS), default="AUTO")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else None
    args = parser.parse_args(argv)
    if args.width <= 0 or args.samples <= 0:
        parser.error("Width and sample count must be positive")
    args.input = args.input.resolve(strict=True)
    for key, suffix in (("output", ".png"), ("blend", ".blend")):
        value = getattr(args, key)
        if value:
            dest = value.resolve()
            if dest.exists() or dest.suffix.lower() != suffix:
                parser.error("Expected a new " + suffix + " path for --" + key)
            dest.parent.mkdir(parents=True, exist_ok=True)
            setattr(args, key, dest)
    return args


def main():
    args = parse_args()
    # Use the same checks as the standalone verifier, before adding a camera,
    # floor or lights. This imports and validates an actual workshop export.
    verify = runpy.run_path(str(VERIFY))["inspect"]
    report = verify(args.input)
    scene = bpy.context.scene
    device = setup_render(scene, args)
    build_studio(scene, args.view, report["lowestPointZM"] - .000002)
    source = hashlib.sha256(args.input.read_bytes()).hexdigest()
    scene["roadster_glb_sha256"] = source
    scene["roadster_view"] = args.view
    scene["roadster_studio_version"] = 2
    if args.blend:
        # Keep shared studios portable. Blender resolves // from the .blend
        # location, while this invocation must honour the caller's PNG path.
        scene.render.filepath = "//renders/" + args.output.name
        saved = bpy.ops.wm.save_as_mainfile(filepath=str(args.blend), compress=True,
                                            relative_remap=False)
        if "FINISHED" not in saved or not args.blend.is_file():
            raise RuntimeError("Blender did not write the requested studio")
    scene.render.filepath = str(args.output)
    if "FINISHED" not in bpy.ops.render.render(write_still=True) or not args.output.is_file():
        raise RuntimeError("Cycles did not write the requested PNG")
    report.update(view=args.view, backend=device, samples=scene.cycles.samples,
                  width=scene.render.resolution_x, height=scene.render.resolution_y,
                  glbSha256=source, image=args.output.name)
    print(json.dumps(report))


if __name__ == "__main__":
    main()
