// Terminal simulator: talk to Babu Kobe over /sim, the same protocol Twilio
// uses on /relay. Type to speak, "#1" / "#2" to press keys, "/quit" to hang up.
//
//   npm run sim -- [name]        name picks a stable visitor (same name = same memory)
//   SIM_URL=ws://host/sim npm run sim

import { createHash } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import WebSocket from "ws";
import { ClaudeLlm } from "../agent/llm.ts";
import { createApp } from "../app.ts";
import { config } from "../config.ts";
import { openStore } from "../store/index.ts";

const who = process.argv[2] ?? "terminal";
const visitor = createHash("sha256").update(`kobe-sim:${who}`).digest("hex").slice(0, 32);

let url = process.env.SIM_URL;
let shutdown = async () => {};
if (!url) {
  // No server given: run one in-process on a random port.
  const store = await openStore();
  const llm = config.llm.mode === "claude" ? new ClaudeLlm() : null;
  const kobe = createApp({ store, llm });
  await new Promise<void>((r) => kobe.server.listen(0, r));
  const port = (kobe.server.address() as { port: number }).port;
  url = `ws://127.0.0.1:${port}/sim`;
  kobe.scheduler.start(2000);
  console.log(`(local server, brain: ${llm ? config.llm.model : "offline"}, storage: ${store.kind}, visitor "${who}")`);
  shutdown = async () => {
    await kobe.close();
    await store.close();
  };
}

const ws = new WebSocket(url);
const rl = createInterface({ input: stdin, output: stdout });
let speaking = false;

ws.on("open", () => {
  ws.send(JSON.stringify({ type: "setup", customParameters: { visitor, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } }));
});
ws.on("message", (raw) => {
  const m = JSON.parse(raw.toString());
  if (m.type === "text") {
    if (!speaking && m.token) {
      stdout.write("\n\x1b[33mKobe:\x1b[0m ");
      speaking = true;
    }
    stdout.write(m.token);
    if (m.last && speaking) {
      stdout.write("\n");
      speaking = false;
    }
  } else if (m.type === "language") {
    console.log(`\n(language → ${m.ttsLanguage})`);
  } else if (m.type === "end") {
    console.log("\n(Kobe hung up)");
  } else if (m.type === "error") {
    console.log(`\n(error: ${m.description})`);
  }
});
ws.on("close", async () => {
  rl.close();
  await shutdown();
  process.exit(0);
});

for await (const line of rl) {
  const t = line.trim();
  if (!t) continue;
  if (t === "/quit") {
    ws.close();
    break;
  }
  if (speaking) {
    ws.send(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: "", durationUntilInterruptMs: 0 }));
    speaking = false;
    stdout.write("\n");
  }
  const keys = /^#([0-9*#]+)$/.exec(t);
  if (keys) for (const d of keys[1]!) ws.send(JSON.stringify({ type: "dtmf", digit: d }));
  else ws.send(JSON.stringify({ type: "prompt", voicePrompt: t, lang: "en-US", last: true }));
}
