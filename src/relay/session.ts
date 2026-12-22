// One live call with Babu Kobe. It speaks the ConversationRelay protocol (from
// Twilio, or from the simulator, which sends the same messages), streams
// Kobe's words out token by token, stops the moment the caller barges in,
// runs tools, and falls back to the offline brain for any turn where the
// Claude API fails, so the line never goes silent.
//
// Silence is never left to chance either: a short in-character filler plays
// when Claude is slow or starts a tool before speaking, tools that produce
// speech (a riddle, a story chapter) are read aloud the moment they return,
// and a caller who goes quiet gets a gentle nudge, then a warm goodbye.
//
// The Claude conversation is append-only: assistant turns are pushed exactly
// as returned (thinking blocks included) and never edited or trimmed. What the
// caller actually heard before an interruption goes into the *next* user turn.

import type { CallbackScheduler } from "../callbacks.ts";
import { config } from "../config.ts";
import type { Bus } from "../events.ts";
import { CHAPTERS } from "../game/story.ts";
import { DEFAULT_TZ, zonedParts } from "../game/when.ts";
import { echoable, type ContentBlockParam, type Llm, type LlmStream, type MessageParam, type ToolResultBlockParam, type ToolUseBlock } from "../agent/llm.ts";
import { OfflineBrain, disclosureIn, safetyLine, type Disclosure, type TurnInput } from "../agent/offline.ts";
import type { CallHost, CallState } from "../kobe/call.ts";
import { bedtimeGoodbye, dropLeadingMurmur, nudgeLine, openingDecided, refusalSteer, sleepyGoodbye, thinkingFiller, toolFiller, unheardRest } from "../kobe/lines.ts";
import { addNote, greetingFor, memoryBrief, memoryView, pendingCallback } from "../kobe/memory.ts";
import { SYSTEM_PROMPT, contextBlock } from "../kobe/persona.ts";
import { TOOL_DEFS, runTool, type ToolResult } from "../kobe/tools.ts";
import { newMemory, type CallbackJob, type Lang, type Store } from "../store/types.ts";
import type { Channel } from "../view.ts";
import { reportTurn, type TurnTiming } from "./latency.ts";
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
  /** No sign of life from Claude by then: the offline brain answers. */
  firstWordTimeoutMs?: number;
  /** Claude's stream went quiet this long mid-turn: give up on it. */
  stallTimeoutMs?: number;
  /** Nothing heard this long into a Claude turn: say "Hmm..." (0 = off). */
  fillerAfterMs?: number;
  /** Caller quiet this long after Kobe finishes: a nudge (0 = off). */
  idleNudgeMs?: number;
  /** Still quiet this long after the nudge: goodbye and hang up. */
  idleGoodbyeMs?: number;
  /** Guess at how long Kobe's words take to play (ms per character; 0 = instant). */
  speechMsPerChar?: number;
  /** After this long, Kobe says goodnight at the next turn (0 = never). */
  maxCallMs?: number;
  /** Asked before every Claude turn; false = the offline brain answers this turn (daily budget). */
  allowClaude?: () => boolean;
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
/**
 * Tools that only write something down. When Claude has already said its
 * whole reply before calling one (and it went through cleanly), the turn is
 * done: no second model round, so no second wait on the line.
 */
const BOOKKEEPING = new Set(["remember_caller", "record_story_choice", "cancel_callback"]);
const wordsIn = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
const MAX_CLAUDE_TURNS = 80;
const WRAP_UP_AFTER_MS = 9 * 60_000;

