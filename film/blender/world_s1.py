"""S1 'Under the baobab': Kobe's world at dusk. Used by kits.py for kits W, C and D.

build_world(night_lights=True) -> dict of the parts. Groups (custom property "group" on each object) drive the layer split:
  far     far plain, acacias, home lights          tree    baobab trunk, branches, twigs, leaf clusters
  ground  near ground, rocks, tufts               hearth  three stones, logs, coals
  flames  the four flame cards (F loops only)      near    grass and stones close to the kit W camera
  kobe    (kobe.py)                                world   sky gradient, moon, horizon band (W1) and stars (W2)
Light groups: fire (fire light, flames, coals), moon (sun lamp), sky (world), homes (home lights).
Layout: kit W camera at the origin looking +y, 0.4 m off the ground. 1 unit = 1 m.
"""
import bpy, math
from mathutils import Vector, noise
from lib import *

TREE = Vector((3.0, 15.0, 0.0))     # baobab trunk axis
SVG_M = 0.034                          # metres per unit of the page's 360x300 baobab drawing (public/index.html)
FIRE = Vector((-0.30, 10.0, 0.0))
KOBE = Vector((1.00, 9.55, 0.0)); KOBE_HEADING = 207.0     # facing the kit W camera, a little to its right; the fire sits behind his right shoulder (ember rim)
MOON = (26.0, 12.0)                 # azimuth (deg, + = right of the kit W view), elevation (deg)
CITY_AZ = -28.0
SEED = 7

# --- the page's baobab (public/index.html lines 25-49), in its own 360x300 units
TRUNK_L = [((118, 300), (126, 256), (116, 214), (132, 176)), ((132, 176), (140, 156), (150, 142), (152, 122))]
TRUNK_R = [((208, 122), (210, 142), (222, 156), (230, 176)), ((230, 176), (246, 214), (236, 256), (244, 300))]
BRANCHES = [  # (stroke width, segments, parent index)
    (13, [((160, 130), (150, 104), (128, 88), (102, 82))], None),
    (7, [((116, 86), (102, 72), (84, 68), (62, 72))], 0),
    (6, [((104, 82), (98, 64), (100, 52), (108, 40))], 0),
    (10, [((168, 126), (164, 98), (160, 74), (146, 52))], None),
    (9, [((181, 124), (181.7, 95), (182.3, 66), (183, 38))], None),
    (10, [((192, 126), (198, 98), (206, 76), (224, 58))], None),
    (13, [((200, 130), (214, 106), (236, 94), (262, 90))], None),
    (7, [((246, 94), (262, 80), (282, 76), (302, 80))], 6),
    (6, [((262, 90), (270, 74), (270, 60), (264, 46))], 6),
]
LEAVES = [(60, 70, 24, 9), (108, 38, 20, 8), (144, 50, 22, 9), (183, 34, 26, 10), (226, 54, 22, 9), (264, 44, 18, 8), (304, 78, 24, 9)]


def ground_h(x, y):
    """Ground height: gentle noise plus the rise the baobab stands on."""
    r = math.hypot(x - TREE.x, y - TREE.y)
    return .65 * math.exp(-(r / 22.0) ** 2) + .05 * noise.noise(Vector((x * .35, y * .35, 1.7))) + .015 * noise.noise(Vector((x * 2.1, y * 2.1, 4.2)))


def plain_h(x, y):
    """Height of the far plain: the near ground's shape close in, low hills further out, flat where the caller's house stands."""
    r = math.hypot(x - TREE.x, y - TREE.y)
    hills = min(1.0, r / 600) * (2.5 * noise.noise(Vector((x / 700, y / 700, 3.3))) + 6 * max(0, noise.noise(Vector((x / 2500, y / 2500, 8.1)))))
    hills *= min(1.0, math.hypot(x - 3.0, y + 130.0) / 260.0) ** 2              # room.py: the house at (3, -130)
    return (ground_h(x, y) if r < 60 else .05) - .08 + hills


def svg(x, y): return Vector((TREE.x + (x - 181) * SVG_M, 0, (300 - y) * SVG_M))


