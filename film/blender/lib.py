"""Babu Kobe film: small Blender library (Blender 5.0). 1 Blender unit = 1 metre.

Everything is procedural: no downloaded model, texture, HDRI or font. Factory-settings safe (run with --factory-startup),
paths relative to the repository root. Shared by world_s1.py, kobe.py, room.py, kits.py and the night scripts.

Colour : hexlin() palette hex -> linear RGBA (the look bible's tokens are in PAL)
Meshes : mesh_obj(), grid_obj(), lathe(), tube(), join()
Shading: Nodes (maths on sockets), material(), emitter()
Camera : camera(), aim()
Render : setup_render() Cycles/AgX/dither; grade_tree() the compositor grade (and light-group recombination)
"""
import bpy, math, os, random
from mathutils import Vector, Matrix, Quaternion, noise

C = bpy.context
HERE = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- palette (STORYBOARD.md, "Look bible")
PAL = {
    "night": "#1d1130", "dusk": "#3a1d47", "plum": "#5a2a4e", "silhouette": "#170c14", "floor": "#120a1c",
    "ember": "#f2a541", "fire": "#e8743b", "cream": "#f6e7c8", "lavender": "#b9a7c9", "river": "#4f86a6",
    "earth": "#4a2a22", "bark": "#3a2a2e", "skin": "#5b4a42", "shell": "#4a3a2e",
}


def hexlin(h, a=1.0):
    """'#1d1130' -> linear RGBA tuple."""
    h = PAL.get(h, h).lstrip("#"); v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in v) + (a,)


def kelvin(t):
    """Approximate linear RGB of a black body (good enough for 1,800-6,500 K lamp colours)."""
    t /= 100
    r = 255 if t <= 66 else 329.7 * (t - 60) ** -.1332
    g = 99.47 * math.log(t) - 161.12 if t <= 66 else 288.1 * (t - 60) ** -.0755
    b = 255 if t >= 66 else (0 if t <= 19 else 138.5 * math.log(t - 10) - 305.04)
    s = [min(255, max(0, x)) / 255 for x in (r, g, b)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in s)


def rng(seed): return random.Random(seed)


# ---------------------------------------------------------------- objects
def collection(name, parent=None):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    p = parent or C.scene.collection
    if c.name not in [x.name for x in p.children]: p.children.link(c)
    return c


def link(o, coll=None, parent=None, group=None):
    (coll or C.scene.collection).objects.link(o)
    if parent: o.parent = parent
    if group: o["group"] = group
    return o


def empty(name, loc=(0, 0, 0), coll=None, parent=None):
    o = bpy.data.objects.new(name, None); o.location = loc; o.empty_display_size = .2
    return link(o, coll, parent)


def mesh_obj(name, verts, faces, mat=None, coll=None, group=None, smooth=40, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, uvs=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces]); me.validate()
    if uvs is not None:
        lay = me.uv_layers.new(name="UVMap")
        for lp in me.loops: lay.data[lp.index].uv = uvs[lp.vertex_index]
    if smooth: me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(smooth))
    if mat is not None:
        for m in (mat if isinstance(mat, (list, tuple)) else [mat]): me.materials.append(m)
    o = bpy.data.objects.new(name, me); o.location = loc; o.rotation_euler = rot
    return link(o, coll, parent, group)


def set_attr(me, name, values, kind="FLOAT"):
    """Per-vertex attribute (FLOAT or FLOAT_COLOR) for shaders (Attribute node, type Geometry)."""
    if kind == "FLOAT":
        a = me.attributes.new(name, "FLOAT", "POINT"); a.data.foreach_set("value", [float(v) for v in values])
    else:
        a = me.color_attributes.new(name, "FLOAT_COLOR", "POINT"); flat = []
        for c in values: flat += [c[0], c[1], c[2], 1.0]
        a.data.foreach_set("color", flat)
    return a


def grid_faces(nu, nv, wrap_u=False):
    F = []; cu = nu if wrap_u else nu - 1
    for j in range(nv - 1):
        for i in range(cu):
            i2 = (i + 1) % nu; F.append((j * nu + i, j * nu + i2, (j + 1) * nu + i2, (j + 1) * nu + i))
    return F


