// Kobe's tools. They keep the game honest: riddles and the story live in data
// files, answers are judged by code, riddles never repeat, and the towns tally
// and story choices persist. Claude calls them; the offline brain calls the
// same functions, so both brains change memory in exactly the same way.

import { z } from "zod";
import { cleanTown, judgeGuess, pickRiddle, riddle, townToGive } from "../game/riddles.ts";
import { normalize } from "../game/text.ts";
import { CHAPTERS, applyChoice, chapterIndexFor, chapterSpeech, markTold, renderChapter, renderChoice, restartStory, storyFinished } from "../game/story.ts";
import { describeWhen, localTimeToInstant, zonedParts } from "../game/when.ts";
import { addNote, memoryBrief } from "./memory.ts";
import type { CallHost } from "./call.ts";

export const MAX_TRIES = 3;

export interface ToolResult {
  ok: boolean;
  /** JSON text for the model. */
  content: string;
  /** One short line for the page and logs. */
  summary: string;
  /** Structured result, for the offline brain. */
  data: Record<string, unknown>;
  /** Words the line reads aloud right away in Kobe's voice (a riddle, a story chapter), so the caller never waits on the model. */
  speak?: string;
}

const ok = (summary: string, data: Record<string, unknown>): ToolResult => ({ ok: true, summary, data, content: JSON.stringify(data) });
const fail = (summary: string, error: string, extra: Record<string, unknown> = {}): ToolResult => {
  const data = { error, ...extra };
  return { ok: false, summary, data, content: JSON.stringify(data) };
};

// ------------------------------------------------------------------ schemas

const S = {
  remember_caller: z
    .object({
      first_name: z.string().max(40).optional().describe("The caller's first name only, as they said it."),
      detail: z.string().max(160).optional().describe("One harmless personal thing they volunteered, in a few words, e.g. 'has a football match on Saturday'."),
    })
    .strict(),
  get_caller_memory: z.object({}).strict(),
  start_riddle: z.object({ repeat: z.boolean().optional().describe("True only when the caller asked to hear the open riddle again.") }).strict(),
  check_riddle_answer: z.object({ answer: z.string().max(300).describe("The caller's guess, in their exact words.") }).strict(),
  record_town: z
    .object({
      direction: z.enum(["caller_gives_kobe", "kobe_gives_caller"]).describe("caller_gives_kobe: the caller was stumped and gives you a town. kobe_gives_caller: you were stumped by their riddle."),
      town: z.string().max(60).optional().describe("The town the caller named. Leave out for kobe_gives_caller; the tool picks yours."),
    })
    .strict(),
  continue_story: z.object({ restart: z.boolean().optional().describe("True only to start the story again from chapter one after it has finished.") }).strict(),
  record_story_choice: z.object({ option: z.union([z.literal(1), z.literal(2)]).describe("1 for the first option, 2 for the second.") }).strict(),
  schedule_callback: z
    .object({
      minutes_from_now: z.number().int().min(1).max(10080).optional().describe("Call back after this many minutes."),
      day: z.enum(["today", "tomorrow"]).optional().describe("With local_time: which day, in the caller's time zone."),
      local_time: z
        .string()
        .regex(/^\d{1,2}:\d{2}$/)
        .optional()
        .describe("24-hour local time in the caller's time zone, e.g. 19:00 for seven in the evening."),
      promise: z.string().min(3).max(140).describe("What you will do on the callback, e.g. 'tell you what Fisi did next'."),
    })
    .strict(),
  cancel_callback: z.object({}).strict(),
  switch_language: z.object({ lang: z.enum(["en", "sw"]).describe("en for English, sw for Kiswahili.") }).strict(),
  forget_caller: z.object({ confirmed: z.literal(true).describe("Only after the caller clearly asked you to forget them.") }).strict(),
  end_call: z.object({ reason: z.string().max(80).describe("A few words, e.g. 'caller said goodbye'.") }).strict(),
};
export type ToolName = keyof typeof S;