# ---------------------------------------------------------------- sky
def build_sky(night=False):
    w = bpy.data.worlds.new("dusk"); C.scene.world = w; N = Nodes(w)
    for n in list(N.t.nodes):
        if n.type != "OUTPUT_WORLD": N.t.nodes.remove(n)
    N.out = next(n for n in N.t.nodes if n.type == "OUTPUT_WORLD")
    d = N.vec("NORMALIZE", N.gen()); x, y, z = N.xyz(d)
    az = N.math("ARCTAN2", x, y)                                    # 0 = +y (kit W view), + = right
    sky = N.cramp(z, [(0.0, "#f2a541"), (.018, "#e8743b"), (.06, "#5a2a4e"), (.17, "#3a1d47"), (.55, "#1d1130"), (1.0, "#160d26")])
    below = N.cramp(z * -1, [(0.0, "#5a2a4e"), (.05, "#170c14"), (1, "#120a1c")])
    sky = N.mix(z.lt(0.0), sky, below)
    west = N.math("EXPONENT", ((az - math.radians(-12)) / .9).pow(2) * -1)          # the band is brightest where the sun went down
    band = N.math("EXPONENT", (z.max(0.0) / .05).pow(2) * -1)
    sky = N.mix(band * (1 - west) * .45, sky, hexlin("#3a1d47"))
    city = N.math("EXPONENT", ((az - math.radians(CITY_AZ)) / .10).pow(2) * -1) * N.math("EXPONENT", z.max(0.0) / -.022)
    ma, me = math.radians(MOON[0]), math.radians(MOON[1]); md = (math.sin(ma) * math.cos(me), math.cos(ma) * math.cos(me), math.sin(me))
    cosm = N.vec("DOT_PRODUCT", d, md, out=1)
    rad = math.radians(1.45)
    disc = cosm.smooth(math.cos(rad * 1.06), math.cos(rad))
    halo = N.math("EXPONENT", (1 - cosm) / -.0035) * .35 + N.math("EXPONENT", (1 - cosm) / -.04) * .06
    # stars: two Voronoi point fields on the sky direction, only above 15 degrees, none near the moon
    st1 = N.voronoi(d, 260.0, out=0); r1 = N.voronoi(d, 260.0, out=1)
    st2 = N.voronoi(d, 70.0, out=0); r2 = N.voronoi(d, 70.0, out=1)
    r1x, _, _ = N.xyz(r1); r2x, _, _ = N.xyz(r2)
    stars = st1.smooth(.11, .0) * r1x.gt(.55) * (r1x * 3 - 1.4) + st2.smooth(.07, .0) * r2x.gt(.8) * 6
    stars = stars * z.smooth(math.sin(math.radians(12)), math.sin(math.radians(24))) * (1 - cosm.smooth(.995, .9999))
    sky_amt, star_amt, gain = N.value("sky_amt", 1.0), N.value("star_amt", 1.0), N.value("sky_gain", 1.0)
    e_sky = N.node("ShaderNodeEmission", Color=sky, Strength=gain)
    e_glow = N.node("ShaderNodeEmission", Color=hexlin("#e8743b"), Strength=city * 1.2 * gain)
    e_moon = N.node("ShaderNodeEmission", Color=hexlin("#f6e7c8"), Strength=(disc * 9.0 + halo * 2.0) * gain)
    e_star = N.node("ShaderNodeEmission", Color=hexlin("#efe6ff"), Strength=stars * 5.0)
    add = lambda a, b: N.node("ShaderNodeAddShader", i0=a, i1=b)
    base = add(add(e_sky, e_glow), e_moon)                                 # what lights the scene: never changes per layer
    cam_sky = N.node("ShaderNodeMixShader", i0=sky_amt, i1=N.node("ShaderNodeEmission", Color=(0, 0, 0, 1), Strength=0.0), i2=base)
    cam = add(cam_sky, N.node("ShaderNodeMixShader", i0=star_amt, i1=N.node("ShaderNodeEmission", Color=(0, 0, 0, 1), Strength=0.0), i2=e_star))
    is_cam = N.node("ShaderNodeLightPath", out=0)
    N.output(N.node("ShaderNodeMixShader", i0=is_cam, i1=base, i2=cam))
    w.lightgroup = "sky"
    return w


