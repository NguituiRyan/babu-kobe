// The Babu Kobe demo page. One phone, two lines:
//  - Twilio Voice SDK (real audio through ConversationRelay) when the server has it configured;
//  - otherwise the built-in simulator: this page is the phone line. It speaks the
//    ConversationRelay protocol over /sim, talks with the browser's own voice
//    (SpeechSynthesis) and listens with SpeechRecognition, or you type.
// The "Babu Kobe remembers you" panel and the story map update live over SSE.

import { Device, type Call } from "@twilio/voice-sdk";
import type { ChapterView, ConfigView, MemoryView, PageEvent } from "../src/view.ts";

// ---------------------------------------------------------------- small helpers

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Something went wrong (${res.status}).`);
  return data;
}

const tz = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Nairobi";
  } catch {
    return "Africa/Nairobi";
  }
})();

/** A private random id for this browser, so Kobe can remember you without an account. */
const visitorId = (() => {
  const KEY = "kobe.visitor";
  let id = "";
  try {
    id = localStorage.getItem(KEY) ?? "";
  } catch {
    /* storage blocked: a fresh id per visit */
  }
  if (!/^[a-f0-9]{32}$/.test(id)) {
    id = crypto.randomUUID().replace(/-/g, "");
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* ignore */
    }
  }
  return id;
})();

// ---------------------------------------------------------------- page elements

const ui = {
  phone: $("phone"),
  status: $("call-status"),
  timer: $("call-timer"),
  transcript: $<HTMLOListElement>("transcript"),
  empty: document.getElementById("transcript-empty"),
  chips: $("chips"),
  typeForm: $<HTMLFormElement>("type-form"),
  typeInput: $<HTMLInputElement>("type-input"),
  callBtn: $<HTMLButtonElement>("call-btn"),
  hangupBtn: $<HTMLButtonElement>("hangup-btn"),
  keys: $("keys"),
  muteBtn: $<HTMLButtonElement>("mute-btn"),
  headphones: $<HTMLInputElement>("headphones"),
  lineChoice: $("line-choice"),
  useSim: $<HTMLInputElement>("use-sim"),
  speechNote: $("speech-note"),
  ringing: $("ringing"),
  ringingPromise: $("ringing-promise"),
  answerBtn: $<HTMLButtonElement>("answer-btn"),
  declineBtn: $<HTMLButtonElement>("decline-btn"),
  badgeBrain: $("badge-brain"),
  badgeLine: $("badge-line"),
  phoneNumber: $("phone-number"),
  callmeForm: $<HTMLFormElement>("callme-form"),
  callmeNumber: $<HTMLInputElement>("callme-number"),
  callmeHint: $("callme-hint"),
  callmeMsg: $("callme-msg"),
  callbackBtn: $<HTMLButtonElement>("callback-btn"),
  callbackCancel: $<HTMLButtonElement>("callback-cancel"),
  callbackMsg: $("callback-msg"),
  forgetBtn: $<HTMLButtonElement>("forget-btn"),
  forgetMsg: $("forget-msg"),
  memEmpty: $("mem-empty"),
  memBody: $("mem-body"),
  river: $<HTMLOListElement>("river"),
  storyTitle: $("story-title"),
  storyFoot: $("story-foot"),
};

let config: ConfigView | null = null;
let memory: MemoryView | null = null;

// ---------------------------------------------------------------- transcript

let kobeBubble: HTMLLIElement | null = null;

function scrollDown() {
  ui.transcript.scrollTop = ui.transcript.scrollHeight;
}

function addLine(node: HTMLLIElement) {
  ui.empty?.remove();
  ui.transcript.append(node);
  scrollDown();
}

function bubble(who: "kobe" | "caller", text: string): HTMLLIElement {
  const li = el("li", `bubble ${who}`);
  li.append(el("span", "bubble-who", who === "kobe" ? "Babu Kobe" : "You"), el("span", "bubble-text", text));
  addLine(li);
  return li;
}

function bubbleText(li: HTMLLIElement): HTMLElement {
  return li.querySelector<HTMLElement>(".bubble-text")!;
}

function note(text: string, cls = "tool-note") {
  addLine(el("li", cls, text));
}

/** Kobe's words arriving token by token. */
function kobeToken(token: string) {
  if (!kobeBubble) {
    kobeBubble = bubble("kobe", "");
    kobeBubble.classList.add("speaking");
  }
  bubbleText(kobeBubble).textContent += token;
  scrollDown();
}

function kobeDone(interrupted = false) {
  if (!kobeBubble) return;
  kobeBubble.classList.remove("speaking");
  if (interrupted) kobeBubble.classList.add("interrupted");
  const text = bubbleText(kobeBubble).textContent ?? "";
  kobeBubble = null;
  if (!interrupted) setChips(text);
}

// ---------------------------------------------------------------- suggested replies

type Chip = { label: string; digit?: string };

/** Suggested replies, in the language of the call; the name chip goes once Kobe knows the name. */
function suggestionsFor(text: string): Chip[] {
  const t = text.toLowerCase();
  const sw = lang === "sw";
  const named = Boolean(memory?.name);
  const c = (...labels: string[]): Chip[] => labels.map((label) => ({ label }));
  if (/paukwa/.test(t)) return c("Pakawa!");
  if (/kitendawili!?\s*$/.test(t.trim())) return c("Tega!");
  if (/nipe mji|give me a town|which town|mji gani/.test(t)) return sw ? c("Nakupa mji wa Kisumu", "Nakupa mji wa Lamu") : c("Nakupa mji wa Kisumu", "I give you Mombasa");
  if (/(one|moja)\s*[:,]/.test(t) && /(two|mbili)\s*[:,]/.test(t)) {
    return [{ label: "1", digit: "1" }, { label: "2", digit: "2" }, ...(sw ? c("Ya kwanza", "Ya pili") : c("The first one", "The second one"))];
  }
  if (/next chapter|sura inayofuata|sura ya pili|sura nyingine/.test(t)) return sw ? c("Ndiyo, sura inayofuata!", "Kitendawili badala yake") : c("Yes, the next chapter!", "A riddle instead");
  if (/what is it\?|ni nini\?|who is he|ni nani/.test(t)) return sw ? c("Nimeshindwa", "Nipe dokezo") : c("I give up", "Give me a hint");
  if (/tega!/.test(t)) return sw ? c("Nyumba yangu haina mlango. Ni nini? Yai!") : c("My father built a house with no door. What is it? An egg!");
  if (/your (first )?name|jina lako/.test(t) && !named) return c("My name is Amani", "Naitwa Wanjiru");
  const base = sw
    ? ["Nipe kitendawili", "Nisimulie hadithi", "Kitendawili!", "Nipigie baada ya dakika 2", "Let's speak English", "Wewe ni roboti?", "Kwaheri"]
    : ["Tell me a riddle", "Tell me a story", "Kitendawili!", "Call me back in 2 minutes", "Tuongee Kiswahili", "Are you a robot?", "Goodbye"];
  if (!named) base.splice(3, 0, sw ? "Naitwa Amani" : "My name is Amani");
  return c(...base);
}

function setChips(lastKobe: string) {
  ui.chips.replaceChildren();
  if (!line) {
    ui.chips.hidden = true;
    return;
  }
  const interactive = line.kind === "sim";
  if (!interactive) ui.chips.append(el("span", "keys-label", "Try saying:"));
  for (const s of suggestionsFor(lastKobe)) {
    const b = el(interactive || s.digit ? "button" : "span", `chip${s.digit ? " key-chip" : ""}${!interactive && !s.digit ? " hint" : ""}`, s.digit ? `Press ${s.label}` : s.label);
    if (b instanceof HTMLButtonElement) {
      b.type = "button";
      b.addEventListener("click", () => (s.digit ? line?.press(s.digit) : line?.say(s.label)));
    }
    ui.chips.append(b);
  }
  ui.chips.hidden = false;
}

// ---------------------------------------------------------------- the browser's voice

type Lang = "en" | "sw";
let lang: Lang = "en";
const langCode = () => (lang === "sw" ? "sw-KE" : "en-US");

/** Speaks Kobe's reply sentence by sentence as it streams in, and knows how much was heard. */
class Speaker {
  private buffer = "";
  private pending = 0;
  private heard = "";
  private current = "";
  private currentChar = 0;
  private voices: SpeechSynthesisVoice[] = [];
  onIdle: () => void = () => {};
  readonly available = typeof window !== "undefined" && "speechSynthesis" in window;
  muted = false;

  constructor() {
    if (!this.available) return;
    const load = () => (this.voices = speechSynthesis.getVoices());
    load();
    speechSynthesis.addEventListener?.("voiceschanged", load);
  }

  get speaking() {
    return this.pending > 0;
  }

  private voiceFor(l: Lang): SpeechSynthesisVoice | null {
    const v = this.voices;
    if (l === "sw") {
      const sw = v.find((x) => x.lang.toLowerCase().startsWith("sw"));
      if (sw) return sw;
    }
    const en = v.filter((x) => x.lang.toLowerCase().startsWith("en"));
    const deep = en.find((x) => /male|guy|david|george|daniel|james|fred|ryan|thomas/i.test(x.name) && !/female/i.test(x.name));
    return deep ?? en.find((x) => /en-(ke|za|gb)/i.test(x.lang)) ?? en[0] ?? null;
  }

  /** A new reply begins. */
  reset() {
    this.buffer = "";
    this.heard = "";
  }

  feed(token: string) {
    this.buffer += token;
    let m: RegExpExecArray | null;
    const re = /^[\s\S]*?[.!?…]+["')\]]*(\s+|$)/;
    while ((m = re.exec(this.buffer)) && m[0].trim() && /\s$/.test(m[0])) {
      this.speak(m[0]);
      this.buffer = this.buffer.slice(m[0].length);
    }
  }

  flush() {
    if (this.buffer.trim()) this.speak(this.buffer);
    this.buffer = "";
    if (!this.pending) this.onIdle();
  }

  private speak(sentence: string) {
    const text = sentence.trim();
    if (!text) return;
    if (!this.available || this.muted) {
      this.heard += `${text} `;
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    const voice = this.voiceFor(lang);
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? langCode();
    u.rate = 0.9;
    u.pitch = 0.75;
    u.onstart = () => {
      this.current = text;
      this.currentChar = 0;
    };
    u.onboundary = (e) => (this.currentChar = e.charIndex);
    const done = () => {
      this.heard += `${text} `;
      this.current = "";
      this.pending = Math.max(0, this.pending - 1);
      if (!this.pending) this.onIdle();
    };
    u.onend = done;
    u.onerror = done;
    this.pending++;
    speechSynthesis.speak(u);
  }

  /** Stops talking. Returns what the caller actually heard of this reply. */
  cancel(): string {
    const partial = this.current ? this.current.slice(0, this.currentChar) : "";
    const heard = `${this.heard}${partial}`.trim();
    this.pending = 0;
    this.buffer = "";
    this.current = "";
    if (this.available) speechSynthesis.cancel();
    return heard;
  }
}

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

/** The browser's speech recognition, restarted after each phrase while the call is up. */
class Listener {
  private rec: RecognitionLike | null = null;
  private wanted = false;
  private running = false;
  onFinal: (text: string) => void = () => {};
  onInterim: (text: string) => void = () => {};
  onBlocked: (why: string) => void = () => {};

  constructor() {
    const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
    const Rec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Rec) return;
    const rec = new Rec();
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        const text = r[0].transcript.trim();
        if (!text) continue;
        if (r.isFinal) this.onFinal(text);
        else interim += `${text} `;
      }
      if (interim.trim()) this.onInterim(interim.trim());
    };
    rec.onend = () => {
      this.running = false;
      if (this.wanted) setTimeout(() => this.kick(), 200);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.wanted = false;
        this.onBlocked("The microphone is blocked, so type or tap the replies instead.");
      }
    };
    this.rec = rec;
  }

  get available() {
    return this.rec !== null;
  }

  start() {
    this.wanted = true;
    this.kick();
  }

  stop() {
    this.wanted = false;
    if (this.running) this.rec?.abort();
  }

  private kick() {
    if (!this.rec || !this.wanted || this.running) return;
    try {
      this.rec.lang = langCode();
      this.rec.start();
      this.running = true;
    } catch {
      /* already started */
    }
  }
}

const speaker = new Speaker();
const listener = new Listener();

// ---------------------------------------------------------------- lines (simulator or Twilio)

interface PhoneLine {
  kind: "sim" | "twilio";
  say(text: string): void;
  press(digit: string): void;
  hangUp(): void;
  setMuted?(m: boolean): void;
}

let line: PhoneLine | null = null;
let callStartedAt = 0;
let timerHandle: number | undefined;

function setPhoneState(state: "idle" | "connecting" | "ringing" | "live" | "ended", status: string) {
  ui.phone.dataset.state = state;
  ui.status.textContent = status;
  const live = state === "live" || state === "connecting";
  ui.callBtn.hidden = live || state === "ringing";
  ui.callBtn.textContent = state === "ended" ? "Call him again" : "Call Babu Kobe";
  ui.hangupBtn.hidden = !live;
  ui.keys.hidden = state !== "live";
  ui.typeForm.hidden = !(state === "live" && line?.kind === "sim");
  ui.muteBtn.hidden = !(state === "live" && line?.kind === "twilio");
  ui.ringing.hidden = state !== "ringing";
  if (state !== "live") ui.chips.hidden = true;
  if (state === "live" && !callStartedAt) {
    callStartedAt = Date.now();
    timerHandle = window.setInterval(() => {
      const s = Math.floor((Date.now() - callStartedAt) / 1000);
      ui.timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    }, 500);
  }
  if (state === "ended" || state === "idle") {
    callStartedAt = 0;
    window.clearInterval(timerHandle);
    ui.timer.textContent = "";
  }
}

function callEnded(why = "Call ended. He'll remember you.") {
  speaker.cancel();
  listener.stop();
  kobeDone(true);
  line = null;
  note(why, "call-divider");
  setPhoneState("ended", why);
}

/** The simulator line: this page plays Twilio's part of ConversationRelay. */
function openSimLine(callbackId?: string) {
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/sim`);
  let replying = false;
  let ending = false;
  let dropUntil = 0;

  const half = () => !ui.headphones.checked;
  const listenIfQuiet = () => {
    if (!line || line.kind !== "sim") return;
    if (ending && !speaker.speaking) return void ws.close();
    if (!replying && !speaker.speaking && listener.available) listener.start();
  };
  speaker.onIdle = listenIfQuiet;

  /** The caller cuts in while Kobe is talking. */
  const bargeIn = () => {
    if (!replying && !speaker.speaking) return;
    const heard = speaker.cancel();
    replying = false;
    dropUntil = Date.now() + 300;
    kobeDone(true);
    ws.send(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: heard, durationUntilInterruptMs: 0 }));
  };

  const sim: PhoneLine = {
    kind: "sim",
    say(text) {
      const t = text.trim();
      if (!t || ws.readyState !== WebSocket.OPEN) return;
      bargeIn();
      bubble("caller", t);
      ui.chips.hidden = true;
      if (half()) listener.stop();
      ws.send(JSON.stringify({ type: "prompt", voicePrompt: t, lang: langCode(), last: true }));
    },
    press(digit) {
      if (ws.readyState !== WebSocket.OPEN) return;
      bargeIn();
      note(`You pressed ${digit}`);
      ws.send(JSON.stringify({ type: "dtmf", digit }));
    },
    hangUp() {
      ws.close();
    },
  };
  line = sim;

  listener.onFinal = (text) => sim.say(text);
  listener.onInterim = () => {
    if (!half()) bargeIn();
  };
  listener.onBlocked = (why) => (ui.speechNote.textContent = why);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: "setup", customParameters: { visitor: visitorId, tz, ...(callbackId ? { callbackId } : {}) } }));
    setPhoneState("live", callbackId ? "Babu Kobe called you back" : "On the line with Babu Kobe");
  };
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data)) as { type: string; token?: string; last?: boolean; ttsLanguage?: string; description?: string };
    if (m.type === "text") {
      if (Date.now() < dropUntil) return;
      if (m.token) {
        if (!replying) {
          replying = true;
          speaker.reset();
          if (half()) listener.stop();
        }
        kobeToken(m.token);
        speaker.feed(m.token);
      }
      if (m.last) {
        replying = false;
        kobeDone();
        speaker.flush();
      }
    } else if (m.type === "language") {
      lang = m.ttsLanguage?.startsWith("sw") ? "sw" : "en";
      note(lang === "sw" ? "Kobe switched to Kiswahili" : "Kobe switched to English");
      if (listener.available && !replying && !speaker.speaking) {
        listener.stop();
        listener.start();
      }
    } else if (m.type === "end") {
      ending = true;
      if (!speaker.speaking) setTimeout(() => ws.close(), 300);
    } else if (m.type === "error") {
      note(m.description ?? "The line crackled.");
    }
  };
  ws.onclose = () => {
    if (line === sim) callEnded(ending ? "Kobe said goodbye. Call again any time." : "Call ended. He'll remember you.");
  };
  ws.onerror = () => {
    if (line === sim) note("The line dropped. Try calling again.");
  };
}

