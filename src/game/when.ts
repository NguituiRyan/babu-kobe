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

// US and Canadian area codes outside Eastern time. Any +1 number not listed is taken as Eastern.
const NANP_ZONES: [string, string][] = [
  [
    "America/Los_Angeles",
    "209 213 279 310 323 341 350 369 408 415 424 442 510 530 559 562 619 626 628 650 657 661 669 707 714 747 760 805 818 820 831 840 858 909 916 925 949 951 " +
      "206 253 360 425 509 564 458 503 541 971 702 725 775",
  ],
  ["America/Vancouver", "236 250 257 604 672 778"],
  ["America/Denver", "303 719 720 970 983 385 435 801 505 575 406 307 208 986 915"],
  ["America/Phoenix", "480 520 602 623 928"],
  ["America/Edmonton", "368 403 587 780 825"],
  [
    "America/Chicago",
    "210 214 254 281 325 346 361 409 430 432 469 512 682 713 726 737 806 817 830 832 903 936 940 945 956 972 979 " +
      "217 224 309 312 331 447 464 618 630 708 773 779 815 847 872 218 320 507 612 651 763 952 262 274 414 534 608 715 920 " +
      "314 417 557 573 636 660 816 975 319 515 563 641 712 316 620 785 913 308 402 531 405 539 572 580 918 327 479 501 870 " +
      "225 318 337 504 985 228 601 662 769 205 251 256 334 659 938 615 629 731 901 931 701 605",
  ],
  ["America/Winnipeg", "204 431 584"],
  ["America/Regina", "306 474 639"],
  ["America/Halifax", "902 782 506"],
  ["America/St_Johns", "709"],
  ["America/Anchorage", "907"],
  ["Pacific/Honolulu", "808"],
];
const AREA_CODE_TZ = new Map(NANP_ZONES.flatMap(([tz, codes]) => codes.split(" ").map((c) => [c, tz] as const)));

/** A sensible guess from a phone number: the country code, and for +1 numbers the area code. */
export function tzForPhone(e164: string): string {
  if (/^\+1\d{10}$/.test(e164)) return AREA_CODE_TZ.get(e164.slice(2, 5)) ?? "America/New_York";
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
const SW_ONES = ["", "moja", "mbili", "tatu", "nne", "tano", "sita", "saba", "nane", "tisa"];
const SW_TENS = ["", "kumi", "ishirini", "thelathini", "arobaini", "hamsini", "sitini", "sabini", "themanini", "tisini"];
const SW_DAYS: Record<string, string> = {
  Monday: "Jumatatu", Tuesday: "Jumanne", Wednesday: "Jumatano", Thursday: "Alhamisi", Friday: "Ijumaa", Saturday: "Jumamosi", Sunday: "Jumapili",
};

/** A number from 1 to 99 in Kiswahili words: 2 "mbili", 15 "kumi na tano", 45 "arobaini na tano". */
export function swNumber(n: number): string {
  if (n < 1 || n > 99 || !Number.isInteger(n)) return String(n);
  const tens = SW_TENS[Math.floor(n / 10)]!;
  const ones = SW_ONES[n % 10]!;
  return tens && ones ? `${tens} na ${ones}` : tens || ones;
}

/** Swahili time: the day counts from six in the morning, so 07:00 is "saa moja asubuhi" and 19:00 "saa moja jioni". */
function swClock(hour: number, minute: number): string {
  const part = (h: number) => (h < 4 ? "usiku" : h < 6 ? "alfajiri" : h < 12 ? "asubuhi" : h < 16 ? "mchana" : h < 20 ? "jioni" : "usiku");
  const at = (h: number) => `saa ${SW_HOURS[h % 12]!}`;
  if (minute === 0) return `${at(hour)} ${part(hour)}`;
  if (minute === 15) return `${at(hour)} na robo ${part(hour)}`;
  if (minute === 30) return `${at(hour)} na nusu ${part(hour)}`;
  if (minute === 45) return `${at(hour + 1)} kasoro robo ${part(hour)}`;
  return `${at(hour)} na dakika ${swNumber(minute)} ${part(hour)}`;
}

/** Words Kobe can say: "in 2 minutes", "today at 7 in the evening", "kesho saa moja jioni". */
export function describeWhen(at: Date, now: Date, tz: string, lang: Lang): string {
  const mins = Math.round((at.getTime() - now.getTime()) / 60000);
  if (mins < 60) {
    if (lang === "sw") return `baada ya dakika ${swNumber(Math.max(1, mins))}`;
    return `in ${Math.max(1, mins)} minute${mins === 1 ? "" : "s"}`;
  }
  const p = zonedParts(at, tz);
  const n = zonedParts(now, tz);
  const sameDay = p.year === n.year && p.month === n.month && p.day === n.day;
  const tomorrow = new Date(Date.UTC(n.year, n.month - 1, n.day + 1));
  const isTomorrow = p.year === tomorrow.getUTCFullYear() && p.month === tomorrow.getUTCMonth() + 1 && p.day === tomorrow.getUTCDate();
  if (lang === "sw") {
    const day = sameDay ? "leo" : isTomorrow ? "kesho" : (SW_DAYS[p.weekday] ?? p.weekday);
    return `${day} ${swClock(p.hour, p.minute)}`;
  }
  const h12 = p.hour % 12 || 12;
  const clock = `${h12}${p.minute ? `:${String(p.minute).padStart(2, "0")}` : ""}`;
  const part = p.hour < 12 ? "in the morning" : p.hour < 17 ? "in the afternoon" : p.hour < 21 ? "in the evening" : "at night";
  const day = sameDay ? "today" : isTomorrow ? "tomorrow" : `on ${p.weekday}`;
  return `${day} at ${clock} ${part}`;
}