type ClaudeOutcome =
  | { status: "ok" }
  | { status: "aborted" }
  /** `spoken` = everything the line said this turn; `substantive` = Claude itself spoke (not only a filler). */
  | { status: "failed"; spoken: string; substantive: boolean; toolsRan: boolean; reset: boolean };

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
  /** A new prompt cut the turn short (rather than an interrupt message). */
  private preempted = false;
  private interruptedThisTurn = false;
  private ended = false;
  private current: LlmStream | null = null;
  private dtmf = "";
  private pendingJob: CallbackJob | null = null;
  private endTimer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  /** 0: the next silence gets a nudge; 1: the next one gets a goodbye. */
  private idleStage = 0;
  private direction: "inbound" | "outbound" = "inbound";
  /** What the caller heard last (for the offline brain). */
  private lastKobe = "";
  /** Everything Kobe last tried to say, and what the caller missed of it after a barge-in. */
  private lastFull = "";
  private unheard: string | null = null;
  private thinkingFillers = 0;
  private greeting = "";
  private claudeTurns = 0;
  private wrapUpSent = false;
  private recentLines: string[] = [];
  private seenInfo = new Set<string>();
  /** Caller turns so far, and the last one in which the caller said they were hurt, in danger or very sad. */
  private callerTurns = 0;
  private disclosure: (Disclosure & { turn: number }) | null = null;

  constructor(private deps: SessionDeps) {
    this.store = deps.store;
  }

  now() {
    return this.deps.clock();
  }

  get memoryKey(): string | null {
    return this.state?.memory.key ?? null;
  }

  /** Timers still waiting (for tests: none may outlive the call). */
  get timersPending(): number {
    return [this.endTimer, this.idleTimer].filter(Boolean).length;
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
    this.direction = setup.direction;
    const stored = await this.store.getMemory(setup.memoryKey);
    // Greet from memory as it was before this call.
    this.greeting = setup.greeting || greetingFor(stored, { returning: Boolean(stored && stored.calls > 0), callback: setup.answeringCallback, lang: stored?.lang });
    this.lastKobe = this.lastFull = this.greeting;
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
      lastResult: null,
      startedAt: Date.now(),
    };
    if (setup.answeringCallback) addNote(memory, `you called them back as promised: "${setup.answeringCallback.promise.replace(/^to\s+/i, "")}"`);
    await this.saveMemory();
    if (this.ended) return;
    this.emit({ type: "call", callId: setup.callId, state: "started", channel: setup.channel, direction: setup.direction, callback: Boolean(setup.answeringCallback) });
    if (setup.sendGreeting) this.deps.transport.send({ type: "text", token: this.greeting, last: true });
    this.emit({ type: "transcript", callId: setup.callId, speaker: "kobe", text: this.greeting });
    this.remember("Kobe", this.greeting);
    this.armIdle(this.greeting);
  }

  close() {
    if (this.ended) return;
    this.ended = true;
    this.abortTurn();
    this.clearIdle();
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
    if (this.state) {
      const secs = Math.round((Date.now() - this.state.startedAt) / 1000);
      this.emit({ type: "call", callId: this.state.callId, state: "ended", channel: this.state.channel, direction: this.direction, callback: Boolean(this.state.answeringCallback) });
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
        this.callerActive();
        if (msg.last === false) return; // a partial transcript: they are still talking
        const text = msg.voicePrompt.replace(/\s+/g, " ").trim().slice(0, 600);
        if (!text) return;
        this.emit({ type: "transcript", callId: this.state.callId, speaker: "caller", text });
        this.remember("Caller", text);
        this.pending.push({ kind: "speech", text });
        return void this.kick(true);
      }
      case "interrupt": {
        this.callerActive();
        const heard = (msg.utteranceUntilInterrupt ?? "").trim();
        const rest = heard ? unheardRest(this.lastFull, heard) : null;
        this.unheard = rest;
        this.notes.push(
          heard
            ? `[You were interrupted. The caller only heard: "${heard}"${rest ? `. They did not hear the rest, starting: "${rest.slice(0, 160)}"` : ""}]`
            : "[You were interrupted before the caller heard your reply.]",
        );
        this.interruptedThisTurn = true;
        if (this.running) this.abortTurn();
        if (heard) this.lastKobe = heard;
        return;
      }
      case "dtmf": {
        this.callerActive();
        if (!/^[0-9*#]$/.test(msg.digit)) return;
        // Kobe's keypad game is single keys (1 or 2), so each press is handled at once.
        this.dtmf = msg.digit;
        return void this.flushDtmf();
      }
      case "error":
        console.warn(`[call ${this.state.callId}] error from the line: ${msg.description.slice(0, 200)}`);
        return;
      case "info":
        return this.info(msg as { name?: unknown; value?: unknown });
      default:
        return;
    }
  }

  /**
   * Info events (with `events="speaker-events"` in the TwiML). The exact shape
   * is logged the first time each name is seen; anything unknown is ignored.
   */
  private info(msg: { name?: unknown; value?: unknown }) {
    const name = String(msg.name ?? "");
    const raw = msg.value;
    const on = raw === true || raw === "on" || raw === "true" || raw === "started";
    if (!this.seenInfo.has(name)) {
      // Logged whole, once per kind, so the real shape can be checked on the first live call.
      this.seenInfo.add(name);
      console.log(`[call ${this.state.callId}] info ${JSON.stringify(msg).slice(0, 300)}`);
    }
    if (name === "clientSpeaking" && on) return this.callerActive();
    if (name === "agentSpeaking" && !on) {
      // Kobe's audio really finished: hang up now if he said goodbye, or restart the silence clock.
      if (this.state.endRequested && this.endTimer) {
        clearTimeout(this.endTimer);
        this.endTimer = null;
        return this.endNow();
      }
      if (this.idleTimer) this.armIdle("");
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
    if (this.state.forgotten) throw new Error("This caller asked to be forgotten, so there is nobody to call back.");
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
    this.state.activeRiddle = null;
    this.state.lastRiddle = null;
    this.pendingJob = null;
    await this.pushMemory();
  }

  /**
   * "Forget me" pressed on the web page while this call is live. The stored
   * memory is already gone; from now on this call saves nothing, so a name,
   * a town or a story choice said afterwards is not written back.
   */
  forgetFromOutside() {
    if (!this.state || this.ended || this.state.forgotten) return;
    this.state.memory = newMemory(this.state.memory.key, this.now(), this.state.lang);
    this.state.forgotten = true;
    this.state.activeRiddle = null;
    this.state.lastRiddle = null;
    this.pendingJob = null;
    this.notes.push("[Everything you remembered about this caller was just erased at their family's request. You know nothing about them now: not their name, their towns or the story. Do not use anything said earlier in this call, and do not try to remember anything new.]");
  }

  requestEnd(reason: string) {
    this.state.endRequested = { reason };
  }

  // ------------------------------------------------------------------ silence

  /** The caller is speaking or pressing keys: the silence clock starts over. */
  private callerActive() {
    this.idleStage = 0;
    this.clearIdle();
  }

  private clearIdle() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** How long `text` will take to play on the line (a rough guess). */
  private playMs(text: string) {
    return Math.round(text.length * (this.deps.speechMsPerChar ?? config.call.speechMsPerChar));
  }

  /** Starts the silence clock, counting from when `justSaid` should finish playing. */
  private armIdle(justSaid: string) {
    const nudge = this.deps.idleNudgeMs ?? config.call.idleNudgeMs;
    this.clearIdle();
    if (!nudge || this.ended || !this.state || this.state.endRequested) return;
    const wait = (this.idleStage === 0 ? nudge : (this.deps.idleGoodbyeMs ?? config.call.idleGoodbyeMs)) + this.playMs(justSaid);
    this.idleTimer = setTimeout(() => this.onIdle(), wait);
    this.idleTimer.unref?.();
  }

  private onIdle() {
    this.idleTimer = null;
    if (this.ended || this.running || this.pending.length || this.state.endRequested) return;
    if (this.idleStage === 0) {
      this.idleStage = 1;
      const line = nudgeLine(this.state);
      this.sayLine(line);
      this.notes.push(`[The caller was quiet for a while, so you said: "${line}"]`);
      this.armIdle(line);
      return;
    }
    const line = sleepyGoodbye(this.state);
    this.sayLine(line);
    this.notes.push(`[The caller stayed quiet, so you said goodbye: "${line}"]`);
    this.requestEnd("caller went quiet");
    this.scheduleEnd(line);
  }

  /** A whole line from the server itself (not from a brain): nudges and goodbyes. */
  private sayLine(line: string) {
    this.deps.transport.send({ type: "text", token: line, last: true });
    this.flushTranscript(line, false);
    this.lastKobe = this.lastFull = line;
    this.unheard = null;
  }

  // ------------------------------------------------------------------ turns

  private abortTurn() {
    this.aborted = true;
    this.current?.abort();
  }

  private async kick(preempt: boolean) {
    if (this.running) {
      if (preempt) {
        this.preempted = true;
        this.abortTurn();
      }
      this.again = true;
      return;
    }
    this.running = true;
    this.clearIdle();
    try {
      do {
        this.again = false;
        if (this.pending.length && !this.ended) await this.runTurn();
      } while ((this.again || this.pending.length > 0) && !this.ended);
    } finally {
      this.running = false;
    }
    this.armIdle(this.lastFull);
  }

  private async runTurn() {
    const inputs = this.pending.splice(0);
    const notes = this.notes.splice(0);
    this.aborted = false;
    this.preempted = false;
    this.interruptedThisTurn = false;
    this.state.lastTool = null;
    this.state.lastResult = null;
    const elapsed = Date.now() - this.state.startedAt;
    const maxMs = this.deps.maxCallMs ?? Math.max(0, config.limits.maxCallSeconds * 1000 - 45_000);
    if (maxMs && elapsed > maxMs && !this.state.endRequested) {
      const line = bedtimeGoodbye(this.state);
      this.sayLine(line);
      this.requestEnd("call time limit");
      return this.afterTurn();
    }
    if (!this.wrapUpSent && elapsed > WRAP_UP_AFTER_MS) {
      this.wrapUpSent = true;
      notes.push("<system_note>About nine minutes have passed. It is nearly bedtime: finish what you are doing and start a warm goodbye.</system_note>");
    }
    // A child who says they are hurt, in danger or very sad is answered by code, before any brain or game.
    const heard = callerWords(inputs);
    if (heard) this.callerTurns++;
    const disclosed = heard ? disclosureIn(heard, this.state.lang) : null;
    if (disclosed) {
      await this.safetyTurn(disclosed, inputs, notes);
      return this.afterTurn();
    }
    const llm = this.deps.llm;
    if (llm && this.claudeTurns < MAX_CLAUDE_TURNS && (this.deps.allowClaude?.() ?? true)) {
      this.claudeTurns++;
      const outcome = await this.claudeTurn(llm, inputs, notes);
      if (outcome.status !== "failed") return this.afterTurn();
      if (this.aborted || this.ended) return;
      // Claude could not answer: the offline brain speaks this turn instead.
      const resume = outcome.substantive || outcome.toolsRan;
      const backup = await this.offlineTurn(resume ? [{ kind: "resume", spoke: outcome.substantive }] : inputs, outcome.spoken);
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
    // Offline only. Notes are for Claude; the offline brain reads the game state instead.
    await this.offlineTurn(inputs, "");
    this.afterTurn();
  }

  /**
   * The caller said someone hurts them, they are in danger, or they are very
   * sad or scared. The line speaks Kobe's fixed safety words at once (kind
   * words, a grown-up they trust, 116) in the language the child used, and the
   * game stops. Claude is not asked this turn; it hears the caller's words now
   * and, on its next turn, a note saying what was already said.
   */
  private async safetyTurn(d: Disclosure, inputs: TurnInput[], notes: string[]) {
    const s = this.state;
    s.activeRiddle = null;
    s.lastRiddle = null;
    this.disclosure = { ...d, turn: this.callerTurns };
    const line = safetyLine(d.lang, d.kind === "danger");
    if (this.deps.llm) {
      this.appendUser(this.userBlocks(inputs, notes));
      this.notes.push(
        `<system_note>The caller's words sounded like a child who is ${d.kind === "danger" ? "being hurt or is in danger" : "very sad or scared"}, so the line answered at once, in your voice, with your fixed safety words: "${line}" Do not repeat them. The riddle game is stopped. Continue gently: listen, be kind and brief, never ask for details of what happened, remind them of a grown-up they trust and the free helpline one one six if it fits, and offer a gentle story only if they want one.</system_note>`,
      );
    }
    this.lastFull = line;
    this.unheard = null;
    const spoken = await this.speak(line);
    if (this.ended) return;
    this.flushTranscript(spoken, spoken.length < line.length);
    if (spoken === line) this.lastKobe = line;
  }

  /** The next user turn for Claude: call context (first turn only), any backup note, notes, then the caller's input. */
  private userBlocks(inputs: TurnInput[], notes: string[]): ContentBlockParam[] {
    const blocks: ContentBlockParam[] = [];
    if (this.freshConversation) {
      blocks.push({ type: "text", text: this.contextText() });
      this.freshConversation = false;
    }
    if (this.backupNote) blocks.push({ type: "text", text: this.backupNote });
    this.backupNote = null;
    for (const n of notes) blocks.push({ type: "text", text: n });
    for (const i of inputs) blocks.push({ type: "text", text: inputText(i) });
    return blocks;
  }

  /** One caller turn with Claude: up to MAX_ROUNDS model requests with tool calls between them. */
  private async claudeTurn(llm: Llm, inputs: TurnInput[], notes: string[]): Promise<ClaudeOutcome> {
    const transport = this.deps.transport;
    const lang = () => this.state.lang;
    this.appendUser(this.userBlocks(inputs, notes));

    const turnStart = Date.now();
    const times: TurnTiming = { callId: this.state.callId, firstSoundMs: null, filler: null, claudeFirstTextMs: null, rounds: [] };
    let spoken = ""; // everything the line said this turn
    let substantive = false; // Claude's own words (or a tool's read-aloud), not only a filler
    let toolsRan = false;
    let open = false; // an utterance is streaming and has not been closed with last:true
    let heardAnything = false; // any words at all have gone down the line this turn
    let unreported: string[] = []; // fillers said that Claude has not been told about yet
    const live = () => !this.aborted && !this.ended;
    const send = (token: string) => {
      transport.send({ type: "text", token, last: false });
      open = true;
      if (token.trim()) {
        heardAnything = true;
        times.firstSoundMs ??= Date.now() - turnStart;
      }
    };
    const closeLine = () => {
      if (open && !this.ended) transport.send({ type: "text", token: "", last: true });
      open = false;
    };
    const filler = (line: string) => {
      if (!live() || heardAnything) return;
      times.filler ??= line;
      send(`${line} `);
      spoken = line;
      unreported.push(line);
    };
    const fillerMs = this.deps.fillerAfterMs ?? config.llm.fillerAfterMs;
    // An old tortoise's "Hmm..." while Claude is still silent: at most one per turn, varied
    // from turn to turn, and only when the caller has just spoken or pressed a key.
    let murmured = false;
    const murmur = (always = false) => {
      if (murmured || !live() || (heardAnything && !always)) return;
      murmured = true;
      const line = thinkingFiller(lang(), this.thinkingFillers++);
      times.filler ??= line;
      send(`${line} `);
      spoken = join(spoken, line);
      unreported.push(line);
    };
    const callerSpoke = inputs.some((i) => i.kind !== "note");
    const thinking = fillerMs > 0 && callerSpoke ? setTimeout(() => murmur(), fillerMs) : null;
    thinking?.unref?.();

    const finish = (outcome: ClaudeOutcome): ClaudeOutcome => {
      if (thinking) clearTimeout(thinking);
      reportTurn(times);
      if (outcome.status === "aborted") {
        // Close the cut-off line so the next reply starts fresh (Twilio has already stopped playing it).
        closeLine();
        this.flushTranscript(spoken, true);
        if (spoken.trim()) {
          this.lastFull = spoken;
          if (this.preempted && !this.interruptedThisTurn && substantive) {
            this.notes.push(`[The caller spoke while you were still talking. Before that you had said: "${spoken.trim().slice(-300)}"]`);
          }
        }
      }
      return outcome;
    };

    for (let round = 0; round < MAX_ROUNDS; round++) {
      let segment = "";
      let timedOut = false;
      const stream = llm.stream({ system: SYSTEM_PROMPT, tools: TOOL_DEFS, messages: this.messages });
      this.current = stream;
      const giveUp = () => {
        timedOut = true;
        stream.abort();
      };
      let watchdog = setTimeout(giveUp, this.deps.firstWordTimeoutMs ?? config.llm.firstWordTimeoutMs);
      // After a tool, if only a lead-in has been heard and Claude is slow again: the turn's one "Ahh...".
      let roundFiller =
        round > 0 && fillerMs > 0 && !substantive && !murmured
          ? setTimeout(() => !substantive && murmur(true), fillerMs)
          : null;
      roundFiller?.unref?.();
      const stopRoundFiller = () => {
        if (roundFiller) clearTimeout(roundFiller);
        roundFiller = null;
      };
      const feed = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(giveUp, this.deps.stallTimeoutMs ?? config.llm.stallTimeoutMs);
      };
      // Just after a murmur, Claude's first words are held back for a moment so that a second
      // murmur of its own ("Hmm... Hmm, let me see") can be dropped.
      let head: string | null = null;
      let headChecked = false;
      const say = (text: string) => {
        if (!text || !live()) return;
        segment += text;
        if (text.trim()) substantive = true;
        send(text);
      };
      const flushHead = () => {
        if (head === null) return;
        const text = dropLeadingMurmur(head);
        head = null;
        say(text);
      };
      stream.onActivity((toolName) => {
        feed();
        if (!toolName) return;
        flushHead();
        // A tool call is starting and nothing has been said yet: speak a filler so the line is not silent.
        filler(toolFiller(toolName, lang()));
      });
      stream.onText((delta) => {
        feed();
        stopRoundFiller();
        if (!live()) return;
        if (delta.trim()) times.claudeFirstTextMs ??= Date.now() - turnStart;
        if (thinking) clearTimeout(thinking);
        if (!headChecked) {
          headChecked = true;
          if (murmured && !substantive) head = "";
        }
        if (head === null) return say(delta);
        head += delta;
        if (openingDecided(head)) flushHead();
      });

      let result;
      try {
        result = await stream.final();
        flushHead();
      } catch (err) {
        clearTimeout(watchdog);
        stopRoundFiller();
        flushHead();
        this.current = null;
        times.rounds.push({});
        spoken = join(spoken, segment);
        if ((this.aborted || this.ended) && !timedOut) return finish({ status: "aborted" });
        closeLine();
        const status = (err as { status?: number }).status;
        console.error(`[call ${this.state.callId}] Claude ${timedOut ? "went quiet" : "failed"}${status ? ` (HTTP ${status})` : ""}: ${(err as Error).message?.slice(0, 200)}`);
        // A 400 means the conversation itself was refused: start a fresh one next turn.
        return finish({ status: "failed", spoken, substantive, toolsRan, reset: status === 400 });
      }
      clearTimeout(watchdog);
      stopRoundFiller();
      this.current = null;
      spoken = join(spoken, segment);
      times.rounds.push({ ...result.timing, usage: result.usage });

      if (result.stopReason === "refusal") {
        // Declined (after any server-side fallback). Don't echo the declined turn; steer away kindly.
        // Never towards a game when the child has just said they are hurt or very sad: the safety words again.
        const d = disclosureIn(callerWords(inputs), lang()) ?? (this.disclosure && this.callerTurns - this.disclosure.turn <= 3 ? this.disclosure : null);
        if (d) {
          this.state.activeRiddle = null;
          this.state.lastRiddle = null;
        }
        const line = d ? safetyLine(d.lang, d.kind === "danger") : refusalSteer(lang(), Boolean(segment.trim()));
        if (live()) send(segment.trim() ? ` ${line}` : line);
        spoken = join(spoken, line);
        substantive = true;
        this.messages.push({ role: "assistant", content: [{ type: "text", text: join(segment, line) }] });
        break;
      }
      if (result.stopReason === "max_tokens") {
        // A cut-off turn may hold half a tool call: never run it, never echo it.
        console.warn(`[call ${this.state.callId}] Claude hit max_tokens`);
        if (!substantive) {
          closeLine();
          return finish({ status: "failed", spoken, substantive, toolsRan, reset: false });
        }
        this.messages.push({ role: "assistant", content: [{ type: "text", text: spoken }] });
        break;
      }

      const content = echoable(result.content);
      // Thinking alone, with no words and no tool: nothing for the caller. Not kept in the history
      // (an assistant turn that says nothing), and if only fillers were heard, the offline brain
      // finishes the step instead of leaving the caller with "Hmm..." and silence.
      const wordless = !content.some((b) => (b.type === "text" && b.text.trim()) || b.type === "tool_use");
      if (wordless) {
        if (!substantive) {
          closeLine();
          return finish({ status: "failed", spoken, substantive, toolsRan, reset: false });
        }
        break;
      }
      // Keep the assistant turn exactly as returned, thinking blocks included.
      this.messages.push({ role: "assistant", content: content as ContentBlockParam[] });

      const toolUses = content.filter((b): b is ToolUseBlock => b.type === "tool_use");
      if (result.stopReason !== "tool_use" || !toolUses.length) break;

      // Let the lead-in ("Hmm, let me see...") play while the tools run.
      closeLine();
      const ran: { tu: ToolUseBlock; r: ToolResult }[] = [];
      for (const tu of toolUses) ran.push({ tu, r: await this.tool(tu.name, tu.input) });
      toolsRan = true;
      // A riddle or a story chapter is read out at once, word for word: no second model round to wait for.
      const speech = ran.map((x) => x.r.speak).filter((t): t is string => Boolean(t));
      if (speech.length && live()) {
        const text = speech.join(" ");
        transport.send({ type: "text", token: text, last: true });
        heardAnything = true;
        times.firstSoundMs ??= Date.now() - turnStart;
        spoken = join(spoken, text);
        substantive = true;
      }
      const results: ContentBlockParam[] = ran.map(
        ({ tu, r }) => ({ type: "tool_result", tool_use_id: tu.id, content: r.content, ...(r.ok ? {} : { is_error: true }) }) as ToolResultBlockParam,
      );
      if (unreported.length) {
        results.push({ type: "text", text: `[While you were working, the line already said "${unreported.join(" ")}" in your voice. Do not say it again.]` });
        unreported = [];
      }
      // tool_use always gets its tool_result, even if the caller barged in meanwhile.
      this.messages.push({ role: "user", content: results });
      if (this.aborted || this.ended) return finish({ status: "aborted" });
      // Goodbye said and end_call made, or the tool's words were already read out: the turn is complete.
      if (this.state.endRequested) break;
      if (speech.length && ran.every((x) => x.r.ok)) break;
      // A whole reply (it asks the caller something, or it is long) followed by bookkeeping: done.
      const wholeReply = /\?["']?\s*$/.test(segment.trim()) || wordsIn(segment) >= 10;
      if (wholeReply && ran.every((x) => x.r.ok && BOOKKEEPING.has(x.tu.name) && !x.r.data.note)) break;
    }

    if (this.aborted || this.ended) return finish({ status: "aborted" });
    closeLine();
    this.flushTranscript(spoken, false);
    if (spoken.trim()) this.lastKobe = this.lastFull = spoken;
    this.unheard = null;
    return finish({ status: "ok" });
  }

  /** A turn spoken by the offline brain. `alreadySaid` is what Claude got out before it failed. */
  private async offlineTurn(inputs: TurnInput[], alreadySaid: string): Promise<{ text: string; tools: string[] }> {
    const tools: string[] = [];
    this.offlineLog = tools;
    const text = await this.deps.offline.respond(inputs, this, alreadySaid ? join(this.lastKobe, alreadySaid) : this.lastKobe, (name, input) => this.tool(name, input), {
      unheard: this.unheard,
    });
    if (this.aborted || this.ended) return { text: "", tools };
    this.lastFull = text;
    this.unheard = null;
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
      if (this.aborted || this.ended) {
        // Cut off: close the line so the next reply starts fresh.
        if (said && !this.ended) transport.send({ type: "text", token: "", last: true });
        return said.trim();
      }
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
    this.scheduleEnd(this.lastFull);
  }

  /** Lets the goodbye play, then hands the call back to Twilio. */
  private scheduleEnd(lastWords: string) {
    if (this.ended || this.endTimer) return;
    this.clearIdle();
    const per = this.deps.speechMsPerChar ?? config.call.speechMsPerChar;
    const wait = per === 0 || this.deps.wordDelayMs === 0 ? 50 : Math.min(12_000, 1200 + lastWords.length * per);
    this.endTimer = setTimeout(() => {
      this.endTimer = null;
      this.endNow();
    }, wait);
  }

  private endNow() {
    if (this.ended) return;
    this.deps.transport.send({ type: "end", handoffData: JSON.stringify({ reason: this.state.endRequested?.reason ?? "goodbye" }) });
    this.close();
    this.deps.transport.close();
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

/** What the caller said this turn (speech only). */
const callerWords = (inputs: TurnInput[]) =>
  inputs
    .filter((i): i is Extract<TurnInput, { kind: "speech" }> => i.kind === "speech")
    .map((i) => i.text)
    .join(" ")
    .trim();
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
