"""Shared helpers for the Babu Kobe film audio scripts (numpy/scipy only).

Everything here is our own code, released with the repo (MIT).
"""
from __future__ import annotations

import os
import numpy as np
import soundfile as sf
from scipy import signal

SR = 48000
FILM = 167.667          # film length in seconds (5,030 frames at 30 fps)
FPS = 30
HERE = os.path.dirname(os.path.abspath(__file__))


def n(t: float) -> int:
    """Seconds -> samples."""
    return int(round(t * SR))


def db(x: float) -> float:
    return 20.0 * np.log10(max(x, 1e-12))


def undb(d: float) -> float:
    return 10.0 ** (d / 20.0)


def midi_hz(m: float) -> float:
    return 440.0 * 2.0 ** ((m - 69.0) / 12.0)


def sos(kind: str, freq, order: int = 2):
    return signal.butter(order, freq, btype=kind, fs=SR, output="sos")


def filt(x: np.ndarray, kind: str, freq, order: int = 2) -> np.ndarray:
    return signal.sosfilt(sos(kind, freq, order), x, axis=0).astype(np.float32)


def add(buf: np.ndarray, x: np.ndarray, at: int):
    """Mix x into buf starting at sample `at` (clipped to the buffer)."""
    if at >= len(buf):
        return
    if at < 0:
        x = x[-at:]
        at = 0
    m = min(len(x), len(buf) - at)
    if m > 0:
        buf[at:at + m] += x[:m]


def pan_mono(x: np.ndarray, p: float) -> np.ndarray:
    """Equal-power pan, p in [-1, 1] -> (N, 2)."""
    a = (p + 1.0) * np.pi / 4.0
    return np.stack([x * np.cos(a), x * np.sin(a)], axis=1).astype(np.float32)


def write(path: str, x: np.ndarray, subtype: str = "PCM_24"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sf.write(path, x, SR, subtype=subtype)


# ---------------------------------------------------------------- loudness
# ITU-R BS.1770-4 K-weighting at 48 kHz and gated integrated loudness.
_K1 = ([1.53512485958697, -2.69169618940638, 1.19839281085285],
       [1.0, -1.69065929318241, 0.73248077421585])
_K2 = ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])


def _kw(x: np.ndarray) -> np.ndarray:
    y = signal.lfilter(_K1[0], _K1[1], x, axis=0)
    return signal.lfilter(_K2[0], _K2[1], y, axis=0)


def lufs(x: np.ndarray) -> float:
    """Integrated loudness (LUFS) of a mono or (N, 2) signal at 48 kHz."""
    if x.ndim == 1:
        x = x[:, None]
    y = _kw(x.astype(np.float64))
    blk, hop = n(0.4), n(0.1)
    if len(y) < blk:
        return -70.0
    idx = np.arange(0, len(y) - blk + 1, hop)
    p2 = np.cumsum(np.concatenate([np.zeros((1, y.shape[1])), y ** 2]), axis=0)
    ms = (p2[idx + blk] - p2[idx]) / blk          # mean square per block, per channel
    z = ms.sum(axis=1)                             # channel weights are 1 for L/R
    lk = -0.691 + 10 * np.log10(np.maximum(z, 1e-15))
    g = z[lk > -70]
    if len(g) == 0:
        return -70.0
    rel = -0.691 + 10 * np.log10(g.mean()) - 10
    g2 = z[(lk > -70) & (lk > rel)]
    return float(-0.691 + 10 * np.log10(g2.mean()))


def true_peak_db(x: np.ndarray) -> float:
    """4x oversampled peak in dBFS."""
    if x.ndim == 1:
        x = x[:, None]
    up = signal.resample_poly(x, 4, 1, axis=0)
    return db(float(np.max(np.abs(up))))