def lathe(name, prof, mat=None, coll=None, group=None, seg=48, smooth=40, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, jitter=None):
    """Revolve [(radius, z), ...] around z. jitter(angle, z) -> radius factor, for irregular shapes."""
    V = []
    for r, z in prof:
        for i in range(seg):
            a = 2 * math.pi * i / seg; rr = max(r, 1e-5) * (jitter(a, z) if jitter else 1)
            V.append((rr * math.cos(a), rr * math.sin(a), z))
    F = grid_faces(seg, len(prof), wrap_u=True)
    if prof[0][0] > 1e-4: F.append(tuple(reversed(range(seg))))
    if prof[-1][0] > 1e-4: F.append(tuple(range((len(prof) - 1) * seg, len(prof) * seg)))
    return mesh_obj(name, V, F, mat, coll, group, smooth, loc, rot, parent)


def tube_mesh(pts, radii, seg=12, twist_noise=0.0, seed=0, cap=True):
    """Verts/faces of a tube along points with per-point radius (parallel-transport frames)."""
    pts = [Vector(p) for p in pts]; n = len(pts); V = []
    t0 = (pts[1] - pts[0]).normalized(); ref = Vector((0, 0, 1)) if abs(t0.z) < .9 else Vector((1, 0, 0))
    nrm = t0.cross(ref).normalized()
    for k in range(n):
        t = (pts[min(k + 1, n - 1)] - pts[max(k - 1, 0)]).normalized()
        nrm = (nrm - t * nrm.dot(t)).normalized(); b = t.cross(nrm)
        for i in range(seg):
            a = 2 * math.pi * i / seg; r = radii[k]
            if twist_noise: r *= 1 + twist_noise * noise.noise(Vector((math.cos(a) * 2, math.sin(a) * 2, k * .7 + seed)))
            V.append(pts[k] + (nrm * math.cos(a) + b * math.sin(a)) * r)
    F = grid_faces(seg, n, wrap_u=True)
    if cap: F.append(tuple(reversed(range(seg)))); F.append(tuple(range((n - 1) * seg, n * seg)))
    return V, F


def bezier(p0, p1, p2, p3, n=12):
    out = []
    for i in range(n + 1):
        t = i / n; u = 1 - t
        out.append(tuple(u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d for a, b, c, d in zip(p0, p1, p2, p3)))
    return out


def join(name, objs, coll=None, group=None, smooth=40):
    """Merge mesh objects into one (keeps materials): far cheaper for Cycles to sync than hundreds of objects."""
    V, F, MI, mats = [], [], [], []; C.view_layer.update()
    for o in objs:
        me = o.data; M = o.matrix_world; n = len(V); V += [M @ v.co for v in me.vertices]; ix = []
        for m in me.materials:
            if m not in mats: mats.append(m)
            ix.append(mats.index(m))
        for p in me.polygons: F.append([n + i for i in p.vertices]); MI.append(ix[p.material_index] if ix else 0)
    out = bpy.data.meshes.new(name); out.from_pydata(V, [], F)
    for m in mats: out.materials.append(m)
    out.polygons.foreach_set("material_index", MI)
    if smooth: out.shade_smooth(); out.set_sharp_from_angle(angle=math.radians(smooth))
    for o in objs: bpy.data.objects.remove(o, do_unlink=True)
    return link(bpy.data.objects.new(name, out), coll, None, group)


# ---------------------------------------------------------------- shading
class S:
    """A node socket with operators: a*2+b, a.gt(.5), a.smooth(lo, hi) ..."""
    def __init__(s, N, k): s.N, s.k = N, k
    def _m(s, op, *a): return s.N.math(op, s, *a)
    def __add__(s, o): return s._m("ADD", o)
    __radd__ = __add__
    def __sub__(s, o): return s._m("SUBTRACT", o)
    def __rsub__(s, o): return s.N.math("SUBTRACT", o, s)
    def __mul__(s, o): return s._m("MULTIPLY", o)
    __rmul__ = __mul__
    def __truediv__(s, o): return s._m("DIVIDE", o)
    def __neg__(s): return s._m("MULTIPLY", -1.0)
    def abs(s): return s._m("ABSOLUTE")
    def frac(s): return s._m("FRACT")
    def pow(s, e): return s._m("POWER", e)
    def cos(s): return s._m("COSINE")
    def sin(s): return s._m("SINE")
    def lt(s, o): return s._m("LESS_THAN", o)
    def gt(s, o): return s._m("GREATER_THAN", o)
    def min(s, o): return s._m("MINIMUM", o)
    def max(s, o): return s._m("MAXIMUM", o)
    def clamp(s): return s.N.math("MINIMUM", s.N.math("MAXIMUM", s, 0.0), 1.0)
    def smooth(s, lo, hi, a=0, b=1): return s.N.ramp(s, lo, hi, a, b, "SMOOTHSTEP")
    def lerp(s, lo, hi, a=0, b=1): return s.N.ramp(s, lo, hi, a, b, "LINEAR")


