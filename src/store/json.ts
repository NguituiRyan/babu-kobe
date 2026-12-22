// Default storage: one JSON file under data/ (git-ignored). Writes are
// serialized and atomic (write a temp file, then rename), so a crash never
// leaves half a file. Good for local runs, tests and a single small server.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { lastHeardAt, normalizeMemory, stillToRing, type CallbackJob, type CallbackStatus, type CallerMemory, type Store } from "./types.ts";

interface FileShape {
  version: 1;
  callers: Record<string, CallerMemory>;
  callbacks: Record<string, CallbackJob>;
}

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryStore implements Store {
  readonly kind: "json" | "memory" = "memory";
  protected data: FileShape = { version: 1, callers: {}, callbacks: {} };

  async getMemory(key: string) {
    const m = this.data.callers[key];
    return m ? normalizeMemory(clone(m)) : null;
  }
  async saveMemory(memory: CallerMemory) {
    this.data.callers[memory.key] = clone(memory);
    await this.persist();
  }
  async deleteMemory(key: string) {
    delete this.data.callers[key];
    await this.persist();
  }
  async saveJob(job: CallbackJob) {
    this.data.callbacks[job.id] = clone(job);
    await this.persist();
  }
  async getJob(id: string) {
    const j = this.data.callbacks[id];
    return j ? clone(j) : null;
  }
  async dueJobs(nowIso: string) {
    const now = Date.parse(nowIso);
    return Object.values(this.data.callbacks)
      .filter((j) => j.status === "scheduled" && Date.parse(j.dueAt) <= now)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
      .map(clone);
  }
  async jobsFor(memoryKey: string) {
    return Object.values(this.data.callbacks)
      .filter((j) => j.memoryKey === memoryKey)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
      .map(clone);
  }
  async jobsWithStatus(status: CallbackStatus) {
    return Object.values(this.data.callbacks)
      .filter((j) => j.status === status)
      .map(clone);
  }
  async deleteJobsFor(memoryKey: string) {
    for (const [id, j] of Object.entries(this.data.callbacks)) if (j.memoryKey === memoryKey) delete this.data.callbacks[id];
    await this.persist();
  }
  async countScheduled() {
    return Object.values(this.data.callbacks).filter((j) => j.status === "scheduled").length;
  }
  async forgetIdle(cutoffIso: string) {
    const cutoff = Date.parse(cutoffIso);
    const waiting = new Set(Object.values(this.data.callbacks).filter(stillToRing).map((j) => j.memoryKey));
    const gone = new Set<string>();
    for (const [key, m] of Object.entries(this.data.callers)) {
      if (!waiting.has(key) && lastHeardAt(m) < cutoff) {
        delete this.data.callers[key];
        gone.add(key);
      }
    }
    let callbacks = 0;
    for (const [id, j] of Object.entries(this.data.callbacks)) {
      if (gone.has(j.memoryKey) || (!stillToRing(j) && Date.parse(j.updatedAt) < cutoff)) {
        delete this.data.callbacks[id];
        callbacks++;
      }
    }
    if (gone.size || callbacks) await this.persist();
    return { callers: gone.size, callbacks };
  }
  async close() {}
  protected async persist() {}
}

export class JsonFileStore extends MemoryStore {
  override readonly kind = "json" as const;
  private chain: Promise<void> = Promise.resolve();

  private constructor(private file: string) {
    super();
  }

  /**
   * Opens (or starts) the file. A missing or empty file starts empty. A file
   * that is not valid JSON is moved aside as `<file>.corrupt-<time>` and the
   * store starts empty, so one bad write never stops Kobe answering the phone.
   * Entries that do not look right are skipped; the rest are kept.
   */
  static async open(file: string): Promise<JsonFileStore> {
    const store = new JsonFileStore(path.resolve(file));
    let text: string;
    try {
      text = await readFile(store.file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return store;
      throw new Error(`Could not read ${file}: ${(err as Error).message}`);
    }
    if (!text.trim()) return store;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (err) {
      const aside = `${store.file}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      await rename(store.file, aside).catch(() => undefined);
      console.error(`[store] ${file} was not valid JSON (${(err as Error).message.slice(0, 80)}); moved it to ${path.basename(aside)} and started empty`);
      return store;
    }
    const shape = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof FileShape, unknown>>;
    const callers = isRecord(shape.callers) ? shape.callers : {};
    const callbacks = isRecord(shape.callbacks) ? shape.callbacks : {};
    let skipped = 0;
    for (const [k, v] of Object.entries(callers)) {
      if (isRecord(v) && typeof v.key === "string") store.data.callers[k] = v as unknown as CallerMemory;
      else skipped++;
    }
    for (const [k, v] of Object.entries(callbacks)) {
      if (isRecord(v) && typeof v.id === "string" && typeof v.memoryKey === "string" && typeof v.dueAt === "string" && typeof v.status === "string") store.data.callbacks[k] = v as unknown as CallbackJob;
      else skipped++;
    }
    if (skipped) console.warn(`[store] skipped ${skipped} damaged entr${skipped === 1 ? "y" : "ies"} in ${file}`);
    return store;
  }

  protected override persist(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 1);
    this.chain = this.chain.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await writeFile(tmp, snapshot, "utf8");
      // Windows can briefly lock the target (antivirus, indexer); retry a few times.
      for (let attempt = 0; ; attempt++) {
        try {
          await rename(tmp, this.file);
          return;
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (attempt >= 4 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw err;
          await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
        }
      }
    });
    this.chain = this.chain.catch((err) => console.error("[store] could not write memory file:", (err as Error).message));
    return this.chain;
  }

  override async close() {
    await this.chain;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
