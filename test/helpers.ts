// Test helpers: an in-process Kobe server, a simulated caller speaking the
// ConversationRelay protocol over /sim, and a scriptable fake Claude.

import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { createApp, type AppDeps, type KobeApp } from "../src/app.ts";
import type { CallHost, CallState } from "../src/kobe/call.ts";
import type { ContentBlock, Llm, LlmRequest, LlmResult, LlmStream, MessageParam } from "../src/agent/llm.ts";
import { MemoryStore } from "../src/store/json.ts";
import { newMemory, type CallbackJob, type Lang, type Store } from "../src/store/types.ts";

export const newVisitor = () => randomUUID().replace(/-/g, "");

export interface Harness {
  app: KobeApp;
  store: Store;
  base: string;
  ws: string;
  close(): Promise<void>;
}

export async function startKobe(deps: Partial<AppDeps> = {}): Promise<Harness> {
  const store = deps.store ?? new MemoryStore();
  // Fillers, idle nudges and playback guesses are off unless a test turns them on.
  const app = createApp({
    store,
    llm: null,
    wordDelayMs: 0,
    dailyTurnCap: 0,
    ...deps,
    timing: { fillerAfterMs: 0, idleNudgeMs: 0, speechMsPerChar: 0, maxCallMs: 0, ...deps.timing },
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const port = (app.server.address() as { port: number }).port;
  return {
    app,
    store,
    base: `http://127.0.0.1:${port}`,
    ws: `ws://127.0.0.1:${port}/sim`,
    close: () => app.close(),
  };
}

/** A caller on the simulator socket. */
export class SimCall {
  readonly utterances: string[] = [];
  /** Every text token received, with the time it arrived. */
  readonly tokens: { token: string; at: number }[] = [];
  readonly languages: string[] = [];
  ended = false;
  closed = false;
  private current = "";
  private waiters: (() => void)[] = [];

  private constructor(private ws: WebSocket) {
    ws.on("message", (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === "text") {
        if (m.token) this.tokens.push({ token: m.token, at: Date.now() });
        this.current += m.token;
        if (m.last && this.current.trim()) {
          this.utterances.push(this.current.trim());
          this.current = "";
        }
      } else if (m.type === "language") this.languages.push(m.ttsLanguage);
      else if (m.type === "end") this.ended = true;
      this.wake();
    });
    ws.on("close", () => {
      this.closed = true;
      this.wake();
    });
  }

  static async open(url: string, visitor: string, params: Record<string, string> = {}): Promise<{ call: SimCall; greeting: string }> {
    const ws = new WebSocket(url);
    const call = new SimCall(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    ws.send(JSON.stringify({ type: "setup", customParameters: { visitor, tz: "Africa/Nairobi", ...params } }));
    const greeting = await call.next();
    return { call, greeting };
  }

  private wake() {
    const w = this.waiters.splice(0);
    for (const f of w) f();
  }

  /** Resolves when `pred` holds, or rejects after `ms`. */
  async until(pred: () => boolean, ms = 4000, what = "condition"): Promise<void> {
    const deadline = Date.now() + ms;
    while (!pred()) {
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`timed out waiting for ${what}; utterances so far: ${JSON.stringify(this.utterances.slice(-3))}`);
      await new Promise<void>((r) => {
        const t = setTimeout(r, Math.min(left, 200));
        this.waiters.push(() => {
          clearTimeout(t);
          r();
        });
      });
    }
  }

  /** The next complete utterance from Kobe. */
  async next(ms = 4000): Promise<string> {
    const n = this.utterances.length;
    await this.until(() => this.utterances.length > n, ms, "Kobe to speak");
    return this.utterances[n]!;
  }

  /** Says something and returns Kobe's reply (one utterance). */
  async say(text: string, ms = 4000): Promise<string> {
    const n = this.utterances.length;
    this.send({ type: "prompt", voicePrompt: text, lang: "en-US", last: true });
    await this.until(() => this.utterances.length > n, ms, `a reply to "${text}"`);
    return this.utterances[n]!;
  }

  /** Says something and collects everything Kobe says until he has been quiet for `quietMs`. */
  async sayAll(text: string, quietMs = 1500, ms = 30000): Promise<{ reply: string; firstTokenMs: number | null }> {
    const n = this.utterances.length;
    const t0 = Date.now();
    const tokensBefore = this.tokens.length;
    this.send({ type: "prompt", voicePrompt: text, lang: "en-US", last: true });
    await this.until(() => this.utterances.length > n, ms, `a reply to "${text}"`);
    for (;;) {
      const lastAt = Math.max(...this.tokens.slice(tokensBefore).map((t) => t.at), 0);
      const idle = Date.now() - lastAt;
      if (idle >= quietMs && !this.current.trim()) break;
      await new Promise((r) => setTimeout(r, Math.max(50, quietMs - idle)));
    }
    const first = this.tokens[tokensBefore];
    return { reply: this.utterances.slice(n).join(" "), firstTokenMs: first ? first.at - t0 : null };
  }

  press(digit: string) {
    this.send({ type: "dtmf", digit });
  }

  interrupt(heard: string) {
    this.send({ type: "interrupt", utteranceUntilInterrupt: heard, durationUntilInterruptMs: 800 });
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg));
  }

  async hangUp() {
    if (this.closed) return;
    this.ws.close();
    await this.until(() => this.closed, 2000, "the socket to close");
    // Let the server finish its close handler.
    await new Promise((r) => setTimeout(r, 30));
  }
}