class Nodes:
    """Shader-node builder for a material or world."""
    def __init__(s, idb):
        idb.use_nodes = True; s.t = idb.node_tree; s.idb = idb
        s.bsdf = next((n for n in s.t.nodes if n.type == "BSDF_PRINCIPLED"), None)
        s.out = next((n for n in s.t.nodes if n.type in ("OUTPUT_MATERIAL", "OUTPUT_WORLD")), None)
    def put(s, sock, v):
        if isinstance(v, S): v = v.k
        if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, sock); return
        try: sock.default_value = v
        except Exception:
            dv = sock.default_value
            try: n = len(dv)
            except TypeError: sock.default_value = v[0] if isinstance(v, (tuple, list)) else v; return
            v = tuple(v) if isinstance(v, (tuple, list)) else (v,) * n
            sock.default_value = (v + (1.0,) * 4)[:n]
    def node(s, typ, props=None, out=0, **inp):
        n = s.t.nodes.new(typ)
        for k, v in (props or {}).items(): setattr(n, k, v)
        for k, v in inp.items():
            sock = n.inputs[int(k[1:])] if (k[0] == "i" and k[1:].isdigit()) else n.inputs[k.replace("_", " ")]
            s.put(sock, v)
        return S(s, n.outputs[out]) if out is not None else n
    def math(s, op, *a): return s.node("ShaderNodeMath", {"operation": op}, **{f"i{i}": v for i, v in enumerate(a)})
    def vec(s, op, *a, out=0): return s.node("ShaderNodeVectorMath", {"operation": op}, out, **{f"i{i}": v for i, v in enumerate(a)})
    def ramp(s, x, lo, hi, a=0, b=1, how="LINEAR"):
        return s.node("ShaderNodeMapRange", {"interpolation_type": how, "clamp": True}, i0=x, i1=lo, i2=hi, i3=a, i4=b)
    def obj(s): return s.node("ShaderNodeTexCoord", out=3)
    def gen(s): return s.node("ShaderNodeTexCoord", out=0)
    def uv(s): return s.node("ShaderNodeTexCoord", out=2)
    def world_pos(s): return s.node("ShaderNodeNewGeometry", out=0)
    def normal(s): return s.node("ShaderNodeNewGeometry", out=1)
    def attr(s, name, out=2): return s.node("ShaderNodeAttribute", {"attribute_name": name, "attribute_type": "GEOMETRY"}, out=out)
    def rand(s): return s.node("ShaderNodeObjectInfo", out="Random")
    def value(s, name, v=0.0):
        n = s.t.nodes.new("ShaderNodeValue"); n.name = name; n.label = name; n.outputs[0].default_value = v; return S(s, n.outputs[0])
    def xyz(s, v):
        n = s.t.nodes.new("ShaderNodeSeparateXYZ"); s.put(n.inputs[0], v); return [S(s, o) for o in n.outputs]
    def comb(s, x=0, y=0, z=0): return s.node("ShaderNodeCombineXYZ", i0=x, i1=y, i2=z)
    def noise(s, v=None, scale=1.0, detail=3.0, rough=.5, stretch=None, dist=0.0, w=None, out=0):
        v = v if v is not None else s.obj()
        if stretch: v = s.vec("MULTIPLY", v, stretch)
        props = {"noise_dimensions": "4D"} if w is not None else None
        k = dict(Vector=v, Scale=scale, Detail=detail, Roughness=rough, Distortion=dist)
        if w is not None: k["W"] = w
        return s.node("ShaderNodeTexNoise", props, out, **k)
    def voronoi(s, v=None, scale=5.0, feature="F1", metric="EUCLIDEAN", out=0, rand=1.0, stretch=None):
        v = v if v is not None else s.obj()
        if stretch: v = s.vec("MULTIPLY", v, stretch)
        return s.node("ShaderNodeTexVoronoi", {"feature": feature, "distance": metric}, out, Vector=v, Scale=scale, Randomness=rand)
    def mix(s, f, a, b, mode="MIX"):
        n = s.t.nodes.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = mode; n.clamp_factor = True
        s.put(n.inputs[0], f); s.put(n.inputs[6], a); s.put(n.inputs[7], b); return S(s, n.outputs[2])
    def mixf(s, f, a, b):
        n = s.t.nodes.new("ShaderNodeMix"); n.data_type = "FLOAT"; n.clamp_factor = True
        s.put(n.inputs[0], f); s.put(n.inputs[2], a); s.put(n.inputs[3], b); return S(s, n.outputs[0])
    def cramp(s, f, stops):
        """Colour ramp: stops = [(pos, '#hex' or rgba), ...]"""
        n = s.t.nodes.new("ShaderNodeValToRGB"); s.put(n.inputs[0], f); e = n.color_ramp.elements
        while len(e) < len(stops): e.new(.5)
        for el, (p, c) in zip(e, stops): el.position = p; el.color = hexlin(c) if isinstance(c, str) else c
        return S(s, n.outputs[0])
    def bump(s, h, strength=.2, dist=.01, normal=None):
        k = dict(Height=h, Strength=strength, Distance=dist)
        if normal is not None: k["Normal"] = normal
        return s.node("ShaderNodeBump", **k)
    def ao(s, dist=.1): return s.node("ShaderNodeAmbientOcclusion", {"samples": 8}, 1, Distance=dist)
    def set(s, **k):
        for n, v in k.items(): s.put(s.bsdf.inputs[n.replace("_", " ")], v)
        return s
    def output(s, shader): s.t.links.new(shader.k if isinstance(shader, S) else shader, s.out.inputs[0])


