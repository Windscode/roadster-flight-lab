"""Check Roadster Motion GLBs against the Blender animation import.

    blender --background --factory-startup --python-exit-code 1 \
      --python scripts/verify-motion-glb.py -- clip.glb --all
    python scripts/verify-motion-glb.py clip.glb --blend clip.blend

Only the art workstation needs bpy. The application exports portable glTF
animation without installing any Python runtime. Run on trusted local assets.
"""

import argparse
import bisect
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector


def require(value, text):
    if not value:
        raise ValueError(text)


def read_glb(path):
    raw = path.read_bytes()
    magic, version, length, size, tag = struct.unpack_from("<4sIII4s", raw)
    require(magic == b"glTF" and length == len(raw) and version == 2 and tag == b"JSON",
            "Expected a binary glTF 2 model")
    data = json.loads(raw[20:20 + size])
    require(len(data["buffers"]) == 1 and all("uri" not in part for part in
            data["buffers"] + data.get("images", [])), "Expected a self-contained asset")
    n_bytes, kind = struct.unpack_from("<I4s", raw, 20 + size)
    require(kind == b"BIN\0" and n_bytes + size + 28 == length, "GLB binary chunk")
    require(len(data.get("animations", [])) == 1, "Expected a single motion take")
    roots = data["scenes"][data.get("scene", 0)]["nodes"]
    require(len(roots) == 1, "Expected one model root")
    info = data["nodes"][roots[0]]["extras"]["motion"]
    require(info["schema"] == "roadster.motion" and info["version"] == 1, "Motion schema")
    require(info["states"] == info["last"] - info["first"] + 1 and
            info["frequencyHz"] == 120 and info["states"] > 1, "Clock metadata")
    return data, memoryview(raw)[28 + size:], info, hashlib.sha256(raw).hexdigest()


