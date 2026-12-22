// Reading and summarising a caller's memory: the page's "Babu Kobe remembers
// you" panel, and the per-call context line Kobe reads before he speaks.

import { RIDDLES } from "../game/riddles.ts";
import { CHAPTERS, STORY, choiceLabel, storyFinished } from "../game/story.ts";
import { describeWhen } from "../game/when.ts";
import type { CallbackJob, CallerMemory, Lang } from "../store/types.ts";
import type { CallbackView, ChapterView, MemoryView } from "../view.ts";

export const MAX_NOTES = 16;

export function addNote(m: CallerMemory, text: string) {
  m.notes.push({ call: m.calls, text });
  if (m.notes.length > MAX_NOTES) m.notes.splice(0, m.notes.length - MAX_NOTES);
}

export const lastCallNotes = (m: CallerMemory, beforeCall = m.calls) => {
  const prev = Math.max(...m.notes.filter((n) => n.call < beforeCall).map((n) => n.call), -1);
  return prev < 0 ? [] : m.notes.filter((n) => n.call === prev).map((n) => n.text);
};

export const pendingCallback = (jobs: CallbackJob[]) => jobs.filter((j) => j.status === "scheduled" || j.status === "ringing").at(-1) ?? null;

function callbackView(j: CallbackJob | null): CallbackView | null {
  if (!j) return null;
  return { id: j.id, dueAt: j.dueAt, promise: j.promise, status: j.status, target: j.route.startsWith("phone:") ? "phone" : "browser" };
}

function chaptersView(m: CallerMemory | null): ChapterView[] {
  const p = m?.story ?? { told: 0, choices: {}, finishedTimes: 0 };
  return CHAPTERS.map((ch, i) => {
    const picked = ch.choice && p.choices[ch.choice.key] !== undefined && (i < p.told || p.awaitingChoice !== ch.id) ? p.choices[ch.choice.key]! : null;
    const opt = picked ? ch.choice?.options.find((o) => o.value === picked) : undefined;
    const state: ChapterView["state"] =
      p.awaitingChoice === ch.id ? "awaiting" : i < p.told ? "told" : i === p.told ? "next" : "locked";
    return {
      id: ch.id,
      n: i + 1,
      title: ch.title,
      state,
      picked: opt ? { value: opt.value, label: opt.label } : null,
      options: (ch.choice?.options ?? []).map((o) => ({ value: o.value, label: o.label })),
    };
  });
}