// ---------------------------------------------------------------- Twilio Voice SDK

let device: Device | null = null;
let incoming: Call | null = null;

async function fetchToken(): Promise<string> {
  const r = await post<{ token: string }>("/api/token", { visitorId });
  return r.token;
}

async function ensureDevice(): Promise<Device> {
  if (device) return device;
  const d = new Device(await fetchToken(), { closeProtection: true, codecPreferences: ["opus", "pcmu"] as never });
  d.on("tokenWillExpire", async () => d.updateToken(await fetchToken()));
  d.on("incoming", (call: Call) => {
    incoming = call;
    startRinging("Babu Kobe is calling you back");
    call.on("cancel", stopRinging);
    call.on("disconnect", stopRinging);
  });
  d.on("error", (e: { message?: string }) => note(`Phone line: ${e.message ?? "error"}`));
  await d.register();
  device = d;
  return d;
}

function wireTwilioCall(call: Call) {
  const tw: PhoneLine = {
    kind: "twilio",
    say() {},
    press: (digit) => {
      call.sendDigits(digit);
      note(`You pressed ${digit}`);
    },
    hangUp: () => call.disconnect(),
    setMuted: (m) => call.mute(m),
  };
  line = tw;
  call.on("accept", () => {
    setPhoneState("live", "On the line with Babu Kobe");
    setChips("");
  });
  call.on("disconnect", () => {
    if (line === tw) callEnded();
  });
  call.on("error", (e: { message?: string }) => note(`Phone line: ${e.message ?? "error"}`));
}

