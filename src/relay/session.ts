// One live call with Babu Kobe. It speaks the ConversationRelay protocol (from
// Twilio, or from the simulator, which sends the same messages), streams
// Kobe's words out token by token, stops the moment the caller barges in,
// runs tools, and falls back to the offline brain for any turn where the
// Claude API fails, so the line never goes silent.
//
// The Claude conversation is append-only: assistant turns are pushed exactly
// as returned (thinking blocks included) and never edited or trimmed. What the
// caller actually heard before an interruption goes into the *next* user turn.

import type { CallbackScheduler } from "../callbacks.ts";
import { config } from "../config.ts";
import type { Bus } from "../events.ts";
import { CHAPTERS } from "../game/story.ts";
import { DEFAULT_TZ, zonedParts } from "../game/when.ts";
import { echoable, isAbort, type ContentBlockParam, type Llm, type LlmStream, type MessageParam, type ToolResultBlockParam, type ToolUseBlock } from "../agent/llm.ts";
import { OfflineBrain, type TurnInput } from "../agent/offline.ts";
import type { CallHost, CallState } from "../kobe/call.ts";
import { addNote, greetingFor, memoryBrief, memoryView, pendingCallback } from "../kobe/memory.ts";
import { SYSTEM_PROMPT, contextBlock } from "../kobe/persona.ts";
import { TOOL_DEFS, runTool } from "../kobe/tools.ts";
import { newMemory, type CallbackJob, type Lang, type Store } from "../store/types.ts";
import type { Channel } from "../view.ts";
import type { InboundMessage, OutboundMessage } from "./protocol.ts";

export interface Transport {
  send(msg: OutboundMessage): void;
  close(): void;
}

export interface SessionDeps {
  store: Store;
  bus: Bus;
  scheduler: CallbackScheduler;
  /** Claude, or null to run on the offline brain only. */
  llm: Llm | null;
  offline: OfflineBrain;
  transport: Transport;
  clock: () => Date;
  /** Pace of the offline brain's words (ms per word). */
  wordDelayMs?: number;
  firstWordTimeoutMs?: number;
}

/** Everything the server knows about a call before Kobe says a word. */
export interface CallSetup {
  callId: string;
  channel: Channel;
  direction: "inbound" | "outbound";
  memoryKey: string;
  tz?: string;
  callbackRoute: string | null;
  answeringCallback: CallbackJob | null;
  /** The greeting Twilio already spoke (welcomeGreeting); computed here when absent. */
  greeting?: string;
  /** The simulator has no TTS of its own: send the greeting as text. */
  sendGreeting: boolean;
}

const MAX_ROUNDS = 5;
const MAX_CLAUDE_TURNS = 80;
const WRAP_UP_AFTER_MS = 9 * 60_000;

type ClaudeOutcome = { status: "ok" } | { status: "aborted" } | { status: "failed"; spoken: string; reset: boolean };

export class KobeSession implements CallHost {
  state!: CallState;
  readonly store: Store;
  private ready: Promise<void> | null = null;
  private messages: MessageParam[] = [];
  private freshConversation = true;
  private pending: TurnInput[] = [];
  private notes: string[] = [];
  private backupNote: string | null = null;
  private running = false;
  private again = false;
  private aborted = false;
  private ended = false;
  private current: LlmStream | null = null;
  private dtmf = "";
  private pendingJob: CallbackJob | null = null;
  private endTimer: NodeJS.Timeout | null = null;
  private lastKobe = "";
  private greeting = "";
  private claudeTurns = 0;
  private wrapUpSent = false;
  private recentLines: string[] = [];

  constructor(private deps: SessionDeps) {
    this.store = deps.store;
  }

  now() {
    return this.deps.clock();
  }

  // ------------------------------------------------------------------ lifecycle

