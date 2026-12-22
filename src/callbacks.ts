// Scheduled callbacks: Kobe promises "I will call you back at seven", the job
// is saved, and when it is due this scheduler rings the caller. The clock is
// injectable so tests can jump ahead in time.

import { randomUUID } from "node:crypto";
import { config } from "./config.ts";
import type { Bus } from "./events.ts";
import { greetingFor, memoryView } from "./kobe/memory.ts";
import type { Dialer } from "./telephony.ts";
import type { CallbackJob, CallbackStatus, Lang, Store } from "./store/types.ts";

export interface SchedulerDeps {
  store: Store;
  bus: Bus;
  dialer: Dialer;
  clock: () => Date;
  /** How long a page may ring before the callback counts as missed (simulator only). */
  ringTimeoutMs?: number;
  /** A callback this late (say, the server was down) is dropped as missed instead of ringing out of the blue. */
  maxLatenessMs?: number;
}

export class CallbackScheduler {
  private timer: NodeJS.Timeout | null = null;
  private ringTimers = new Map<string, NodeJS.Timeout>();
  private ticking = false;

  constructor(private d: SchedulerDeps) {}

  /** Tidies up after a restart, rings anything due, then checks every `intervalMs`. */
  start(intervalMs = 5000) {
    this.stop();
    void this.recover()
      .then(() => this.tick())
      .catch((err) => console.error("[callbacks] could not recover after restart:", (err as Error).message));
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref?.();
  }

