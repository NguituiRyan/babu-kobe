# Babu Kobe film: sound licences

Every sound in this film's mix is ours. Nothing here was downloaded, and no file from the shared kit's `sfx/` folder (Pixabay licence, not CC0) is used or committed.

| What | Files | Made by | Licence |
|---|---|---|---|
| Narration, 11 lines (N01–N11) | `film/hf/assets/audio/narration/*.wav` (copies of `video/narration/` on master); their input text in `film/audio/narration/*.txt` | Kokoro-82M text-to-speech, voice `af_heart`, speed 0.9, run on our own laptop (`npx hyperframes tts`). No cloud voice, no voice clone | The Kokoro-82M model is Apache 2.0; the generated audio is ours, released with this repo (MIT) |
| Music bed: `bed-full`, `bed-sparse` | `film/audio/stems/bed-*.flac` | Our script `film/audio/make_bed.py` (numpy, scipy; seed 1966): an original thumb-piano piece, modal synthesis | Original work for this film, MIT |
| Night ambience: crickets, far wind, room tone | `film/audio/stems/amb-night.flac`, `amb-room.flac` | `film/audio/make_bed.py` | Original, MIT |
| Fire ambience | `film/audio/stems/amb-fire.flac` | `film/audio/make_sfx.py` (seed 2207) | Original, MIT |
| Effects: low drum, wooden tocks, wood pops, stone scrape, sand trickle, wind breath, air pass, ember whooshes, sparks, soft UI clicks | `film/audio/sfx/*.flac` | `film/audio/make_sfx.py` | Original, MIT |
| The mix | `film/audio/mix.wav` | `film/audio/mix.py` from the files above | Original, MIT |
| Captions | `film/hf/assets/captions/*` | `film/audio/make_captions.py` from the narration text | Original, MIT |

**Real call audio (K1–K8)** is not in this repo yet. The slots are silence (see `CUES.md`). The recordings are made by us on our own demo line once it is live; Kobe's call voice is the demo's own voice over Twilio ConversationRelay, and the caller is an adult playing "Amani". They go in only after the public-safety check in the storyboard.

**Libraries used by the scripts** (not shipped in the audio): numpy (BSD-3-Clause), scipy (BSD-3-Clause), soundfile (BSD-3-Clause), ffmpeg for measurement only (LGPL/GPL build, not redistributed).

No CC0 or other outside sound is used. Any we'd want instead goes under "Needs a yes" in `film/TEAM.md` first.