/** Notes are written for Kobe ("you" = Kobe); the page speaks to the caller. */
export function noteForPage(n: string): string {
  // Quoted parts are Kobe's own words to the caller; leave them as they are.
  return n
    .split(/("[^"]*")/)
    .map((part) =>
      part.startsWith('"')
        ? part
        : part
            .replace(/\byour\b/g, "Kobe's")
            .replace(/\byou\b/g, "Kobe")
            .replace(/\btheir\b/g, "your")
            .replace(/\b(they|them)\b/g, "you"),
    )
    .join("");
}

export function memoryView(m: CallerMemory | null, jobs: CallbackJob[]): MemoryView {
  return {
    known: Boolean(m && m.calls > 0),
    name: m?.name ?? null,
    lang: m?.lang ?? "en",
    detail: m?.detail ?? null,
    calls: m?.calls ?? 0,
    townsWon: m?.townsWon ?? [],
    townsLost: m?.townsLost ?? [],
    riddlesSolved: m?.riddles.solved.length ?? 0,
    riddlesAsked: m?.riddles.asked.length ?? 0,
    riddlesTotal: RIDDLES.length,
    story: {
      title: STORY.title,
      told: m?.story.told ?? 0,
      total: CHAPTERS.length,
      finishedTimes: m?.story.finishedTimes ?? 0,
      chapters: chaptersView(m),
    },
    callback: callbackView(pendingCallback(jobs)),
    lastCall: m ? (m.calls > 0 ? m.notes.filter((n) => n.call === m.calls).map((n) => noteForPage(n.text)) : []) : [],
  };
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Plain-English summary of what Kobe remembers, for the first user turn of a call. */
export function memoryBrief(m: CallerMemory, opts: { now: Date; tz: string; callback?: CallbackJob | null; pending?: CallbackJob | null }): string[] {
  const lines: string[] = [];
  const first = m.calls <= 1;
  lines.push(first ? "This is the first time this caller has phoned you. You do not know them yet." : `This caller has phoned you ${m.calls - 1} time${m.calls === 2 ? "" : "s"} before.`);
  lines.push(m.name ? `Their first name: ${m.name}.` : "You do not know their name yet; ask for their first name early, warmly.");
  lines.push(`Preferred language: ${m.lang === "sw" ? "Kiswahili" : "English (with a little Kiswahili)"}.`);
  if (m.detail) lines.push(`The one personal thing they shared: ${m.detail}. A family phone may be answered by someone else, so do not say it straight away; bring it up kindly later in the call, once you know you are talking to them.`);
  if (m.townsWon.length) lines.push(`Towns they have given you when stumped (your winnings): ${list(m.townsWon)}.`);
  if (m.townsLost.length) lines.push(`Towns you had to give them when they stumped you: ${list(m.townsLost)}.`);
  if (m.riddles.asked.length) lines.push(`Riddles: you have asked them ${m.riddles.asked.length}; they solved ${m.riddles.solved.length}. The riddle tools never repeat one.`);
  const s = m.story;
  if (storyFinished(s) && s.told > 0) {
    lines.push(`Story: they have heard all of "${STORY.title.en}" (${s.finishedTimes} time${s.finishedTimes === 1 ? "" : "s"}). You can offer to tell it again with different choices.`);
  } else if (s.told > 0) {
    const picks = Object.entries(s.choices)
      .map(([k, v]) => choiceLabel(k, v, "en"))
      .filter(Boolean);
    lines.push(
      `Story "${STORY.title.en}": they have heard ${s.told} of ${CHAPTERS.length} chapters.` +
        (picks.length ? ` Their choices so far: ${list(picks as string[])}.` : "") +
        (s.awaitingChoice ? " They had not yet made the choice at the end of the last chapter." : ""),
    );
  }
  const last = lastCallNotes(m);
  if (last.length) lines.push(`Last call: ${last.join("; ")}.`);
  if (opts.callback) {
    lines.push(`IMPORTANT: this is the callback you promised. You are phoning them, as you said you would, ${opts.callback.promise ? `to ${opts.callback.promise.replace(/^to\s+/i, "")}` : "to continue"}. Your greeting already said you are calling back.`);
  } else if (opts.pending) {
    lines.push(`You have promised to call them back ${describeWhen(new Date(opts.pending.dueAt), opts.now, opts.tz, "en")} ${opts.pending.promise ? `to ${opts.pending.promise.replace(/^to\s+/i, "")}` : ""}.`);
  }
  return lines;
}

/**
 * Up to two remembered things for the greeting ("Last time you gave me
 * Kisumu... and in our story you chose the forest"), most vivid first: a town
 * from the last call, the story, a town they won from Kobe. Never their
 * personal detail: a family phone may be answered by someone else, so Kobe
 * keeps that for later in the call.
 */
export function recallLines(m: CallerMemory, lang: Lang, max = 2): string[] {
  const sw = lang === "sw";
  // Greetings are built from memory as it was before this call started.
  const last = lastCallNotes(m, m.calls + 1);
  const town = last.map((n) => /gave you the town of ([^,]+?) for/.exec(n)?.[1]).find(Boolean);
  const lost = last.map((n) => /you gave them ([^,.]+)$/.exec(n)?.[1]).find(Boolean);
  const out: string[] = [];
  if (town) out.push(sw ? `Mara ya mwisho ulinipa mji wa ${town}. Hehehe, bado ni wangu!` : `Last time you gave me ${town}. Hehehe, it is still mine!`);
  const p = m.story;
  if (p.told > 0 && !storyFinished(p)) {
    if (p.awaitingChoice) out.push(sw ? "Hadithi yetu ilisimama njiapanda, ikisubiri uchague." : "Our story stopped at a turning point, waiting for your choice.");
    else {
      const lastKey = CHAPTERS.slice(0, p.told).map((c) => c.choice?.key).filter((k): k is string => Boolean(k && p.choices[k])).at(-1);
      const label = lastKey ? choiceLabel(lastKey, p.choices[lastKey]!, lang) : null;
      if (label) out.push(sw ? `Kwenye hadithi yetu, ulichagua ${label}.` : `In our story, you chose to ${label}.`);
    }
  }
  if (lost) out.push(sw ? `Bado una mji wangu wa ${lost}, mwerevu wewe!` : `You still have my town of ${lost}, you clever one!`);
  if (!town && m.townsWon.length) out.push(sw ? `Bado nina mji wa ${m.townsWon.at(-1)} ulionipa!` : `I still keep the town of ${m.townsWon.at(-1)} that you gave me!`);
  return out.slice(0, max);
}

/** One remembered thing (kept for callers that want a single line). */
export const recallLine = (m: CallerMemory, lang: Lang): string => recallLines(m, lang, 1)[0] ?? "";

/**
 * Kobe's first words on a call. `returning` = this caller has phoned before.
 * Every call Kobe places himself (a promised callback, or "call my phone" on
 * the page) says in its first words, in character, that a computer gives him
 * his voice: whoever picks up may never have heard of him.
 */
export function greetingFor(m: CallerMemory | null, opts: { returning: boolean; callback?: CallbackJob | null; lang?: Lang; outbound?: boolean }): string {
  const lang = opts.lang ?? m?.lang ?? "en";
  const sw = lang === "sw";
  const name = m?.name;
  if (opts.callback) {
    return sw
      ? `Hodi hodi${name ? `, ${name}` : ""}! Ni mimi, Babu Kobe, nakupigia kama nilivyoahidi; kompyuta hunipa sauti yangu. Uko tayari?`
      : `Hodi hodi${name ? `, ${name}` : ""}! It is Babu Kobe, calling you back, just as I promised; a computer gives me my voice. Are you ready, my grandchild?`;
  }
  if (opts.outbound) {
    // Kobe is the visitor at their door: "Hodi hodi!". One remembered thing at most, to keep it short.
    if (opts.returning && name && m) {
      const recall = recallLines(m, lang, 1).join(" ");
      return sw
        ? `Hodi hodi, ${name}! Ni mimi, Babu Kobe, nakupigia kama ulivyoomba; kompyuta hunipa sauti yangu. ${recall ? `${recall} ` : ""}Leo tufanye nini: kitendawili au hadithi?`
        : `Hodi hodi, ${name}! It is Babu Kobe, phoning you as you asked; a computer gives me my voice. ${recall ? `${recall} ` : ""}What shall it be today: a riddle, or our story?`;
    }
    if (opts.returning) {
      return sw
        ? "Hodi hodi! Ni mimi, Babu Kobe, nakupigia kama ulivyoomba; kompyuta hunipa sauti yangu. Uniambie jina lako tena, mjukuu wangu?"
        : "Hodi hodi! It is Babu Kobe, phoning you as you asked; a computer gives me my voice. Tell me your name again, my grandchild?";
    }
    return sw
      ? "Hodi hodi! Mimi ni Babu Kobe, kobe msimulizi anayeishi ndani ya simu, nakupigia kama ulivyoomba; kompyuta hunipa sauti yangu. Jina lako la kwanza ni nani, mjukuu wangu?"
      : "Hodi hodi! I am Babu Kobe, a storytelling tortoise who lives in the telephone, phoning you as you asked; a computer gives me my voice. What is your first name, my grandchild?";
  }
  if (opts.returning && name && m) {
    const recall = recallLines(m, lang).join(" ");
    return lang === "sw"
      ? `Aah, ${name}! Karibu tena chini ya mbuyu wangu. ${recall ? `${recall} ` : ""}Leo tufanye nini: kitendawili au hadithi?`
      : `Aah, ${name}, my grandchild! Welcome back under my baobab. ${recall ? `${recall} ` : ""}What shall it be today: a riddle, or our story?`;
  }
  if (opts.returning) {
    return lang === "sw"
      ? "Karibu tena chini ya mbuyu wangu! Ni mimi, Babu Kobe. Uniambie jina lako tena, mjukuu wangu?"
      : "Welcome back under my baobab! It is Babu Kobe. Tell me your name again, my grandchild?";
  }
  // First call. Kobe is the host, so he welcomes ("Karibu"); "Hodi" is the
  // visitor's word and only fits when he phones the caller. The first call
  // also says plainly, in character, that a computer gives him his voice.
  return lang === "sw"
    ? "Karibu, karibu chini ya mbuyu wangu! Mimi ni Babu Kobe, kobe msimulizi anayeishi ndani ya simu; kompyuta hunipa sauti yangu. Jina lako la kwanza ni nani, mjukuu wangu?"
    : "Karibu, karibu! Come and sit under my baobab. I am Babu Kobe, a storytelling tortoise who lives in the telephone; a computer gives me my voice. What is your first name, my grandchild?";
}
