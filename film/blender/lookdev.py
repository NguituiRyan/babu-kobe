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
    # a: first look. beauty of kits W, C and R, Kobe close turned and mid-blink, and the light-group regrade path (fire x1.15)
    # (kit D was dropped on 22 Dec evening: shots 33-35 use kit W and the room)
    "a": {1: ("w", None, {}), 2: ("c", None, {}), 3: ("r", None, {}),
          5: ("c", None, {"turn": 1.0, "blink": .5}), 7: ("w", None, {"gains": {"fire": 1.15}})},
    # b: the layers, for layout (kit W 1-8, kit C 11-12, kit R 21-24)
    "b": {**{i: ("w", f"w{i}", {}) for i in range(1, 9)}, 11: ("c", "c1", {}), 12: ("c", "c2", {}),
          21: ("r", "r1", {}), 22: ("r", "r2", {}), 23: ("r", "r3", {}), 24: ("r", "r4", {})},
    # c: Kobe close only (for iterating on him): beauty, turned to camera, mid-blink, lifted
    "c": {1: ("c", None, {}), 2: ("c", None, {"turn": 1.0}), 3: ("c", None, {"blink": .7}), 4: ("c", None, {"lift": 1.0})},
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
    grades["lg"] = setup_grade(sc, {"fire": 1.15})
    sc.compositing_node_group = plain
# tracked points for HyperFrames: the laptop screen's corners (1920x1080 pixels of the frame)
sc["track"] = json.dumps({n: n for n in ("scr_tl", "scr_tr", "scr_br", "scr_bl")})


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
for kit in ("r",):
    try: print("POINTS", kit, json.dumps(KT.export_points(kit, "points", (1920, 1080))))
    except Exception as e: print("POINTS failed", kit, repr(e))
