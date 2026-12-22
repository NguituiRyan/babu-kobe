# Blender night for Babu Kobe: Thu 31 Dec 2026, 22:00 → Fri 07:45

This page is for whoever starts the night. The 3D artist doesn't need to be there. Everything runs from one command. A stopped night can be re-run safely, because finished work is skipped.

**Kit D is dropped** (storyboard change of 22 Dec evening: shots 33–35 use kit W and the room). The queue is kits W, C, R and R-L, the flame loops F, CF and LF, and Kobe's head moves WK and CK.

| | Hours |
|---|---|
| Storyboard plan: 7.2 h minus kit D's 1.4 h | **about 5.8 h** |
| Upper bound from `render_night.py`'s own per-frame figures (queue 6.4 h for 20 items, look test 0.3 h, regrade and encode about 0.3 h) | 7.0 h |
| Window, 22:00 → 07:45 | 9.75 h |

If the night runs to plan, about 4 h are left at the end. That is enough for the motion designer's round-0 draft render (1.5 h, step 5).

## 0. Before 22:00 (5 minutes, light work only)

1. Close other heavy apps. Check free memory: at least 6 GB (Blender peaks near 4 GB at 4096×2304). Free disk: at least 12 GB on the drive with the repo, because the multilayer EXRs are big.
2. Bring the clone up to date: `cd C:\Users\phant\Desktop\hackathons-jan\film-studio\kobe-film` then `git pull --rebase` (on branch `film`).
3. Check the tools. Each command should print a version:
   - `"C:\Program Files\Blender Foundation\Blender 5.0\blender.exe" -b --factory-startup --version` (Blender 5.0.x). If Blender lives somewhere else, set `BLENDER` to its full path.
   - `python --version` (3.12)
   - `ffmpeg -version` (needs `libvpx-vp9`)
4. Dry run. It prints the queue and the estimate and renders nothing: `python film/blender/render_night.py --dry`
5. Plug the laptop into mains power and turn sleep off for the night: Settings → System → Power → Screen and sleep → *Never* while plugged in. Put it back in the morning.

## 1. 22:00: start the night (one command)

Run it from the repository root, in a terminal that stays open:

```
cd C:\Users\phant\Desktop\hackathons-jan\film-studio\kobe-film
python film/blender/render_night.py
```

It runs these steps in order, one Blender process at a time:

1. **Look test, about 15 min.** Kit W at 1920×1080 in Cycles (128 samples), then the same in EEVEE (64 samples, ray tracing on). Each engine renders the whole view, a 1:1 window on the fire and the lit bark of the trunk, a window on Kobe, and one 1024×1024 flame frame: 8 frames in all.
   - Side-by-side sheets go to `film/blender/out/looktest/compare-*.jpg`, with Cycles on the left and EEVEE on the right.
   - The look test's Cycles time sets a speed factor. The factor scales every later estimate, so the stop rule below uses this laptop's real speed.
2. **The queue, in Cycles:**
   - w1–w8
   - F (60 frames), then WK (60 frames: lift 1–24, withdraw 25–60)
   - c1 (256 samples), c2, then CF (60 frames), then CK (42 frames: turn 1–36, blink 37–42)
   - r1–r4, rl1
   - LF (30 frames)
3. **For every item:**
   - `kit.py` renders a half-float multilayer EXR, with every light group as its own pass plus the denoising albedo and normal.
   - `regrade.py` makes the graded variants as WebP stills, or as PNG frames for clips.
   - ffmpeg encodes each clip to WebM VP9 with alpha.
4. **Stop rule.** An item is not started if its estimate would run past **07:45**. It is logged as *left for the next night*, and the queue goes on to smaller items that still fit. An item that overruns is stopped at **07:58**.
   - A stopped clip keeps its finished frames, and the next run resumes at the first missing frame.
   - A stopped still starts over.

### Optional: flame loops in EEVEE (saves about 1 h)

Look at the three `compare-*.jpg` sheets after the look test, at about 22:20. The test is whether EEVEE holds the look:

- the fire's bounce on the bark;
- contact shadows under the stones and Kobe;
- Kobe's ember rim light;
- the flame card's soft edges.

If it does, stop the run with Ctrl+C while it is still on w1 or w2, then restart it:

```
python film/blender/render_night.py --skip-test --flames eevee
```

Only F, CF and LF switch to EEVEE. Stills and Kobe's clips stay in Cycles, because a clip's first frame must match its Cycles still. If nobody looks, the default (all Cycles) is the planned night.

## 2. What the night writes

