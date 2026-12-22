"""The laptop night for Babu Kobe's Blender kits (STORYBOARD.md, '3D scene specs'; how to run: RENDER-NIGHT.md).

    python film/blender/render_night.py                 # look test (~15 min), then the queue in Cycles, stop by 07:45
    python film/blender/render_night.py --test-only     # just the look test and its side-by-side sheets
    python film/blender/render_night.py --skip-test --flames eevee   # the queue, flame loops F/CF/LF in EEVEE
    python film/blender/render_night.py --only w4,f     # some items;  --from c1  starts the queue there
    python film/blender/render_night.py --dry           # print the plan and the time estimate, run nothing

Run from the repository root (the folder that holds film/). One Blender process at a time. Each item: kit.py renders
the EXR(s) -> regrade.py makes the graded variants (WebP stills, or PNG frames) -> ffmpeg encodes clips to WebM VP9
with alpha. Finished items are skipped on a re-run (a clip resumes at its first missing frame), so a stopped night
just runs again. An item is not started if its estimate would end after --stop (07:45); one that overruns is stopped
at --hard (07:58). Every item's time goes to film/blender/logs/night-<date>.md and .json.
"""
import argparse, datetime as dt, glob, json, os, shutil, subprocess, sys, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
BL = os.path.join(ROOT, "film", "blender")
OUT = os.path.join(BL, "out")
ASSETS = os.path.join(ROOT, "film", "hf", "assets", "3d")
KITDIR = {"w": "kit-w", "c": "kit-c", "dt": "kit-d", "dw": "kit-d", "r": "kit-r", "rl": "kit-r"}

# name, estimated seconds per frame (the storyboard's upper figures), frames, variants, clips (name, first, last)
WV = "dusk,night,fire-lo,fire-hi"; FV = "dusk,fire-lo,fire-hi"; RV = "dusk,ring,phone"
TEST = [("lt-w", 120, 1, "dusk", None), ("lt-wfire", 120, 1, "dusk", None), ("lt-wkobe", 120, 1, "dusk", None), ("lt-f", 30, 1, "dusk", None)]
QUEUE = [
    ("w1", 60, 1, "dusk,night", None), ("w2", 60, 1, "dusk,night", None),
    *[(f"w{i}", 720, 1, WV, None) for i in range(3, 9)],
    ("f", 45, 60, "dusk,night", [("flames", 1, 60)]),
    ("wk", 50, 60, "dusk,night", [("lift", 1, 24), ("withdraw", 25, 60)]),
    ("c1", 720, 1, FV, None), ("c2", 720, 1, FV, None),
    ("cf", 40, 60, "dusk", [("flames", 1, 60)]),
    ("ck", 80, 42, "dusk", [("turn", 1, 36), ("blink", 37, 42)]),
    ("r1", 720, 1, RV, None), ("r2", 720, 1, RV, None), ("r3", 720, 1, RV, None), ("r4", 720, 1, "asis", None),
    ("rl1", 720, 1, "dusk", None),
    ("lf", 25, 30, "asis", [("lampflame", 1, 30)]),
]
FLAME_ITEMS = {"f", "cf", "lf"}


def blender():
    for p in (os.environ.get("BLENDER"), r"C:\Program Files\Blender Foundation\Blender 5.0\blender.exe", shutil.which("blender")):
        if p and os.path.exists(p): return p
    sys.exit("NIGHT: Blender not found; set BLENDER to blender.exe")


def at(hhmm, start):
    """The next occurrence of hh:mm after the night's start (07:45 is tomorrow morning when started at 22:00)."""
    h, m = (int(x) for x in hhmm.split(":")); t = start.replace(hour=h, minute=m, second=0, microsecond=0)
    return t if t > start else t + dt.timedelta(days=1)