async function startTwilioCall() {
  setPhoneState("connecting", "Calling Babu Kobe…");
  try {
    const d = await ensureDevice();
    const call = await d.connect({ params: { tz } });
    wireTwilioCall(call);
  } catch (err) {
    setPhoneState("idle", (err as Error).message || "Could not place the call.");
  }
}

const usingTwilio = () => Boolean(config?.browserCalling && !ui.useSim.checked);

// ---------------------------------------------------------------- ringing (scheduled callbacks)

let ringJob: string | null = null;
let ringStopper: (() => void) | null = null;
let audio: AudioContext | null = null;

document.addEventListener(
  "pointerdown",
  () => {
    try {
      audio ??= new AudioContext();
      void audio.resume();
    } catch {
      /* no audio */
    }
  },
  { once: false, passive: true },
);

function ringTone(): () => void {
  if (!audio || audio.state !== "running") return () => {};
  const ctx = audio;
  let stopped = false;
  const burst = () => {
    if (stopped) return;
    const t = ctx.currentTime;
    for (const [f, start] of [[440, 0], [480, 0], [440, 0.5], [480, 0.5]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t + start);
      g.gain.linearRampToValueAtTime(0.05, t + start + 0.03);
      g.gain.setValueAtTime(0.05, t + start + 0.38);
      g.gain.linearRampToValueAtTime(0, t + start + 0.42);
      o.connect(g).connect(ctx.destination);
      o.start(t + start);
      o.stop(t + start + 0.45);
    }
  };
  burst();
  const id = window.setInterval(burst, 2500);
  return () => {
    stopped = true;
    window.clearInterval(id);
  };
}

