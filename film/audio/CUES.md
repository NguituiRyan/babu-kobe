# Babu Kobe film: cue sheet (sound)

Film clock = file clock: `film/audio/mix.wav` starts at film 0.000 and is exactly **167.667 s** (8,048,016 samples at 48 kHz; 5,030 frames at 30 fps). Times are film seconds. Source of truth: `twilio-npc/video/STORYBOARD.md` (sound plan, shot table) and the motion designer's slot list in `film/TEAM.md`.

Rebuild everything (about 10 min, under 500 MB; take `film-studio/.lock-twilio-local` first):

```bash
cd film/audio
python make_captions.py   # SRT, calls.js, narration-timing.json (the title time is read from here)
python make_bed.py        # stems/bed-full.flac, amb-night.flac, amb-room.flac (+ bed-sparse with --sparse)
python make_sfx.py        # sfx/*.flac, stems/amb-fire.flac
python mix.py             # mix.wav, mix-report.json; prints the loudness
```

`stems/` is not committed (large, and rebuilt identically from the seeded scripts).

## 1. Real-call slots: silence now, drop-in later

Nothing (no music, ambience or effect) plays inside these spans; they are digital zero in `mix.wav`.

| Slot | Audio in | Audio out | Length | Frames | Samples (in–out) | What drops in |
|---|---|---|---|---|---|---|
| K1 | **0.250** | 8.000 | 7.75 | 7.5–240 | 12,000–384,000 | Call 1: "Karibu, karibu!", dip, "Babu, tell me a story!", "Paukwa!" ~3.4, "Pakawa!" ~4.2, lead-in murmur. 0.000–0.250 is silence before it |
| K2 | 20.500 | 38.500 | 18.0 | 615–1155 | 984,000–1,848,000 | Chapter passages 1–3, keypad tone |
| K3 | 48.700 | 70.700 | 22.0 | 1461–2121 | 2,337,600–3,393,600 | The riddle duel and the town line |
| K4 | 73.000 | 85.000 | 12.0 | 2190–2550 | 3,504,000–4,080,000 | Call 2 greeting and recall |
| K5 | 85.000 | 91.000 | 6.0 | 2550–2730 | 4,080,000–4,368,000 | Callback request, promise, goodbye |
| K6 | 94.500 | 105.500 | 11.0 | 2835–3165 | 4,536,000–5,064,000 | The real ringtone (~94.5–97.5) and the whole callback greeting |
| K7 | 107.600 | 119.600 | 12.0 | 3228–3588 | 5,164,800–5,740,800 | The AI question and his whole answer |
| K8 | 163.200 | 166.200 | 3.0 | 4896–4986 | 7,833,600–7,977,600 | "Lala salama, mjukuu wangu…" |

**How the real audio drops in:** export each edited slot as `film/audio/calls/K1.wav` … `K8.wav` (any sample rate, mono or stereo, starting at the slot's audio-in time, at most the slot's length) and re-run `python mix.py`. Each is high-passed at 80 Hz, set to −15 LUFS, cut to its slot and placed; no reverb, no denoise. The calls group's 3:1 compressor from the plan is not applied yet: add it only if a take needs it, by ear. If a slot's length changes, change it in `lib_audio.K_SLOTS` and in TEAM.md.

The silent cutaways (C-N02 17.3–20.5, C-N03 38.5–39.7, C-N05 70.7–73.0, C-T2M 91.0–94.5, C-K10 123.9–125.9, C-N09 137.6–140.4) carry narration and the bed, not call audio.

## 2. Narration (Kokoro-82M `af_heart`, speed 0.9 as recorded; never sped up)

Placed at the storyboard's beat starts, no nudges. Each line: high-pass 70 Hz, 2:1 compressor above −20 dBFS, −15 LUFS. Copies for the motion designer: `film/hf/assets/audio/narration/NN-slug.wav` (24 kHz mono, as recorded).

| Line | File | In | Out (audio end) |
|---|---|---|---|
| N01 | 01-call-and-answer.wav | 8.000 | 16.832 |
| N02 | 02-in-the-story.wav | 17.300 | 20.009 |
| N03 | 03-choice.wav | 38.500 | 41.913 |
| N04 | 04-town.wav | 43.500 | 48.279 |
| N05 | 05-call-again.wav | 70.700 | 72.471 |
| N06 | 06-promise.wav | 92.500 | 94.036 |
| N07 | 07-character.wav | 105.500 | 107.057 |
| N08 | 08-privacy.wav | 119.600 | 127.152 |
| N09 | 09-why.wav | 128.600 | 139.821 |
| N10 | 10-how-built.wav | 140.400 | 158.832 |
| N11 | 11-close.wav | 159.300 | 162.649 |

