// The riddle bank (src/content/riddles.json) and the code that judges answers.
// The model never sees an answer until the riddle is solved or forfeited, so
// a caller can't talk Kobe into revealing it, and riddles never repeat.

import { z } from "zod";
import data from "../content/riddles.json" with { type: "json" };
import type { Lang } from "../store/types.ts";
import { containsPhrase, stripVocative, titleCase, words } from "./text.ts";

const Bi = z.object({ en: z.string().min(1), sw: z.string().min(1) });
const RiddleSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  traditional: z.boolean(),
  sw: z.string().min(1),
  en: z.string().min(1),
  answers: z.array(z.string().min(1)).min(1),
  reveal: Bi,
  hint: Bi,
  /** The riddle's answer is Kobe himself: "Kobe!", "Ni wewe" or "It's you!" win it. */
  aboutKobe: z.boolean().optional(),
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

// Ways of speaking to Kobe. Dropped before judging, so "Hmm, Kobe, is it an egg?" is one guess about an egg.
const ADDRESS = new Set(["kobe", "babu", "grandpa", "grandfather", "mzee"]);

// For the riddle about Kobe himself: "Kobe!", "Ni wewe", "It's you, Babu Kobe", "You!".
const POINTS_AT_KOBE = new Set(["you", "u", "yourself", "wewe", "kobe"]);
const PLAIN = new Set([
  "it", "its", "is", "s", "ni", "a", "an", "the", "that", "thats", "must", "be", "are", "re", "my", "old",
  "i", "think", "guess", "maybe", "labda", "nadhani", "oh", "ah", "aha", "eh", "yes", "yeah", "ndiyo", "ndio", "jibu", "answer",
  "babu", "grandpa", "grandfather", "mzee", "mimi",
]);

/** The words of a guess, with tag questions and "isn't it" turned into a plain guess. */
function guessWords(utterance: string): string[] {
  const t = utterance
    .trim()
    // "Is it an egg or not?", "Ni yai au sio?": one guess with a tag on the end.
    .replace(/[\s,]*\b(?:or not|au sio|au siyo|ama sio|ama siyo|au la|ama la)\W*$/i, "")
    // "Ni yai, sio?", "It's an egg, right?"
    .replace(/,\s*(?:sio|siyo|sivyo|right|no|eh|huh|ama)\s*\?*\s*$/i, "")
    .replace(/\s+(?:sio|siyo|sivyo|right|eh|huh)\s*\?+\s*$/i, "");
  return words(t)
    .join(" ")
    // "isn't it an egg?" is still a guess, not a negation; so is "si ni yai?" (isn't it an egg?).
    .replace(/\b(isnt it|isn t it|is it not|aint it)\b/g, "is it")
    .replace(/\b(je )?si ni\b/g, "ni")
    .split(" ")
    .filter(Boolean);
}

/** "Kobe!", "Ni kobe", "It's you, Babu Kobe", "You!": the caller points at Kobe and says nothing else. */
const pointsAtKobe = (ws: string[]) => ws.some((w) => POINTS_AT_KOBE.has(w)) && ws.every((w) => POINTS_AT_KOBE.has(w) || PLAIN.has(w));

/**
 * Judges a guess in code. One plain answer wins, even hedged as a question
 * ("Ni yai, sio?", "Hmm, Kobe, is it an egg?"). A guess that lists several
 * candidates ("egg shadow road drum..."), offers alternatives ("egg or stone")
 * or negates ("it's not the rain") is "hedged": the caller is asked for one
 * answer and loses no try.
 */
