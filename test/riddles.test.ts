import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RIDDLES, checkAnswer, cleanTown, pickRiddle, riddle, townToGive } from "../src/game/riddles.ts";

describe("riddle bank", () => {
  it("has unique ids, answers, hints and reveals in both languages", () => {
    assert.ok(RIDDLES.length >= 15);
    assert.equal(new Set(RIDDLES.map((r) => r.id)).size, RIDDLES.length);
    for (const r of RIDDLES) {
      assert.ok(r.answers.length > 0, r.id);
      assert.ok(r.hint.en && r.hint.sw && r.reveal.en && r.reveal.sw, r.id);
      // The riddle itself must never contain its own answer.
      assert.equal(checkAnswer(r, r.en), false, `${r.id} gives itself away in English`);
    }
  });

  it("never repeats a riddle for a caller and runs out cleanly", () => {
    const asked: string[] = [];
    for (let i = 0; i < RIDDLES.length; i++) {
      const r = pickRiddle(asked);
      assert.ok(r);
      assert.ok(!asked.includes(r.id));
      asked.push(r.id);
    }
    assert.equal(pickRiddle(asked), null);
  });
});

describe("checkAnswer", () => {
  const egg = riddle("egg");
  it("accepts the answer inside a sentence, in either language", () => {
    assert.ok(checkAnswer(egg, "is it an egg?"));
    assert.ok(checkAnswer(egg, "Babu Kobe, I think it's an egg"));
    assert.ok(checkAnswer(egg, "yai"));
    assert.ok(checkAnswer(egg, "eggs"));
  });
  it("rejects wrong answers and empty speech", () => {
    assert.equal(checkAnswer(egg, "a stone"), false);
    assert.equal(checkAnswer(egg, ""), false);
    assert.equal(checkAnswer(egg, "I don't know"), false);
  });
  it("does not count Kobe's own name as the tortoise answer when the caller just addresses him", () => {
    const tortoise = riddle("tortoise");
    assert.equal(checkAnswer(tortoise, "Kobe, is it a stone?"), false);
    assert.ok(checkAnswer(tortoise, "a tortoise!"));
  });
  it("tolerates small speech-to-text slips on longer words", () => {
    assert.ok(checkAnswer(riddle("pineapple"), "a pinapple"));
  });
});

describe("towns (nakupa mji)", () => {
  it("pulls the town out of the ritual phrases", () => {
    assert.equal(cleanTown("I give you Kisumu!"), "Kisumu");
    assert.equal(cleanTown("Nakupa mji wa Mombasa"), "Mombasa");
    assert.equal(cleanTown("okay, the town of nakuru"), "Nakuru");
    assert.equal(cleanTown("Kisumo"), "Kisumu");
    assert.equal(cleanTown("Springfield"), "Springfield");
  });
  it("refuses non-towns and unkind words", () => {
    assert.equal(cleanTown("no"), null);
    assert.equal(cleanTown("stupid"), null);
    assert.equal(cleanTown("I will give you the biggest town in the whole world"), null);
  });
  it("gives away a town the caller does not already hold", () => {
    const t = townToGive(["Nairobi"], () => 0);
    assert.notEqual(t, "Nairobi");
  });
});