const DESCRIPTIONS: Record<ToolName, string> = {
  remember_caller: "Save the caller's first name and/or the one harmless personal detail they volunteered. Never use it for surnames, schools, addresses, ages, phone numbers, health, trouble at home, or other people's names.",
  get_caller_memory: "Read everything you remember about this caller (it is also in <call_context> at the start of the call).",
  start_riddle: "Pick a riddle this caller has never heard. Call it after they say 'Tega!'. It gives you the riddle and a hint, not the answer. While a riddle is open it starts no new one; it reads the open riddle again only with repeat true, when the caller asked to hear it again.",
  check_riddle_answer: "Judge the caller's guess for the current riddle, or their giving up. Code decides; never judge yourself.",
  record_town: "Record a town handed over in a riddle duel (nakupa mji). For caller_gives_kobe it also reveals the riddle's answer.",
  continue_story: "Get the next chapter of the serial story, with the caller's name woven in and the choice at its end. Also tells you if a choice is still pending.",
  record_story_choice: "Record the caller's choice (1 or 2) at the end of the chapter just told. It changes later chapters.",
  schedule_callback: "Promise to phone the caller back later. Give minutes_from_now, or day plus local_time. Returns the time in words to confirm.",
  cancel_callback: "Cancel the callback you promised, when the caller no longer wants it or you are already doing what you promised.",
  switch_language: "Switch the call's voice and listening language, and remember the caller's preference.",
  forget_caller: "Delete everything you remember about this caller, when they clearly ask you to forget them.",
  end_call: "Hang up after you have said goodbye.",
};

/** Tool definitions for the Messages API. Inputs stream eagerly; every input is validated with zod before running. */
export const TOOL_DEFS = (Object.keys(S) as ToolName[]).map((name) => {
  const schema = z.toJSONSchema(S[name], { target: "draft-2020-12" }) as Record<string, unknown>;
  delete schema.$schema;
  return { name, description: DESCRIPTIONS[name], input_schema: schema as { type: "object"; [k: string]: unknown }, eager_input_streaming: true };
});

export const isToolName = (n: string): n is ToolName => n in S;

// ------------------------------------------------------------------ helpers