def set_sky(sky=1.0, stars=1.0, gain=None):
    nt = C.scene.world.node_tree.nodes
    nt["sky_amt"].outputs[0].default_value = sky; nt["star_amt"].outputs[0].default_value = stars
    if gain is not None: nt["sky_gain"].outputs[0].default_value = gain


# ---------------------------------------------------------------- materials
def haze_shader(N, bsdf, k=1500.0, near=0.0):
    """Aerial perspective: mix a dusk-violet glow over a surface by its distance from the camera."""
    dist = N.node("ShaderNodeCameraData", out="View Distance")
    f = 1 - N.math("EXPONENT", (dist - near).max(0.0) / -k)
    glow = N.node("ShaderNodeEmission", Color=hexlin("#4a2448"), Strength=.55)
    N.output(N.node("ShaderNodeMixShader", i0=f * .92, i1=bsdf, i2=glow))


def m_earth(name="earth", k=900.0):
    m = bpy.data.materials.new(name); N = Nodes(m); o = N.obj()
    big = N.noise(o, .25, 4, .6); fine = N.noise(o, 14.0, 4, .6); peb = N.voronoi(o, 9.0, out=0)
    col = N.cramp(big, [(0, "#2f1a16"), (.5, "#4a2a22"), (1, "#5e3a2c")])
    col = N.mix(peb.smooth(.12, .0) * .6, col, hexlin("#6a5040"))
    col = N.mix(fine.smooth(.5, .8) * .3, col, hexlin("#3a2018"))
    N.set(Base_Color=col, Roughness=.92, Specular_IOR_Level=.3, Normal=N.bump(peb.smooth(.15, 0) * .6 + fine * .5, .6, .02))
    haze_shader(N, N.bsdf.outputs[0], k, 6.0); return m


def m_bark():
    m = bpy.data.materials.new("bark"); N = Nodes(m); o = N.obj()
    folds = N.noise(o, 1.1, 5, .55, stretch=(1, 1, .22)); cells = N.voronoi(o, 2.4, "DISTANCE_TO_EDGE", out=0)
    fine = N.noise(o, 22.0, 3, .6); patch = N.noise(o, .6, 3, .5)
    col = N.cramp(patch, [(0, "#2a1d22"), (.5, "#3a2a2e"), (1, "#4c3a38")])
    col = N.mix(cells.smooth(0, .05, 1, 0) * .5, col, hexlin("#1d1418"))
    col = N.mix(folds.smooth(.35, .6, 1, 0) * .5, col, hexlin("#20161a"))
    N.set(Base_Color=col, Roughness=.78, Specular_IOR_Level=.35,
          Normal=N.bump(folds * 1.2 + cells.smooth(0, .06) * .5 + fine * .25, .7, .05))
    haze_shader(N, N.bsdf.outputs[0], 2500.0, 10.0); return m


def m_leaf():
    m = bpy.data.materials.new("leaf"); N = Nodes(m)
    N.set(Base_Color=N.cramp(N.rand(), [(0, "#24161f"), (1, "#3a2430")]), Roughness=.6, Subsurface_Weight=.0)
    haze_shader(N, N.bsdf.outputs[0], 2500.0, 10.0); return m


def m_far():
    m = bpy.data.materials.new("far_plain"); N = Nodes(m); o = N.obj()
    col = N.cramp(N.noise(o, .004, 4, .6), [(0, "#1d1218"), (1, "#2f1c22")])
    N.set(Base_Color=col, Roughness=.95); haze_shader(N, N.bsdf.outputs[0], 1400.0, 40.0); return m


def m_stone(name="stone", base="#4a3c38"):
    m = bpy.data.materials.new(name); N = Nodes(m); o = N.obj()
    n = N.noise(o, 6.0, 5, .6); soot = N.world_pos(); _, _, wz = N.xyz(soot)
    col = N.cramp(n, [(0, "#2e2523"), (.5, base), (1, "#6a5a52")])
    N.set(Base_Color=col, Roughness=.8, Normal=N.bump(n, .5, .02)); return m


