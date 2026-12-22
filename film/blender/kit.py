"""One night item: a kit layer still, a window of one, or a short loop/action clip (STORYBOARD.md, '3D scene specs').

    blender -b --factory-startup --python-exit-code 1 -P film/blender/kit.py -- --item w4 --out film/blender/out --render
    options: --engine EEVEE   --samples N   --scale 50   --frames 1-60   --list

Stills render as half-float multilayer EXR (every light group as its own pass, plus denoising albedo and normal), so
regrade.py makes the graded variants without re-rendering. Clips render the same way, one EXR per frame, and skip
frames that already exist (a stopped night resumes where it stopped). A window item renders only a region of its kit
frame (render border, cropped) and writes <item>-window.json = {kit, w, h, x, y, cw, ch}: where that region sits in the
kit's pixels, so HyperFrames lays the clip exactly over the still.

Without --render (the cloud look-dev path) it only builds and sets the item up; film/tools/render_frames.py renders.
The kit names, sizes and layers are in kits.py. The numbers below follow the storyboard's render table.
"""
import bpy, os, sys, json, math, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from bpy_extras.object_utils import world_to_camera_view
import kits as KT
import kobe as K
import world_s1 as W

S1 = dict(samples=128)
ITEMS = {
    # ---- look test (night 1 opens with it): kit W at 1920x1080 in Cycles 128 and EEVEE 64, plus one flame frame each
    "lt-w":     dict(kit="w", layer=None, size=(1920, 1080), samples=128, test=True),
    "lt-wfire": dict(kit="w", layer=None, window=("fire", 1920, 1080), samples=128, test=True),
    "lt-wkobe": dict(kit="w", layer=None, window=("kobe", 1920, 1080), samples=128, test=True),
    "lt-f":     dict(kit="w", layer="f", window=("flames", 1024, 1024), samples=64, test=True),
    # ---- kit W, 4096x2304: 8 layers, the flame loop F, Kobe's wide actions WK
    "w1": dict(kit="w", layer="w1", samples=32), "w2": dict(kit="w", layer="w2", samples=16),
    **{f"w{i}": dict(kit="w", layer=f"w{i}", **S1) for i in range(3, 9)},
    "f":  dict(kit="w", layer="f", window=("flames", 1024, 1024), frames=(1, 60), samples=64, loop="flames"),
    "wk": dict(kit="w", layer="w7", window=("head", 800, 640), frames=(1, 60), samples=96, act=[(1, 24, "lift"), (25, 60, "withdraw")]),
    # ---- kit C, 2880x1620
    "c1": dict(kit="c", layer="c1", samples=256), "c2": dict(kit="c", layer="c2", **S1),
    "cf": dict(kit="c", layer="cf", window=("flames", 1200, 900), frames=(1, 60), samples=64, loop="flames"),
    "ck": dict(kit="c", layer="c2", window=("head", 1600, 1300), frames=(1, 42), samples=64, act=[(1, 36, "turn"), (37, 42, "blink")]),
    # ---- kit R 4096x2304, R-L 2880x1620 and the lamp flame loop LF
    **{f"r{i}": dict(kit="r", layer=f"r{i}", **S1) for i in range(1, 5)},
    "rl1": dict(kit="rl", layer="rl1", **S1),
    "lf": dict(kit="rl", layer="lf", window=("lampflame", 600, 800), frames=(1, 30), samples=64, loop="lamp"),
}
TARGETS = {   # what a window centres on: an object group, or a named point
    "flames": lambda st: [o for o in bpy.data.objects if o.get("group") == "flames"],
    "lampflame": lambda st: [o for o in bpy.data.objects if o.get("group") == "lampflame"],
    "head": lambda st: [st["kobe"]["head"]],
    "kobe": lambda st: [o for o in bpy.data.objects if o.get("group") == "kobe"],
    "fire": lambda st: [o for o in bpy.data.objects if o.get("group") in ("hearth", "flames")],
}


def window(sc, st, target, cw, ch, W_, H_):
    """Centre a cw x ch region of the W_ x H_ kit frame on the target's projected bounding box; clamp it inside."""
    xs, ys = [], []
    for o in TARGETS[target](st):
        for c in o.bound_box:
            p = world_to_camera_view(sc, sc.camera, o.matrix_world @ Vector(c))
            if p.z > 0: xs.append(p.x * W_); ys.append((1 - p.y) * H_)
    cx, cy = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2) if xs else (W_ / 2, H_ / 2)
    if target == "fire": cy -= ch * .18                                       # show the trunk's lit bark above the fire
    x = int(round(min(max(cx - cw / 2, 0), W_ - cw))); y = int(round(min(max(cy - ch / 2, 0), H_ - ch)))
    r = sc.render; r.use_border = True; r.use_crop_to_border = True
    r.border_min_x, r.border_max_x = x / W_, (x + cw) / W_
    r.border_min_y, r.border_max_y = 1 - (y + ch) / H_, 1 - y / H_             # Blender's border runs bottom-up
    return {"x": x, "y": y, "cw": cw, "ch": ch, "bbox": [round(min(xs or [0])), round(min(ys or [0])), round(max(xs or [0])), round(max(ys or [0]))]}


