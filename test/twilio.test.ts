// The Twilio side without a Twilio account: signed webhooks, the signed
// /relay socket, and who-is-who. Phone numbers never share memory, and a
// browser visitor is never mixed up with a phone number. Each test file runs
// in its own process, so switching Twilio on in `config` here is safe.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import twilio from "twilio";
import WebSocket from "ws";
import { config } from "../src/config.ts";
import { describeWhen, localTimeToInstant } from "../src/game/when.ts";
import { SimCall, newVisitor, startKobe, type Harness } from "./helpers.ts";

const TOKEN = "test_auth_token_not_real";
let k: Harness;

/** POSTs a form to a Twilio webhook, signed like Twilio would (or not). */
async function webhook(path: string, params: Record<string, string>, sign = true) {
  const url = `${config.publicUrl}${path}`;
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (sign) headers["x-twilio-signature"] = twilio.getExpectedTwilioSignature(TOKEN, url, params);
  return fetch(`${k.base}${path}`, { method: "POST", headers, body: new URLSearchParams(params).toString() });
}

/** The <Parameter> values our TwiML hands to the relay socket. */
const parameters = (xml: string) => Object.fromEntries([...xml.matchAll(/<Parameter name="([^"]+)" value="([^"]*)"\/>/g)].map((m) => [m[1]!, m[2]!.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&")]));

/** A phone call: TwiML from /twiml/inbound, then a signed /relay socket with the setup Twilio would send. */
async function phoneCall(from: string) {
  const res = await webhook("/twiml/inbound", { From: from, To: "+15550000000", CallSid: `CA${Math.random().toString(16).slice(2, 34)}` });
  assert.equal(res.status, 200);
  const xml = await res.text();
  const params = parameters(xml);
  const wsUrl = `${config.publicUrl.replace(/^http/, "ws")}/relay`;
  const ws = new WebSocket(`${k.ws.replace(/\/sim$/, "/relay")}`, { headers: { "x-twilio-signature": twilio.getExpectedTwilioSignature(TOKEN, wsUrl, {}) } });
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const said: string[] = [];
  let current = "";
  ws.on("message", (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.type !== "text") return;
    current += m.token;
    if (m.last && current.trim()) {
      said.push(current.trim());
      current = "";
    }
  });
  ws.send(JSON.stringify({ type: "setup", sessionId: "VX1", callSid: "CA1", from, to: "+15550000000", direction: "inbound", customParameters: params }));
  const say = async (text: string) => {
    const n = said.length;
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: text, lang: "en-US", last: true }));
    for (let i = 0; i < 100 && said.length === n; i++) await new Promise((r) => setTimeout(r, 20));
    return said[n] ?? "";
  };
  const hangUp = async () => {
    ws.close();
    await new Promise((r) => setTimeout(r, 50));
  };
  return { xml, params, greeting: params.greeting!, say, hangUp };
}