  /** Loads the caller's memory and greets them. Messages arriving meanwhile wait. */
  begin(setup: CallSetup): Promise<void> {
    this.ready ??= this.start(setup).catch((err) => {
      console.error("[session] could not start the call:", err);
      this.deps.transport.send({ type: "text", token: "Eh, the line is crackling. Please call Babu Kobe again in a moment.", last: true });
      this.deps.transport.close();
      this.ended = true;
    });
    return this.ready;
  }

  private async start(setup: CallSetup) {
    const now = this.now();
    const stored = await this.store.getMemory(setup.memoryKey);
    // Greet from memory as it was before this call.
    this.greeting = setup.greeting || greetingFor(stored, { returning: Boolean(stored && stored.calls > 0), callback: setup.answeringCallback, lang: stored?.lang });
    this.lastKobe = this.greeting;
    this.pendingJob = setup.answeringCallback ? null : pendingCallback(await this.store.jobsFor(setup.memoryKey));
    const memory = stored ?? newMemory(setup.memoryKey, now);
    const tz = setup.tz ?? memory.tz ?? DEFAULT_TZ;
    memory.calls += 1;
    memory.lastCallAt = now.toISOString();
    memory.tz = tz;
    this.state = {
      callId: setup.callId,
      channel: setup.channel,
      memory,
      lang: memory.lang,
      tz,
      callbackRoute: setup.callbackRoute,
      answeringCallback: setup.answeringCallback,
      activeRiddle: null,
      lastRiddle: null,
      storyOpened: false,
      forgotten: false,
      endRequested: null,
      lastTool: null,
      startedAt: Date.now(),
    };
    if (setup.answeringCallback) addNote(memory, `you called them back as promised: "${setup.answeringCallback.promise.replace(/^to\s+/i, "")}"`);
    await this.saveMemory();
    this.emit({ type: "call", callId: setup.callId, state: "started", channel: setup.channel, direction: setup.direction, callback: Boolean(setup.answeringCallback) });
    if (setup.sendGreeting) this.deps.transport.send({ type: "text", token: this.greeting, last: true });
    this.emit({ type: "transcript", callId: setup.callId, speaker: "kobe", text: this.greeting });
    this.remember("Kobe", this.greeting);
  }

  close() {
    if (this.ended) return;
    this.ended = true;
    this.abortTurn();
    if (this.endTimer) clearTimeout(this.endTimer);
    if (this.state) {
      const secs = Math.round((Date.now() - this.state.startedAt) / 1000);
      this.emit({ type: "call", callId: this.state.callId, state: "ended", channel: this.state.channel, direction: "inbound", callback: Boolean(this.state.answeringCallback) });
      if (secs > 0) console.log(`[call ${this.state.callId}] ended after ${secs}s`);
    }
  }

  // ------------------------------------------------------------------ inbound messages

  handle(msg: InboundMessage) {
    if (this.ended || !this.ready) return;
    void this.ready.then(() => this.process(msg));
  }

