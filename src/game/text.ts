// Small text helpers shared by the riddle checker, story choices and the offline brain.

/** Lowercase, strip accents and punctuation, collapse spaces. Keeps apostrophes out. */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export const words = (text: string): string[] => normalize(text).split(" ").filter(Boolean);

/** Levenshtein distance, early exit above `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Close enough for speech-to-text noise: one slip in 5+ letters, two in 9+. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n < 5) return false;
  return editDistance(a, b, 2) <= (n >= 9 ? 2 : 1);
}

/** True when the phrase's words appear in order, next to each other, in the utterance. */
export function containsPhrase(utterance: string[], phrase: string[], fuzzy = true): boolean {
  if (!phrase.length || phrase.length > utterance.length) return false;
  for (let i = 0; i + phrase.length <= utterance.length; i++) {
    let ok = true;
    for (let j = 0; j < phrase.length; j++) {
      const u = utterance[i + j]!;
      const p = phrase[j]!;
      if (!(u === p || (fuzzy && sameWord(u, p)))) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/** Drops "Babu Kobe," / "Kobe," at the start or end, so addressing him is not taken as an answer. */
export function stripVocative(text: string): string {
  return text
    .replace(/^\s*(?:(?:babu|grandpa|grandfather)\s+)?kobe\b[\s,.!:;-]*/i, "")
    .replace(/[\s,.!:;-]*\b(?:(?:babu|grandpa|grandfather)\s+)?kobe[\s.!?]*$/i, "")
    .trim();
}

/** "eldama ravine" → "Eldama Ravine". Only the first letter of each word, so "don't" never becomes "Don'T". */
export const titleCase = (s: string) => s.replace(/(^|[\s-])(\p{Ll})/gu, (_, before: string, c: string) => before + c.toUpperCase());