def m_grass():
    m = bpy.data.materials.new("dry_grass"); N = Nodes(m)
    N.set(Base_Color=N.cramp(N.rand(), [(0, "#4f3a26"), (.6, "#7a5c3a"), (1, "#9a7a50")]), Roughness=.7, Subsurface_Weight=.15,
          Subsurface_Radius=(.01, .006, .003), Subsurface_Scale=.02)
    return m


# ---------------------------------------------------------------- ground and plain
def build_ground(coll):
    xs = [(-1 if t < 0 else 1) * 45 * (abs(t) ** 1.6) for t in [i / 90 - 1 for i in range(181)]]
    ys = [-4 + 84 * (j / 140) ** 1.7 for j in range(141)]
    V = [(x, y, ground_h(x, y)) for y in ys for x in xs]
    g = mesh_obj("ground", V, grid_faces(len(xs), len(ys)), m_earth(), coll, "ground", smooth=180)
    # far plain: rings around the tree from 2 m out to 8 km, just under the near ground
    rs = [2 * (8000 / 2) ** (k / 80) for k in range(81)]; na = 160; V = []
    for r in rs:
        for i in range(na):
            a = 2 * math.pi * i / na; x, y = TREE.x + r * math.sin(a), TREE.y + r * math.cos(a)
            V.append((x, y, plain_h(x, y)))
    p = mesh_obj("far_plain", V, grid_faces(na, len(rs), wrap_u=True), m_far(), coll, "far", smooth=180)
    return g, p


def rock(name, loc, size, coll, group, mat, seed):
    def jit(a, z): return 1 + .22 * noise.noise(Vector((math.cos(a) * 1.3, math.sin(a) * 1.3, z / size * 1.5 + seed)))
    prof = [(size * math.sin(math.pi * k / 10) * (1.0 if k < 6 else .85), size * .65 * (1 - math.cos(math.pi * k / 10)) - size * .15) for k in range(11)]
    prof[0] = (0.001, prof[0][1]); prof[-1] = (0.001, prof[-1][1])
    o = lathe(name, prof, mat, coll, group, seg=24, jitter=jit); o.location = loc; o.rotation_euler = (0, 0, seed); return o


def build_scatter(coll):
    r = rng(SEED); st = m_stone()
    objs = []
    for k in range(9):                                                   # rocks on the ground around the tree
        x, y = r.uniform(-6, 9), r.uniform(5, 20)
        if (Vector((x, y, 0)) - FIRE).length < 1.5 or (Vector((x, y, 0)) - KOBE).length < 1.5: continue
        objs.append(rock(f"rock{k}", (x, y, ground_h(x, y)), r.uniform(.12, .35), coll, "ground", st, k))
    near = [rock("near_stone0", (-1.25, 2.4, ground_h(-1.25, 2.4)), .22, coll, "near", st, 11),
            rock("near_stone1", (1.6, 3.1, ground_h(1.6, 3.1)), .14, coll, "near", st, 12)]
    gm = m_grass()
    tufts = []
    for k in range(70):                                                 # tufts on the ground (W5)
        x, y = r.uniform(-8, 10), r.uniform(4.5, 22)
        if (Vector((x, y, 0)) - FIRE).length < 1.2 or abs(x - TREE.x) < 2.6 and abs(y - TREE.y) < 2.6: continue
        tufts.append(tuft(x, y, r, .25, 14))
    near_t = []
    for k in range(34):                                                 # grass close to the kit W camera (W8)
        y = r.uniform(1.4, 4.0); x = r.uniform(-y * .62, y * .62)
        near_t.append(tuft(x, y, r, .38, 22))
    g1 = blades("tufts", tufts, gm, coll, "ground"); g2 = blades("near_grass", near_t, gm, coll, "near")
    return objs + near + [g1, g2]


