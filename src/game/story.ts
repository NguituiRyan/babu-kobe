// The serial story (src/content/story.json): chapters, the caller's choices,
// and how earlier choices change later chapters. The caller's first name is
// woven in by code, so it is spelled the same every time.

import { z } from "zod";
import data from "../content/story.json" with { type: "json" };
import type { Lang, StoryProgress } from "../store/types.ts";
import { normalize, sameWord, words } from "./text.ts";

const Bi = z.object({ en: z.string().min(1), sw: z.string().min(1) });
const Beat = Bi.extend({ if: z.record(z.string(), z.string()).optional() });
const Option = z.object({ value: z.string().regex(/^[a-z]+$/), label: Bi, keywords: z.array(z.string()).min(1) });
const Chapter = z.object({
  id: z.string(),
  title: Bi,
  beats: z.array(Beat).min(1),
  choice: z.object({ key: z.string().regex(/^[a-z]+$/), question: Bi, options: z.tuple([Option, Option]) }).optional(),
});
const StorySchema = z.object({ title: Bi, chapters: z.array(Chapter).min(4) });

export type ChapterDef = z.infer<typeof Chapter>;
export const STORY = StorySchema.parse(data);
export const CHAPTERS = STORY.chapters;

/** The name used when the caller has not told Kobe theirs. */
export const DEFAULT_NAME = { en: "Mjukuu", sw: "Mjukuu" } as const;

const fill = (text: string, name: string) => text.replaceAll("{name}", name);

export interface RenderedChoice {
  key: string;
  question: string;
  options: { n: 1 | 2; value: string; label: string }[];
}

export interface RenderedChapter {
  index: number;
  n: number;
  of: number;
  id: string;
  title: string;
  beats: string[];
  choice: RenderedChoice | null;
  ending: boolean;
}

export function renderChoice(ch: ChapterDef, name: string | undefined, lang: Lang): RenderedChoice | null {
  if (!ch.choice) return null;
  const who = name || DEFAULT_NAME[lang];
  return {
    key: ch.choice.key,
    question: fill(ch.choice.question[lang], who),
    options: ch.choice.options.map((o, i) => ({ n: (i + 1) as 1 | 2, value: o.value, label: o.label[lang] })),
  };
}

/** Chapter `index` (0-based) as this caller will hear it, given their earlier choices. */
export function renderChapter(index: number, choices: Record<string, string>, name: string | undefined, lang: Lang): RenderedChapter {
  const ch = CHAPTERS[index];
  if (!ch) throw new Error(`No chapter ${index}`);
  const who = name || DEFAULT_NAME[lang];
  const beats = ch.beats
    .filter((b) => !b.if || Object.entries(b.if).every(([k, v]) => choices[k] === v))
    .map((b) => fill(b[lang], who));
  return {
    index,
    n: index + 1,
    of: CHAPTERS.length,
    id: ch.id,
    title: ch.title[lang],
    beats,
    choice: renderChoice(ch, name, lang),
    ending: !ch.choice,
  };
}

const ORDINALS = { en: ["one", "two", "three", "four", "five", "six", "seven", "eight"], sw: ["kwanza", "pili", "tatu", "nne", "tano", "sita", "saba", "nane"] } as const;

/** A chapter exactly as Kobe reads it aloud: heading, beats, then the choice (or, at the end, a question). */
export function chapterSpeech(ch: RenderedChapter, lang: Lang): string {
  const n = ORDINALS[lang][ch.index] ?? String(ch.n);
  const head = lang === "sw" ? `Sura ya ${n}: ${ch.title}.` : `Chapter ${n}: ${ch.title}.`;
  const tail = ch.choice ? ch.choice.question : lang === "sw" ? "Umeipenda, mjukuu wangu?" : "Did you like it, mjukuu wangu?";
  return [head, ...ch.beats, tail].join(" ");
}

const FIRST = ["1", "one", "first", "moja", "kwanza", "number one", "namba moja", "ya kwanza"];
const SECOND = ["2", "two", "second", "mbili", "pili", "number two", "namba mbili", "ya pili", "to"];
const NEGATIONS = new Set(["not", "dont", "isnt", "except", "never", "without", "si", "sio", "siyo", "sitaki", "hatutaki", "isipokuwa", "bila"]);

/**
 * Which option did the caller pick? Understands "one"/"two" (and Kiswahili),
 * or words from the option itself ("the forest!"). Null if unclear.
 */
export function matchChoice(ch: ChapterDef, utterance: string): 1 | 2 | null {
  if (!ch.choice) return null;
  // "the second one" is an ordinal, not the number one.
  const n = normalize(utterance).replace(/\b(first|second|last) one\b/g, "$1");
  const said = n.split(" ").filter(Boolean);
  // "not the dark one", "si msitu": a choice that rules an option out is unclear; ask again.
  if (said.some((w) => NEGATIONS.has(w))) return null;
  const hasAny = (list: string[]) => list.some((p) => (p.includes(" ") ? ` ${n} `.includes(` ${p} `) : said.includes(p)));
  const one = hasAny(FIRST.filter((w) => w !== "kwanza" || said.length <= 3));
  const two = hasAny(SECOND.filter((w) => w !== "to" || said.length <= 2));
  if (one !== two) return one ? 1 : 2;
  const scores = ch.choice.options.map((o) =>
    o.keywords.reduce((acc, k) => {
      const kw = words(k);
      return acc + (kw.length === 1 ? (said.some((w) => sameWord(w, kw[0]!)) ? 1 : 0) : n.includes(kw.join(" ")) ? 1 : 0);
    }, 0),
  );
  if (scores[0]! > scores[1]!) return 1;
  if (scores[1]! > scores[0]!) return 2;
  return null;
}

export function chapterIndexFor(progress: StoryProgress): number {
  if (progress.awaitingChoice) {
    const i = CHAPTERS.findIndex((c) => c.id === progress.awaitingChoice);
    if (i >= 0) return i;
  }
  return progress.told;
}

export const storyFinished = (p: StoryProgress) => p.told >= CHAPTERS.length && !p.awaitingChoice;

/** Records a choice for the chapter awaiting one. Returns the picked option, or null. */
export function applyChoice(progress: StoryProgress, pick: 1 | 2): { chapter: ChapterDef; value: string } | null {
  if (!progress.awaitingChoice) return null;
  const ch = CHAPTERS.find((c) => c.id === progress.awaitingChoice);
  if (!ch?.choice) return null;
  const opt = ch.choice.options[pick - 1]!;
  progress.choices[ch.choice.key] = opt.value;
  progress.awaitingChoice = undefined;
  return { chapter: ch, value: opt.value };
}

/** Marks the next chapter as told. Returns its index. */
export function markTold(progress: StoryProgress): number {
  const i = progress.told;
  const ch = CHAPTERS[i];
  if (!ch) throw new Error("story already finished");
  progress.told = i + 1;
  progress.awaitingChoice = ch.choice ? ch.id : undefined;
  if (!ch.choice) progress.finishedTimes += 1;
  return i;
}

export function restartStory(progress: StoryProgress) {
  progress.told = 0;
  progress.choices = {};
  progress.awaitingChoice = undefined;
}

export function choiceLabel(key: string, value: string, lang: Lang): string | null {
  for (const ch of CHAPTERS) {
    if (ch.choice?.key !== key) continue;
    const opt = ch.choice.options.find((o) => o.value === value);
    if (opt) return opt.label[lang];
  }
  return null;
}