const FIRST_NAME = /^[\p{L}][\p{L}'-]{0,19}$/u;
// Words that turn up where a name would ("Call me now", "I'm fine", "it's seven") but are not names.
// Words that are also real names (Hope, Happy, Leo, Saba, Neema, Baraka...) are left out on purpose.
const NOT_NAMES = new Set(
  (
    "yes no yeah yep nope ndiyo ndio hapana hello hi hey jambo sasa mambo okay ok kobe babu riddle story hadithi kitendawili tega pakawa paukwa " +
    "the a an my your you me i it this that he she they we is am are name jina " +
    "now later soon tonight today tomorrow yesterday morning afternoon evening night again back home here there ready " +
    "fine good great well alright sure cool nice tired bored sad scared hungry busy sorry please thanks thank maybe just not also very really " +
    "um uh hmm er ah oh wow what who why how where when nobody someone anything nothing whatever " +
    "one two three four five six seven eight nine ten eleven twelve twenty thirty " +
    "kesho jana baadaye asubuhi mchana jioni usiku saa dakika tena hapa nyumbani tayari poa sawa nzuri safi fiti freshi tafadhali asante pole sijui " +
    "nani nini mimi wewe yeye moja mbili tatu nne tano sita nane tisa kumi ishirini"
  ).split(" "),
);

export function cleanFirstName(raw: string): string | null {
  const first = raw.trim().split(/[\s,.!?]+/)[0] ?? "";
  if (!FIRST_NAME.test(first) || NOT_NAMES.has(first.toLowerCase())) return null;
  return first[0]!.toUpperCase() + first.slice(1).toLowerCase();
}

// The one detail Kobe keeps must be harmless: never where a child lives or
// studies, how to reach them, their age, their health, trouble at home, or
// anyone else's name. In English and Kiswahili.
const PRIVATE_DETAIL = new RegExp(
  [
    // Any number at all (an age, a class, a house or a phone number), and contacts.
    String.raw`\d|@|https?:|www\.`,
    // where they are
    String.raw`\b(lives?|living|stays?|staying|reside|resides|near|next to|opposite|behind|estate|street|road|avenue|lane|court|apartments?|flat|house (no|number)|plot|village|neighbou?rhood|address|anwani|naishi|ninaishi|anaishi|tunaishi|nakaa|mtaa|karibu na)\b`,
    // where they study ("goes to Hillcrest"), and how to reach them
    String.raw`\b(school|shule|academy|primary|secondary|high school|college|university|chuo|kindergarten|nursery|madrasa|class|grade|standard|std|form \w+|pp ?[12]|darasa|teacher|mwalimu|goes to|go to|going to|attends?|attending|studies at|studying at|anasoma|nasoma|ninasoma|tunasoma|anaenda|naenda|ninaenda|phone|simu|number|namba|email|whatsapp|instagram|tiktok|facebook|snapchat)\b`,
    // who they are: surname, age, birthday date, secrets
    String.raw`\b(surname|last name|family name|jina la ukoo|years? old|my age|aged?|umri|miaka|birthday is on|born on|password|pin)\b`,
    String.raw`\b(i am|i'm|im|am|is|turned|turning|is now|nina)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|mmoja|wawili|watatu|wanne|watano|sita|saba|wanane|tisa|kumi)\b`,
    // health
    String.raw`\b(hospital|hospitali|clinic|kliniki|sick|ill|illness|cancer|disease|hiv|aids|doctor|daktari|medicine|dawa|pills|injection|operation|surgery|upasuaji|asthma|pumu|allerg\w*|diabetes|kisukari|epilepsy|kifafa|seizures?|fever|malaria|covid|therapy|therapist|depress\w*|anxiety|autis\w*|adhd|disabled|disability|wheelchair|blind|deaf|injured|pregnant|mimba|mgonjwa|ugonjwa|anaumwa|naumwa|died|dead|death|funeral|mazishi|amefariki|alikufa)\b`,
    // trouble at home, abuse and danger
    String.raw`\b(drinks?|drinking|drunk|alcohol|beer|pombe|mlevi|analewa|shouts?|shouting|yells?|yelling|screams? at|fights?|fighting|argues?|arguing|quarrel\w*|ugomvi|wanagombana|anagombana|wanapigana|anapigana|divorce\w*|separated|left us|went away|kicked out|no food|hungry|njaa|police|polisi|prison|jail|court case|hits? me|beats? me|kicks? me|slaps? me|abus\w*|hurts? me|touch(es|ed|ing)?|kiss(es|ed)? me|private parts|undress\w*|naked|secret|siri|ananipiga|wananipiga|ananichapa|ananiumiza|ananigusa|ananifokea|ananitishia)\b`,
    // feelings that need a grown-up, not a memory
    String.raw`\b(sad|scared|afraid|lonely|crying|cries|depressed|kill|die|suicide|hurt myself|huzuni|naogopa|ninaogopa|nalia)\b`,
  ].join("|"),
  "i",
);

// People a child might name: "my best friend is Achieng", "my sister Wanjiru", "rafiki yangu anaitwa Achieng".
const PEOPLE = new Set(
  (
    "friend friends bff sister sisters brother brothers sibling twin mum mom mummy mommy mother dad daddy father papa uncle aunt auntie aunty " +
    "cousin grandma granny grandmother grandpa grandfather nana teacher coach neighbour neighbor classmate boyfriend girlfriend baby " +
    "rafiki dada kaka mama baba mjomba shangazi binamu bibi babu jirani mwalimu shosho cucu guka"
  ).split(" "),
);
// Capitalised words that are not people: days, months, festivals, languages.
const NOT_PEOPLE = new Set(
  (
    "I Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December " +
    "Christmas Easter Eid Diwali Jumatatu Jumanne Jumatano Alhamisi Ijumaa Jumamosi Jumapili Kiswahili Swahili English Kobe Babu"
  ).split(" "),
);
// "a cat called Simba" is fine: a pet or a toy may have a name; a person's is not kept.
const NAMEABLE = /^(cat|kitten|dog|puppy|pet|goat|cow|calf|sheep|chicken|hen|rooster|duck|rabbit|fish|bird|parrot|horse|donkey|hamster|tortoise|toy|doll|teddy|bike|bicycle|ball|car|kite|paka|mbwa|mbuzi|kuku|bata|sungura|samaki|ndege|farasi|punda)s?$/i;

/** Does the detail name another person? */
function namesSomeone(d: string): boolean {
  const toks = d.split(/\s+/).map((t) => t.replace(/[^\p{L}'-]/gu, ""));
  const isName = (w: string | undefined) => Boolean(w && /^\p{Lu}\p{Ll}+/u.test(w) && !NOT_PEOPLE.has(w));
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i]!.toLowerCase();
    if (PEOPLE.has(w)) {
      // A capitalised word soon after: "my sister Wanjiru", "my best friend is Achieng".
      if (toks.slice(i + 1, i + 5).some(isName)) return true;
      // "my best friend is achieng" said in lower case, as the last word.
      if (/^(is|ni|called|named|anaitwa)$/i.test(toks[i + 1] ?? "") && i + 3 === toks.length) return true;
      if (/^(yangu|wangu|yake|wake)$/i.test(toks[i + 1] ?? "") && /^(ni|anaitwa)$/i.test(toks[i + 2] ?? "") && i + 4 === toks.length) return true;
    }
    // "plays football with Brian", "na Achieng".
    if (/^(with|and|na)$/i.test(toks[i]!) && isName(toks[i + 1])) return true;
    // "has someone called Tom" (a pet or a toy may have a name).
    if (/^(called|named|anaitwa)$/i.test(toks[i]!) && i > 0 && !NAMEABLE.test(toks[i - 1]!)) return true;
  }
  return false;
}

export function cleanDetail(raw: string): string | null {
  const d = raw.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  if (d.length < 3 || d.length > 120 || PRIVATE_DETAIL.test(d) || namesSomeone(d)) return null;
  return d;
}

// ------------------------------------------------------------------ runner

export async function runTool(name: string, rawInput: unknown, host: CallHost): Promise<ToolResult> {
  if (!isToolName(name)) return fail(`unknown tool ${name}`, `There is no tool called ${name}.`);
  const parsed = S[name].safeParse(rawInput ?? {});
  if (!parsed.success) {
    // Eagerly streamed inputs are not validated by the API: treat a bad input like invalid JSON.
    return fail(`${name}: bad input`, "INVALID_INPUT", { INVALID_JSON: JSON.stringify(rawInput ?? null).slice(0, 400), issues: parsed.error.issues.map((i) => i.message).slice(0, 3) });
  }
  host.state.lastTool = name;
  const result = await dispatch(name, parsed.data as never, host);
  host.state.lastResult = { name, data: result.data, ...(result.speak ? { speak: result.speak } : {}) };
  return result;
}

async function dispatch(name: ToolName, input: never, host: CallHost): Promise<ToolResult> {
  switch (name) {
    case "remember_caller":
      return rememberCaller(host, input);
    case "get_caller_memory":
      return ok("read memory", { remembered: memoryBrief(host.state.memory, { now: host.now(), tz: host.state.tz }) });
    case "start_riddle":
      return startRiddle(host, input);
    case "check_riddle_answer":
      return checkRiddle(host, input);
    case "record_town":
      return recordTown(host, input);
    case "continue_story":
      return continueStory(host, input);
    case "record_story_choice":
      return recordChoice(host, input);
    case "schedule_callback":
      return scheduleCallback(host, input);
    case "cancel_callback": {
      const n = await host.cancelCallback();
      return n ? ok("cancelled the callback", { cancelled: true }) : ok("no callback to cancel", { cancelled: false, note: "No callback was waiting." });
    }
    case "switch_language":
      return switchLanguage(host, input);
    case "forget_caller":
      await host.forgetCaller();
      return ok("forgot the caller", { forgotten: true, say: "Tell them warmly that you have let it all float away down the river." });
    case "end_call":
      host.requestEnd((input as z.infer<typeof S.end_call>).reason);
      return ok("ending the call", { ending: true });
  }
}

async function rememberCaller(host: CallHost, input: z.infer<typeof S.remember_caller>): Promise<ToolResult> {
  const m = host.state.memory;
  const saved: Record<string, string> = {};
  const problems: string[] = [];
  if (input.first_name !== undefined) {
    const name = cleanFirstName(input.first_name);
    if (name) {
      if (m.name !== name) addNote(m, `told you their name, ${name}`);
      m.name = name;
      saved.first_name = name;
      if (input.first_name.trim().split(/\s+/).length > 1) problems.push("Only the first name was kept. Say kindly that a first name is all an old tortoise needs, and do not repeat the rest.");
    } else problems.push("That does not sound like a first name; ask again kindly.");
  }
  if (input.detail !== undefined) {
    const detail = cleanDetail(input.detail);
    if (detail) {
      m.detail = detail;
      saved.detail = detail;
      addNote(m, `shared: ${detail}`);
    } else problems.push("Do not keep that detail (it is private or too long). Say kindly that an old tortoise does not need to know such things.");
  }
  if (!Object.keys(saved).length) return fail("did not save", problems.join(" ") || "Nothing to save.");
  await host.saveMemory();
  return ok(`remembered ${Object.entries(saved).map(([k, v]) => `${k.replace("_", " ")} "${v}"`).join(", ")}`, { saved, ...(problems.length ? { note: problems.join(" ") } : {}) });
}

/** The caller gave up, or used all their tries: the riddle is lost and a town is owed (nipe mji). No more guesses count. */
const owesTown = (s: CallHost["state"]) =>
  Boolean(s.activeRiddle && (s.activeRiddle.tries >= MAX_TRIES || (s.lastRiddle?.outcome === "pending-town" && s.lastRiddle.id === s.activeRiddle.id)));

const askTownAgain = (lang: "en" | "sw") =>
  lang === "sw" ? "Hehehe! Hakuna kubahatisha tena kwa kitendawili hiki, mjukuu wangu. Nipe mji! Unanipa mji gani?" : "Hehehe! No more guesses for this riddle, mjukuu wangu. Nipe mji! Which town do you give me?";

// "I give up", "I don't know", "sijui", "nimeshindwa": the caller gives the riddle up.
const GIVE_UP = /\b(give up|giving up|i surrender|i don t know|i dont know|dont know|no idea|tell me the answer|what is the answer|whats the answer|you win|sijui|nimeshindwa|nashindwa|siwezi|umeshinda|nakupa mji)\b/;

async function startRiddle(host: CallHost, input: z.infer<typeof S.start_riddle>): Promise<ToolResult> {
  const s = host.state;
  if (s.activeRiddle) {
    const r = riddle(s.activeRiddle.id);
    // A lost riddle is not read again: the caller owes Kobe a town first.
    if (owesTown(s)) {
      const speak = askTownAgain(s.lang);
      return { ...ok("a town is still owed", { riddle_open: true, owes_town: true, read_aloud: speak, say: "You just asked for the town again in your voice. Wait for it, then call record_town." }), speak };
    }
    // Read again only when the caller asked to hear it; otherwise remind, without a new riddle.
    if (input.repeat) {
      const speak = riddleSpeech(r.sw, r.en, s.lang);
      return { ...ok("read the open riddle again", { riddle_sw: r.sw, riddle_en: r.en, read_aloud: speak, say: "The riddle was just read aloud again in your voice. Say nothing more; wait for their guess." }), speak };
    }
    return ok("a riddle is already open", {
      riddle_open: true,
      tries_left: Math.max(0, MAX_TRIES - s.activeRiddle.tries),
      say: "A riddle is already open and was read aloud earlier. In one short sentence, ask for their guess, offer a hint, or remind them they can give you a town if they are stuck. Call start_riddle with repeat true only if they asked to hear it again.",
    });
  }
  const r = pickRiddle(s.memory.riddles.asked);
  if (!r) return fail("no riddles left", "You have asked this caller every riddle you know. Laugh about it, and offer the story, or ask them to test you with a riddle of theirs.");
  s.memory.riddles.asked.push(r.id);
  s.activeRiddle = { id: r.id, tries: 0, hintGiven: false };
  s.lastRiddle = null;
  await host.saveMemory();
  const speak = riddleSpeech(r.sw, r.en, s.lang);
  return {
    ...ok(`riddle "${r.en}"`, {
      riddle_sw: r.sw,
      riddle_en: r.en,
      tries_allowed: MAX_TRIES,
      read_aloud: speak,
      say: "The riddle was just read aloud to the caller in your voice. Say nothing more now; wait for their guess.",
    }),
    speak,
  };
}

/** The riddle as Kobe says it: the Kiswahili line, its meaning in English calls, then the question. */
export const riddleSpeech = (sw: string, en: string, lang: "en" | "sw") => (lang === "sw" ? `${sw} Ni nini?` : `${sw} That means: ${en} What is it?`);

async function checkRiddle(host: CallHost, input: z.infer<typeof S.check_riddle_answer>): Promise<ToolResult> {
  const s = host.state;
  if (!s.activeRiddle) return fail("no riddle open", "No riddle is waiting for an answer. Offer a new one with Kitendawili!");
  const r = riddle(s.activeRiddle.id);
  const sw = s.lang === "sw";
  const name = s.forgotten ? undefined : s.memory.name;
  // The verdict is decided by code and read out at once in Kobe's voice, so the
  // caller never waits for a second model round to hear "right" or "wrong".
  const said = (speak: string, summary: string, data: Record<string, unknown>): ToolResult => ({
    ...ok(summary, { ...data, read_aloud: speak, say: "Your verdict was just read aloud in your voice. Say nothing more now; wait for the caller." }),
    speak,
  });
  // Three tries used, or given up: the riddle is lost. A late guess, even the right one, does not count.
  if (owesTown(s)) {
    return said(askTownAgain(s.lang), `"${input.answer}" came after the riddle was lost; a town is owed`, { correct: false, tries_left: 0, owes_town: true, next: "When they name a town, call record_town." });
  }
  const verdict = judgeGuess(r, input.answer);
  if (verdict === "wrong" && GIVE_UP.test(normalize(input.answer))) {
    s.lastRiddle = { id: r.id, outcome: "pending-town" };
    const speak = sw ? "Hehehe! Basi unajua sheria, mjukuu wangu. Nipe mji! Unanipa mji gani?" : "Hehehe! Then you know the rule, mjukuu wangu. Nipe mji! Which town do you give me?";
    return said(speak, `"${input.answer}": gave up`, { correct: false, gave_up: true, tries_left: 0, next: "When they name a town, call record_town." });
  }
  if (verdict === "hedged") {
    // Listing many answers, "this or that", or "not the rain": no try is used up.
    return said(sw ? "Hehehe! Jibu moja tu kwa wakati mmoja, mwerevu. Unachagua lipi?" : "Hehehe! One guess at a time, clever one. Which one do you choose?", `"${input.answer}" is not one clear guess`, {
      correct: false,
      one_guess_please: true,
      tries_left: Math.max(0, MAX_TRIES - s.activeRiddle.tries),
    });
  }
  s.activeRiddle.tries += 1;
  if (verdict === "correct") {
    s.memory.riddles.solved.push(r.id);
    addNote(s.memory, `solved your riddle about ${r.reveal.en.replace(/[!.]/g, "").toLowerCase()}`);
    s.activeRiddle = null;
    s.lastRiddle = { id: r.id, outcome: "solved" };
    await host.saveMemory();
    const speak = sw
      ? `Eeeh! ${r.reveal.sw} Umepata, ${name ?? "mjukuu wangu"}! Akili yako ni kali kama mwiba. Kingine? Kitendawili!`
      : `Eeeh! ${r.reveal.en} You are right, ${name ?? "mjukuu wangu"}! Your head is sharp like a thorn. Another one? Kitendawili!`;
    return said(speak, `"${input.answer}" is correct`, { correct: true, answer: r.reveal[s.lang], riddles_solved: s.memory.riddles.solved.length });
  }
  const left = Math.max(0, MAX_TRIES - s.activeRiddle.tries);
  if (left === 0) {
    s.lastRiddle = { id: r.id, outcome: "pending-town" };
    const speak = sw ? "Eh-eh, si hilo pia. Hehehe! Nipe mji! Unanipa mji gani?" : "Eh-eh, not that one either. Hehehe! Nipe mji! Which town do you give me?";
    return said(speak, `"${input.answer}" is wrong; no tries left`, { correct: false, tries_left: 0, next: "When they name a town, call record_town." });
  }
  const hint = !s.activeRiddle.hintGiven ? r.hint[s.lang] : undefined;
  if (hint) s.activeRiddle.hintGiven = true;
  const speak = sw ? `Eh-eh, si hilo.${hint ? ` Dokezo: ${hint}` : ""} Jaribu tena!` : `Eh-eh, that is not it.${hint ? ` Here is a hint: ${hint}` : ""} Try again!`;
  return said(speak, `"${input.answer}" is wrong; ${left} ${left === 1 ? "try" : "tries"} left`, { correct: false, tries_left: left, ...(hint ? { hint } : {}) });
}

/** "miji miwili": Kiswahili numbers agree with mji/miji (m-mi class); spelled out so the voice reads them right. */
function mijiCount(n: number): string {
  if (n === 1) return "mji mmoja";
  const words = ["", "", "miwili", "mitatu", "minne", "mitano", "sita", "saba", "minane", "tisa", "kumi"];
  return `miji ${words[n] ?? String(n)}`;
}

async function recordTown(host: CallHost, input: z.infer<typeof S.record_town>): Promise<ToolResult> {
  const s = host.state;
  const m = s.memory;
  if (input.direction === "kobe_gives_caller") {
    const town = (input.town && cleanTown(input.town)) || townToGive(m.townsLost);
    m.townsLost.push(town);
    addNote(m, `stumped you with their own riddle, and you gave them ${town}`);
    await host.saveMemory();
    return ok(`Kobe gave the caller ${town}`, { town, towns_you_have_given_them: m.townsLost, say: s.lang === "sw" ? `Nakupa mji wa ${town}.` : `Say: "Nakupa mji wa ${town}", I give you the town of ${town}.` });
  }
  const id = s.activeRiddle?.id ?? (s.lastRiddle?.outcome === "pending-town" ? s.lastRiddle.id : null);
  if (!id) return fail("no riddle to forfeit", "There is no unsolved riddle to give a town for.");
  const town = input.town ? cleanTown(input.town) : null;
  if (!town) return fail("no town given", "That is not a town name. Ask again which town they give you, or suggest they say a town like Kisumu or Mombasa.");
  const r = riddle(id);
  const already = m.townsWon.includes(town);
  if (!already) m.townsWon.push(town);
  m.riddles.forfeited.push(r.id);
  addNote(m, `gave you the town of ${town} for the riddle about ${r.reveal.en.replace(/[!.]/g, "").toLowerCase()}`);
  s.activeRiddle = null;
  s.lastRiddle = { id: r.id, outcome: "forfeited" };
  await host.saveMemory();
  const sw = s.lang === "sw";
  const towns = m.townsWon;
  const speak = sw
    ? `Asante! ${town} sasa ni wangu. Hehehe! Jibu lilikuwa: ${r.reveal.sw} Sasa nina ${mijiCount(towns.length)} kutoka kwako: ${towns.join(", ")}. Kitendawili kingine? Kitendawili!`
    : `Asante! ${town} is mine now. Hehehe! The answer was: ${r.reveal.en} Now I have ${towns.length === 1 ? "one town" : `${towns.length} towns`} from you: ${towns.join(", ")}. Another riddle? Kitendawili!`;
  return {
    ...ok(`caller gave Kobe ${town}`, {
      town,
      already_yours: already,
      answer: r.reveal[s.lang],
      towns_you_have_won_from_them: towns,
      read_aloud: speak,
      say: "Your thanks, the answer and your boast were just read aloud in your voice. Say nothing more now.",
    }),
    speak,
  };
}

async function continueStory(host: CallHost, input: z.infer<typeof S.continue_story>): Promise<ToolResult> {
  const s = host.state;
  const p = s.memory.story;
  if (p.awaitingChoice) {
    const i = chapterIndexFor(p);
    const ch = CHAPTERS[i]!;
    const choice = renderChoice(ch, s.memory.name, s.lang)!;
    const speak = `${s.lang === "sw" ? "Tulisimama njiapanda." : "We stopped at a turning point."} ${choice.question}`;
    return {
      ...ok(`still waiting for the choice in chapter ${i + 1}`, {
        awaiting_choice: true,
        chapter: i + 1,
        title: ch.title[s.lang],
        choice,
        read_aloud: speak,
        say: "They have not chosen yet. The choice question was just read aloud again in your voice; wait for their answer.",
      }),
      speak,
    };
  }
  if (storyFinished(p) && p.told > 0) {
    if (!input.restart) return ok("story already finished", { finished: true, times_heard: p.finishedTimes, say: "Offer to tell it again from the start with new choices (continue_story with restart true), or a riddle duel." });
    restartStory(p);
    addNote(s.memory, "started the story again from the beginning");
  }
  const i = markTold(p);
  const ch = renderChapter(i, p.choices, s.memory.name, s.lang);
  s.storyOpened = true;
  addNote(s.memory, `heard chapter ${ch.n}, "${CHAPTERS[i]!.title.en}"`);
  await host.saveMemory();
  // The chapter is read aloud by the line straight away, word for word, so the
  // caller hears it at once instead of waiting for the model to retell it.
  const speak = chapterSpeech(ch, s.lang);
  return {
    ...ok(`chapter ${ch.n}: ${ch.title}`, {
      chapter: ch.n,
      of: ch.of,
      title: ch.title,
      read_aloud: speak,
      ...(ch.choice ? { choice: { question: ch.choice.question, option_1: ch.choice.options[0]!.label, option_2: ch.choice.options[1]!.label } } : { ending: true }),
      say: ch.choice
        ? "The whole chapter and its choice question were just read aloud to the caller in your voice. Do not retell it; wait for their choice."
        : "The last chapter was just read aloud in your voice, ending with 'Did you like it?'. Wait for their answer.",
    }),
    speak,
  };
}

async function recordChoice(host: CallHost, input: z.infer<typeof S.record_story_choice>): Promise<ToolResult> {
  const s = host.state;
  const res = applyChoice(s.memory.story, input.option);
  if (!res) return fail("no choice pending", "No story choice is waiting. Offer to continue the story instead.");
  const opt = res.chapter.choice!.options[input.option - 1]!;
  addNote(s.memory, `chose to ${opt.label.en}`);
  await host.saveMemory();
  const more = s.memory.story.told < CHAPTERS.length;
  return ok(`chose ${input.option}: ${opt.label.en}`, { chosen: opt.label[s.lang], next_chapter_ready: more, say: "React in one sentence, then ask if they want the next chapter now." });
}

const QUIET_START = 21 * 60 + 30;
const QUIET_END = 7 * 60;

async function scheduleCallback(host: CallHost, input: z.infer<typeof S.schedule_callback>): Promise<ToolResult> {
  const s = host.state;
  const now = host.now();
  if (!s.callbackRoute) return fail("no callback route", "On this line you cannot call them back. Tell them kindly to phone you again instead.");
  let due: Date | null = null;
  if (input.minutes_from_now !== undefined) due = new Date(now.getTime() + input.minutes_from_now * 60_000);
  else if (input.local_time) due = localTimeToInstant(now, s.tz, input.day ?? "today", input.local_time);
  if (!due) return fail("no time", "Give minutes_from_now, or day and local_time like 19:00.");
  if (due.getTime() < now.getTime() + 50_000) {
    if (input.local_time && input.day !== "tomorrow") return fail("time has passed", "That time has already passed today. Ask if they mean tomorrow.");
    return fail("too soon", "That is too soon; a callback must be at least one minute away.");
  }
  if (due.getTime() > now.getTime() + 7 * 24 * 3600_000) return fail("too far", "You only promise callbacks within a week.");
  const local = zonedParts(due, s.tz);
  const minuteOfDay = local.hour * 60 + local.minute;
  // Quiet hours apply to a clock time, and to any "in N minutes" more than half an hour away.
  const longWait = input.minutes_from_now !== undefined && input.minutes_from_now > 30;
  if ((input.local_time || longWait) && (minuteOfDay >= QUIET_START || minuteOfDay < QUIET_END)) {
    return fail("too late at night", "That is sleeping time. Grandchildren must sleep! Offer a time between seven in the morning and half past nine at night.");
  }
  const job = await host.scheduleCallback({ dueAt: due, promise: input.promise });
  const when = describeWhen(due, now, s.tz, s.lang);
  return ok(`callback ${describeWhen(due, now, s.tz, "en")}: ${input.promise}`, { scheduled: true, when, job: job.id, say: `Confirm that you will call them back ${when}.` });
}

function switchLanguage(host: CallHost, input: z.infer<typeof S.switch_language>): ToolResult {
  host.setLanguage(input.lang);
  return ok(`language ${input.lang === "sw" ? "Kiswahili" : "English"}`, { lang: input.lang, say: input.lang === "sw" ? "Continue in simple Kiswahili now." : "Continue in English now, with a little Kiswahili." });
}
