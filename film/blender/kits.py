"""The four camera set-ups ('kits') and their depth layers (STORYBOARD.md, '3D scene specs', 'The kits').

build_all() builds Kobe's world, Kobe, the room, the cameras and the light groups in one scene (they sit far apart).
apply(kit, layer) sets the camera, which groups the camera sees, the sky parts, and film transparency for one layer.
Each layer renders with every other object invisible to the camera but still casting shadows and bouncing light, so
a layer is complete behind what stands in front of it and nothing tears open when HyperFrames moves the layers.

Kit W  wide under the baobab, 28 mm, 0.4 m off the ground, 4096x2304   layers w1..w8 (+ F flames loop, WK actions)
Kit C  Kobe close, 85 mm f/2 on his eye, 2880x1620                       layers c1 (background), c2 (Kobe)  (+ CF, CK)
Kit D  DROPPED 22 Dec evening (shots 33-35 use kits W and R); its cameras and layers stay defined here, unrendered
       dt: 50 mm tall frame 2304x6144 that the camera rises through        layers dt1..dt4
       dw: 24 mm from high above, 4096x2304                               layers dw1..dw3
Kit R  the caller's room, 35 mm, 4096x2304                               layers r1..r4; rl: 85 mm on the lamp flame (+ LF)
"""
import bpy, json, math, os
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
from lib import *
import world_s1 as W
import kobe as K
import room as RM

ALL_GROUPS = {"far", "tree", "ground", "hearth", "flames", "near", "kobe", "room_wall", "room_set", "screen_glass", "lampflame"}

KITS = {
    "w": {"cam": "cam_w", "size": (4096, 2304), "layers": {
        "w1": {"sky": 1, "stars": 0, "groups": set(), "opaque": True, "name": "sky"},
        "w2": {"sky": 0, "stars": 1, "groups": set(), "opaque": True, "name": "stars", "blend": "screen"},
        "w3": {"groups": {"far"}, "name": "far"}, "w4": {"groups": {"tree"}, "name": "baobab"}, "w5": {"groups": {"ground"}, "name": "ground"},
        "w6": {"groups": {"hearth"}, "name": "hearth"}, "w7": {"groups": {"kobe"}, "name": "kobe"}, "w8": {"groups": {"near"}, "name": "near"},
        "f": {"groups": {"flames"}, "name": "flames", "loop": 60}}},
    "c": {"cam": "cam_c", "size": (2880, 1620), "layers": {
        "c1": {"sky": 1, "stars": 1, "groups": {"far", "tree", "ground", "hearth", "near"}, "opaque": True, "name": "bg"},
        "c2": {"groups": {"kobe"}, "name": "kobe"},
        "cf": {"groups": {"flames"}, "name": "flames", "loop": 60}}},
    "dt": {"cam": "cam_dt", "size": (2304, 6144), "layers": {
        "dt1": {"sky": 1, "stars": 1, "groups": set(), "opaque": True, "name": "sky"},
        "dt2": {"groups": {"tree", "far"}, "name": "baobab"},
        "dt3": {"groups": {"ground", "hearth", "kobe"}, "name": "hearth-kobe"},
        "dt4": {"groups": {"near"}, "name": "near"}}},
    "dw": {"cam": "cam_dw", "size": (4096, 2304), "layers": {
        "dw1": {"sky": 1, "stars": 1, "groups": set(), "opaque": True, "name": "sky"},
        "dw2": {"groups": {"far"}, "name": "plain"},
        "dw3": {"groups": {"tree", "ground", "hearth", "kobe", "near", "flames"}, "name": "baobab"}}},
    "r": {"cam": "cam_r", "size": (4096, 2304), "layers": {
        "r1": {"sky": 1, "stars": 1, "groups": {"room_wall", "far", "tree", "ground", "hearth"}, "opaque": True, "name": "wall"},
        "r2": {"groups": {"room_set"}, "name": "table"},
        "r3": {"groups": {"screen_glass"}, "opaque": True, "black": True, "name": "glass", "blend": "screen"},
        "r4": {"groups": {"room_set"}, "opaque": True, "light_only": "phone", "name": "phoneglow", "blend": "screen"}}},
    "rl": {"cam": "cam_rl", "size": (2880, 1620), "layers": {
        "rl1": {"sky": 1, "stars": 1, "groups": {"room_wall", "room_set", "far", "tree", "ground", "hearth"}, "opaque": True, "name": "lamp"},
        "lf": {"groups": {"lampflame"}, "name": "lampflame", "loop": 30}}},
}
LIGHTGROUPS = ["fire", "moon", "sky", "homes", "lamp", "screen", "phone", "window"]
STATE = {}