def tuft(x, y, r, h, n):
    out = []; z0 = ground_h(x, y)
    for i in range(n):
        a = r.uniform(0, 2 * math.pi); lean = r.uniform(.15, .55); hh = h * r.uniform(.5, 1.1); w = r.uniform(.004, .008)
        base = Vector((x + r.gauss(0, .04), y + r.gauss(0, .04), z0 - .01)); d = Vector((math.cos(a), math.sin(a), 0))
        out.append((base, d, lean, hh, w))
    return out


def blades(name, tufts, mat, coll, group):
    V, F = [], []
    for t in tufts:
        for base, d, lean, hh, w in t:
            side = Vector((-d.y, d.x, 0)); k0 = len(V)
            for s in range(5):
                u = s / 4; p = base + d * (lean * hh * u * u) + Vector((0, 0, hh * u)); ww = w * (1 - u * .9)
                V += [p - side * ww, p + side * ww]
            for s in range(4): F.append((k0 + 2 * s, k0 + 2 * s + 1, k0 + 2 * s + 3, k0 + 2 * s + 2))
    return mesh_obj(name, V, F, mat, coll, group, smooth=180)


def build_acacias(coll):
    m = bpy.data.materials.new("acacia"); N = Nodes(m); N.set(Base_Color=hexlin("#1a0f16"), Roughness=.9); haze_shader(N, N.bsdf.outputs[0], 1400.0, 40.0)
    out = []
    for k, (az, dist, size) in enumerate(((-27, 420, 1.0), (-17, 650, 1.25), (-9, 980, .9))):
        a = math.radians(az); base = Vector((math.sin(a) * dist, math.cos(a) * dist, 0)); base.z = .05 - .08
        tv, tf = tube_mesh([base, base + Vector((.3, 0, 2.4 * size)), base + Vector((.1, .2, 4.2 * size))], [.25 * size, .18 * size, .12 * size], seg=8)
        cv = []; cf = []; nr = 10
        for j in range(5):                                               # a flat umbrella crown
            z = 4.0 * size + j * .35 * size; rr = (6.5 - abs(j - 1.5) * 1.3) * size
            for i in range(nr):
                ang = 2 * math.pi * i / nr; jj = 1 + .25 * noise.noise(Vector((math.cos(ang), math.sin(ang), k + j * .3)))
                cv.append(base + Vector((rr * jj * math.cos(ang), rr * jj * math.sin(ang) * .9, z)))
        cf = grid_faces(nr, 5, wrap_u=True) + [tuple(reversed(range(nr))), tuple(range(4 * nr, 5 * nr))]
        o1 = mesh_obj(f"acacia{k}_trunk", tv, tf, m, coll, "far"); o2 = mesh_obj(f"acacia{k}_crown", cv, cf, m, coll, "far", smooth=180)
        out += [o1, o2]
    return out


def build_homes(coll, n=40):
    """About 40 home lights scattered on the plain 0.5-4 km out, and the chosen 12 for the arcs (d-far-lights.json)."""
    r = rng(SEED + 5); mat, _ = emitter("home_light", "#f2a541", 60.0, sample=False)
    pts = []
    for k in range(n):
        if k < 30: az, dist = r.uniform(-40, 40), 500 * (8 ** r.random())
        else: az, dist = CITY_AZ + r.gauss(0, 3), r.uniform(2600, 3800)            # a cluster toward the far town
        a = math.radians(az); x, y = TREE.x + math.sin(a) * dist, TREE.y + math.cos(a) * dist
        pts.append(Vector((x, y, plain_h(x, y) + 1.5)))
    V, F = [], []
    for k, p in enumerate(pts):
        s = 1.3 + .6 * r.random(); b = len(V)
        V += [p + Vector(v) * s for v in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))]
        F += [(b + i, b + j, b + k2) for i, j, k2 in ((0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5))]
    o = mesh_obj("home_lights", V, F, mat, coll, "far", smooth=0); o.lightgroup = "homes"
    marks = []
    for k in range(12):                                                 # every third light carries an arc in shot 34
        e = empty(f"farlight_{k:02d}", pts[k * 2 + (k % 2)], coll); marks.append(e)
    return o, marks


