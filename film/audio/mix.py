"""Babu Kobe film: mix v0 -> film/audio/mix.wav (48 kHz stereo, 16-bit, 167.667 s).

- Narration (Kokoro, af_heart, speed as recorded) at the storyboard's beat starts,
  high-passed at 70 Hz, gently compressed, peak-limited, each line at -15 LUFS (centred).
- The bed (stems/bed-full.flac) on its volume lane: 0.14 under narration, 0.30 in
  the narration-free holds, 0 in every real-call slot (0.6 s out before, 0.8 s in
  after, unless the shot table says otherwise), plus a voiceover carve (strength
  0.8: the voice band of the bed dips while the narrator speaks).
- Ambience (fire, crickets and far wind, room tone) only under 3D world shots
  during narration, high-passed at 150 Hz, at the plan's levels.
- Effects at the storyboard's time codes, one frame after the picture.
- Every real-call slot (K1-K8) is digital silence, ready for the real audio. Drop-in:
  put the edited slot audio at film/audio/calls/K1.wav ... K8.wav (any rate, starting
  at the slot's audio-in time) and run this again: each is high-passed at 80 Hz,
  set to -15 LUFS, cut to its slot and placed; nothing else plays under it.
- Master: loudness to -14 LUFS integrated, true peak limited to -1.5 dBTP.

Streams in 4 s blocks (house rule: no process over 500 MB); prints its peak memory
and the loudness measured by our meter and by ffmpeg (loudnorm and ebur128).
Run after make_bed.py, make_sfx.py and make_captions.py.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import maximum_filter1d, minimum_filter1d

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib_audio import (SR, FILM, FPS, HERE, n, filt, lufs, undb, db, NARRATION, NARR_DIR,
                       K_SLOTS, speech_segments, split_times, blocks, StreamSOS, LoudMeter,
                       LEN_FILM, peak_mb, limit)

LEN = LEN_FILM
FRAME = 1.0 / FPS
TARGET = -14.0
CEIL = -1.5
MS = SR // 1000                      # samples per control step (1 ms)


def lane_pts(points):
    pts = sorted(points)
    if pts[0][0] > 0:
        pts = [(0.0, 0.0)] + pts
    if pts[-1][0] < FILM:
        pts = pts + [(FILM, 0.0)]
    return (np.array([p[0] for p in pts]) * SR, np.array([p[1] for p in pts]))


def lane_block(lp, s0, s1):
    return np.interp(np.arange(s0, s1), lp[0], lp[1]).astype(np.float32)


def read_block(fh, m):
    x = fh.read(m, dtype="float32", always_2d=True)
    if len(x) < m:
        x = np.concatenate([x, np.zeros((m - len(x), x.shape[1]), np.float32)])
    return x


def clip_block(clips, s0, s1, ch):
    out = np.zeros((s1 - s0, ch), np.float32)
    for st, x in clips:
        a, b = max(s0, st), min(s1, st + len(x))
        if b > a:
            seg = x[a - st: b - st]
            out[a - s0: b - s0] += seg if seg.ndim == 2 else seg[:, None]
    return out


# ------------------------------------------------------------- narration
def compress(x, thr_db=-20.0, ratio=2.0, att=0.02, rel=0.18):
    e = np.abs(x).astype(np.float64)
    a = np.exp(-1.0 / (rel * SR))
    e = signal.lfilter([1 - a], [1, -a], e)
    e = maximum_filter1d(e, size=max(1, n(att)))
    over = np.maximum(0.0, 20 * np.log10(e + 1e-9) - thr_db)
    return (x * 10 ** (-(over * (1 - 1 / ratio)) / 20.0)).astype(np.float32)


def narration_clips():
    clips, placed = [], []
    for nid, fname, start in NARRATION:
        x, sr = sf.read(os.path.join(NARR_DIR, fname), dtype="float32")
        if x.ndim > 1:
            x = x.mean(axis=1)
        x = signal.resample_poly(x, SR // 8000, sr // 8000).astype(np.float32)   # 24k -> 48k
        x = filt(x, "highpass", 70, 2)
        x *= undb(-15.0 - lufs(x))
        x = compress(x)
        x *= undb(-15.0 - lufs(x))
        # Kokoro's peaks sit 15-21 dB over its loudness: a fast peak limiter on the voice
        # (13 dB over -15 LUFS) so the master limiter never pumps the bed on a syllable
        x = limit(x, -2.0, release=0.04, look=0.003)[:, 0]
        x *= undb(-15.0 - lufs(x))
        clips.append((n(start), (x * undb(-3.0)).astype(np.float32)))   # centre: -3 dB a side
        placed.append((nid, fname, start, round(start + len(x) / SR, 3)))
    return clips, placed


def call_clips():
    """Real call audio, if it has been dropped in (film/audio/calls/K1.wav ...)."""
    clips, used = [], []
    for kid, a, b in K_SLOTS:
        p = os.path.join(HERE, "calls", kid + ".wav")
        if not os.path.exists(p):
            continue
        x, sr = sf.read(p, dtype="float32", always_2d=True)
        if x.shape[1] == 1:
            x = np.repeat(x, 2, axis=1)
        if sr != SR:
            from math import gcd
            g = gcd(SR, sr)
            x = signal.resample_poly(x, SR // g, sr // g, axis=0).astype(np.float32)
        x = filt(x, "highpass", 80, 2)
        x *= undb(-15.0 - lufs(x))
        x = x[: n(b - a)]
        clips.append((n(a), x))
        used.append(kid)
    return clips, used


def voice_envelope(clips):
    """The narrator's envelope at 1 ms steps (fast attack, 300 ms release), 0..1."""
    steps = -(-LEN // MS)
    ctrl = np.zeros(steps)
    for st, x in clips:
        k = len(x) // MS
        r = np.sqrt((x[: k * MS].astype(np.float64) ** 2).reshape(k, MS).mean(axis=1))
        i = st // MS
        ctrl[i: i + k] = np.maximum(ctrl[i: i + k], r[: max(0, min(k, steps - i))])
    a = np.exp(-1.0 / 300.0)
    e = signal.lfilter([1 - a], [1, -a], ctrl)
    e = np.maximum(e, maximum_filter1d(ctrl, size=20))
    ref = np.percentile(e[e > 1e-4], 75) if np.any(e > 1e-4) else 1.0
    return np.clip(e / ref, 0, 1)


# ------------------------------------------------------------- bed
B = 0.14      # under narration
H = 0.30      # narration-free holds
BED_LANE = [
    # A: title (N01, N02). Enters 8.2 with a 0.8 s fade; hold 16.83-17.3; out before K2.
    (8.2, 0), (9.0, B), (16.85, B), (17.0, H), (17.3, H), (17.5, B), (19.9, B), (20.5, 0),
    # B: story map, hold, riddle rules. In 0.6 s at 38.5; hold 42.3-43.5; out before K3.
    (38.5, 0), (39.1, B), (41.95, B), (42.3, H), (43.4, H), (43.65, B), (48.1, B), (48.7, 0),
    # C: hang up, call again.
    (70.7, 0), (71.5, B), (72.4, B), (73.0, 0),
    # D: two minutes later; low, out by 94.3.
    (91.0, 0), (91.8, B), (93.7, B), (94.3, 0),
    # E: try to break him.
    (105.5, 0), (106.2, B), (107.0, B), (107.6, 0),
    # F: N08 (hold 127.7-128.6), N09, N10, N11; out by 163.0.
    (119.6, 0), (120.4, B), (127.2, B), (127.7, H), (128.5, H), (128.75, B),
    (162.4, B), (163.0, 0),
    # G: end card; the final answer under a 1.2 s fade.
    (166.2, 0), (166.45, H), (166.47, H), (FILM, 0),
]


# ------------------------------------------------------------- ambience
def G(target_lufs):          # stems are referenced to -20 LUFS
    return undb(target_lufs + 20.0)


AMB = {
    "amb-fire": [(8.0, 0), (8.8, G(-39)), (17.0, G(-39)), (17.6, 0),
                 (43.5, 0), (44.2, G(-41)), (48.1, G(-41)), (48.7, 0),
                 (105.5, 0), (106.2, G(-41)), (107.0, G(-41)), (107.6, 0),
                 (128.6, 0), (129.4, G(-36)), (132.7, G(-36)), (133.6, 0),
                 (159.3, 0), (160.1, G(-39)), (162.4, G(-39)), (163.0, 0)],
    "amb-night": [(8.0, 0), (8.8, G(-39)), (17.0, G(-39)), (17.6, 0),
                  (43.5, 0), (44.2, G(-46)), (48.1, G(-46)), (48.7, 0),
                  (105.5, 0), (106.2, G(-47)), (107.0, G(-47)), (107.6, 0),
                  (128.6, 0), (129.4, G(-44)), (132.7, G(-44)), (133.6, G(-38)),
                  (137.4, G(-38)), (138.2, 0),
                  (159.3, 0), (160.1, G(-39)), (162.4, G(-39)), (163.0, 0),
                  (166.2, 0), (166.6, G(-40)), (167.2, G(-40))],
    "amb-room": [(91.0, 0), (91.8, G(-40)), (93.9, G(-40)), (94.4, 0),
                 (137.6, 0), (138.2, G(-40)), (140.0, G(-40)), (140.7, 0)],
}


# ------------------------------------------------------------- effects
# (file, film time, "peak" = its loudest sample lands 1 frame after the time,
#  "start" = it starts 1 frame after the time, "start0" = it starts on the cut,
#  loudness of the hit in LUFS, note)
def sfx_list(title_t):
    return [
        ("ember-whoosh-1", 8.0, "start0", -31, "light-leak dissolve into Kobe's world (shot 07)"),
        ("sparks-1", 9.6, "start", -35, "sparks off the fire (shot 07)"),
        ("drum-low", title_t, "peak", -24, "title lands on 'Babu Kobe' (shot 08)"),
        ("tock-1", 39.8, "peak", -27, "the 3D stone settles (shot 15)"),
        ("click-1", 71.3, "peak", -33, "Hang up pressed (C-N05; retime to the take)"),
        ("click-2", 72.5, "peak", -33, "Call pressed (C-N05; retime to the take)"),
        ("ember-whoosh-2", 91.0, "start0", -31, "light-leak dissolve into the room (shot 25)"),
        ("ember-whoosh-3", 119.6, "start0", -31, "light-leak dissolve to the shell (shot 30)"),
        ("scrape", 119.9, "start", -29, "marks carve into the shell"),
        ("sand", 122.4, "start", -31, "the three words crumble"),
        ("click-1", 124.3, "peak", -33, "Forget me pressed (C-K10; retime to the take)"),
        ("wind-breath", 126.0, "start", -29, "the marks float away"),
        ("ember-whoosh-1", 128.6, "start0", -31, "light-leak dissolve to the fire (shot 33)"),
        ("sparks-2", 129.5, "start", -35, "sparks rise (shot 33)"),
        ("sparks-1", 131.7, "start", -36, "sparks rise (shot 33)"),
        ("pop-1", 144.9, "peak", -28, "tool chip continue_story"),
        ("pop-2", 146.6, "peak", -28, "tool chip start_riddle"),
        ("pop-3", 148.2, "peak", -28, "tool chip check_riddle_answer"),
        ("air-pass", 150.3, "start", -30, "ember pulse Caller -> Twilio -> server and back"),
        ("ember-whoosh-2", 159.3, "start0", -31, "light-leak dissolve to the end title (shot 40)"),
        ("sparks-2", 160.4, "start", -36, "sparks (shot 40)"),
    ]


def sfx_clips(title_t):
    clips, rows, cache = [], [], {}
    for name, t, align, target, note in sfx_list(title_t):
        if name not in cache:
            x, sr = sf.read(os.path.join(HERE, "sfx", name + ".flac"), dtype="float32", always_2d=True)
            pad = np.zeros((max(0, n(0.45) - len(x)), 2), np.float32)
            cache[name] = (x, lufs(np.concatenate([x, pad])))
        x, l = cache[name]
        y = (x * undb(target - l)).astype(np.float32)
        if align == "peak":
            at = n(t + FRAME) - int(np.argmax(np.abs(y).max(axis=1)))
        elif align == "start":
            at = n(t + FRAME)
        else:
            at = n(t)
        clips.append((at, y))
        rows.append((name, round(at / SR, 3), round((at + len(y)) / SR, 3), target, note))
    return clips, rows


def k_mask_block(s0, s1, skip=()):
    m = np.ones(s1 - s0, np.float32)
    spans = [(0.0, 8.0, "K1")] + [(a, b, k) for k, a, b in K_SLOTS]
    for a, b, k in spans:
        if k in skip:
            continue
        lo, hi = max(s0, n(a)), min(s1, n(b))
        if hi > lo:
            m[lo - s0: hi - s0] = 0.0
    return m


def ffmpeg_measure(path):
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af",
           "loudnorm=I=-14:TP=-1:LRA=11:print_format=json", "-f", "null", "-"]
    txt = subprocess.run(cmd, capture_output=True, text=True).stderr
    j = json.loads(txt[txt.rfind("{"): txt.rfind("}") + 1])
    cmd2 = ["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"]
    t2 = subprocess.run(cmd2, capture_output=True, text=True).stderr
    return j, t2[t2.rfind("Summary:"):].strip()