export function judgeGuess(r: Riddle, utterance: string): Verdict {
  const all = guessWords(utterance);
  if (r.aboutKobe && pointsAtKobe(all)) return "correct";
  const said = all.filter((w) => !ADDRESS.has(w));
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

const RUDE = /\b(stupid|idiot|shit|fuck|damn|sex|kill|poop|poo|mjinga|kuma|matako)\b/i;
// A town is kept in memory and shown on the page, so a child's school, church,
// hospital, estate or street must never be stored as one.
const NOT_A_PLACE_TO_KEEP =
  /\b(school|schools|academy|primary|secondary|high|college|university|kindergarten|nursery|shule|chuo|church|kanisa|mosque|msikiti|hospital|hospitali|clinic|estate|street|road|avenue|lane|drive|close|crescent|court|apartments?|flats?|plaza|mall|house|home|nyumbani|plot|stage|centre|center)\b/i;

// Politeness, hesitation and the ritual words around a town: "Okay, I give you Kisumu, please!"
const AROUND_A_TOWN =
  /\b(please|tafadhali|pls|thank you|thanks|asante( sana)?|sawa|haya|okay|ok|alright|all right|well|so|basi|then|um+|uh+|hm+|er+|eh+|ah+|oh+|yes|yeah|ndiyo|ndio|fine|i think|i guess|maybe|labda|nadhani|let me see|ngoja|wait|sorry|pole|i('ll| will)?\s+give\s+(you|u)|i\s+give|here('s| is)|you can have|take|chukua|nakupa|nitakupa|ninakupa|nakuachia|nakupea|my town is|the town is|i choose|nachagua|it('s| is)|its|ni)\b/gi;

// Words that are never a town name: "I don't know", "no idea", "sijui", "you choose", "another riddle".
const NOT_TOWN_WORDS = new Set(
  (
    "i me my mine you your yours we us our he she they them it its is are was were be been am a an the and or but not no nope yes yeah " +
    "of to in on at for from with by about this that these those here there what which who whom whose why how when where " +
    "do does did dont don doesnt didnt cant can could will would wont want wanna t s ll ve re m im ill ive youre " +
    "know knew idea think sure maybe perhaps give gave given giving gimme up take have has had any anything anywhere whatever " +
    "nothing none nobody one some something somewhere every all town towns place places riddle riddles story stories hint clue answer " +
    "again repeat please thanks thank okay ok sorry wait so then well like just really very good bad fine now later choose pick guess " +
    "tell say said call let lets go more another other same big biggest small best whole world country own home surrender pass " +
    "kitendawili vitendawili tega pakawa paukwa hadithi mji miji jibu dokezo sijui sina hakuna nini gani wapi nani ndiyo ndio hapana " +
    "sawa haya basi tafadhali asante labda sitaki mimi wewe yeye sisi yangu wangu yako wako kwa na ya wa la za cha nimeshindwa " +
    "nashindwa siwezi ngoja chagua yoyote wowote mmoja moja kubwa ndogo nakupa nipe si sio siyo kweli je tu pia hiyo hii huo ule kitu chochote nchi dunia"
  ).split(" "),
);

// The answers to Kobe's riddles are never towns: "egg" after "Nipe mji!" is a late guess, not a town.
const ANSWER_WORDS = new Set(RIDDLES.flatMap((r) => r.answers.flatMap((a) => words(a))).filter((w) => !FILLER.has(w) && w !== "of"));

const KNOWN_TOWN_WORDS = KENYAN_TOWNS.map((t) => ({ town: t, words: words(t) }));

/**
 * Turns "I give you Kisumu!" / "Nakupa mji wa Kisumu" / "Kisumu please" into
 * "Kisumu". A town Kobe knows wins wherever it is said; otherwise one to three
 * words that are left once the ritual, politeness and filler are gone, if
 * none of them is an everyday word or a riddle answer ("I give you Kapenguria"
 * keeps "Kapenguria"). Returns null for non-answers ("I don't know", "egg"),
 * private places and unkind words.
 */
export function cleanTown(raw: string): string | null {
  if (!raw.trim() || RUDE.test(raw) || NOT_A_PLACE_TO_KEEP.test(raw) || /\d/.test(raw)) return null;
  const all = words(raw);
  const known = KNOWN_TOWN_WORDS.find((t) => containsPhrase(all, t.words));
  if (known) return known.town;
  const rest = words(
    stripVocative(raw)
      .replace(AROUND_A_TOWN, " ")
      .replace(/\b(the\s+)?(town|city|village)\s+(of\s+)?|\bmji\s+(wa\s+)?|\bkijiji\s+(cha\s+)?/gi, " ")
      .replace(/\s+(town|mji)\W*$/i, " "),
  ).filter((w) => !ADDRESS.has(w));
  if (!rest.length || rest.length > 3) return null;
  const s = rest.join(" ");
  if (s.length < 2 || s.length > 30) return null;
  if (rest.some((w) => NOT_TOWN_WORDS.has(w) || ANSWER_WORDS.has(w))) return null;
  return titleCase(s);
}

/** A town for Kobe to hand over when a caller stumps him. */
export function townToGive(alreadyGiven: readonly string[], random: () => number = Math.random): string {
  const left = KENYAN_TOWNS.filter((t) => !alreadyGiven.includes(t));
  const pool = left.length ? left : KENYAN_TOWNS;
  return pool[Math.floor(random() * pool.length) % pool.length]!;
}