# ---------------------------------------------------------------- the baobab
def build_baobab(coll):
    def side(segs, n=10):
        pts = []
        for s in segs: pts += bezier(*s, n=n)
        return pts
    L, R = side(TRUNK_L), side(TRUNK_R)
    def x_at(pts, y):
        best = min(pts, key=lambda p: abs(p[1] - y)); return best[0]
    prof = []
    for k in range(29):
        yv = 300 - (300 - 122) * k / 28
        rad = (x_at(R, yv) - x_at(L, yv)) / 2 * SVG_M; z = (300 - yv) * SVG_M
        prof.append((rad, z))
    prof = [(prof[0][0] * 1.06, -.4)] + prof + [(prof[-1][0] * .8, prof[-1][1] + .25), (prof[-1][0] * .35, prof[-1][1] + .42), (.01, prof[-1][1] + .46)]
    def jit(a, z):
        ridge = .035 * math.sin(a * 11 + 2.0 * noise.noise(Vector((z * .3, 0, 5)))) + .05 * noise.noise(Vector((math.cos(a) * 1.6, math.sin(a) * 1.6, z * .35)))
        flare = .22 * math.exp(-max(z, 0) / .7) * max(0, math.sin(a * 5 + 1.3)) + .10 * math.exp(-max(z, 0) / 1.2)
        return 1 + ridge + flare
    bark = m_bark()
    trunk = lathe("baobab_trunk", prof, bark, coll, "tree", seg=96, jitter=jit, loc=(TREE.x, TREE.y, 0), smooth=180)
    # branches: the drawn strokes, given depth by a seeded angle so the front silhouette stays the page's drawing
    r = rng(SEED + 1); depth_fn = []; tips = []; objs = []
    for i, (wd, segs, parent) in enumerate(BRANCHES):
        pts2 = side(segs, n=14); x0 = pts2[0][0]
        ang = math.radians(r.uniform(-38, 38)); y0 = depth_fn[parent](x0) if parent is not None else r.uniform(-.4, .4)
        f = (lambda a, x0_, y0_: (lambda x: y0_ + (x - x0_) * SVG_M * math.tan(a)))(ang, x0, y0); depth_fn.append(f)
        P = [svg(x, y) + Vector((0, TREE.y + f(x), 0)) for x, y in pts2]
        if parent is None: P[0] = P[0] - Vector((0, 0, .5))                   # root it inside the trunk top
        rads = [wd * .5 * SVG_M * 1.9 * (1 - .62 * k / (len(P) - 1)) for k in range(len(P))]
        V, F = tube_mesh(P, rads, seg=14, twist_noise=.12, seed=i)
        objs.append(mesh_obj(f"baobab_branch{i}", V, F, bark, coll, "tree", smooth=180))
        is_tip = not any(b[2] == i for b in BRANCHES)
        if is_tip or i in (0, 6): tips.append((P[-1], (P[-1] - P[-3]).normalized(), rads[-1]))
    for k, (p, d, rad) in enumerate(tips):                                 # stubby twigs: the baobab's 'roots in the sky'
        for j in range(4):
            dd = (d + Vector((r.uniform(-.8, .8), r.uniform(-.8, .8), r.uniform(.2, .9)))).normalized()
            ln = r.uniform(.4, 1.1); q = [p, p + dd * ln * .5 + Vector((0, 0, .08)), p + dd * ln]
            V, F = tube_mesh(q, [rad * .9, rad * .55, rad * .2], seg=8)
            objs.append(mesh_obj(f"baobab_twig{k}_{j}", V, F, bark, coll, "tree", smooth=180))
    br = join("baobab_branches", objs, coll, "tree", smooth=180)
    # leaf clusters on the drawn ellipses
    leaf = m_leaf(); V, F = [], []
    for k, (cx, cy, rx, ry) in enumerate(LEAVES):
        c = svg(cx, cy); best = min(tips, key=lambda t: (t[0].x - c.x) ** 2 + (t[0].z - c.z) ** 2); c.y = best[0].y
        for j in range(260):
            u = Vector((r.gauss(0, .45), r.gauss(0, .45), r.gauss(0, .45)))
            if u.length > 1: u = u.normalized() * r.random()
            p = c + Vector((u.x * rx * SVG_M, u.y * rx * SVG_M * .8, u.z * ry * SVG_M * 1.2)); s = r.uniform(.07, .14)
            a, b = r.uniform(0, math.pi), r.uniform(-1, 1)
            e1 = Vector((math.cos(a), math.sin(a), b * .4)).normalized() * s; e2 = Vector((-math.sin(a) * .5, math.cos(a) * .5, 1)).normalized() * s * .6
            i0 = len(V); V += [p - e1, p - e2, p + e1, p + e2]; F.append((i0, i0 + 1, i0 + 2, i0 + 3))
    lv = mesh_obj("baobab_leaves", V, F, leaf, coll, "tree", smooth=0)
    top = empty("baobab_top", svg(183, 30) + Vector((0, TREE.y, 0)), coll)
    return trunk, br, lv, top


