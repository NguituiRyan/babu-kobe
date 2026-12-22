"""Cloud look-dev entry (film/kobe-lookdev.blender.json): builds every kit once, then each still frame picks a kit,
a layer and Kobe's pose through a frame-change handler. Small checks only: 960x540, 16 samples. Not the final plates.

Frame table (FRAMES below): beauty frames of each kit, Kobe's turn and blink, a light-group recombination test, and
the per-layer stills the motion designer lays out now (labelled look-dev). Run with: -- --set <name> (default 'a').
"""
import bpy, os, sys, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import kits as KT
import kobe as K
import world_s1 as W

T0 = time.time()
A = args()
SETS = {
    # a: first look. beauty of every 16:9 kit, Kobe close turned and mid-blink, and the light-group recombination path
    "a": {1: ("w", None, {}), 2: ("c", None, {}), 3: ("r", None, {}), 4: ("dw", None, {}),
          5: ("c", None, {"turn": 1.0, "blink": .5}), 7: ("w", None, {"gains": {"fire": 1.15, "moon": 1.0, "sky": 1.0, "homes": 1.0}})},
    # b: the layers, for layout (kit W 1-8, kit C 11-12, kit R 21-24, D-wide 31-33)
    "b": {**{i: ("w", f"w{i}", {}) for i in range(1, 9)}, 11: ("c", "c1", {}), 12: ("c", "c2", {}),
          21: ("r", "r1", {}), 22: ("r", "r2", {}), 23: ("r", "r3", {}), 24: ("r", "r4", {}), 31: ("dw", "dw1", {}), 32: ("dw", "dw2", {}), 33: ("dw", "dw3", {})},
    # t: the tall D frame (its own resolution in the json)
    "t": {1: ("dt", None, {}), 2: ("dt", "dt2", {}), 3: ("dt", "dt3", {})},
}
FRAMES = SETS[A.get("set", "a")]

st = KT.build_all(); sc = C.scene
setup_render(sc, 1920, 1080, 16, exposure=float(A.get("exposure", 0.0)))
W.key_flames(range(1, 61))
rig = st["kobe"]["rig"]
for f, (kit, layer, o) in FRAMES.items():
    K.pose(rig, f, lift=o.get("lift", 0), turn=28.0 * o.get("turn", 0), blink=o.get("blink", 0), withdraw=o.get("withdraw", 0))
for fc in K.fcurves(rig):
    for kp in fc.keyframe_points: kp.interpolation = "CONSTANT"
grades = {"plain": setup_grade(sc)}
if hasattr(sc, "compositing_node_group"):
    plain = sc.compositing_node_group
    grades["lg"] = setup_grade(sc, {"fire": 1.15, "moon": 1.0, "sky": 1.0, "homes": 1.0, "lamp": 1.0, "screen": 1.0, "phone": 1.0, "window": 1.0})
    sc.compositing_node_group = plain
# tracked points for HyperFrames: the laptop screen's corners and the far lights (1920x1080 pixels of the frame)
sc["track"] = json.dumps({**{n: n for n in ("scr_tl", "scr_tr", "scr_br", "scr_bl", "baobab_top")},
                          **{f"farlight_{k:02d}": f"farlight_{k:02d}" for k in range(12)}})


def per_frame(scene, *a):
    f = scene.frame_current
    if f not in FRAMES: return
    kit, layer, o = FRAMES[f]
    KT.apply(kit, layer, scene)
    if hasattr(scene, "compositing_node_group") and grades.get("lg"):
        scene.compositing_node_group = grades["lg"] if "gains" in o else grades["plain"]
    print(f"LOOKDEV frame {f}: kit {kit} layer {layer or 'beauty'} {o}", flush=True)


bpy.app.handlers.frame_change_pre.append(per_frame)
print(f"LOOKDEV built in {time.time() - T0:.1f}s; objects {len(bpy.data.objects)}; frames {sorted(FRAMES)}", flush=True)
for kit in ("r", "dw"):
    try: print("POINTS", kit, json.dumps(KT.export_points(kit, "points", (1920, 1080))))
    except Exception as e: print("POINTS failed", kit, repr(e))
