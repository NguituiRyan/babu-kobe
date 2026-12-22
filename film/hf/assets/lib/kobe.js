/* Babu Kobe film: shared drawing library ("dusk at the baobab").
 * Loaded once by the root index.html (and by thumbnail.html). Every scene calls it at init.
 * Everything here is a pure function of a seed and of timeline time: no clock, no Math.random.
 * The 2.5D world is the storyboard's fallback: the page's own baobab drawing (public/index.html)
 * in parallax layers over a rendered-light sky. When the 3D artist's kit stills land in
 * the assets/3d/kit-w, kit-c and kit-r folders, a scene swaps a drawn layer for the still (Kobe.imgLayer) without other changes.
 */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var C = {
    night: "#1d1130", dusk: "#3a1d47", plum: "#5a2a4e", sil: "#170c14", floor: "#120a1c",
    ember: "#f2a541", fire: "#e8743b", cream: "#f6e7c8", lav: "#b9a7c9", river: "#4f86a6",
  };

  function rng(seed) { // mulberry32
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // smooth 1D value noise, deterministic in (seed, x)
  function hash(i, seed) { var r = rng((i * 374761393 + seed * 668265263) >>> 0); return r(); }
  function noise1(x, seed) {
    var i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    return hash(i, seed) * (1 - u) + hash(i + 1, seed) * u;
  }
  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  // A layer: an absolutely placed div holding an SVG whose user space is frame pixels,
  // drawn with a margin (overscan) so camera moves never show an edge.
  var OV = { x: 420, y: 260 };
  function svgLayer(host, id, z) {
    var d = document.createElement("div");
    d.id = id; d.className = "kw-layer";
    d.style.cssText = "position:absolute;left:" + -OV.x + "px;top:" + -OV.y + "px;width:" + (1920 + 2 * OV.x) +
      "px;height:" + (1080 + 2 * OV.y) + "px;z-index:" + z + ";transform-origin:" + (OV.x + 960) + "px " + (OV.y + 540) + "px;";
    var s = el("svg", { width: 1920 + 2 * OV.x, height: 1080 + 2 * OV.y,
      viewBox: (-OV.x) + " " + (-OV.y) + " " + (1920 + 2 * OV.x) + " " + (1080 + 2 * OV.y) }, d);
    s.style.display = "block";
    host.appendChild(d);
    return { div: d, svg: s, defs: el("defs", {}, s) };
  }
  function radial(defs, id, stops, attrs) {
    var g = el("radialGradient", Object.assign({ id: id }, attrs || {}), defs);
    stops.forEach(function (s) { el("stop", { offset: s[0], "stop-color": s[1], "stop-opacity": s[2] == null ? 1 : s[2] }, g); });
    return "url(#" + id + ")";
  }
  function linear(defs, id, stops, attrs) {
    var g = el("linearGradient", Object.assign({ id: id }, attrs || {}), defs);
    stops.forEach(function (s) { el("stop", { offset: s[0], "stop-color": s[1], "stop-opacity": s[2] == null ? 1 : s[2] }, g); });
    return "url(#" + id + ")";
  }

  // ---- the page's baobab (public/index.html lines 25-49), viewBox 360x300 ----
  var BAOBAB = {
    trunk: "M118 300 C126 256 116 214 132 176 C140 156 150 142 152 122 L208 122 C210 142 222 156 230 176 C246 214 236 256 244 300 Z",
    branches: [
      [13, "M160 130 C150 104 128 88 102 82"], [7, "M116 86 C102 72 84 68 62 72"], [6, "M104 82 C98 64 100 52 108 40"],
      [10, "M168 126 C164 98 160 74 146 52"], [9, "M181 124 L183 38"], [10, "M192 126 C198 98 206 76 224 58"],
      [13, "M200 130 C214 106 236 94 262 90"], [7, "M246 94 C262 80 282 76 302 80"], [6, "M262 90 C270 74 270 60 264 46"],
    ],
    leaves: [[60, 70, 24, 9], [108, 38, 20, 8], [144, 50, 22, 9], [183, 34, 26, 10], [226, 54, 22, 9], [264, 44, 18, 8], [304, 78, 24, 9]],
  };
  // draws the baobab into group g (in baobab units); returns the trunk path for light overlays
  function baobab(g, fill, seed) {
    var r = rng(seed || 7);
    var trunk = el("path", { d: BAOBAB.trunk, fill: fill }, g);
    BAOBAB.branches.forEach(function (b) {
      el("path", { d: b[1], fill: "none", stroke: fill, "stroke-width": b[0], "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
    });
    BAOBAB.leaves.forEach(function (l) {
      el("ellipse", { cx: l[0], cy: l[1], rx: l[2], ry: l[3], fill: fill }, g);
      // small leaf clumps around each cluster, seeded, so the crown reads as foliage, not ovals
      for (var k = 0; k < 9; k++) {
        var a = r() * Math.PI * 2, d = 0.55 + r() * 0.6;
        el("ellipse", { cx: l[0] + Math.cos(a) * l[2] * d, cy: l[1] + Math.sin(a) * l[3] * d * 0.9 - 1.5,
          rx: 3 + r() * 6, ry: 2 + r() * 3.2, fill: fill, transform: "rotate(" + (r() * 50 - 25) + " " + l[0] + " " + l[1] + ")" }, g);
      }
    });
    return trunk;
  }

  // ---- Kobe: an old tortoise in near-silhouette, facing left, origin = middle of the shell's base ----
  function tortoise(parent, defs, opts) {
    opts = opts || {};
    var id = opts.id || "kobe";
    var g = el("g", { id: id }, parent);
    var shellFill = linear(defs, id + "-shellg", [["0", "#3b2a24"], ["0.55", "#24171a"], ["1", "#150b12"]], { x1: "0", y1: "0", x2: "1", y2: "0.3" });
    var emberRim = linear(defs, id + "-emr", [["0", C.ember, 0.95], ["0.35", C.fire, 0.35], ["0.6", C.fire, 0]], { x1: "0", y1: "0.5", x2: "1", y2: "0.5" });
    var lavRim = linear(defs, id + "-lvr", [["0.45", C.lav, 0], ["0.8", C.lav, 0.75], ["1", C.lav, 0.9]], { x1: "0", y1: "0.5", x2: "1", y2: "0.5" });
    // back leg, behind the shell
    el("path", { d: "M44 -6 C46 6 52 10 64 9 C72 8 74 0 70 -8 Z", fill: "#1d1216" }, g);
    // neck + head group (it lifts, turns and withdraws)
    var neck = el("g", { id: id + "-neck" }, g);
    el("path", { d: "M-62 -10 C-80 -10 -96 -20 -108 -34 C-112 -40 -104 -48 -96 -44 C-88 -36 -76 -32 -60 -30 Z", fill: "#2a1b1b" }, neck);
    el("path", { d: "M-62 -10 C-80 -10 -96 -20 -108 -34", fill: "none", stroke: C.ember, "stroke-width": 1.6, "stroke-opacity": 0.75 }, neck);
    var head = el("g", { id: id + "-head" }, neck);
    el("path", { d: "M-100 -44 C-104 -58 -124 -62 -136 -54 C-146 -47 -144 -36 -132 -32 C-120 -29 -104 -32 -100 -44 Z", fill: "#2c1d1c" }, head);
    el("path", { d: "M-136 -54 C-146 -47 -144 -36 -132 -32", fill: "none", stroke: C.ember, "stroke-width": 2, "stroke-opacity": 0.9 }, head);
    el("path", { d: "M-140 -42 C-134 -40 -124 -38 -114 -40", fill: "none", stroke: "#120a10", "stroke-width": 1.4 }, head); // mouth line (never moves)
    el("circle", { cx: -124, cy: -50, r: 3.4, fill: "#0e070b" }, head);
    var lid = el("ellipse", { id: id + "-lid", cx: -124, cy: -51.2, rx: 4.2, ry: 0.01, fill: "#2c1d1c" }, head);
    el("circle", { cx: -125.2, cy: -51.2, r: 1.1, fill: C.cream, "fill-opacity": 0.95 }, head); // catchlight from the fire
    el("path", { d: "M-130 -57 C-124 -60 -116 -58 -110 -54", fill: "none", stroke: "#3d2a26", "stroke-width": 1.2 }, head); // brow wrinkle
    // shell
    var dome = "M-86 -4 C-90 -42 -56 -80 2 -82 C58 -80 92 -44 86 -4 C60 2 -60 2 -86 -4 Z";
    el("path", { d: dome, fill: shellFill }, g);
    var sc = el("g", { fill: "none", stroke: "#4a3a2e", "stroke-width": 1.6, "stroke-opacity": 0.75 }, g);
    ["M-44 -70 C-48 -50 -48 -30 -50 -8", "M2 -82 C0 -60 2 -40 0 -6", "M46 -70 C48 -50 50 -30 50 -8",
      "M-82 -34 C-50 -40 -30 -42 -2 -44 C30 -42 52 -40 84 -34",
      "M-26 -78 C-28 -62 -24 -58 -20 -44", "M26 -78 C26 -62 24 -58 20 -44"].forEach(function (d) { el("path", { d: d }, sc); });
    // growth lines, faint
    var gl = el("g", { fill: "none", stroke: "#5b4a42", "stroke-width": 0.8, "stroke-opacity": 0.35 }, g);
    for (var k = 0; k < 3; k++) el("path", { d: "M" + (-70 + k * 8) + " -" + (14 + k * 7) + " C-40 -" + (24 + k * 8) + " 40 -" + (24 + k * 8) + " " + (70 - k * 8) + " -" + (14 + k * 7) }, gl);
    // marginal rim
    el("path", { d: "M-88 -6 C-60 4 60 4 88 -6 C90 0 86 4 80 6 C40 12 -40 12 -82 6 C-88 4 -90 0 -88 -6 Z", fill: "#1a1013" }, g);
    // rims: ember from the fire (left, low), lavender from the moon (upper right)
    el("path", { d: "M-86 -4 C-90 -42 -56 -80 2 -82", fill: "none", stroke: emberRim, "stroke-width": 3.2, "stroke-linecap": "round" }, g);
    el("path", { d: "M2 -82 C58 -80 92 -44 86 -4", fill: "none", stroke: lavRim, "stroke-width": 2.4, "stroke-linecap": "round" }, g);
    // front leg
    el("path", { d: "M-60 2 C-64 12 -60 16 -48 16 C-38 16 -36 10 -40 0 Z", fill: "#241618" }, g);
    el("path", { d: "M-60 2 C-64 12 -60 16 -48 16", fill: "none", stroke: C.ember, "stroke-width": 1.4, "stroke-opacity": 0.6 }, g);
    return { g: g, neck: neck, head: head, lid: lid };
  }

  // ---- flames: tongues whose shape is a function of t ----
  function fireSet(parent, defs, id, cx, cy, size, seed) {
    var g = el("g", { id: id }, parent);
    var grad = linear(defs, id + "-fl", [["0", C.cream, 1], ["0.35", "#ffd27a", 1], ["0.7", C.ember, 0.95], ["1", C.fire, 0.0]], { x1: "0", y1: "1", x2: "0", y2: "0" });
    var grad2 = linear(defs, id + "-fl2", [["0", C.ember, 0.9], ["0.6", C.fire, 0.75], ["1", "#a3442a", 0]], { x1: "0", y1: "1", x2: "0", y2: "0" });
    var tongues = [];
    var r = rng(seed);
    for (var k = 0; k < 7; k++) {
      var outer = k < 4;
      tongues.push({ p: el("path", { fill: outer ? grad2 : grad, "fill-opacity": outer ? 0.85 : 1 }, g),
        x: (r() - 0.5) * size * (outer ? 0.9 : 0.5), w: size * (outer ? 0.28 + r() * 0.12 : 0.18 + r() * 0.1),
        h: size * (outer ? 0.9 + r() * 0.5 : 0.6 + r() * 0.4), s: Math.floor(r() * 1e6) });
    }
    function draw(t) {
      tongues.forEach(function (o) {
        var n1 = noise1(t * 3.1, o.s), n2 = noise1(t * 4.7 + 9, o.s + 3), n3 = noise1(t * 2.3 + 4, o.s + 7);
        var h = o.h * (0.7 + 0.55 * n1), w = o.w * (0.85 + 0.3 * n3), sway = (n2 - 0.5) * size * 0.35;
        var x0 = cx + o.x, y0 = cy;
        var d = "M" + (x0 - w) + " " + y0 + " C" + (x0 - w * 1.05) + " " + (y0 - h * 0.45) + " " + (x0 + sway * 0.4 - w * 0.3) + " " + (y0 - h * 0.7) +
          " " + (x0 + sway) + " " + (y0 - h) + " C" + (x0 + sway * 0.5 + w * 0.35) + " " + (y0 - h * 0.65) + " " + (x0 + w * 1.05) + " " + (y0 - h * 0.4) +
          " " + (x0 + w) + " " + y0 + " Z";
        o.p.setAttribute("d", d);
      });
    }
    draw(0);
    return { g: g, draw: draw };
  }

  // ---- embers: a canvas of seeded sparks rising from a point ----
  function embers(host, id, z, opts) {
    var cv = document.createElement("canvas");
    cv.id = id; cv.width = 1920; cv.height = 1080;
    cv.style.cssText = "position:absolute;left:0;top:0;width:1920px;height:1080px;z-index:" + z + ";";
    host.appendChild(cv);
    var ctx = cv.getContext("2d");
    var r = rng(opts.seed || 11), P = [];
    for (var i = 0; i < (opts.count || 40); i++) {
      P.push({ life: 1.8 + r() * 2.4, off: r() * 10, dx: (r() - 0.5) * opts.spread, rise: opts.rise * (0.55 + r() * 0.6),
        wob: 10 + r() * 28, wf: 0.6 + r() * 1.4, size: 1.1 + r() * 2.2, hot: r() < 0.35, s: Math.floor(r() * 1e6) });
    }
    function draw(t, src) {
      src = src || opts;
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (var i = 0; i < P.length; i++) {
        var p = P[i], ph = ((t + p.off) % p.life) / p.life;
        var x = src.x + p.dx * (0.3 + ph) + Math.sin((t + p.off) * p.wf * 2.4) * p.wob * ph;
        var y = src.y - p.rise * ph;
        var a = ph < 0.12 ? ph / 0.12 : Math.pow(1 - ph, 1.5);
        a *= opts.alpha == null ? 1 : opts.alpha;
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = p.hot ? C.cream : C.ember;
        ctx.beginPath(); ctx.arc(x, y, p.size * (1 - 0.5 * ph), 0, 6.2832); ctx.fill();
        if (p.size > 2.2) { ctx.globalAlpha = Math.max(0, a * 0.25); ctx.beginPath(); ctx.arc(x, y, p.size * 3, 0, 6.2832); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
    }
    draw(0);
    return { canvas: cv, draw: draw };
  }

  // ---- stars ----
  function stars(g, seed, n, box, opts) {
    var r = rng(seed), list = [];
    for (var i = 0; i < n; i++) {
      var y = box.y + Math.pow(r(), 1.6) * box.h;
      var big = r() < 0.08;
      var c = el("circle", { cx: box.x + r() * box.w, cy: y, r: big ? 1.6 + r() * 1.1 : 0.6 + r() * 0.9,
        fill: r() < 0.25 ? C.lav : C.cream }, g);
      list.push({ c: c, base: 0.25 + r() * 0.7, s: Math.floor(r() * 1e6), big: big });
    }
    function draw(t, amount) {
      amount = amount == null ? 1 : amount;
      list.forEach(function (o) { o.c.setAttribute("fill-opacity", (o.base * (0.75 + 0.25 * noise1(t * 1.3, o.s)) * amount).toFixed(3)); });
    }
    draw(0);
    return { draw: draw };
  }

  /* ---- Kobe's world, kit W framing (28 mm, 0.4 m off the ground) ----
   * Builds layers into host. Returns { layers: {sky, stars, far, tree, ground, fire, kobe, near}, draw(t, state) }.
   * opts.grade: "dusk" | "night".
   */
  function worldW(host, opts) {
    opts = opts || {};
    var P = opts.prefix || "w";
    var night = opts.grade === "night";
    var L = {};
    // sky: rendered light, never a linear gradient: a solid ground plus local radial glows
    var sky = document.createElement("div");
    sky.id = P + "-sky"; sky.className = "kw-layer";
    sky.style.cssText = "position:absolute;left:-420px;top:-260px;width:2760px;height:1600px;z-index:1;transform-origin:1380px 800px;background:" +
      (night
        ? "radial-gradient(ellipse 34% 6% at 44% 64.5%, rgba(232,116,59,.30), rgba(232,116,59,0) 100%), radial-gradient(ellipse 62% 26% at 46% 66%, rgba(58,29,71,.95), rgba(58,29,71,0) 100%), radial-gradient(circle at 72% 27%, rgba(185,167,201,.20), rgba(185,167,201,0) 18%), " + C.night
        : "radial-gradient(ellipse 40% 5.2% at 42% 64.6%, rgba(255,214,140,.55), rgba(242,165,65,.45) 30%, rgba(232,116,59,0) 100%), radial-gradient(ellipse 70% 12% at 44% 65.5%, rgba(232,116,59,.55), rgba(232,116,59,0) 100%), radial-gradient(ellipse 80% 30% at 45% 66%, rgba(90,42,78,.95), rgba(90,42,78,0) 100%), radial-gradient(ellipse 95% 55% at 50% 72%, rgba(58,29,71,1), rgba(58,29,71,0) 100%), radial-gradient(circle at 72% 27%, rgba(185,167,201,.22), rgba(185,167,201,0) 16%), " + C.night);
    host.appendChild(sky); L.sky = { div: sky };
    // stars + moon
    var st = svgLayer(host, P + "-stars", 2); L.stars = st;
    var starSet = stars(el("g", {}, st.svg), opts.seed || 3, night ? 360 : 230, { x: -400, y: -250, w: 2720, h: 900 });
    var moonHalo = radial(st.defs, P + "-mh", [["0", C.cream, 0.32], ["0.35", C.lav, 0.12], ["1", C.lav, 0]]);
    el("circle", { cx: 1560, cy: 190, r: 150, fill: moonHalo }, st.svg);
    el("circle", { cx: 1560, cy: 190, r: 42, fill: C.cream }, st.svg);
    el("circle", { cx: 1572, cy: 182, r: 40, fill: night ? "#e9dcc0" : "#efe0c2", "fill-opacity": 0.55 }, st.svg);
    // far plain, mist and acacias
    var far = svgLayer(host, P + "-far", 3); L.far = far;
    var mist = radial(far.defs, P + "-mist", [["0", C.lav, night ? 0.10 : 0.16], ["1", C.lav, 0]]);
    el("ellipse", { cx: 900, cy: 770, rx: 1500, ry: 60, fill: mist }, far.svg);
    el("path", { d: "M-420 758 C-200 748 40 762 300 752 C560 744 800 760 1100 754 C1400 748 1700 762 2000 752 C2200 748 2300 756 2340 756 L2340 1340 L-420 1340 Z",
      fill: night ? "#1b0e22" : "#22112b" }, far.svg);
    el("path", { d: "M-420 758 C-200 748 40 762 300 752 C560 744 800 760 1100 754 C1400 748 1700 762 2000 752 C2200 748 2300 756 2340 756",
      fill: "none", stroke: night ? C.plum : "#7a3a4a", "stroke-width": 1.4, "stroke-opacity": night ? 0.4 : 0.6 }, far.svg);
    [[250, 752, 1.0], [520, 757, 0.62], [1720, 751, 0.8], [-160, 754, 0.7]].forEach(function (a) {
      var g = el("g", { transform: "translate(" + a[0] + " " + a[1] + ") scale(" + a[2] + ")", fill: "#160b1a" }, far.svg);
      el("path", { d: "M-3 0 L-2 -30 C-8 -36 -14 -40 -20 -42 M2 -30 C8 -36 14 -40 20 -42", stroke: "#160b1a", "stroke-width": 3, fill: "none" }, g);
      el("path", { d: "M-2 -30 L-3 0 L3 0 L2 -30 Z" }, g);
      el("path", { d: "M-62 -44 C-40 -58 40 -60 64 -44 C40 -38 -40 -38 -62 -44 Z" }, g);
    });
    // the baobab: page drawing, x3.4, trunk base centred at (1320, 965)
    var tree = svgLayer(host, P + "-tree", 4); L.tree = tree;
    var tg = el("g", { transform: "translate(705 -55) scale(3.4)" }, tree.svg);
    var trunk = baobab(tg, C.sil, opts.seed || 7);
    // fire light on the bark: the trunk again, filled with a radial from the fire, flickering
    var barkGlow = radial(tree.defs, P + "-bark", [["0", C.ember, 0.85], ["0.35", C.fire, 0.45], ["1", C.fire, 0]], { gradientUnits: "userSpaceOnUse", cx: 88, cy: 296, r: 150 });
    var lit = el("path", { d: BAOBAB.trunk, fill: barkGlow, "fill-opacity": night ? 0.5 : 0.75 }, tg);
    // bark texture lines, faint, seeded
    var br = rng(41), bg = el("g", { fill: "none", stroke: "#2a1720", "stroke-width": 0.6, "stroke-opacity": 0.9 }, tg);
    for (var k = 0; k < 16; k++) { var x = 128 + br() * 104, y = 160 + br() * 130; el("path", { d: "M" + x + " " + y + " C" + (x + 2) + " " + (y + 10) + " " + (x - 1) + " " + (y + 22) + " " + (x + 1) + " " + (y + 34) }, bg); }
    var moonRim = linear(tree.defs, P + "-mrim", [["0.6", C.lav, 0], ["1", C.lav, 0.4]], { x1: "0", y1: "0", x2: "1", y2: "0" });
    el("path", { d: "M208 122 C210 142 222 156 230 176 C246 214 236 256 244 300", fill: "none", stroke: moonRim, "stroke-width": 1.6 }, tg);
    // ground: dry earth, lit around the fire
    var gr = svgLayer(host, P + "-ground", 5); L.ground = gr;
    var gGlow = radial(gr.defs, P + "-gg", [["0", C.ember, 0.55], ["0.25", C.fire, 0.3], ["1", C.fire, 0]], { gradientUnits: "userSpaceOnUse", cx: 1000, cy: 960, r: 620 });
    el("path", { d: "M-420 900 C0 884 500 900 900 914 C1300 926 1700 900 2340 890 L2340 1340 L-420 1340 Z", fill: "#1a0e17" }, gr.svg);
    var groundLit = el("path", { d: "M-420 900 C0 884 500 900 900 914 C1300 926 1700 900 2340 890 L2340 1340 L-420 1340 Z", fill: gGlow }, gr.svg);
    var rr = rng(53);
    for (var k2 = 0; k2 < 26; k2++) { var px = -300 + rr() * 2500, py = 920 + rr() * 240; el("ellipse", { cx: px, cy: py, rx: 6 + rr() * 22, ry: 2 + rr() * 6, fill: "#140a12", "fill-opacity": 0.8 }, gr.svg); }
    // fire: stones, logs, flames, glow
    var fl = svgLayer(host, P + "-fire", 6); L.fire = fl;
    var halo = radial(fl.defs, P + "-halo", [["0", "#ffd27a", 0.55], ["0.2", C.ember, 0.32], ["0.55", C.fire, 0.1], ["1", C.fire, 0]]);
    var glow = el("circle", { cx: 1000, cy: 925, r: 320, fill: halo }, fl.svg);
    var logs = el("g", {}, fl.svg);
    el("path", { d: "M940 958 L1062 936 L1066 946 L944 968 Z", fill: "#2a1612" }, logs);
    el("path", { d: "M950 936 L1056 962 L1050 972 L946 946 Z", fill: "#24120f" }, logs);
    var flames = fireSet(fl.svg, fl.defs, P + "-flames", 1000, 952, 92, opts.seed ? opts.seed + 5 : 19);
    [[930, 966, 22, 12], [1072, 962, 20, 11], [1000, 976, 26, 10], [962, 974, 14, 8], [1040, 975, 16, 8]].forEach(function (s) {
      el("ellipse", { cx: s[0], cy: s[1], rx: s[2], ry: s[3], fill: "#1d1014" }, fl.svg);
      el("path", { d: "M" + (s[0] - s[2] * 0.8) + " " + (s[1] - s[3] * 0.4) + " Q" + s[0] + " " + (s[1] - s[3] * 1.1) + " " + (s[0] + s[2] * 0.8) + " " + (s[1] - s[3] * 0.4),
        fill: "none", stroke: C.ember, "stroke-width": 2, "stroke-opacity": 0.55 }, fl.svg);
    });
    // Kobe, resting beside the fire, facing it
    var kb = svgLayer(host, P + "-kobe", 7); L.kobe = kb;
    var kshadow = radial(kb.defs, P + "-ks", [["0", "#0b0509", 0.85], ["1", "#0b0509", 0]]);
    el("ellipse", { cx: 1215, cy: 970, rx: 120, ry: 14, fill: kshadow }, kb.svg);
    var kwrap = el("g", { transform: "translate(1215 966) scale(1.05)" }, kb.svg);
    var kobe = tortoise(kwrap, kb.defs, { id: P + "-kobe-t" });
    // near grass and stones (darkest, at the frame's bottom corners)
    var nr = svgLayer(host, P + "-near", 8); L.near = nr;
    var ng = el("g", { fill: C.floor }, nr.svg);
    el("path", { d: "M-420 1080 C-200 1036 40 1030 260 1052 C330 1060 380 1080 420 1110 L420 1340 L-420 1340 Z" }, ng);
    el("path", { d: "M1560 1100 C1700 1046 1900 1032 2100 1040 C2240 1046 2300 1060 2340 1070 L2340 1340 L1560 1340 Z" }, ng);
    var gs = rng(67);
    [[-80, 1050, 260], [1720, 1052, 380]].forEach(function (c) {
      for (var b = 0; b < 22; b++) {
        var x0 = c[0] + gs() * c[2], h = 30 + gs() * 70, lean = (gs() - 0.5) * 40;
        el("path", { d: "M" + x0 + " " + (c[1] + 10) + " Q" + (x0 + lean * 0.3) + " " + (c[1] - h * 0.5) + " " + (x0 + lean) + " " + (c[1] - h) + " Q" + (x0 + lean * 0.3 + 3) + " " + (c[1] - h * 0.5) + " " + (x0 + 5) + " " + (c[1] + 10) + " Z" }, ng);
      }
    });
    // embers rise from the fire (screen space, drawn above the fire layer, moved with it)
    var emb = embers(fl.div, P + "-embers", 9, { x: 1000 + OV.x, y: 900 + OV.y, spread: 140, rise: 520, count: 46, seed: (opts.seed || 3) + 101 });
    emb.canvas.width = 2760; emb.canvas.height = 1600; emb.canvas.style.width = "2760px"; emb.canvas.style.height = "1600px";

    function draw(t, s) {
      s = s || {};
      var fs = noise1(t * 2.2, 5), fs2 = noise1(t * 5.3, 9);
      var flick = 0.8 + 0.2 * fs + 0.08 * fs2 + (s.swell || 0);
      flames.draw(t);
      glow.setAttribute("r", (300 + 50 * flick).toFixed(1));
      glow.setAttribute("fill-opacity", Math.min(1, 0.75 * flick).toFixed(3));
      lit.setAttribute("fill-opacity", ((night ? 0.45 : 0.7) * flick).toFixed(3));
      groundLit.setAttribute("fill-opacity", Math.min(1, 0.85 * flick).toFixed(3));
      starSet.draw(t, s.stars == null ? 1 : s.stars);
      emb.draw(t);
      var lift = s.lift || 0, turn = s.turn || 0, withdraw = s.withdraw || 0;
      kobe.neck.setAttribute("transform", "translate(" + (withdraw * 46) + " " + (withdraw * 4) + ") rotate(" + (lift * 20 - withdraw * 6) + " -64 -18)");
      kobe.lid.setAttribute("ry", (s.blink || 0) * 4.2 + 0.01);
    }
    return { layers: L, draw: draw, kobe: kobe };
  }

  /* Multiplane camera. layers: [{div, depth}] where depth 0 = sky (moves least), 1 = near (moves most).
   * cam: {zoom, x, y, ox, oy}: zoom 1 = the kit's framing; x/y = camera pan in px at depth 1; (ox, oy) = the zoom's
   * centre in frame pixels. Each layer scales by 1 + (zoom - 1) * (0.15 + 0.85 * depth) and pans by x * depth. */
  function multiplane(layers, cam) {
    layers.forEach(function (l) {
      var d = l.depth, k = 1 + (cam.zoom - 1) * (0.15 + 0.85 * d);
      var tx = (cam.x || 0) * (0.06 + 0.94 * d), ty = (cam.y || 0) * (0.06 + 0.94 * d);
      // layer divs are placed at -OV; the zoom centre in layer pixels is (ox + OV.x, oy + OV.y)
      var ox = (cam.ox == null ? 960 : cam.ox), oy = (cam.oy == null ? 540 : cam.oy);
      l.div.style.transformOrigin = (ox + OV.x) + "px " + (oy + OV.y) + "px";
      l.div.style.transform = "translate(" + tx.toFixed(2) + "px," + ty.toFixed(2) + "px) scale(" + k.toFixed(5) + ")";
    });
  }

  // A drawn layer can be replaced by a kit still: <img> covering the same overscanned box.
  function imgLayer(host, id, src, z) {
    var im = document.createElement("img");
    im.id = id; im.src = src; im.className = "kw-layer";
    im.style.cssText = "position:absolute;left:0;top:0;width:1920px;height:1080px;object-fit:cover;z-index:" + z + ";";
    host.appendChild(im);
    return { div: im };
  }

  // eased segment: value of a move from a to b that starts at t0 and lasts dur, at time t
  var easeCache = {};
  function seg(t, t0, dur, a, b, ease) {
    var u = dur <= 0 ? (t >= t0 ? 1 : 0) : Math.min(1, Math.max(0, (t - t0) / dur));
    var f = easeCache[ease || "none"] || (easeCache[ease || "none"] = gsap.parseEase(ease || "none"));
    return a + (b - a) * f(u);
  }
  // One driver tween per scene: everything drawn by script is a pure function of the scene's time t.
  // (HyperFrames fires a tween's onUpdate on every seek; add the driver after the scene's other tweens.)
  function drive(tl, dur, fn) {
    var clock = { t: 0 };
    tl.fromTo(clock, { t: 0 }, { t: dur, duration: dur, ease: "none", onUpdate: function () { fn(clock.t); } }, 0);
    fn(0);
    return clock;
  }

  /* ---- the caller's room (kit R stand-in, 35 mm on the table) ----
   * Screen rect S = (560, 300, 576, 324): exactly 16:9. Returns {layers, screen (div at S), draw(t, s)}.
   * s: {lamp: flicker amount, ring: 0..1 screen-light pulse, phone: 0..1 phone glow}. */
  var SCREEN = { x: 560, y: 300, w: 576, h: 324 };
  function roomR(host, opts) {
    opts = opts || {};
    var P = opts.prefix || "r", L = {};
    var wall = svgLayer(host, P + "-wall", 1); L.wall = wall;
    el("rect", { x: -420, y: -260, width: 2760, height: 1600, fill: "#2a1636" }, wall.svg);
    var lampWash = radial(wall.defs, P + "-lw", [["0", C.ember, 0.42], ["0.35", C.fire, 0.18], ["1", C.fire, 0]], { gradientUnits: "userSpaceOnUse", cx: 250, cy: 560, r: 900 });
    var wallLamp = el("rect", { x: -420, y: -260, width: 2760, height: 1600, fill: lampWash }, wall.svg);
    var scrWash = radial(wall.defs, P + "-sw", [["0", C.cream, 0.16], ["1", C.cream, 0]], { gradientUnits: "userSpaceOnUse", cx: 848, cy: 470, r: 520 });
    var wallScr = el("rect", { x: -420, y: -260, width: 2760, height: 1600, fill: scrWash }, wall.svg);
    // window with the dusk sky and the baobab far off on the horizon
    var win = el("g", {}, wall.svg);
    el("rect", { x: 1290, y: 70, width: 420, height: 470, fill: "#1a0e1c" }, win);
    el("rect", { x: 1306, y: 86, width: 388, height: 438, fill: C.night }, win);
    var hz = radial(wall.defs, P + "-hz", [["0", "#ffd27a", 0.6], ["0.3", C.ember, 0.5], ["1", C.fire, 0]], { gradientUnits: "userSpaceOnUse", cx: 1500, cy: 448, r: 260, gradientTransform: "translate(1500 448) scale(1 0.18) translate(-1500 -448)" });
    var dk = radial(wall.defs, P + "-dk", [["0", C.dusk, 1], ["1", C.dusk, 0]], { gradientUnits: "userSpaceOnUse", cx: 1500, cy: 470, r: 330 });
    el("rect", { x: 1306, y: 86, width: 388, height: 438, fill: dk }, win);
    el("rect", { x: 1306, y: 86, width: 388, height: 438, fill: hz }, win);
    el("path", { d: "M1306 452 C1400 446 1600 450 1694 448 L1694 524 L1306 524 Z", fill: "#1e0f22" }, win);
    var fb = el("g", { transform: "translate(1452 405) scale(0.2)" }, win);
    baobab(fb, "#120810", 11);
    stars(el("g", {}, win), 77, 26, { x: 1310, y: 92, w: 380, h: 260 }).draw(0, 0.9);
    el("circle", { cx: 1620, cy: 150, r: 11, fill: C.cream, "fill-opacity": 0.9 }, win);
    el("rect", { x: 1494, y: 86, width: 12, height: 438, fill: "#1a0e1c" }, win);
    el("rect", { x: 1306, y: 300, width: 388, height: 12, fill: "#1a0e1c" }, win);
    el("rect", { x: 1276, y: 534, width: 448, height: 18, fill: "#241319" }, win);
    // table, laptop, phone, chai
    var tb = svgLayer(host, P + "-table", 2); L.table = tb;
    var wood = el("path", { d: "M-420 640 L2340 640 L2340 1340 L-420 1340 Z", fill: "#2b1913" }, tb.svg);
    var tLamp = radial(tb.defs, P + "-tl", [["0", C.ember, 0.55], ["0.4", C.fire, 0.2], ["1", C.fire, 0]], { gradientUnits: "userSpaceOnUse", cx: 250, cy: 720, r: 1000, gradientTransform: "translate(250 720) scale(1 0.55) translate(-250 -720)" });
    var tableLamp = el("path", { d: "M-420 640 L2340 640 L2340 1340 L-420 1340 Z", fill: tLamp }, tb.svg);
    var tScr = radial(tb.defs, P + "-ts", [["0", C.cream, 0.22], ["1", C.cream, 0]], { gradientUnits: "userSpaceOnUse", cx: 848, cy: 700, r: 560, gradientTransform: "translate(848 700) scale(1 0.4) translate(-848 -700)" });
    var tableScr = el("path", { d: "M-420 640 L2340 640 L2340 1340 L-420 1340 Z", fill: tScr }, tb.svg);
    var gr = rng(5), gg = el("g", { fill: "none", stroke: "#1c0f0c", "stroke-width": 1.4, "stroke-opacity": 0.7 }, tb.svg);
    for (var k = 0; k < 14; k++) { var y = 660 + k * 28 + gr() * 10; el("path", { d: "M-420 " + y + " C200 " + (y + gr() * 8) + " 900 " + (y - 6 + gr() * 12) + " 2340 " + (y + 4) }, gg); }
    el("rect", { x: -420, y: 636, width: 2760, height: 6, fill: "#3d2419" }, tb.svg);
    // laptop: lid (face-on), screen, deck
    el("ellipse", { cx: 848, cy: 706, rx: 400, ry: 22, fill: "#0c0609", "fill-opacity": 0.75 }, tb.svg);
    el("path", { d: "M526 640 L1170 640 L1226 700 L470 700 Z", fill: "#211620" }, tb.svg);
    el("path", { d: "M556 650 L1140 650 L1170 680 L526 680 Z", fill: "#170f16" }, tb.svg);
    var keys = el("g", { fill: "#2a1e28", "fill-opacity": 0.9 }, tb.svg);
    for (var row = 0; row < 3; row++) for (var c = 0; c < 15; c++) {
      var y0 = 653 + row * 9, xl = 560 - row * 9 + c * ((578 + row * 18) / 15);
      el("rect", { x: xl, y: y0, width: (578 + row * 18) / 15 - 4, height: 6, rx: 1 }, keys);
    }
    el("path", { d: "M470 700 L1226 700 L1220 708 L476 708 Z", fill: "#120a10" }, tb.svg);
    el("rect", { x: 544, y: 284, width: 608, height: 358, rx: 14, fill: "#140b12" }, tb.svg);
    el("rect", { x: 544, y: 284, width: 608, height: 358, rx: 14, fill: "none", stroke: C.lav, "stroke-opacity": 0.22, "stroke-width": 1.5 }, tb.svg);
    el("circle", { cx: 848, cy: 292, r: 2.2, fill: "#2a2030" }, tb.svg);
    // phone lying face-up: its screen only ever glows (no content)
    var ph = el("g", { transform: "translate(1268 760) rotate(-9)" }, tb.svg);
    el("rect", { x: -96, y: -32, width: 192, height: 64, rx: 14, fill: "#0f080d" }, ph);
    el("rect", { x: -88, y: -26, width: 176, height: 52, rx: 9, fill: "#1a1220" }, ph);
    var phGlow = radial(tb.defs, P + "-pg", [["0", C.cream, 0.85], ["0.25", C.ember, 0.45], ["1", C.fire, 0]]);
    var phoneScreen = el("rect", { x: -88, y: -26, width: 176, height: 52, rx: 9, fill: "#f6e7c8", "fill-opacity": 0 }, ph);
    var phoneHalo = el("ellipse", { cx: 0, cy: 0, rx: 260, ry: 120, fill: phGlow, "fill-opacity": 0 }, ph);
    // chai
    var cup = el("g", { transform: "translate(1492 702)" }, tb.svg);
    el("ellipse", { cx: 0, cy: 34, rx: 46, ry: 10, fill: "#0c0609", "fill-opacity": 0.7 }, cup);
    el("path", { d: "M-34 -26 L-28 28 C-20 36 20 36 28 28 L34 -26 Z", fill: "#3b2a2e" }, cup);
    el("path", { d: "M-34 -26 L-28 28 C-24 32 -16 34 -10 35", fill: "none", stroke: C.ember, "stroke-opacity": 0.5, "stroke-width": 2 }, cup);
    el("ellipse", { cx: 0, cy: -26, rx: 34, ry: 8, fill: "#5b3a26" }, cup);
    el("path", { d: "M34 -14 C54 -12 54 14 30 14", fill: "none", stroke: "#3b2a2e", "stroke-width": 6 }, cup);
    // the screen: a div at S on the table layer, filled by the scene
    var screen = document.createElement("div");
    screen.id = P + "-screen";
    screen.style.cssText = "position:absolute;left:" + (SCREEN.x + OV.x) + "px;top:" + (SCREEN.y + OV.y) + "px;width:" + SCREEN.w + "px;height:" + SCREEN.h + "px;overflow:hidden;background:#120a1c;";
    tb.div.appendChild(screen);
    var glass = document.createElement("div");
    glass.style.cssText = "position:absolute;inset:0;z-index:5;pointer-events:none;mix-blend-mode:screen;background:radial-gradient(ellipse 60% 40% at 12% 30%, rgba(242,165,65,.10), rgba(242,165,65,0) 70%), radial-gradient(ellipse 40% 60% at 92% 10%, rgba(185,167,201,.10), rgba(185,167,201,0) 70%);";
    screen.appendChild(glass);
    // the lamp (nearest, frame left): the key light
    var lp = svgLayer(host, P + "-lamp", 3); L.lamp = lp;
    var lampHalo = radial(lp.defs, P + "-lh", [["0", "#ffe2a8", 0.6], ["0.2", C.ember, 0.3], ["1", C.fire, 0]]);
    var halo = el("circle", { cx: 250, cy: 575, r: 260, fill: lampHalo }, lp.svg);
    el("ellipse", { cx: 250, cy: 742, rx: 96, ry: 16, fill: "#0c0609", "fill-opacity": 0.8 }, lp.svg);
    el("path", { d: "M170 738 C170 700 200 676 250 676 C300 676 330 700 330 738 Z", fill: "#3a2616" }, lp.svg);
    el("path", { d: "M170 738 C170 700 200 676 250 676", fill: "none", stroke: C.ember, "stroke-width": 3, "stroke-opacity": 0.8 }, lp.svg);
    el("rect", { x: 222, y: 650, width: 56, height: 28, rx: 6, fill: "#2a1a10" }, lp.svg);
    var chim = radial(lp.defs, P + "-ch", [["0", "#ffe2a8", 0.55], ["0.5", C.ember, 0.22], ["1", C.fire, 0.08]]);
    el("path", { d: "M232 652 C204 630 200 560 226 528 L232 498 L268 498 L274 528 C300 560 296 630 268 652 Z", fill: chim, stroke: C.cream, "stroke-opacity": 0.35, "stroke-width": 1.5 }, lp.svg);
    var lampFlame = fireSet(lp.svg, lp.defs, P + "-lf", 250, 612, 30, 23);
    function draw(t, s) {
      s = s || {};
      var fl = 0.85 + 0.15 * noise1(t * 3.3, 31) + 0.06 * noise1(t * 7.1, 37);
      lampFlame.draw(t);
      halo.setAttribute("fill-opacity", (0.9 * fl).toFixed(3));
      wallLamp.setAttribute("fill-opacity", fl.toFixed(3));
      tableLamp.setAttribute("fill-opacity", fl.toFixed(3));
      var ring = s.ring || 0;
      wallScr.setAttribute("fill-opacity", Math.min(1, 1 + ring * 1.5).toFixed(3));
      tableScr.setAttribute("fill-opacity", Math.min(1, 1 + ring * 1.5).toFixed(3));
      phoneScreen.setAttribute("fill-opacity", ((s.phone || 0) * 0.7).toFixed(3));
      phoneHalo.setAttribute("fill-opacity", ((s.phone || 0) * 0.9).toFixed(3));
    }
    draw(0, {});
    return { layers: L, screen: screen, draw: draw };
  }
  /* ---- Kobe close (kit C stand-in): 85 mm, f/2 on his eye; the fire and the baobab out of focus behind ----
   * Returns {layers: {bg, bokeh, kobe}, draw(t, s)} with s = {blink 0..1, turn 0..1}. Eye at about (674, 600). */
  function kobeClose(host, opts) {
    opts = opts || {};
    var P = opts.prefix || "kc", L = {};
    var bg = document.createElement("div");
    bg.id = P + "-bg"; bg.className = "kw-layer";
    bg.style.cssText = "position:absolute;left:-420px;top:-260px;width:2760px;height:1600px;z-index:1;transform-origin:1380px 800px;background:" +
      "radial-gradient(ellipse 16% 34% at 66% 40%, rgba(23,12,20,.95), rgba(23,12,20,0) 100%)," +           // the baobab's trunk, out of focus
      "radial-gradient(ellipse 30% 22% at 24% 70%, rgba(242,165,65,.42), rgba(232,116,59,.16) 45%, rgba(232,116,59,0) 100%)," + // fire glow, left
      "radial-gradient(ellipse 60% 26% at 40% 74%, rgba(90,42,78,.9), rgba(90,42,78,0) 100%)," +
      "radial-gradient(circle at 86% 14%, rgba(185,167,201,.16), rgba(185,167,201,0) 22%)," +              // moonlight, upper right
      "#1d1130;";
    host.appendChild(bg); L.bg = { div: bg };
    // bokeh from the fire and its embers (the only bokeh in the film: embers, stars, far lights)
    var bk = svgLayer(host, P + "-bokeh", 2); L.bokeh = bk;
    var r = rng(opts.seed || 5), balls = [];
    var bgrad = radial(bk.defs, P + "-bb", [["0", C.ember, 0.55], ["0.7", C.ember, 0.35], ["0.86", "#ffd27a", 0.5], ["1", C.ember, 0]]);
    var cgrad = radial(bk.defs, P + "-bc", [["0", C.cream, 0.35], ["0.75", C.cream, 0.22], ["0.9", C.cream, 0.32], ["1", C.cream, 0]]);
    for (var i = 0; i < 22; i++) {
      var hot = r() < 0.3;
      balls.push({ c: el("circle", { cx: 120 + r() * 640, cy: 520 + r() * 420, r: 18 + r() * 46, fill: hot ? cgrad : bgrad }, bk.svg), base: 0.35 + r() * 0.6, s: Math.floor(r() * 1e6) });
    }
    var fireBlur = radial(bk.defs, P + "-fb", [["0", "#ffd27a", 0.75], ["0.3", C.ember, 0.45], ["1", C.fire, 0]]);
    var fglow = el("ellipse", { cx: 420, cy: 830, rx: 320, ry: 190, fill: fireBlur }, bk.svg);
    // Kobe, big: the wide drawing x6.4 with close-up detail on top
    var kl = svgLayer(host, P + "-kobe", 3); L.kobe = kl;
    var ground = radial(kl.defs, P + "-gd", [["0", C.ember, 0.35], ["1", C.fire, 0]], { gradientUnits: "userSpaceOnUse", cx: 500, cy: 1000, r: 900 });
    el("path", { d: "M-420 990 C200 975 900 985 2340 970 L2340 1340 L-420 1340 Z", fill: "#160b12" }, kl.svg);
    el("path", { d: "M-420 990 C200 975 900 985 2340 970 L2340 1340 L-420 1340 Z", fill: ground }, kl.svg);
    var wrap = el("g", { transform: "translate(1480 985) scale(6.4)" }, kl.svg);
    var k = tortoise(wrap, kl.defs, { id: P + "-t" });
    // close-up detail: neck wrinkles, head scales, scute growth rings, a warm sheen from the fire
    var nw = el("g", { fill: "none", stroke: "#120a10", "stroke-width": 0.45, "stroke-opacity": 0.85 }, k.neck);
    for (var w = 0; w < 7; w++) el("path", { d: "M" + (-70 - w * 5) + " " + (-12 - w * 3.2) + " C" + (-72 - w * 5) + " " + (-20 - w * 3) + " " + (-68 - w * 5) + " " + (-26 - w * 2.6) + " " + (-64 - w * 5) + " " + (-30 - w * 2) }, nw);
    var hs = el("g", { fill: "#3a2826", "fill-opacity": 0.8 }, k.head);
    [[-132, -50, 3.2], [-128, -56, 2.6], [-118, -57, 3], [-110, -50, 2.8], [-138, -44, 2.4], [-112, -42, 2.6], [-104, -46, 2.2]].forEach(function (p) {
      el("path", { d: "M" + (p[0] - p[2]) + " " + p[1] + " l" + p[2] + " -" + p[2] * 0.8 + " l" + p[2] + " " + p[2] * 0.8 + " l-" + p[2] + " " + p[2] * 0.8 + " Z" }, hs);
    });
    el("circle", { cx: -123.2, cy: -51.6, r: 0.55, fill: "#ffffff", "fill-opacity": 0.9 }, k.head);
    var rings = el("g", { fill: "none", stroke: "#5b4a42", "stroke-width": 0.35, "stroke-opacity": 0.5 }, k.g);
    [[-24, -58, 16, 12], [22, -60, 16, 12], [-60, -40, 14, 10], [60, -40, 14, 10], [0, -70, 12, 7]].forEach(function (s) {
      for (var q = 1; q <= 3; q++) el("ellipse", { cx: s[0], cy: s[1], rx: s[2] * q / 3, ry: s[3] * q / 3 }, rings);
    });
    var sheen = radial(kl.defs, P + "-sh", [["0", C.ember, 0.35], ["1", C.ember, 0]], { gradientUnits: "userSpaceOnUse", cx: -90, cy: -30, r: 90 });
    el("path", { d: "M-86 -4 C-90 -42 -56 -80 2 -82 C58 -80 92 -44 86 -4 C60 2 -60 2 -86 -4 Z", fill: sheen }, k.g);
    function draw(t, s) {
      s = s || {};
      var fl = 0.8 + 0.2 * noise1(t * 2.4, 13) + 0.08 * noise1(t * 6.1, 17);
      fglow.setAttribute("fill-opacity", Math.min(1, fl).toFixed(3));
      balls.forEach(function (b) { b.c.setAttribute("fill-opacity", (b.base * (0.6 + 0.4 * noise1(t * 1.7, b.s)) * fl).toFixed(3)); });
      k.lid.setAttribute("ry", ((s.blink || 0) * 4.2 + 0.01).toFixed(3));
      var turn = s.turn || 0;
      k.neck.setAttribute("transform", "rotate(" + (4 * turn) + " -64 -18)");
      k.head.setAttribute("transform", "translate(" + (-104 * (1 - (1 - 0.22 * turn))) + " " + (-3 * turn) + ") scale(" + (1 - 0.22 * turn) + " 1)");
    }
    draw(0, {});
    return { layers: L, draw: draw };
  }

  /* camera that keeps a focus point F (frame px) landing at P; layer depth d scales by 1 + (k - 1) * d. */
  function focusCam(layers, cam) {
    layers.forEach(function (l) {
      var kd = 1 + (cam.k - 1) * l.depth;
      var tx = cam.px - kd * cam.fx + (cam.x || 0) * l.depth, ty = cam.py - kd * cam.fy + (cam.y || 0) * l.depth;
      l.div.style.transformOrigin = OV.x + "px " + OV.y + "px";
      l.div.style.transform = "translate(" + tx.toFixed(2) + "px," + ty.toFixed(2) + "px) scale(" + kd.toFixed(5) + ")";
    });
  }

  function tc(s) { var m = Math.floor(s / 60), r = s - m * 60; return m + ":" + (r < 10 ? "0" : "") + r.toFixed(1); }
  /* A footage-slot placeholder card. All text is written in the scene's HTML; this only moves it.
   * o: {root, slotIn, slotOut, filmIn, dur, detailsAt}. The ruler spans the whole slot; its fill is the film's playhead.
   * Beats (li[data-t], film seconds) light up in turn. Details (.c-beats, .c-must, .c-ruler...) appear at detailsAt
   * (0.3 s for a card entered by a zoom through a laptop screen, whose first frame must equal the screen's mini card). */
  function card(tl, o) {
    var root = o.root, span = o.slotOut - o.slotIn;
    var fill = root.querySelector(".c-fill"), here = root.querySelector(".c-here");
    root.querySelectorAll(".c-tick").forEach(function (k) { k.style.left = (100 * (parseFloat(k.dataset.t) - o.slotIn) / span).toFixed(3) + "%"; });
    var beats = Array.prototype.slice.call(root.querySelectorAll(".c-beats li"));
    var details = root.querySelectorAll(".c-beats, .c-must, .c-ruler, .c-len, .c-here");
    if (o.detailsAt > 0) {
      tl.fromTo(details, { opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.35, ease: "power3.out", stagger: 0.05 }, o.detailsAt);
    }
    drive(tl, o.dur, function (t) {
      var f = Math.min(o.slotOut, o.filmIn + t);
      fill.style.transform = "scaleX(" + Math.max(0, Math.min(1, (f - o.slotIn) / span)).toFixed(4) + ")";
      if (here) here.textContent = "FILM " + tc(f);
      var cur = -1;
      beats.forEach(function (b, i) { if (f + 1e-6 >= parseFloat(b.dataset.t)) cur = i; });
      beats.forEach(function (b, i) {
        var on = i === cur, k = on ? seg(f, parseFloat(b.dataset.t), 0.35, 0, 1, "power2.out") : 0;
        b.style.opacity = (0.42 + 0.58 * k).toFixed(3);
        b.style.color = on ? "#f6e7c8" : "";
      });
    });
  }

  window.Kobe = { kobeClose: kobeClose, roomR: roomR, focusCam: focusCam, SCREEN: SCREEN, card: card, tc: tc, seg: seg, drive: drive, C: C, rng: rng, noise1: noise1, el: el, svgLayer: svgLayer, radial: radial, linear: linear,
    baobab: baobab, BAOBAB: BAOBAB, tortoise: tortoise, fireSet: fireSet, embers: embers, stars: stars,
    worldW: worldW, multiplane: multiplane, imgLayer: imgLayer, OV: OV };
})();
