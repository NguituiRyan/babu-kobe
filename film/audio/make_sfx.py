"""Babu Kobe film: every sound effect, synthesised (no downloaded files).

Noise-based, no tonal chimes or dings. Seeded, so every run is identical.
Outputs (48 kHz FLAC):
  sfx/drum-low.flac            soft low drum, the film's one impact (title, 12.0)
  sfx/tock-1..3.flac           wooden tock, three takes (the 3D stone settles, 39.8)
  sfx/pop-1..3.flac            soft wood pops, three takes (tool chips, 144.9/146.6/148.2)
  sfx/scrape.flac              stone scrape (marks carve into the shell, 119.9)
  sfx/sand.flac                sand trickle (the three words crumble, ~122.4)
  sfx/wind-breath.flac         wind breath (the marks float away, 126.0)
  sfx/air-pass.flac            soft air pass, left to right and back (ember pulse, 150.3)
  sfx/ember-whoosh-1..3.flac   soft ember whoosh for the light-leak dissolves
  sfx/sparks-1..2.flac         a small burst of sparks off the fire
  sfx/click-1..2.flac          soft UI click (press and release) for silent cutaways
  stems/amb-fire.flac          the fire, full film length: low roar, hiss, crackles, snaps
No ringtone is made: the plan's only ring (shot 26, K6) is the real call audio.

Licence: original work for this film, released with the repo (MIT).
"""
from __future__ import annotations

import os
import sys
import numpy as np
from scipy import signal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import soundfile as sf
from lib_audio import (SR, FILM, HERE, n, filt, pan_mono, write, lufs, undb, blocks, StreamSOS,
                       LoudMeter, finish_stem, save_levels, peak_mb)

SEED = 2207
rng = np.random.default_rng(SEED)


def T(sec):
    return np.arange(n(sec)) / SR


def fade(x, a=0.002, r=0.02):
    x = x.copy()
    ka, kr = n(a), n(r)
    if ka:
        x[:ka] *= np.linspace(0, 1, ka)[:, None] if x.ndim == 2 else np.linspace(0, 1, ka)
    if kr:
        x[-kr:] *= np.linspace(1, 0, kr)[:, None] if x.ndim == 2 else np.linspace(1, 0, kr)
    return x


def norm_peak(x, peak_db=-3.0):
    return (x * undb(peak_db) / (np.abs(x).max() + 1e-12)).astype(np.float32)


def stereo(x, width=0.0, p=0.0):
    """Mono -> stereo with a little decorrelation (a 0.4 ms side delay)."""
    s = pan_mono(x.astype(np.float32), p)
    if width:
        d = n(0.0004)
        s[d:, 1] = (1 - width) * s[d:, 1] + width * s[:-d, 1]
    return s


def drum_low():
    t = T(1.6)
    f = 52 + 43 * np.exp(-t / 0.09)                       # pitch drops 95 -> 52 Hz
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.42)
    body += 0.25 * np.sin(1.59 * ph + 0.4) * np.exp(-t / 0.16)   # membrane mode
    felt = rng.normal(0, 1, len(t)) * np.exp(-t / 0.008)
    felt = signal.sosfilt(signal.butter(2, 700, "lowpass", fs=SR, output="sos"), felt)
    x = body + 0.35 * felt
    return stereo(fade(x, 0.0015, 0.2), 0.3)


def wood(f0, ratios, decays, amps, click=0.4, dur=0.35, drop=0.0):
    t = T(dur)
    x = np.zeros(len(t))
    for r, d, a in zip(ratios, decays, amps):
        f = f0 * r * (1 + drop * np.exp(-t / 0.01))
        x += a * np.sin(2 * np.pi * np.cumsum(f) / SR + rng.uniform(0, 6.28)) * np.exp(-t / d)
    c = rng.normal(0, 1, len(t)) * np.exp(-t / 0.0008)
    c = signal.sosfilt(signal.butter(2, 2500, "highpass", fs=SR, output="sos"), c)
    x += click * c
    return fade(x, 0.0008, 0.05)


