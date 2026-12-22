"""Babu Kobe film: the music bed and the night ambience, synthesised (plan A).

An original, slow thumb-piano piece (66 BPM, 4/4, C major pentatonic): a
kalimba/mbira-like thumb piano made by modal synthesis (tine fundamental with a
beating twin, inharmonic tine modes at about 5.4x and 9x, thumb noise, a box
thump and a bottle-cap buzz), a soft low plucked string on every second
downbeat, warm low pads, a very quiet gourd shaker late on, and an open-air
night reverb (sparse early reflections, two far echoes, a 1.6 s dark tail).

Its motif is itself a call and an answer: a two-bar call high (E5 G5 A5 G5 E5)
and a two-bar answer low (D5 C5 A4 C5).

The film's music only plays under narration, cards and 3D holds, so the piece
is scored as cues locked to the film clock (see CUES.md); the mix gates it.

Outputs (48 kHz stereo FLAC, film time 0 = file time 0, 167.667 s):
  stems/bed-full.flac    the bed (all cues)
  stems/bed-sparse.flac  a much sparser stem (pads and a low note every two
                         bars) for under the calls IF the director ever wants it;
                         the plan says nothing plays under call audio, so mix v0
                         leaves it out
  stems/amb-night.flac   crickets and a far wind
  stems/amb-room.flac    room tone with far crickets (the caller's room)

Seeded: every run gives the same files. Licence: original work for this film,
released with the repo (MIT).
"""
from __future__ import annotations

import os
import sys
import numpy as np
from scipy import signal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import soundfile as sf
from lib_audio import (SR, FILM, HERE, n, add, pan_mono, filt, midi_hz, write, blocks, StreamSOS,
                       StreamConv, LoudMeter, finish_stem, save_levels, peak_mb, db,
                       lufs, undb, NSTART, KSLOT)

SEED = 1966          # fixed
BPM = 66.0
BEAT = 60.0 / BPM
BAR = 4 * BEAT
LEN = n(FILM)

rng = np.random.default_rng(SEED)

# ------------------------------------------------------------------ voices

def _ramp(m: int) -> np.ndarray:
    return (0.5 - 0.5 * np.cos(np.linspace(0, np.pi, m))).astype(np.float64)


def kalimba(midi: float, vel: float) -> np.ndarray:
    """One thumb-piano tine (mono)."""
    f = midi_hz(midi) * 2 ** (rng.uniform(-3, 3) / 1200.0)        # +-3 cent detune
    t60 = 2.2 * (523.25 / f) ** 0.35                               # low tines ring longer
    dur = min(t60 * 1.15, 4.2) + 0.05
    m = n(dur)
    t = np.arange(m) / SR
    bright = 0.55 + 0.7 * vel
    out = np.zeros(m)
    modes = [
        (1.0, 1.0, t60),
        (1.0016, 0.16, t60 * 0.8),              # twin mode: slow warm beating
        (2.0, 0.025, t60 * 0.4),                # body coupling
        (5.4, 0.20 * bright, 0.42),             # first inharmonic tine mode
        (9.0, 0.085 * bright ** 1.5, 0.16),     # second
        (13.7, 0.025 * bright ** 2, 0.07),      # third, faint
    ]
    for ratio, amp, d in modes:
        fr = f * ratio * (1 + rng.normal(0, 0.0015))
        if fr > 16000:
            continue
        ph = rng.uniform(0, 2 * np.pi)
        out += amp * np.exp(-6.91 * t / d) * np.sin(2 * np.pi * fr * t + ph)
    # thumb on the tine: a short soft noise burst
    k = n(0.006)
    thumb = rng.normal(0, 1, k) * np.exp(-np.arange(k) / (0.0012 * SR))
    thumb = signal.sosfilt(signal.butter(2, [700, 3200], "bandpass", fs=SR, output="sos"), thumb)
    out[:k] += 0.35 * vel * thumb
    # the box: a short low thump
    kb = n(0.12)
    tb = np.arange(kb) / SR
    out[:kb] += 0.09 * vel * np.sin(2 * np.pi * 205 * tb) * np.exp(-tb / 0.03)
    # bottle-cap buzz: noise gated by the tine's own peaks, only while loud
    env = np.exp(-6.91 * t / t60)
    drive = np.maximum(0.0, np.sin(2 * np.pi * f * t) - 0.55) * env ** 2.2
    buzz = rng.normal(0, 1, m) * drive
    buzz = signal.sosfilt(signal.butter(2, 2600, "highpass", fs=SR, output="sos"), buzz)
    out += 0.11 * vel * buzz
    a = n(0.0015)
    out[:a] *= _ramp(a)
    out[-n(0.05):] *= _ramp(n(0.05))[::-1]
    return (vel * out).astype(np.float32)


