// S4 · Kobe's shell (three.js). Used by compositions/3d-shell-carve.html (shot 30) and 3d-shell-forget.html (shot 32).
// What he keeps: one carved ember mark per filled field of the page's memory panel (data/memory.json, copied from the
// real panel after go-live); what he never asks for: "surname", "school", "address" try to carve and crumble to sand;
// forgetting: the marks lift off as ember flakes and float away down a river (the page's own words for it).
// build(canvas, {mode, base}) -> {render(t)}; t = the composition's own time. The two shots share one clock (the push
// and the orbit continue across the cut), so shot 32 starts 6.3 s into it. Pure function of t.
import { THREE, W, H, PAL, rng, smooth, seg, ease, lerp, col, loadJSON, fontsReady, textCanvas, makeRenderer, Post, apertureFor, dotTexture, pointsMaterial, samplePixels, SERIF, SANS } from "./common.js";

const A = new THREE.Vector3(1.05, 0.68, 1.3);           // shell radii (x width, y dome, z length; the head is toward +z)
const SHOT32 = 6.3;                                      // film 125.9 - 119.6
const WORD_AT = [2.4, 3.2, 4.0];                         // 'surname' 122.0, 'school' 122.8, 'address' 123.6 (film s) - 119.6

function seeds() {
  const S = [], r = THREE.MathUtils.degToRad;
  for (const s of [-52, -26, 0, 26, 52]) S.push(new THREE.Vector3(0, Math.cos(r(s)), Math.sin(r(s))));                 // 0-4 vertebrals
  const lam = r(52);
  for (const side of [1, -1]) for (const s of [-46, -16, 14, 44])                                                     // 5-8 right, 9-12 left costals
    S.push(new THREE.Vector3(side * Math.sin(lam), Math.cos(lam) * Math.cos(r(s)), Math.cos(lam) * Math.sin(r(s))).normalize());
  for (let k = 0; k < 24; k++) { const a = r(k * 15), e = r(5); S.push(new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))); }
  return S;
}
const SEEDS = seeds();
function cell(d) {                                       // nearest and second-nearest scute seed of a direction
  let d1 = 9, d2 = 9, k = -1;
  for (let i = 0; i < SEEDS.length; i++) { const x = d.distanceTo(SEEDS[i]); if (x < d1) { d2 = d1; d1 = x; k = i; } else if (x < d2) d2 = x; }
  return { dd: d2 - d1, k };
}
function surf(dir) {                                     // a point on the scuted shell for a unit direction, and its normal
  const c = cell(dir), groove = 1 - smooth(0, 0.05, c.dd), dome = Math.sin(Math.min(1, c.dd / 0.32) * Math.PI / 2);
  const p = new THREE.Vector3(A.x * dir.x, A.y * dir.y, A.z * dir.z);
  const flare = 0.07 * smooth(0.14, -0.12, dir.y); p.x *= 1 + flare; p.z *= 1 + flare;
  const n = new THREE.Vector3(p.x / (A.x * A.x), p.y / (A.y * A.y), p.z / (A.z * A.z)).normalize();
  const h = (-0.024 * groove + 0.03 * dome) * smooth(-0.12, 0.05, dir.y);
  return { p: p.addScaledVector(n, h), n, c };
}

