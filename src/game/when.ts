// Time-zone arithmetic for callbacks ("tomorrow at seven"), without a library.

import type { Lang } from "../store/types.ts";

export const DEFAULT_TZ = "Africa/Nairobi";

export function validTz(tz: string | undefined): string | undefined {
  if (!tz || tz.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

/** A sensible guess from a phone number's country code. */
export function tzForPhone(e164: string): string {
  const table: [string, string][] = [
    ["+254", "Africa/Nairobi"], ["+255", "Africa/Dar_es_Salaam"], ["+256", "Africa/Kampala"], ["+250", "Africa/Kigali"],
    ["+44", "Europe/London"], ["+1", "America/New_York"], ["+27", "Africa/Johannesburg"], ["+234", "Africa/Lagos"],
  ];
  return table.find(([p]) => e164.startsWith(p))?.[1] ?? DEFAULT_TZ;
}

interface Parts { year: number; month: number; day: number; hour: number; minute: number; weekday: string }

export function zonedParts(at: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "long",
  });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { year: +p.year!, month: +p.month!, day: +p.day!, hour: +p.hour! % 24, minute: +p.minute!, weekday: p.weekday! };
}

function offsetMinutes(at: number, tz: string): number {
  const p = zonedParts(new Date(at), tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return Math.round((asUtc - Math.floor(at / 60000) * 60000) / 60000);
}

/** The instant when the wall clock in `tz` shows the given local date and time. */
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let t = guess - offsetMinutes(guess, tz) * 60000;
  t = guess - offsetMinutes(t, tz) * 60000;
  return new Date(t);
}

/** "today"/"tomorrow" at HH:MM in the caller's zone. */
export function localTimeToInstant(now: Date, tz: string, day: "today" | "tomorrow", hhmm: string): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const today = zonedParts(now, tz);
  const base = new Date(Date.UTC(today.year, today.month - 1, today.day + (day === "tomorrow" ? 1 : 0)));
  return zonedToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), h, min, tz);
}

const SW_HOURS = ["sita", "saba", "nane", "tisa", "kumi", "kumi na moja", "kumi na mbili", "moja", "mbili", "tatu", "nne", "tano"];

/** Words Kobe can say: "in 2 minutes", "this evening at 7:00", "kesho saa moja jioni". */
export function describeWhen(at: Date, now: Date, tz: string, lang: Lang): string {
  const mins = Math.round((at.getTime() - now.getTime()) / 60000);
  if (mins < 60) {
    if (lang === "sw") return `baada ya dakika ${Math.max(1, mins)}`;
    return `in ${Math.max(1, mins)} minute${mins === 1 ? "" : "s"}`;
  }
  const p = zonedParts(at, tz);
  const n = zonedParts(now, tz);
  const sameDay = p.year === n.year && p.month === n.month && p.day === n.day;
  const tomorrow = new Date(Date.UTC(n.year, n.month - 1, n.day + 1));
  const isTomorrow = p.year === tomorrow.getUTCFullYear() && p.month === tomorrow.getUTCMonth() + 1 && p.day === tomorrow.getUTCDate();
  if (lang === "sw") {
    // Swahili time counts from 6 a.m.: 7 a.m. is "saa moja asubuhi".
    const sw = SW_HOURS[p.hour % 12]!;
    const part = p.hour < 12 ? "asubuhi" : p.hour < 16 ? "mchana" : p.hour < 19 ? "jioni" : "usiku";
    const mm = p.minute ? ` na dakika ${p.minute}` : "";
    const day = sameDay ? "leo" : isTomorrow ? "kesho" : p.weekday;
    return `${day} saa ${sw}${mm} ${part}`;
  }
  const h12 = p.hour % 12 || 12;
  const clock = `${h12}${p.minute ? `:${String(p.minute).padStart(2, "0")}` : ""}`;
  const part = p.hour < 12 ? "in the morning" : p.hour < 17 ? "in the afternoon" : p.hour < 21 ? "in the evening" : "at night";
  const day = sameDay ? "today" : isTomorrow ? "tomorrow" : `on ${p.weekday}`;
  return `${day} at ${clock} ${part}`;
}
