import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RIDDLES, checkAnswer, cleanTown, judgeGuess, pickRiddle, riddle, townToGive } from "../src/game/riddles.ts";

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
  it("cannot be gamed by listing many answers, hedging, or ruling things out", () => {
    assert.equal(judgeGuess(riddle("wind"), "egg shadow road drum umbrella comb wind"), "hedged");
    assert.equal(judgeGuess(riddle("egg"), "egg or a stone"), "hedged");
    assert.equal(judgeGuess(riddle("egg"), "yai au jiwe"), "hedged");
    assert.equal(judgeGuess(riddle("egg"), "an egg and a shadow"), "hedged");
    assert.equal(judgeGuess(riddle("rain"), "it's definitely not the rain"), "hedged");
    assert.equal(judgeGuess(riddle("fire"), "anything except fire"), "hedged");
    assert.equal(judgeGuess(riddle("rain"), "si mvua"), "hedged");
    assert.equal(judgeGuess(riddle("rain"), "sio mvua"), "hedged");
    assert.equal(checkAnswer(riddle("rain"), "it's definitely not the rain"), false);
  });
  it("still accepts a plain guess phrased as a question, or two answers joined into one thing", () => {
    assert.equal(judgeGuess(riddle("egg"), "isn't it an egg?"), "correct");
    assert.equal(judgeGuess(riddle("smoke"), "smoke from the fire"), "correct");
    assert.equal(judgeGuess(riddle("rain"), "is it the rain?"), "correct");
    assert.equal(judgeGuess(riddle("rain"), "a stone"), "wrong");
  });
  it("only claims tradition where it is sure: at most nine traditional riddles, the rest marked new", () => {
    const traditional = RIDDLES.filter((r) => r.traditional).map((r) => r.id);
    assert.deepEqual(traditional, ["egg", "pineapple", "shadow", "road", "drum", "umbrella", "comb", "eyes"]);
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
  it("never keeps a school, an estate, a street or a hospital as a town", () => {
    assert.equal(cleanTown("Hillcrest School"), null);
    assert.equal(cleanTown("Nakupa mji wa Kilimani Estate"), null);
    assert.equal(cleanTown("Ngong Road"), null);
    assert.equal(cleanTown("Kenyatta Hospital"), null);
    assert.equal(cleanTown("shule ya Mwangaza"), null);
    assert.equal(cleanTown("house 24"), null);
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
