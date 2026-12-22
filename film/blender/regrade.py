"""Graded variants from one rendered item, at no render cost (STORYBOARD.md, 'Light as layers').

    blender -b --factory-startup --python-exit-code 1 -P film/blender/regrade.py -- --in film/blender/out/exr/w4 \
        --variants dusk,night,fire-lo,fire-hi --still-dir film/hf/assets/3d/kit-w
    blender ... -- --in film/blender/out/exr/wk --variants dusk,night --frames-dir film/blender/out/png

Reads the item's multilayer EXR(s) and <item>-info.json (from kit.py). For each variant: beauty + sum((gain - 1) x
light-group pass), each changed pass denoised first (OIDN with the stored albedo and normal; Cycles does not denoise
light-group passes), then the film grade (lib.grade_nodes), then AgX on save. Stills -> WebP quality 92 (RGB for
opaque layers, RGBA otherwise) named <layer>-<name>[-<variant>].webp ('dusk' has no suffix). Clips -> PNG frames in
<frames-dir>/<item>-<variant>/NNNN.png for render_night.py to encode.

The scene renders nothing: with no Render Layers node in the compositor Blender only composites the loaded images.
"""
import bpy, os, sys, json, glob, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

VARIANTS = {
    "asis":    {},
    "dusk":    {"phone": 0.0},                                    # the room's phone dark; outside the room, as rendered
    "night":   {"fire": 0.6, "sky": 0.5, "moon": 1.2},            # end card (shots 40-42): fire low, sky darker
    "fire-lo": {"fire": 0.85, "phone": 0.0},                      # the flicker pair HyperFrames crossfades from seeded noise
    "fire-hi": {"fire": 1.15, "phone": 0.0},
    "ring":    {"screen": 2.5, "phone": 0.0},                     # the room while the call rings
    "phone":   {},                                                # the phone's glow on (as rendered)
}


def outputs_of(node):
    return {o.name: o for o in node.outputs}


def denoiser(tree, outs):
    nrm = next((outs[k] for k in outs if "Denoising Normal" in k), None)
    alb = next((outs[k] for k in outs if "Denoising Albedo" in k), None)
    def prep(sock):
        n = tree.nodes.new("CompositorNodeDenoise")
        _set(n, ["HDR", "use_hdr"], True)
        tree.links.new(sock, n.inputs["Image"] if "Image" in n.inputs else n.inputs[0])
        if nrm is not None and "Normal" in n.inputs: tree.links.new(nrm, n.inputs["Normal"])
        if alb is not None and "Albedo" in n.inputs: tree.links.new(alb, n.inputs["Albedo"])
        return n.outputs[0]
    return prep


def build(sc, img, gains, frames=None):
    tree, dst = comp_tree(sc, "Regrade")
    n = tree.nodes.new("CompositorNodeImage"); n.image = img
    if frames:
        n.frame_start = frames[0]; n.frame_duration = frames[1] - frames[0] + 1; n.frame_offset = frames[0] - 1
    outs = outputs_of(n)
    print("REGRADE passes:", sorted(outs), flush=True)
    src = outs.get("Image") or outs.get("Combined") or n.outputs[0]
    alpha = outs.get("Alpha")
    acc = recombine(tree, {**outs, "Image": src}, gains, prep=denoiser(tree, outs)) if gains else None
    tree.links.new(grade_nodes(tree, acc or src, alpha), dst)
    return tree


def main():
    A = args(); T0 = time.time()
    src_dir = os.path.abspath(A["in"]); info = {}
    ij = glob.glob(os.path.join(src_dir, "*-info.json"))
    if ij: info = json.load(open(ij[0]))
    files = sorted(f for f in glob.glob(os.path.join(src_dir, "*.exr")) if os.path.getsize(f) > 0)
    if A.get("match"): files = [f for f in files if A["match"] in os.path.basename(f)]
    if not files: sys.exit(f"REGRADE: no EXR in {src_dir}")
    item = info.get("item", os.path.basename(src_dir)); layer = info.get("layer", item); name = info.get("name", "")
    stem = A.get("stem") or (f"{layer}-{name}" if name and layer != "beauty" else item)
    opaque = bool(info.get("opaque")) or bool(A.get("opaque"))
    variants = [v for v in str(A.get("variants", "dusk")).split(",") if v]
    sc = C.scene
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    sc.render.engine = "BLENDER_WORKBENCH"; sc.render.use_compositing = True
    v = sc.view_settings; sc.display_settings.display_device = "sRGB"; v.view_transform = "AgX"; v.exposure = 0.0; v.gamma = 1.0
    try: v.look = "None"
    except Exception: pass
    sc.render.dither_intensity = 1.0
    img = bpy.data.images.load(files[0]); seq = len(files) > 1
    if seq: img.source = "SEQUENCE"
    w, h = img.size[0], img.size[1]                                         # reading the size loads the layers
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.render.film_transparent = not opaque
    nums = [int(os.path.splitext(f)[0].rsplit("-", 1)[1]) for f in files]
    frames = (min(nums), max(nums)) if seq else None
    for var in variants:
        t = time.time(); build(sc, img, VARIANTS[var], frames)
        im = sc.render.image_settings
        if seq:
            im.file_format = "PNG"; im.color_mode = "RGB" if opaque else "RGBA"; im.color_depth = "8"; im.compression = 30
            d = os.path.join(os.path.abspath(A.get("frames-dir", "film/blender/out/png")), f"{item}-{var}"); os.makedirs(d, exist_ok=True)
            sc.frame_start, sc.frame_end = frames; sc.render.filepath = os.path.join(d, "####")
            bpy.ops.render.render(animation=True)
            print(f"REGRADE {item} {var}: {frames[1] - frames[0] + 1} frames -> {d} ({time.time() - t:.1f}s)", flush=True)
        else:
            im.file_format = "WEBP"; im.color_mode = "RGB" if opaque else "RGBA"; im.quality = 92
            d = os.path.abspath(A.get("still-dir", "film/blender/out/webp")); os.makedirs(d, exist_ok=True)
            p = os.path.join(d, stem + ("" if var in ("dusk", "asis") else f"-{var}") + ".webp")
            sc.render.filepath = p; bpy.ops.render.render(write_still=True)
            print(f"REGRADE {item} {var} -> {p} ({time.time() - t:.1f}s)", flush=True)
    print(f"REGRADE {item} done in {time.time() - T0:.1f}s", flush=True)


main()