def low_string(midi: float, vel: float) -> np.ndarray:
    """A soft, low plucked string (ngoni/bass-like), additive with damping."""
    f = midi_hz(midi)
    dur = 4.6
    m = n(dur)
    t = np.arange(m) / SR
    out = np.zeros(m)
    for k in range(1, 18):
        fk = k * f * np.sqrt(1 + 0.00012 * k * k)
        if fk > 5000:
            break
        a = abs(np.sin(np.pi * k * 0.21)) / k ** 1.25
        d = 5.0 / (1 + 0.45 * (k - 1))
        out += a * np.exp(-6.91 * t / d) * np.sin(2 * np.pi * fk * t + rng.uniform(0, 0.3))
    a = n(0.006)
    out[:a] *= _ramp(a)
    out[-n(0.2):] *= _ramp(n(0.2))[::-1]
    out = signal.sosfilt(signal.butter(2, 1500, "lowpass", fs=SR, output="sos"), out)
    return (vel * 0.55 * out).astype(np.float32)


def pad(t0: float, t1: float, notes, vel: float, attack: float = 1.6,
        release: float = 2.4) -> tuple[int, np.ndarray]:
    """Warm low pad (stereo): 3 detuned voices of a soft additive tone per note."""
    m = n(t1 - t0 + release)
    t = np.arange(m) / SR
    out = np.zeros((m, 2))
    env = np.ones(m)
    a = min(n(attack), m)
    env[:a] = _ramp(a)
    s = n(t1 - t0)
    if s < m:
        env[s:] *= np.linspace(1, 0, m - s) ** 2
    for midi in notes:
        f = midi_hz(midi)
        for cents, p in ((-6, -0.55), (0, 0.0), (5, 0.55)):
            fv = f * 2 ** (cents / 1200.0)
            lfo = 1 + 0.14 * np.sin(2 * np.pi * rng.uniform(0.06, 0.15) * t + rng.uniform(0, 6.28))
            v = np.zeros(m)
            for h, ha in ((1, 1.0), (2, 0.22), (3, 0.07), (4, 0.025)):
                v += ha * np.sin(2 * np.pi * fv * h * t + rng.uniform(0, 6.28))
            v *= lfo
            ang = (p + 1) * np.pi / 4
            out[:, 0] += v * np.cos(ang)
            out[:, 1] += v * np.sin(ang)
    out *= env[:, None] * vel * 0.06 / max(1, len(notes)) ** 0.5
    out = signal.sosfilt(signal.butter(2, 1300, "lowpass", fs=SR, output="sos"), out, axis=0)
    return n(t0), out.astype(np.float32)


def shaker(vel: float) -> np.ndarray:
    m = n(0.07)
    t = np.arange(m) / SR
    e = (1 - np.exp(-t / 0.006)) * np.exp(-t / 0.022)
    x = rng.normal(0, 1, m) * e
    x = signal.sosfilt(signal.butter(2, [3500, 9000], "bandpass", fs=SR, output="sos"), x)
    return (vel * 0.5 * x).astype(np.float32)


# ------------------------------------------------------------------ score

C, AM7, FMAJ9, G6SUS, EM7, DM7 = "C", "Am7", "Fmaj9", "G6sus", "Em7", "Dm7"
PADS = {C: [48, 55, 62, 64], AM7: [45, 55, 60, 64], FMAJ9: [41, 57, 60, 64, 67],
        G6SUS: [43, 55, 60, 62, 64], EM7: [40, 55, 59, 62], DM7: [38, 53, 57, 60]}
