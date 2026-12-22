"""Kobe, the old tortoise: our own procedural model (no outside asset).

build_kobe(loc, heading_deg, coll) -> dict(root, rig, eye_R, eye_L, head)
    A big old tortoise (shell 0.84 m long, high dome like a leopard tortoise): carapace with 5 vertebral, 8 costal
    and 24 marginal scutes laid out as a designed Voronoi on the dome, worn growth rings, sulci, a polished crown;
    a heavy wrinkled neck, a blunt head with a horn beak, brow ridge, heavy lids, wet dark eyes; elephantine front
    legs with big scales and claws. +y local = where he faces. Origin on the ground under the shell's centre.
pose(rig, f, lift=0, turn=0, blink=0, withdraw=0)  keys one frame of his acting (all 0 = the rest pose of the stills)
act(rig, schedule)   schedule = [(first_frame, last_frame, action, **opts)], actions: lift, turn, blink, withdraw
Kobe never lip-syncs: there is no mouth rig at all.
"""
import bpy, math
from mathutils import Vector, Matrix, noise
from lib import *

RX, RY, RZ, Z0 = .34, .42, .30, .13          # carapace half-width, half-length, dome height above the rim, rim height
EMIN = math.radians(-32)                      # lowest row: tucks under to the plastron
HEAD_C = Vector((0, .615, .225))              # head centre (rest)
HA = Vector((.060, .088, .052))               # head half-sizes
EYE_R = .0135


def _scute_seeds():
    S = []
    for s in (-52, -26, 0, 26, 52):                                   # vertebrals along the spine (+s = toward the head)
        r = math.radians(s); S.append(("v", Vector((0, math.sin(r), math.cos(r)))))
    lam = math.radians(52)
    for side in (1, -1):                                              # costals, four a side
        for s in (-46, -16, 14, 44):
            r = math.radians(s); S.append(("c", Vector((side * math.sin(lam), math.cos(lam) * math.sin(r), math.cos(lam) * math.cos(r))).normalized()))
    e = math.radians(5)
    for k in range(24):                                               # marginals; k=0 is the nuchal over the neck
        a = math.radians(k * 15); S.append(("m", Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))))
    return S


def _carapace_point(a, e):
    """Shell surface point and outward normal for azimuth a (0 = front) and elevation e."""
    ca, sa = math.cos(a), math.sin(a)
    front = math.exp(-(a / .55) ** 2) + math.exp(-((a - 2 * math.pi) / .55) ** 2)
    back = math.exp(-((a - math.pi) / .7) ** 2)
    if e >= 0:
        h = math.cos(e); z = Z0 + RZ * math.sin(e) * (1 - .07 * ca)
    else:
        # under the rim the shell tucks in; at the front it recedes far, so the rim overhangs the opening the neck comes out of
        t = e / EMIN; h = math.cos(e) * (1 - .20 * t * t - .55 * front * smooth01(0, .45, t)); z = Z0 - .085 * math.sin(-e) / math.sin(-EMIN)
    # the rim lifts over the neck and front legs, a little over the tail; the back marginals flare
    lift = (.06 * front + .03 * back) * (1 - smooth01(math.radians(-14), math.radians(14), e))
    flare = (.018 * (.4 + .6 * back)) * math.exp(-(e / math.radians(9)) ** 2)
    x = (RX + flare) * h * sa; y = (RY + flare) * h * ca; z += lift
    n = Vector((x / RX ** 2, y / RY ** 2, (z - Z0 + .02) / RZ ** 2)).normalized()
    return Vector((x, y, z)), n


def smooth01(a, b, x):
    t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)