def build_all():
    sc = C.scene
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)     # factory startup: cube, camera, light
    w = W.build_world()
    kc = collection("kobe")
    kb = K.build_kobe((W.KOBE.x, W.KOBE.y, W.ground_h(W.KOBE.x, W.KOBE.y) - .01), W.KOBE_HEADING, kc)
    rm = RM.build_room()
    lightgroups(sc, LIGHTGROUPS)
    C.view_layer.update()
    eyeL, eyeR = K.eye_world(kb, "L"), K.eye_world(kb, "R")
    head = kb["head"].matrix_world @ K.HEAD_C
    cams = {}
    # W: 28 mm, 0.4 m up, verticals kept straight with a lens shift; focus on Kobe
    cams["w"] = camera("cam_w", (0, 0, .4), (.9, 20, .4), 28, 2.8, focus=eyeL, shift=(0, .18))
    # C: 85 mm f/2, 1.25 m from his face, just above his eye line, with the fire out of focus BEHIND him (STORYBOARD:
    # C1 'fire stones, all out of focus', CF 'the fire out of focus behind Kobe'): the camera sits on the far side of
    # his head from the fire, swung 15 deg to the side that shows more of his face. The fire rims him in ember; a soft
    # cool fill from the camera side (moon group) gives his face and eye a catchlight. Head on the right third, the
    # fire's blur at the left third; his CK turn (+28 deg, toward his left) brings him round into the lens.
    fire_c = Vector((W.FIRE.x, W.FIRE.y, head.z + .2)); facing = Vector((-math.sin(math.radians(W.KOBE_HEADING)), math.cos(math.radians(W.KOBE_HEADING)), 0))
    d = (head - fire_c); d.z = 0; d.normalize()
    opts = [Matrix.Rotation(math.radians(s * 15), 3, "Z") @ d for s in (1, -1)]
    dirc = max(opts, key=lambda v: v.dot(facing))
    cpos = head + dirc * 1.25 + Vector((0, 0, .06))
    fwd = (head - cpos).normalized(); clook = cpos + Matrix.Rotation(math.radians(2.9), 3, "Z") @ fwd    # head lands at x ~ 0.62
    cams["c"] = camera("cam_c", cpos, clook, 85, 2.0, focus=eyeL)
    fill = light("kobe_fill", "AREA", head + dirc * 1.7 + Vector((0, 0, .55)), 10.0, hexlin("lavender"), .8, look=head, lightgroup="moon")
    fill["group"] = "light"
    # D-tall: 50 mm on a tall frame, from the fire up through the canopy to the stars
    cams["dt"] = camera("cam_dt", (.4, 4.2, 1.0), (1.27, 14.16, 6.54), 50, 4.0, focus=(W.FIRE.x, W.FIRE.y, .3))
    # D-wide: 24 mm from high behind; the baobab small on its rise, the plain and its lights, the far town's glow
    cams["dw"] = camera("cam_dw", (3.0, -60.0, 22.0), (3.0, 40.0, 7.9), 24, 5.6, focus=W.TREE + Vector((0, 0, 4)))
    # R: 35 mm at the table, the screen face-on, the window and the far baobab behind
    sc_c = rm["screen_centre"]; rpos = sc_c + Vector((.10, -1.22, .26))
    cams["r"] = camera("cam_r", rpos, sc_c + Vector((0, 0, .05)), 35, 4.0, focus=sc_c, shift=(0, .05))
    lp = rm["lamp_pos"]
    cams["rl"] = camera("cam_rl", lp + Vector((.35, -.85, .05)), lp, 85, 2.0, focus=lp)
    STATE.update(world=w, kobe=kb, room=rm, cams=cams)
    for o in bpy.data.objects:                                                    # objects with no group: lights and markers
        if o.type in ("MESH", "CURVE") and "group" not in o: print("KITS: no group on", o.name)
    return STATE


def apply(kit, layer=None, sc=None):
    """Camera and visibility for one kit layer (layer None = the full beauty of the kit)."""
    sc = sc or C.scene; k = KITS[kit]; sc.camera = bpy.data.objects[k["cam"]]
    L = k["layers"].get(layer) if layer else None
    if L is None:
        groups = ALL_GROUPS - {"flames", "lampflame"} | ({"flames"} if kit in ("w", "c", "dt", "dw") else set()) | ({"lampflame"} if kit in ("r", "rl") else set())
        W.set_sky(1.0, 1.0); sc.render.film_transparent = False
    else:
        groups = L["groups"]; W.set_sky(L.get("sky", 0), L.get("stars", 0)); sc.render.film_transparent = not L.get("opaque", False)
    black = bool(L and L.get("black")); only = L.get("light_only") if L else None
    for o in bpy.data.objects:
        if o.type == "LIGHT": o.visible_camera = False; continue               # area lights never show as cards in frame
        g = o.get("group")
        if g is None or g == "light": continue
        o.visible_camera = g in groups
    if black: W.set_sky(0, 0)
    W.set_sky(L.get("sky", 0) if L else 1.0, L.get("stars", 0) if L else 1.0, gain=0.0 if only else 1.0)   # light-only: no sky light
    for o in bpy.data.objects:                                                    # light-only layers: every light but one off
        if o.type == "LIGHT":
            base = o.get("energy0", o.data.energy); o["energy0"] = base
            o.data.energy = base if (not only or o.lightgroup == only) else 0.0
    RM.set_phone(kit in ("r", "rl"))          # the room always renders with the phone lit: regrade.py turns its group to 0 for 'dusk'
    return sc


def export_points(kit, out_dir, size=None):
    """r-screen.json (the screen's corners) and d-far-lights.json (the baobab's top and 12 far lights) in kit pixels."""
    sc = C.scene; apply(kit); C.view_layer.update(); w, h = size or KITS[kit]["size"]
    def px(p):
        c = world_to_camera_view(sc, sc.camera, Vector(p)); return [round(c.x * w, 1), round((1 - c.y) * h, 1)]
    os.makedirs(out_dir, exist_ok=True)
    if kit == "r":
        d = {"w": w, "h": h, "corners": [px(o.matrix_world.translation) for o in STATE["room"]["corners"]], "order": "TL, TR, BR, BL"}
        json.dump(d, open(os.path.join(out_dir, "r-screen.json"), "w"), indent=1); return d
    if kit == "dw":
        d = {"w": w, "h": h, "baobab_top": px(bpy.data.objects["baobab_top"].matrix_world.translation),
             "lights": [px(o.matrix_world.translation) for o in STATE["world"]["far_marks"]]}
        json.dump(d, open(os.path.join(out_dir, "d-far-lights.json"), "w"), indent=1); return d