OSTI = {C: [60, 67, 64, 67], AM7: [57, 64, 60, 64], FMAJ9: [60, 64, 69, 64],
        G6SUS: [62, 67, 69, 67], EM7: [62, 67, 64, 67], DM7: [60, 62, 69, 62]}
ROOT = {C: 36, AM7: 45, FMAJ9: 41, G6SUS: 43, EM7: 40, DM7: 38}
NOTE = {"A4": 69, "C5": 72, "D5": 74, "E5": 76, "G5": 79, "A5": 81, "C6": 84,
        "G4": 67, "E4": 64, "D4": 62, "C4": 60}

kal: list = []      # (time, midi, vel, role)
strs: list = []     # (time, midi, vel)
pads: list = []     # (t0, t1, chord, vel, attack)
shk: list = []      # (time, vel)


def T(c0: float, bar: int, beat: float) -> float:
    return c0 + (bar - 1) * BAR + (beat - 1) * BEAT


def mel(c0, bar, items, scale=1.0):
    """items: (beat, note-name, vel)."""
    for beat, name, v in items:
        kal.append((T(c0, bar, beat), NOTE[name], v * scale, "mel"))


def osti(c0, bar, chord, beats, v=0.30):
    pat = OSTI[chord]
    for i, b in enumerate(beats):
        kal.append((T(c0, bar, b), pat[i % len(pat)], v * (1.08 if i % 2 == 0 else 0.92), "osti"))


def harmony(c0, bars, chords, vel=1.0, attack=1.6, bass_every=2, bass_v=0.5):
    for i, ch in enumerate(chords):
        t0 = T(c0, bars[0] + i, 1)
        pads.append((t0 - 0.15, t0 + BAR, ch, vel, attack))
        if i % bass_every == 0:
            strs.append((t0, ROOT[ch], bass_v))


# Cue A: title (N01, N02). Bar 2's downbeat is the title landing: the narrator's
# "Babu Kobe" (from narration-timing.json, written by make_captions.py), else 12.0.
def _title_time() -> float:
    import json
    try:
        with open(os.path.join(HERE, "narration-timing.json")) as f:
            t = json.load(f)["N01"]["cues"][1]["start"]
        return t if abs(t - 12.0) <= 0.5 else 12.0
    except (OSError, KeyError, IndexError, ValueError):
        return 12.0


TITLE_T = _title_time()
a0 = TITLE_T - BAR
# Bar 1 swells in under the fade; the call alone plays for the title (bars 2-3);
# the answer only begins (bar 4) before the story's call slot takes over.
harmony(a0, [1], [C, AM7, FMAJ9, DM7], attack=2.0)
osti(a0, 1, C, [2.5, 3.5, 4.5], .24)
mel(a0, 2, [(1, "E5", .64), (2.5, "G5", .56), (3, "A5", .70)])          # the call
mel(a0, 3, [(1, "G5", .60), (2, "E5", .55)])
mel(a0, 4, [(1, "D5", .50)])                                             # the answer begins
osti(a0, 2, AM7, [1.5, 2.5, 3.5], .28)
osti(a0, 3, FMAJ9, [1.5, 2.5, 3.5, 4.5], .30)
osti(a0, 4, DM7, [1.5, 3], .26)

