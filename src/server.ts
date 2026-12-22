// Entry point: open storage, choose Kobe's brain, start the server and the
// callback scheduler.

import { ClaudeLlm } from "./agent/llm.ts";
import { createApp } from "./app.ts";
import { browserCallingEnabled, config, twilioEnabled } from "./config.ts";
import { startRetention } from "./retention.ts";
import { openStore } from "./store/index.ts";

const store = await openStore();
const llm = config.llm.mode === "claude" ? new ClaudeLlm() : null;
const kobe = createApp({ store, llm });

kobe.server.listen(config.port, () => {
  console.log(`Babu Kobe is under the baobab on http://localhost:${config.port}`);
  console.log(`  brain: ${llm ? `${config.llm.model} (effort ${config.llm.effort}${config.llm.fast ? ", fast" : ""}) with the offline brain as backup` : "offline brain (no Claude key)"}`);
  console.log(`  storage: ${store.kind}`);
  console.log(`  twilio: ${twilioEnabled() ? `on (${config.publicUrl})${browserCallingEnabled() ? ", browser calling on" : ""}` : "off: the page uses the built-in simulator"}`);
});
kobe.scheduler.start();
const stopRetention = startRetention(store, config.limits.memoryRetentionDays);

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  stopRetention();
  await kobe.close();
  await store.close();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
