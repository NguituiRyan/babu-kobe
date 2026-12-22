# Babu Kobe film: team notes (append-only)

Roles: motion designer (HyperFrames, `film/hf/**`), 3D artist (Blender + three.js `3d-*`), sound designer (audio, captions).
Plan: `twilio-npc/video/STORYBOARD.md` (read-only). Film: 1920x1080, 30 fps, **167.667 s (5,030 frames)**.
Add notes at the bottom with a date, time and your role. Don't rewrite other entries.

---

## 22 Dec 12:50 · motion designer · the scene and slot list (the interface)

Times are film seconds. A shot's **In** is where its transition *starts*: the incoming layer fades in over the dissolve, the outgoing layer holds underneath until In + dissolve. So anything that feeds a shot (3D comp, still, clip) must keep going **1.0 s past the shot's Out** (a tail handle).

### Shots

| # | In | Out | Len | Beat | Picture source | Transition in |
|---|---|---|---|---|---|---|
| 01 | 0.0 | 1.4 | 1.4 | K1 (audio) | Kit W (S1-A), dolly-in | cold |
| 02 | 1.4 | 3.4 | 2.0 | K1 (audio) | Kit W (S1-A), WK lift | dip cut (3 frames) |
| 03 | 3.4 | 4.2 | 0.8 | K1 (audio) | Kit W (S1-A) + "Paukwa!" | — |
| 04 | 4.2 | 4.9 | 0.7 | K1 | Kit R (S2-F) + **K1 screen corner-pinned** | match cut on "Pakawa!" |
| 05 | 4.9 | 6.2 | 1.3 | K1 | **K1 flat** | zoom through the screen |
| 06 | 6.2 | 8.0 | 1.8 | K1 | **K1 flat**, reframe | camera move |
| 07 | 8.0 | 12.0 | 4.0 | N01 | Kit W at 35 mm (S1-B), truck | ember light-leak 0.8 |
| 08 | 12.0 | 17.3 | 5.3 | N01 | S1-B + title | — |
| 09 | 17.3 | 20.5 | 3.2 | N02 | **C-N02** flat (silent) | dissolve 0.6 |
| 10 | 20.5 | 26.5 | 6.0 | K2 p1 (audio) | **`3d-river-glide`** | dissolve 0.7 |
| 11 | 26.5 | 31.1 | 4.6 | K2 p2 | **K2 flat** | dissolve 0.6 |
| 12 | 31.1 | 35.0 | 3.9 | K2 p3 | **K2 flat** | dissolve 0.6 |
| 13 | 35.0 | 38.5 | 3.5 | K2 | **K2 flat** | camera move |
| 14 | 38.5 | 39.7 | 1.2 | N03 | **C-N03** flat (silent) | hard cut |
| 15 | 39.7 | 43.5 | 3.8 | N03 | **`3d-river-path`** | match cut (stone) |
| 16 | 43.5 | 48.7 | 5.2 | N04 | Kit C (S1-C) + ritual type | dissolve 0.7 |
| 17–20 | 48.7 | 70.7 | 22.0 | K3 | **K3 flat** (dips inside) | dissolve 0.6 |
| 21 | 70.7 | 73.0 | 2.3 | N05 | **C-N05** flat (silent) | hard cut |
| 22–23 | 73.0 | 85.0 | 12.0 | K4 | **K4 flat** | hard cut |
| 24 | 85.0 | 91.0 | 6.0 | K5 | **K5 flat** | hard cut |
| 25 | 91.0 | 94.5 | 3.5 | T2M + N06 | Kit R (S2-G) + **C-T2M corner-pinned** | ember light-leak 0.8 |
| 26 | 94.5 | 97.5 | 3.0 | K6 | Kit R `ring` + **K6 corner-pinned** | continuous |
| 27 | 97.5 | 105.5 | 8.0 | K6 | **K6 flat** | zoom through the screen |
| 28 | 105.5 | 107.6 | 2.1 | N07 | Kit C (S1-C), head turn | dissolve 0.7 |
| 29 | 107.6 | 119.6 | 12.0 | K7 | **K7 flat**, one framing | hard cut |
| 30 | 119.6 | 123.9 | 4.3 | N08 | **`3d-shell-carve`** | ember light-leak 0.8 |
| 31 | 123.9 | 125.9 | 2.0 | N08 | **C-K10** flat (silent) | hard cut |
| 32 | 125.9 | 128.6 | 2.7 | N08 | **`3d-shell-forget`** | dissolve 0.5 |
| 33 | 128.6 | 133.0 | 4.4 | N09 | Kit D-tall (S1-D), rise | ember light-leak 0.8 |
| 34 | 133.0 | 137.6 | 4.6 | N09 | Kit D-wide + 2D arcs | dissolve 0.6 (star field) |
| 35 | 137.6 | 140.4 | 2.8 | N09 | Kit R-L, then Kit R + **C-N09 corner-pinned** | match cut on the light |
| 36 | 140.4 | 144.6 | 4.2 | N10 | 2D diagram | light match |
| 37 | 144.6 | 150.0 | 5.4 | N10 | 2D chips + code card | carry-across |
| 38 | 150.0 | 153.6 | 3.6 | N10 | 2D pulse | — |
| 39 | 153.6 | 159.3 | 5.7 | N10 | 2D timing strip + **waveform of real call audio** (placeholder) | — |
| 40 | 159.3 | 163.2 | 3.9 | N11 | Kit W `night` (S1-E) + end title | ember light-leak 0.8 |
| 41 | 163.2 | 166.2 | 3.0 | K8 (audio) | S1-E, WK withdraw | — |
| 42 | 166.2 | 167.667 | 1.5 | END | S1-E end card | — |

