// The riddle tools on their own, with a stand-in for the call: the try limit,
// giving up, re-reading an open riddle, and what counts as a town. Both brains
// run these same functions, so the rules hold for Claude and the offline brain.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { riddle } from "../src/game/riddles.ts";
import type { CallHost } from "../src/kobe/call.ts";
import { MAX_TRIES, cleanFirstName, runTool } from "../src/kobe/tools.ts";
import type { Lang } from "../src/store/types.ts";
import { SimCall, newVisitor, startKobe, toolHost } from "./helpers.ts";

const fakeHost = (lang: Lang = "en") => toolHost({ lang });

/** Opens a riddle and returns its id and right answer. */
async function openRiddle(host: CallHost) {
  const r = await runTool("start_riddle", {}, host);
  assert.ok(r.ok && r.speak);
  const id = host.state.activeRiddle!.id;
  return { id, answer: riddle(id).answers[0]! };
}

const guess = (host: CallHost, answer: string) => runTool("check_riddle_answer", { answer }, host);

describe("the try limit (nipe mji)", () => {
  it("after three wrong guesses the riddle is lost: the right answer no longer wins", async () => {
    const host = fakeHost();
    const { answer } = await openRiddle(host);
    for (const wrong of ["a xylophone", "a submarine"]) assert.equal((await guess(host, wrong)).data.correct, false);
    const third = await guess(host, "a telescope");
    assert.equal(third.data.tries_left, 0);
    assert.match(third.speak!, /Nipe mji/);
    const late = await guess(host, answer);
    assert.equal(late.data.correct, false);
    assert.equal(late.data.owes_town, true);
    assert.match(late.speak!, /No more guesses.*Nipe mji/);
    assert.doesNotMatch(late.speak!, /right/);
    assert.deepEqual(host.state.memory.riddles.solved, []);
    assert.equal(MAX_TRIES, 3);
  });

  it("giving up (\"I don't know\", \"sijui\") also loses the riddle, without using a try", async () => {
    for (const [lang, giveUp] of [["en", "I don't know, I give up"], ["sw", "Sijui"]] as const) {
      const host = fakeHost(lang);
      const { answer } = await openRiddle(host);
      const r = await guess(host, giveUp);
      assert.equal(r.data.gave_up, true);
      assert.match(r.speak!, /Nipe mji/);
      assert.equal(host.state.activeRiddle!.tries, 0);
      assert.equal((await guess(host, answer)).data.correct, false, lang);
    }
  });

  it("a guess wrapped in 'I don't know' is still judged as a guess", async () => {
    const host = fakeHost();
    const { answer } = await openRiddle(host);
    assert.equal((await guess(host, `I don't know... is it ${answer}?`)).data.correct, true);
  });

  it("the town is then recorded; a riddle answer or 'I don't know' is not a town", async () => {
    const host = fakeHost();
    const { answer, id } = await openRiddle(host);
    await guess(host, "I give up");
    assert.equal((await runTool("record_town", { direction: "caller_gives_kobe", town: answer }, host)).ok, false);
    assert.equal((await runTool("record_town", { direction: "caller_gives_kobe", town: "I don't know" }, host)).ok, false);
    const paid = await runTool("record_town", { direction: "caller_gives_kobe", town: "Kisumu please" }, host);
    assert.equal(paid.data.town, "Kisumu");
    assert.match(paid.speak!, new RegExp(riddle(id).reveal.en.replace(/[.!?]/g, "\\$&")));
    assert.deepEqual(host.state.memory.townsWon, ["Kisumu"]);
  });
});

describe("start_riddle while a riddle is open", () => {
  it("reads the open riddle again only when the caller asked (repeat), and never starts a second one", async () => {
    const host = fakeHost();
    const { id } = await openRiddle(host);
    const again = await runTool("start_riddle", {}, host);
    assert.equal(again.speak, undefined, "no unasked re-read");
    assert.equal(again.data.riddle_open, true);
    assert.equal(host.state.activeRiddle!.id, id);
    assert.equal(host.state.memory.riddles.asked.length, 1);
    const repeat = await runTool("start_riddle", { repeat: true }, host);
    assert.ok(repeat.speak!.includes(riddle(id).sw));
    assert.equal(host.state.memory.riddles.asked.length, 1);
  });

  it("after the riddle is lost it asks for the town instead of reading the riddle again", async () => {
    const host = fakeHost("sw");
    const { id } = await openRiddle(host);
    await guess(host, "sijui");
    const r = await runTool("start_riddle", { repeat: true }, host);
    assert.match(r.speak!, /Nipe mji! Unanipa mji gani\?/);
    assert.ok(!r.speak!.includes(riddle(id).sw));
  });
});

describe("first names", () => {
  it("'now', 'fine', 'seven' and other everyday words are not names; real names are kept, even ones that are also words", () => {
    for (const w of ["Now", "now", "Fine", "Seven", "later", "tomorrow", "ready", "sorry", "Kesho", "baadaye", "poa", "sawa", "tano"]) assert.equal(cleanFirstName(w), null, w);
    for (const w of ["Neema", "Baraka", "Hope", "Happy", "Imani", "Leo", "Amani", "Wanjiru"]) assert.equal(cleanFirstName(w), w, w);
  });

  it("'Call me now' and 'I'm fine' are not taken as a name by the offline brain; 'call me Zuri' is", async () => {
    const k = await startKobe();
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      await call.say("Call me now");
      await call.say("I'm fine");
      assert.equal((await k.store.getMemory(`visitor:${v}`))?.name, undefined);
      assert.match(await call.say("You can call me Zuri"), /Zuri! What a fine name/);
      assert.equal((await k.store.getMemory(`visitor:${v}`))?.name, "Zuri");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});