const baseTitle = document.title;

function startRinging(promise: string) {
  if (line) return; // already on a call
  ui.ringingPromise.textContent = promise;
  setPhoneState("ringing", "Incoming call…");
  ringStopper?.();
  ringStopper = ringTone();
  document.title = "Babu Kobe is calling…";
  ui.phone.scrollIntoView({ behavior: "smooth", block: "center" });
}

function stopRinging() {
  ringStopper?.();
  ringStopper = null;
  ringJob = null;
  incoming = null;
  document.title = baseTitle;
  if (!line) setPhoneState("idle", "Ready when you are");
}

ui.answerBtn.addEventListener("click", () => {
  const job = ringJob;
  const call = incoming;
  ringStopper?.();
  ringStopper = null;
  document.title = baseTitle;
  ringJob = null;
  incoming = null;
  note("Babu Kobe is calling you back", "call-divider");
  if (call) {
    wireTwilioCall(call);
    call.accept();
    return;
  }
  if (job) {
    setPhoneState("connecting", "Picking up…");
    openSimLine(job);
  }
});

ui.declineBtn.addEventListener("click", () => {
  const job = ringJob;
  incoming?.reject();
  stopRinging();
  if (job) void post("/api/callback-decline", { visitorId, jobId: job }).catch(() => undefined);
});

