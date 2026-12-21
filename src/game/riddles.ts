// The riddle bank (src/content/riddles.json) and the code that judges answers.
// The model never sees an answer until the riddle is solved or forfeited, so
// a caller can't talk Kobe into revealing it, and riddles never repeat.

import { z } from "zod";
import data from "../content/riddles.json" with { type: "json" };
import type { Lang } from "../store/types.ts";
import { containsPhrase, normalize, sameWord, stripVocative, titleCase, words } from "./text.ts";

const Bi = z.object({ en: z.string().min(1), sw: z.string().min(1) });
const RiddleSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  traditional: z.boolean(),
  sw: z.string().min(1),
  en: z.string().min(1),
  answers: z.array(z.string().min(1)).min(1),
  reveal: Bi,
  hint: Bi,
});
export type Riddle = z.infer<typeof RiddleSchema>;

export const RIDDLES: readonly Riddle[] = z.object({ riddles: z.array(RiddleSchema).min(10) }).parse(data).riddles;
const BY_ID = new Map(RIDDLES.map((r) => [r.id, r]));

export function riddle(id: string): Riddle {
  const r = BY_ID.get(id);
  if (!r) throw new Error(`Unknown riddle ${id}`);
  return r;
}

/** A riddle this caller has not been asked yet, or null when the bank is exhausted. */
export function pickRiddle(asked: readonly string[], random: () => number = Math.random): Riddle | null {
  const fresh = RIDDLES.filter((r) => !asked.includes(r.id));
  if (!fresh.length) return null;
  return fresh[Math.floor(random() * fresh.length) % fresh.length]!;
}

const FILLER = new Set(["a", "an", "the", "my", "your", "ni", "it", "is", "its"]);
const stripFiller = (ws: string[]) => {
  let i = 0;
  while (i < ws.length - 1 && FILLER.has(ws[i]!)) i++;
  return ws.slice(i);
};

/** Where in `said` one of the riddle's answers appears (word index), or -1. */
function answerAt(r: Riddle, said: string[]): number {
  for (const answer of r.answers) {
    const phrase = stripFiller(words(answer));
    if (!phrase.length) continue;
    for (let i = 0; i + phrase.length <= said.length; i++) {
      if (containsPhrase(said.slice(i, i + phrase.length), phrase)) return i;
    }
    // Plural or singular slips: "egg" vs "eggs".
    if (phrase.length === 1) {
      const p = phrase[0]!;
      const i = said.findIndex((w) => w === `${p}s` || `${w}s` === p);
      if (i >= 0) return i;
    }
  }
  return -1;
}

// "not the rain", "anything except fire", "si mvua": a guess that rules things out is not an answer.
const NEGATORS = new Set(["not", "isnt", "aint", "except", "besides", "never", "nor", "neither", "without", "si", "sio", "siyo", "sii", "isipokuwa", "bila"]);
// "egg or stone", "yai au jiwe": hedged guesses.
const ALTERNATIVES = new Set(["or", "au", "ama", "either"]);

export type Verdict = "correct" | "wrong" | "hedged";

// "smoke from the fire", "kiota cha ndege": two answers joined like this are one guess, not a list.
const LINKS = new Set(["from", "of", "in", "on", "with", "by", "made", "under", "inside", "ya", "wa", "la", "cha", "za", "kwa", "kutoka", "ndani"]);

/**
 * Judges a guess in code. One plain answer wins. A guess that lists several
 * candidates ("egg shadow road drum..."), offers alternatives ("egg or stone")
 * or negates ("it's not the rain") is "hedged": the caller is asked for one
 * answer and loses no try.
 */
export function judgeGuess(r: Riddle, utterance: string): Verdict {
  // "isn't it an egg?" is still a guess, not a negation.
  const said = words(stripVocative(utterance)).join(" ").replace(/\b(isnt it|isn t it|is it not)\b/g, "is it").split(" ").filter(Boolean);
  if (!said.length) return "wrong";
  const at = answerAt(r, said);
  // Which riddles in the bank does this utterance answer, and where?
  const hits = RIDDLES.map((x) => answerAt(x, said)).filter((i) => i >= 0).sort((a, b) => a - b);
  if (hits.length >= 3) return "hedged";
  if (hits.length === 2 && !said.slice(hits[0]! + 1, hits[1]!).some((w) => LINKS.has(w))) return "hedged";
  if (at < 0) return "wrong";
  if (said.some((w) => ALTERNATIVES.has(w))) return "hedged";
  // A negator anywhere before the answer (or "not" right after it: "egg, not").
  if (said.slice(0, at).some((w) => NEGATORS.has(w)) || said.slice(at + 1, at + 3).some((w) => w === "not" || w === "sio" || w === "siyo")) return "hedged";
  return "correct";
}