def limit(x: np.ndarray, ceiling_db: float = -1.5, release: float = 0.08,
          look: float = 0.004) -> np.ndarray:
    """Look-ahead peak limiter on a 4x-oversampled detector (stereo-linked)."""
    from scipy.ndimage import minimum_filter1d
    if x.ndim == 1:
        x = x[:, None]
    c = undb(ceiling_db)
    L = len(x)
    up = np.abs(signal.resample_poly(x, 4, 1, axis=0)).max(axis=1)
    up = np.pad(up, (0, max(0, 4 * L - len(up))))[:4 * L]
    det = up.reshape(L, 4).max(axis=1)
    need = np.minimum(1.0, c / np.maximum(det, 1e-9))
    # control rate: 1 ms blocks; look-ahead/behind window so ramps start early
    B = SR // 1000
    nb = -(-L // B)
    need_b = np.pad(need, (0, nb * B - L), constant_values=1.0).reshape(nb, B).min(axis=1)
    k = max(1, int(round(look * 1000)))
    need_b = minimum_filter1d(need_b, size=2 * k + 1)
    rel = np.exp(-1.0 / (release * 1000.0))
    g = np.empty(nb)
    cur = 1.0
    for i in range(nb):
        t = need_b[i]
        cur = t if t < cur else t + (cur - t) * rel
        g[i] = cur
    centers = np.arange(nb) * B + B / 2.0
    gs = np.interp(np.arange(L), centers, g)
    return (x * gs[:, None]).astype(np.float32)


def env_ar(x: np.ndarray, attack: float, release: float) -> np.ndarray:
    """Peak-ish envelope follower (mono) with separate attack/release (vectorised approx)."""
    r = np.abs(x)
    # smooth with release, then a short attack smoothing
    a_r = np.exp(-1.0 / (release * SR))
    e = signal.lfilter([1 - a_r], [1, -a_r], r)
    from scipy.ndimage import maximum_filter1d
    e = maximum_filter1d(e, size=max(1, n(attack)))
    return e


def automation(points, length: int) -> np.ndarray:
    """Piecewise-linear gain lane from [(t_seconds, gain), ...] (sorted)."""
    t = np.array([p[0] for p in points], dtype=np.float64) * SR
    g = np.array([p[1] for p in points], dtype=np.float64)
    return np.interp(np.arange(length), t, g).astype(np.float32)


# ---------------------------------------------------------------- narration
NARRATION = [  # (id, file, film start in seconds): the storyboard's beat starts
    ("N01", "01-call-and-answer.wav", 8.0),
    ("N02", "02-in-the-story.wav", 17.3),
    ("N03", "03-choice.wav", 38.5),
    ("N04", "04-town.wav", 43.5),
    ("N05", "05-call-again.wav", 70.7),
    ("N06", "06-promise.wav", 92.5),
    ("N07", "07-character.wav", 105.5),
    ("N08", "08-privacy.wav", 119.6),
    ("N09", "09-why.wav", 128.6),
    ("N10", "10-how-built.wav", 140.4),
    ("N11", "11-close.wav", 159.3),
]
NARR_DIR = os.path.normpath(os.path.join(HERE, "..", "hf", "assets", "audio", "narration"))

# Real-call slots: silence in this mix; the real audio drops in at these times.
K_SLOTS = [  # (id, audio in, audio out)
    ("K1", 0.25, 8.0), ("K2", 20.5, 38.5), ("K3", 48.7, 70.7), ("K4", 73.0, 85.0),
    ("K5", 85.0, 91.0), ("K6", 94.5, 105.5), ("K7", 107.6, 119.6), ("K8", 163.2, 166.2),
]
NSTART = {nid: start for nid, _, start in NARRATION}
KSLOT = {k: (a, b) for k, a, b in K_SLOTS}


def speech_segments(x: np.ndarray, sr: int, floor_db: float = -38.0, min_gap: float = 0.11):
    """Voiced segments [(start, end), ...] in seconds from a mono clip, split at pauses >= min_gap."""
    hop, win = int(sr * 0.005), int(sr * 0.02)
    if x.ndim > 1:
        x = x.mean(axis=1)
    p = np.convolve(x.astype(np.float64) ** 2, np.ones(win) / win, mode="same")[::hop]
    d = 10 * np.log10(p + 1e-12)
    v = d > (d.max() + floor_db)
    segs, start, last_on = [], None, None
    for i, on in enumerate(v):
        t = i * hop / sr
        if on:
            if start is None:
                start = t
            elif last_on is not None and t - last_on > min_gap:
                segs.append((start, last_on))
                start = t
            last_on = t
    if start is not None:
        segs.append((start, last_on + hop / sr))
    return segs


def split_times(segs, pieces):
    """Choose cue boundaries at pauses: for text `pieces`, return [(start, end)] per piece."""
    if len(pieces) == 1 or len(segs) == 1:
        return [(segs[0][0], segs[-1][1])] if len(pieces) == 1 else None
    gaps = [(segs[i][1], segs[i + 1][0]) for i in range(len(segs) - 1)]
    total = segs[-1][1] - segs[0][0]
    chars = np.cumsum([len(p) for p in pieces])
    chosen, gi = [], 0
    for k in range(len(pieces) - 1):
        want = segs[0][0] + total * chars[k] / chars[-1]
        best = min(range(gi, len(gaps) - (len(pieces) - 2 - k)),
                   key=lambda j: abs((gaps[j][0] + gaps[j][1]) / 2 - want) - 0.3 * (gaps[j][1] - gaps[j][0]))
        chosen.append(best)
        gi = best + 1
    out, s = [], segs[0][0]
    for j in chosen:
        out.append((s, gaps[j][0]))
        s = gaps[j][1]
    out.append((s, segs[-1][1]))
    return out


# ---------------------------------------------------------------- streaming
# House rule (22-23 Dec): no local process over 500 MB. Everything long is made in
# short blocks, float32, and written to disk as it goes; nothing film-length is held.
BLOCK = n(4.0)          # 4 s blocks (a multiple of 48 samples, i.e. of 1 ms)
LEN_FILM = n(FILM)


def peak_mb() -> float:
    """This process's peak working set in MB (Windows), else current RSS."""
    try:
        import psutil
        mi = psutil.Process().memory_info()
        return getattr(mi, "peak_wset", mi.rss) / 2 ** 20
    except Exception:
        return -1.0


class StreamSOS:
    """A Butterworth filter that keeps its state across blocks."""

    def __init__(self, kind: str, freq, order: int = 2, channels: int = 2):
        self.sos = sos(kind, freq, order)
        self.ch = channels
        self.zi = None

    def __call__(self, x: np.ndarray) -> np.ndarray:
        x2 = x if x.ndim == 2 else x[:, None]
        if self.zi is None:
            self.zi = np.zeros((self.sos.shape[0], 2, x2.shape[1]))
        y, self.zi = signal.sosfilt(self.sos, x2, axis=0, zi=self.zi)
        y = y.astype(np.float32)
        return y if x.ndim == 2 else y[:, 0]


class StreamConv:
    """Block convolution (overlap-add) with a stereo impulse response."""

    def __init__(self, ir: np.ndarray):
        self.ir = ir
        self.tail = np.zeros((len(ir) - 1, ir.shape[1]), np.float64)

    def __call__(self, x: np.ndarray) -> np.ndarray:
        N = len(x)
        y = np.stack([signal.fftconvolve(x[:, c], self.ir[:, c]) for c in range(self.ir.shape[1])], 1)
        y[: len(self.tail)] += self.tail
        self.tail = y[N:].copy()
        return y[:N].astype(np.float32)


class LoudMeter:
    """Streaming ITU-R BS.1770-4 integrated loudness and sample peak."""

    def __init__(self, channels: int = 2):
        self.z1 = np.zeros((2, channels))
        self.z2 = np.zeros((2, channels))
        self.sub: list = []
        self.carry = np.zeros((0, channels))
        self.peak = 0.0

    def feed(self, x: np.ndarray):
        x = x if x.ndim == 2 else x[:, None]
        self.peak = max(self.peak, float(np.abs(x).max()) if len(x) else 0.0)
        y, self.z1 = signal.lfilter(_K1[0], _K1[1], x, axis=0, zi=self.z1)
        y, self.z2 = signal.lfilter(_K2[0], _K2[1], y, axis=0, zi=self.z2)
        y = np.concatenate([self.carry, y])
        h = n(0.1)
        k = len(y) // h
        if k:
            self.sub.extend((y[: k * h] ** 2).reshape(k, h, -1).sum(axis=(1, 2)).tolist())
        self.carry = y[k * h:]

    def lufs(self) -> float:
        s = np.array(self.sub)
        if len(s) < 4:
            return -70.0
        z = (s[:-3] + s[1:-2] + s[2:-1] + s[3:]) / n(0.4)
        lk = -0.691 + 10 * np.log10(np.maximum(z, 1e-15))
        g = z[lk > -70]
        if len(g) == 0:
            return -70.0
        rel = -0.691 + 10 * np.log10(g.mean()) - 10
        g2 = z[(lk > -70) & (lk > rel)]
        return float(-0.691 + 10 * np.log10(g2.mean()))


def blocks(length: int = LEN_FILM, size: int = BLOCK):
    for s0 in range(0, length, size):
        yield s0, min(length, s0 + size)


def finish_stem(tmp: str, out: str, meter: LoudMeter, target: float, headroom_db: float = -1.0,
                subtype: str = "PCM_24") -> dict:
    """Second pass: scale a float temp file to `target` LUFS (keeping `headroom_db` of
    peak headroom), write `out` block by block, delete the temp. Returns its levels."""
    L = meter.lufs()
    g = undb(target - L)
    if meter.peak * g > undb(headroom_db):
        g = undb(headroom_db) / meter.peak
    with sf.SoundFile(tmp) as src, sf.SoundFile(out, "w", SR, src.channels, subtype) as dst:
        while True:
            x = src.read(BLOCK, dtype="float32", always_2d=True)
            if not len(x):
                break
            dst.write(x * g)
    os.remove(tmp)
    return {"lufs": round(L + db(g), 2), "peak_dbfs": round(db(meter.peak * g), 2)}


def save_levels(name: str, levels: dict):
    """stems/levels.json: each stem's measured loudness, read by mix.py."""
    import json
    p = os.path.join(HERE, "stems", "levels.json")
    d = {}
    if os.path.exists(p):
        with open(p) as f:
            d = json.load(f)
    d[name] = levels
    with open(p, "w") as f:
        json.dump(d, f, indent=1)
