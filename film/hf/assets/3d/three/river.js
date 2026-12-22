// S3 · The story river (three.js). Used by compositions/3d-river-glide.html (shot 10) and 3d-river-path.html (shot 15).
// A low-poly diorama: the river from a small baobab (bottom left) to the Mountain of Mist (top right), five stones for
// the five chapters (titles from the app's story.json), the first fork after stone 1: the Whispering Forest on one bank,
// the dry riverbed on the other. Only the path the caller chose is lit (data/story-choices.json, set from the real
// takes); until it is set, the preview path is lit and the frame says PLACEHOLDER.
// build(canvas, {shot, base}) -> {render(t)}; t = the composition's own time in seconds. Pure function of t.
import { THREE, W, H, PAL, rng, fbm, smooth, seg, ease, lerp, col, loadJSON, fontsReady, textCanvas, makeRenderer, Post, apertureFor, dotTexture, SERIF, SANS } from "./common.js";

const WATER_Y = -0.38, STONE_U = [0.17, 0.37, 0.55, 0.71, 0.86];

export async function build(canvas, opts = {}) {
  const base = opts.base || "assets/3d/three/", shot = opts.shot || "glide";
  const [story, picks] = await Promise.all([loadJSON(base + "data/story.json"), loadJSON(base + "data/story-choices.json")]);
  await fontsReady();
  const real = picks.set_from_takes === true;
  const chosen = (real ? picks.choices : picks.preview)["quiet-river"] || null;      // "forest" | "riverbed" | null (not lit)

  const renderer = makeRenderer(canvas), post = new Post(renderer);
  const scene = new THREE.Scene(); scene.background = col(PAL.night); scene.fog = new THREE.FogExp2(PAL.night, 0.026);
  const camera = new THREE.PerspectiveCamera(32.2, W / H, 0.1, 220);                // 35 mm on a 36 mm wide frame

  // ---- the river and the two routes of the first fork (all in x/z; y from the terrain)
  const RP = [[-24, 22], [-17, 16], [-11, 11.5], [-6, 7], [-1.5, 2.5], [3, -2.5], [7, -8], [11, -13.5], [15.5, -19], [20, -25], [24, -31]];
  const river = new THREE.CatmullRomCurve3(RP.map(([x, z]) => new THREE.Vector3(x, WATER_Y, z)), false, "centripetal");
  const RS = river.getSpacedPoints(420);
  const at = (u) => river.getPointAt(u), tan = (u) => river.getTangentAt(u);
  const side = (u) => { const t = tan(u); return new THREE.Vector3(t.z, 0, -t.x).normalize(); };   // one bank's normal
  const stones = STONE_U.map((u) => at(u));
  const s1 = stones[0], s2 = stones[1], uMid = (STONE_U[0] + STONE_U[1]) / 2;
  const route = (sign, reach) => new THREE.CatmullRomCurve3([
    s1.clone(), at(STONE_U[0] + 0.035).add(side(STONE_U[0] + 0.035).multiplyScalar(sign * reach * 0.55)),
    at(uMid).add(side(uMid).multiplyScalar(sign * reach)),
    at(STONE_U[1] - 0.035).add(side(STONE_U[1] - 0.035).multiplyScalar(sign * reach * 0.55)), s2.clone()], false, "centripetal");
  const routes = { forest: route(1, 4.6), riverbed: route(-1, 3.8) };
  const RA = routes.forest.getSpacedPoints(160), RB = routes.riverbed.getSpacedPoints(160);
  const dmin = (pts, x, z) => { let m = 1e9; for (let i = 0; i < pts.length; i++) { const dx = pts[i].x - x, dz = pts[i].z - z, d = dx * dx + dz * dz; if (d < m) m = d; } return Math.sqrt(m); };

  // ---- terrain: seeded fbm hills, the river channel, the dry riverbed in pale sand, a footpath through the forest
  const MOUNT = new THREE.Vector3(25, 0, -33);
  function terrain(x, z) {
    let h = 1.7 * (fbm(x * 0.055, z * 0.055, 11) - 0.5) + 0.55 * (fbm(x * 0.17, z * 0.17, 23) - 0.5);
    h += 7.5 * Math.exp(-((x - MOUNT.x) ** 2 + (z - MOUNT.z) ** 2) / 90);
    const dr = dmin(RS, x, z), da = dmin(RA, x, z), db = dmin(RB, x, z);
    const wr = Math.exp(-((dr / 1.7) ** 2)), wb = Math.exp(-((db / 1.15) ** 2)), wa = Math.exp(-((da / 0.8) ** 2));
    h = lerp(h, 0.05, wa * 0.6); h = lerp(h, -0.12, wb * 0.85); h = lerp(h, -0.62, wr);
    return { h, wr, wb, wa };
  }
  const SEG = 150, SIZE = 76, tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position, colors = new Float32Array(pos.count * 3);
  const cLow = col(PAL.dusk), cHigh = col(PAL.plum), cSand = col(PAL.sand).multiplyScalar(0.55), cPath = col("#4a2a3c"), cBed = col("#2a1d30"), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), T = terrain(x, z); pos.setY(i, T.h);
    tmp.copy(cLow).lerp(cHigh, smooth(-0.4, 1.4, T.h + 0.25 * (fbm(x * 0.4, z * 0.4, 5) - 0.5)));
    tmp.lerp(cPath, T.wa * 0.5); tmp.lerp(cSand, smooth(0.25, 0.75, T.wb)); tmp.lerp(cBed, smooth(0.35, 0.9, T.wr));
    colors.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  tg.setAttribute("color", new THREE.BufferAttribute(colors, 3)); tg.computeVertexNormals();
  scene.add(new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 })));
  const groundY = (x, z) => terrain(x, z).h;

  // ---- the river water: a ribbon whose shimmer is a uniform (fades on "...stopped singing" in shot 10)
  const NW = 300, rv = [], ruv = [], ri = [];
  for (let k = 0; k <= NW; k++) {
    const u = k / NW, p = at(u), s = side(u), w = 0.95 + 0.25 * Math.sin(u * 23);
    rv.push(p.x + s.x * w, WATER_Y, p.z + s.z * w, p.x - s.x * w, WATER_Y, p.z - s.z * w); ruv.push(u, 0, u, 1);
    if (k < NW) { const a = 2 * k; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.Float32BufferAttribute(rv, 3)); rg.setAttribute("uv", new THREE.Float32BufferAttribute(ruv, 2)); rg.setIndex(ri);
  const water = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, shimmer: { value: 1 }, cRiver: { value: col(PAL.river) }, cEmber: { value: col(PAL.ember) }, cLav: { value: col(PAL.lav) } }]),
    vertexShader: `varying vec2 vUv;
      #include <fog_pars_vertex>
      void main(){
        vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float time, shimmer; uniform vec3 cRiver, cEmber, cLav; varying vec2 vUv;
      #include <fog_pars_fragment>
      void main(){
        float edge = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
        vec3 base = mix(vec3(dot(cRiver, vec3(0.333))), cRiver, 0.7) * 0.32;
        float u = vUv.x * 260.0;
        float r1 = pow(max(0.0, sin(u - time * 5.0 + sin(vUv.y * 9.0 + vUv.x * 40.0) * 1.6)), 10.0);
        float r2 = pow(max(0.0, sin(u * 0.63 + 1.7 - time * 3.4 + cos(vUv.y * 7.0 - vUv.x * 31.0) * 1.3)), 14.0);
        vec3 c = base * (0.55 + 0.45 * edge) + (cLav * r1 * 0.55 + cEmber * r2 * 0.35) * shimmer * edge;
        gl_FragColor = vec4(c, 1.0);
        #include <fog_fragment>
      }`,
    fog: true,
  });
  scene.add(new THREE.Mesh(rg, water));

  // ---- five stones (seeded, jittered), numbered like the page's stones; the told stone turns ochre
  const r = rng(7), stoneMeshes = [];
  stones.forEach((p, i) => {
    const g = new THREE.DodecahedronGeometry(0.6, 1), q = g.attributes.position;
    for (let k = 0; k < q.count; k++) { const v = new THREE.Vector3().fromBufferAttribute(q, k), j = 1 + 0.14 * (fbm(v.x * 2.1 + i * 3, v.z * 2.1 + v.y, 31) - 0.5) * 2; q.setXYZ(k, v.x * j, v.y * j * 0.55, v.z * j); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: col(PAL.stone), flatShading: true, roughness: 0.8 }));
    m.position.set(p.x, WATER_Y + 0.2, p.z); m.rotation.y = r() * Math.PI; scene.add(m); stoneMeshes.push(m);
    const num = textCanvas(String(i + 1), { size: 120, weight: 700, family: SERIF, color: "#2a1d22", pad: 30 });
    const d = new THREE.Mesh(new THREE.PlaneGeometry(0.62 * num.w / num.h, 0.62), new THREE.MeshBasicMaterial({ map: num.tex, transparent: true, depthWrite: false }));
    const fwd = tan(STONE_U[i]); d.rotation.set(-Math.PI / 2, Math.atan2(-fwd.x, -fwd.z), 0, "YXZ"); d.position.set(0, 0.4, 0);
    m.add(d); d.rotation.y -= m.rotation.y;
  });

  // ---- the Whispering Forest: plum and black low-poly trees along its route (never green)
  const treeR = rng(19), cones = [];
  for (let k = 0; k < 420 && cones.length < 150; k++) {
    const t = treeR(), p = routes.forest.getPointAt(0.08 + 0.84 * t), s = side(lerp(STONE_U[0], STONE_U[1], t)), off = (treeR() < 0.5 ? -1 : 1) * (0.9 + treeR() * 3.4);
    const x = p.x + s.x * off + (treeR() - 0.5) * 1.2, z = p.z + s.z * off + (treeR() - 0.5) * 1.2;
    if (dmin(RS, x, z) < 1.9 || dmin(RA, x, z) < 0.75 || dmin(RB, x, z) < 1.4) continue;
    cones.push([x, z, 0.75 + treeR() * 1.1, treeR()]);
  }
  const coneG = new THREE.ConeGeometry(0.42, 1.6, 6, 1); coneG.translate(0, 0.8, 0);
  const trees = new THREE.InstancedMesh(coneG, new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 }), cones.length);
  const M4 = new THREE.Matrix4(), cPlum = col(PAL.plum).multiplyScalar(0.8), cSil = col(PAL.sil);
  cones.forEach(([x, z, s, c], i) => {
    M4.compose(new THREE.Vector3(x, groundY(x, z) - 0.05, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c * 6), new THREE.Vector3(s * 0.85, s * 1.25, s * 0.85));
    trees.setMatrixAt(i, M4); trees.setColorAt(i, c < 0.55 ? cPlum : cSil);
  });
  scene.add(trees);

  // ---- the small baobab at the river's start, its fire, and the Mountain of Mist far up the river
  const bp = at(0.035).add(side(0.035).multiplyScalar(-2.6)); bp.y = groundY(bp.x, bp.z);
  const sil = new THREE.MeshStandardMaterial({ color: col("#2a1d26"), flatShading: true, roughness: 0.9 });
  const trunk = new THREE.Mesh(new THREE.LatheGeometry([[0.01, -0.2], [1.0, -0.2], [0.95, 0.4], [0.78, 1.4], [0.62, 2.1], [0.66, 2.35], [0.01, 2.5]].map(([a, b]) => new THREE.Vector2(a, b)), 9), sil);
  trunk.position.copy(bp); scene.add(trunk);
  const br = rng(3);
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * Math.PI * 2 + br() * 0.5, len = 0.9 + br() * 0.8, g = new THREE.CylinderGeometry(0.05, 0.13, len, 5); g.translate(0, len / 2, 0);
    const b = new THREE.Mesh(g, sil); b.position.set(bp.x + Math.cos(a) * 0.3, bp.y + 2.3, bp.z + Math.sin(a) * 0.3);
    b.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9); scene.add(b);
  }
  const fireP = bp.clone().add(side(0.035).multiplyScalar(1.4)).add(new THREE.Vector3(0, 0.35, 0));
  const fire = new THREE.PointLight(col(PAL.ember), 55, 0, 2); fire.position.copy(fireP); scene.add(fire);
  const glowTex = dotTexture();
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col(PAL.fire).multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.position.copy(fireP); glow.scale.set(1.3, 1.3, 1); scene.add(glow);
  const mount = new THREE.Mesh(new THREE.ConeGeometry(10, 12, 7, 3), new THREE.MeshStandardMaterial({ color: col(PAL.dusk), flatShading: true, roughness: 1 }));
  mount.position.set(MOUNT.x, 5, MOUNT.z); scene.add(mount);
  const mistR = rng(41);
  for (let k = 0; k < 9; k++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col(PAL.lav).multiplyScalar(0.18), transparent: true, depthWrite: false, fog: true }));
    s.position.set(MOUNT.x + (mistR() - 0.5) * 16, 1.5 + mistR() * 5, MOUNT.z + 6 + (mistR() - 0.5) * 8); s.scale.set(9 + mistR() * 6, 3 + mistR() * 2, 1); scene.add(s);
  }

  // ---- light: hemisphere fill, a warm key low from frame left, a lavender moon rim from upper right
  scene.add(new THREE.HemisphereLight(col("#6a4a8a"), col(PAL.sil), 1.1));
  const key = new THREE.DirectionalLight(col(PAL.fire), 0.9); key.position.set(-20, 6, 12); scene.add(key);
  const rim = new THREE.DirectionalLight(col(PAL.lav), 1.3); rim.position.set(14, 16, -22); scene.add(rim);

  // ---- the lit path: an ember tube along the chosen route only, drawn on by setDrawRange
  let lit = null, litGlow = null, head = null, litCount = 0, litCurve = null;
  if (shot === "path" && chosen && routes[chosen]) {                     // shot 10 is before the choice: nothing lit
    litCurve = new THREE.CatmullRomCurve3(routes[chosen].getSpacedPoints(120).map((p) => new THREE.Vector3(p.x, groundY(p.x, p.z) + 0.1, p.z)), false, "centripetal");
    const tgeo = new THREE.TubeGeometry(litCurve, 360, 0.07, 8, false); litCount = tgeo.index.count;
    lit = new THREE.Mesh(tgeo, new THREE.MeshBasicMaterial({ color: col(PAL.ember).multiplyScalar(4) }));
    litGlow = new THREE.Mesh(new THREE.TubeGeometry(litCurve, 360, 0.2, 8, false), new THREE.MeshBasicMaterial({ color: col(PAL.fire).multiplyScalar(0.7), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    head = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col(PAL.ember).multiplyScalar(5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    head.scale.set(0.9, 0.9, 1); scene.add(lit, litGlow, head);
  }

  // ---- labels on the frame, tracked to 3D points (crisp: drawn after the lens blur)
  const hud = [];
  const track = (text, worldPos, o) => { const m = post.hudText(text, 0, 0, o); m.material.opacity = 0; hud.push({ m, p: worldPos, o }); return hud[hud.length - 1]; };
  let pathLabel = null; const chLabels = [];
  if (shot === "path") {
    const place = chosen ? story.chapters[0].choice.options.find((o) => o.value === chosen) : null;
    if (place) pathLabel = track(place.place, new THREE.Vector3(), { size: 44, style: "italic", weight: 400, family: SERIF, color: PAL.cream, glow: "rgba(232,116,59,0.6)", dx: 0, dy: -54, center: true });
    story.chapters.slice(1).forEach((ch, i) => { const p = stones[i + 1].clone(); p.y += 0.4; chLabels.push(track(`${ch.n} · ${ch.title}`, p, { size: 24, weight: 600, family: SANS, color: PAL.cream, dx: 26, dy: -12 })); });
  }
  if (!real && shot === "path") post.hudText("PLACEHOLDER · the lit path is set from the real call after go-live", W - 40, 36, { size: 22, weight: 700, family: SANS, color: PAL.cream, opacity: 0.85, align: "right" });
  const v = new THREE.Vector3();
  function placeHud(it, alpha) {
    v.copy(it.p).project(camera); const x = (v.x * 0.5 + 0.5) * W, y = (1 - (v.y * 0.5 + 0.5)) * H, g = it.m.geometry.parameters;
    const cx = it.o.center ? x : x + g.width / 2; it.m.position.set(cx + (it.o.dx || 0), H - (y + (it.o.dy || 0)), 0);
    it.m.material.opacity = v.z < 1 ? alpha : 0;
  }

  // ---- shots
  const ap = apertureFor(35, 1.4) * 1.6;                     // shallow, a diorama's depth of field
  const flow = s2.clone().sub(s1).setY(0).normalize();
  function cameraGlide(t) {
    const k = seg(t, 0, 6.0, ease.p2io), u = lerp(0.0, 0.13, k), p = at(u), s = side(u);
    camera.position.set(p.x - s.x * 0.6, WATER_Y + lerp(1.55, 1.05, k), p.z - s.z * 0.6);
    const tgt = at(Math.min(1, u + 0.075)); camera.lookAt(tgt.x, WATER_Y + 0.25, tgt.z);
    return camera.position.distanceTo(s1);
  }
  function cameraPath(t) {
    const k = seg(t, 0.2, 3.8, ease.p2io), mid = litCurve ? litCurve.getPointAt(0.55) : at(uMid);
    const tgt = new THREE.Vector3(lerp(s1.x, mid.x, k), lerp(WATER_Y + 0.38, mid.y, k), lerp(s1.z, mid.z, k));
    const pitch = THREE.MathUtils.degToRad(lerp(89.5, 55, k)), dist = lerp(11.2, 15.5, k);
    const f = new THREE.Vector3(Math.cos(pitch) * flow.x, -Math.sin(pitch), Math.cos(pitch) * flow.z);
    camera.position.copy(tgt).addScaledVector(f, -dist); camera.up.set(0, 1, 0); camera.lookAt(tgt);
    return dist;
  }

  function render(t) {
    water.uniforms.time.value = t;
    const told = shot === "path";
    stoneMeshes.forEach((m, i) => { m.material.color.copy(col(i === 0 && told ? PAL.told : PAL.stone)).multiplyScalar(i === 0 ? 1 : 0.7); });
    let focus;
    if (shot === "glide") {
      water.uniforms.shimmer.value = 1 - seg(t, 4.0, 0.8, ease.sio);
      focus = cameraGlide(t);
    } else {
      water.uniforms.shimmer.value = 0.08;
      stoneMeshes[0].position.y = WATER_Y + 0.2 + 0.14 * (1 - seg(t, 0, 0.1, ease.p3i));   // the stone settles (wooden tock at 0.1)
      focus = cameraPath(t);
      const p = seg(t, 0.4, 2.6, ease.p2io);
      if (lit) {
        const n = Math.floor((p * litCount) / 6) * 6; lit.geometry.setDrawRange(0, n); litGlow.geometry.setDrawRange(0, n);
        lit.visible = litGlow.visible = n > 0; head.visible = p > 0 && p < 1;
        const hp = litCurve.getPointAt(Math.min(1, Math.max(0, p))); head.position.copy(hp).add(new THREE.Vector3(0, 0.05, 0));
        head.material.opacity = 0.6 + 0.4 * Math.sin(t * 31);
      }
      if (pathLabel) { pathLabel.p.copy(litCurve.getPointAt(Math.min(p, 0.55))); pathLabel.p.y += 0.3; placeHud(pathLabel, seg(t, 1.0, 0.5, ease.p3o)); }
      chLabels.forEach((it, i) => placeHud(it, 0.62 * seg(t, 2.3 + i * 0.12, 0.5, ease.p3o)));
    }
    post.render(scene, camera, { focus, aperture: ap, maxBlur: 12 });
  }
  render(0);
  return { render };
}