def build_shell(coll, root, mats):
    seeds = _scute_seeds(); nu, nv = 256, 104
    V, D, DN, R, U, cell_of = [], [], [], [], [], []
    for j in range(nv):
        e = EMIN + (math.radians(89.3) - EMIN) * j / (nv - 1)
        for i in range(nu):
            a = 2 * math.pi * i / nu
            u = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))
            d = sorted(((u - s).length, k) for k, (_, s) in enumerate(seeds))
            (d1, k1), (d2, _) = d[0], d[1]
            p, n = _carapace_point(a, e)
            under = 1 - smooth01(math.radians(-16), math.radians(-6), e)
            V.append((p, n)); D.append((d2 - d1) * (1 - under) + under * .3); cell_of.append(k1 if under < .5 else -1); U.append(under)
    dmax = {}
    for dd, c in zip(D, cell_of):
        if c >= 0: dmax[c] = max(dmax.get(c, 1e-3), dd)
    rr = rng(41); tint = {k: rr.random() for k in range(len(seeds))}; tint[-1] = .5
    P = []
    for (p, n), dd, c, under in zip(V, D, cell_of, U):
        dn = min(1.0, dd / dmax.get(c, .3)) if c >= 0 else 0.0
        groove = 1 - smooth01(0.0, .034, dd)
        dome = math.sin(min(1.0, dn) * math.pi / 2) ** .8
        h = (-.011 * groove + .013 * dome) * (1 - under)
        P.append(p + n * h); DN.append(dn); R.append(tint[c])
    # top cap
    top_p, top_n = _carapace_point(0, math.radians(90)); P.append(top_p + top_n * .013); D.append(.3); DN.append(1.0); R.append(tint[2]); U.append(0)
    F = grid_faces(nu, nv, wrap_u=True); ti = len(P) - 1
    F += [((nv - 1) * nu + i, (nv - 1) * nu + (i + 1) % nu, ti) for i in range(nu)]
    F.append(tuple(reversed(range(nu))))                                   # plastron
    o = mesh_obj("kobe_shell", P, F, mats["shell"], coll, "kobe", smooth=180, parent=root)
    set_attr(o.data, "scute_d", D); set_attr(o.data, "scute_n", DN); set_attr(o.data, "scute_r", R); set_attr(o.data, "under", U)
    return o


def _head_verts():
    """Head as a deformed sphere around the y axis (front pole = snout tip). Returns verts, faces, attrs, eye spots."""
    nb, nphi = 40, 48; V, BEAK, W = [], [], []
    eyes = {}
    for side, sx in (("R", 1), ("L", -1)):
        eyes[side] = Vector((sx * .80, .42, .42)).normalized()
    rows = [(math.pi * j / nb, nphi) for j in range(1, nb)] + [(0.0, 1), (math.pi, 1)]
    for b, cnt in rows:
        for i in range(cnt):
            ph = 2 * math.pi * i / nphi
            d = Vector((math.sin(b) * math.cos(ph), math.cos(b), math.sin(b) * math.sin(ph)))
            x, y, z = HA.x * d.x, HA.y * d.y, HA.z * d.z
            if d.y > 0:                                                   # snout: narrower and blunt
                k = 1 - .30 * d.y ** 2; x *= k; z *= (1 - .18 * d.y ** 2); y *= .96
            if d.z < 0: z *= .72                                          # flat jaw
            if d.z > .55: z -= .006 * (d.z - .55) / .45                   # flat crown
            p = Vector((x, y, z))
            for side, ed in eyes.items():                                 # brow ridge over each eye, socket below it
                brow = Vector((ed.x * .85, ed.y * .9 - .05, ed.z + .42)).normalized()
                p += d * (.0075 * math.exp(-(d - brow).length_squared / .05))
                p -= d * (.0045 * math.exp(-(d - ed).length_squared / .018))
            m = -.40 + .22 * d.y                                          # the mouth line: a groove from the beak back
            mouth = math.exp(-((d.z - m) / .07) ** 2) * smooth01(-.45, -.05, d.y)
            p -= d * (.0032 * mouth)
            for sx in (1, -1):                                            # nostrils
                p -= d * (.0022 * math.exp(-(d - Vector((sx * .17, .95, .26)).normalized()).length_squared / .004))
            if d.y < -.55: p.x *= 1 - .25 * (-.55 - d.y); p.z *= 1 - .15 * (-.55 - d.y)
            V.append(HEAD_C + p)
            BEAK.append(smooth01(.62, .9, d.y) * (1 - smooth01(.35, .75, d.z)) + .7 * mouth * smooth01(.2, .7, d.y))
            W.append(smooth01(-1.0, -.55, d.y))
    F = grid_faces(nphi, nb - 1, wrap_u=True); front, back = (nb - 1) * nphi, (nb - 1) * nphi + 1
    F += [((i + 1) % nphi, i, front) for i in range(nphi)]
    F += [((nb - 2) * nphi + i, (nb - 2) * nphi + (i + 1) % nphi, back) for i in range(nphi)]
    spots = {}
    for side, ed in eyes.items():
        p = Vector((HA.x * ed.x * (1 - .30 * ed.y ** 2), HA.y * ed.y * .96, HA.z * ed.z * (1 - .18 * ed.y ** 2)))
        spots[side] = (HEAD_C + p - ed * EYE_R * .5, ed)
    return V, F, BEAK, W, spots


