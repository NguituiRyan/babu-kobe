// Retention: a caller Kobe has not heard from for a while is forgotten, by
// phone number or browser alike: their name, language, detail, game progress
// and any finished callbacks. Runs at start-up and then once a day.

import type { Store } from "./store/types.ts";

const DAY_MS = 24 * 3600_000;

/** Forgets callers last heard from more than `days` days before `now`. */
export async function forgetIdleCallers(store: Store, days: number, now = new Date()) {
  const cutoff = new Date(now.getTime() - days * DAY_MS).toISOString();
  return store.forgetIdle(cutoff);
}

/** Runs retention now and every 24 hours; returns a function that stops it. */
export function startRetention(store: Store, days: number, clock: () => Date = () => new Date()): () => void {
  const run = async () => {
    try {
      const r = await forgetIdleCallers(store, days, clock());
      if (r.callers || r.callbacks) console.log(`[retention] forgot ${r.callers} caller(s) and ${r.callbacks} old callback(s) not heard from in ${days} days`);
    } catch (err) {
      console.error("[retention] could not tidy old memories:", (err as Error).message);
    }
  };
  void run();
  const timer = setInterval(() => void run(), DAY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
