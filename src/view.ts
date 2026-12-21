// Shapes shared by the server and the demo page (web/app.ts imports these as types only).

export type Lang = "en" | "sw";
export type Bi = { en: string; sw: string };

export interface ChapterView {
  id: string;
  n: number;
  title: Bi;
  /** told = heard and chosen; awaiting = heard, choice pending; next = the one he will tell next; locked = later. */
  state: "told" | "awaiting" | "next" | "locked";
  /** The choice the caller made at the end of this chapter, if any. */
  picked: { value: string; label: Bi } | null;
  /** The two options at the end of this chapter (none for the final chapter). */
  options: { value: string; label: Bi }[];
}

export interface CallbackView {
  id: string;
  dueAt: string;
  promise: string;
  status: "scheduled" | "ringing" | "answered" | "missed" | "failed" | "cancelled";
  /** "browser" (this page), "phone" or "sim". */
  target: "browser" | "phone";
}

export interface MemoryView {
  /** False until Kobe has met this visitor on a call. */
  known: boolean;
  name: string | null;
  lang: Lang;
  detail: string | null;
  calls: number;
  /** Towns the caller gave Kobe (he won them). */
  townsWon: string[];
  /** Towns Kobe gave the caller (he lost them). */
  townsLost: string[];
  riddlesSolved: number;
  riddlesAsked: number;
  riddlesTotal: number;
  story: {
    title: Bi;
    told: number;
    total: number;
    finishedTimes: number;
    chapters: ChapterView[];
  };
  callback: CallbackView | null;
  /** What happened on the most recent call, newest last. */
  lastCall: string[];
}

export interface ConfigView {
  brain: "claude" | "offline";
  model: string;
  storage: "json" | "postgres" | "memory";
  twilio: boolean;
  browserCalling: boolean;
  phoneNumber: string;
  callMePrefixes: string[];
  maxCallSeconds: number;
}

export type Channel = "phone" | "browser" | "sim";

export type PageEvent =
  | { type: "hello"; memory: MemoryView }
  | { type: "memory"; memory: MemoryView }
  | { type: "call"; callId: string; state: "started" | "ended"; channel: Channel; direction: "inbound" | "outbound"; callback: boolean }
  | { type: "transcript"; callId: string; speaker: "caller" | "kobe"; text: string; interrupted?: boolean }
  | { type: "tool"; callId: string; name: string; ok: boolean; summary: string }
  | { type: "lang"; callId: string; lang: Lang }
  /** A scheduled callback is ringing this page (simulator mode, no Twilio). Answer by opening /sim with callbackId. */
  | { type: "ring"; jobId: string; promise: string; lang: Lang }
  | { type: "ring-stop"; jobId: string; status: string };

/** Messages the /sim socket accepts from the page (the same shapes Twilio sends on /relay). */
export type SimClientMessage =
  | { type: "setup"; customParameters: { visitor: string; tz?: string; callbackId?: string } }
  | { type: "prompt"; voicePrompt: string; lang?: string; last: true }
  | { type: "dtmf"; digit: string }
  | { type: "interrupt"; utteranceUntilInterrupt: string; durationUntilInterruptMs: number };

/** Messages the server sends on /sim (the same shapes it sends Twilio on /relay). */
export type SimServerMessage =
  | { type: "text"; token: string; last: boolean; lang?: string }
  | { type: "language"; ttsLanguage: string; transcriptionLanguage: string }
  | { type: "end"; handoffData?: string }
  | { type: "error"; description: string };