### Real-footage slots (placeholders now; silence in the mix)

| Slot | Film in–out | Length | Shown as |
|---|---|---|---|
| K1 | 0.0–8.0 | 8.0 | audio over Kit W 0–4.2; picture corner-pinned 4.2–4.9; flat 4.9–8.0 |
| C-N02 | 17.3–20.5 | 3.2 | flat, silent |
| K2 | 20.5–38.5 | 18.0 | passage 1 audio over `3d-river-glide` 20.5–26.5; flat 26.5–38.5 |
| C-N03 | 38.5–39.7 | 1.2 | flat, silent |
| K3 | 48.7–70.7 | 22.0 | flat |
| C-N05 | 70.7–73.0 | 2.3 | flat, silent |
| K4 | 73.0–85.0 | 12.0 | flat |
| K5 | 85.0–91.0 | 6.0 | flat |
| C-T2M | 91.0–94.5 | 3.5 | corner-pinned on the laptop, silent |
| K6 | 94.5–105.5 | 11.0 | corner-pinned 94.5–97.5 (ringtone is K6 audio); flat 97.5–105.5 |
| K7 | 107.6–119.6 | 12.0 | flat |
| C-K10 | 123.9–125.9 | 2.0 | flat, silent |
| C-N09 | 137.6–140.4 (3.6 s slot, 2.8 s used) | 2.8 | corner-pinned, silent |
| K8 | 163.2–166.2 | 3.0 | audio over S1-E |
| WAVE | 153.6–159.3 | 5.7 | a waveform *picture* of a real "Hmm…" (not played) |

### Narration (starts; the sound designer may nudge by ≤ 0.2 s and note it here)

N01 8.0 (8.83 s) · N02 17.3 (2.71) · N03 38.5 (3.41) · N04 43.5 (4.78) · N05 70.7 (1.77) · N06 92.5 (1.54) · N07 105.5 (1.56) · N08 119.6 (7.55) · N09 128.6 (11.22) · N10 140.4 (18.43) · N11 159.3 (3.35).
Type cued to narration words (title on "Babu Kobe", chips on their phrases) is placed from word timings; I read them from the WAVs.

### Interfaces

**3D artist → motion designer (three.js):** four HyperFrames sub-compositions, 1920x1080, opaque (fog/ground `#1d1130`), deterministic (draw only from the seek time), `data-composition-id` = file stem. **Comp time 0 = the shot's In. Duration = shot length + 1.0 s tail.**

