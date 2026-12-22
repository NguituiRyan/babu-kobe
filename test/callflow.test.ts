// The whole call flow without Twilio: interruptions, silence, protocol edges,
// caller identity and model failures, over /sim with the offline brain or a
// fake Claude whose timing and errors are scripted.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { riddle } from "../src/game/riddles.ts";
import { dropLeadingMurmur, openingDecided } from "../src/kobe/lines.ts";
import { MemoryStore } from "../src/store/json.ts";
import type { MessageParam } from "../src/agent/llm.ts";
import type { CallerMemory } from "../src/store/types.ts";
import { FakeLlm, SimCall, newVisitor, startKobe, userText } from "./helpers.ts";

const key = (v: string) => `visitor:${v}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Every request extends the previous one exactly (append-only history). */
function assertAppendOnly(requests: MessageParam[][]) {
  for (let i = 1; i < requests.length; i++) {
    const prev = requests[i - 1]!;
    assert.deepEqual(requests[i]!.slice(0, prev.length), prev, `request ${i} rewrote history`);
  }
}

/** Every tool_use in the conversation has its tool_result. */
function assertToolsAnswered(messages: MessageParam[]) {
  const uses = messages.flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_use");
  const results = messages.flatMap((m) => (m.role === "user" && Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result");
  assert.equal(uses.length, results.length, "every tool_use has a tool_result");
}

const allUserText = (messages: MessageParam[]) => messages.filter((m) => m.role === "user").map(userText).join("\n");

/** A store whose saves take a while, so a test can barge in while a tool is running. */
class SlowStore extends MemoryStore {
  slow = false;
  override async saveMemory(m: CallerMemory) {
    if (this.slow) await wait(250);
    return super.saveMemory(m);
  }
}

describe("interruptions", () => {
  it("offline, mid-story: the chapter stops, and 'go on' picks up where the caller stopped hearing, without repeating", async () => {
    const k = await startKobe({ wordDelayMs: 15 });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      await call.say("My name is Amani");
      assert.match(await call.say("tell me a story"), /Paukwa/);
      const before = call.tokens.length;
      call.send({ type: "prompt", voicePrompt: "Pakawa!", last: true });
      await call.until(() => call.tokens.slice(before).map((t) => t.token).join("").includes("Kanga"), 4000, "the chapter to reach Kanga");
      const heard = call.tokens.slice(before).map((t) => t.token).join("").trim();
      call.interrupt(heard);
      await wait(80);
      const stoppedAt = call.tokens.length;
      await wait(150);
      assert.equal(call.tokens.length, stoppedAt, "no more words after the interruption");
      const rest = await call.say("sorry, go on", 6000);
      assert.match(rest, /^Haya, as I was saying/);
      assert.doesNotMatch(rest, /Long ago, in a dry year/, "the part already heard is not repeated");
      assert.match(rest, /Which way, Amani\?/, "the rest of the chapter, up to the choice");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("offline, mid-riddle: an answer that cuts the riddle off is still judged", async () => {
    const k = await startKobe({ wordDelayMs: 15 });
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      await call.say("riddle please");
      const before = call.tokens.length;
      call.send({ type: "prompt", voicePrompt: "Tega", last: true });
      await call.until(() => call.tokens.length - before >= 4, 3000, "the riddle to start");
      call.interrupt(call.tokens.slice(before).map((t) => t.token).join(""));
      await wait(100); // the cut-off line closes
      const id = (await k.store.getMemory(key(v)))!.riddles.asked[0]!;
      const verdict = await call.say(`is it ${riddle(id).answers[0]}?`, 6000);
      assert.match(verdict, /You are right/);
      assert.deepEqual((await k.store.getMemory(key(v)))!.riddles.solved, [id]);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("Claude, during a tool call: the tool still gets its result, nothing more is read out, and the next turn knows", async () => {
    const store = new SlowStore();
    const llm = new FakeLlm((n) => {
      if (n === 0) return { text: ["Ahh, sit close... "], tool: { name: "continue_story", input: {} } };
      return { text: ["Yes, mjukuu?"] };
    });
    const k = await startKobe({ store, llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      store.slow = true;
      call.send({ type: "prompt", voicePrompt: "Pakawa!", last: true });
      await call.until(() => llm.requests.length === 1 && call.tokens.some((t) => t.token.includes("sit close")), 3000, "the lead-in");
      await wait(40); // the tool is now saving (slowly)
      call.interrupt("Ahh, sit close");
      store.slow = false;
      const reply = await call.say("wait, Babu, I have a question");
      assert.equal(reply, "Yes, mjukuu?");
      assert.ok(!call.utterances.some((u) => u.includes("Chapter one")), "the chapter was not read after the barge-in");
      const last = llm.requests.at(-1)!;
      assertAppendOnly(llm.requests);
      assertToolsAnswered(last);
      assert.match(allUserText(last), /You were interrupted\. The caller only heard: "Ahh, sit close"/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("Claude, twice in a row: both cut-offs are noted, history stays append-only", async () => {
    const llm = new FakeLlm((n) => (n < 2 ? { text: ["Long ", "ago ", "by ", "the ", "river ", "there ", "lived..."], delayMs: 60 } : { text: ["Haya, I am listening."] }));
    const k = await startKobe({ llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      for (const [i, said] of ["tell me something", "no wait"].entries()) {
        const before = call.tokens.length;
        call.send({ type: "prompt", voicePrompt: said, last: true });
        await call.until(() => call.tokens.length - before >= 2, 3000, `words of reply ${i + 1}`);
        call.interrupt(call.tokens.slice(before).map((t) => t.token).join(""));
        await call.until(() => llm.aborts === i + 1, 2000, `abort ${i + 1}`);
      }
      assert.equal(await call.say("ok go"), "Haya, I am listening.");
      assertAppendOnly(llm.requests);
      const text = allUserText(llm.requests.at(-1)!);
      assert.equal((text.match(/You were interrupted/g) ?? []).length, 2);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("silence", () => {
  it("a quiet caller gets an in-character nudge, then a warm goodbye, then the call ends", async () => {
    const k = await startKobe({ timing: { idleNudgeMs: 120, idleGoodbyeMs: 120 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const nudge = await call.next(2000);
      assert.match(nudge, /Mjukuu\? Are you still there\? The fire is still warm/);
      const bye = await call.next(2000);
      assert.match(bye, /Lala salama/);
      await call.until(() => call.ended, 2000, "the end message");
    } finally {
      await k.close();
    }
  });

  it("speaking (even a partial transcript) or pressing a key restarts the silence clock", async () => {
    const k = await startKobe({ timing: { idleNudgeMs: 250, idleGoodbyeMs: 250 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      for (let i = 0; i < 4; i++) {
        await wait(150);
        if (i % 2) call.send({ type: "prompt", voicePrompt: "umm", last: false });
        else call.send({ type: "info", name: "clientSpeaking", value: "on" });
      }
      assert.equal(call.utterances.length, 1, "no nudge while the caller keeps making noise");
      await call.say("riddle please");
      const nudge = await call.next(2000);
      assert.match(nudge, /still there/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("the nudge counts from when Kobe's audio stops (agentSpeaking off), not from when the text was sent", async () => {
    // A very slow voice: without the speaker event the nudge would be minutes away.
    const k = await startKobe({ timing: { idleNudgeMs: 100, idleGoodbyeMs: 5000, speechMsPerChar: 1000 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      await wait(200);
      assert.equal(call.utterances.length, 1);
      call.send({ type: "info", name: "agentSpeaking", value: "off" });
      assert.match(await call.next(2000), /still there/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("with Claude, the nudge goes into the next turn as a note", async () => {
    const llm = new FakeLlm(() => ({ text: ["Ahh, there you are!"] }));
    const k = await startKobe({ llm, timing: { idleNudgeMs: 80, idleGoodbyeMs: 5000 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      await call.next(2000);
      await call.say("sorry, I was getting water");
      assert.match(userText(llm.requests[0]!.at(-1)), /The caller was quiet for a while, so you said: "Mjukuu\? Are you still there\?/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("protocol edges", () => {
  it("ignores partial prompts, empty prompts, Twilio errors, unknown messages, junk and a second setup", async () => {
    const llm = new FakeLlm(() => ({ text: ["Haya!"] }));
    const k = await startKobe({ llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      call.send({ type: "prompt", voicePrompt: "tell me a", last: false });
      call.send({ type: "prompt", voicePrompt: "   ", last: true });
      call.send({ type: "prompt", voicePrompt: "", last: true });
      call.send({ type: "error", description: "Invalid message received" });
      call.send({ type: "mystery", foo: 1 });
      call.send({ type: "info", name: "tokensPlayed", value: 12 });
      call.send({ type: "setup", customParameters: { visitor: newVisitor() } });
      (call as unknown as { ws: { send(s: string): void } }).ws.send("{not json");
      await wait(150);
      assert.equal(call.utterances.length, 1, "only the greeting so far");
      assert.equal(llm.requests.length, 0);
      assert.equal(await call.say("tell me a riddle"), "Haya!");
      assert.equal(llm.requests.length, 1);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("a very long prompt is cut to a sane length before it reaches Claude", async () => {
    const llm = new FakeLlm(() => ({ text: ["Eh, so many words!"] }));
    const k = await startKobe({ llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      assert.equal(await call.say("blah ".repeat(2000)), "Eh, so many words!");
      const blocks = llm.requests[0]!.at(-1)!.content as { type: string; text?: string }[];
      assert.ok(blocks.at(-1)!.text!.length <= 600);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("hanging up mid-stream aborts Claude and leaves no timers or sessions behind", async () => {
    const llm = new FakeLlm(() => ({ text: ["Long ", "ago ", "there ", "was ", "a ", "river..."], delayMs: 100 }));
    const k = await startKobe({ llm, timing: { idleNudgeMs: 5000, fillerAfterMs: 2000 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const [session] = [...k.app.sessions];
      call.send({ type: "prompt", voicePrompt: "tell me", last: true });
      await call.until(() => call.tokens.length >= 2, 3000, "streaming to start");
      await call.hangUp();
      await call.until(() => llm.aborts === 1, 2000, "the stream to be aborted");
      assert.equal(k.app.sessions.size, 0);
      assert.equal(session!.timersPending, 0);
    } finally {
      await k.close();
    }
  });

  it("a keypad press during the chapter records the choice once and stops the reading", async () => {
    const k = await startKobe({ wordDelayMs: 15 });
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      await call.say("story please");
      const before = call.tokens.length;
      call.send({ type: "prompt", voicePrompt: "Pakawa", last: true });
      await call.until(() => call.tokens.length - before >= 5, 3000, "the chapter to start");
      call.press("2");
      const reply = await call.until(() => call.utterances.some((u) => /dry riverbed! A wise choice/.test(u)), 4000, "the choice reply");
      void reply;
      const m = (await k.store.getMemory(key(v)))!;
      assert.equal(m.story.choices.path, "riverbed");
      assert.equal(m.story.told, 1);
      assert.ok(!call.utterances.some((u) => u.includes("Which way") && u.includes("Two: the dry riverbed.") && u.startsWith("Chapter one") && u.length > 400), "the chapter was cut off");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("caller identity and memory", () => {
  it("'forget me' really erases, and the next call is a stranger's", async () => {
    const k = await startKobe();
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      await call.say("My name is Zuri");
      await call.say("please call me back in 5 minutes");
      assert.equal((await k.store.jobsFor(key(v))).length, 1);
      assert.match(await call.say("forget me"), /float away/);
      assert.equal(await k.store.getMemory(key(v)), null);
      assert.equal((await k.store.jobsFor(key(v))).length, 0);
      await call.say("My name is Zuri");
      assert.equal(await k.store.getMemory(key(v)), null, "nothing is saved for the rest of that call");
      await call.hangUp();
      const again = await SimCall.open(k.ws, v);
      assert.doesNotMatch(again.greeting, /Zuri/);
      assert.match(again.greeting, /first name/);
      await again.call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("'Forget me' on the page during a live call is not undone by the call (keypad choice, name, town)", async () => {
    const k = await startKobe();
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      await call.say("My name is Amani");
      await call.say("tell me a story");
      await call.say("Pakawa");
      const res = await fetch(`${k.base}/api/forget`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ visitorId: v }) });
      assert.equal(res.status, 200);
      assert.equal(await k.store.getMemory(key(v)), null);
      call.press("1");
      await call.next();
      await call.say("My name is Amani");
      await call.say("riddle");
      await call.say("tega");
      await call.say("I give up");
      await call.say("Nakupa mji wa Kisumu");
      assert.equal(await k.store.getMemory(key(v)), null, "nothing was written back after the page erased it");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("a child's surname, school or address is not kept, and Kobe says he only needs a first name", async () => {
    const k = await startKobe();
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      const reply = await call.say("My name is Amani Wanjiru and I go to Hillcrest School");
      assert.match(reply, /first name is all/);
      assert.doesNotMatch(reply, /Wanjiru|Hillcrest/);
      const m = (await k.store.getMemory(key(v)))!;
      assert.equal(m.name, "Amani");
      assert.equal(m.detail, undefined);
      assert.doesNotMatch(JSON.stringify(m), /Wanjiru|Hillcrest/);
      const where = await call.say("I live in Kilimani near Yaya Centre");
      assert.match(where, /only needs your first name/);
      assert.doesNotMatch(JSON.stringify(await k.store.getMemory(key(v))), /Kilimani|Yaya/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("with Claude, the tools drop a surname and refuse private details and a school as a town", async () => {
    const llm = new FakeLlm((n) => {
      if (n === 0) return { tool: { name: "remember_caller", input: { first_name: "Amani Wanjiru", detail: "lives in Kilimani near Yaya" } } };
      if (n === 1) return { text: ["Amani! Only your first name, mjukuu."] };
      if (n === 2) return { tool: { name: "remember_caller", input: { detail: "my mum is in hospital with cancer" } } };
      if (n === 3) return { text: ["Pole sana."] };
      if (n === 4) return { tool: { name: "record_town", input: { direction: "kobe_gives_caller", town: "Hillcrest School" } } };
      return { text: ["Nakupa mji!"] };
    });
    const k = await startKobe({ llm });
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      await call.sayAll("I'm Amani Wanjiru, I live in Kilimani near Yaya", 150);
      await call.sayAll("my mum is in hospital with cancer", 150);
      await call.sayAll("Kitendawili! ... no you lose, I give you Hillcrest School", 150);
      const m = (await k.store.getMemory(key(v)))!;
      assert.equal(m.name, "Amani");
      assert.equal(m.detail, undefined);
      assert.doesNotMatch(JSON.stringify(m), /Wanjiru|Kilimani|Yaya|hospital|cancer|Hillcrest/);
      const firstResult = JSON.stringify(llm.requests[1]!.at(-1)!.content);
      assert.match(firstResult, /Only the first name was kept/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("model failures", () => {
  it("a stream that stalls after a few words: Kobe apologises in character and the call goes on", async () => {
    const llm = new FakeLlm((n) => (n === 0 ? { text: ["Ahh, Amani, "], stallMs: 3000 } : { text: ["Haya!"] }));
    const k = await startKobe({ llm, timing: { stallTimeoutMs: 150 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const r = await call.sayAll("what are we doing today?", 300, 4000);
      assert.match(r.reply, /^Ahh, Amani, .*forgive this old tortoise/s);
      assert.equal(await call.say("a riddle"), "Haya!");
      assertAppendOnly(llm.requests);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("an API error after speaking gets the in-character apology, not silence", async () => {
    const llm = new FakeLlm((n) => (n === 0 ? { text: ["Hehehe, "], error: Object.assign(new Error("overloaded"), { status: 529 }) } : { text: ["Sawa."] }));
    const k = await startKobe({ llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const r = await call.sayAll("hello Babu", 200);
      assert.match(r.reply, /Hehehe, .*my thoughts wandered off like a goat/s);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("Claude failing after a tool ran: the offline brain finishes that step (the riddle verdict)", async () => {
    const llm = new FakeLlm((n) => {
      if (n === 0) return { tool: { name: "start_riddle", input: {} } };
      if (n === 1) return { tool: { name: "check_riddle_answer", input: { answer: "a xylophone" } } };
      return { error: Object.assign(new Error("server error"), { status: 500 }) };
    });
    const k = await startKobe({ llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      await call.sayAll("tega", 150);
      const r = await call.sayAll("a xylophone", 200);
      assert.match(r.reply, /that is not it/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("a refusal after some words steers away kindly; max_tokens with nothing said falls back to the offline brain", async () => {
    const llm = new FakeLlm((n) => {
      if (n === 0) return { text: ["Hmm, "], stop: "refusal" };
      if (n === 1) return { stop: "max_tokens" };
      return { text: ["Haya."] };
    });
    const k = await startKobe({ llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      assert.match((await call.sayAll("say something rude", 150)).reply, /leave that one by the river/);
      assert.match((await call.sayAll("tell me a riddle", 150)).reply, /Kitendawili!/);
      assert.equal((await call.sayAll("tega", 150)).reply, "Haya.");
      assertAppendOnly(llm.requests);
      const third = llm.requests[2]!;
      // The refused turn is not echoed; Kobe's steer is. The offline brain's words stand in for the cut-off turn.
      assert.deepEqual(third[1], { role: "assistant", content: [{ type: "text", text: "Hmm, Eh, let us leave that one by the river. Kitendawili!" }] });
      assert.equal(third.at(-2)!.role, "assistant");
      assert.match(userText(third.at(-1)), /backup voice/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("a tool started before any words: a filler plays at once and Claude is told not to repeat it", async () => {
    const llm = new FakeLlm((n) => (n === 0 ? { tool: { name: "check_riddle_answer", input: { answer: "egg" } }, toolStreamMs: 300 } : { text: ["No riddle is open yet!"] }));
    const k = await startKobe({ llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const t0 = Date.now();
      const before = call.tokens.length;
      call.send({ type: "prompt", voicePrompt: "is it an egg", last: true });
      await call.until(() => call.tokens.length > before, 2000, "the filler");
      assert.ok(Date.now() - t0 < 250, "the filler came before the tool input finished streaming");
      assert.match(call.tokens[before]!.token, /Hmm, let me see/);
      await call.until(() => llm.requests.length === 2, 2000, "the second round");
      assert.match(JSON.stringify(llm.requests[1]!.at(-1)!.content), /already said \\"Hmm, let me see...\\"/);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("a slow first word: 'Hmm...' fills the gap before Claude's words", async () => {
    const llm = new FakeLlm(() => ({ text: ["Aah, Amani!"], firstDelayMs: 400 }));
    const k = await startKobe({ llm, timing: { fillerAfterMs: 60 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const r = await call.sayAll("hello", 150);
      assert.ok(r.firstTokenMs! < 300, `first sound after ${r.firstTokenMs} ms`);
      // Claude's own "Aah," straight after the line's "Hmm..." is dropped: one murmur, not two.
      assert.equal(r.reply, "Hmm... Amani!");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("drops only a murmur at the start of Claude's words, never real words", () => {
    assert.equal(dropLeadingMurmur("Hmm, let me see..."), "Let me see...");
    assert.equal(dropLeadingMurmur("Mmm, mmm... Haya!"), "Haya!");
    assert.equal(dropLeadingMurmur("Hmm..."), "");
    for (const keep of ["Haya, sikiliza...", "Eeeh! You are right", "Ehe, ndiyo", "Amani!", "Hapo zamani za kale"]) assert.equal(dropLeadingMurmur(keep), keep);
    // Held back only until the first real word is complete.
    assert.equal(openingDecided("Hmm, let"), false);
    assert.equal(openingDecided("Hmm, let "), true);
    assert.equal(openingDecided("Haya,"), true);
  });

  it("at most one murmur per turn, even when the round after a tool is slow too", async () => {
    const llm = new FakeLlm((n) =>
      n === 0
        ? { firstDelayMs: 250, text: ["Ahh, "], tool: { name: "switch_language", input: { lang: "sw" } } }
        : { firstDelayMs: 250, text: ["Haya, tuongee Kiswahili. ", "Kitendawili au hadithi?"] },
    );
    const k = await startKobe({ llm, timing: { fillerAfterMs: 80 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const r = await call.sayAll("Tuongee Kiswahili", 800);
      assert.equal(r.reply, "Hmm... Haya, tuongee Kiswahili. Kitendawili au hadithi?");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("the murmur changes from one slow turn to the next", async () => {
    const llm = new FakeLlm(() => ({ firstDelayMs: 200, text: ["Mmm, ", "what a question, mjukuu."] }));
    const k = await startKobe({ llm, timing: { fillerAfterMs: 60 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const a = await call.sayAll("Babu?", 200);
      const b = await call.sayAll("Babu, are you there?", 200);
      assert.equal(a.reply, "Hmm... What a question, mjukuu.");
      assert.equal(b.reply, "Ahh... What a question, mjukuu.");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("a quick first word gets no murmur at all", async () => {
    const llm = new FakeLlm(() => ({ text: ["Hmm, ", "Amani! Karibu."] }));
    const k = await startKobe({ llm, timing: { fillerAfterMs: 400 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const r = await call.sayAll("hello", 150);
      assert.equal(r.reply, "Hmm, Amani! Karibu.");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("Pakawa with Claude: the chapter is read out from the tool in the same turn, with no second model round", async () => {
    const llm = new FakeLlm(() => ({ text: ["Ahh, sit close, mjukuu wangu... "], tool: { name: "continue_story", input: {} } }));
    const k = await startKobe({ llm });
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      const r = await call.sayAll("Pakawa!", 200);
      assert.match(r.reply, /^Ahh, sit close, mjukuu wangu\.\.\. Chapter one: The River Goes Quiet\..*One: the Whispering Forest\. Two: the dry riverbed\.$/s);
      assert.equal(llm.requests.length, 1);
      assert.equal((await k.store.getMemory(key(v)))!.story.awaitingChoice, "quiet-river");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("a tool runs, then Claude says nothing", () => {
  it("the offline brain finishes the step, so the caller is never left with only a filler", async () => {
    const llm = new FakeLlm((n) => {
      if (n === 0) return { text: ["Ahh, sit close... "], tool: { name: "continue_story", input: {} } };
      if (n === 1) return { tool: { name: "record_story_choice", input: { option: 1 } } };
      return { text: [] };
    });
    const k = await startKobe({ llm, timing: { fillerAfterMs: 0 } });
    try {
      const v = newVisitor();
      const { call } = await SimCall.open(k.ws, v);
      await call.sayAll("Pakawa!", 200);
      const r = await call.sayAll("The forest!", 300);
      assert.match(r.reply, /Ahh, so we go through the Whispering Forest! A wise choice, I will remember it\. Shall I tell you the next chapter now\?/);
      assert.equal((await k.store.getMemory(key(v)))!.story.choices.path, "forest");
      // History stays valid: no assistant turn without words, and user and assistant alternate.
      const last = llm.requests.at(-1)!;
      assert.equal(last.at(-1)!.role, "user");
      await call.sayAll("yes", 200);
      const roles = llm.requests.at(-1)!.map((m) => m.role);
      for (let i = 1; i < roles.length; i++) assert.ok(!(roles[i] === "assistant" && roles[i - 1] === "assistant"), "no two assistant turns in a row");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("a slow second round after a tool", () => {
  it("gets one more short filler instead of dead air", async () => {
    const llm = new FakeLlm((n) => {
      if (n === 0) return { tool: { name: "switch_language", input: { lang: "sw" } } };
      return { firstDelayMs: 500, text: ["Haya, tuongee Kiswahili. Kitendawili au hadithi?"] };
    });
    const k = await startKobe({ llm, timing: { fillerAfterMs: 150 } });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      const r = await call.sayAll("Tuongee Kiswahili", 300);
      assert.equal(r.reply, "Haya! Mmm... Haya, tuongee Kiswahili. Kitendawili au hadithi?");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("a riddle duel in Kiswahili", () => {
  it("verdicts and towns are spoken in Kiswahili, with the count in words", async () => {
    const k = await startKobe();
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      await call.say("Tuongee Kiswahili");
      assert.match(await call.say("Nipe kitendawili"), /Kitendawili!$/);
      assert.match(await call.say("Tega!"), /Ni nini\?$/);
      assert.match(await call.say("ni jiwe"), /^Eh-eh, si hilo\. Dokezo: .* Jaribu tena!$/);
      assert.match(await call.say("Nimeshindwa"), /Nipe mji!/);
      assert.match(await call.say("Nakupa mji wa Lamu"), /^Asante! Lamu sasa ni wangu\. .* Sasa nina mji mmoja kutoka kwako: Lamu\. Kitendawili kingine\? Kitendawili!$/);
      await call.say("Tega!");
      await call.say("Nimeshindwa");
      assert.match(await call.say("Nakupa mji wa Kisumu"), /Sasa nina miji miwili kutoka kwako: Lamu, Kisumu\./);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("the caller stumps Kobe", () => {
  it("pays a town and never asks for the answer they already gave", async () => {
    const k = await startKobe();
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      assert.match(await call.say("Kitendawili!"), /Tega! Set me your riddle/);
      assert.match(await call.say("My house has no door. What is it?"), /My guess: is it .*\?$/);
      const paid = await call.say("No, it's a pineapple!");
      assert.match(paid, /^Aiee, a pineapple! .* nakupa mji wa \w+/);
      assert.doesNotMatch(paid, /What was the answer/);
      await call.hangUp();
      const second = await SimCall.open(k.ws, newVisitor());
      assert.match(await second.call.say("Kitendawili!"), /Tega!/);
      assert.match(await second.call.say("Who is tall but has no legs?"), /My guess/);
      assert.match(await second.call.say("no"), /What was the answer, clever one\?$/);
      assert.match(await second.call.say("a tree"), /^Ahh, a tree!/);
      await second.call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("no second wait after bookkeeping", () => {
  it("a full reply followed by remember_caller ends the turn; a tool problem still gets a second round", async () => {
    const llm = new FakeLlm((n) => {
      if (n === 0) return { text: ["Amani! What a lovely name. A riddle, or a story?"], tool: { name: "remember_caller", input: { first_name: "Amani" } } };
      if (n === 1) return { text: ["Hehehe, and you are? "], tool: { name: "remember_caller", input: { first_name: "Zawadi Akinyi" } } };
      return { text: ["Just Zawadi is enough for me."] };
    });
    const k = await startKobe({ llm });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      assert.equal((await call.sayAll("My name is Amani", 150)).reply, "Amani! What a lovely name. A riddle, or a story?");
      assert.equal(llm.requests.length, 1, "no second model round");
      await call.sayAll("my friend Zawadi Akinyi is here", 150);
      assert.equal(llm.requests.length, 3, "the surname note sends Claude back for a word");
      await call.hangUp();
    } finally {
      await k.close();
    }
  });
});

describe("abuse limits on the open simulator", () => {
  it("past the daily Claude budget, calls keep working on the offline brain", async () => {
    const llm = new FakeLlm(() => ({ text: ["Claude here."] }));
    const k = await startKobe({ llm, dailyTurnCap: 2 });
    try {
      const { call } = await SimCall.open(k.ws, newVisitor());
      assert.equal(await call.say("one"), "Claude here.");
      assert.equal(await call.say("two"), "Claude here.");
      assert.match(await call.say("a riddle please"), /Kitendawili!/);
      assert.equal(llm.requests.length, 2);
      await call.hangUp();
    } finally {
      await k.close();
    }
  });

  it("a fourth call at once from one address gets the offline brain, not an error", async () => {
    const llm = new FakeLlm(() => ({ text: ["Claude here."] }));
    const k = await startKobe({ llm });
    try {
      const calls = [];
      for (let i = 0; i < 4; i++) calls.push((await SimCall.open(k.ws, newVisitor())).call);
      assert.equal(await calls[0]!.say("hi"), "Claude here.");
      assert.match(await calls[3]!.say("a riddle please"), /Kitendawili!/);
      for (const c of calls) await c.hangUp();
    } finally {
      await k.close();
    }
  });
});
