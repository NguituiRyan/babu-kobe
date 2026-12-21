// Kobe's tools. They keep the game honest: riddles and the story live in data
// files, answers are judged by code, riddles never repeat, and the towns tally
// and story choices persist. Claude calls them; the offline brain calls the
// same functions, so both brains change memory in exactly the same way.

import { z } from "zod";
import { checkAnswer, cleanTown, pickRiddle, riddle, townToGive } from "../game/riddles.ts";
import { CHAPTERS, applyChoice, chapterIndexFor, markTold, renderChapter, renderChoice, restartStory, storyFinished } from "../game/story.ts";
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
  start_riddle: z.object({}).strict(),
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
  remember_caller: "Save the caller's first name and/or the one personal detail they volunteered. Never use it for surnames, schools, addresses, ages or phone numbers.",
  get_caller_memory: "Read everything you remember about this caller (it is also in <call_context> at the start of the call).",
  start_riddle: "Pick a riddle this caller has never heard. Call it after they say 'Tega!'. It gives you the riddle and a hint, not the answer.",
  check_riddle_answer: "Judge the caller's guess for the current riddle. Code decides; never judge yourself.",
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
const NOT_NAMES = new Set(["yes", "no", "ndiyo", "hapana", "hello", "hi", "jambo", "sasa", "mambo", "okay", "ok", "kobe", "babu", "riddle", "story", "hadithi", "kitendawili", "tega", "pakawa", "paukwa", "the", "a", "my", "is", "name", "jina"]);

export function cleanFirstName(raw: string): string | null {
  const first = raw.trim().split(/[\s,.!?]+/)[0] ?? "";
  if (!FIRST_NAME.test(first) || NOT_NAMES.has(first.toLowerCase())) return null;
  return first[0]!.toUpperCase() + first.slice(1).toLowerCase();
}

const PRIVATE_DETAIL = /(\d{3,}|@|https?:|www\.|\b(school|shule|academy|street|road|avenue|estate|apartment|flat no|house no|surname|last name|address|anwani|live (at|in|on)|naishi|phone|simu)\b)/i;

export function cleanDetail(raw: string): string | null {
  const d = raw.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  if (d.length < 3 || d.length > 120 || PRIVATE_DETAIL.test(d)) return null;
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
  const input = parsed.data as never;
  switch (name) {
    case "remember_caller":
      return rememberCaller(host, input);
    case "get_caller_memory":
      return ok("read memory", { remembered: memoryBrief(host.state.memory, { now: host.now(), tz: host.state.tz }) });
    case "start_riddle":
      return startRiddle(host);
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

async function startRiddle(host: CallHost): Promise<ToolResult> {
  const s = host.state;
  if (s.activeRiddle) {
    const r = riddle(s.activeRiddle.id);
    return ok("riddle still open", { riddle_sw: r.sw, riddle_en: r.en, note: "This riddle is still waiting for an answer. Repeat it." });
  }
  const r = pickRiddle(s.memory.riddles.asked);
  if (!r) return fail("no riddles left", "You have asked this caller every riddle you know. Laugh about it, and offer the story, or ask them to test you with a riddle of theirs.");
  s.memory.riddles.asked.push(r.id);
  s.activeRiddle = { id: r.id, tries: 0, hintGiven: false };
  s.lastRiddle = null;
  await host.saveMemory();
  return ok(`riddle "${r.en}"`, {
    riddle_sw: r.sw,
    riddle_en: r.en,
    tries_allowed: MAX_TRIES,
    say: s.lang === "sw" ? "Say the Kiswahili riddle, then stop and wait." : "Say the Kiswahili line, then its English meaning, then stop and wait.",
  });
}

async function checkRiddle(host: CallHost, input: z.infer<typeof S.check_riddle_answer>): Promise<ToolResult> {
  const s = host.state;
  if (!s.activeRiddle) return fail("no riddle open", "No riddle is waiting for an answer. Offer a new one with Kitendawili!");
  const r = riddle(s.activeRiddle.id);
  s.activeRiddle.tries += 1;
  if (checkAnswer(r, input.answer)) {
    s.memory.riddles.solved.push(r.id);
    addNote(s.memory, `solved your riddle about ${r.reveal.en.replace(/[!.]/g, "").toLowerCase()}`);
    s.activeRiddle = null;
    s.lastRiddle = { id: r.id, outcome: "solved" };
    await host.saveMemory();
    return ok(`"${input.answer}" is correct`, { correct: true, answer: r.reveal[s.lang], riddles_solved: s.memory.riddles.solved.length });
  }
  const left = Math.max(0, MAX_TRIES - s.activeRiddle.tries);
  if (left === 0) {
    s.lastRiddle = { id: r.id, outcome: "pending-town" };
    return ok(`"${input.answer}" is wrong; no tries left`, { correct: false, tries_left: 0, next: "No tries left. Ask them to give you a town (Nipe mji!), then call record_town." });
  }
  const hint = !s.activeRiddle.hintGiven ? r.hint[s.lang] : undefined;
  if (hint) s.activeRiddle.hintGiven = true;
  return ok(`"${input.answer}" is wrong; ${left} ${left === 1 ? "try" : "tries"} left`, { correct: false, tries_left: left, ...(hint ? { hint } : {}) });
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
  return ok(`caller gave Kobe ${town}`, {
    town,
    already_yours: already,
    answer: r.reveal[s.lang],
    towns_you_have_won_from_them: m.townsWon,
    say: "Thank them for the town, reveal the answer, and boast warmly about your towns.",
  });
}

async function continueStory(host: CallHost, input: z.infer<typeof S.continue_story>): Promise<ToolResult> {
  const s = host.state;
  const p = s.memory.story;
  if (p.awaitingChoice) {
    const i = chapterIndexFor(p);
    const ch = CHAPTERS[i]!;
    const choice = renderChoice(ch, s.memory.name, s.lang)!;
    return ok(`still waiting for the choice in chapter ${i + 1}`, {
      awaiting_choice: true,
      chapter: i + 1,
      title: ch.title[s.lang],
      choice,
      say: "They have not chosen yet. Remind them in one sentence where the story stopped, then ask the choice again.",
    });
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
  return ok(`chapter ${ch.n}: ${ch.title}`, {
    chapter: ch.n,
    of: ch.of,
    title: ch.title,
    beats: ch.beats,
    ...(ch.choice ? { choice: { question: ch.choice.question, option_1: ch.choice.options[0]!.label, option_2: ch.choice.options[1]!.label } } : { ending: true }),
    say: ch.choice ? "Tell these beats in your own warm words, then ask the choice and stop." : "Tell these beats; this is the end of the story. Then ask how they liked it.",
  });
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
  if (input.local_time && (minuteOfDay >= QUIET_START || minuteOfDay < QUIET_END)) {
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
