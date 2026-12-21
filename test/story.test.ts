import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHAPTERS, applyChoice, chapterSpeech, markTold, matchChoice, renderChapter, restartStory, storyFinished } from "../src/game/story.ts";
import type { StoryProgress } from "../src/store/types.ts";

const fresh = (): StoryProgress => ({ told: 0, choices: {}, finishedTimes: 0 });

describe("the serial story", () => {
  it("has at least four chapters, each with a choice except the ending", () => {
    assert.ok(CHAPTERS.length >= 4);
    for (const ch of CHAPTERS.slice(0, -1)) assert.ok(ch.choice, ch.id);
    assert.equal(CHAPTERS.at(-1)!.choice, undefined);
  });

  it("weaves the caller's name in, or a kind default", () => {
    const named = renderChapter(0, {}, "Amani", "en").beats.join(" ");
    assert.match(named, /Amani/);
    assert.doesNotMatch(named, /\{name\}/);
    assert.match(renderChapter(0, {}, undefined, "sw").beats.join(" "), /Mjukuu/);
  });

  it("changes later chapters according to earlier choices", () => {
    const forest = renderChapter(1, { path: "forest" }, "Amani", "en").beats.join(" ");
    const river = renderChapter(1, { path: "riverbed" }, "Amani", "en").beats.join(" ");
    assert.notEqual(forest, river);
    assert.match(forest, /Forest/);
    assert.match(river, /riverbed/);
    const end1 = renderChapter(4, { path: "forest", fisi: "find", stone: "ndovu", pimbi: "help" }, "Amani", "en").beats.join(" ");
    const end2 = renderChapter(4, { path: "riverbed", fisi: "trail", stone: "dig", pimbi: "now" }, "Amani", "en").beats.join(" ");
    assert.notEqual(end1, end2);
  });

  it("tracks progress: told, awaiting a choice, choices, finishing and restarting", () => {
    const p = fresh();
    assert.equal(markTold(p), 0);
    assert.equal(p.awaitingChoice, CHAPTERS[0]!.id);
    assert.equal(applyChoice(p, 2)!.value, "riverbed");
    assert.equal(p.choices.path, "riverbed");
    assert.equal(p.awaitingChoice, undefined);
    assert.equal(applyChoice(p, 1), null, "no choice is pending");
    for (let i = 1; i < CHAPTERS.length; i++) {
      markTold(p);
      if (p.awaitingChoice) applyChoice(p, 1);
    }
    assert.ok(storyFinished(p));
    assert.equal(p.finishedTimes, 1);
    restartStory(p);
    assert.equal(p.told, 0);
    assert.deepEqual(p.choices, {});
  });
});

describe("matchChoice", () => {
  const ch = CHAPTERS[0]!;
  it("understands numbers and ordinals in English and Kiswahili", () => {
    assert.equal(matchChoice(ch, "one"), 1);
    assert.equal(matchChoice(ch, "Number two please"), 2);
    assert.equal(matchChoice(ch, "the second one"), 2);
    assert.equal(matchChoice(ch, "the first one"), 1);
    assert.equal(matchChoice(ch, "moja"), 1);
    assert.equal(matchChoice(ch, "ya pili"), 2);
  });
  it("understands words from the options", () => {
    assert.equal(matchChoice(ch, "the forest!"), 1);
    assert.equal(matchChoice(ch, "let's go along the river"), 2);
    assert.equal(matchChoice(ch, "msitu"), 1);
  });
  it("returns null when unclear", () => {
    assert.equal(matchChoice(ch, "hmm I am not sure"), null);
  });
  it("a choice that rules an option out is unclear, not the option it names", () => {
    assert.equal(matchChoice(ch, "not the dark one"), null);
    assert.equal(matchChoice(ch, "anything except the forest"), null);
    assert.equal(matchChoice(ch, "si msitu"), null);
    assert.equal(matchChoice(ch, "I don't want the river"), null);
  });
});

describe("chapter length", () => {
  it("every chapter, on every path, is about ninety spoken words or fewer in both languages", () => {
    const paths = ["forest", "riverbed"].flatMap((path) =>
      ["find", "trail"].flatMap((fisi) => ["ndovu", "dig"].flatMap((stone) => ["help", "now"].map((pimbi) => ({ path, fisi, stone, pimbi })))),
    );
    for (let i = 0; i < CHAPTERS.length; i++) {
      for (const choices of paths) {
        for (const lang of ["en", "sw"] as const) {
          const n = chapterSpeech(renderChapter(i, choices, "Amani", lang), lang).split(/\s+/).length;
          assert.ok(n <= 105, `chapter ${i + 1} (${lang}) is ${n} words`);
        }
      }
    }
  });
});