// ---------------------------------------------------------------- phone buttons

ui.callBtn.addEventListener("click", () => {
  if (line) return;
  if (usingTwilio()) return void startTwilioCall();
  note(callStartedAt ? "" : "Calling Babu Kobe…", "call-divider");
  setPhoneState("connecting", "Calling Babu Kobe…");
  if (!speaker.available) ui.speechNote.textContent = "This browser cannot speak aloud, so read Kobe's words here.";
  else if (!listener.available) ui.speechNote.textContent = "This browser cannot listen, so type or tap the suggested replies.";
  openSimLine();
});

ui.hangupBtn.addEventListener("click", () => line?.hangUp());

ui.keys.addEventListener("click", (e) => {
  const digit = (e.target as HTMLElement).closest<HTMLElement>("[data-digit]")?.dataset.digit;
  if (digit) line?.press(digit);
});

ui.muteBtn.addEventListener("click", () => {
  const on = ui.muteBtn.getAttribute("aria-pressed") !== "true";
  line?.setMuted?.(on);
  ui.muteBtn.setAttribute("aria-pressed", String(on));
  ui.muteBtn.textContent = on ? "Unmute" : "Mute";
});

ui.typeForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = ui.typeInput.value;
  ui.typeInput.value = "";
  line?.say(text);
});

