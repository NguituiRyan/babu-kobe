// Babu Kobe film, three.js scenes S3 (story river) and S4 (Kobe's shell): shared helpers.
// Deterministic: seeded PRNG and noise only, no clock, no Math.random; everything is drawn from the timeline time.
// three.js r187 vendored in ./vendor (MIT, LICENSE beside it). No addons: depth of field is our own pass below.
import * as THREE from "./vendor/three.module.js";
export { THREE };

export const W = 1920, H = 1080;
export const PAL = {
  night: "#1d1130", dusk: "#3a1d47", plum: "#5a2a4e", sil: "#170c14", floor: "#120a1c", ember: "#f2a541",
  fire: "#e8743b", cream: "#f6e7c8", lav: "#b9a7c9", river: "#4f86a6", stone: "#b9a58a", told: "#c98a3a", sand: "#cdb894",
};

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0; let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function h2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x, y, seed = 1) { // smooth value noise in [0, 1]
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = h2(ix, iy, seed), b = h2(ix + 1, iy, seed), c = h2(ix, iy + 1, seed), d = h2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, seed = 1, oct = 4) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += amp * vnoise(x * f, y * f, seed + i * 17); f *= 2.03; amp *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = {
  linear: (t) => t,
  p2io: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  p3o: (t) => 1 - Math.pow(1 - t, 3),
  p3i: (t) => t * t * t,
  sio: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
};
/** Progress of a segment from start s over duration d at time t, eased. */
export const seg = (t, s, d, fn = ease.p2io) => fn(clamp01((t - s) / d));

export const col = (hex) => new THREE.Color(hex);

export async function loadJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("3D: could not load " + url);
  return r.json();
}
export async function fontsReady() {
  if (!document.fonts) return;
  try {
    await Promise.all(["700 64px 'EB Garamond'", "italic 400 64px 'EB Garamond'", "600 40px 'Nunito'", "700 40px 'Nunito'"].map((f) => document.fonts.load(f)));
    await document.fonts.ready;
  } catch (e) { /* the system fallback fonts are used */ }
}
export const SERIF = "'EB Garamond', Georgia, 'Times New Roman', serif";
export const SANS = "'Nunito', 'Segoe UI', Arial, sans-serif";

/** Text drawn into a canvas: {canvas, tex, w, h}. opts: size, weight, style, family, color, pad, glow, align. */
export function textCanvas(text, o = {}) {
  const size = o.size || 64, pad = o.pad ?? Math.round(size * 0.35);
  const font = `${o.style || ""} ${o.weight || 700} ${size}px ${o.family || SERIF}`.trim();
  const c = document.createElement("canvas"), g = c.getContext("2d");
  g.font = font; const w = Math.ceil(g.measureText(text).width + pad * 2), h = Math.ceil(size * 1.35 + pad * 2);
  c.width = w; c.height = h; g.font = font; g.textBaseline = "middle"; g.textAlign = "left";
  if (o.glow) { g.shadowColor = o.glow; g.shadowBlur = size * 0.35; }
  g.fillStyle = o.color || PAL.cream; g.fillText(text, pad, h / 2 + size * 0.04);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return { canvas: c, tex, w, h };
}

/** A label that keeps a fixed size on screen (px tall), anchored at its left-centre or centre. */
export function screenLabel(text, px, camera, o = {}) {
  const tc = textCanvas(text, o);
  const m = new THREE.SpriteMaterial({ map: tc.tex, transparent: true, depthTest: o.depthTest ?? false, depthWrite: false, sizeAttenuation: false, toneMapped: false, opacity: o.opacity ?? 1 });
  const s = new THREE.Sprite(m); s.renderOrder = 10;
  const k = (px / H) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * (tc.h / ((o.size || 64) * 1.35));
  s.scale.set(k * tc.w / tc.h, k, 1);
  if (o.anchor === "left") s.center.set(o.pad === 0 ? 0 : 0.0, 0.5);
  return s;
}

export function makeRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  r.setPixelRatio(1); r.setSize(W, H, false);
  r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.0; r.outputColorSpace = THREE.SRGBColorSpace;
  r.setClearColor(PAL.night, 1);
  return r;
}