# Cue B: story map and riddle rules (N03 + hold, N04). Downbeat at 43.5.
b0 = 43.5 - 2 * BAR                       # bar 1 is a pickup bar, bar 2 at 39.86
pads.append((38.2, T(b0, 2, 1), G6SUS, 0.9, 1.0))
mel(b0, 1, [(4, "E5", .42), (4.5, "D5", .44)])
harmony(b0, [2], [FMAJ9, C, G6SUS])
# the answer the title left open: D5 C5 A4 ... C5, as the choice goes into his memory
mel(b0, 2, [(1, "D5", .55), (2.5, "C5", .50), (3, "A4", .52), (4.5, "C5", .46)])
mel(b0, 3, [(1, "A5", .60), (1.5, "G5", .50), (3, "D5", .52), (3.5, "C5", .46)])   # Kitendawili / Tega
mel(b0, 4, [(1, "E5", .55), (2, "G5", .50)])                                         # Nipe mji
osti(b0, 2, FMAJ9, [1.5, 2.5, 3.5, 4.5], .30)
osti(b0, 3, C, [1.5, 2.5, 3.5, 4.5], .32)
osti(b0, 4, G6SUS, [1.5, 2.5, 3.5], .30)

# Cue C: hang up, call again (N05). An unresolved call.
c0 = 70.85
harmony(c0, [1], [FMAJ9], attack=0.8, bass_v=.45)
mel(c0, 1, [(1, "E5", .50), (1.5, "G5", .45), (2, "A5", .55)])
osti(c0, 1, FMAJ9, [2.5, 3.5], .26)

# Cue D: two minutes later (T2M, N06). Low; out by 94.3.
d0 = 91.2
pads.append((91.0, 92.9, FMAJ9, 0.8, 1.0))
pads.append((92.9, 95.0, C, 0.8, 1.0))
strs.append((d0, ROOT[FMAJ9], .42))
mel(d0, 1, [(1, "D5", .45), (2.5, "C5", .40), (3, "A4", .42), (4, "C5", .38)], scale=0.9)
osti(d0, 1, FMAJ9, [2, 3.5], .22)

# Cue E: try to break him (N07). Firm and plain.
e0 = 105.6
pads.append((105.3, 108.0, C, 0.9, 0.8))
strs.append((e0, 36, .6))
kal.append((T(e0, 1, 1), NOTE["G4"], .34, "osti"))
mel(e0, 1, [(1, "C5", .50), (2.5, "E5", .45), (3, "C5", .40)])

# Cue F1: what he keeps, and forgetting (N08 + hold). Tender, thinning out.
f0 = 119.75
harmony(f0, [1], [AM7, FMAJ9], bass_v=.45)
mel(f0, 1, [(1, "A4", .45), (2, "C5", .42), (3, "E5", .48), (4.5, "D5", .40)])
mel(f0, 2, [(1, "G5", .45), (2, "E5", .40), (3, "D5", .38), (4.5, "C5", .34)])      # floating away
osti(f0, 1, AM7, [2.5, 4], .26)
osti(f0, 2, FMAJ9, [1.5, 3.5], .24)
pads.append((T(f0, 3, 1) - 0.15, 128.75, G6SUS, 1.0, 1.0))
strs.append((T(f0, 3, 1), ROOT[G6SUS], .42))
kal.append((T(f0, 3, 1), NOTE["A4"], .32, "osti"))
kal.append((T(f0, 3, 2), NOTE["D5"], .42, "mel"))

# Cue F2: why, and how it's built (N09, N10). The full theme, warmer, then motion.
# It starts on N09 and resolves on a held C before N11; how many bars fit decides the
# arrangement (8 in the 22 Dec plan; 6 or 7 once N10 is the short ~11 s line).
F2_BARS = {   # bar: (chord, melody)
    1: (C, [(1, "E5", .60), (2.5, "G5", .55), (3, "A5", .66)]),                  # the call
    2: (AM7, [(1, "G5", .58), (2, "E5", .55), (4.5, "D5", .35)]),
    3: (FMAJ9, [(1, "D5", .56), (2.5, "C5", .50), (3, "A4", .55)]),              # the answer
    4: (C, [(1, "C5", .52), (3.5, "E5", .40), (4, "G5", .42)]),
    5: (FMAJ9, [(1, "E5", .55), (1.5, "G5", .50), (2, "A5", .58), (3, "C6", .62), (4, "A5", .50)]),
    6: (G6SUS, [(1, "G5", .55), (2.5, "E5", .50), (3, "G5", .50)]),
    7: (AM7, [(1, "G5", .52), (2, "E5", .50), (3, "D5", .50)]),
    8: (FMAJ9, [(1, "C5", .50), (2.5, "D5", .40), (3, "E5", .45)]),
}
F2_PLANS = {8: [1, 2, 3, 4, 5, 6, 7, 8],
            7: [1, 2, 3, 4, 5, 6, (G6SUS, 7)],      # ... then G6sus under "G5 E5 D5" into the C
            6: [1, 2, 3, 4, 5, (G6SUS, 7)]}