def tock(i):
    f0 = [610, 560, 670][i]
    x = wood(f0, [1, 2.47 + 0.05 * i, 4.1 - 0.1 * i], [0.055, 0.03, 0.017], [1, 0.45, 0.2])
    x = signal.sosfilt(signal.butter(2, 180, "highpass", fs=SR, output="sos"), x)
    return stereo(x, 0.2, -0.05 + 0.05 * i)


def pop(i):
    f0 = [1020, 1180, 930][i]
    x = wood(f0, [1, 2.3 + 0.07 * i], [0.03, 0.014], [1, 0.35], click=0.25, dur=0.2, drop=0.06)
    return stereo(x, 0.2, [-0.15, 0.05, 0.2][i])


def scrape():
    dur = 0.8
    t = T(dur)
    noise = rng.normal(0, 1, len(t))
    # stick-slip friction: an irregular train of grabs at 90-220 Hz
    rate = 90 + 130 * rng.random(len(t) // 480 + 2)
    rate = np.interp(np.arange(len(t)), np.arange(len(rate)) * 480, rate)
    ph = np.cumsum(rate) / SR
    grab = (0.55 + 0.45 * np.maximum(0, np.sin(2 * np.pi * ph)) ** 3)
    x = noise * grab
    out = np.zeros(len(t))
    for fc, q, g in ((1150, 6, 1.0), (2450, 8, 0.6), (4100, 9, 0.3)):
        b, a = signal.iirpeak(fc, q, fs=SR)
        out += g * signal.lfilter(b, a, x)
    out += 0.15 * signal.sosfilt(signal.butter(2, [300, 900], "bandpass", fs=SR, output="sos"), x)
    env = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 0.8 * (1 - 0.4 * t / dur)
    return stereo(fade(out * env, 0.01, 0.08), 0.4, 0.05)


def sand():
    dur = 1.5
    L = n(dur)
    out = np.zeros(L)
    t = 0.0
    while t < dur - 0.01:
        dens = 50 + 450 * np.exp(-t / 0.35)              # grains per second, thinning out
        t += rng.exponential(1.0 / dens)
        k = n(rng.uniform(0.0002, 0.0009))
        s = n(t)
        if s + k < L:
            out[s:s + k] += rng.normal(0, 1, k) * rng.uniform(0.2, 1.0) ** 2
    out = signal.sosfilt(signal.butter(2, 2200, "highpass", fs=SR, output="sos"), out)
    tt = T(dur)
    hiss = rng.normal(0, 1, L) * np.exp(-tt / 0.4) * 0.08
    hiss = signal.sosfilt(signal.butter(2, [2500, 8000], "bandpass", fs=SR, output="sos"), hiss)
    x = out + hiss
    return stereo(fade(x, 0.005, 0.2), 0.6, 0.1)


def swept_noise(dur, f_lo, f_hi, peak_at=0.5, bw=1.2, seed_off=0, sweep_back=True):
    """Noise through a bandpass whose centre rises then falls; mono, raised-cos swell."""
    r = np.random.default_rng(SEED + 100 + seed_off)
    L = n(dur)
    x = r.normal(0, 1, L)
    out = np.zeros(L)
    blk = n(0.01)
    zi = None
    t = 0
    for s in range(0, L, blk):
        u = s / L
        if sweep_back:                       # rise to f_hi at peak_at, then fall back
            shape = (np.sin(np.pi / 2 * u / peak_at) if u < peak_at
                     else np.cos(np.pi / 2 * (u - peak_at) / (1 - peak_at)))
            c = f_lo + (f_hi - f_lo) * shape
        else:
            c = f_lo + (f_hi - f_lo) * u
        c = max(40.0, c)
        lo, hi = c / (2 ** (bw / 2)), min(c * (2 ** (bw / 2)), SR / 2 - 100)
        sos = signal.butter(2, [lo, hi], "bandpass", fs=SR, output="sos")
        if zi is None:
            zi = signal.sosfilt_zi(sos) * 0
        y, zi = signal.sosfilt(sos, x[s:s + blk], zi=zi)
        out[s:s + blk] = y
    tt = np.arange(L) / L
    env = np.where(tt < peak_at, np.sin(np.pi / 2 * tt / peak_at) ** 2,
                   np.cos(np.pi / 2 * (tt - peak_at) / (1 - peak_at)) ** 2)
    return out * env


def wind_breath():
    l = swept_noise(1.7, 260, 950, 0.45, 1.4, 1)
    r = swept_noise(1.7, 250, 900, 0.5, 1.4, 2)
    return fade(np.stack([l, r], 1), 0.01, 0.1).astype(np.float32)


def air_pass():
    x = swept_noise(0.75, 700, 3200, 0.45, 1.0, 3)
    t = np.linspace(0, 1, len(x))
    p = -0.7 + 1.4 * np.sin(np.pi * 0.5 * np.minimum(1, t / 0.6))        # left to right
    p = np.where(t > 0.6, 0.7 - 0.5 * (t - 0.6) / 0.4, p)                 # and a little back
    a = (p + 1) * np.pi / 4
    return fade(np.stack([x * np.cos(a), x * np.sin(a)], 1), 0.01, 0.06).astype(np.float32)


def ember_whoosh(i):
    dur = [0.95, 1.05, 0.9][i]
    l = swept_noise(dur, 180, 1300 + 150 * i, 0.47, 1.6, 10 + i)
    r = swept_noise(dur, 170, 1250 + 150 * i, 0.5, 1.6, 20 + i)
    x = np.stack([l, r], 1)
    x = signal.sosfilt(signal.butter(1, 4000, "lowpass", fs=SR, output="sos"), x, axis=0)
    x /= np.abs(x).max() + 1e-9
    # a few embers flick off in the second half
    L = len(x)
    for _ in range(6 + 2 * i):
        s = int(L * rng.uniform(0.35, 0.9))
        k = n(rng.uniform(0.0003, 0.001))
        c = rng.normal(0, 1, k) * 0.25
        x[s:s + k, int(rng.integers(0, 2))] += c
    return fade(x, 0.01, 0.12).astype(np.float32)


def crackle_burst(L, count, amp=(0.2, 1.0), width=(0.0002, 0.0008)):
    out = np.zeros(L)
    for _ in range(count):
        s = int(rng.uniform(0, 1) ** 1.6 * (L - 100))
        k = max(4, n(rng.uniform(*width)))
        out[s:s + k] += rng.normal(0, 1, k) * rng.uniform(*amp)
    return out


def sparks(i):
    dur = 0.6
    L = n(dur)
    x = crackle_burst(L, 14 + 6 * i, (0.1, 0.8), (0.0002, 0.0006))
    x = signal.sosfilt(signal.butter(2, 3500, "highpass", fs=SR, output="sos"), x)
    hiss = swept_noise(dur, 2500, 6000, 0.3, 1.0, 30 + i, sweep_back=False) * 0.15
    return stereo(fade(x + hiss, 0.002, 0.1), 0.6, -0.2 + 0.1 * i)


def click(i):
    L = n(0.12)
    x = np.zeros(L)
    for at, a in ((0.0, 1.0), (0.068 + 0.01 * i, 0.55)):          # press, release
        s = n(at)
        k = n(0.004)
        burst = rng.normal(0, 1, k) * np.exp(-np.arange(k) / (0.0007 * SR))
        x[s:s + k] += a * burst
    x = signal.sosfilt(signal.butter(2, [1800, 7000], "bandpass", fs=SR, output="sos"), x)
    b, a = signal.iirpeak(3100 + 300 * i, 5, fs=SR)
    x = 0.6 * x + 0.4 * signal.lfilter(b, a, x)
    return stereo(fade(x, 0.0005, 0.02), 0.0, 0.0)


def fire_events(r, length):
    """Crackles (~6 a second, heavy-tailed loudness) and the odd snapping log."""
    ev = []
    t = 0.0
    while t < length / SR:
        t += r.exponential(1 / 6.0)
        s = n(t)
        k = max(4, n(r.uniform(0.0004, 0.004)))
        a = r.pareto(2.5) * 0.12 + 0.03
        snap = (r.uniform(1400, 3200), r.uniform(0.2, 0.5)) if r.random() < 0.05 else None
        ev.append((s, k, a, snap))
    return ev


def fire_bed(out_path, length):
    """The fire for the whole film, made 4 s at a time: low roar, a little hiss,
    ~6 crackles a second, some snaps. Written to disk as it goes (house rule: < 500 MB)."""
    r = np.random.default_rng(SEED + 500)
    ev = fire_events(r, length)
    pan = r.uniform(-0.25, 0.1)
    rr = [np.random.default_rng(SEED + 510 + c) for c in range(3)]
    gust = []
    for c in range(2):
        ctrl = rr[c].normal(0, 1, length // 2400 + 2)
        ctrl = np.convolve(ctrl, np.hanning(15) / np.hanning(15).sum(), mode="same")
        ctrl /= ctrl.std() + 1e-9
        gust.append(0.6 + 0.4 * np.tanh(ctrl))
    lp = [StreamSOS("lowpass", 320, 2, 1) for _ in range(2)]
    hp40 = [StreamSOS("highpass", 40, 1, 1) for _ in range(2)]
    bph = StreamSOS("bandpass", [1500, 5000], 2, 1)
    hpc = StreamSOS("highpass", 1200, 2, 1)
    hp60 = StreamSOS("highpass", 60, 2, 2)
    erng = np.random.default_rng(SEED + 520)
    meter = LoudMeter()
    tmp = out_path + ".tmp.wav"
    with sf.SoundFile(tmp, "w", SR, 2, "FLOAT") as f:
        for s0, s1 in blocks(length):
            m = s1 - s0
            out = np.zeros((m, 2), np.float32)
            for c in range(2):
                b = hp40[c](lp[c](rr[c].normal(0, 1, m).astype(np.float32)))
                g = np.interp(np.arange(s0, s1), np.arange(len(gust[c])) * 2400, gust[c])
                out[:, c] = b * g * 2.2
            out += 0.05 * bph(rr[2].normal(0, 1, m).astype(np.float32))[:, None]
            cr = np.zeros(m + n(0.04), np.float32)
            sn = np.zeros(m + n(0.04), np.float32)
            for (s, k, a, snap) in ev:
                if s >= s1:
                    break
                if s < s0:
                    continue
                o = s - s0
                er = np.random.default_rng([SEED, s])          # each crackle has its own seed
                cr[o:o + k] += (er.normal(0, 1, k) * np.exp(-np.arange(k) / (k / 3))).astype(np.float32) * a
                if snap:
                    kk = n(0.03)
                    tt = np.arange(kk) / SR
                    sn[o:o + kk] += (np.sin(2 * np.pi * snap[0] * tt) * np.exp(-tt / 0.006) * snap[1]).astype(np.float32)
            # crackles that started in this block may ring 40 ms into the next: carry them
            if s0 > 0:
                cr[: len(carry_c)] += carry_c
                sn[: len(carry_s)] += carry_s
            carry_c, carry_s = cr[m:].copy(), sn[m:].copy()
            x = hpc(cr[:m]) + sn[:m]
            out[:, 0] += x * np.cos((pan + 1) * np.pi / 4)
            out[:, 1] += x * np.sin((pan + 1) * np.pi / 4)
            out = hp60(out)
            meter.feed(out)
            f.write(out)
    return finish_stem(tmp, out_path, meter, -20.0)


def main():
    d = os.path.join(HERE, "sfx")
    items = {"drum-low": drum_low(), "scrape": scrape(), "sand": sand(),
             "wind-breath": wind_breath(), "air-pass": air_pass()}
    for i in range(3):
        items[f"tock-{i + 1}"] = tock(i)
        items[f"pop-{i + 1}"] = pop(i)
        items[f"ember-whoosh-{i + 1}"] = ember_whoosh(i)
    for i in range(2):
        items[f"sparks-{i + 1}"] = sparks(i)
        items[f"click-{i + 1}"] = click(i)
    for name, x in items.items():
        x = norm_peak(x, -3.0)
        write(os.path.join(d, name + ".flac"), x)
        print("%-16s %.2f s" % (name, len(x) / SR))
    lv = fire_bed(os.path.join(HERE, "stems", "amb-fire.flac"), n(FILM))
    save_levels("amb-fire", lv)
    print("amb-fire", lv)
    print("peak memory: %.0f MB" % peak_mb())


if __name__ == "__main__":
    main()
