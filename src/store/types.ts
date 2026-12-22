// What Babu Kobe remembers about each caller, and the callbacks he has promised.
//
// Privacy: a caller is known only by a first name, a preferred language and at
// most one personal detail they chose to share. Memory is keyed by caller ID
// (phone calls) or by a random private visitor id kept in the browser.

export type Lang = "en" | "sw";

export interface StoryProgress {
  /** Chapters told so far (0 = not started). */
  told: number;
  /** Choice key -> option value, e.g. { path: "forest" }. */
  choices: Record<string, string>;
  /** Set when a chapter was told but the caller has not chosen yet. */
  awaitingChoice?: string;
  /** How many times the caller has heard the whole story. */
  finishedTimes: number;
}

export interface MemoryNote {
  call: number;
  text: string;
}

export interface CallerMemory {
  /** "phone:+254712345678" or "visitor:<random id>". */
  key: string;
  name?: string;
  lang: Lang;
  /** One personal detail the caller volunteered (e.g. "has a football match on Saturday"). */
  detail?: string;
  /** IANA time zone, for scheduling callbacks at a local time. */
  tz?: string;
  calls: number;
  firstCallAt: string;
  lastCallAt?: string;
  riddles: {
    asked: string[];
    solved: string[];
    forfeited: string[];
  };
  /** Towns the caller gave Kobe when stumped (nakupa mji). */
  townsWon: string[];
  /** Towns Kobe gave the caller when he was stumped by their riddle. */
  townsLost: string[];
  story: StoryProgress;
  /** Short notes of what happened, tagged with the call number (newest last, capped). */
  notes: MemoryNote[];
  updatedAt: string;
}

export type CallbackStatus = "scheduled" | "ringing" | "answered" | "missed" | "failed" | "cancelled";

export interface CallbackJob {
  id: string;
  memoryKey: string;
  /** Where to ring: "sim:<visitorId>", "client:<identity>" or "phone:+E164". */
  route: string;
  dueAt: string;
  /** What Kobe promised, in his words ("to tell you what Fisi did"). */
  promise: string;
  lang: Lang;
  status: CallbackStatus;
  source: "kobe" | "page";
  createdAt: string;
  updatedAt: string;
  callSid?: string;
}

export interface Store {
  readonly kind: "json" | "postgres" | "memory";
  getMemory(key: string): Promise<CallerMemory | null>;
  saveMemory(memory: CallerMemory): Promise<void>;
  deleteMemory(key: string): Promise<void>;

  saveJob(job: CallbackJob): Promise<void>;
  getJob(id: string): Promise<CallbackJob | null>;
  /** Jobs with status "scheduled" whose dueAt is at or before `nowIso`. */
  dueJobs(nowIso: string): Promise<CallbackJob[]>;
  jobsFor(memoryKey: string): Promise<CallbackJob[]>;
  /** Every job in one status (the scheduler uses this to tidy up after a restart). */
  jobsWithStatus(status: CallbackStatus): Promise<CallbackJob[]>;
  deleteJobsFor(memoryKey: string): Promise<void>;
  countScheduled(): Promise<number>;
  /**
   * Retention: forgets every caller last heard from before `cutoffIso` (their
   * memory and their callbacks), unless a callback for them is still to ring,
   * and drops finished callbacks older than the cutoff.
   */
  forgetIdle(cutoffIso: string): Promise<{ callers: number; callbacks: number }>;

  close(): Promise<void>;
}

/** When this caller was last heard from: their last call, else their first. */
export function lastHeardAt(m: CallerMemory): number {
  const times = [m.lastCallAt, m.firstCallAt].map((t) => (t ? Date.parse(t) : NaN)).filter(Number.isFinite);
  return times.length ? Math.max(...times) : Date.parse(m.updatedAt);
}

/** A callback that has not finished yet. */
export const stillToRing = (j: CallbackJob) => j.status === "scheduled" || j.status === "ringing";

export function newMemory(key: string, now: Date, lang: Lang = "en"): CallerMemory {
  return {
    key,
    lang,
    calls: 0,
    firstCallAt: now.toISOString(),
    riddles: { asked: [], solved: [], forfeited: [] },
    townsWon: [],
    townsLost: [],
    story: { told: 0, choices: {}, finishedTimes: 0 },
    notes: [],
    updatedAt: now.toISOString(),
  };
}

/** Fills in fields added after a memory was first saved. */
export function normalizeMemory(m: CallerMemory): CallerMemory {
  return {
    ...m,
    lang: m.lang === "sw" ? "sw" : "en",
    calls: m.calls ?? 0,
    riddles: { asked: m.riddles?.asked ?? [], solved: m.riddles?.solved ?? [], forfeited: m.riddles?.forfeited ?? [] },
    townsWon: m.townsWon ?? [],
    townsLost: m.townsLost ?? [],
    story: { told: m.story?.told ?? 0, choices: m.story?.choices ?? {}, awaitingChoice: m.story?.awaitingChoice, finishedTimes: m.story?.finishedTimes ?? 0 },
    notes: m.notes ?? [],
  };
}