class Log:
    def __init__(s, start):
        os.makedirs(os.path.join(BL, "logs"), exist_ok=True)
        s.md = os.path.join(BL, "logs", f"night-{start:%Y%m%d}.md"); s.js = s.md[:-3] + ".json"; s.rows = []
        if not os.path.exists(s.md):
            open(s.md, "w", encoding="utf-8").write(f"# Blender night {start:%a %d %b %Y}\n\n| Time | Item | Engine | Frames | Render s | s/frame | Regrade s | Status |\n|---|---|---|---|---|---|---|---|\n")
    def row(s, **r):
        s.rows.append(r)
        with open(s.md, "a", encoding="utf-8") as f:
            f.write(f"| {dt.datetime.now():%H:%M} | {r['item']} | {r.get('engine', '')} | {r.get('frames', '')} | {r.get('render', 0):.0f} | {r.get('spf', 0):.1f} | {r.get('regrade', 0):.0f} | {r['status']} |\n")
        old = json.load(open(s.js)) if os.path.exists(s.js) else []
        json.dump(old + [r], open(s.js, "w"), indent=1)
    def note(s, text):
        with open(s.md, "a", encoding="utf-8") as f: f.write(f"\n{text}\n\n")
        print("NIGHT:", text, flush=True)


def run(cmd, deadline, logf):
    """Run one process to completion or until the hard deadline (then stop it). Returns (exit code, seconds)."""
    t = time.time()
    with open(logf, "a", encoding="utf-8") as lf:
        lf.write(f"\n$ {' '.join(cmd)}\n"); lf.flush()
        p = subprocess.Popen(cmd, cwd=ROOT, stdout=lf, stderr=subprocess.STDOUT)
        try: code = p.wait(timeout=max(1, (deadline - dt.datetime.now()).total_seconds()))
        except subprocess.TimeoutExpired:
            p.kill(); p.wait(); code = "stopped at the hard deadline"
    return code, time.time() - t


def exr_count(item, eng):
    return len([f for f in glob.glob(os.path.join(OUT, "exr", item + eng, "*.exr")) if os.path.getsize(f) > 0])