ui.headphones.addEventListener("change", () => {
  if (line?.kind === "sim" && ui.headphones.checked && listener.available) listener.start();
});

// ---------------------------------------------------------------- memory panel

const prevField = new Map<string, string>();

function setField(field: string, render: (dd: HTMLElement) => void, signature: string) {
  const row = ui.memBody.querySelector<HTMLElement>(`[data-field="${field}"]`);
  const dd = row?.querySelector<HTMLElement>("dd");
  if (!row || !dd) return;
  dd.replaceChildren();
  render(dd);
  const before = prevField.get(field);
  if (before !== undefined && before !== signature) {
    row.classList.remove("flash");
    void row.offsetWidth;
    row.classList.add("flash");
    window.setTimeout(() => row.classList.remove("flash"), 1600);
  }
  prevField.set(field, signature);
}

const text = (s: string, cls?: string) => (dd: HTMLElement) => dd.append(cls ? el("span", cls, s) : document.createTextNode(s));

function towns(list: string[], cls: string, empty: string) {
  return (dd: HTMLElement) => {
    if (!list.length) return void dd.append(el("span", "muted", empty));
    const wrap = el("span", "towns");
    for (const t of list) wrap.append(el("span", `town ${cls}`, t));
    dd.append(wrap);
  };
}