def title_time():
    p = os.path.join(HERE, "narration-timing.json")
    if os.path.exists(p):
        with open(p) as f:
            t = json.load(f)["N01"]["cues"][1]["start"]
    else:
        x, sr = sf.read(os.path.join(NARR_DIR, NARRATION[0][1]), dtype="float32")
        parts = split_times(speech_segments(x, sr), ["In Kenya, a story starts with a call and an answer.",
                                                     "Babu Kobe is a grandfather tortoise you can phone."])
        t = NARRATION[0][2] + parts[1][0]
    return round(t, 3) if abs(t - 12.0) <= 0.5 else 12.0


def main():
    title_t = title_time()
    print("title word 'Babu Kobe' starts at film %.3f s" % title_t)
    narr, placed = narration_clips()
    calls, calls_used = call_clips()
    env = voice_envelope(narr)
    fx, fx_rows = sfx_clips(title_t)
    with open(os.path.join(HERE, "stems", "levels.json")) as f:
        levels = json.load(f)
    st = os.path.join(HERE, "stems")
    bed_f = sf.SoundFile(os.path.join(st, "bed-full.flac"))
    bed_ref = undb(-16.0 - levels["bed-full"]["lufs"])
    amb_f = {k: sf.SoundFile(os.path.join(st, k + ".flac")) for k in AMB}
    amb_ref = {k: undb(-20.0 - levels[k]["lufs"]) for k in AMB}
    bed_lp = lane_pts(BED_LANE)
    amb_lp = {k: lane_pts(v) for k, v in AMB.items()}
    lo, hi = StreamSOS("lowpass", 250, 2, 2), StreamSOS("highpass", 4500, 2, 2)
    amb_hp, master_hp = StreamSOS("highpass", 150, 2, 2), StreamSOS("highpass", 28, 2, 2)
    gm_d, go_d = 0.8 * (1 - undb(-9.0)), 0.8 * (1 - undb(-3.0))

    tmp1 = os.path.join(HERE, "mix.tmp1.wav")
    tmp2 = os.path.join(HERE, "mix.tmp2.wav")
    meter = LoudMeter()
    peaks = []
    prev = np.zeros((64, 2), np.float32)
    with sf.SoundFile(tmp1, "w", SR, 2, "FLOAT") as f:
        for s0, s1 in blocks():
            m = s1 - s0
            v = clip_block(narr, s0, s1, 1)
            e = np.interp(np.arange(s0, s1) / MS, np.arange(len(env)), env).astype(np.float32)[:, None]
            bed = read_block(bed_f, m) * bed_ref
            l, h = lo(bed), hi(bed)
            bed = ((bed - l - h) * (1 - gm_d * e) + (l + h) * (1 - go_d * e)) * lane_block(bed_lp, s0, s1)[:, None]
            amb = np.zeros((m, 2), np.float32)
            for k, fh in amb_f.items():
                amb += read_block(fh, m) * amb_ref[k] * lane_block(amb_lp[k], s0, s1)[:, None]
            amb = amb_hp(amb)
            x = master_hp(v + bed + amb + clip_block(fx, s0, s1, 2))
            x *= k_mask_block(s0, s1)[:, None]
            x += clip_block(calls, s0, s1, 2)
            meter.feed(x)
            f.write(x)
            up = np.abs(signal.resample_poly(np.concatenate([prev, x]), 4, 1, axis=0)).max(axis=1)[256:256 + 4 * m]
            peaks.append(up.reshape(-1, 4 * MS).max(axis=1))
            prev = x[-64:].copy()
    bed_f.close()
    [fh.close() for fh in amb_f.values()]
    L1 = meter.lufs()
    g_loud = undb(TARGET - L1)

    # limiter gain at 1 ms steps: 5 ms look-ahead (and behind), 80 ms release
    pk = np.concatenate(peaks) * g_loud
    need = minimum_filter1d(np.minimum(1.0, undb(CEIL) / np.maximum(pk, 1e-9)), size=11)
    rel = np.exp(-1.0 / 80.0)
    g = np.empty(len(need))
    cur = 1.0
    for i, t in enumerate(need):
        cur = t if t < cur else t + (cur - t) * rel
        g[i] = cur
    centers = np.arange(len(g)) * MS + MS / 2.0
    lim_db = db(float(g.min()))

    meter2 = LoudMeter()
    with sf.SoundFile(tmp1) as src, sf.SoundFile(tmp2, "w", SR, 2, "FLOAT") as dst:
        for s0, s1 in blocks():
            x = src.read(s1 - s0, dtype="float32", always_2d=True)
            y = x * (g_loud * np.interp(np.arange(s0, s1), centers, g)).astype(np.float32)[:, None]
            meter2.feed(y)
            dst.write(y)
    L2 = meter2.lufs()
    g2 = undb(TARGET - L2) if abs(TARGET - L2) > 0.05 else 1.0     # trim; the -1.5 ceiling leaves room

    out = os.path.join(HERE, "mix.wav")
    lsb = 1.0 / 32768.0
    with sf.SoundFile(tmp2) as src, sf.SoundFile(out, "w", SR, 2, "PCM_16") as dst:
        for s0, s1 in blocks():
            x = src.read(s1 - s0, dtype="float32", always_2d=True) * g2
            r = np.random.default_rng([5, s0])
            x = x + (r.random(x.shape) - r.random(x.shape)).astype(np.float32) * lsb      # TPDF dither
            x *= k_mask_block(s0, s1, skip=calls_used)[:, None]                           # true silence
            dst.write(np.clip(x, -1.0, 1.0 - lsb))
    os.remove(tmp1)
    os.remove(tmp2)
    info = sf.info(out)
    print("mix.wav: %d Hz, %d ch, %.3f s, %d samples, PCM_16" % (info.samplerate, info.channels, info.duration, info.frames))
    print("ours: pass 1 %.2f LUFS -> gain %+.2f dB; limiter max %.2f dB; final ~%.2f LUFS"
          % (L1, TARGET - L1, lim_db, L2 + db(g2)))
    print("calls dropped in:", calls_used or "none (K1-K8 are silence)")
    j, summ = ffmpeg_measure(out)
    print("ffmpeg loudnorm:", json.dumps({k: j[k] for k in ("input_i", "input_tp", "input_lra", "input_thresh")}))
    print(summ)
    pm = peak_mb()
    print("peak memory: %.0f MB" % pm)
    with open(os.path.join(HERE, "mix-report.json"), "w") as f:
        json.dump({"title_t": title_t, "narration": placed, "sfx": fx_rows, "calls": calls_used,
                   "ours": {"pass1_lufs": round(L1, 2), "final_lufs": round(L2 + db(g2), 2),
                            "limiter_max_db": round(lim_db, 2)},
                   "ffmpeg_loudnorm": j, "ffmpeg_ebur128": summ, "peak_mb": round(pm)}, f, indent=1)


if __name__ == "__main__":
    main()