/** Does the caller's utterance give the riddle's answer, plainly and on its own? */
export const checkAnswer = (r: Riddle, utterance: string): boolean => judgeGuess(r, utterance) === "correct";

export const riddleText = (r: Riddle, lang: Lang) => (lang === "sw" ? r.sw : `${r.en} (In Kiswahili: ${r.sw})`);

// ------------------------------------------------------------------ towns (nakupa mji)

/** Towns Kobe knows, for tidying speech-to-text spellings and for giving away when he loses. */
export const KENYAN_TOWNS = [
  "Nairobi", "Mombasa", "Kisumu", "Nakuru", "Eldoret", "Nyeri", "Meru", "Machakos", "Kitui", "Garissa",
  "Lamu", "Malindi", "Kakamega", "Kericho", "Naivasha", "Nanyuki", "Embu", "Thika", "Voi", "Kitale",
  "Bungoma", "Busia", "Homa Bay", "Migori", "Narok", "Kajiado", "Isiolo", "Marsabit", "Lodwar", "Wajir",
  "Kilifi", "Kisii", "Muranga", "Nyahururu", "Kabarnet", "Iten", "Maralal", "Moyale", "Watamu", "Kapsabet",
] as const;

const NOT_A_TOWN = new Set(["no", "none", "nothing", "sijui", "dunno", "idk", "yes", "ndio", "ndiyo", "hapana", "okay", "ok"]);
const RUDE = /\b(stupid|idiot|shit|fuck|damn|sex|kill|poop|poo|mjinga|kuma|matako)\b/i;
// A town is kept in memory and shown on the page, so a child's school, church,
// hospital, estate or street must never be stored as one.
const NOT_A_PLACE_TO_KEEP =
  /\b(school|schools|academy|primary|secondary|high|college|university|kindergarten|nursery|shule|chuo|church|kanisa|mosque|msikiti|hospital|hospitali|clinic|estate|street|road|avenue|lane|drive|close|crescent|court|apartments?|flats?|plaza|mall|house|home|nyumbani|plot|stage|centre|center)\b/i;

/**
 * Turns "I give you Kisumu!" / "Nakupa mji wa Kisumu" into "Kisumu".
 * Returns null when nothing usable (or something unkind) is left.
 */
export function cleanTown(raw: string): string | null {
  let s = stripVocative(raw)
    .replace(/\b(okay|ok|sawa|haya|well|um+|uh+|hmm+)\b[,!.]?/gi, " ")
    .replace(/\b(i('ll| will)?\s+give\s+(you|u)|i\s+give|here('s| is)|take|nakupa|nitakupa|ninakupa|nakuachia)\b/gi, " ")
    .replace(/\b(the\s+)?(town|city|village)\s+(of\s+)?|\bmji\s+(wa\s+)?|\bkijiji\s+(cha\s+)?/gi, " ")
    .replace(/[^\p{L}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s || RUDE.test(s) || NOT_A_PLACE_TO_KEEP.test(s) || /\d/.test(raw)) return null;
  const parts = s.split(" ").filter(Boolean);
  if (parts.length > 3 || s.length > 30 || s.length < 2) return null;
  if (parts.length === 1 && NOT_A_TOWN.has(normalize(s))) return null;
  const n = normalize(s);
  const known = KENYAN_TOWNS.find((t) => normalize(t) === n || (n.length >= 5 && sameWord(normalize(t), n)));
  return known ?? titleCase(s.toLowerCase());
}

/** A town for Kobe to hand over when a caller stumps him. */
export function townToGive(alreadyGiven: readonly string[], random: () => number = Math.random): string {
  const left = KENYAN_TOWNS.filter((t) => !alreadyGiven.includes(t));
  const pool = left.length ? left : KENYAN_TOWNS;
  return pool[Math.floor(random() * pool.length) % pool.length]!;
}
