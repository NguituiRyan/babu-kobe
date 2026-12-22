// Short fixed lines the line itself speaks in Kobe's voice: fillers while a
// tool runs or Claude thinks, nudges when the caller goes quiet, and the
// in-character apology when the model stumbles. Kept here so both brains and
// the session say the same things.

import type { CallState } from "./call.ts";
import type { Lang } from "../store/types.ts";

/** Said the moment Claude starts a tool call without speaking first, so the line is never silent. */
export function toolFiller(tool: string | undefined, lang: Lang): string {
  const sw = lang === "sw";
  switch (tool) {
    case "start_riddle":
      return "Haya, sikiliza...";
    case "continue_story":
      return sw ? "Ahh, kaa karibu na moto, mjukuu wangu..." : "Ahh, sit close to the fire, mjukuu wangu...";
    case "check_riddle_answer":
      return sw ? "Hmm, ngoja nione..." : "Hmm, let me see...";
    case "record_town":
      return "Hehehe...";
    case "remember_caller":
      return sw ? "Ahh, ngoja niliweke salama ndani ya gamba langu..." : "Ahh, let me keep that safe in my old shell...";
    case "schedule_callback":
    case "cancel_callback":
      return sw ? "Ngoja nifunge fundo kwenye kumbukumbu yangu..." : "Let me tie a knot in my memory...";
    case "switch_language":
      return "Haya!";
    case "end_call":
      return sw ? "Lala salama, mjukuu wangu." : "Lala salama, mjukuu wangu. Come back to the baobab soon.";
    case "forget_caller":
      return "Sawa...";
    default:
      return sw ? "Mmm..." : "Hmm...";
  }
}

// An old tortoise's murmurs while he thinks. Sounds only, no words, so they never
// contradict what he says next. Cycled through so two turns in a row differ.
const THINKING = {
  en: ["Hmm...", "Ahh...", "Mmm, mmm...", "Hmm, hmm...", "Aaah...", "Mmm..."],
  sw: ["Mmm...", "Ahh...", "Eheh...", "Hmm...", "Ahaa...", "Mmm, mmm..."],
};

/** Said when Claude has been thinking for a while and nothing has been heard yet; the n-th one in a call. */
export const thinkingFiller = (lang: Lang, n = 0) => THINKING[lang][n % THINKING[lang].length]!;

// A murmur at the start of Claude's reply: "Hmm,", "Ahh...", "Mmm, mmm", "Aha!", "Eheh".
const LEADING_MURMUR = /^\s*(?:(?:h+m+|m{2,}|a+h+a*|e+h+e+h+)(?![\p{L}'])[\s.,!?…-]*)+/iu;

/**
 * Claude's opening words with any leading murmur removed, for when the line has
 * just said one ("Hmm... Hmm, let me see" becomes "Hmm... Let me see").
 */
/** True once enough of Claude's opening has arrived to tell whether it starts with a murmur. */
export function openingDecided(head: string): boolean {
  return head.length >= 32 || /^[^\p{L}]*\p{L}+[^\p{L}]/u.test(head.replace(LEADING_MURMUR, ""));
}

export function dropLeadingMurmur(text: string): string {
  const rest = text.replace(LEADING_MURMUR, "");
  return rest === text ? text : rest.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
}

/** The caller has gone quiet: a gentle nudge that fits where the game stands. */
export function nudgeLine(s: CallState): string {
  const sw = s.lang === "sw";
  const head = sw ? "Mjukuu? Bado uko hapo? Moto bado una joto..." : "Mjukuu? Are you still there? The fire is still warm...";
  let ask: string;
  if (s.memory.story.awaitingChoice) ask = sw ? "Tupite njia ipi: moja, au mbili?" : "Which way shall we go: one, or two?";
  else if (s.lastRiddle?.outcome === "pending-town") ask = sw ? "Nipe mji! Unanipa mji gani?" : "Nipe mji! Which town do you give me?";
  else if (s.activeRiddle) ask = sw ? "Unataka dokezo, au utanipa mji?" : "Do you want a hint, or will you give me a town?";
  else ask = sw ? "Nikupe kitendawili, au hadithi?" : "Shall I give you a riddle, or a story?";
  return `${head} ${ask}`;
}

/** Still quiet after the nudge: a warm goodbye before Kobe hangs up. */
export function sleepyGoodbye(s: CallState): string {
  const name = s.forgotten ? undefined : s.memory.name;
  return s.lang === "sw"
    ? `Inaonekana usingizi umekuchukua, ${name ?? "mjukuu wangu"}. Lala salama. Rudi kwenye mbuyu wangu hivi karibuni. Kwaheri!`
    : `It seems sleep has found you, ${name ?? "my grandchild"}. Lala salama. Come back to my baobab soon. Kwaheri!`;
}

/** Claude stopped after Kobe had started speaking, and there is nothing specific to pick up. */
export const stumbleApology = (lang: Lang) =>
  lang === "sw"
    ? "Eh, nisamehe, mawazo yangu yamezurura kama mbuzi. Tulikuwa wapi? Kitendawili, au hadithi yetu?"
    : "Eh, forgive this old tortoise, my thoughts wandered off like a goat. Where were we? A riddle, or our story?";

/** A refusal after Kobe had already started: steer away gently. */
export const refusalSteer = (lang: Lang, saidSomething: boolean) => {
  if (saidSomething) return lang === "sw" ? "Eh, tuliache hilo mtoni. Kitendawili!" : "Eh, let us leave that one by the river. Kitendawili!";
  return lang === "sw" ? "Aiee, hilo si la kobe mzee. Haya, nikupe kitendawili? Kitendawili!" : "Aiee, that is not for an old tortoise. Come, shall I give you a riddle instead? Kitendawili!";
};

/** Picking up a story or riddle where the caller cut in. */
export const resumeLead = (lang: Lang) => (lang === "sw" ? "Haya, kama nilivyokuwa nikisema..." : "Haya, as I was saying...");

/**
 * What is left of `full` after the caller heard `heard` (from an interrupt).
 * Starts again at the beginning of the sentence that was cut, so it makes sense.
 */
export function unheardRest(full: string, heard: string): string | null {
  const f = full.trim();
  const h = heard.trim();
  if (!f || !h || h.length >= f.length - 3) return null;
  let cut: number;
  if (f.startsWith(h)) cut = h.length;
  else {
    const tail = h.split(/\s+/).slice(-4).join(" ");
    const i = f.indexOf(tail);
    if (i < 0) return null;
    cut = i + tail.length;
  }
  const before = f.slice(0, cut);
  const stop = Math.max(before.lastIndexOf(". "), before.lastIndexOf("! "), before.lastIndexOf("? "));
  const rest = f.slice(stop >= 0 ? stop + 2 : 0).trim();
  return rest.length >= 20 ? rest : null;
}

/** The call has run its full length: Kobe says goodnight himself instead of being cut off. */
export function bedtimeGoodbye(s: CallState): string {
  const name = s.forgotten ? undefined : s.memory.name;
  return s.lang === "sw"
    ? `Ahh, moto unazimika na kobe mzee anahitaji kulala sasa. Unipigie tena siku nyingine, ${name ?? "mjukuu wangu"}. Lala salama!`
    : `Ahh, the fire is burning low and this old tortoise must sleep now. Call me again another day, ${name ?? "mjukuu wangu"}. Lala salama!`;
}