def one(item, spf, frames, variants, clips, engine, a, log, hard, test=False):
    eng = "-ee" if engine == "EEVEE" else ""
    logf = os.path.join(BL, "logs", f"{item}{eng}.log")
    src = os.path.join(OUT, "exr", item + eng)
    for f in glob.glob(os.path.join(src, "*.exr")):
        if os.path.getsize(f) == 0: os.remove(f)                           # a frame cut off mid-write
    have = exr_count(item, eng); r_s = 0.0
    if have < frames:
        cmd = [blender(), "-b", "--factory-startup", "--python-exit-code", "1", "-P", os.path.join(BL, "kit.py"), "--",
               "--item", item, "--render", "--out", OUT, "--engine", engine] + (["--points", os.path.join(ASSETS, "kit-r")] if item == "r1" else [])
        code, r_s = run(cmd, hard, logf)
        if code != 0:
            log.row(item=item, engine=engine, frames=f"{exr_count(item, eng)}/{frames}", render=r_s, status=f"render failed ({code}); see logs/{item}{eng}.log")
            return False, r_s
    done = exr_count(item, eng); spf_m = r_s / max(1, done - have) if done > have else 0.0
    # regrade: stills straight into the kit folders; clips to PNG frames, then WebM
    t = time.time(); info = json.load(open(glob.glob(os.path.join(src, "*-info.json"))[0]))
    still_dir = os.path.join(OUT, "looktest") if test else os.path.join(ASSETS, KITDIR[info["kit"]])
    cmd = [blender(), "-b", "--factory-startup", "--python-exit-code", "1", "-P", os.path.join(BL, "regrade.py"), "--",
           "--in", src, "--variants", variants,
           "--still-dir", still_dir, "--frames-dir", os.path.join(OUT, "png")]
    if test: cmd += ["--stem", f"{item}{eng}"]
    code, _ = run(cmd, hard, logf)
    if code != 0:
        log.row(item=item, engine=engine, frames=frames, render=r_s, spf=spf_m, status=f"regrade failed ({code}); see logs/{item}{eng}.log")
        return False, r_s
    if clips and not test:
        os.makedirs(os.path.join(ASSETS, "loops"), exist_ok=True)
        for var in variants.split(","):
            pdir = os.path.join(OUT, "png", f"{item}-{var}")
            for cname, f0, f1 in clips:
                suffix = "" if var in ("dusk", "asis") else f"-{var}"
                dst = os.path.join(ASSETS, "loops", f"{item}-{cname}{suffix}.webm")
                ff = ["ffmpeg", "-y", "-v", "error", "-framerate", "30", "-start_number", str(f0), "-i", os.path.join(pdir, "%04d.png"),
                      "-frames:v", str(f1 - f0 + 1), "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", "18", "-b:v", "0",
                      "-row-mt", "1", "-g", "10", "-auto-alt-ref", "0", dst]
                c2, _ = run(ff, hard, logf)
                if c2 != 0: log.note(f"ffmpeg failed for {dst} ({c2})")
        win = glob.glob(os.path.join(src, "*-info.json"))[0]
        shutil.copy(win, os.path.join(ASSETS, "loops", f"{item}-window.json"))
    log.row(item=item, engine=engine, frames=frames, render=r_s, spf=spf_m, regrade=time.time() - t, status="done")
    return True, r_s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--test-only", action="store_true"); ap.add_argument("--skip-test", action="store_true")
    ap.add_argument("--only", default=""); ap.add_argument("--from", dest="start_at", default="")
    ap.add_argument("--flames", default="cycles", choices=["cycles", "eevee"])
    ap.add_argument("--stop", default="07:45"); ap.add_argument("--hard", default="07:58")
    ap.add_argument("--dry", action="store_true")
    a = ap.parse_args()
    start = dt.datetime.now(); stop, hard = at(a.stop, start), at(a.hard, start)
    queue = QUEUE
    if a.only: keep = set(a.only.split(",")); queue = [q for q in QUEUE + TEST if q[0] in keep]
    if a.start_at: queue = queue[[q[0] for q in queue].index(a.start_at):]
    est = sum(q[1] * q[2] for q in queue) + 60 * len(queue)
    print(f"NIGHT: {len(queue)} items, about {est / 3600:.1f} h by the storyboard's upper estimates; stop {stop:%a %H:%M}, hard stop {hard:%H:%M}", flush=True)
    if a.dry:
        for q in queue: print(f"  {q[0]:5s} {q[2]:3d} frame(s) x {q[1]:4d} s  variants {q[3]}")
        return
    factor = 1.0; log = Log(start)
    if not a.skip_test and not a.only:
        log.note(f"Look test started {dt.datetime.now():%H:%M}: Cycles 128 and EEVEE 64 at 1920x1080 on kit W, plus a flame frame.")
        times = {}
        for engine in ("CYCLES", "EEVEE"):
            for q in TEST:
                ok, s = one(*q, engine=engine, a=a, log=log, hard=hard, test=True); times[(q[0], engine)] = s if ok else None
        sheet = os.path.join(OUT, "looktest")
        for q in TEST:                                                        # Cycles left, EEVEE right
            l, r = os.path.join(sheet, f"{q[0]}.webp"), os.path.join(sheet, f"{q[0]}-ee.webp")
            if os.path.exists(l) and os.path.exists(r):
                subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", l, "-i", r, "-filter_complex", "[0][1]hstack", "-q:v", "3", os.path.join(sheet, f"compare-{q[0]}.jpg")], cwd=ROOT)
        cy = times.get(("lt-w", "CYCLES"))
        if cy: factor = max(.5, cy / 120.0)
        log.note("Look test done. Seconds: " + ", ".join(f"{k[0]} {k[1]} {v:.0f}" if v else f"{k[0]} {k[1]} failed" for k, v in times.items())
                 + f". Speed factor against the estimates: {factor:.2f}. Side-by-side sheets: film/blender/out/looktest/compare-*.jpg (Cycles left, EEVEE right).")
        if a.test_only: return
    for item, spf, frames, variants, clips in queue:
        engine = "EEVEE" if (a.flames == "eevee" and item in FLAME_ITEMS) else "CYCLES"
        need = (spf * factor * max(0, frames - exr_count(item, "-ee" if engine == "EEVEE" else "")) + 60) * (0.4 if engine == "EEVEE" else 1.0)
        if dt.datetime.now() + dt.timedelta(seconds=need) > stop:
            log.row(item=item, engine=engine, frames=frames, status=f"left for the next night (needs ~{need / 60:.0f} min)"); continue
        one(item, spf, frames, variants, clips, engine, a, log, hard)
        if dt.datetime.now() >= hard: log.note("Hard stop reached."); break
    left = (stop - dt.datetime.now()).total_seconds() / 3600
    log.note(f"Queue finished {dt.datetime.now():%H:%M}; {max(0, left):.1f} h left before {a.stop}. "
             + ("At least 1.5 h left: the motion designer's round-0 draft render can run now (RENDER-NIGHT.md, step 5)." if left >= 1.5 else ""))


if __name__ == "__main__":
    main()
