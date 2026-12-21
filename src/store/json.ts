// Default storage: one JSON file under data/ (git-ignored). Writes are
// serialized and atomic (write a temp file, then rename), so a crash never
// leaves half a file. Good for local runs, tests and a single small server.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeMemory, type CallbackJob, type CallerMemory, type Store } from "./types.ts";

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
  async deleteJobsFor(memoryKey: string) {
    for (const [id, j] of Object.entries(this.data.callbacks)) if (j.memoryKey === memoryKey) delete this.data.callbacks[id];
    await this.persist();
  }
  async countScheduled() {
    return Object.values(this.data.callbacks).filter((j) => j.status === "scheduled").length;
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

  static async open(file: string): Promise<JsonFileStore> {
    const store = new JsonFileStore(path.resolve(file));
    try {
      const raw = JSON.parse(await readFile(store.file, "utf8")) as Partial<FileShape>;
      store.data = { version: 1, callers: raw.callers ?? {}, callbacks: raw.callbacks ?? {} };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`Could not read ${file}: ${(err as Error).message}`);
    }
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
