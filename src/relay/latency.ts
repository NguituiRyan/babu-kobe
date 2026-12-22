// Per-turn latency, so slow turns can be explained: when the caller first
// heard something (a filler or Claude's words), when Claude's own words
// started, and what each model round spent its time on.

import { config } from "../config.ts";
import type { LlmResult, StreamTiming } from "../agent/llm.ts";

export interface RoundTiming extends Partial<StreamTiming> {
  usage?: LlmResult["usage"];
}

export interface TurnTiming {
  callId: string;
  /** First words on the line, filler or not (ms from the start of the turn). */
  firstSoundMs: number | null;
  /** The filler that was said first, if one was. */
  filler: string | null;
  /** Claude's own first spoken word (ms from the start of the turn). */
  claudeFirstTextMs: number | null;
  rounds: RoundTiming[];
}

let sink: ((t: TurnTiming) => void) | null = null;

/** Receive every turn's timing (the live smoke test uses this). */
export function onTurnTiming(fn: ((t: TurnTiming) => void) | null) {
  sink = fn;
}

export function reportTurn(t: TurnTiming) {
  sink?.(t);
  if (!config.llm.logLatency) return;
  const rounds = t.rounds
    .map((r, i) => {
      const u = r.usage;
      return `r${i}: start ${r.startMs ?? "-"} think ${r.firstThinkingMs ?? "-"} (${r.thinkingChars ?? 0} ch) text ${r.firstTextMs ?? "-"} tool ${r.firstToolMs ?? "-"}${u ? ` in ${u.input}+${u.cacheRead}r+${u.cacheWrite}w out ${u.output}` : ""}`;
    })
    .join(" | ");
  console.log(`[call ${t.callId}] latency: sound ${t.firstSoundMs ?? "-"}${t.filler ? ` (filler "${t.filler}")` : ""}, claude ${t.claudeFirstTextMs ?? "-"} ms; ${rounds}`);
}
