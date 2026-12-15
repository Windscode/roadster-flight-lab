"""Inspect a workshop GLB in a separate, headless Blender process.

    blender --background --factory-startup --python-exit-code 1 \
        --python scripts/verify-roadster-glb.py -- car.glb
    python scripts/verify-roadster-glb.py car.glb --blend car.blend

The Python form requires the bpy distribution. No Blender dependency is
needed by the browser, the model generator or the normal Node tests.
"""

import argparse
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector


def require(condition, message):
    if not condition:
        raise ValueError(message)


def workshop_data(path):
    with path.open("rb") as stream:
        magic, version, length, chunk_length, tag = struct.unpack(
            "<4sIII4s", stream.read(20)
        )
        require(magic == b"glTF" and version == 2, "Expected a binary glTF 2 file")
        require(tag == b"JSON" and length == path.stat().st_size, "Invalid GLB header")
        gltf = json.loads(stream.read(chunk_length))
    for entry in gltf["buffers"] + gltf.get("images", []):
        require("uri" not in entry, "Workshop assets must be self-contained")
    roots = gltf["scenes"][gltf.get("scene", 0)]["nodes"]
    require(len(roots) == 1, "Expected one vehicle root")
    info = gltf["nodes"][roots[0]]["extras"]["workshop"]
    require(info["schema"] == "roadster.vehicle-workshop" and info["version"] == 1,
            "Unexpected workshop schema")
    return info, len(gltf.get("images", []))


def check_pose(scene, info):
    # glTF +Y up becomes Blender +Z up. Forward +Z maps to Blender -Y.
    def check(name, x, y, z):
        obj = scene.objects.get(name)
        require(obj is not None, "Missing pivot " + name)
        actual = obj.matrix_world.translation
        expected = Vector((x, -z, y))
        require((actual - expected).length < 1e-5, f"{name} at {actual}, expected {expected}")
        return obj

    spec, pose = info["geometry"], info["pose"]
    for wheel in pose["wheelStates"]:
        slot = wheel["id"]
        x = spec["wheelTrackHalf"] * (1 if slot[1] == "L" else -1)
        z = spec["wheelbaseHalf"] * (1 if slot[0] == "F" else -1)
        y = spec["suspensionMountY"] - wheel["suspensionLength"]
        mount = check(slot + " / upright", x, y, z)
        check(slot + " / wheel", x, y, z)
        axis = mount.matrix_world.to_3x3() @ Vector((1, 0, 0))
        steer = wheel["steer"]
        expected = Vector((math.cos(steer), math.sin(steer), 0))
        require((axis - expected).length < 1e-5, "Incorrect steering axis on " + slot)
    for point in pose["liftOutlets"]:
        slot = ("F" if point["z"] > 0 else "R") + ("L" if point["x"] > 0 else "R")
        check("lift-" + slot, **point)
    check("Air brake · active rear wing", **pose["wing"]["position"])
    body = scene.objects.get("02 / monocoque")
    require((body is None) == bool(info["cutaway"]), "Body visibility mismatch")


def inspect(path):
    require(bpy.app.background, "Run in a separate headless process")
    info, expected_images = workshop_data(path)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result = bpy.ops.import_scene.gltf(filepath=str(path), import_pack_images=True)
    require("FINISHED" in result, "Blender glTF import failed")
    bpy.context.view_layer.update()
    scene = bpy.context.scene
    check_pose(scene, info)
    bounds_min = [math.inf] * 3
    bounds_max = [-math.inf] * 3
    meshes = triangles = 0
    for obj in scene.objects:
        require(obj.type in {"MESH", "EMPTY"}, "Unexpected object " + obj.name)
        if obj.type != "MESH":
            continue
        require(len(obj.material_slots) > 0, "Missing material on " + obj.name)
        meshes += 1
        obj.data.calc_loop_triangles()
        triangles += len(obj.data.loop_triangles)
        matrix = obj.matrix_world.copy()
        for vertex in obj.data.vertices:
            for i, value in enumerate(matrix @ vertex.co):
                require(math.isfinite(value), "Invalid vertex coordinate")
                bounds_min[i] = min(bounds_min[i], value)
                bounds_max[i] = max(bounds_max[i], value)
    dimensions = [round(hi - lo, 5) for hi, lo in zip(bounds_max, bounds_min)]
    require(1.9 < dimensions[0] < 2.65 and 4.5 < dimensions[1] < 4.95,
            "Unexpected dimensions " + str(dimensions))
    require(meshes == info["cost"]["meshes"], "Visible mesh count changed")
    require(triangles == info["cost"]["triangles"], "Triangle count changed")
    textures = [image for image in bpy.data.images if image.packed_file]
    require(len(textures) >= expected_images, "Missing embedded texture")
    return {
        "blender": bpy.app.version_string,
        "quality": info["cost"]["geometryQuality"],
        "cutaway": info["cutaway"],
        "mountStudy": info.get("mountStudy", False),
        "meshInstances": meshes,
        "triangles": triangles,
        "packedTextures": len(textures),
        "lowestPointZM": bounds_min[2],
        "widthLengthHeightM": dimensions,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--blend", type=Path, help="Save to a new .blend file")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else None)
    summary = inspect(args.input.resolve(strict=True))
    if args.blend:
        target = args.blend.resolve()
        require(target.suffix.lower() == ".blend" and not target.exists(),
                "Choose a new .blend filename")
        bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    print(json.dumps(summary, ensure_ascii=False))