# ---------------------------------------------------------------- the fire
def m_flame():
    m = bpy.data.materials.new("flame"); N = Nodes(m)
    for n in list(N.t.nodes):
        if n.type == "BSDF_PRINCIPLED": N.t.nodes.remove(n)
    uv = N.uv(); u, v, _ = N.xyz(uv); t = N.value("flame_t", 0.0); seed = N.rand() * 50
    x = (u - .5) * 2
    def layer(off):
        return N.noise(N.comb(x * 1.6, (v - off) * 2.4, seed), 1.6, 4, .55)
    n = N.mixf(t, layer(t * 1.6), layer((t - 1) * 1.6))                     # two scrolling layers crossfaded: a seamless 2 s loop
    n2 = N.mixf(t, N.noise(N.comb(x * 3.5, (v - t * 2.2) * 4, seed + 3), 2.0, 2), N.noise(N.comb(x * 3.5, (v - (t - 1) * 2.2) * 4, seed + 3), 2.0, 2))
    w = ((1 - v).max(0.0)).pow(.85) * (v.smooth(0, .14) * .6 + .4) * .62
    dist = (x + (n - .5) * v * 1.1).abs() / (w + .001)
    mask = dist.smooth(1.0, .45) * (1 - (v + (n2 - .5) * .45).smooth(.55, .95)) * v.smooth(0, .04)
    heat = mask * (1 - v * .75)
    col = N.cramp(heat, [(0, "#7a1e10"), (.25, "#c4471f"), (.5, "#e8743b"), (.75, "#f2a541"), (1, "#f6e7c8")])
    em = N.node("ShaderNodeEmission", Color=col, Strength=heat * 26 + 3)
    tr = N.node("ShaderNodeBsdfTransparent")
    N.output(N.node("ShaderNodeMixShader", i0=mask.clamp(), i1=tr, i2=em))
    m.cycles.emission_sampling = "NONE"; return m


