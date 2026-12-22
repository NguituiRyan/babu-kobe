import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { JsonFileStore, MemoryStore } from "../src/store/json.ts";
import { forgetIdleCallers, startRetention } from "../src/retention.ts";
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

/** Retention: 60 days without a call forgets a caller, phone or browser alike. */
async function exerciseRetention(store: Store) {
  const now = new Date("2026-12-21T15:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
  const caller = async (key: string, lastCallDaysAgo: number) => {
    const m = newMemory(key, new Date(daysAgo(lastCallDaysAgo + 30)));
    m.lastCallAt = daysAgo(lastCallDaysAgo);
    m.name = "Amani";
    await store.saveMemory(m);
  };
  await caller("phone:+254700000061", 61);
  await caller("visitor:old", 90);
  await caller("phone:+254700000059", 59);
  await caller("phone:+254700000070", 70);
  await store.saveJob({ ...job("cb_old_done", "phone:+254700000061", daysAgo(62), "answered"), updatedAt: daysAgo(62) });
  await store.saveJob({ ...job("cb_recent_done", "phone:+254700000059", daysAgo(59), "missed"), updatedAt: daysAgo(59) });
  // Someone with a callback still to ring is kept until it has rung.
  await store.saveJob({ ...job("cb_waiting", "phone:+254700000070", daysAgo(-1)), updatedAt: daysAgo(64) });

  const r = await forgetIdleCallers(store, 60, now);
  // A shared test database may hold other old rows; the file and memory stores hold only these.
  if (store.kind === "postgres") assert.ok(r.callers >= 2 && r.callbacks >= 1, JSON.stringify(r));
  else assert.deepEqual(r, { callers: 2, callbacks: 1 });
  assert.equal(await store.getMemory("phone:+254700000061"), null);
  assert.equal(await store.getMemory("visitor:old"), null);
  assert.equal((await store.jobsFor("phone:+254700000061")).length, 0);
  assert.equal((await store.getMemory("phone:+254700000059"))?.name, "Amani");
  assert.deepEqual((await store.jobsFor("phone:+254700000059")).map((j) => j.id), ["cb_recent_done"]);
  assert.equal((await store.getMemory("phone:+254700000070"))?.name, "Amani");
  for (const key of ["phone:+254700000059", "phone:+254700000070"]) {
    await store.deleteJobsFor(key);
    await store.deleteMemory(key);
  }
}

describe("storage", () => {
  it("in-memory store", async () => {
    await exercise(new MemoryStore());
  });

  it("retention forgets callers not heard from in 60 days, and their callbacks", async () => {
    await exerciseRetention(new MemoryStore());
    const file = path.join(dir, "retention.json");
    const s = await JsonFileStore.open(file);
    await exerciseRetention(s);
    await s.close();
    assert.doesNotMatch(readFileSync(file, "utf8"), /\+254700000061/, "gone from the file too");
  });

  it("retention runs at start-up, without waiting for the first day", async () => {
    const store = new MemoryStore();
    const m = newMemory("phone:+254700000099", new Date("2026-09-01T10:00:00Z"));
    m.lastCallAt = "2026-09-01T10:00:00.000Z";
    await store.saveMemory(m);
    const stop = startRetention(store, 60, () => new Date("2026-12-21T15:00:00Z"));
    for (let i = 0; i < 50 && (await store.getMemory(m.key)); i++) await new Promise((r) => setTimeout(r, 10));
    stop();
    assert.equal(await store.getMemory(m.key), null);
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

  it("an empty data file starts empty", async () => {
    const file = path.join(dir, "empty.json");
    writeFileSync(file, "");
    const s = await JsonFileStore.open(file);
    assert.equal(await s.getMemory("visitor:a"), null);
    await s.saveMemory(newMemory("visitor:a", new Date()));
    await s.close();
    assert.match(readFileSync(file, "utf8"), /visitor:a/);
  });

  it("a corrupt data file is moved aside and Kobe starts fresh instead of crashing", async () => {
    const sub = mkdtempSync(path.join(dir, "corrupt-"));
    const file = path.join(sub, "kobe.json");
    writeFileSync(file, '{"version":1,"callers":{"visitor:a":{"key":"visitor:a"');
    const s = await JsonFileStore.open(file);
    assert.equal(await s.getMemory("visitor:a"), null);
    assert.ok(readdirSync(sub).some((f) => f.startsWith("kobe.json.corrupt-")), "the broken file is kept for inspection");
    await s.saveMemory(newMemory("visitor:b", new Date()));
    await s.close();
    assert.match(readFileSync(file, "utf8"), /visitor:b/);
  });

  it("damaged entries are skipped and the good ones kept", async () => {
    const file = path.join(dir, "damaged.json");
    const good = newMemory("visitor:good", new Date());
    good.name = "Baraka";
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        callers: { "visitor:good": good, "visitor:bad": "oops", "visitor:worse": null },
        callbacks: { cb_ok: job("cb_ok", "visitor:good", "2026-12-21T15:02:00.000Z"), cb_bad: { id: 3 } },
      }),
    );
    const s = await JsonFileStore.open(file);
    assert.equal((await s.getMemory("visitor:good"))?.name, "Baraka");
    assert.equal(await s.getMemory("visitor:bad"), null);
    assert.deepEqual((await s.jobsFor("visitor:good")).map((j) => j.id), ["cb_ok"]);
    assert.equal((await s.jobsWithStatus("scheduled")).length, 1);
    await s.close();
  });

  it("Postgres store (only when TEST_DATABASE_URL is set)", { skip: !process.env.TEST_DATABASE_URL }, async () => {
    const { PostgresStore } = await import("../src/store/postgres.ts");
    const s = await PostgresStore.open(process.env.TEST_DATABASE_URL!);
    await s.deleteMemory("visitor:a");
    await s.deleteJobsFor("visitor:a");
    await s.deleteJobsFor("visitor:b");
    await exercise(s);
    await s.deleteJobsFor("visitor:b");
    await exerciseRetention(s);
    await s.close();
  });
});