def load_keys(data, binary):
    def floats(index):
        a = data["accessors"][index]
        view = data["bufferViews"][a["bufferView"]]
        require(a["componentType"] == 5126 and "byteStride" not in view and "sparse" not in a,
                "Motion samples must be packed float32")
        width = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        count = a["count"] * width
        offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        return struct.unpack_from("<" + str(count) + "f", binary, offset)

    # Keep only tagged mechanisms. Their unique IDs survive localization,
    # duplicate mesh display names and Blender's automatic suffixes.
    keys = {}
    clip = data["animations"][0]
    for ch in clip["channels"]:
        ident, attr = ch["target"]["node"], ch["target"]["path"]
        if not data["nodes"][ident].get("extras", {}).get("mechanism"):
            continue
        sampler = clip["samplers"][ch["sampler"]]
        require(sampler.get("interpolation", "LINEAR") == "LINEAR", "Unexpected interpolation")
        t = floats(sampler["input"])
        v = floats(sampler["output"])
        require(t[0] == 0 and all(b > a for a, b in zip(t, t[1:])) and not len(v) % len(t),
                "Invalid key spacing")
        keys[ident, attr] = (t, v, len(v) // len(t))
    return keys


def sample(keys, i, name, t, base):
    if (i, name) not in keys:
        return base
    times, array, stride = keys[i, name]
    j = min(len(times) - 1, bisect.bisect_left(times, t))
    b = array[j * stride:(j + 1) * stride]
    # Check at the physical ticks. Blender and glTF both use float32 time.
    if not j or abs(t - times[j]) < 0.000002:
        return b
    a = array[(j - 1) * stride:j * stride]
    if abs(t - times[j - 1]) < 0.000002:
        return a
    mix = min(1., max(0., (t - times[j - 1]) / (times[j] - times[j - 1])))
    if name != "rotation":
        return [x + mix * (y - x) for x, y in zip(a, b)]
    left = Quaternion((a[3], *a[:3]))
    right = Quaternion((b[3], *b[:3]))
    q = left.slerp(right, mix)
    return (q.x, q.y, q.z, q.w)


def references(data, scene):
    targets = {}
    for obj in scene.objects:
        if "mechanism" in obj:
            code = obj["mechanism"]
            require(code not in targets, "Repeated Blender mechanism " + code)
            targets[code] = obj
    source = [(i, node, node.get("extras", {}).get("mechanism"))
              for i, node in enumerate(data["nodes"])]
    names = [name for _, _, name in source if name]
    require(len(names) >= 20 and sorted(names) == sorted(targets), "Missing tagged mechanisms")
    return [(i, node, targets[name]) for i, node, name in source if name]


def verify(path, args):
    data, binary, info, digest = read_glb(path)
    keys = load_keys(data, binary)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = info["frequencyHz"]
    scene.render.fps_base = 1.
    result = bpy.ops.import_scene.gltf(filepath=str(path.resolve()), import_pack_images=True)
    require('FINISHED' in result and bpy.data.actions, "Blender could not import animation")
    parts = references(data, scene)
    end = info["states"] - 1
    scene.frame_start = 0
    scene.frame_end = end
    events = {e["step"] - info["first"] for e in info["events"]}
    ticks = (range(end + 1) if args.all else
             sorted({round(end * k / 60) for k in range(61)} | events))
    # Blender maps [x,y,z] to [x,-z,y]. Compare the complete local 3x3
    # matrix rather than decomposing rotations through a mirrored wheel.
    basis = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    inv = basis.transposed()
    errors = {"translationM": 0., "basis": 0., "weight": 0.}
    weights = 0
    for step in ticks:
        scene.frame_set(step)
        t = step / scene.render.fps
        for idx, node, obj in parts:
            pos = sample(keys, idx, "translation", t, node.get("translation", [0, 0, 0]))
            q = sample(keys, idx, "rotation", t, node.get("rotation", [0, 0, 0, 1]))
            s = sample(keys, idx, "scale", t, node.get("scale", [1, 1, 1]))
            expected = basis @ Matrix.LocRotScale(Vector(pos), Quaternion((q[3], *q[:3])),
                                                 Vector(s)) @ inv
            m = obj.matrix_local
            errors["translationM"] = max(errors["translationM"],
                                         (expected.translation - m.translation).length)
            errors["basis"] = max(errors["basis"], max(abs(expected[r][c] - m[r][c])
                                                        for r in range(3) for c in range(3)))
            if (idx, "weights") in keys:
                ref = sample(keys, idx, "weights", t, [])
                actual = [block.value for block in obj.data.shape_keys.key_blocks][1:]
                require(len(ref) == len(actual), "Missing shape keys " + obj.name)
                errors["weight"] = max(errors["weight"], max(abs(x-y) for x, y in zip(actual, ref)))
                weights += len(ref)
    report = {"file": path.name, "sha256": digest, "blender": bpy.app.version_string,
              "modelBuildId": info["modelBuildId"], "kind": info["kind"], "fps": scene.render.fps,
              "states": info["states"], "checked": len(ticks), "mechanisms": len(parts),
              "shapeWeightsChecked": weights, "maxError": errors}
    print("Motion check", json.dumps(report), flush=True)
    require(errors["translationM"] < 0.0003 and errors["basis"] < 0.0005 and
            errors["weight"] < 0.0003, "Imported motion differs from GLB samples")
    if args.blend:
        for e in info["events"]:
            scene.timeline_markers.new(e["kind"], frame=e["step"] - info["first"])
        scene.frame_set(0)
        scene["motion_source_sha256"] = digest
        scene["motion_build"] = info["modelBuildId"]
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()), compress=True)
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path, nargs="+")
    parser.add_argument("--all", action="store_true", help="Check every tick")
    parser.add_argument("--blend", type=Path, help="Write an editable 120 fps project")
    parser.add_argument("--report", type=Path, help="Write JSON verification results")
    argv = sys.argv
    args = parser.parse_args(argv[argv.index("--")+1:] if "--" in argv else argv[1:])
    if args.blend:
        require(len(args.input) == 1 and args.blend.suffix.lower() == ".blend", "Need one blend path")
        require(not args.blend.exists(), "Destination .blend exists")
    reports = [verify(path, args) for path in args.input]
    if args.report:
        args.report.write_text(json.dumps(reports, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