/** Scene -> HDR target with depth -> our depth of field (gather, golden-angle taps) -> AgX + sRGB on screen; then a HUD. */
export class Post {
  constructor(renderer) {
    this.r = renderer;
    const gl2 = renderer.capabilities.isWebGL2, half = gl2 && renderer.extensions.has("EXT_color_buffer_float");
    this.rt = new THREE.WebGLRenderTarget(W, H, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: gl2 ? 4 : 0 });
    this.rt.depthTexture = new THREE.DepthTexture(W, H);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, focus: { value: 10 }, aperture: { value: 0 },
        maxBlur: { value: 14 }, near: { value: 0.1 }, far: { value: 200 }, res: { value: new THREE.Vector2(W, H) }, lift: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        uniform sampler2D tColor, tDepth; uniform float focus, aperture, maxBlur, near, far, lift; uniform vec2 res; varying vec2 vUv;
        float dist(vec2 uv){ float z = texture2D(tDepth, uv).x * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
        float coc(vec2 uv){ return clamp(abs(1.0 / focus - 1.0 / dist(uv)) * aperture, 0.0, maxBlur); }
        void main(){
          float c0 = coc(vUv); vec3 acc = texture2D(tColor, vUv).rgb; float wsum = 1.0;
          if (c0 > 0.6) {
            for (int i = 1; i < 40; i++) {
              float fi = float(i); float r = sqrt(fi / 40.0) * c0; float a = fi * 2.39996323;
              vec2 uv = vUv + vec2(cos(a), sin(a)) * r / res;
              float ct = coc(uv); float w = smoothstep(r - 1.5, r, max(ct, c0 * 0.5));
              acc += texture2D(tColor, uv).rgb * w; wsum += w;
            }
          }
          gl_FragColor = vec4(acc / wsum + lift * vec3(0.004, 0.0016, 0.0085), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.quad.frustumCulled = false;
    this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.hud = new THREE.Scene(); this.hc = new THREE.OrthographicCamera(0, W, H, 0, -10, 10);
  }
  /** Fixed text on the frame (x, y from the top left, px). */
  hudText(text, x, y, o = {}) {
    const tc = textCanvas(text, o);
    const m = new THREE.MeshBasicMaterial({ map: tc.tex, transparent: true, depthTest: false, toneMapped: false, opacity: o.opacity ?? 1 });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(tc.w, tc.h), m);
    q.position.set(o.align === "right" ? x - tc.w / 2 : x + tc.w / 2, H - y - tc.h / 2, 0); this.hud.add(q); return q;
  }
  render(scene, camera, dof = {}) {
    const u = this.mat.uniforms;
    u.focus.value = dof.focus ?? 10; u.aperture.value = dof.aperture ?? 0; u.maxBlur.value = dof.maxBlur ?? 14;
    u.near.value = camera.near; u.far.value = camera.far; u.lift.value = dof.lift ?? 1;
    this.r.setRenderTarget(this.rt); this.r.render(scene, camera);
    this.r.setRenderTarget(null); this.r.render(this.qs, this.qc);
    if (this.hud.children.length) { this.r.autoClear = false; this.r.render(this.hud, this.hc); this.r.autoClear = true; }
  }
}

/** Aperture for the pass: blur in px for an object at distance d when focused at f is |1/f - 1/d| * aperture.
 *  For a lens of focal length L mm at f-number N on a 36 mm wide frame, 1920 px wide: aperture = L^2 / (N * 36) * 1920 / 1000. */
export const apertureFor = (L, N) => ((L * L) / (N * 36)) * (W / 1000);

/** Seeded points inside the opaque pixels of a canvas: [[u, v], ...] in 0..1 (v up). Deterministic for a given canvas. */
export function samplePixels(canvas, n, seed, alphaMin = 100) {
  const g = canvas.getContext("2d"), d = g.getImageData(0, 0, canvas.width, canvas.height).data, r = rng(seed), out = [];
  let tries = 0;
  while (out.length < n && tries < n * 400) {
    tries++; const x = Math.floor(r() * canvas.width), y = Math.floor(r() * canvas.height);
    if (d[(y * canvas.width + x) * 4 + 3] >= alphaMin) out.push([x / canvas.width, 1 - y / canvas.height]);
  }
  return out;
}

/** Round soft dot texture for particles. */
export function dotTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.4, "rgba(255,255,255,0.8)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t;
}

/** Shader material for particles with per-point colour, size and alpha (all set from JS each frame). */
export function pointsMaterial(map, additive = true, fovDeg = 50) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, scale: { value: H / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)) } },   // world size -> px
    vertexShader: `attribute float size; attribute float alpha; attribute vec3 tint; varying float vA; varying vec3 vC; uniform float scale;
      void main(){ vA = alpha; vC = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; varying float vA; varying vec3 vC;
      void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC, t.a * vA); if (gl_FragColor.a < 0.003) discard; }`,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