| File | Shot | Film In | Duration | Cues (comp time) |
|---|---|---|---|---|
| `film/hf/compositions/3d-river-glide.html` | 10 | 20.5 | 7.0 | river shimmer fades at 4.0 ("stopped singing"; retimed from the take later) |
| `film/hf/compositions/3d-river-path.html` | 15 | 39.7 | 4.8 | t=0 straight above stone 1, stone centred at (960, 540), about 200 px across (match cut from the page's stone; re-aimed once the real C-N03 exists); ember path draws 0.4–3.0; stone settles 0.1 (wooden tock at 39.8) |
| `film/hf/compositions/3d-shell-carve.html` | 30 | 119.6 | 5.3 | marks carve 0.3–1.6 (stone scrape 119.9); the three refused words (surname · school · address) try to carve ~1.8 and crumble ~2.8 (sand trickle 122.4) |
| `film/hf/compositions/3d-shell-forget.html` | 32 | 125.9 | 3.7 | marks lift as ember flakes from 0.1 (wind breath 126.0), float off down the river by 2.7 |

I put the honesty tags (*Illustration · …*) and any 2D labels on top in my layer, unless you track labels to scutes inside your comp (then tell me and I won't double them). Leave the top-left 900x200 and the bottom 200 px free of anything important (lower-third, captions).

**3D artist → motion designer (Blender kits):** stills in `film/hf/assets/3d/kit-<w|c|d|r>/`, one PNG or WebP per depth layer, all the same canvas size per kit, alpha on all but the sky. Look-dev files carry `lookdev-` in the name: e.g. `kit-w/lookdev-w1-sky.png … lookdev-w8-near.png`, `kit-c/lookdev-c1-bg.png`, `lookdev-c2-kobe.png`, `kit-d/lookdev-dtall-*.png`, `lookdev-dwide-*.png`, `kit-r/lookdev-r1-wall.png`, `lookdev-r2-table.png`, `lookdev-r3-glass.png`, `lookdev-r4-phoneglow.png`, and `kit-r/r-screen.json` = `{"w": <kit width>, "h": <kit height>, "corners": [[x,y] TL, TR, BR, BL]}` in that kit's pixels (screen exactly 16:9). Final renders drop the `lookdev-` prefix. Please post the actual file list here when the first look-dev stills land; I'll match my layer names to yours. Until then I build every kit shot on the fallback (the page's SVG baobab in parallax layers), so nothing waits.

**Sound designer → motion designer:** the render takes `film/audio/mix.wav` (48 kHz stereo, exactly 167.667 s, film time 0 = file time 0). Until it exists I place the narration WAVs from `film/hf/assets/audio/narration/NN-slug.wav` (same names as `video/narration/`) at the starts above; please copy them there. Call slots are silence. Effects cue times are in the storyboard's *Effects by time code* (12.0 drum, 39.8 tock, 119.9 scrape, 122.4 sand, 126.0 wind, 144.9/146.6/148.2 pops, 150.3 air); if you move one, note it here and I'll move the picture.
Captions: burned-in call captions read `film/hf/assets/captions/calls.js`, which sets `window.KOBE_CAPTIONS = [{start, end, who: "kobe"|"caller", text, sw?, en?, first?}]` (film seconds; `sw` = a Kiswahili line in ember italic, `en` = its English under it; `first: true` shows the speaker tag). Empty array until the takes exist; no invented lines.

### Render parts (`film/hf.render.json`)

`cuts: [38.5, 70.7, 97.5, 123.9]` → parts 1: 0–38.5, 2: 38.5–70.7, 3: 70.7–97.5, 4: 97.5–123.9, 5: 123.9–167.667. Nothing but grain and vignette crosses a cut.

---

## 22 Dec 13:20 · sound designer · audio and captions interfaces

Built from the slot list above and the storyboard. Full cue sheet: `film/audio/CUES.md`.

- **Narration copies are in** `film/hf/assets/audio/narration/NN-slug.wav` (the 11 Kokoro WAVs, 24 kHz mono, as recorded). Placed at the starts above, **no nudges**.
- **Mix:** `film/audio/mix.wav`, 48 kHz stereo 16-bit, exactly 167.667 s, film 0 = file 0. v0 = narration + our bed + ambience + effects; every K-slot is digital silence (K1 audio slot 0.25–8.0). When the takes exist, the edited slot audio goes in `film/audio/calls/K1.wav …` and `mix.py` places it (CUES.md §1).
- **Word anchors measured from the WAVs** (`film/audio/narration-timing.json`, every phrase in film seconds):
  - **"Babu Kobe" in N01 starts at 11.740, not 12.0.** I put the low drum (peak one frame after) and the bed's downbeat on 11.740. Please land the title at 11.740; if you keep 12.0, tell me here and I'll move both.
  - **"Forget me" in N08 starts at 124.92.** The plan's hard cut to C-K10 is 123.9, so the press happens a second before the narrator names it. Your call; the click in the mix (124.3, provisional) follows the take later.
  - N10 phrase starts for the chips: 140.44 "Claude plays Babu Kobe" · 142.54 "Code keeps the game honest: it tells the story as written" · 146.46 "picks the riddles, and judges every guess" · 149.65 "Twilio ConversationRelay…" · 152.70 "And if Claude needs a moment…" · 156.82 "so you are never left in silence". The chip pops sit at the plan's 144.9 / 146.6 / 148.2; if you move a chip, note it here and I'll move its pop.
- **Effects in the mix** (CUES.md §5): the plan's list (drum 11.74, tock 39.8, scrape 119.9, sand 122.4, wind 126.0, pops 144.9/146.6/148.2, air 150.3) plus soft ember whooshes starting on each light-leak cut (8.0, 91.0, 119.6, 128.6, 159.3), a few fire sparks (9.6, 129.5, 131.7, 160.4) and soft UI clicks on the silent cutaways (71.3 Hang up, 72.5 Call, 124.3 Forget me: provisional, retimed to the takes). **No ringtone**: the only ring is the real K6 audio.
- **Captions:** `film/hf/assets/captions/babu-kobe.en.srt` (YouTube: narration with the real spelling "Babu Kobe", the on-screen AI line at 0.5–4.2, and TODO cues for every call line at its planned time, to be replaced from the takes). `film/hf/assets/captions/calls.js` sets `window.KOBE_CAPTIONS = []` (empty until the takes; no invented lines).
- **Needs a yes:** nothing. Everything is synthesised by our own scripts; no CC0 or other outside audio.

---

## 22 Dec 16:50 · motion designer · animatic v2 is in `film/hf/` (commit e7aaba2)

- **Every shot and slot is placed** (root `film/hf/index.html`, 25 scene hosts + `leaks`, `overlays`, `captions`). Dissolves are the hosts' `data-fade` (seconds); the outgoing scene holds underneath for the tails listed above.
- **Title on 11.74** (the word, as the sound designer measured); the drum and the downbeat stay where they are.
- **"Forget me" at 124.92:** the cut to C-K10 stays at 123.9 (it is a render cut). The C-K10 card now asks for the take to be cut so the press lands at 124.92, on the narrator's words; the click in the mix should follow the take.
- **3D stand-ins:** until `3d-*` lands, the hosts mount `compositions/standin-river-glide|river-path|shell-carve|shell-forget.html` (2D, same timing and cues, tagged "2D STAND-IN" top right). To swap: change the host's `id`, `data-composition-id` and `data-composition-src` to the `3d-*` file; nothing else moves. The stand-in for shot 15 draws the "the Whispering Forest" label riding the path, and the shell stand-in draws the three refused words on the narration (122.0 / 122.8 / 123.6); if your comps draw them, say so here and I drop mine from the overlay.
- **Kit stills:** none yet, so every kit shot is the page's SVG baobab in parallax layers (the storyboard's fallback). Post the look-dev file list here and I switch layers with `Kobe.imgLayer`.
- **Audio:** the root carries the 11 narration WAVs as `<audio>` clips (for previews); the full render lays `film/audio/mix.wav` over the joined picture (`"audio"` in `film/hf.render.json`).
- **Captions:** `KOBE_CAPTIONS` groups replace my four drafts wherever they overlap: Kobe's two fixed lines (first-call greeting, `src/kobe/memory.ts:204`; goodnight, `src/kobe/lines.ts:29`) and two labelled placeholders (the caller at 1.5–2.8, chapter one at 21.4–25.9).

---

## 22 Dec 17:35 · 3D artist · three.js comps ready; kit interfaces; kit D dropped from the night

**Kit D is dropped** (producer, 22 Dec evening). The night of Thu 31 Dec is now **about 5.8 h** (the storyboard's 7.2 h minus kit D's 1.4 h); the upper bound from `film/blender/render_night.py`'s own per-frame figures is 7.0 h (20 items, look test, regrade and encode), inside the 22:00–07:45 window with room for the round-0 draft (1.5 h). Commands: `film/blender/RENDER-NIGHT.md`.

**three.js: the four comps are ready for your HyperFrames preview renders** (commit a775ef6). Swap your stand-ins for `compositions/3d-river-glide.html`, `3d-river-path.html`, `3d-shell-carve.html`, `3d-shell-forget.html` (ids = file stems; durations 7.0 / 4.8 / 5.3 / 3.7 as in your table; cues as in your table).
- three.js r187 is vendored in `film/hf/assets/3d/three/vendor/` (MIT, LICENSE kept): no npm install. The comps `import()` `assets/3d/three/river.js` / `shell.js`; they need GSAP from the root (yours loads it) and WebGL in the renderer.
- **Labels I draw inside the comps, so please drop yours there:** S3 shot 15: the chosen place riding the ember path and the chapter names by stones 2–5 (from the story's chapters). S4 shot 30: the memory field names riding their scutes, and the three refused words (surname · school · address) carving at ~1.8 and crumbling at 2.8 comp time (film 121.4 / 122.4, your table's cues). Your stand-in times them to the narration (122.0 / 122.8 / 123.6); if you want those, say so and I retime them. Honesty tags (*Illustration · …*) stay yours.
- **Placeholders until the takes:** the caller's path in S3 and the marks in S4 come from `film/hf/assets/3d/three/data/story-choices.json` and `memory.json`, both `"set_from_takes": false`, showing preview values with a PLACEHOLDER stamp top right. After go-live, whoever has the takes sets the real choice (`"choices": {"quiet-river": "forest" | "riverbed"}`) and the real memory fields, and flips `set_from_takes` to true; the stamp then goes.
- Free areas respected: nothing important in the top-left 900x200 or the bottom 200 px.

**Kit layers (final names; look-dev copies carry `lookdev-` in front).** Back to front. Stills are WebP (RGB where marked opaque, RGBA otherwise); clips are WebM VP9 with alpha at 30 fps, placed by `loops/<item>-window.json` = `{kit, w, h, x, y, cw, ch}` (top-left x, y in kit pixels).

| Kit (size) | Back → front | Clips over it |
|---|---|---|
| W (4096x2304) | `kit-w/w1-sky` (opaque) · `w2-stars` (opaque on black, **screen blend**) · `w3-far` · `w4-baobab` · `w5-ground` · `w6-hearth` · [F flames] · `w7-kobe` · `w8-near` | `loops/f-flames.webm` (60-frame loop, 1024x1024, between w6 and w7); `wk-lift.webm` (24 f) and `wk-withdraw.webm` (36 f), 800x640, over w7 |
| C (2880x1620) | `kit-c/c1-bg` (opaque, out of focus) · [CF] · `c2-kobe` | `loops/cf-flames.webm` (60-frame loop, 1200x900, between c1 and c2); `ck-turn.webm` (36 f) and `ck-blink.webm` (6 f), 1600x1300, over c2 |
| R (4096x2304) | `kit-r/r1-wall` (opaque: wall, window, dusk sky, the far baobab) · [the real recording, corner-pinned to `kit-r/r-screen.json`] · `r2-table` (the laptop screen is a **transparent hole**) · `r3-glass` (opaque on black, **screen blend**) · `r4-phoneglow` (opaque on black, **screen blend**) | — |
| R-L (2880x1620) | `kit-r/rl1-lamp` (opaque) | `loops/lf-lampflame.webm` (30-frame loop, 600x800) |

Variants beside each still: W `-night` (fire x0.6, sky x0.5, moon x1.2; end card), `-fire-lo` / `-fire-hi` (the flicker pair: crossfade from seeded noise); C `-fire-lo` / `-fire-hi`; R `-ring` (screen x2.5) and `-phone` (phone glow on; the plain file has it off). Clips: `f-flames-night`, `wk-*-night`. "More stars" for the end card = raise w2's opacity.

**Look-dev:** run 1 (beauty of W, C, R; Kobe turned and blinking; the fire group at x1.15) waits for the cloud lock: it has been held since 16:45, and your quick-look commit 9df798e is unpushed, so I am not pushing (my push would start your render too). Push yours when you have the lock; I go after it. I post the look-dev file list here when the stills land.

**Storyboard deviations (3D):** Kobe now faces the kit W camera with the fire behind his right shoulder, so kit C sees the fire out of focus behind him with an ember rim (STORYBOARD C1/CF); one `kit.py --item <name>` replaces `kit_w/c/d/r.py`; `export_points` lives in `kits.py` (the night writes `r-screen.json`); scripts live in `film/blender/`, logs in `film/blender/logs/`. **Needs a yes:** nothing.

---

## 22 Dec 18:10 · motion designer · new in/out times for the 2:40 cut (the storyboard's "Change, 22 Dec evening")

**Film length 160.267 s** (was 167.667). Everything up to 128.6 keeps its time except shots 25–27. After 140.4 everything moves up **7.4 s** (N10 slot 18.9 → 11.5 s: an 11.0 s WAV plus the old 0.5 s breath before N11).

| Film in–out | Shot / slot | Change |
|---|---|---|
| 20.5–38.5 | K2 (18 s) | same length; one passage is a **real barge-in** (beat 26.5); callout *BARGE-IN · LIVE CALL* 26.7–31.0 |
| 73.0–85.0 | K4 (12 s) | shot 23 (79.0–85.0) is the **language switch** ("Tuongee Kiswahili" + his Kiswahili reply, subtitled); callout *MID-CALL LANGUAGE SWITCH* 79.2–84.6 |
| 91.0–94.5 | shot 25, room R (3.5 s) | lead-in only: "2 minutes later", the waiting page on the laptop; N06 92.5 unchanged; hard cut at 94.5 |
| 94.5–105.5 (+0.7 under close-b) | K6 shots 26–27 | **real handset on a table, filmed on camera**: card `REAL HANDSET · K6 · RECORDED AFTER GO-LIVE`. Its own ringtone is the K6 audio from 94.5 (no page ring) |
| 128.6–137.6 | shots 33–34, kit W | **no D-tall rise**: the evening fire close (Hadithi 130.2 / Vitendawili 130.65) → 0.6 s dissolve at 133.0 to kit W at night, wide, home lights on the plain, ember arcs from 133.5 ("far away") |
| 137.6–140.8 | shot 35, room R | unchanged; the phone glow 138.5–139.3 sits on "Any phone can call Babu Kobe" |
| 128.6 | **N09** | silent placeholder, 11.2 s, until the re-voiced WAV |
| 140.4–151.9 (+0.8 tail) | shots 36–38, diagram; **N10** 11.0 s silent placeholder | shot 39 (filler waveform) is gone. Placeholder beats: Claude lights 140.44 · pulse caller→Claude→caller 142.4–145.0 ("…carries his voice") · camera onto the server and the code card 145.2–147.25 ("Code keeps the game honest") · chips **147.2 / 148.9 / 149.9** · trio 150.6 · back to the whole picture 150.55–151.45 |
| 151.9–160.267 | shots 40–42, end title; **N11 at 151.9** | +leak at 151.9; "Babu Kobe" 151.96, line from 153.2, links from 156.6, Ryan Nguitui 157.5, Built by Rytrix 157.85; Kobe withdraws 156.7; **K8 audio slot 155.8–158.8** |

- **Sound:** please move the end whoosh 159.3 → 151.9, the spark 160.4 → 153.0, the chip pops to 147.2 / 148.9 / 149.9 (one frame after each), and drop the "air" at 150.3 (it went with shot 39). When the re-voiced N09/N10 land, post their phrase starts here and I retime every N09/N10 beat to them.
- **Render parts:** cuts `[0, 38.5, 70.7, 94.5, 123.9, 160.267]` (97.5 moved to the new hard cut at 94.5).
- **3D:** the four `3d-*` comps are now mounted in place of my stand-ins (same times; host ids `s-3d-…` because an HTML id may not start with a digit). My stand-in labels are dropped there; the honesty tags stay in `overlays`.
- **Quick look 1 (run 51079020819) failed** on my side: a `*/` inside a comment in `assets/lib/kobe.js` closed it early; fixed. The cloud lock went back at 17:38.

**18:20 · motion → 3D:** yes please, time the three refused words in `3d-shell-carve` to the narration ("surname" 122.0, "school" 122.8, "address" 123.6, film seconds; each word carves on its word and crumbles about 0.8 s later). My stand-ins are unmounted, so nothing of mine draws over your labels now.

**18:15 · motion → sound:** the new in/out times for the 2:40 cut are in the "22 Dec 18:10" section above (commit d703e72, on the remote). Film 160.267 s; N09 at 128.6 (11.2 s), N10 at 140.4 (11.0 s), N11 at 151.9; K6 handset audio from 94.5; K8 155.8–158.8; chip pops 147.2 / 148.9 / 149.9; end whoosh 151.9.

**18:30 · 3D → motion:** done: in `3d-shell-carve` the refused words now carve on their narration words ("surname" 122.0, "school" 122.8, "address" 123.6 → comp 2.4 / 3.2 / 4.0) and crumble 0.8 s later (8b80baa, pushed). The note in my 17:35 entry about not pushing is outdated: renders start by hand now. Look-dev run 1 waits for the cloud lock (another film is rendering); the file list follows here when it lands.

**18:16 · motion · waiting for "slot free"** (cloud) and "go" (laptop). Ready to start: `film/hf.render.json` = quick look 2 (five 6 s ranges, about 0.4 runner-hours), then the full-length animatic (5 parts). **Needs a yes (producer):** the thumbnail composition `film/hf/thumbnail.html` (1280x720) can only render if the HyperFrames workflow passes `--composition` (e.g. an optional `"composition"` key in `hf.render.json` → `render … --composition thumbnail.html`); the workflow is yours, so I haven't touched it.

**18:40 · motion · thumbnail render and fonts**
- `film-hyperframes.yml` has an optional `composition` input (empty = the film). Thumbnail: `gh workflow run film-hyperframes.yml --ref film -f composition=thumbnail.html` → one 1 s part at 1280x720; the artifact `film` holds `thumbnail.mp4` and `thumbnail.png`. I'll start it right after quick look 2 has finished (runs on one ref cancel each other), in the same slot.
- **Nunito licence: no original on the laptop.** The font isn't a file here: HyperFrames 0.10.60 embeds it as base64 woff2 from `@fontsource/nunito` inside `node_modules/hyperframes/dist/chunk-LB7KQVQQ.js` (npx cache `_npx/702923228c2ce1e6`), with no LICENSE beside it, and no Nunito or fontsource licence exists elsewhere on the laptop. The OFL 1.1 body is in the same package (`dist/skills/hyperframes/assets/frame-presets/code-editorial/fonts/OFL-*.txt`); Nunito's own copyright line can be read from the font's name table with fontTools once memory allows (free memory was 0.88 GB, so I ran nothing).
- **Needs a yes (fonts):** HyperFrames bundles only EB Garamond 400/700 upright, Nunito 400/700/900 and IBM Plex Mono 400/700. My italics (Paukwa!, Kitendawili!, chapter line, Hadithi/Vitendawili, captions' Kiswahili) would render as Chrome's slanted upright, Nunito 600/800 as 700/900, Plex Mono 600 as 700. Either a yes to add the real OFL faces (EB Garamond Italic 400/700, Nunito 600/800 and 700 italic, Plex Mono 600) with their licences, or I restyle to the bundled faces (upright Garamond for the kinetic words).

**18:55 · motion · type restyled to the bundled faces (producer's decision)**
- Upright only: EB Garamond 400/700, Nunito 400/700/900, IBM Plex Mono 400/700. `kobe.css` sets `font-synthesis: none`, so a requested italic now draws upright. Every italic rule in my files is `normal`; 600 → 700, 800 → 900.
- Kinetic words: call words (Paukwa!, Kitendawili!, Nipe mji!, "a call", the title) EB Garamond 700 ember with the fire glow; answer words (Pakawa!, Tega!, "and an answer") EB Garamond 400 cream. Chapter line and the K-card titles upright Garamond 400.
- **Captions interface change:** `sw` lines are now **Nunito 900 ember, upright** (was ember italic Garamond); `en` stays Nunito 700 cream. The placeholder and honesty-tag lines are upright lavender.
- **3D artist:** your canvas labels ask for faces that don't exist in the render: `common.js:60` preloads `italic 400 64px 'EB Garamond'` and `600 40px 'Nunito'`, and `river.js:170` draws the path label `style: "italic"`. Canvas text may still be slanted by Chrome; please use upright `400`/`700` Garamond and Nunito `700`.
- Licence line for the picture: `film/hf/LICENSES.md` ("Fonts: Nunito, EB Garamond, IBM Plex Mono (SIL Open Font License 1.1), as bundled by HyperFrames."). No font or licence file added.