function countdown(dueAt: string): string {
  const s = Math.max(0, Math.round((Date.parse(dueAt) - Date.now()) / 1000));
  if (s >= 3600) {
    const d = new Date(dueAt);
    return d.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
  }
  return `in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function renderCallback(m: MemoryView) {
  const cb = m.callback;
  ui.callbackCancel.hidden = !cb || cb.status !== "scheduled";
  ui.callbackBtn.disabled = Boolean(cb && cb.status === "scheduled");
  setField(
    "callback",
    (dd) => {
      if (!cb) return void dd.append(el("span", "muted", "None promised"));
      const when = cb.status === "ringing" ? "Ringing now!" : countdown(cb.dueAt);
      dd.append(el("span", "cb-when", when), el("span", "muted", ` · to ${cb.promise.replace(/^to\s+/i, "")}`));
    },
    cb ? `${cb.id}:${cb.status}` : "none",
  );
}

function renderMemory(m: MemoryView) {
  memory = m;
  const known = m.known || Boolean(m.name) || m.townsWon.length > 0 || m.story.told > 0 || m.callback !== null;
  ui.memEmpty.hidden = known;
  ui.memBody.hidden = !known;
  setField("name", text(m.name ?? "Not told yet", m.name ? undefined : "muted"), m.name ?? "");
  setField("lang", text(m.lang === "sw" ? "Kiswahili" : "English"), m.lang);
  setField("calls", text(m.calls === 1 ? "1 call" : `${m.calls} calls`), String(m.calls));
  setField("won", towns(m.townsWon, "won", "None yet"), m.townsWon.join(","));
  setField("lost", towns(m.townsLost, "lost", "None yet"), m.townsLost.join(","));
  setField(
    "riddles",
    (dd) =>
      m.riddlesAsked
        ? dd.append(`${m.riddlesSolved} of ${m.riddlesAsked} solved`, el("span", "muted", ` · ${m.riddlesTotal} in his bag`))
        : dd.append(el("span", "muted", `None asked yet · ${m.riddlesTotal} in his bag`)),
    `${m.riddlesSolved}/${m.riddlesAsked}`,
  );
  setField("detail", text(m.detail ?? "Nothing yet", m.detail ? undefined : "muted"), m.detail ?? "");
  renderCallback(m);
  setField(
    "last",
    (dd) => {
      if (!m.lastCall.length) return void dd.append(el("span", "muted", "Nothing yet"));
      const ul = el("ul", "last-notes");
      for (const n of m.lastCall.slice(-6)) ul.append(el("li", undefined, n.charAt(0).toUpperCase() + n.slice(1)));
      dd.append(ul);
    },
    m.lastCall.join("|"),
  );
  if (m.lang !== lang && !line) lang = m.lang;
  renderStory(m);
}

function stoneState(ch: ChapterView, l: Lang): string {
  const sw = l === "sw";
  switch (ch.state) {
    case "told":
      if (ch.picked) return sw ? `Ulichagua ${ch.picked.label.sw}.` : `You chose to ${ch.picked.label.en}.`;
      return ch.options.length ? (sw ? "Imesimuliwa." : "Told.") : sw ? "Mwisho. Anaweza kuisimulia tena." : "The end. He can tell it again with new choices.";
    case "awaiting":
      return sw ? "Inasubiri uchaguzi wako:" : "Waiting for your choice:";
    case "next":
      return sw ? "Inayofuata." : "Next time.";
    default:
      return sw ? "Bado." : "Not yet.";
  }
}

function renderStory(m: MemoryView) {
  const s = m.story;
  const l = m.lang;
  ui.storyTitle.textContent = s.title[l];
  ui.river.replaceChildren();
  for (const ch of s.chapters) {
    const li = el("li", `stone ${ch.state}`);
    li.append(el("span", "stone-n", String(ch.n)));
    const body = el("div");
    body.append(el("p", "stone-title", ch.title[l]), el("p", "stone-state", stoneState(ch, l)));
    if (ch.state === "awaiting") {
      const ol = el("ol", "stone-options");
      for (const o of ch.options) ol.append(el("li", undefined, o.label[l]));
      body.append(ol);
    }
    li.append(body);
    ui.river.append(li);
  }
  ui.storyFoot.textContent =
    s.finishedTimes > 0
      ? `You have heard the whole story ${s.finishedTimes === 1 ? "once" : `${s.finishedTimes} times`}. Ask again and choose differently.`
      : s.told > 0
        ? `${s.told} of ${s.total} chapters told.`
        : 'Say "Paukwa!" and he begins. Your choices change the chapters that follow.';
}

window.setInterval(() => {
  if (memory?.callback) renderCallback(memory);
}, 1000);

// ---------------------------------------------------------------- live updates (SSE)

let source: EventSource | null = null;
let retry = 1000;

async function connectStream() {
  try {
    const { stream } = await post<{ stream: string }>("/api/stream", { visitorId });
    source?.close();
    const es = new EventSource(`/api/events?stream=${encodeURIComponent(stream)}`);
    source = es;
    es.onopen = () => (retry = 1000);
    es.onmessage = (ev) => onEvent(JSON.parse(String(ev.data)) as PageEvent);
    es.onerror = () => {
      es.close();
      if (source === es) source = null;
      window.setTimeout(() => void connectStream(), retry);
      retry = Math.min(retry * 2, 30000);
    };
  } catch {
    window.setTimeout(() => void connectStream(), retry);
    retry = Math.min(retry * 2, 30000);
  }
}

function onEvent(e: PageEvent) {
  switch (e.type) {
    case "hello":
    case "memory":
      return renderMemory(e.memory);
    case "tool":
      if (line) note(`✦ ${e.summary}`);
      return;
    case "transcript":
      // The simulator renders its own words from the socket; a real call shows them from here.
      if (line?.kind === "twilio") {
        bubble(e.speaker, e.text).classList.toggle("interrupted", Boolean(e.interrupted));
        if (e.speaker === "kobe") setChips(e.text);
      }
      return;
    case "lang":
      lang = e.lang;
      return;
    case "ring":
      if (line || usingTwilio()) return;
      ringJob = e.jobId;
      startRinging(`He promised to ${e.promise.replace(/^to\s+/i, "")}.`);
      return;
    case "ring-stop":
      if (ringJob === e.jobId) stopRinging();
      return;
    case "call":
      return;
  }
}

// ---------------------------------------------------------------- reach card

ui.callmeForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const number = ui.callmeNumber.value.replace(/[\s().-]/g, "");
  ui.callmeMsg.textContent = "";
  try {
    await post("/api/call-me", { number, visitorId, tz });
    ui.callmeMsg.textContent = "Ring ring! Babu Kobe is calling your phone now.";
  } catch (err) {
    ui.callmeMsg.textContent = (err as Error).message;
  }
});

ui.callbackBtn.addEventListener("click", async () => {
  ui.callbackMsg.textContent = "";
  try {
    await post("/api/callback-demo", { visitorId, minutes: 2, tz });
    ui.callbackMsg.textContent = usingTwilio()
      ? "Sawa! In two minutes Babu Kobe will ring this page. Keep it open."
      : "Sawa! In two minutes Babu Kobe will ring this page. Keep it open, with the sound on.";
  } catch (err) {
    ui.callbackMsg.textContent = (err as Error).message;
  }
});

ui.callbackCancel.addEventListener("click", async () => {
  await post("/api/callback-cancel", { visitorId }).catch(() => undefined);
  ui.callbackMsg.textContent = "Cancelled. He won't call.";
});

ui.forgetBtn.addEventListener("click", async () => {
  if (!window.confirm("Make Babu Kobe forget you? Your name, towns, story choices and any promised callback will be deleted.")) return;
  try {
    await post("/api/forget", { visitorId });
    prevField.clear();
    ui.forgetMsg.textContent = "Done. He has let it all float away down the river.";
  } catch (err) {
    ui.forgetMsg.textContent = (err as Error).message;
  }
});

// ---------------------------------------------------------------- start

async function init() {
  try {
    const r = await fetch("/api/config");
    config = (await r.json()) as ConfigView;
  } catch {
    config = null;
  }
  const c = config;
  ui.badgeBrain.textContent = !c ? "Offline" : c.brain === "claude" ? `Brain: Claude` : "Brain: offline (rule-based)";
  ui.badgeLine.textContent = c?.browserCalling ? "Line: Twilio live" : "Line: simulator (no phone line yet)";
  if (c?.browserCalling) ui.badgeLine.classList.add("live");
  ui.phoneNumber.textContent = c?.phoneNumber || "coming soon";
  ui.lineChoice.hidden = !c?.browserCalling;
  const prefixes = c?.callMePrefixes?.join(", ") ?? "+254";
  if (c?.twilio) {
    ui.callmeHint.textContent = `International format, starting ${prefixes}. A short call, a few times an hour at most.`;
  } else {
    ui.callmeHint.textContent = "Phone calls switch on when the Twilio number is connected. Meanwhile, call him from this page.";
    for (const n of Array.from(ui.callmeForm.querySelectorAll<HTMLInputElement | HTMLButtonElement>("input, button"))) n.disabled = true;
  }
  if (c?.browserCalling) void ensureDevice().catch(() => undefined);
  setPhoneState("idle", "Ready when you are");
  await connectStream();
}

void init();
