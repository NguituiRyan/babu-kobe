"""Re-voice narration lines with the local Kokoro TTS, inside the house memory rule.

Same voice and settings as every other line in the film: Kokoro-82M (kokoro-v1.0.onnx,
the model `npx hyperframes tts` uses from ~/.cache/hyperframes/tts), voice af_heart,
speed 0.9, language en-us, the same synthesis call (`Kokoro.create`) and the same
long-text retry split as hyperframes' synth-v4.py. The only difference: the ONNX
session is opened lean (no memory arena, no memory-pattern buffers), the process sits in
a Windows job object whose commit limit is 490 MiB (an allocation past it fails rather
than the process growing), and a watchdog stops it past 500 MB (house rule, 22-23 Dec).
--lean=1 also turns off weight pre-packing; --lean=2 also keeps graph optimisation basic.

Usage (Python 3.12, which has kokoro-onnx):
  python kokoro_lean.py [--lean=0|1|2] <text.txt> <out.wav> [<text.txt> <out.wav> ...]
Prints each file's duration and the process's peak memory.
"""
from __future__ import annotations

import inspect
import json
import os
import shutil
import sys
import tempfile
import threading
import time

import psutil

LIMIT_MB = 500.0
CAP_MIB = 490          # hard cap on this process's committed memory (Windows job object)


def hard_cap(mib: int):
    """Put this process in a job whose per-process commit limit is `mib` MiB, so an allocation
    past it fails instead of the process growing past the house limit. Returns the job handle."""
    if os.name != "nt":
        return None
    import ctypes
    from ctypes import wintypes as w

    class IO(ctypes.Structure):
        _fields_ = [(f, ctypes.c_ulonglong) for f in ("r", "w", "o", "rb", "wb", "ob")]

    class BASIC(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_longlong), ("PerJobUserTimeLimit", ctypes.c_longlong),
                    ("LimitFlags", w.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", w.DWORD),
                    ("Affinity", ctypes.c_size_t), ("PriorityClass", w.DWORD), ("SchedulingClass", w.DWORD)]

    class EXT(ctypes.Structure):
        _fields_ = [("Basic", BASIC), ("Io", IO), ("ProcessMemoryLimit", ctypes.c_size_t),
                    ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
                    ("PeakJobMemoryUsed", ctypes.c_size_t)]

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateJobObjectW.restype = w.HANDLE
    k32.GetCurrentProcess.restype = w.HANDLE
    job = k32.CreateJobObjectW(None, None)
    info = EXT()
    info.Basic.LimitFlags = 0x100                      # JOB_OBJECT_LIMIT_PROCESS_MEMORY
    info.ProcessMemoryLimit = mib * 2 ** 20
    if not k32.SetInformationJobObject(w.HANDLE(job), 9, ctypes.byref(info), ctypes.sizeof(info)):
        raise OSError(ctypes.get_last_error(), "SetInformationJobObject")
    if not k32.AssignProcessToJobObject(w.HANDLE(job), w.HANDLE(k32.GetCurrentProcess())):
        raise OSError(ctypes.get_last_error(), "AssignProcessToJobObject")

    def peak_mib():
        q = EXT()
        k32.QueryInformationJobObject(w.HANDLE(job), 9, ctypes.byref(q), ctypes.sizeof(q), None)
        return q.PeakProcessMemoryUsed / 2 ** 20
    return peak_mib


job_peak = hard_cap(CAP_MIB)
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "hyperframes", "tts")
MODEL = os.path.join(CACHE, "models", "kokoro-v1.0.onnx")
VOICES = os.path.join(CACHE, "voices", "voices-v1.0.bin")
VOICE, SPEED, LANG = "af_heart", 0.9, "en-us"

proc = psutil.Process()
peak = {"wset": 0.0, "private": 0.0}