  private process(msg: InboundMessage) {
    if (this.ended || !this.state) return;
    switch (msg.type) {
      case "prompt": {
        if (msg.last === false) return; // a partial transcript
        const text = msg.voicePrompt.trim().slice(0, 600);
        if (!text) return;
        this.emit({ type: "transcript", callId: this.state.callId, speaker: "caller", text });
        this.remember("Caller", text);
        this.pending.push({ kind: "speech", text });
        return void this.kick(true);
      }
      case "interrupt": {
        const heard = (msg.utteranceUntilInterrupt ?? "").trim();
        this.notes.push(heard ? `[You were interrupted. The caller only heard: "${heard}"]` : "[You were interrupted before the caller heard your reply.]");
        if (this.running) this.abortTurn();
        if (heard) this.lastKobe = heard;
        return;
      }
      case "dtmf": {
        if (!/^[0-9*#]$/.test(msg.digit)) return;
        // Kobe's keypad game is single keys (1 or 2), so each press is handled at once.
        this.dtmf = msg.digit;
        return void this.flushDtmf();
      }
      case "error":
        console.warn(`[call ${this.state.callId}] error from the line: ${msg.description}`);
        return;
      default:
        return;
    }
  }

  /** Keypad presses. A 1 or 2 while a story choice is waiting is recorded by code right away. */
  private async flushDtmf() {
    const digits = this.dtmf;
    this.dtmf = "";
    if (!digits || this.ended) return;
    this.emit({ type: "transcript", callId: this.state.callId, speaker: "caller", text: `(pressed ${digits.split("").join(" ")})` });
    const story = this.state.memory.story;
    if (story.awaitingChoice && (digits === "1" || digits === "2")) {
      const r = await this.tool("record_story_choice", { option: Number(digits) });
      if (r.ok) {
        this.pending.push({ kind: "dtmf", digits, choice: { option: Number(digits) as 1 | 2, label: String(r.data.chosen) } });
        return void this.kick(true);
      }
    }
    this.pending.push({ kind: "dtmf", digits });
    void this.kick(true);
  }

  // ------------------------------------------------------------------ CallHost (used by tools)

  async saveMemory() {
    const m = this.state.memory;
    if (this.state.forgotten) return this.pushMemory();
    m.updatedAt = this.now().toISOString();
    await this.store.saveMemory(m);
    await this.pushMemory();
  }

  private async pushMemory() {
    const key = this.state.memory.key;
    const jobs = this.state.forgotten ? [] : await this.store.jobsFor(key);
    this.deps.bus.emit(key, { type: "memory", memory: memoryView(this.state.forgotten ? null : this.state.memory, jobs) });
  }

  setLanguage(lang: Lang) {
    if (this.state.lang === lang) return;
    this.state.lang = lang;
    this.state.memory.lang = lang;
    const code = config.voice[lang].code;
    this.deps.transport.send({ type: "language", ttsLanguage: code, transcriptionLanguage: code });
    this.emit({ type: "lang", callId: this.state.callId, lang });
    void this.saveMemory();
  }

  async scheduleCallback(input: { dueAt: Date; promise: string }) {
    if (!this.state.callbackRoute) throw new Error("no route");
    const job = await this.deps.scheduler.schedule({
      memoryKey: this.state.memory.key,
      route: this.state.callbackRoute,
      dueAt: input.dueAt,
      promise: input.promise,
      lang: this.state.lang,
      source: "kobe",
    });
    addNote(this.state.memory, `you promised to call them back: "${input.promise.replace(/^to\s+/i, "")}"`);
    await this.saveMemory();
    return job;
  }

  async cancelCallback() {
    const n = await this.deps.scheduler.cancelFor(this.state.memory.key);
    if (n) {
      addNote(this.state.memory, "you cancelled the callback you had promised");
      await this.saveMemory();
    }
    this.pendingJob = null;
    return n;
  }

  async forgetCaller() {
    const key = this.state.memory.key;
    await this.deps.scheduler.cancelFor(key, false);
    await this.store.deleteJobsFor(key);
    await this.store.deleteMemory(key);
    this.state.memory = newMemory(key, this.now(), this.state.lang);
    this.state.forgotten = true;
    await this.pushMemory();
  }

  requestEnd(reason: string) {
    this.state.endRequested = { reason };
  }

  // ------------------------------------------------------------------ turns

  private abortTurn() {
    this.aborted = true;
    this.current?.abort();
  }

  private async kick(preempt: boolean) {
    if (this.running) {
      if (preempt) this.abortTurn();
      this.again = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.again = false;
        if (this.pending.length && !this.ended) await this.runTurn();
      } while ((this.again || this.pending.length > 0) && !this.ended);
    } finally {
      this.running = false;
    }
  }

  private async runTurn() {
    const inputs = this.pending.splice(0);
    const notes = this.notes.splice(0);
    this.aborted = false;
    if (!this.wrapUpSent && Date.now() - this.state.startedAt > WRAP_UP_AFTER_MS) {
      this.wrapUpSent = true;
      notes.push("<system_note>About nine minutes have passed. It is nearly bedtime: finish what you are doing and start a warm goodbye.</system_note>");
    }
    const llm = this.deps.llm;
    if (llm && this.claudeTurns < MAX_CLAUDE_TURNS) {
      this.claudeTurns++;
      const outcome = await this.claudeTurn(llm, inputs, notes);
      if (outcome.status !== "failed") return this.afterTurn();
      if (this.aborted || this.ended) return;
      // Claude could not answer: the offline brain speaks this turn instead.
      const backup = await this.offlineTurn(outcome.spoken ? [{ kind: "resume" }] : inputs, outcome.spoken);
      if (outcome.reset) {
        this.messages = [];
        this.freshConversation = true;
      } else {
        const said = [outcome.spoken, backup.text].filter(Boolean).join(" ").trim();
        this.messages.push({ role: "assistant", content: [{ type: "text", text: said || "Hmm." }] });
      }
      this.backupNote = `<system_note>The line was unclear for a moment, so your last reply was spoken by a simple backup voice.${backup.tools.length ? ` Tools it used: ${backup.tools.join("; ")}.` : ""} Carry on naturally from what was said.</system_note>`;
      return this.afterTurn();
    }
    await this.offlineTurn(inputs, "");
    this.afterTurn();
  }

  /** One caller turn with Claude: up to MAX_ROUNDS model requests with tool calls between them. */
  private async claudeTurn(llm: Llm, inputs: TurnInput[], notes: string[]): Promise<ClaudeOutcome> {
    const transport = this.deps.transport;
    const blocks: ContentBlockParam[] = [];
    if (this.freshConversation) {
      blocks.push({ type: "text", text: this.contextText() });
      this.freshConversation = false;
    }
    if (this.backupNote) blocks.push({ type: "text", text: this.backupNote });
    this.backupNote = null;
    for (const n of notes) blocks.push({ type: "text", text: n });
    for (const i of inputs) blocks.push({ type: "text", text: inputText(i) });
    this.appendUser(blocks);

    let spokenTurn = "";
    for (let round = 0; round < MAX_ROUNDS; round++) {
      let segment = "";
      let timedOut = false;
      const stream = llm.stream({ system: SYSTEM_PROMPT, tools: TOOL_DEFS, messages: this.messages });
      this.current = stream;
      const watchdog = setTimeout(() => {
        timedOut = true;
        stream.abort();
      }, this.deps.firstWordTimeoutMs ?? config.llm.firstWordTimeoutMs);
      stream.onActivity(() => clearTimeout(watchdog));
      stream.onText((delta) => {
        clearTimeout(watchdog);
        if (this.aborted || this.ended) return;
        segment += delta;
        transport.send({ type: "text", token: delta, last: false });
      });

      let result;
      try {
        result = await stream.final();
      } catch (err) {
        clearTimeout(watchdog);
        this.current = null;
        spokenTurn = join(spokenTurn, segment);
        if ((this.aborted || this.ended) && !timedOut) {
          this.flushTranscript(spokenTurn, true);
          if (spokenTurn) this.lastKobe = spokenTurn;
          return { status: "aborted" };
        }
        const status = (err as { status?: number }).status;
        console.error(`[call ${this.state.callId}] Claude ${timedOut ? "was too slow" : "failed"}${status ? ` (HTTP ${status})` : ""}: ${(err as Error).message?.slice(0, 200)}`);
        // A 400 means the conversation itself was refused: start a fresh one next turn.
        return { status: "failed", spoken: spokenTurn, reset: status === 400 };
      }
      clearTimeout(watchdog);
      this.current = null;
      spokenTurn = join(spokenTurn, segment);

      if (result.stopReason === "refusal") {
        // Declined (after any server-side fallback). Don't echo the declined turn; say something kind instead.
        let line = "";
        if (!segment.trim()) {
          line = this.state.lang === "sw" ? "Aiee, hilo si la kobe mzee. Haya, nikupe kitendawili? Kitendawili!" : "Aiee, that is not for an old tortoise. Come, shall I give you a riddle instead? Kitendawili!";
          transport.send({ type: "text", token: line, last: false });
          spokenTurn = join(spokenTurn, line);
        }
        this.messages.push({ role: "assistant", content: [{ type: "text", text: join(segment, line) || "Hmm." }] });
        break;
      }
      if (result.stopReason === "max_tokens") {
        // A cut-off turn may hold half a tool call: never run it, never echo it.
        console.warn(`[call ${this.state.callId}] Claude hit max_tokens`);
        if (!spokenTurn.trim()) return { status: "failed", spoken: "", reset: false };
        this.messages.push({ role: "assistant", content: [{ type: "text", text: spokenTurn }] });
        break;
      }

      const content = echoable(result.content);
      if (!content.length) {
        if (!spokenTurn.trim()) return { status: "failed", spoken: "", reset: false };
        break;
      }
      // Keep the assistant turn exactly as returned, thinking blocks included.
      this.messages.push({ role: "assistant", content: content as ContentBlockParam[] });

      const toolUses = content.filter((b): b is ToolUseBlock => b.type === "tool_use");
      if (result.stopReason !== "tool_use" || !toolUses.length) break;

      // Let the lead-in ("Hmm, let me see...") play while the tools run.
      if (segment.trim()) transport.send({ type: "text", token: "", last: true });
      const results: ToolResultBlockParam[] = await Promise.all(
        toolUses.map(async (tu) => {
          const r = await this.tool(tu.name, tu.input);
          return { type: "tool_result", tool_use_id: tu.id, content: r.content, ...(r.ok ? {} : { is_error: true }) } as ToolResultBlockParam;
        }),
      );
      // tool_use always gets its tool_result, even if the caller barged in meanwhile.
      this.messages.push({ role: "user", content: results });
      if (this.aborted || this.ended) {
        this.flushTranscript(spokenTurn, true);
        return { status: "aborted" };
      }
      // Goodbye said and end_call made: no need for another model round.
      if (this.state.endRequested) break;
    }

    if (this.aborted || this.ended) {
      this.flushTranscript(spokenTurn, true);
      return { status: "aborted" };
    }
    transport.send({ type: "text", token: "", last: true });
    this.flushTranscript(spokenTurn, false);
    if (spokenTurn.trim()) this.lastKobe = spokenTurn;
    return { status: "ok" };
  }

  /** A turn spoken by the offline brain. `alreadySaid` is what Claude got out before it failed. */
  private async offlineTurn(inputs: TurnInput[], alreadySaid: string): Promise<{ text: string; tools: string[] }> {
    const tools: string[] = [];
    this.offlineLog = tools;
    const text = await this.deps.offline.respond(inputs, this, alreadySaid ? join(this.lastKobe, alreadySaid) : this.lastKobe, (name, input) => this.tool(name, input));
    if (this.aborted || this.ended) return { text: "", tools };
    const spoken = await this.speak(text);
    this.flushTranscript(join(alreadySaid, spoken), spoken.length < text.length);
    if (spoken === text) this.lastKobe = text;
    return { text: spoken, tools };
  }

  private offlineLog: string[] | null = null;

  /** Streams text word by word, like a model would, stopping at once on barge-in. */
  private async speak(text: string): Promise<string> {
    const transport = this.deps.transport;
    const delay = this.deps.wordDelayMs ?? 20;
    const parts = text.match(/\S+\s*/g) ?? [];
    let said = "";
    for (const p of parts) {
      if (this.aborted || this.ended) return said.trim();
      transport.send({ type: "text", token: p, last: false });
      said += p;
      if (delay) await sleep(delay);
    }
    if (!this.aborted && !this.ended) transport.send({ type: "text", token: "", last: true });
    return said.trim();
  }

  private afterTurn() {
    this.offlineLog = null;
    if (!this.state.endRequested || this.ended || this.endTimer) return;
    // Let the goodbye play before handing the call back to Twilio.
    const wait = Math.min(9000, 1200 + this.lastKobe.length * 55);
    this.endTimer = setTimeout(() => {
      if (this.ended) return;
      this.deps.transport.send({ type: "end", handoffData: JSON.stringify({ reason: this.state.endRequested?.reason ?? "goodbye" }) });
      this.close();
      this.deps.transport.close();
    }, this.deps.wordDelayMs === 0 ? 50 : wait);
  }

  /** Runs a tool and tells the page. */
  private async tool(name: string, input: unknown) {
    const r = await runTool(name, input, this);
    this.emit({ type: "tool", callId: this.state.callId, name, ok: r.ok, summary: r.summary });
    this.offlineLog?.push(r.summary);
    return r;
  }

  // ------------------------------------------------------------------ helpers

  private contextText(): string {
    const s = this.state;
    const now = this.now();
    const p = zonedParts(now, s.tz);
    const hh = String(p.hour).padStart(2, "0");
    const mm = String(p.minute).padStart(2, "0");
    const part = p.hour < 12 ? "morning" : p.hour < 17 ? "afternoon" : p.hour < 21 ? "evening" : "night";
    const lines = s.forgotten ? ["The caller asked you to forget them; you know nothing about them now."] : memoryBrief(s.memory, { now, tz: s.tz, callback: s.answeringCallback, pending: this.pendingJob });
    if (this.recentLines.length > 2 && this.claudeTurns > 1) lines.push(`What was said so far on this call:\n${this.recentLines.slice(-12).join("\n")}`);
    if (s.memory.story.awaitingChoice) {
      const ch = CHAPTERS.find((c) => c.id === s.memory.story.awaitingChoice);
      if (ch) lines.push(`The story is paused at the end of chapter ${CHAPTERS.indexOf(ch) + 1}, waiting for their choice.`);
    }
    return contextBlock({ channel: s.channel, localTime: `${p.weekday} ${part}, ${hh}:${mm}`, lang: s.lang, greeting: this.greeting, memoryLines: lines });
  }

  /**
   * Adds a user turn. Strictly append-only: an earlier user turn is never edited,
   * even when it got no reply (the API joins consecutive user turns itself).
   */
  private appendUser(blocks: ContentBlockParam[]) {
    this.messages.push({ role: "user", content: blocks });
  }

  private flushTranscript(text: string, interrupted: boolean) {
    const t = text.trim();
    if (!t) return;
    this.emit({ type: "transcript", callId: this.state.callId, speaker: "kobe", text: interrupted ? `${t} …` : t, interrupted });
    this.remember("Kobe", t);
  }

  private remember(who: string, text: string) {
    this.recentLines.push(`${who}: ${text.slice(0, 300)}`);
    if (this.recentLines.length > 30) this.recentLines.shift();
  }

  private emit(e: Parameters<Bus["emit"]>[1]) {
    if (!this.state) return;
    this.deps.bus.emit(this.state.memory.key, e);
  }

  /** For tests and the CLI: the conversation sent to Claude. */
  get conversation(): readonly MessageParam[] {
    return this.messages;
  }
}

const join = (a: string, b: string) => (a && b ? `${a.trimEnd()} ${b.trimStart()}` : a + b);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function inputText(i: TurnInput): string {
  switch (i.kind) {
    case "speech":
      return i.text;
    case "dtmf":
      return i.choice
        ? `[The caller pressed ${i.digits} on the keypad and chose: "${i.choice.label}". The choice is already recorded; do not call record_story_choice.]`
        : `[The caller pressed ${i.digits.split("").join(" ")} on the keypad.]`;
    case "note":
      return i.text;
    case "resume":
      return "[Continue.]";
  }
}

