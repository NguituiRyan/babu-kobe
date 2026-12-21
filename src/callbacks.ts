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
}

export class CallbackScheduler {
  private timer: NodeJS.Timeout | null = null;
  private ringTimers = new Map<string, NodeJS.Timeout>();
  private ticking = false;

  constructor(private d: SchedulerDeps) {}

  start(intervalMs = 5000) {
    this.stop();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref?.();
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
      for (const job of await this.d.store.dueJobs(this.d.clock().toISOString())) {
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