def watchdog():
    while True:
        mi = proc.memory_info()
        w = getattr(mi, "peak_wset", mi.rss) / 2 ** 20
        p = getattr(mi, "private", getattr(mi, "vms", 0)) / 2 ** 20
        peak["wset"] = max(peak["wset"], w)
        peak["private"] = max(peak["private"], p)
        if mi.rss / 2 ** 20 > LIMIT_MB or p > LIMIT_MB:
            print(json.dumps({"aborted": True, "rss_mb": round(mi.rss / 2 ** 20), "private_mb": round(p)}), flush=True)
            os._exit(3)
        time.sleep(0.05)


threading.Thread(target=watchdog, daemon=True).start()

import onnxruntime as rt          # noqa: E402
import kokoro_onnx                # noqa: E402
import soundfile as sf            # noqa: E402


def espeak_config():
    """As synth-v4.py: espeak-ng data on a short path on Windows."""
    if os.name != "nt" or "espeak_config" not in inspect.signature(kokoro_onnx.Kokoro.from_session).parameters:
        return {}
    import espeakng_loader
    from kokoro_onnx.config import EspeakConfig
    source = espeakng_loader.get_data_path()
    if len(source) < 200:
        return {}
    target = os.path.join(tempfile.gettempdir(), "hyperframes-espeak-ng-data")
    if not os.path.isdir(target):
        staging = target + "." + str(os.getpid())
        shutil.copytree(source, staging)
        try:
            os.rename(staging, target)
        except OSError:
            shutil.rmtree(staging, ignore_errors=True)
    return {"espeak_config": EspeakConfig(data_path=target)}


def split_for_retry(value):
    midpoint = len(value) // 2
    bounds = [i + 1 for i, c in enumerate(value) if (c in "。！？!?\n" or c.isspace()) and 0 < i < len(value) - 1]
    at = min(bounds, key=lambda i: abs(i - midpoint)) if bounds else midpoint
    return value[:at], value[at:]


def synth(model, value):
    try:
        return model.create(value, voice=VOICE, speed=SPEED, lang=LANG)
    except IndexError as e:
        if "out of bounds for axis 0 with size 510" not in str(e) or len(value) < 2:
            raise
        a, b = split_for_retry(value)
        sa, ra = synth(model, a)
        sb, rb = synth(model, b)
        assert ra == rb
        return list(sa) + list(sb), ra


def report(tag):
    out = {tag: True, "peak_working_set_mb": round(peak["wset"]), "peak_private_mb": round(peak["private"])}
    if job_peak:
        out["peak_commit_mib_job"] = round(job_peak())
    print(json.dumps(out), flush=True)


def main(argv):
    lean = 0
    if argv and argv[0].startswith("--lean="):
        lean, argv = int(argv[0].split("=")[1]), argv[1:]
    pairs = list(zip(argv[0::2], argv[1::2]))
    so = rt.SessionOptions()
    so.enable_cpu_mem_arena = False
    so.enable_mem_pattern = False
    so.intra_op_num_threads = 4
    if lean >= 1:                      # no pre-packed weight copies
        so.add_session_config_entry("session.disable_prepacking", "1")
    if lean >= 2:                      # basic graph optimisations only (fewer folded copies)
        so.graph_optimization_level = rt.GraphOptimizationLevel.ORT_ENABLE_BASIC
    sess = rt.InferenceSession(MODEL, so, providers=["CPUExecutionProvider"])
    report("model_loaded")
    model = kokoro_onnx.Kokoro.from_session(sess, VOICES, **espeak_config())
    for txt, out in pairs:
        with open(txt, encoding="utf-8") as f:
            text = f.read().strip()
        samples, rate = synth(model, text)
        sf.write(out, samples, rate)
        print(json.dumps({"out": out, "sampleRate": rate, "durationSeconds": round(len(samples) / rate, 3)}), flush=True)
    time.sleep(0.1)
    report("done")


if __name__ == "__main__":
    main(sys.argv[1:])
