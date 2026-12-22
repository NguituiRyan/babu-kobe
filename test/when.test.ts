// Callback times: the caller's time zone (from the phone number, or the page),
// the time in words Kobe confirms, and quiet hours in the caller's own night.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeWhen, localTimeToInstant, swNumber, tzForPhone } from "../src/game/when.ts";
import { runTool } from "../src/kobe/tools.ts";
import { toolHost } from "./helpers.ts";

describe("time zone from a phone number", () => {
  it("reads US and Canadian area codes, and defaults other +1 numbers to Eastern", () => {
    assert.equal(tzForPhone("+14155550123"), "America/Los_Angeles"); // San Francisco
    assert.equal(tzForPhone("+12065550123"), "America/Los_Angeles"); // Seattle
    assert.equal(tzForPhone("+16045550123"), "America/Vancouver");
    assert.equal(tzForPhone("+13035550123"), "America/Denver");
    assert.equal(tzForPhone("+16025550123"), "America/Phoenix");
    assert.equal(tzForPhone("+13125550123"), "America/Chicago");
    assert.equal(tzForPhone("+15125550123"), "America/Chicago"); // Austin
    assert.equal(tzForPhone("+19075550123"), "America/Anchorage");
    assert.equal(tzForPhone("+18085550123"), "Pacific/Honolulu");
    assert.equal(tzForPhone("+12125550123"), "America/New_York");
    assert.equal(tzForPhone("+14165550123"), "America/New_York"); // Toronto keeps Eastern time
    assert.equal(tzForPhone("+254712345678"), "Africa/Nairobi");
    assert.equal(tzForPhone("+447700900123"), "Europe/London");
  });

  it("'call me tomorrow at seven' from California means seven in the evening, Pacific time", () => {
    const now = new Date("2026-12-21T20:00:00Z"); // noon in San Francisco
    const tz = tzForPhone("+14155550123");
    const due = localTimeToInstant(now, tz, "tomorrow", "19:00")!;
    assert.equal(due.toISOString(), "2026-12-23T03:00:00.000Z");
    assert.equal(describeWhen(due, now, tz, "en"), "tomorrow at 7 in the evening");
  });
});

describe("schedule_callback in the caller's zone", () => {
  // 20:00 in San Francisco is 23:00 in New York: past bedtime there, not here.
  const now = new Date("2026-12-22T04:00:00Z");
  const promise = "tell you the next part of our story";

  it("confirms the time and checks quiet hours by the caller's own clock", async () => {
    const la = toolHost({ tz: tzForPhone("+14155550123"), now, callbackRoute: "phone:+14155550123" });
    const ok = await runTool("schedule_callback", { minutes_from_now: 45, promise }, la);
    assert.equal(ok.ok, true, String(ok.data.error));
    assert.equal(ok.data.when, "in 45 minutes");
    const tomorrow = await runTool("schedule_callback", { day: "tomorrow", local_time: "07:30", promise }, la);
    assert.equal(tomorrow.data.when, "tomorrow at 7:30 in the morning");
    assert.equal(la.jobs.at(-1)!.dueAt.toISOString(), "2026-12-22T15:30:00.000Z");

    const ny = toolHost({ tz: tzForPhone("+12125550123"), now, callbackRoute: "phone:+12125550123" });
    const late = await runTool("schedule_callback", { minutes_from_now: 45, promise }, ny);
    assert.equal(late.ok, false);
    assert.match(String(late.data.error), /sleeping time/);
  });
});

describe("Kiswahili time words", () => {
  const tz = "Africa/Nairobi";
  const now = new Date("2026-12-21T09:00:00Z"); // Monday, noon in Nairobi
  const at = (iso: string) => describeWhen(new Date(iso), now, tz, "sw");

  it("numbers are words", () => {
    assert.deepEqual([1, 2, 10, 15, 20, 45, 59].map(swNumber), ["moja", "mbili", "kumi", "kumi na tano", "ishirini", "arobaini na tano", "hamsini na tisa"]);
    assert.equal(at("2026-12-21T09:02:00Z"), "baada ya dakika mbili");
    assert.equal(at("2026-12-21T09:45:00Z"), "baada ya dakika arobaini na tano");
  });

  it("the time of day is Swahili time", () => {
    assert.equal(at("2026-12-21T16:00:00Z"), "leo saa moja jioni"); // 19:00
    assert.equal(at("2026-12-21T19:00:00Z"), "leo saa nne usiku"); // 22:00
    assert.equal(at("2026-12-22T04:00:00Z"), "kesho saa moja asubuhi"); // 07:00
    assert.equal(at("2026-12-21T10:30:00Z"), "leo saa saba na nusu mchana"); // 13:30
    assert.equal(at("2026-12-22T05:15:00Z"), "kesho saa mbili na robo asubuhi"); // 08:15
    assert.equal(at("2026-12-21T15:45:00Z"), "leo saa moja kasoro robo jioni"); // 18:45
    assert.equal(at("2026-12-21T14:20:00Z"), "leo saa kumi na moja na dakika ishirini jioni"); // 17:20
  });

  it("weekdays are Kiswahili", () => {
    assert.equal(at("2026-12-23T16:00:00Z"), "Jumatano saa moja jioni");
    assert.equal(at("2026-12-27T07:00:00Z"), "Jumapili saa nne asubuhi");
    assert.equal(at("2026-12-26T06:00:00Z"), "Jumamosi saa tatu asubuhi");
  });
});
