// Per-call state shared by the session, the tools and the offline brain.

import type { CallbackJob, CallerMemory, Lang, Store } from "../store/types.ts";
import type { Channel } from "../view.ts";

export interface CallState {
  callId: string;
  channel: Channel;
  memory: CallerMemory;
  lang: Lang;
  tz: string;
  /** Where a promised callback should ring ("sim:...", "client:...", "phone:+..."), or null if nowhere. */
  callbackRoute: string | null;
  /** Set when this call is Kobe calling back as promised. */
  answeringCallback: CallbackJob | null;
  activeRiddle: { id: string; tries: number; hintGiven: boolean } | null;
  /** The last riddle that was closed, so a late "nakupa mji" still lands. */
  lastRiddle: { id: string; outcome: "solved" | "forfeited" | "pending-town" } | null;
  /** True once a story chapter has been told in this call (Paukwa is needed only once). */
  storyOpened: boolean;
  /** The caller said "Forget me": stop saving anything for the rest of the call. */
  forgotten: boolean;
  endRequested: { reason: string } | null;
  lastTool: string | null;
  /** What the last tool returned, so the offline brain can finish a step Claude started. */
  lastResult: { name: string; data: Record<string, unknown>; speak?: string } | null;
  startedAt: number;
}

/** What tools and the offline brain may do to the call. Implemented by the session. */
export interface CallHost {
  readonly state: CallState;
  readonly store: Store;
  now(): Date;
  /** Persists the caller's memory and pushes the update to their page. */
  saveMemory(): Promise<void>;
  setLanguage(lang: Lang): void;
  scheduleCallback(input: { dueAt: Date; promise: string }): Promise<CallbackJob>;
  /** Cancels any waiting callback for this caller. Returns how many were cancelled. */
  cancelCallback(): Promise<number>;
  forgetCaller(): Promise<void>;
  requestEnd(reason: string): void;
}