// ---------------------------------------------------------------- a call for tool tests

/** A stand-in for a live call, for running Kobe's tools directly. Callbacks it schedules are collected in `jobs`. */
export function toolHost(opts: { lang?: Lang; tz?: string; now?: Date; callbackRoute?: string | null } = {}): CallHost & { jobs: { dueAt: Date; promise: string }[] } {
  const now = opts.now ?? new Date("2026-12-21T15:00:00Z");
  const lang = opts.lang ?? "en";
  const state: CallState = {
    callId: "test",
    channel: "sim",
    memory: newMemory("visitor:tools", now, lang),
    lang,
    tz: opts.tz ?? "Africa/Nairobi",
    callbackRoute: opts.callbackRoute ?? null,
    answeringCallback: null,
    activeRiddle: null,
    lastRiddle: null,
    storyOpened: false,
    forgotten: false,
    endRequested: null,
    lastTool: null,
    lastResult: null,
    startedAt: Date.now(),
  };
  const jobs: { dueAt: Date; promise: string }[] = [];
  return {
    state,
    jobs,
    store: new MemoryStore(),
    now: () => now,
    saveMemory: async () => {},
    setLanguage: (l) => void (state.lang = l),
    scheduleCallback: async (input) => {
      jobs.push(input);
      return { id: `cb_${jobs.length}`, memoryKey: state.memory.key, route: state.callbackRoute ?? "", dueAt: input.dueAt.toISOString(), promise: input.promise, lang: state.lang, status: "scheduled", source: "kobe", createdAt: now.toISOString(), updatedAt: now.toISOString() } satisfies CallbackJob;
    },
    cancelCallback: async () => 0,
    forgetCaller: async () => {},
    requestEnd: () => {},
  };
}

// ---------------------------------------------------------------- fake Claude

export interface FakeReply {
  /** Text chunks streamed one by one. */
  text?: string[];
  delayMs?: number;
  /** Dead air before anything at all arrives (no stream events). */
  firstDelayMs?: number;
  /** Dead air after the text, before the reply ends (a stalled stream). */
  stallMs?: number;
  /** How long the tool call's input takes to stream (after its start event). */
  toolStreamMs?: number;
  tool?: { name: string; input: unknown };
  stop?: "end_turn" | "tool_use" | "refusal" | "max_tokens";
  /** Throw this instead of answering (after streaming any text). */
  error?: Error & { status?: number };
}

/** A scriptable stand-in for Claude. Records every request it receives. */
export class FakeLlm implements Llm {
  readonly name = "fake";
  readonly requests: MessageParam[][] = [];
  aborts = 0;

  constructor(private script: (n: number, req: LlmRequest) => FakeReply) {}

  stream(req: LlmRequest): LlmStream {
    const n = this.requests.length;
    this.requests.push(structuredClone(req.messages));
    const reply = this.script(n, req);
    let onText: (d: string) => void = () => {};
    let onActivity: (tool?: string) => void = () => {};
    let aborted = false;
    let rejectAbort: (e: Error) => void = () => {};
    const abortError = () => Object.assign(new Error("Request was aborted."), { name: "AbortError" });
    const abortSignal = new Promise<never>((_, reject) => (rejectAbort = reject));
    abortSignal.catch(() => undefined);
    const sleep = (ms: number) => Promise.race([new Promise((r) => setTimeout(r, ms)), abortSignal]);
    return {
      onText: (fn) => void (onText = fn),
      onActivity: (fn) => void (onActivity = fn),
      abort: () => {
        if (!aborted) this.aborts++;
        aborted = true;
        rejectAbort(abortError());
      },
      final: async (): Promise<LlmResult> => {
        if (reply.firstDelayMs) await sleep(reply.firstDelayMs);
        if (aborted) throw abortError();
        onActivity();
        for (const chunk of reply.text ?? []) {
          await sleep(reply.delayMs ?? 1);
          if (aborted) throw abortError();
          onText(chunk);
        }
        if (reply.stallMs) await sleep(reply.stallMs);
        await sleep(1);
        if (aborted) throw abortError();
        if (reply.error) throw reply.error;
        const content: ContentBlock[] = [{ type: "thinking", thinking: "", signature: `sig-${n}` } as ContentBlock];
        const text = (reply.text ?? []).join("");
        if (text) content.push({ type: "text", text, citations: null } as ContentBlock);
        if (reply.tool) {
          onActivity(reply.tool.name);
          if (reply.toolStreamMs) await sleep(reply.toolStreamMs);
          if (aborted) throw abortError();
          content.push({ type: "tool_use", id: `toolu_${n}`, name: reply.tool.name, input: reply.tool.input } as ContentBlock);
        }
        return { content, stopReason: reply.stop ?? (reply.tool ? "tool_use" : "end_turn") };
      },
    };
  }
}

/** Every text block in a user message, joined. */
export const userText = (m: MessageParam | undefined) =>
  !m ? "" : typeof m.content === "string" ? m.content : (m.content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n");