Word anchors measured from the WAVs (pauses; `narration-timing.json` has every phrase):
- **"Babu Kobe" in N01 starts at 11.740** (plan said 12.0). The title, the bed's downbeat and the low drum are all on 11.740.
- **"Forget me" in N08 starts at 124.92** (the plan's hard cut to C-K10 is at 123.9, about 1 s before the words).
- N10 cue starts: "Claude plays Babu Kobe" 140.44 · "Code keeps the game honest: it tells the story as written" 142.54 · "picks the riddles…" 146.46 · "Twilio ConversationRelay…" 149.65 · "And if Claude needs a moment…" 152.70 · "so you are never left in silence" 156.82.

## 3. Music bed (`stems/bed-full.flac`, by `make_bed.py`)

66 BPM (bar 3.636 s), 4/4, C major pentatonic. Thumb piano (modal tines with buzz), soft low string on every second downbeat, warm low pads, an open-air night reverb; a very quiet gourd shaker only in cue F2's last four bars. Scored as cues locked to the film clock; each starts on a downbeat:

| Cue | Window (bed audible) | Downbeats | What plays |
|---|---|---|---|
| A · title | 8.2–20.5 | 8.104, **11.740** (title), 15.376, 19.013 | Pads swell; **the call alone** (E5 G5 A5 · G5 E5) lands on the title; the answer only begins (D5) |
| B · story map, riddle rules | 38.5–48.7 | pickup 38.95, 39.864, 43.500, 47.136 | **The answer** the title left open (D5 C5 A4 · C5), then a one-bar call and answer for Kitendawili/Tega, and E5 G5 for "Nipe mji" |
| C · hang up, call again | 70.7–73.0 | 70.85 | An unresolved call (E5 G5 A5) |
| D · 2 minutes later | 91.0–94.3 | 91.2 | The answer, low and slow |
| E · try to break him | 105.5–107.6 | 105.6 | Plain C: low string, C5 E5 C5 |
| F1 · what he keeps, forgetting | 119.6–128.6 | 119.75, 123.386, 127.023 | Tender; notes float down (G5 E5 D5 C5) as the marks float away |
| F2 · why, how it's built | 128.6–159.3 | 128.600 + 3.636 k (8 bars); held chord 157.691 | The whole theme, warmer: call, answer, a varied call up to C6, the answer resolved; ostinato thickens for the build; held C chord under "never left in silence" |
| F3 · close | 159.3–163.0 | 159.3 | The last call, out by 163.0 |
| G · end card | 166.2–167.667 | 166.25 | The final answer's first notes on a low C, under a 1.2 s fade |

**Volume lane** (gain on the stem referenced to −16 LUFS): 0.14 under narration, 0.30 in the holds 16.85–17.3, 42.3–43.4, 127.7–128.5 and from 166.45 to the end; 0 in every K-slot. Fades: in 8.2→9.0, out 19.9→20.5 · in 38.5→39.1, out 48.1→48.7 · in 70.7→71.5, out 72.4→73.0 · in 91.0→91.8, out 93.7→94.3 · in 105.5→106.2, out 107.0→107.6 · in 119.6→120.4, out 162.4→163.0 · 166.2→166.45 then a 1.2 s fade to 167.667. **Carve** (strength 0.8): while the narrator speaks, the bed's 250 Hz–4.5 kHz band dips by up to 7 dB and the rest by up to 2.4 dB (20 ms attack, 300 ms release).

**Sparse stem** (`stems/bed-sparse.flac`): pads and one low tine every two bars, continuous over the whole film, −16 LUFS. **Not used in mix v0**: the plan says nothing plays under call audio. If the director wants a bed under calls after hearing the takes, it is ready; suggested level −36 LUFS or lower, carved against the calls.

## 4. Ambience (high-pass 150 Hz; only under 3D world shots during narration)

| Window | Fire | Crickets + far wind | Room tone + far crickets |
|---|---|---|---|
| 8.0–17.3 (shots 07–08), fades 8.0→8.8, 17.0→17.6 | −39 LUFS | −39 | — |
| 43.5–48.7 (shot 16), out 48.1→48.7 | −41 (low) | −46 | — |
| 91.0–94.4 (shot 25), out by 94.4 | — | — | −40 |
| 105.5–107.6 (shot 28) | −41 | −47 | — |
| 128.6–133.0 (shot 33) | −36 | −44 | — |
| 133.0–137.6 (shot 34) | out by 133.6 | −38 | — |
| 137.6–140.4 (shot 35) | — | out by 138.2 | −40, out 140.0→140.7 |
| 159.3–163.0 (shot 40), out by 163.0 | −39 | −39 | — |
| 166.2–167.667 (shot 42) | — | −40, crickets tail | — |

## 5. Effects (`sfx/`, by `make_sfx.py`; "1 frame" = 0.033 s after the picture)

| Film time | Effect | Level | Placed | Picture |
|---|---|---|---|---|
| 8.000 | ember-whoosh-1 | −31 | starts on the cut | light-leak into Kobe's world (07) |
| 9.6 | sparks-1 | −35 | | sparks off the fire |
| **11.740** | drum-low | −24 | peak 1 frame after | title lands on "Babu Kobe" (08) |
| 39.8 | tock-1 | −27 | peak 1 frame after | the 3D stone settles (15) |
| 71.3, 72.5 | click-1, click-2 | −33 | peak 1 frame after | Hang up, Call pressed (C-N05): **provisional, retime to the take** |
| 91.000 | ember-whoosh-2 | −31 | starts on the cut | light-leak into the room (25) |
| 119.600 | ember-whoosh-3 | −31 | starts on the cut | light-leak to the shell (30) |
| 119.9 | scrape | −29 | starts 1 frame after | marks carve |
| 122.4 | sand | −31 | starts 1 frame after | the three words crumble |
| 124.3 | click-1 | −33 | peak 1 frame after | Forget me pressed (C-K10): **provisional, retime to the take** |
| 126.0 | wind-breath | −29 | starts 1 frame after | the marks float away |
| 128.600 | ember-whoosh-1 | −31 | starts on the cut | light-leak to the fire (33) |
| 129.5, 131.7 | sparks-2, sparks-1 | −35, −36 | | sparks rise (33) |
| 144.9, 146.6, 148.2 | pop-1, pop-2, pop-3 | −28 | peak 1 frame after | tool chips land (37) |
| 150.3 | air-pass | −30 | starts 1 frame after | ember pulse, panned left → right and back (38) |
| 159.300 | ember-whoosh-2 | −31 | starts on the cut | light-leak to the end title (40) |
| 160.4 | sparks-2 | −36 | | sparks (40) |

Levels are the hit's own loudness (LUFS over the sound); the bed under narration sits near −33 LUFS, so each hit is 3–6 dB over it as planned, the drum a little more. **No ringtone is synthesised:** the plan's only ring (shot 26) is the real K6 call audio. The UI clicks and sparks are not in the plan's effects table; they are quiet additions and easy to drop (one line each in `mix.py`).

## 6. Loudness (YouTube: −14 LUFS integrated ±1, true peak ≤ −1 dBTP)

Measured on `mix.wav` v0 (narration, bed, ambience, effects; K-slots silent): see the bottom of this file.

### mix v0, 22 Dec 13:29 (`python mix.py`, peak memory 156 MB)

| Meter | Integrated | True peak | Loudness range |
|---|---|---|---|
| ffmpeg `loudnorm` (measure pass) | **−14.05 LUFS** | **−1.50 dBTP** | 7.3 LU (threshold −24.97) |
| ffmpeg `ebur128=peak=true` | **−14.0 LUFS** | **−1.5 dBFS** | 6.4 LU |
| ours (BS.1770, `lib_audio.LoudMeter`) | −14.01 LUFS | ceiling −1.5 | — |

Chain: narration voice limiter (Kokoro peaks sit 15–21 dB over its loudness; limited to 13 dB over), master gain +1.1 dB, master limiter at most 1.9 dB on rare peaks. Measured with K1–K8 silent: the gated loudness is the narration's. When the call audio drops in (−15 LUFS), re-run `mix.py`; it re-targets −14 LUFS and the true-peak ceiling. **A person still has to listen** before the bed is kept (the plan's checkpoint): a meter can't judge the music.
