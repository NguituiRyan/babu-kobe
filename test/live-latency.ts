// Latency bookkeeping for the live scripts (smoke, live:sw): for each turn,
// the first sound the caller heard (filler or not), Claude's own first word,
// and what the first model round spent its time on.

import { onTurnTiming, type TurnTiming } from "../src/relay/latency.ts";

interface Row {
  turn: string;
  firstSoundMs: number | null;
  filler: string | null;
  claudeMs: number | null;
  startMs: number | null;
  thinkingChars: number;
  cacheRead: number;
  cacheWrite: number;
  uncached: number;
}

const rows: Row[] = [];
let pending: TurnTiming[] = [];
onTurnTiming((t) => pending.push(t));

/** Call before a turn starts. */
export function beginTurn() {
  pending = [];
}

/** Call after the turn's reply is complete; `firstTokenMs` is what the client measured. */
export function endTurn(turn: string, firstTokenMs: number | null) {
  const t = pending[0];
  const r0 = t?.rounds[0];
  rows.push({
    turn,
    firstSoundMs: firstTokenMs,
    filler: t?.filler ?? null,
    claudeMs: t?.claudeFirstTextMs ?? null,
    startMs: r0?.startMs ?? null,
    thinkingChars: r0?.thinkingChars ?? 0,
    cacheRead: r0?.usage?.cacheRead ?? 0,
    cacheWrite: r0?.usage?.cacheWrite ?? 0,
    uncached: r0?.usage?.input ?? 0,
  });
}

const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return "n/a";
  const median = s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
  return `median ${Math.round(median)} ms, p90 ${s[Math.min(s.length - 1, Math.floor(s.length * 0.9))]} ms, max ${s.at(-1)} ms (n=${s.length})`;
};

export function printLatency() {
  console.log("\n=== Latency per turn (ms from the caller's words; local simulator, no phone STT/TTS)");
  console.log("  sound  claude  msgStart  think(ch)  cache r/w/new   filler        turn");
  for (const r of rows) {
    console.log(
      `  ${String(r.firstSoundMs ?? "-").padStart(5)}  ${String(r.claudeMs ?? "-").padStart(6)}  ${String(r.startMs ?? "-").padStart(8)}  ${String(r.thinkingChars).padStart(9)}  ${`${r.cacheRead}/${r.cacheWrite}/${r.uncached}`.padStart(14)}   ${(r.filler ?? "").padEnd(12)}  ${r.turn.slice(0, 48)}`,
    );
  }
  const num = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null);
  console.log(`\n  first sound (filler or words): ${stats(num(rows.map((r) => r.firstSoundMs)))}`);
  console.log(`  Claude's own first word:        ${stats(num(rows.map((r) => r.claudeMs)))}`);
  console.log(`  message_start (prompt read):    ${stats(num(rows.map((r) => r.startMs)))}`);
  console.log(`  turns that needed a filler:     ${rows.filter((r) => r.filler).length} of ${rows.length}`);
  const read = rows.reduce((a, r) => a + r.cacheRead, 0);
  const total = rows.reduce((a, r) => a + r.cacheRead + r.cacheWrite + r.uncached, 0);
  console.log(`  prompt tokens served from cache: ${total ? Math.round((100 * read) / total) : 0}% (${read} of ${total}, first rounds)`);
}
