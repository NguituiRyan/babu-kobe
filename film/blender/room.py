"""S2 'The caller's table': a room in the evening, 130 m from Kobe's baobab, its window facing the tree.

build_room() -> dict. Groups: room_wall (walls, floor, ceiling, window frame), room_set (table, laptop, phone, chai, lamp),
screen_glass (the laptop's screen glass), lampflame (the lamp's flame card).
Light groups: lamp (2,200 K key from frame left), screen (soft cream area light), phone (the phone's glow), window (lavender rim).
The laptop screen is exactly 16:9 and black: HyperFrames corner-pins the real recording onto its four corners
(empties scr_tl, scr_tr, scr_br, scr_bl -> r-screen.json). The phone only ever glows: it never shows invented content.
"""
import bpy, math
from mathutils import Vector, Matrix
from lib import *

ROOM = Vector((3.0, -130.0, 0.0))     # room origin on the plain; the window looks +y at the baobab 145 m away
SCREEN_W = .288; SCREEN_H = SCREEN_W * 9 / 16
LID_TILT = 14.0                       # degrees back from vertical


def P(x, y, z): return ROOM + Vector((x, y, z))


def box(name, size, loc, mat, coll, group, rot=(0, 0, 0), bevel=.004):
    sx, sy, sz = (s / 2 for s in size)
    V = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz), (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    o = mesh_obj(name, V, F, mat, coll, group, smooth=30, loc=loc, rot=rot)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = 3; b.limit_method = "NONE"
    return o


def m_plaster():
    m = bpy.data.materials.new("plaster"); N = Nodes(m); o = N.obj(); n = N.noise(o, 3.0, 5, .6); f = N.noise(o, 40.0, 3, .5)
    N.set(Base_Color=N.cramp(n, [(0, "#9c8874"), (1, "#c2ad94")]), Roughness=.9, Normal=N.bump(n * .5 + f * .5, .3, .004)); return m


def m_wood(name="table_wood", base="#4a2c1c"):
    m = bpy.data.materials.new(name); N = Nodes(m); o = N.obj()
    warp = N.noise(o, .8, 3); ring = ((N.xyz(o)[1] * 9 + warp * 6).frac() - .5).abs() * 2; fib = N.noise(o, 30.0, 4, .6, stretch=(1, .08, 1))
    col = N.cramp(ring * .6 + fib * .4, [(0, "#2a160d"), (.5, base), (1, "#6b4128")])
    N.set(Base_Color=col, Roughness=N.mixf(fib, .38, .55), Coat_Weight=.25, Coat_Roughness=.2, Normal=N.bump(fib, .15, .002)); return m


def m_lampflame():
    """A kerosene wick flame on a card: blue root, white-yellow core, orange skin, soft edges. lamp_t (0..1) is a seamless
    1 s loop (sway and stretch from whole sine periods); kit.py keys it for LF."""
    m = bpy.data.materials.new("lamp_flame"); N = Nodes(m)
    for n in list(N.t.nodes):
        if n.type == "BSDF_PRINCIPLED": N.t.nodes.remove(n)
    u, v, _ = N.xyz(N.uv()); t = N.value("lamp_t", 0.0); tau = 6.283185
    x = (u - .5) * 2
    stretch = 1 + (t * tau * 2 + .5).sin() * .05 + (t * tau * 3).sin() * .025          # 2 and 3 cycles a second
    vv = v / stretch
    sway = ((t * tau).sin() * .07 + (t * tau * 2 + 1.0).sin() * .035) * vv * vv          # the tip moves, the root stays
    w = (vv.pow(.6) * 3.14159).sin().max(0.0) * .5 + .015                               # teardrop: widest a third up, a point on top
    d = (x - sway * 2).abs() / w
    mask = d.smooth(1.0, .55) * vv.smooth(0, .05) * (1 - vv.smooth(.85, 1.0))
    core = d.smooth(.55, .05) * vv.smooth(.08, .22) * (1 - vv.smooth(.45, .8))
    col = N.cramp(mask * .55 + core * .45, [(0, "#c4471f"), (.35, "#e8743b"), (.6, "#f2a541"), (.85, "#f6e7c8"), (1, "#fff6e0")])
    blue = (1 - vv.smooth(.0, .16)) * mask
    col = N.mix(blue * .8, col, (.18, .26, .9, 1.0))
    em = N.node("ShaderNodeEmission", Color=col, Strength=mask * 30 + core * 40)
    tr = N.node("ShaderNodeBsdfTransparent")
    N.output(N.node("ShaderNodeMixShader", i0=mask.clamp(), i1=tr, i2=em))
    m.cycles.emission_sampling = "NONE"; return m


def build_room():
    coll = collection("room")
    plaster = m_plaster(); floor_m, _ = material("floor", "#2a1a14", .7); frame_m = m_wood("window_wood", "#3a2216")
    W, D0, D1, H = 2.4, -3.0, 1.6, 2.7
    # walls (inward faces), the far wall built around the window opening x -0.35..1.15, z 0.95..2.15
    wx0, wx1, wz0, wz1 = -.35, 1.15, .95, 2.15
    quads = [((-W, D0, 0), (W, D0, 0), (W, D1, 0), (-W, D1, 0), floor_m),
             ((-W, D0, H), (-W, D1, H), (W, D1, H), (W, D0, H), plaster),
             ((-W, D0, 0), (-W, D1, 0), (-W, D1, H), (-W, D0, H), plaster),
             ((W, D0, 0), (W, D0, H), (W, D1, H), (W, D1, 0), plaster),
             ((-W, D0, 0), (-W, D0, H), (W, D0, H), (W, D0, 0), plaster),
             ((-W, D1, 0), (wx0, D1, 0), (wx0, D1, H), (-W, D1, H), plaster),
             ((wx1, D1, 0), (W, D1, 0), (W, D1, H), (wx1, D1, H), plaster),
             ((wx0, D1, 0), (wx1, D1, 0), (wx1, D1, wz0), (wx0, D1, wz0), plaster),
             ((wx0, D1, wz1), (wx1, D1, wz1), (wx1, D1, H), (wx0, D1, H), plaster)]
    objs = []
    for k, (a, b, c, d, m) in enumerate(quads):
        objs.append(mesh_obj(f"wall{k}", [P(*a), P(*b), P(*c), P(*d)], [(0, 1, 2, 3)], m, coll, "room_wall", smooth=0))
    t = .2                                                                 # the reveal: the wall's thickness around the window
    for k, (a, b, c, d) in enumerate((((wx0, D1, wz0), (wx1, D1, wz0), (wx1, D1 + t, wz0), (wx0, D1 + t, wz0)),
                                      ((wx0, D1, wz1), (wx0, D1 + t, wz1), (wx1, D1 + t, wz1), (wx1, D1, wz1)),
                                      ((wx0, D1, wz0), (wx0, D1 + t, wz0), (wx0, D1 + t, wz1), (wx0, D1, wz1)),
                                      ((wx1, D1, wz0), (wx1, D1, wz1), (wx1, D1 + t, wz1), (wx1, D1 + t, wz0)))):
        objs.append(mesh_obj(f"reveal{k}", [P(*a), P(*b), P(*c), P(*d)], [(0, 1, 2, 3)], plaster, coll, "room_wall", smooth=0))
    cx = (wx0 + wx1) / 2; cz = (wz0 + wz1) / 2; fy = D1 + .12
    for k, (sz, loc) in enumerate((((wx1 - wx0, .05, .06), (cx, fy, wz0 + .03)), ((wx1 - wx0, .05, .06), (cx, fy, wz1 - .03)),
                                    ((.06, .05, wz1 - wz0), (wx0 + .03, fy, cz)), ((.06, .05, wz1 - wz0), (wx1 - .03, fy, cz)),
                                    ((.04, .045, wz1 - wz0), (cx, fy, cz)), ((wx1 - wx0, .045, .04), (cx, fy, cz + .12)))):
        objs.append(box(f"window_frame{k}", sz, P(*loc), frame_m, coll, "room_wall"))
    objs.append(box("sill", (wx1 - wx0 + .16, .26, .035), P(cx, D1 - .02, wz0 - .02), frame_m, coll, "room_wall"))

    # the table and what is on it
    wood = m_wood(); TZ = .76
    S = [box("table_top", (1.5, .85, .04), P(0, .55, TZ - .02), wood, coll, "room_set", bevel=.008)]
    for sx in (-1, 1):
        for sy in (-1, 1): S.append(box(f"table_leg{sx}{sy}", (.05, .05, TZ - .04), P(sx * .68, .55 + sy * .36, (TZ - .04) / 2), wood, coll, "room_set"))
    alu, _ = material("laptop_shell", "#2b2a2e", .32, Metallic=.6, Coat_Weight=.1)
    keys, Nk = material("laptop_keys", "#141316", .5)
    lx, ly = 0.0, .47
    S.append(box("laptop_base", (.32, .22, .014), P(lx, ly, TZ + .007), alu, coll, "room_set"))
    S.append(box("laptop_keys", (.27, .10, .002), P(lx, ly + .035, TZ + .0145), keys, coll, "room_set", bevel=0))
    S.append(box("laptop_pad", (.09, .055, .001), P(lx, ly - .065, TZ + .0142), keys, coll, "room_set", bevel=0))
    hinge = P(lx, ly + .11, TZ + .014); tilt = math.radians(LID_TILT)
    up = Vector((0, math.sin(tilt), math.cos(tilt))); nrm = Vector((0, -math.cos(tilt), math.sin(tilt)))       # lid normal faces the user
    lid_h = .205
    lid = box("laptop_lid", (.32, .008, lid_h), hinge + up * (lid_h / 2) - nrm * .004, alu, coll, "room_set", rot=(-tilt, 0, 0))
    S.append(lid)
    sc_c = hinge + up * (lid_h / 2 + .006) + nrm * .0005
    xs = Vector((1, 0, 0)) * (SCREEN_W / 2); ys = up * (SCREEN_H / 2)
    corners = [sc_c - xs + ys, sc_c + xs + ys, sc_c + xs - ys, sc_c - xs - ys]                     # TL, TR, BR, BL
    hole = bpy.data.materials.new("screen_hole"); Nh = Nodes(hole)                 # a holdout: alpha 0, the recording shows through
    for n in list(Nh.t.nodes):
        if n.type == "BSDF_PRINCIPLED": Nh.t.nodes.remove(n)
    Nh.output(Nh.node("ShaderNodeHoldout", out=0))
    S.append(mesh_obj("laptop_screen", [corners[3], corners[2], corners[1], corners[0]], [(0, 1, 2, 3)], hole, coll, "room_set", smooth=0))
    glass, Ng = material("screen_glass", "#000000", .06, Specular_IOR_Level=.5, Coat_Weight=1.0, Coat_Roughness=.03)
    gl = mesh_obj("laptop_glass", [c + nrm * .0008 for c in (corners[3], corners[2], corners[1], corners[0])], [(0, 1, 2, 3)], glass, coll, "screen_glass", smooth=0)
    marks = [empty(n, c, coll) for n, c in zip(("scr_tl", "scr_tr", "scr_br", "scr_bl"), corners)]
    # phone, face up: its screen only glows
    ph = P(.33, .40, TZ); prot = math.radians(-14)
    S.append(box("phone_body", (.075, .155, .008), ph + Vector((0, 0, .004)), alu, coll, "room_set", rot=(0, 0, prot)))
    glow_m, Nglow = emitter("phone_glow", "#f6e7c8", 0.0, sample=False); Nglow.t.nodes["Emission"].name = "phone_em"
    pv = [Vector(v) for v in ((-.033, -.07, 0), (.033, -.07, 0), (.033, .07, 0), (-.033, .07, 0))]
    R = Matrix.Rotation(prot, 3, "Z"); pg = mesh_obj("phone_screen", [ph + R @ v + Vector((0, 0, .0085)) for v in pv], [(0, 1, 2, 3)], glow_m, coll, "room_set", smooth=0)
    pg.lightgroup = "phone"
    # chai in an enamel cup on a saucer
    enamel, _ = material("enamel", "#d9cdb5", .25, Coat_Weight=.6, Coat_Roughness=.08)
    chai, _ = material("chai", "#6b3b1c", .12)
    cup = P(.30, .16, TZ)
    S.append(lathe("saucer", [(.001, 0), (.06, .002), (.075, .012), (.077, .014), (.001, .006)], enamel, coll, "room_set", loc=cup))
    S.append(lathe("cup", [(.001, .008), (.032, .008), (.04, .02), (.043, .08), (.041, .082), (.038, .078), (.034, .02), (.001, .02)], enamel, coll, "room_set", loc=cup))
    S.append(lathe("chai", [(.001, .068), (.039, .068), (.0395, .069), (.001, .069)], chai, coll, "room_set", loc=cup))
    # the kerosene hurricane lamp, frame left
    tin, _ = material("lamp_tin", "#3c3030", .4, Metallic=.7)
    lglass, Nl = material("lamp_glass", "#ffffff", .02, Transmission_Weight=1.0, IOR=1.45)
    lp = P(-.55, .62, TZ)
    S.append(lathe("lamp_tank", [(.001, 0), (.075, 0), (.085, .03), (.08, .07), (.05, .085), (.035, .095), (.001, .095)], tin, coll, "room_set", loc=lp))
    S.append(lathe("lamp_chimney", [(.03, .095), (.05, .13), (.062, .19), (.05, .25), (.03, .29), (.028, .30)], lglass, coll, "room_set", loc=lp, smooth=180))
    S.append(lathe("lamp_cap", [(.03, .30), (.045, .305), (.04, .33), (.001, .335)], tin, coll, "room_set", loc=lp))
    for sx in (-1, 1):
        V, F = tube_mesh([lp + Vector((sx * .07, 0, .07)), lp + Vector((sx * .075, 0, .22)), lp + Vector((sx * .04, 0, .31))], [.004, .004, .004], seg=6)
        S.append(mesh_obj(f"lamp_wire{sx}", V, F, tin, coll, "room_set", smooth=180))
    fl_m = m_lampflame()                                                          # a 2.4 x 5 cm card on the wick, facing the room
    fv = [(-.012, 0, -.004), (.012, 0, -.004), (.012, 0, .046), (-.012, 0, .046)]
    flame = mesh_obj("lamp_flame", [lp + Vector((0, 0, .15)) + Vector(v) for v in fv], [(0, 1, 2, 3)], fl_m, coll, "lampflame", smooth=0, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    flame.lightgroup = "lamp"; flame.visible_shadow = False
    # lights: one group each, so regrade.py can make 'ring' (screen x2.5) and 'phone' (phone glow on)
    L = {}
    L["lamp"] = light("lamp_light", "POINT", lp + Vector((0, 0, .17)), 22.0, kelvin(2200), .02, lightgroup="lamp", coll=coll)
    L["screen"] = light("screen_light", "AREA", sc_c + nrm * .01, 3.0, hexlin("cream"), (SCREEN_W, SCREEN_H), look=sc_c + nrm, lightgroup="screen", coll=coll)
    L["phone"] = light("phone_light", "AREA", ph + Vector((0, 0, .012)), 0.0, hexlin("cream"), (.066, .14), look=ph + Vector((0, 0, 1)), lightgroup="phone", coll=coll)
    L["window"] = light("window_light", "AREA", P(cx, D1 + .3, cz), 60.0, hexlin("lavender"), (wx1 - wx0, wz1 - wz0), look=P(cx - .4, -1.0, .9), lightgroup="window", coll=coll)
    for o in L.values(): o["group"] = "light"
    cam_look = sc_c
    return {"coll": coll, "corners": marks, "screen_centre": sc_c, "screen_normal": nrm, "lamp_flame": flame, "lights": L, "phone_glow": Nglow.t.nodes["phone_em"],
            "lamp_pos": lp + Vector((0, 0, .165))}


def set_phone(on):
    n = bpy.data.materials["phone_glow"].node_tree.nodes["phone_em"]; n.inputs["Strength"].default_value = 2.5 if on else 0.0
    bpy.data.objects["phone_light"].data.energy = 1.2 if on else 0.0