g0 = NSTART["N09"]
f2_n = int(min(8, max(6, (NSTART["N11"] - 0.9 - g0) // BAR)))
if f2_n == 7:                                   # keep bar 6 off G6sus twice running
    F2_BARS[6] = (AM7, F2_BARS[6][1])
for b, item in enumerate(F2_PLANS[f2_n], start=1):
    ch, items = F2_BARS[item] if isinstance(item, int) else (item[0], F2_BARS[item[1]][1])
    t_b = T(g0, b, 1)
    pads.append((t_b - 0.15, t_b + BAR, ch, 1.0, 1.2))
    if b % 2:                                   # the low string every other bar
        strs.append((t_b, ROOT[ch], .55))
    mel(g0, b, items)
    motion = b >= 5
    osti(g0, b, ch, [1.5, 2, 2.5, 3.5, 4, 4.5] if motion else [1.5, 2.5, 3.5, 4.5], .27 if motion else .30)
    if motion:                                  # very quiet gourd shaker
        for e in range(8):
            shk.append((T(g0, b, 1 + e * 0.5), .55 if e % 2 else .32))
fer = T(g0, f2_n + 1, 1)                        # the held chord after "judges every guess"
pads.append((fer - 0.15, NSTART["N11"] + 0.3, C, 1.0, 0.6))
strs.append((fer, 36, .5))
kal.append((fer, NOTE["C5"], .45, "mel"))
kal.append((fer + 0.03, NOTE["E5"], .40, "mel"))
kal.append((fer + 0.02, NOTE["G4"], .33, "osti"))

# Cue F3: the close (N11). The last call; out before K8.
h0 = NSTART["N11"]
pads.append((h0 - 0.3, KSLOT["K8"][0] + 0.2, C, 0.9, 0.8))
strs.append((h0, 36, .5))
mel(h0, 1, [(1, "E5", .55), (1.5, "G5", .50), (2, "A5", .60), (3, "G5", .50), (3.5, "E5", .48)])
osti(h0, 1, C, [2.5, 4], .24)

# Cue G: end card. The final answer, under a 1.2 s fade.
k8 = KSLOT["K8"][1]
pads.append((k8, k8 + 2.3, C, 0.9, 0.3))
strs.append((k8 + 0.05, 36, .5))
kal.append((k8 + 0.05, NOTE["D5"], .45, "mel"))
kal.append((k8 + 0.50, NOTE["C5"], .42, "mel"))
kal.append((k8 + 0.95, NOTE["A4"], .38, "mel"))
kal.append((k8 + 0.97, NOTE["C5"], .36, "mel"))

# ------------------------------------------------------------------ render (streaming)
# House rule: no process over 500 MB. Notes are rendered one at a time into 4 s blocks,
# the reverb runs block by block, and every stem is written to disk as it goes.

hrng = np.random.default_rng(SEED + 1)        # humanisation, drawn once in score order


def humanise(tm: float, role: str, v: float) -> tuple[float, float]:
    j = float(np.clip(hrng.normal(0, 0.011), -0.026, 0.026))
    if role == "mel":
        j += 0.012                     # the melody sits a hair behind the beat
    v = float(np.clip(v * (1 + hrng.normal(0, 0.08)), 0.05, 1.0))
    return tm + j, v


def tine_pan(midi: int) -> float:
    """Kalimba layout: low tines in the middle, rising tines alternate sides."""
    order = midi - 60
    side = -1 if (order // 2) % 2 == 0 else 1
    return float(np.clip(side * (0.12 + abs(order) * 0.012), -0.45, 0.45))


def open_air_ir(seconds: float = 2.6) -> np.ndarray:
    """Night, open air: sparse early reflections (ground, trunk), two far echoes
    off distant ground, and a dark diffuse tail (T60 lows 2.0 s, mids 1.6, highs 0.5)."""
    r = np.random.default_rng(SEED + 7)
    m = n(seconds)
    t = np.arange(m) / SR
    ir = np.zeros((m, 2))
    for ch in range(2):
        noise = r.normal(0, 1, m)
        lo = signal.sosfilt(signal.butter(2, 400, "lowpass", fs=SR, output="sos"), noise)
        mid = signal.sosfilt(signal.butter(2, [400, 3000], "bandpass", fs=SR, output="sos"), noise)
        hi = signal.sosfilt(signal.butter(2, 3000, "highpass", fs=SR, output="sos"), noise)
        tail = (lo * np.exp(-6.91 * t / 2.0) + mid * np.exp(-6.91 * t / 1.6)
                + 0.5 * hi * np.exp(-6.91 * t / 0.5))
        tail *= (1 - np.exp(-t / 0.06))          # density builds slowly: no room
        tail[: n(0.018)] = 0
        ir[:, ch] = tail * 0.035
        for dt, g in ((0.0031, 0.55), (0.019 + ch * 0.004, 0.22), (0.047 - ch * 0.006, 0.12)):
            ir[n(dt), ch] += g
        for dt, g in ((0.21 + ch * 0.013, 0.09), (0.37 - ch * 0.02, 0.05), (0.55 + ch * 0.03, 0.025)):
            k = n(dt)
            blip = signal.sosfilt(signal.butter(2, 1800, "lowpass", fs=SR, output="sos"),
                                  np.r_[1.0, np.zeros(n(0.02))])
            ir[k:k + len(blip), ch] += g * blip
    ir /= np.sqrt((ir ** 2).sum(axis=0)).max()
    return ir.astype(np.float32)




def kal_len(midi):
    t60 = 2.2 * (523.25 / midi_hz(midi)) ** 0.35
    return n(min(t60 * 1.15, 4.2) + 0.05)


def build_events(kal_ev, str_ev, pad_ev, shk_ev):
    """-> sorted list of (start_sample, length, send, make) with `make()` -> stereo float32."""
    ev = []
    for tm, midi, v, role in sorted(kal_ev):
        tm, v = humanise(tm, role, v)
        ev.append((n(tm), kal_len(midi), 1.0, ("kal", midi, v)))
    for tm, midi, v in str_ev:
        tm, v = humanise(tm, "str", v)
        ev.append((n(tm), n(4.6), 0.6, ("str", midi, v)))
    for t0, t1, ch, v, att in pad_ev:
        ev.append((n(t0), n(t1 - t0 + 2.4), 0.45, ("pad", t0, t1, ch, v, att)))
    for tm, v in shk_ev:
        tm, v = humanise(tm, "shk", v)
        ev.append((n(tm), n(0.07), 0.6, ("shk", v)))
    ev.sort(key=lambda e: e[0])
    return ev


def make(idx: int, spec) -> np.ndarray:
    global rng
    rng = np.random.default_rng([SEED, idx])      # each note has its own seed
    kind = spec[0]
    if kind == "kal":
        _, midi, v = spec
        x = kalimba(midi, v)
        return pan_mono(x, tine_pan(midi))
    if kind == "str":
        _, midi, v = spec
        return pan_mono(low_string(midi, v), -0.1)
    if kind == "pad":
        _, t0, t1, ch, v, att = spec
        return pad(t0, t1, PADS[ch], v, attack=att)[1]
    _, v = spec
    return pan_mono(shaker(v), 0.35)


def render_stem(events, out_path, name, target=-16.0):
    """Render a music stem block by block (dry + open-air reverb), then normalise."""
    ir = open_air_ir()
    conv = StreamConv(ir)
    meter = LoudMeter()
    tmp = out_path + ".tmp.wav"
    cache = {}
    with sf.SoundFile(tmp, "w", SR, 2, "FLOAT") as f:
        for s0, s1 in blocks():
            m = s1 - s0
            dry = np.zeros((m, 2), np.float32)
            send = np.zeros((m, 2), np.float32)
            for i, (st, ln, w, spec) in enumerate(events):
                if st >= s1:
                    break
                if st + ln <= s0:
                    cache.pop(i, None)
                    continue
                if i not in cache:
                    cache[i] = make(i, spec)
                x = cache[i]
                a, b = max(s0, st), min(s1, st + len(x))
                if b > a:
                    seg = x[a - st: b - st]
                    dry[a - s0: b - s0] += seg
                    send[a - s0: b - s0] += w * seg
            out = dry + 0.42 * conv(send)                # about 18 % wet by energy
            meter.feed(out)
            f.write(out)
    lv = finish_stem(tmp, out_path, meter, target)
    save_levels(name, lv)
    return lv


def sparse_score():
    """For under the calls only if ever wanted: pads and one low tine every two bars."""
    k, s, p = [], [], []
    cyc = [C, AM7, FMAJ9, G6SUS]
    t0, i = 0.0, 0
    while t0 < FILM:
        ch = cyc[i % 4]
        p.append((t0, t0 + 2 * BAR, ch, 0.7, 2.5))
        k.append((t0 + 0.05, OSTI[ch][0], 0.28, "osti"))
        if i % 2 == 0:
            s.append((t0, ROOT[ch], 0.3))
        t0 += 2 * BAR
        i += 1
    return k, s, p, []




# ------------------------------------------------------------------ ambience (streaming)

def cricket_pulses(seed: int, voices, length: int):
    """Per cricket: (carrier, pan, starts[], amps[]) for every 16 ms pulse of every chirp."""
    r = np.random.default_rng(seed)
    out = []
    for carrier, level, pan in voices:
        starts, amps = [], []
        t = r.uniform(0, 0.6)
        singing = True
        next_switch = r.uniform(8, 25)
        period = r.uniform(0.42, 0.62)
        pulses = int(r.integers(3, 5))
        while t < length / SR:
            if t > next_switch:
                singing = not singing if r.random() < 0.35 else singing
                next_switch = t + r.uniform(6, 22)
            if singing:
                a = level * r.uniform(0.75, 1.0)
                for k in range(pulses):
                    starts.append(n(t + k * 0.034 + r.normal(0, 0.0015)))
                    amps.append(a * (1 - 0.12 * k))
            t += period * (1 + r.normal(0, 0.03))
        out.append((carrier, pan, np.array(starts), np.array(amps)))
    return out


def crickets_block(crk, s0, s1):
    m = s1 - s0
    out = np.zeros((m, 2), np.float32)
    pulse = np.hanning(n(0.016)).astype(np.float32)
    P = len(pulse)
    for carrier, pan, starts, amps in crk:
        gate = np.zeros(m + P, np.float32)
        sel = np.nonzero((starts < s1) & (starts + P > s0))[0]
        for j in sel:
            o = starts[j] - s0
            lo = max(0, -o)
            gate[o + lo: o + P] += amps[j] * pulse[lo:]
        gate = gate[:m]
        idx = np.nonzero(gate)[0]
        if not len(idx):
            continue
        tt = (s0 + idx) / SR
        ph = 2 * np.pi * carrier * tt - (25.0 / 31.0) * np.cos(2 * np.pi * 31 * tt)
        sig = np.zeros(m, np.float32)
        sig[idx] = ((np.sin(ph) + 0.08 * np.sin(2 * ph)) * gate[idx]).astype(np.float32)
        a = (pan + 1.0) * np.pi / 4.0
        out[:, 0] += sig * np.cos(a)
        out[:, 1] += sig * np.sin(a)
    return out


def gust_curve(seed: int, length: int):
    r = np.random.default_rng(seed)
    ctrl = r.normal(0, 1, length // 4800 + 2)
    ctrl = np.convolve(ctrl, np.hanning(51) / np.hanning(51).sum(), mode="same")
    ctrl /= ctrl.std() + 1e-9
    return 0.5 + 0.5 * np.tanh(ctrl * 1.2)            # one value every 0.1 s


def main():
    print("title downbeat at %.3f s" % TITLE_T)
    print("bed: score has", len(kal), "tines,", len(strs), "strings,", len(pads), "pads,", len(shk), "shakes")
    st = os.path.join(HERE, "stems")
    os.makedirs(st, exist_ok=True)
    print("bed-full", render_stem(build_events(kal, strs, pads, shk), os.path.join(st, "bed-full.flac"), "bed-full"))
    if "--sparse" in sys.argv or not os.path.exists(os.path.join(st, "bed-sparse.flac")):
        print("bed-sparse", render_stem(build_events(*sparse_score()), os.path.join(st, "bed-sparse.flac"), "bed-sparse"))
    print("peak memory so far: %.0f MB" % peak_mb())

    # night: crickets (with the open-air reverb) and a far wind
    ir = open_air_ir()
    conv = StreamConv(ir)
    crk = cricket_pulses(SEED + 11, [(4400, 1.0, -0.55), (4700, 0.7, 0.35), (5100, 0.5, 0.7),
                                      (4550, 0.25, -0.1)], LEN)
    gust = [gust_curve(SEED + 20 + c, LEN) for c in range(2)]
    wrng = [np.random.default_rng(SEED + 30 + c) for c in range(2)]
    wbp = [StreamSOS("bandpass", [140, 650], 2, 1) for _ in range(2)]
    hp = StreamSOS("highpass", 120, 2, 2)
    meter = LoudMeter()
    out = os.path.join(st, "amb-night.flac")
    with sf.SoundFile(out + ".tmp.wav", "w", SR, 2, "FLOAT") as f:
        for s0, s1 in blocks():
            cr = crickets_block(crk, s0, s1)
            x = 0.8 * cr + 0.5 * conv(cr)
            for c in range(2):
                w = wbp[c](wrng[c].normal(0, 1, s1 - s0).astype(np.float32))
                g = np.interp(np.arange(s0, s1), np.arange(len(gust[c])) * 4800, gust[c])
                x[:, c] += 0.9 * w * g
            x = hp(x)
            meter.feed(x)
            f.write(x)
    lv = finish_stem(out + ".tmp.wav", out, meter, -20.0)
    save_levels("amb-night", lv)
    print("amb-night", lv)

    # the caller's room: brown-noise room tone and far crickets through a wall
    conv2 = StreamConv(ir)
    far = cricket_pulses(SEED + 14, [(4450, 0.6, -0.3), (4900, 0.4, 0.4)], LEN)
    brng = [np.random.default_rng(SEED + 40 + c) for c in range(2)]
    last = [0.0, 0.0]
    hp25 = [StreamSOS("highpass", 25, 1, 1) for _ in range(2)]
    lp260 = [StreamSOS("lowpass", 260, 2, 1) for _ in range(2)]
    lp38 = StreamSOS("lowpass", 3800, 2, 2)
    scale = None
    meter = LoudMeter()
    out = os.path.join(st, "amb-room.flac")
    with sf.SoundFile(out + ".tmp.wav", "w", SR, 2, "FLOAT") as f:
        for s0, s1 in blocks():
            tone = np.zeros((s1 - s0, 2), np.float32)
            for c in range(2):
                b = last[c] + np.cumsum(brng[c].normal(0, 1, s1 - s0))
                last[c] = float(b[-1])
                tone[:, c] = lp260[c](hp25[c](b.astype(np.float32)))
            if scale is None:                        # fixed from the first block
                scale = 0.25 / (np.sqrt(np.mean(tone ** 2)) + 1e-9)
            fc = lp38(crickets_block(far, s0, s1))
            x = tone * scale * undb(-6) + 0.18 * conv2(fc)
            meter.feed(x)
            f.write(x)
    lv = finish_stem(out + ".tmp.wav", out, meter, -20.0)
    save_levels("amb-room", lv)
    print("amb-room", lv)
    print("peak memory: %.0f MB" % peak_mb())


if __name__ == "__main__":
    main()