export async function build(canvas, opts = {}) {
  const base = opts.base || "assets/3d/three/", mode = opts.mode || "carve";
  const mem = await loadJSON(base + "data/memory.json");
  await fontsReady();
  const real = mem.set_from_takes === true;
  const src = real ? mem.fields : mem.preview;
  const ORDER = ["Name", "Language", "Towns he won from you", "Story", "Calls", "Riddles", "Something you told him"];
  const SLOT = { "Name": 2, "Language": 11, "Towns he won from you": 7, "Story": 3, "Calls": 10, "Riddles": 6, "Something you told him": 4 };
  const fields = ORDER.filter((f) => (real ? src[f] != null : f in src)).map((f) => ({ label: f, value: src[f] == null ? "—" : String(src[f]), slot: SLOT[f] }));
  const refused = (mem.never_asked || ["surname", "school", "address"]).slice(0, 3).map((w, i) => ({ value: w, slot: [12, 1, 8][i] }));

  const renderer = makeRenderer(canvas), post = new Post(renderer);
  const scene = new THREE.Scene(); scene.background = col(PAL.night); scene.fog = new THREE.FogExp2(PAL.night, 0.035);
  const camera = new THREE.PerspectiveCamera(16, W / H, 0.1, 120);                    // 85 mm equivalent

  // ---- the shell: a dome with 13 raised scutes (5 vertebral, 8 costal) and 24 marginals, growth rings in the shader
  const g = new THREE.SphereGeometry(1, 220, 110, 0, Math.PI * 2, 0, Math.PI * 0.565), P = g.attributes.position;
  const aD = new Float32Array(P.count), aT = new Float32Array(P.count), tint = SEEDS.map((_, i) => rng(100 + i)());
  for (let i = 0; i < P.count; i++) {
    const d = new THREE.Vector3().fromBufferAttribute(P, i).normalize(), s = surf(d);
    P.setXYZ(i, s.p.x, s.p.y, s.p.z); aD[i] = s.c.dd; aT[i] = tint[s.c.k];
  }
  g.setAttribute("aD", new THREE.BufferAttribute(aD, 1)); g.setAttribute("aT", new THREE.BufferAttribute(aT, 1)); g.computeVertexNormals();
  const shellMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 });
  shellMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { c0: { value: col("#3b2c20") }, c1: { value: col("#6e5639") }, cg: { value: col("#150f0b") }, cc: { value: col("#7a6248") }, cr: { value: col("#231912") } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aD; attribute float aT; varying float vD; varying float vT;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvD = aD; vT = aT;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vD; varying float vT; uniform vec3 c0, c1, cg, cc, cr;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        float rings = 0.5 + 0.5 * cos(vD * 6.2831853 / 0.034);
        float groove = 1.0 - smoothstep(0.0, 0.035, vD);
        float crown = smoothstep(0.2, 0.36, vD);
        vec3 sc = mix(c0, c1, vT * 0.6 + 0.2);
        sc = mix(sc, cr, rings * 0.55 * (1.0 - crown) * smoothstep(0.008, 0.03, vD));
        sc = mix(sc, cc, crown * 0.4);
        sc = mix(sc, cg, groove * 0.92);
        diffuseColor.rgb = sc;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(0.6, 0.36, smoothstep(0.2, 0.36, vD)) + (1.0 - smoothstep(0.0, 0.035, vD)) * 0.3;");
  };
  const shell = new THREE.Group(); shell.add(new THREE.Mesh(g, shellMat)); shell.position.y = 0.13; scene.add(shell);

  // ---- ground, a contact shadow, light (ember key low left, lavender rim upper right, hemisphere fill)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: col(PAL.floor), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const sc = document.createElement("canvas"); sc.width = sc.height = 256; const sg = sc.getContext("2d"), gr = sg.createRadialGradient(128, 128, 30, 128, 128, 128);
  gr.addColorStop(0, "rgba(0,0,0,0.85)"); gr.addColorStop(0.55, "rgba(0,0,0,0.45)"); gr.addColorStop(1, "rgba(0,0,0,0)"); sg.fillStyle = gr; sg.fillRect(0, 0, 256, 256);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 3.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.004; scene.add(shadow);
  scene.add(new THREE.HemisphereLight(col("#6a4a8a"), col(PAL.sil), 0.7));
  const key = new THREE.PointLight(col(PAL.ember), 34, 0, 2); key.position.set(-3.0, 0.8, 2.3); scene.add(key);
  const rim = new THREE.DirectionalLight(col(PAL.lav), 1.8); rim.position.set(3, 4.5, -3.5); scene.add(rim);

  // ---- decals on scutes: a patch that follows the shell, carrying a text texture
  function frame(slot) {
    const c = SEEDS[slot].clone(), X = new THREE.Vector3(1, 0, 0);
    const e1 = X.sub(c.clone().multiplyScalar(c.dot(X))).normalize(), e2 = new THREE.Vector3().crossVectors(c, e1).normalize();
    return { c, e1, e2 };
  }
  const patchPoint = (F, su, sv, u, v, lift) => {
    const d = F.c.clone().addScaledVector(F.e1, (u - 0.5) * 2 * su).addScaledVector(F.e2, (v - 0.5) * 2 * sv).normalize(), s = surf(d);
    return s.p.addScaledVector(s.n, lift).add(shell.position);
  };
  const markMat = (tex, color, strength) => new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, reveal: { value: 0 }, alpha: { value: 1 }, color: { value: col(color).multiplyScalar(strength) }, hot: { value: col(PAL.cream).multiplyScalar(6) }, jitter: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D map; uniform float reveal, alpha, jitter; uniform vec3 color, hot; varying vec2 vUv;
      void main(){
        float a = texture2D(map, vUv).a;
        float m = 1.0 - smoothstep(reveal - 0.02, reveal, vUv.x);
        float edge = exp(-pow((vUv.x - reveal) / 0.02, 2.0)) * step(0.001, reveal) * step(reveal, 0.999);
        vec3 c = color * (1.0 - jitter * 0.6) + hot * edge;
        gl_FragColor = vec4(c, a * max(m, edge * 0.9) * alpha);
      }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
  function decal(text, slot, o) {
    const tc = textCanvas(text, { size: 96, weight: 700, family: SERIF, color: "#ffffff", pad: 18 });
    const aspect = tc.w / tc.h; let sv = 0.072, su = sv * aspect; if (su > 0.3) { su = 0.3; sv = su / aspect; }
    const F = frame(slot), nu = 40, nv = 12, V = [], UV = [], I = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv, p = patchPoint(F, su, sv, u, v, 0.006); V.push(p.x, p.y, p.z); UV.push(u, v); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; I.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(V, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2)); geo.setIndex(I);
    const mesh = new THREE.Mesh(geo, markMat(tc.tex, o.color, o.strength)); mesh.renderOrder = 2; scene.add(mesh);
    return { mesh, tc, F, su, sv, centre: patchPoint(F, su, sv, 0.5, 0.5, 0.02) };
  }
  const marks = fields.map((f) => ({ ...f, d: decal(f.value, f.slot, { color: PAL.ember, strength: 2.6 }) }));
  const words = refused.map((w) => ({ ...w, d: decal(w.value, w.slot, { color: PAL.cream, strength: 1.4 }) }));

  // ---- particles: sand from the refused words (shot 30), ember flakes from the marks (shot 32)
  const dot = dotTexture();
  function particles(list, n, seed, additive) {
    const pts = [];
    list.forEach((it, k) => samplePixels(it.d.tc.canvas, n, seed + k * 13).forEach(([u, v], i) => {
      const r = rng(seed * 7 + k * 1000 + i);
      pts.push({ k, u, p0: patchPoint(it.d.F, it.d.su, it.d.sv, u, v, 0.01), r1: r(), r2: r(), r3: r(), r4: r() });
    }));
    const geo = new THREE.BufferGeometry(), N = pts.length;
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3)); geo.setAttribute("size", new THREE.BufferAttribute(new Float32Array(N), 1));
    geo.setAttribute("alpha", new THREE.BufferAttribute(new Float32Array(N), 1)); geo.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const obj = new THREE.Points(geo, pointsMaterial(dot, additive, camera.fov)); obj.frustumCulled = false; obj.renderOrder = 5; scene.add(obj);
    return { pts, geo, obj };
  }
  const sand = mode === "carve" ? particles(words, 700, 5, false) : null;
  const flakes = mode === "forget" ? particles(marks, 520, 9, true) : null;

  // ---- the river the marks float away on (shot 32): a dim strip across the front of the frame with a ripple shader
  let riverMesh = null;
  if (mode === "forget") {
    const rg = new THREE.PlaneGeometry(16, 1.1, 64, 1); rg.rotateX(-Math.PI / 2);
    const q = rg.attributes.position; for (let i = 0; i < q.count; i++) q.setZ(i, q.getZ(i) + 2.25 + 0.35 * Math.sin(q.getX(i) * 0.35));
    riverMesh = new THREE.Mesh(rg, new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, fade: { value: 0 }, c: { value: col(PAL.river) }, l: { value: col(PAL.lav) } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform float time, fade; uniform vec3 c, l; varying vec2 vUv;
        void main(){ float e = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
          float rip = pow(max(0.0, sin(vUv.x * 120.0 - time * 6.0 + sin(vUv.y * 9.0) * 1.4)), 12.0);
          vec3 base = mix(vec3(dot(c, vec3(0.333))), c, 0.7) * 0.3;
          gl_FragColor = vec4(base + l * rip * 0.35, e * fade * 0.9); }`,
      transparent: true, depthWrite: false,
    }));
    riverMesh.position.y = 0.012; scene.add(riverMesh);
  }

  // ---- labels: the page's field names ride their scutes (drawn crisp after the lens blur)
  const labels = marks.map((m) => ({ m: post.hudText(m.label, 0, 0, { size: 24, weight: 600, family: SANS, color: PAL.cream }), p: m.d.centre }));
  if (!real) post.hudText("PLACEHOLDER · the marks are copied from the real memory panel after go-live", W - 40, 36, { size: 22, weight: 700, family: SANS, color: PAL.cream, opacity: 0.85, align: "right" });
  const v3 = new THREE.Vector3();
  function placeLabel(L, a) {
    v3.copy(L.p).project(camera); const x = (v3.x * 0.5 + 0.5) * W, y = (1 - (v3.y * 0.5 + 0.5)) * H;
    L.m.position.set(x, H - (y - 46), 0); L.m.material.opacity = a;
  }

  // ---- camera: 85 mm, a 3 % push and a 3 deg/s orbit on one clock shared by both shots; focus on the front scute
  const ap = apertureFor(85, 1.4) * 1.5, look = new THREE.Vector3(0, 0.36, 0.05), front = surf(SEEDS[3]).p.add(shell.position);
  function cam(T) {
    const az = THREE.MathUtils.degToRad(-10 + 3 * T), el = THREE.MathUtils.degToRad(41), D = 10.2 * (1 - 0.007 * T);
    camera.position.set(look.x + D * Math.cos(el) * Math.sin(az), look.y + D * Math.sin(el), look.z + D * Math.cos(el) * Math.cos(az));
    camera.lookAt(look); camera.updateMatrixWorld(); return camera.position.distanceTo(front);
  }

  function render(t) {
    const T = mode === "carve" ? t : SHOT32 + t, focus = cam(T);
    if (mode === "carve") {
      marks.forEach((m, i) => { const k = seg(t, 0.3 + i * 0.18, 0.45, ease.p2io); m.d.mesh.material.uniforms.reveal.value = k; m.d.mesh.material.uniforms.alpha.value = 1; placeLabel(labels[i], 0.85 * seg(t, 0.45 + i * 0.18, 0.4, ease.p3o)); });
      words.forEach((w, i) => {                                // each word on its narration word, crumbling 0.8 s later
        const u = w.d.mesh.material.uniforms, s = WORD_AT[i], c = s + 0.8;
        u.reveal.value = 0.44 * seg(t, s, 0.6, ease.p3o) * (1 - 0.18 * Math.max(0, Math.sin((t - s) * 23 + i)) * seg(t, s + 0.3, 0.4));
        u.jitter.value = seg(t, c - 0.3, 0.3); u.alpha.value = 1 - seg(t, c, 0.14, ease.linear);
      });
      const a = sand.geo.attributes, pts = sand.pts, sandC = col(PAL.sand), creamC = col(PAL.cream);
      pts.forEach((q, i) => {
        const rev = 0.44, live = q.u < rev, dt = t - (WORD_AT[q.k] + 0.8) - q.r4 * 0.12;
        let x = q.p0.x, y = q.p0.y, z = q.p0.z, al = 0;
        if (live && dt > 0) {
          const out = new THREE.Vector3(q.p0.x, 0, q.p0.z).normalize();
          x += out.x * (0.25 + q.r1 * 0.35) * dt + (q.r2 - 0.5) * 0.12 * dt; z += out.z * (0.25 + q.r1 * 0.35) * dt + (q.r3 - 0.5) * 0.12 * dt;
          y = Math.max(0.01, y - 1.6 * dt * dt - 0.05 * dt); al = 1 - smooth(0.7, 1.4, dt + q.r2 * 0.3);
        }
        a.position.setXYZ(i, x, y, z); a.alpha.setX(i, al * 0.9); a.size.setX(i, 0.022 + q.r3 * 0.018);
        const c = creamC.clone().lerp(sandC, smooth(0, 0.6, dt)); a.tint.setXYZ(i, c.r, c.g, c.b);
      });
      a.position.needsUpdate = a.alpha.needsUpdate = a.size.needsUpdate = a.tint.needsUpdate = true;
    } else {
      riverMesh.material.uniforms.time.value = T; riverMesh.material.uniforms.fade.value = seg(t, 0, 0.5, ease.p3o);
      marks.forEach((m, i) => { const u = m.d.mesh.material.uniforms; u.reveal.value = 1; u.alpha.value = 1 - seg(t, 0.15 + i * 0.05, 0.55, ease.p2io); placeLabel(labels[i], 0.85 * (1 - seg(t, 0.1, 0.5))); });
      const a = flakes.geo.attributes, ember = col(PAL.ember).multiplyScalar(3), fire = col(PAL.fire).multiplyScalar(1.4);
      flakes.pts.forEach((q, i) => {
        const tau = t - (0.1 + q.r1 * 0.45 + q.k * 0.05); let x = q.p0.x, y = q.p0.y, z = q.p0.z, al = 0;
        if (tau > 0) {
          const rise = ease.p3o(Math.min(1, tau / 0.9)), sw = 0.14 * Math.sin(tau * 3.2 + q.r2 * 6.28);
          const ux = x + sw, uy = y + 0.45 * rise + 0.25 * q.r3 * rise, uz = z + 0.1 * Math.cos(tau * 2.7 + q.r3 * 6.28);
          const k = smooth(0.55, 1.35, tau), rx = -1.2 + q.p0.x * 0.7 + Math.max(0, tau - 0.9) * (2.4 + q.r2 * 0.8), rz = 2.25 + 0.35 * Math.sin(rx * 0.35) + (q.r3 - 0.5) * 0.5;
          x = lerp(ux, rx, k); y = lerp(uy, 0.03 + 0.015 * Math.sin(tau * 5 + q.r1 * 9), k); z = lerp(uz, rz, k);
          al = smooth(0, 0.15, tau) * (1 - smooth(2.1, 2.6, tau + q.r4 * 0.2));
        }
        a.position.setXYZ(i, x, y, z); a.alpha.setX(i, al); a.size.setX(i, 0.03 + q.r4 * 0.025);
        const c = ember.clone().lerp(fire, smooth(0.4, 1.6, tau)); a.tint.setXYZ(i, c.r, c.g, c.b);
      });
      a.position.needsUpdate = a.alpha.needsUpdate = a.size.needsUpdate = a.tint.needsUpdate = true;
    }
    post.render(scene, camera, { focus, aperture: ap, maxBlur: 10 });
  }
  render(0);
  return { render };
}