def _neck_spine():
    return [Vector(p) for p in ((0, .25, .165), (0, .33, .168), (0, .41, .172), (0, .47, .182), (0, .52, .195), (0, .565, .21), (0, .60, .222))]


def build_head_neck(coll, root, mats):
    hv, hf, beak, w_head_back, spots = _head_verts()
    sp = _neck_spine(); pts, radii, t_of = [], [], []
    n = 34
    for k in range(n):
        t = k / (n - 1); f = t * (len(sp) - 1); i = min(int(f), len(sp) - 2); u = f - i
        p = sp[i].lerp(sp[i + 1], u); pts.append(p); t_of.append(t)
        r = .064 - .022 * t
        r *= 1 + .085 * math.sin(t * 2 * math.pi * 6.5) * smooth01(.15, .4, t) * (1 - smooth01(.8, 1, t))   # accordion folds
        radii.append(r)
    nv, nf = tube_mesh(pts, radii, seg=28, twist_noise=.06, seed=3, cap=False)
    # dewlap: loose skin sags under the neck
    nv = [v - Vector((0, 0, .012 * max(0, -(v.z - pts[k // 28].z) / radii[k // 28]) * smooth01(.2, .55, t_of[k // 28]) * (1 - smooth01(.75, 1, t_of[k // 28]))))
          for k, v in enumerate(nv)]
    V = hv + nv; base = len(hv); F = hf + [tuple(base + i for i in f) for f in nf]
    o = mesh_obj("kobe_head", V, F, mats["skin"], coll, "kobe", smooth=180, parent=root)
    set_attr(o.data, "beak", beak + [0.0] * len(nv))
    # weights: head bone on the head, blending down the neck
    W = {"neck1": [0.0] * len(V), "neck2": [0.0] * len(V), "head": [0.0] * len(V)}
    for i in range(len(hv)):
        b = w_head_back[i] * .35; W["head"][i] = 1 - b; W["neck2"][i] = b
    for k in range(len(nv)):
        t = t_of[k // 28]; i = base + k
        a = 1 - smooth01(.30, .55, t); c = smooth01(.70, .95, t); W["neck1"][i] = a; W["head"][i] = c; W["neck2"][i] = max(0, 1 - a - c)
    return o, W, spots


def build_eyes(coll, root, mats, spots):
    out = {}
    for side, (c, ed) in spots.items():
        # eyeball, a little proud of the socket
        V, F = [], []
        nb, nphi = 16, 24
        for j in range(nb + 1):
            b = math.pi * j / nb
            for i in range(nphi):
                ph = 2 * math.pi * i / nphi; V.append(c + Vector((math.sin(b) * math.cos(ph), math.sin(b) * math.sin(ph), math.cos(b))) * EYE_R)
        for j in range(nb):
            for i in range(nphi):
                i2 = (i + 1) % nphi; F.append((j * nphi + i, j * nphi + i2, (j + 1) * nphi + i2, (j + 1) * nphi + i))
        eye = mesh_obj(f"kobe_eye_{side}", V, F, mats["eye"], coll, "kobe", smooth=180, parent=root)
        eye["look"] = tuple(ed); eye["centre"] = tuple(c)
        # lids: an upper cap that blinks and a fixed lower cap (thin shells, slightly larger than the eye)
        lids = []
        for name, r, up, pmax in (("up", EYE_R * 1.14, 1, math.radians(102)), ("lo", EYE_R * 1.10, -1, math.radians(66))):
            V, F = [], []; nb2 = 10
            for j in range(nb2 + 1):
                b = pmax * j / nb2
                for i in range(nphi):
                    ph = 2 * math.pi * i / nphi; V.append(c + Vector((math.sin(b) * math.cos(ph), math.sin(b) * math.sin(ph), up * math.cos(b))) * r)
            for j in range(nb2):
                for i in range(nphi):
                    i2 = (i + 1) % nphi; F.append((j * nphi + i, j * nphi + i2, (j + 1) * nphi + i2, (j + 1) * nphi + i))
            lo = mesh_obj(f"kobe_lid_{name}_{side}", V, F, mats["skin"], coll, "kobe", smooth=180, parent=root)
            lids.append(lo)
        out[side] = (eye, lids, c, ed)
    return out


def build_limbs(coll, root, mats):
    parts = []
    for sx in (1, -1):
        for name, path, rads in (("front", ((.19, .27, .17), (.29, .33, .12), (.32, .37, .05), (.315, .40, .012)), (.05, .058, .062, .07)),
                                 ("rear", ((.21, -.27, .16), (.27, -.32, .08), (.27, -.35, .012)), (.055, .063, .072))):
            pts = []; rs = []
            for a, b, r0, r1 in zip(path, path[1:], rads, rads[1:]):
                for k in range(6):
                    t = k / 6; pts.append(Vector(a).lerp(Vector(b), t) * Vector((sx, 1, 1))); rs.append(r0 + (r1 - r0) * t)
            pts.append(Vector(path[-1]) * Vector((sx, 1, 1))); rs.append(rads[-1])
            V, F = tube_mesh(pts, rs, seg=20, twist_noise=.10, seed=7 + sx)
            V = [Vector((v.x, v.y, max(v.z, .002))) for v in V]                # flat sole
            parts.append(mesh_obj(f"kobe_leg_{name}_{'R' if sx > 0 else 'L'}", V, F, mats["skin"], coll, "kobe", smooth=180, parent=root))
            if name == "front":                                               # four claws
                foot = Vector(path[-1]) * Vector((sx, 1, 1))
                for k in range(4):
                    ang = math.radians(-30 + 20 * k) * sx; d = Vector((math.sin(ang), math.cos(ang), 0))
                    base = foot + d * .058 + Vector((0, 0, .012)); tip = base + d * .026 + Vector((0, 0, -.010))
                    cv, cf = tube_mesh([base, base.lerp(tip, .5), tip], [.009, .006, .0015], seg=8)
                    parts.append(mesh_obj(f"kobe_claw_{sx}_{k}", cv, cf, mats["claw"], coll, "kobe", smooth=180, parent=root))
    tv, tf = tube_mesh([(0, -.40, .11), (0, -.45, .09), (0, -.48, .06)], [.03, .02, .004], seg=12)
    parts.append(mesh_obj("kobe_tail", tv, tf, mats["skin"], coll, "kobe", smooth=180, parent=root))
    return parts


# ---------------------------------------------------------------- materials
def kobe_materials():
    mats = {}
    # shell: horn with worn growth rings, dark sulci, a polished crown, dust low down
    m = bpy.data.materials.new("kobe_shell"); N = Nodes(m)
    d, dn, tint, under = N.attr("scute_d", 2), N.attr("scute_n", 2), N.attr("scute_r", 2), N.attr("under", 2)
    o = N.obj()
    wob = N.noise(o, 9.0, 3, .5) * .006
    rings = ((d + wob) * (2 * math.pi / .021)).cos()                      # growth rings run parallel to each scute's edge
    ringmask = (1 - dn.smooth(.72, .92)) * d.smooth(.004, .02)
    groove = 1 - d.smooth(.0, .03)
    grime = N.noise(o, 3.0, 5, .6)
    col = N.cramp(dn, [(0, "#2a1f17"), (.12, "#6a533d"), (.45, "#55412f"), (.8, "#3b2c20"), (1, "#30241a")])
    col = N.mix(tint * .5 + .1, col, N.cramp(tint, [(0, "#3c2c1e"), (1, "#6e5639")]))
    col = N.mix(ringmask * (rings * .5 + .5) * .55, col, hexlin("#231912"))
    col = N.mix(groove * .9, col, hexlin("#150f0b"))
    col = N.mix(under * .8 + grime.smooth(.45, .75) * .35, col, hexlin("#4a2f24"))     # red earth dust
    col = N.mix(dn.smooth(.75, 1.0) * .25, col, hexlin("#7a6248"))                     # worn, polished crown of each scute
    scratch = N.noise(o, 60.0, 2, .5, stretch=(1, 6, 1))
    h = (rings * .5 + .5) * ringmask * .6 + (1 - groove) * .4 + scratch * .15 + grime * .2
    N.set(Base_Color=col, Roughness=N.mixf(dn.smooth(.6, 1.0), .62, .38) + groove * .25 + under * .2,
          Coat_Weight=.18, Coat_Roughness=.32, Specular_IOR_Level=.45, Normal=N.bump(h, .5, .004))
    mats["shell"] = m
    # skin: big plates on the head and legs, small scales and folds on the neck, darker in the creases, horn beak
    m = bpy.data.materials.new("kobe_skin"); N = Nodes(m); o = N.obj(); beak = N.attr("beak", 2)
    big = N.voronoi(o, 34.0, "DISTANCE_TO_EDGE", out=0)
    small = N.voronoi(o, 110.0, "DISTANCE_TO_EDGE", out=0)
    folds = N.noise(o, 18.0, 4, .6, stretch=(1, 4, 1))
    ao = N.ao(.05)
    tone = N.noise(o, 6.0, 3, .5)
    col = N.cramp(tone, [(0, "#3e312b"), (.5, "#5b4a42"), (1, "#6e5a4c")])
    col = N.mix(big.smooth(0, .08, 1, 0) * .55, col, hexlin("#2b211c"))
    col = N.mix(beak, col, N.cramp(tone, [(0, "#241c16"), (1, "#3b3027")]))
    col = N.mix(ao.smooth(.15, .9, 1, 0) * .7, col, hexlin("#1c1512"))
    col = N.mix(N.noise(o, 2.2, 4, .6).smooth(.55, .8) * .4, col, hexlin("#4a2f24"))   # dust
    h = big.smooth(0, .06) * .6 + small.smooth(0, .05) * .25 + folds * .35
    N.set(Base_Color=col, Roughness=N.mixf(beak, .66, .36), Subsurface_Weight=.05, Subsurface_Radius=(.02, .01, .006),
          Subsurface_Scale=.05, Specular_IOR_Level=.45, Coat_Weight=beak * .3, Normal=N.bump(h, .45, .003))
    mats["skin"] = m
    # eye: dark iris with a faint lighter ring, wet cornea (the catchlight comes from the fire and the moon)
    m = bpy.data.materials.new("kobe_eye"); N = Nodes(m)
    N.set(Base_Color=N.cramp(N.noise(N.obj(), 300.0, 2, .5), [(0, "#120a07"), (.6, "#2a170c"), (1, "#4a2a14")]),
          Roughness=.25, Coat_Weight=1.0, Coat_Roughness=.015, Coat_IOR=1.38, Specular_IOR_Level=.6)
    mats["eye"] = m
    m, N = material("kobe_claw", "#231a14", .35, Coat_Weight=.3, Specular_IOR_Level=.5); mats["claw"] = m
    return mats


# ---------------------------------------------------------------- rig
BONES = {"neck1": ((0, .25, .165), (0, .43, .174)), "neck2": ((0, .43, .174), (0, .565, .21)), "head": ((0, .565, .21), (0, .70, .225))}


def build_rig(coll, root, head_obj, weights, eyes):
    ad = bpy.data.armatures.new("kobe_rig"); arm = link(bpy.data.objects.new("kobe_rig", ad), coll, root, "kobe")
    C.view_layer.update(); C.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for nm, (h, t) in BONES.items():
        b = ad.edit_bones.new(nm); b.head, b.tail = h, t; b.roll = 0; eb[nm] = b
    eb["neck2"].parent = eb["neck1"]; eb["neck2"].use_connect = True
    eb["head"].parent = eb["neck2"]; eb["head"].use_connect = True
    for side, (eye, lids, c, ed) in eyes.items():
        ax = ed.cross(Vector((0, 0, 1))).normalized()
        b = ad.edit_bones.new(f"lid.{side}"); b.head = c; b.tail = c + ax * .02; b.roll = 0; b.parent = eb["head"]; b.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")

    def skin(o, groups, solid=0.0):
        for g, w in groups.items():
            vg = o.vertex_groups.new(name=g)
            if isinstance(w, (int, float)): vg.add(list(range(len(o.data.vertices))), float(w), "REPLACE")
            else:
                for i, x in enumerate(w):
                    if x > 1e-4: vg.add([i], x, "REPLACE")
        md = o.modifiers.new("rig", "ARMATURE"); md.object = arm
        if solid:                                                         # after the armature, so the lid keeps its thickness
            sol = o.modifiers.new("thick", "SOLIDIFY"); sol.thickness = solid; sol.offset = 1
    skin(head_obj, weights)
    for side, (eye, lids, c, ed) in eyes.items():
        skin(eye, {"head": 1.0})
        skin(lids[0], {f"lid.{side}": 1.0}, .0016); skin(lids[1], {"head": 1.0}, .0016)
    for pb in arm.pose.bones: pb.rotation_mode = "XYZ"
    arm.hide_render = False
    return arm


def pose(rig, f=None, lift=0.0, turn=0.0, blink=0.0, withdraw=0.0, lid_rest=40.0):
    """Pose Kobe. turn is in degrees (+ = toward his left). blink 0..1 closes the upper lids. Keys frame f if given."""
    P = rig.pose.bones; r = math.radians; w = withdraw
    P["neck1"].location = (0, -.17 * w, -.012 * w)
    P["neck1"].rotation_euler = (r(-4 * lift - 6 * w), 0, r(turn * .45))
    P["neck2"].rotation_euler = (r(9 * lift + 4 * w), 0, r(turn * .3))
    P["head"].rotation_euler = (r(13 * lift - 16 * w), r(turn * .12), r(turn * .35))
    close = max(blink, smooth01(.45, .9, w))
    for s in ("R", "L"):
        if f"lid.{s}" in P: P[f"lid.{s}"].rotation_euler = (0, r(lid_rest - (lid_rest + 14) * close), 0)
    if f is not None:
        for pb in P:
            pb.keyframe_insert("location", frame=f); pb.keyframe_insert("rotation_euler", frame=f)


def ease(t): t = min(1, max(0, t)); return t * t * t * (t * (6 * t - 15) + 10)


def act(rig, schedule, turn_deg=28.0):
    """Key every frame of the schedule [(f0, f1, action)] from the rest pose. lift 0.8 s, turn 1.2 s, blink 0.2 s, withdraw 1.2 s."""
    for f0, f1, a in schedule:
        for f in range(f0, f1 + 1):
            t = (f - f0) / max(1, f1 - f0)
            if a == "rest": pose(rig, f)
            elif a == "lift": pose(rig, f, lift=ease(t))
            elif a == "turn": pose(rig, f, turn=turn_deg * ease(t), lift=.15 * math.sin(math.pi * t) + .1 * ease(t))
            elif a == "blink": pose(rig, f, blink=math.sin(math.pi * t) ** .6)
            elif a == "withdraw": pose(rig, f, withdraw=ease(t))
    for fc in fcurves(rig):
        for k in fc.keyframe_points: k.interpolation = "LINEAR"


def fcurves(idb):
    ad = getattr(idb, "animation_data", None); act_ = ad and ad.action
    if not act_: return []
    if hasattr(act_, "fcurves") and len(act_.fcurves): return list(act_.fcurves)
    return [fc for la in getattr(act_, "layers", []) for st in la.strips for cb in st.channelbags for fc in cb.fcurves]


def build_kobe(loc=(0, 0, 0), heading=0.0, coll=None, ground=None):
    """heading: degrees, 0 = facing +y, positive turns him toward -x (counter-clockwise from above)."""
    coll = coll or collection("kobe")
    root = empty("kobe_root", loc, coll); root.rotation_euler = (0, 0, math.radians(heading))
    mats = kobe_materials()
    shell = build_shell(coll, root, mats)
    head, W, spots = build_head_neck(coll, root, mats)
    eyes = build_eyes(coll, root, mats, spots)
    limbs = build_limbs(coll, root, mats)
    rig = build_rig(coll, root, head, W, eyes)
    pose(rig)
    return {"root": root, "rig": rig, "shell": shell, "head": head, "eyes": eyes, "limbs": limbs}


def eye_world(k, side="R"):
    C.view_layer.update(); eye = k["eyes"][side][0]
    return eye.matrix_world @ Vector(eye["centre"])