def material(name, base="#808080", rough=.5, **k):
    m = bpy.data.materials.new(name); N = Nodes(m)
    N.set(Base_Color=hexlin(base) if isinstance(base, str) else base, Roughness=rough, **k)
    return m, N


def emitter(name, color, strength, sample=True):
    """Pure emission surface. sample=False keeps it out of light sampling (no extra noise); light it with a lamp beside it."""
    m = bpy.data.materials.new(name); N = Nodes(m)
    for n in list(N.t.nodes):
        if n.type == "BSDF_PRINCIPLED": N.t.nodes.remove(n)
    e = N.node("ShaderNodeEmission", Color=hexlin(color) if isinstance(color, str) else color, Strength=strength)
    N.output(e); m.cycles.emission_sampling = "AUTO" if sample else "NONE"
    return m, N


# ---------------------------------------------------------------- lights and camera
def light(name, kind, loc, energy, color, size=.1, look=None, coll=None, group=None, lightgroup=None):
    d = bpy.data.lights.new(name, kind); d.energy = energy; d.color = color[:3]
    if kind in ("POINT", "SPOT"): d.shadow_soft_size = size
    elif kind == "SUN": d.angle = size
    elif kind == "AREA": d.shape = "RECTANGLE"; d.size, d.size_y = (size if isinstance(size, (tuple, list)) else (size, size))
    o = link(bpy.data.objects.new(name, d), coll, None, group); o.location = loc
    if look is not None: aim(o, loc, look)
    if lightgroup: o.lightgroup = lightgroup
    return o


def aim(o, loc, look, roll=0.0):
    o.location = Vector(loc); o.rotation_mode = "QUATERNION"
    q = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y")
    o.rotation_quaternion = q @ Quaternion((0, 0, 1), math.radians(roll)); return o


