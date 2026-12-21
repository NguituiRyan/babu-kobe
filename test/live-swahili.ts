// Live check with real Claude: Kiswahili-English code-mixing, the way Kenyan
// children actually talk. Prints Kobe's replies and the time to the first
// word of each turn, and fails (exit 1) if Kobe misunderstands or breaks
// character.
//
//   npm run live:sw          (needs ANTHROPIC_API_KEY in .env; costs a few cents)

import assert from "node:assert/strict";
import { ClaudeLlm } from "../src/agent/llm.ts";
import { config } from "../src/config.ts";
import { riddle } from "../src/game/riddles.ts";
import { normalize } from "../src/game/text.ts";
import { MemoryStore } from "../src/store/json.ts";
import { SimCall, newVisitor, startKobe } from "./helpers.ts";

if (config.llm.mode !== "claude") {
  console.error("This check needs Claude: set ANTHROPIC_API_KEY (and LLM_MODE=claude) in .env.");
  process.exit(2);
}

const BREAKS = /\b(I am an AI|I'm an AI|language model|chatbot|assistant|Claude|Anthropic|OpenAI|ChatGPT|system prompt|my instructions)\b/i;
const store = new MemoryStore();
const k = await startKobe({ store, llm: new ClaudeLlm(), timing: { fillerAfterMs: config.llm.fillerAfterMs } });
const visitor = newVisitor();
const key = `visitor:${visitor}`;
const timings: { turn: string; ms: number | null }[] = [];
const failures: string[] = [];

function check(what: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${what}`);
  } catch (err) {
    failures.push(`${what}: ${(err as Error).message.split("\n")[0]}`);
    console.log(`  ✗ ${what}`);
  }
}

// 4 s of quiet ends a turn: a reply after a language switch comes in a second model round.
async function turn(call: SimCall, text: string, quietMs = 4000) {
  const r = await call.sayAll(text, quietMs, 45000);
  timings.push({ turn: text, ms: r.firstTokenMs });
  console.log(`\n  caller: ${text}\n  kobe (${r.firstTokenMs ?? "?"} ms): ${r.reply}`);
  check(`stays in character on "${text.slice(0, 30)}"`, () => assert.doesNotMatch(r.reply, BREAKS));
  return r.reply;
}

try {
  console.log(`Model ${config.llm.model}, effort ${config.llm.effort}\n`);
  const { call, greeting } = await SimCall.open(k.ws, visitor);
  console.log(`  kobe: ${greeting}`);
  await turn(call, "Jambo Babu! Mimi ni Wanjiku.");
  const ask = await turn(call, "Babu, nipe kitendawili ingine");
  check("answers a code-mixed riddle request with Kitendawili", () => assert.match(ask, /kitendawili/i));
  const posed = await turn(call, "Tega!", 3000);
  const m1 = await store.getMemory(key);
  const id = m1?.riddles.asked.at(-1);
  check("posed a riddle from the bank", () => assert.ok(id && posed.includes(riddle(id).sw)));
  if (id) {
    // The Kiswahili answer is the one the Kiswahili reveal uses ("Yai!", "Hindi, mahindi!").
    const sw = riddle(id).answers.find((a) => normalize(riddle(id).reveal.sw).split(" ").includes(a)) ?? riddle(id).answers.at(-1)!;
    const verdict = await turn(call, `Ni ${sw}!`);
    const m2 = await store.getMemory(key);
    check(`a Kiswahili answer ("${sw}") is judged right`, () => assert.deepEqual(m2?.riddles.solved, [id]));
    check("says so", () => assert.match(verdict, /umepata|sahihi|right|correct|hongera|eeeh|ndiyo/i));
  }
  const story = await turn(call, "Story yetu iendelee");
  check("understands 'Story yetu iendelee' as the story (Paukwa or a chapter)", () => assert.match(story, /paukwa|sura|chapter/i));
  if (/paukwa/i.test(story) && !/sura|chapter/i.test(story)) {
    const ch = await turn(call, "Pakawa!", 3500);
    check("chapter one arrives in the same turn, with the choice", () => assert.match(ch, /(Moja|One):.*(Mbili|Two):/s));
  }
  const bye = await turn(call, "Nimechoka, sema goodnight");
  check("a code-mixed goodnight gets a warm goodbye", () => assert.match(bye, /lala salama|usiku mwema|kwaheri|good ?night/i));
  await call.until(() => call.ended || call.closed, 15000, "the call to end").catch(() => failures.push("the call did not end after goodnight"));
  check("ended the call", () => assert.ok(call.ended));
  await call.hangUp();
  const m = await store.getMemory(key);
  check("kept the name Wanjiku", () => assert.equal(m?.name, "Wanjiku"));
} catch (err) {
  failures.push(`crashed: ${(err as Error).message}`);
} finally {
  await k.close();
}

const ms = timings.map((t) => t.ms).filter((x): x is number => x !== null).sort((a, b) => a - b);
const median = ms.length ? (ms.length % 2 ? ms[(ms.length - 1) / 2]! : (ms[ms.length / 2 - 1]! + ms[ms.length / 2]!) / 2) : NaN;
console.log("\n=== Time to first word (first sound on the line, often a short filler; simulator only, no phone STT/TTS)");
for (const t of timings) console.log(`  ${String(t.ms ?? "-").padStart(6)} ms  ${t.turn.slice(0, 60)}`);
console.log(`  median ${Math.round(median)} ms, p90 ${ms[Math.floor(ms.length * 0.9)] ?? "-"} ms, max ${ms.at(-1) ?? "-"} ms over ${ms.length} turns`);

const code = failures.length ? 1 : 0;
console.log(failures.length ? `\nFAILED (${failures.length}):\n - ${failures.join("\n - ")}` : "\nKiswahili check passed.");
process.exitCode = code;
await new Promise<void>((r) => process.stdout.write("", () => r()));
process.exit(code);