  /**
   * After a restart: a callback that was "ringing" lost its ring timer and its
   * call with the old process, so it is marked missed. Scheduled ones stay and
   * ring on time (or are dropped by tick() if they are now far too late).
   */
  async recover(): Promise<number> {
    let n = 0;
    for (const job of await this.d.store.jobsWithStatus("ringing")) {
      if (this.ringTimers.has(job.id)) continue;
      await this.setStatus(job, "missed");
      this.d.bus.emit(job.memoryKey, { type: "ring-stop", jobId: job.id, status: "missed" });
      n++;
    }
    if (n) console.log(`[callbacks] ${n} callback${n === 1 ? "" : "s"} that were ringing at shutdown marked missed`);
    return n;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const t of this.ringTimers.values()) clearTimeout(t);
    this.ringTimers.clear();
  }

  async pushMemory(key: string) {
    const [m, jobs] = await Promise.all([this.d.store.getMemory(key), this.d.store.jobsFor(key)]);
    this.d.bus.emit(key, { type: "memory", memory: memoryView(m, jobs) });
  }

  /** Saves a callback; any earlier pending callback for the same caller is replaced. */
  async schedule(input: { memoryKey: string; route: string; dueAt: Date; promise: string; lang: Lang; source: "kobe" | "page" }): Promise<CallbackJob> {
    if ((await this.d.store.countScheduled()) >= config.limits.maxPendingCallbacks) throw new Error("Too many callbacks are waiting; try again later.");
    await this.cancelFor(input.memoryKey, false);
    const now = this.d.clock().toISOString();
    const job: CallbackJob = {
      id: `cb_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      memoryKey: input.memoryKey,
      route: input.route,
      dueAt: input.dueAt.toISOString(),
      promise: input.promise.trim().replace(/[.!]+$/, ""),
      lang: input.lang,
      status: "scheduled",
      source: input.source,
      createdAt: now,
      updatedAt: now,
    };
    await this.d.store.saveJob(job);
    await this.pushMemory(job.memoryKey);
    return job;
  }

  async cancelFor(memoryKey: string, push = true): Promise<number> {
    let n = 0;
    for (const j of await this.d.store.jobsFor(memoryKey)) {
      if (j.status === "scheduled") {
        await this.setStatus(j, "cancelled");
        n++;
      }
    }
    if (push) await this.pushMemory(memoryKey);
    return n;
  }

  /** Rings every callback that is due. Returns how many were placed. */
  async tick(): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    let placed = 0;
    try {
      const now = this.d.clock();
      const late = this.d.maxLatenessMs ?? 15 * 60_000;
      for (const job of await this.d.store.dueJobs(now.toISOString())) {
        if (now.getTime() - Date.parse(job.dueAt) > late) {
          // Promised for much earlier (the server was down): don't ring a child out of the blue.
          await this.setStatus(job, "missed");
          console.warn(`[callbacks] ${job.id} was due at ${job.dueAt}, too long ago; dropped as missed`);
          await this.pushMemory(job.memoryKey);
          continue;
        }
        await this.ring(job);
        placed++;
      }
    } finally {
      this.ticking = false;
    }
    return placed;
  }

  private async ring(job: CallbackJob) {
    await this.setStatus(job, "ringing");
    const memory = await this.d.store.getMemory(job.memoryKey);
    // A callback greeting always says, in character, that a computer gives Kobe his voice.
    const greeting = memory ? greetingFor(memory, { returning: true, callback: job, lang: job.lang }) : greetingFor(null, { returning: false, callback: job, lang: job.lang });
    try {
      const r = await this.d.dialer.ring(job, greeting);
      if (r.sid) {
        job.callSid = r.sid;
        await this.d.store.saveJob(job);
      }
      // A simulated ring that nobody answers becomes "missed".
      const timeout = this.d.ringTimeoutMs ?? 60_000;
      const t = setTimeout(() => void this.expire(job.id), r.mode === "sim" ? timeout : 120_000);
      t.unref?.();
      this.ringTimers.set(job.id, t);
    } catch (err) {
      console.warn(`[callbacks] could not ring ${job.id}: ${(err as Error).message}`);
      await this.setStatus(job, "failed");
    }
    await this.pushMemory(job.memoryKey);
  }

  private async expire(id: string) {
    this.ringTimers.delete(id);
    const job = await this.d.store.getJob(id);
    if (job?.status !== "ringing") return;
    await this.setStatus(job, "missed");
    this.d.bus.emit(job.memoryKey, { type: "ring-stop", jobId: id, status: "missed" });
    await this.pushMemory(job.memoryKey);
  }

  /** The page (or phone) picked up. Returns the job if it was really ringing for this caller. */
  async answer(id: string, memoryKey: string): Promise<CallbackJob | null> {
    const job = await this.d.store.getJob(id);
    if (!job || job.memoryKey !== memoryKey || job.status !== "ringing") return null;
    const t = this.ringTimers.get(id);
    if (t) clearTimeout(t);
    this.ringTimers.delete(id);
    await this.setStatus(job, "answered");
    this.d.bus.emit(job.memoryKey, { type: "ring-stop", jobId: id, status: "answered" });
    await this.pushMemory(job.memoryKey);
    return job;
  }

  async decline(id: string, memoryKey: string) {
    const job = await this.d.store.getJob(id);
    if (!job || job.memoryKey !== memoryKey || job.status !== "ringing") return;
    await this.setStatus(job, "missed");
    this.d.bus.emit(job.memoryKey, { type: "ring-stop", jobId: id, status: "missed" });
    await this.pushMemory(job.memoryKey);
  }

  /** Twilio's status callback for an outbound callback call. */
  async callEnded(id: string, twilioStatus: string) {
    const job = await this.d.store.getJob(id);
    if (!job || job.status !== "ringing") return;
    const status: CallbackStatus = twilioStatus === "failed" ? "failed" : "missed";
    await this.setStatus(job, status);
    this.d.bus.emit(job.memoryKey, { type: "ring-stop", jobId: id, status });
    await this.pushMemory(job.memoryKey);
  }

  private async setStatus(job: CallbackJob, status: CallbackStatus) {
    job.status = status;
    job.updatedAt = this.d.clock().toISOString();
    await this.d.store.saveJob(job);
  }
}