describe("Twilio webhooks and the relay socket", () => {
  before(async () => {
    k = await startKobe();
    Object.assign(config.twilio, { accountSid: "AC00000000000000000000000000000000", authToken: TOKEN, validateSignatures: true });
    (config as { publicUrl: string }).publicUrl = k.base;
  });
  after(() => k.close());

  it("rejects unsigned or wrongly signed webhooks", async () => {
    assert.equal((await webhook("/twiml/inbound", { From: "+254700000001" }, false)).status, 403);
    const forged = await fetch(`${k.base}/twiml/inbound`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "bm90IGEgc2lnbmF0dXJl" },
      body: "From=%2B254700000001",
    });
    assert.equal(forged.status, 403);
  });

  it("answers a signed call with ConversationRelay TwiML: greeting, both languages, speaker events, server-side parameters only", async () => {
    const res = await webhook("/twiml/inbound", { From: "+254700000009", To: "+15550000000", CallSid: "CA123" });
    assert.equal(res.status, 200);
    const xml = await res.text();
    assert.match(xml, /<ConversationRelay [^>]*url="ws:\/\/127\.0\.0\.1:\d+\/relay"/);
    assert.match(xml, /events="speaker-events"/);
    assert.match(xml, /interruptible="any"/);
    assert.equal((xml.match(/<Language /g) ?? []).length, 2);
    const p = parameters(xml);
    assert.equal(p.key, "phone:+254700000009");
    assert.equal(p.tz, "Africa/Nairobi");
    assert.match(p.greeting!, /a computer gives me my voice/);
  });

  it("refuses an unsigned /relay socket", async () => {
    const ws = new WebSocket(k.ws.replace(/\/sim$/, "/relay"));
    const code = await new Promise<number>((resolve) => {
      ws.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      ws.once("open", () => resolve(101));
      ws.once("error", () => resolve(-1));
    });
    assert.equal(code, 403);
  });

  it("two phone numbers never see each other's memory", async () => {
    const a = await phoneCall("+254700000001");
    assert.match(await a.say("My name is Amani"), /Amani/);
    await a.hangUp();
    const b = await phoneCall("+254700000002");
    assert.doesNotMatch(b.greeting, /Amani/);
    assert.match(b.greeting, /first name/);
    assert.doesNotMatch(await b.say("What is my name?"), /Amani/);
    await b.hangUp();
    const again = await phoneCall("+254700000001");
    assert.match(again.greeting, /Amani/);
    await again.hangUp();
    assert.equal((await k.store.getMemory("phone:+254700000001"))?.name, "Amani");
    assert.equal(await k.store.getMemory("phone:+254700000002").then((m) => m?.name), undefined);
  });

  it("a browser visitor is a separate caller from any phone number, and the same caller in the simulator and the browser call", async () => {
    const v = newVisitor();
    const { call } = await SimCall.open(k.ws, v);
    await call.say("My name is Baraka");
    await call.hangUp();
    const browser = await phoneCall(`client:kobe_${v}`);
    assert.equal(browser.params.key, `visitor:${v}`);
    assert.match(browser.greeting, /Baraka/);
    await browser.hangUp();
    const phone = await phoneCall("+254700000003");
    assert.doesNotMatch(phone.greeting, /Baraka/);
    await phone.hangUp();
  });

  it("a Californian caller is scheduled and confirmed in Pacific time, not New York time", async () => {
    const from = "+14155550123";
    const c = await phoneCall(from);
    assert.equal(c.params.tz, "America/Los_Angeles");
    const now = new Date();
    const reply = await c.say("Please call me tomorrow at seven");
    const [job] = await k.store.jobsFor(`phone:${from}`);
    assert.ok(job, "a callback was scheduled");
    const due = localTimeToInstant(now, "America/Los_Angeles", "tomorrow", "19:00")!;
    assert.equal(job.dueAt, due.toISOString());
    assert.match(reply, new RegExp(describeWhen(due, now, "America/Los_Angeles", "en")));
    await c.hangUp();
  });

  it("a phone caller who says 'forget about me' is erased: memory, callbacks, and nothing written back by the rest of the call", async () => {
    const from = "+254700000777";
    const c = await phoneCall(from);
    await c.say("My name is Zawadi");
    await c.say("please call me back in 5 minutes");
    assert.equal((await k.store.getMemory(`phone:${from}`))?.name, "Zawadi");
    assert.equal((await k.store.jobsFor(`phone:${from}`)).length, 1);
    assert.match(await c.say("Babu, please forget about me"), /float away/);
    assert.equal(await k.store.getMemory(`phone:${from}`), null);
    assert.equal((await k.store.jobsFor(`phone:${from}`)).length, 0);
    await c.say("My name is Zawadi");
    await c.hangUp();
    assert.equal(await k.store.getMemory(`phone:${from}`), null, "nothing came back after the call");
    const again = await phoneCall(from);
    assert.doesNotMatch(again.greeting, /Zawadi/);
    await again.hangUp();
  });

  it("a made-up browser identity is turned away", async () => {
    const res = await webhook("/twiml/inbound", { From: "client:kobe_../../etc/passwd" });
    assert.match(await res.text(), /could not be connected/);
  });
});