def key_lamp(frames, period=30):
    sock = bpy.data.materials["lamp_flame"].node_tree.nodes["lamp_t"].outputs[0]
    for f in frames:
        sock.default_value = ((f - 1) % period) / period; sock.keyframe_insert("default_value", frame=f)


def exr_out(sc, path):
    im = sc.render.image_settings
    im.file_format = "OPEN_EXR_MULTILAYER"; im.color_depth = "16"; im.exr_codec = "DWAA"
    try: im.color_mode = "RGBA"
    except Exception: pass
    sc.render.filepath = path


def setup(name, A):
    it = dict(ITEMS[name]); kit = it["kit"]; size = it.get("size") or KT.KITS[kit]["size"]
    st = KT.build_all(); sc = C.scene
    engine = A.get("engine", "CYCLES").upper(); samples = int(A.get("samples", it["samples"] if engine == "CYCLES" else 64))
    setup_render(sc, size[0], size[1], samples, engine=engine)
    sc.render.resolution_percentage = int(A.get("scale", 100))
    vl = sc.view_layers[0]
    try: vl.cycles.denoising_store_passes = True                           # albedo and normal for regrade's denoise
    except Exception as e: print("KIT: no denoising passes:", repr(e))
    vl.use_pass_z = False
    sc.render.use_compositing = False                                        # the grade happens in regrade.py
    W.key_flames(range(1, 61))
    if "lamp_flame" in bpy.data.materials and "lamp_t" in bpy.data.materials["lamp_flame"].node_tree.nodes: key_lamp(range(1, 31))
    rig = st["kobe"]["rig"]
    if it.get("act"): K.act(rig, it["act"])
    else: K.pose(rig, 1)
    KT.apply(kit, it["layer"], sc)
    f0, f1 = it.get("frames", (1, 1))
    if A.get("frames"): f0, f1 = (int(v) for v in str(A["frames"]).split("-"))
    sc.frame_start, sc.frame_end = f0, f1; sc.frame_set(f0)
    L = KT.KITS[kit]["layers"].get(it["layer"]) or {"name": "beauty", "opaque": True}
    info = {"item": name, "kit": kit, "layer": it["layer"] or "beauty", "name": L["name"], "opaque": bool(L.get("opaque")),
            "blend": L.get("blend", "normal"), "w": size[0], "h": size[1], "frames": [f0, f1],
            "engine": sc.render.engine, "samples": samples, "fps": 30}
    if it.get("window"):
        tgt, cw, ch = it["window"]; C.view_layer.update()
        info.update(window(sc, st, tgt, cw, ch, size[0], size[1]))
    return it, st, sc, info


def main():
    A = args(); T0 = time.time()
    if A.get("list"): print("KIT ITEMS", " ".join(ITEMS)); return
    name = A.get("item") or sys.exit("KIT: --item <name> (see --list)")
    it, st, sc, info = setup(name, A)
    print("KIT", json.dumps(info), f"built in {time.time() - T0:.1f}s", flush=True)
    if A.get("points") and it["kit"] == "r":                                # r-screen.json: the laptop screen's corners in kit pixels
        print("KIT points", json.dumps(KT.export_points("r", os.path.abspath(A["points"])))); KT.apply(it["kit"], it["layer"], sc)
    if not A.get("render"): return
    eng = "-ee" if sc.render.engine.startswith("BLENDER_EEVEE") else ""
    out = os.path.abspath(A.get("out", "film/blender/out")); d = os.path.join(out, "exr", name + eng); os.makedirs(d, exist_ok=True)
    json.dump(info, open(os.path.join(d, f"{name}-info.json"), "w"), indent=1)
    f0, f1 = sc.frame_start, sc.frame_end
    for f in range(f0, f1 + 1):
        p = os.path.join(d, f"{name}{eng}-{f:04d}.exr")
        if os.path.exists(p) and os.path.getsize(p) > 0 and not A.get("overwrite"): continue
        t = time.time(); sc.frame_set(f); exr_out(sc, p)
        bpy.ops.render.render(write_still=True)
        print(f"KIT {name} frame {f} {time.time() - t:.1f}s -> {p}", flush=True)
    print(f"KIT {name} done in {time.time() - T0:.1f}s", flush=True)


main()