| What | Where | Commit? |
|---|---|---|
| Kit stills, graded WebP (q 92; RGB for the opaque layers w1, w2, c1, r1, r3, r4, rl1; RGBA otherwise) | `film/hf/assets/3d/kit-w/w1-sky.webp … w8-near.webp`, `kit-c/c1-bg.webp`, `c2-kobe.webp`, `kit-r/r1-wall.webp … r4-phoneglow.webp`, `rl1-lamp.webp` | yes |
| Their variants | same folders, `-night`, `-fire-lo`, `-fire-hi` (W, C), `-ring`, `-phone` (R) | yes |
| Clips, WebM VP9 with alpha | `film/hf/assets/3d/loops/f-flames.webm`, `f-flames-night.webm`, `wk-lift.webm`, `wk-withdraw.webm` (+ `-night`), `cf-flames.webm`, `ck-turn.webm`, `ck-blink.webm`, `lf-lampflame.webm` | yes |
| The laptop screen's four corners, for the corner-pin (written with r1) | `film/hf/assets/3d/kit-r/r-screen.json` = `{w, h, corners: [TL, TR, BR, BL]}` in kit R pixels | yes |
| Where each clip sits in its kit frame | `film/hf/assets/3d/loops/<item>-window.json` = `{kit, w, h, x, y, cw, ch, …}` (kit pixels; x and y are the top-left corner) | yes |
| EXRs, PNG frames, look test | `film/blender/out/` | **no** (ignored, several GB) |
| Times and status per item | `film/blender/logs/night-20261231.md` and `.json`; Blender output per item in `logs/<item>.log` | the `.md` and `.json` only |

## 3. In the morning (07:45–08:00)

1. Read `film/blender/logs/night-20261231.md`. Every row should say `done`. Anything marked *left for the next night* or *failed* goes first on the next free night. To re-run from a given item: `python film/blender/render_night.py --skip-test --from <item>`. To re-run a few: `--only r3,rl1,lf`.
2. Spot-check before committing. Open `kit-w/w4-baobab.webp`, `kit-c/c2-kobe.webp` and `kit-r/r2-table.webp`. Play `loops/f-flames.webm` and `loops/ck-turn.webm`. Look for:
   - black or empty images;
   - a sky inside an alpha layer;
   - fireflies;
   - a hard edge at a window crop.
3. Commit by path, never `-A`, then push:
   ```
   git add film/hf/assets/3d/kit-w film/hf/assets/3d/kit-c film/hf/assets/3d/kit-r film/hf/assets/3d/loops film/blender/logs/night-20261231.md film/blender/logs/night-20261231.json
   git diff --cached --stat
   git -c user.name=NguituiRyan -c user.email=159756169+NguituiRyan@users.noreply.github.com commit -m "3D: night 1 kit plates, loops and actions"
   git push origin film
   ```
4. Add a line to `film/TEAM.md` with the hours used and what is left, for the motion designer. Also send the night's hours to the director's notes.
5. Turn sleep back on.

## 4. Settings used (from the storyboard)

- **Cycles** on the processor:
  - adaptive sampling, noise threshold 0.02
  - OpenImageDenoise with albedo and normal
  - 6 bounces (diffuse 3, glossy 2, transmission 4), no volumes
  - fixed seed 7, film filter 1.5 px, indirect clamp 8
  - AgX, dither 1.0
- **Samples:** stills 128 (w1 sky 32, w2 stars 16, c1 256); loops 64; WK 96; CK 64.
- **EEVEE** (look test, and optionally the flame loops): 64 samples, ray tracing on.
- **The grade** is applied in `regrade.py`, before AgX:
  - ASC-CDL offset (.004, .0016, .0085), slope (1.06, 1, .93): shadows toward night violet, highlights toward ember.
- **Variants:**

  | Variant | Gains |
  |---|---|
  | `night` | fire ×0.6, sky ×0.5, moon ×1.2 |
  | `fire-lo` | fire ×0.85 |
  | `fire-hi` | fire ×1.15 |
  | `ring` | screen ×2.5 |
  | `phone` | phone glow on |
  | `dusk` (every room plate) | phone glow off |

  - Each variant is computed as beauty + Σ (gain − 1) × light-group pass, with the changed passes denoised first.

## 5. If time is left: the round-0 draft (motion designer)

If at least 1.5 h remain before 07:45 (the log's last line says so), the motion designer's draft render of the animatic v2 can run on the same night. It is their command, from their notes in `film/TEAM.md`, so it is not run from here.

## Files

- `kits.py`: the kits, their layers, the cameras and the per-layer visibility.
- `kit.py`: renders one item (`--list` names them all).
- `regrade.py`: makes the graded variants.
- `render_night.py`: runs the night.
- `lookdev.py`: the small cloud checks.
- The scene itself: `world_s1.py` (Kobe's world), `kobe.py` (Kobe and his rig), `room.py` (the caller's room).
- Everything is procedural, with no downloaded assets. Every path is relative to the repository root. Every run is safe with `--factory-startup`.
