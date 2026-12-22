// Callbacks saved before a restart: due ones still ring, far-too-late ones are
// dropped cleanly, and ones that were ringing when the old process died are
// marked missed (their call and ring timer died with it).

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { CallbackScheduler } from "../src/callbacks.ts";
import { Bus } from "../src/events.ts";
import { JsonFileStore, MemoryStore } from "../src/store/json.ts";
import { newMemory, type CallbackJob } from "../src/store/types.ts";
import type { Dialer } from "../src/telephony.ts";

const dir = mkdtempSync(path.join(tmpdir(), "kobe-restart-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const job = (id: string, dueAt: string, status: CallbackJob["status"] = "scheduled"): CallbackJob => ({
  id,
  memoryKey: `visitor:${id}`,
  route: `sim:${id}`,
  dueAt,
  promise: "tell you the next chapter",
  lang: "en",
  status,
  source: "kobe",
  createdAt: dueAt,
  updatedAt: dueAt,
});

describe("callbacks across a restart", () => {
  it("rings what is due, drops what is far too late, and closes what was ringing", async () => {
    const file = path.join(dir, "kobe.json");
    const before = await JsonFileStore.open(file);
    await before.saveJob(job("due", "2026-12-21T15:00:00.000Z"));
    await before.saveJob(job("later", "2026-12-21T18:00:00.000Z"));
    await before.saveJob(job("stale", "2026-12-21T13:00:00.000Z"));
    await before.saveJob(job("ringing", "2026-12-21T14:58:00.000Z", "ringing"));
    await before.close();

    // The server comes back at 15:05.
    const store = await JsonFileStore.open(file);
    const rung: string[] = [];
    const dialer: Dialer = { ring: async (j) => (rung.push(j.id), { mode: "sim" }) };
    const now = new Date("2026-12-21T15:05:00Z");
    const scheduler = new CallbackScheduler({ store, bus: new Bus(), dialer, clock: () => now, ringTimeoutMs: 60_000 });
    assert.equal(await scheduler.recover(), 1);
    assert.equal(await scheduler.tick(), 1);
    assert.deepEqual(rung, ["due"]);
    const status = async (id: string) => (await store.getJob(id))!.status;
    assert.equal(await status("due"), "ringing");
    assert.equal(await status("later"), "scheduled");
    assert.equal(await status("stale"), "missed");
    assert.equal(await status("ringing"), "missed");
    scheduler.stop();
    await store.close();
  });

  it("the call a phone gets when a callback is due opens with Kobe's AI disclosure, in the caller's language", async () => {
    const store = new MemoryStore();
    const m = newMemory("phone:+254700000001", new Date("2026-12-20T18:00:00Z"), "sw");
    m.name = "Amani";
    m.calls = 1;
    await store.saveMemory(m);
    await store.saveJob({ ...job("phone", "2026-12-21T15:00:00.000Z"), memoryKey: m.key, route: "phone:+254700000001", lang: "sw" });
    const greetings: string[] = [];
    const scheduler = new CallbackScheduler({ store, bus: new Bus(), dialer: { ring: async (_j, g) => (greetings.push(g), { mode: "twilio", sid: "CA1" }) }, clock: () => new Date("2026-12-21T15:00:30Z") });
    assert.equal(await scheduler.tick(), 1);
    assert.match(greetings[0]!, /^Hodi hodi, Amani!/);
    assert.match(greetings[0]!, /kompyuta hunipa sauti yangu/);
    scheduler.stop();
  });

  it("start() recovers and ticks straight away, so nothing waits for the first interval", async () => {
    const file = path.join(dir, "kobe2.json");
    const s = await JsonFileStore.open(file);
    await s.saveJob(job("now", "2026-12-21T15:00:00.000Z"));
    const rung: string[] = [];
    const scheduler = new CallbackScheduler({ store: s, bus: new Bus(), dialer: { ring: async (j) => (rung.push(j.id), { mode: "sim" }) }, clock: () => new Date("2026-12-21T15:00:30Z") });
    scheduler.start(60_000);
    for (let i = 0; i < 50 && !rung.length; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(rung, ["now"]);
    scheduler.stop();
    await s.close();
  });
});