def camera(name, loc, look, lens=50, fstop=2.8, focus=None, shift=(0, 0), sensor=36.0, coll=None):
    cd = bpy.data.cameras.new(name); cd.lens = lens; cd.sensor_width = sensor; cd.sensor_fit = "HORIZONTAL"
    cd.clip_start = .02; cd.clip_end = 20000; cd.shift_x, cd.shift_y = shift
    cd.dof.use_dof = fstop is not None
    if fstop: cd.dof.aperture_fstop = fstop; cd.dof.aperture_blades = 0
    o = link(bpy.data.objects.new(name, cd), coll); aim(o, loc, look)
    cd.dof.focus_distance = (Vector(focus if focus is not None else look) - Vector(loc)).length
    return o


# ---------------------------------------------------------------- render
def engine_id(want="CYCLES"):
    items = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    if want == "EEVEE": return next((x for x in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT") if x in items), items[0])
    return want


def setup_render(sc=None, width=1920, height=1080, samples=128, engine="CYCLES", seed=7, exposure=0.0):
    """The film's render settings (STORYBOARD.md, 'Settings'): Cycles on the processor, adaptive 0.02, OIDN with albedo
    and normal, 6 bounces (diffuse 3, glossy 2, transmission 4), no volumes, fixed seed, filter 1.5 px, AgX, dither 1.0."""
    sc = sc or C.scene; r = sc.render
    r.engine = engine_id(engine); r.resolution_x, r.resolution_y = width, height; r.resolution_percentage = 100
    r.fps = 30; r.dither_intensity = 1.0; r.filter_size = 1.5
    if r.engine == "CYCLES":
        c = sc.cycles; c.device = "CPU"; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .02
        c.use_denoising = True; c.denoiser = "OPENIMAGEDENOISE"; c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 2; c.transmission_bounces = 4; c.volume_bounces = 0
        c.transparent_max_bounces = 16; c.seed = seed; c.use_animated_seed = False; c.caustics_reflective = False; c.caustics_refractive = False
        c.blur_glossy = 1.0; c.sample_clamp_indirect = 8.0
    else:
        e = sc.eevee
        for k, v in (("taa_render_samples", 64), ("use_raytracing", True), ("use_shadows", True)):
            if hasattr(e, k): setattr(e, k, v)
    v = sc.view_settings; sc.display_settings.display_device = "sRGB"
    v.view_transform = "AgX"; v.exposure = exposure; v.gamma = 1.0
    try: v.look = "None"
    except Exception: pass
    return sc


def lightgroups(sc, names):
    vl = sc.view_layers[0]
    have = {g.name for g in vl.lightgroups}
    for n in names:
        if n not in have: vl.lightgroups.add(name=n)


# ---------------------------------------------------------------- compositor (Blender 5: node groups; 4.x: scene.node_tree)
def _set(node, names, value):
    """Set a compositor node option whether it is an input socket (Blender 5) or a property (older)."""
    for nm in names if isinstance(names, (list, tuple)) else [names]:
        if nm in node.inputs:
            try: node.inputs[nm].default_value = value; return True
            except Exception: pass
        an = nm.lower().replace(" ", "_")
        if hasattr(node, an):
            try: setattr(node, an, value); return True
            except Exception: pass
    print("GRADE: could not set", names, "on", node.bl_idname, [i.name for i in node.inputs])
    return False


def comp_tree(sc, name="Grade"):
    """Returns (tree, output_socket) for a fresh compositor tree on this scene."""
    if hasattr(sc, "compositing_node_group"):
        tree = bpy.data.node_groups.new(name, "CompositorNodeTree"); sc.compositing_node_group = tree
        out = tree.nodes.new("NodeGroupOutput")
        if not any(s.in_out == "OUTPUT" for s in tree.interface.items_tree if hasattr(s, "in_out")):
            tree.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        return tree, out.inputs[0]
    sc.use_nodes = True; tree = sc.node_tree
    for n in list(tree.nodes): tree.nodes.remove(n)
    out = tree.nodes.new("CompositorNodeComposite"); return tree, out.inputs["Image"]


def grade_nodes(tree, src, alpha=None):
    """The film grade on a linear image socket: shadows lifted toward night violet, highlights warmed toward ember,
    a violet black floor. Returns the graded socket. (ASC-CDL in scene-linear, before AgX.)"""
    L = tree.links
    cb = tree.nodes.new("CompositorNodeColorBalance"); cb.name = "grade"
    _set(cb, ["Type", "correction_method"], "OFFSET_POWER_SLOPE")
    for nm, val in (("Offset", (.004, .0016, .0085)), ("Power", (1.0, 1.0, 1.0)), ("Slope", (1.06, 1.0, .93))):
        _set(cb, [nm, nm.lower()], val + (1.0,) if nm in cb.inputs and len(cb.inputs[nm].default_value) == 4 else val)
    img_in = cb.inputs["Image"] if "Image" in cb.inputs else cb.inputs[1]
    L.new(src, img_in)
    out = cb.outputs[0]
    if alpha is not None:
        sa = tree.nodes.new("CompositorNodeSetAlpha")
        _set(sa, ["Type", "mode"], "REPLACE_ALPHA")
        L.new(out, sa.inputs["Image"] if "Image" in sa.inputs else sa.inputs[0]); L.new(alpha, sa.inputs["Alpha"] if "Alpha" in sa.inputs else sa.inputs[1])
        out = sa.outputs[0]
    print("GRADE: color balance inputs", [i.name for i in cb.inputs])
    return out


def setup_grade(sc, gains=None):
    """Render-time compositor: Render Layers -> (light groups x gains, summed, if gains) -> grade -> output.
    gains = {"fire": 1.0, ...} recombines the light-group passes (they sum to the beauty); None grades Combined."""
    try:
        tree, dst = comp_tree(sc); rl = tree.nodes.new("CompositorNodeRLayers"); rl.scene = sc
        src = rl.outputs["Image"]
        if gains: src = recombine(tree, rl.outputs, gains) or src
        g = grade_nodes(tree, src, rl.outputs["Alpha"])
        tree.links.new(g, dst); sc.render.use_compositing = True
        return tree
    except Exception as e:
        print("GRADE: compositor grade skipped:", repr(e)); return None


def mix(tree, mode, a, b=None, value=None):
    """a <mode> b on colour sockets (b a socket, or value an RGBA tuple). Blender 4 MixRGB or Blender 5 Mix. Unclamped."""
    if "CompositorNodeMixRGB" in dir(bpy.types):
        n = tree.nodes.new("CompositorNodeMixRGB"); n.blend_type = mode; n.use_clamp = False
        fac, ia, ib, out = n.inputs[0], n.inputs[1], n.inputs[2], n.outputs[0]
    else:
        n = tree.nodes.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = mode; n.clamp_factor = False
        if hasattr(n, "clamp_result"): n.clamp_result = False
        fac, ia, ib, out = n.inputs[0], n.inputs[6], n.inputs[7], n.outputs[2]
    fac.default_value = 1.0; tree.links.new(a, ia)
    if b is not None: tree.links.new(b, ib)
    else: ib.default_value = value
    return out


def find_pass(outputs, g):
    """A light group's pass socket ('Combined_fire', or a name containing both)."""
    socks = outputs.values() if isinstance(outputs, dict) else outputs
    return next((o for o in socks if o.name in (f"Combined_{g}", g) or (g in o.name and "Combined" in o.name)), None)


def recombine(tree, outputs, gains, prep=None):
    """beauty + sum((gain - 1) x light-group pass). Equals the beauty when every gain is 1, keeps any light outside the
    groups, and touches only the groups that change. prep(socket) may denoise a pass first (light-group passes are not
    denoised by Cycles). Returns the new image socket, or None if no pass was found."""
    acc = outputs["Image"]; found = []
    for g, k in gains.items():
        if abs(k - 1.0) < 1e-6: continue
        sock = find_pass(outputs, g)
        if sock is None: print("GRADE: no light-group pass for", g, [getattr(o, "name", o) for o in outputs]); continue
        if prep: sock = prep(sock)
        acc = mix(tree, "ADD", acc, mix(tree, "MULTIPLY", sock, value=(k - 1.0, k - 1.0, k - 1.0, 1.0)))
        found.append(f"{g} x{k:g}")
    print("GRADE: recombined light groups", found or "none changed")
    return acc if found else None


def args():
    """Arguments after '--' as a dict: --kit w --layer w4 -> {'kit': 'w', 'layer': 'w4'}."""
    import sys
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    d = {}; k = None
    for x in a:
        if x.startswith("--"): k = x[2:]; d[k] = True
        elif k: d[k] = x; k = None
    return d