def build_fire(coll):
    st = m_stone("hearth_stone", "#4a3c38"); objs = []
    for k in range(3):                                                    # the three hearth stones (mafiga matatu)
        a = math.radians(90 + k * 120); p = FIRE + Vector((math.cos(a) * .34, math.sin(a) * .34, 0)); p.z = ground_h(p.x, p.y) - .02
        objs.append(rock(f"hearth_stone{k}", p, .17, coll, "hearth", st, 20 + k))
    wood = bpy.data.materials.new("log"); N = Nodes(wood); o = N.obj(); _, _, oz = N.xyz(o)
    ln = N.noise(o, 8.0, 4, .6, stretch=(1, 1, 6))
    hot = N.node("ShaderNodeObjectInfo", out=0); hx, hy, hz = N.xyz(N.vec("SUBTRACT", N.world_pos(), (FIRE.x, FIRE.y, .05)))
    near = 1 - N.vec("LENGTH", N.comb(hx, hy, 0), out=1).smooth(.06, .2)
    cracks = N.voronoi(o, 18.0, "DISTANCE_TO_EDGE", out=0).smooth(.0, .03, 1, 0)
    N.set(Base_Color=N.mix(near, N.cramp(ln, [(0, "#1e1512"), (1, "#3d2c22")]), hexlin("#0f0b0a")), Roughness=.85,
          Emission_Color=hexlin("#e8743b"), Emission_Strength=near * cracks * 9.0)
    for k in range(4):                                                    # four logs pushed into the centre
        a = math.radians(35 + k * 90); d = Vector((math.cos(a), math.sin(a), 0))
        p0 = FIRE + d * .48 + Vector((0, 0, .06)); p1 = FIRE + d * .05 + Vector((0, 0, .12))
        V, F = tube_mesh([p0, p0.lerp(p1, .5), p1], [.045, .042, .035], seg=12, twist_noise=.1, seed=k)
        lo = mesh_obj(f"log{k}", V, F, wood, coll, "hearth", smooth=180); lo.lightgroup = "fire"; objs.append(lo)
    coal_m, Nc = emitter("coals", "#e8743b", 1.0, sample=False)
    em = next(n for n in Nc.t.nodes if n.type == "EMISSION")
    cn = Nc.voronoi(Nc.obj(), 30.0, "DISTANCE_TO_EDGE", out=0)
    Nc.put(em.inputs["Strength"], cn.smooth(.0, .05, 1, 0) * 7 + .3)
    Nc.put(em.inputs["Color"], Nc.cramp(Nc.noise(Nc.obj(), 20.0, 3), [(0, "#5a160c"), (.6, "#e8743b"), (1, "#f2a541")]))
    co = rock("coals", FIRE + Vector((0, 0, ground_h(FIRE.x, FIRE.y) - .03)), .2, coll, "hearth", coal_m, 31); co.scale = (1, 1, .35); co.lightgroup = "fire"
    objs.append(co)
    fm = m_flame(); flames = []; r = rng(SEED + 9)
    for k in range(4):                                                    # four crossed flame cards
        a = math.radians(k * 45 + r.uniform(-8, 8)); w, h = .42 * r.uniform(.85, 1.1), .62 * r.uniform(.85, 1.15)
        V = [(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, 0, h), (-w / 2, 0, h)]
        f = mesh_obj(f"flame{k}", V, [(0, 1, 2, 3)], fm, coll, "flames", smooth=0, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
        f.location = FIRE + Vector((r.uniform(-.03, .03), r.uniform(-.03, .03), ground_h(FIRE.x, FIRE.y) + .04)); f.rotation_euler = (0, 0, a)
        f.visible_shadow = False; f.lightgroup = "fire"; flames.append(f)
    L = light("fire_light", "POINT", FIRE + Vector((0, 0, .30)), 300.0, kelvin(2700), .12, lightgroup="fire", coll=coll)
    return objs, flames, L


def key_flames(frames=range(1, 301), period=60):
    """Seamless 2 s loop: flame_t = ((f - 1) mod 60) / 60, keyed on every frame."""
    m = bpy.data.materials["flame"]; sock = m.node_tree.nodes["flame_t"].outputs[0]
    for f in frames:
        sock.default_value = ((f - 1) % period) / period; sock.keyframe_insert("default_value", frame=f)


def build_moon(coll):
    a, e = math.radians(MOON[0]), math.radians(MOON[1]); d = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))
    L = light("moon", "SUN", d * 50, .3 * 3.0, hexlin("lavender"), math.radians(1.5), coll=coll, lightgroup="moon")
    aim(L, d * 50, Vector((0, 0, 0)))
    return L


def build_world():
    coll = collection("world")
    build_sky()
    g, p = build_ground(coll); sc = build_scatter(coll); ac = build_acacias(coll); homes, marks = build_homes(coll)
    tree = build_baobab(coll); hearth, flames, fl = build_fire(coll); moon = build_moon(coll)
    return {"coll": coll, "ground": g, "plain": p, "homes": homes, "far_marks": marks, "tree": tree, "hearth": hearth, "flames": flames,
            "fire_light": fl, "moon": moon}
