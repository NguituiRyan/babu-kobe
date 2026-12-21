import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { JsonFileStore, MemoryStore } from "../src/store/json.ts";
import { newMemory, type CallbackJob, type Store } from "../src/store/types.ts";

const dir = mkdtempSync(path.join(tmpdir(), "kobe-store-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const job = (id: string, key: string, dueAt: string, status: CallbackJob["status"] = "scheduled"): CallbackJob => ({
  id,
  memoryKey: key,
  route: "sim:abc",
  dueAt,
  promise: "tell you the next chapter",
  lang: "en",
  status,
  source: "kobe",
  createdAt: dueAt,
  updatedAt: dueAt,
});

async function exercise(store: Store) {
  const now = new Date("2026-12-21T15:00:00Z");
  assert.equal(await store.getMemory("visitor:a"), null);
  const m = newMemory("visitor:a", now);
  m.name = "Amani";
  m.townsWon.push("Kisumu");
  m.story.choices.path = "forest";
  await store.saveMemory(m);
  // Copies, not shared objects.
  m.name = "Changed";
  const got = await store.getMemory("visitor:a");
  assert.equal(got?.name, "Amani");
  assert.deepEqual(got?.townsWon, ["Kisumu"]);
  assert.equal(got?.story.choices.path, "forest");

  await store.saveJob(job("cb_1", "visitor:a", "2026-12-21T15:02:00.000Z"));
  await store.saveJob(job("cb_2", "visitor:a", "2026-12-21T16:00:00.000Z"));
  await store.saveJob(job("cb_3", "visitor:b", "2026-12-21T15:01:00.000Z", "cancelled"));
  assert.deepEqual((await store.dueJobs("2026-12-21T15:03:00.000Z")).map((j) => j.id), ["cb_1"]);
  assert.equal(await store.countScheduled(), 2);
  assert.equal((await store.jobsFor("visitor:a")).length, 2);
  await store.deleteJobsFor("visitor:a");
  assert.equal((await store.jobsFor("visitor:a")).length, 0);
  await store.deleteMemory("visitor:a");
  assert.equal(await store.getMemory("visitor:a"), null);
}

describe("storage", () => {
  it("in-memory store", async () => {
    await exercise(new MemoryStore());
  });

  it("JSON file store persists across reopen", async () => {
    const file = path.join(dir, "kobe.json");
    const s1 = await JsonFileStore.open(file);
    await exercise(s1);
    const m = newMemory("phone:+254700000001", new Date());
    m.name = "Wanjiru";
    await s1.saveMemory(m);
    await s1.close();
    assert.match(readFileSync(file, "utf8"), /Wanjiru/);
    const s2 = await JsonFileStore.open(file);
    assert.equal((await s2.getMemory("phone:+254700000001"))?.name, "Wanjiru");
    await s2.close();
  });

  it("Postgres store (only when TEST_DATABASE_URL is set)", { skip: !process.env.TEST_DATABASE_URL }, async () => {
    const { PostgresStore } = await import("../src/store/postgres.ts");
    const s = await PostgresStore.open(process.env.TEST_DATABASE_URL!);
    await s.deleteMemory("visitor:a");
    await s.deleteJobsFor("visitor:a");
    await s.deleteJobsFor("visitor:b");
    await exercise(s);
    await s.deleteJobsFor("visitor:b");
    await s.close();
  });
});
