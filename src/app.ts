// HTTP + WebSocket server: the demo page and its API, Twilio webhooks, the
// ConversationRelay socket (/relay) and the simulator socket (/sim).

import express, { type NextFunction, type Request, type Response } from "express";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import twilio from "twilio";
import { WebSocketServer, type WebSocket } from "ws";
import { CallbackScheduler } from "./callbacks.ts";
import { browserCallingEnabled, config, phoneNumberShown, twilioEnabled } from "./config.ts";
import { Bus } from "./events.ts";
import { validTz, tzForPhone, DEFAULT_TZ } from "./game/when.ts";
import type { Llm } from "./agent/llm.ts";
import { OfflineBrain } from "./agent/offline.ts";
import { greetingFor, memoryView } from "./kobe/memory.ts";
import { parseInbound, type OutboundMessage } from "./relay/protocol.ts";
import { KobeSession, type CallSetup, type SessionDeps, type Transport } from "./relay/session.ts";
import { TurnBudget } from "./budget.ts";
import { LiveDialer, limiter, phoneProblem, placeTwilioCall, type Dialer } from "./telephony.ts";
import { hangupTwiml, relayTwiml, sayTwiml } from "./twiml.ts";
import type { Lang, Store } from "./store/types.ts";
import type { ConfigView } from "./view.ts";

export interface AppDeps {
  store: Store;
  /** Claude, or null for the offline brain only. */
  llm: Llm | null;
  clock?: () => Date;
  dialer?: Dialer;
  publicDir?: string;
  wordDelayMs?: number;
  ringTimeoutMs?: number;
  firstWordTimeoutMs?: number;
  /** Timing overrides for every call (tests make these fast or switch them off). */
  timing?: Partial<Pick<SessionDeps, "stallTimeoutMs" | "fillerAfterMs" | "idleNudgeMs" | "idleGoodbyeMs" | "speechMsPerChar" | "maxCallMs">>;
  /** Claude turns allowed per UTC day across all calls (default from config). */
  dailyTurnCap?: number;
  /** Trusted reverse proxies in front of the app (default from config: TRUST_PROXY_HOPS). */
  trustProxyHops?: number;
}

export interface KobeApp {
  server: Server;
  bus: Bus;
  scheduler: CallbackScheduler;
  /** Calls in progress (tests use this to check nothing leaks). */
  sessions: Set<KobeSession>;
  close(): Promise<void>;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const VISITOR = /^[A-Za-z0-9]{16,64}$/;
const IDENTITY_PREFIX = "kobe_";

/**
 * An address as a limit key. Azure App Service forwards the client as "203.0.113.5:54321",
 * so a port is dropped, and so is the "::ffff:" Node puts on IPv4 peers.
 */
export const bareIp = (ip: string | undefined) =>
  (ip ?? "")
    .trim()
    .replace(/^\[([^\]]+)\](?::\d+)?$/, "$1")
    .replace(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/, "$1")
    .replace(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i, "$1") || "?";

/**
 * The caller's address on a WebSocket upgrade, where Express's req.ip does not exist, by the
 * same rule as `trust proxy` = hops: the socket's peer is hop 0, and each trusted proxy added
 * one X-Forwarded-For entry on the right, so the client is the entry `hops` places from the
 * right. Entries further left came from the client and can say anything.
 */
export function upgradeClientIp(req: IncomingMessage, hops: number): string {
  const forwarded = String(req.headers["x-forwarded-for"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const chain = [req.socket.remoteAddress ?? "", ...forwarded.reverse()];
  return bareIp(chain[Math.min(Math.max(0, hops), chain.length - 1)]);
}

const visitorKey = (id: string) => `visitor:${id}`;

function validTwilioSignature(signature: string | undefined, urls: string[], params: Record<string, string>) {
  if (!signature) return false;
  return urls.some((url) => twilio.validateRequest(config.twilio.authToken, signature, url, params));
}

export function createApp(deps: AppDeps): KobeApp {
  const { store, llm } = deps;
  const clock = deps.clock ?? (() => new Date());
  const bus = new Bus();
  const dialer = deps.dialer ?? new LiveDialer(bus);
  const scheduler = new CallbackScheduler({ store, bus, dialer, clock, ringTimeoutMs: deps.ringTimeoutMs });
  const offline = new OfflineBrain();
  const publicDir = deps.publicDir ?? path.resolve(here, "../public");

  const app = express();
  // Only the proxies we run behind are trusted, so req.ip is the address the last of them saw.
  const proxyHops = deps.trustProxyHops ?? config.limits.trustProxyHops;
  app.set("trust proxy", proxyHops);
  const clientIp = (req: Request) => bareIp(req.ip ?? req.socket.remoteAddress);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  app.use(express.json({ limit: "16kb" }));
  app.use(express.urlencoded({ extended: false, limit: "32kb" }));
  app.use(express.static(publicDir, { extensions: ["html"], index: "index.html" }));

  const streamLimit = limiter(120);
  const callMeIpLimit = limiter(config.limits.callMePerIpPerHour);
  const callbackDemoLimit = limiter(12);
  const tokenLimit = limiter(60);
  const simIpLimit = limiter(config.limits.simPerIpPerHour);
  const simClaudeIpLimit = limiter(config.limits.simClaudePerIpPerHour);
  const simOpenByIp = new Map<string, number>();
  const budget = new TurnBudget(deps.dailyTurnCap ?? config.llm.dailyTurnCap, clock);
  const sessions = new Set<KobeSession>();
  /** Live calls by memory key, so "Forget me" on the page reaches a call in progress. */
  const liveFor = (key: string) => [...sessions].filter((s) => s.memoryKey === key);

  const visitorFrom = (req: Request): string | null => {
    const v = String((req.body as Record<string, unknown> | undefined)?.visitorId ?? "");
    return VISITOR.test(v) ? v : null;
  };

  // ------------------------------------------------------------------ demo API

  app.get("/healthz", (_req, res) => void res.json({ ok: true, brain: llm ? "claude" : "offline", storage: store.kind }));

  app.get("/api/config", (_req, res) => {
    const body: ConfigView = {
      brain: llm ? "claude" : "offline",
      model: llm ? config.llm.model : "offline",
      storage: store.kind,
      twilio: twilioEnabled(),
      browserCalling: browserCallingEnabled(),
      phoneNumber: phoneNumberShown(),
      callMePrefixes: config.limits.callMePrefixes,
      maxCallSeconds: config.limits.maxCallSeconds,
    };
    res.json(body);
  });

  /** A short-lived id for the event stream, so the visitor id never sits in a URL. */
  app.post("/api/stream", (req, res) => {
    const v = visitorFrom(req);
    if (!v) return void res.status(400).json({ error: "visitorId required" });
    if (!streamLimit(clientIp(req))) return void res.status(429).json({ error: "Too many requests" });
    res.json({ stream: bus.issueStream(visitorKey(v)) });
  });

  app.get("/api/events", (req, res) => {
    const id = String(req.query.stream ?? "");
    const ok = bus.attach(res, id, async (key) => {
      const [m, jobs] = await Promise.all([store.getMemory(key), store.jobsFor(key)]);
      return { type: "hello", memory: memoryView(m, jobs) };
    });
    if (!ok) res.status(404).json({ error: "Unknown or expired stream; request a new one." });
  });

  app.post("/api/forget", async (req, res) => {
    const v = visitorFrom(req);
    if (!v) return void res.status(400).json({ error: "visitorId required" });
    const key = visitorKey(v);
    await scheduler.cancelFor(key, false);
    await store.deleteJobsFor(key);
    await store.deleteMemory(key);
    // A call still in progress must not write the memory back.
    for (const s of liveFor(key)) s.forgetFromOutside();
    bus.emit(key, { type: "memory", memory: memoryView(null, []) });
    res.json({ ok: true });
  });

  /** "Call me back in 2 minutes": the scheduled-callback demo, ringing this browser. */
  app.post("/api/callback-demo", async (req, res) => {
    const v = visitorFrom(req);
    if (!v) return void res.status(400).json({ error: "visitorId required" });
    if (!callbackDemoLimit(clientIp(req))) return void res.status(429).json({ error: "Too many callbacks from here; try again later." });
    const minutes = Math.min(10, Math.max(1, Math.round(Number((req.body as { minutes?: unknown }).minutes ?? 2)) || 2));
    const key = visitorKey(v);
    const memory = await store.getMemory(key);
    const tz = validTz(String((req.body as { tz?: unknown }).tz ?? ""));
    if (memory && tz && memory.tz !== tz) await store.saveMemory({ ...memory, tz });
    try {
      const job = await scheduler.schedule({
        memoryKey: key,
        route: browserCallingEnabled() ? `client:${IDENTITY_PREFIX}${v}` : `sim:${v}`,
        dueAt: new Date(clock().getTime() + minutes * 60_000),
        promise: memory && memory.story.told > 0 ? "tell you the next part of our story" : "give you a riddle and start our story",
        lang: memory?.lang ?? "en",
        source: "page",
      });
      res.json({ ok: true, dueAt: job.dueAt });
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  app.post("/api/callback-cancel", async (req, res) => {
    const v = visitorFrom(req);
    if (!v) return void res.status(400).json({ error: "visitorId required" });
    await scheduler.cancelFor(visitorKey(v));
    res.json({ ok: true });
  });

  app.post("/api/callback-decline", async (req, res) => {
    const v = visitorFrom(req);
    const jobId = String((req.body as { jobId?: unknown }).jobId ?? "");
    if (!v || !/^cb_[a-f0-9]{16}$/.test(jobId)) return void res.status(400).json({ error: "visitorId and jobId required" });
    await scheduler.decline(jobId, visitorKey(v));
    res.json({ ok: true });
  });

  /** "Call my phone": Kobe rings a judge's phone (Twilio only). */
  app.post("/api/call-me", async (req, res) => {
    if (!twilioEnabled()) return void res.status(503).json({ error: "Phone calls are not switched on for this demo yet. Use the browser call." });
    const number = String((req.body as { number?: unknown }).number ?? "").replace(/[\s().-]/g, "");
    const problem = phoneProblem(number);
    if (problem) return void res.status(400).json({ error: problem });
    if (!callMeIpLimit(clientIp(req))) return void res.status(429).json({ error: "You have asked for several calls already; try again in an hour." });
    const v = visitorFrom(req);
    const key = v ? visitorKey(v) : `phone:${number}`;
    const memory = await store.getMemory(key);
    const tz = validTz(String((req.body as { tz?: unknown }).tz ?? "")) ?? memory?.tz ?? tzForPhone(number);
    const lang: Lang = memory?.lang ?? "en";
    try {
      const sid = await placeTwilioCall({
        to: number,
        // Kobe is placing this call, so the greeting says plainly that a computer gives him his voice.
        greeting: greetingFor(memory, { returning: Boolean(memory && memory.calls > 0), lang, outbound: true }),
        lang,
        params: { key, route: `phone:${number}`, tz },
      });
      res.json({ ok: true, sid });
    } catch (err) {
      console.error("[call-me]", (err as Error).message);
      res.status(502).json({ error: "Twilio could not place the call. Try the browser call instead." });
    }
  });

  /** Browser calling: a short-lived Voice SDK token for this visitor. */
  app.post("/api/token", (req, res) => {
    if (!browserCallingEnabled()) return void res.status(503).json({ error: "Browser calling is not configured" });
    const v = visitorFrom(req);
    if (!v) return void res.status(400).json({ error: "visitorId required" });
    if (!tokenLimit(clientIp(req))) return void res.status(429).json({ error: "Too many requests" });
    const { AccessToken } = twilio.jwt;
    const identity = `${IDENTITY_PREFIX}${v}`;
    const token = new AccessToken(config.twilio.accountSid, config.twilio.apiKeySid, config.twilio.apiKeySecret, { identity, ttl: 3600 });
    token.addGrant(new AccessToken.VoiceGrant({ outgoingApplicationSid: config.twilio.twimlAppSid, incomingAllow: true }));
    res.json({ token: token.toJwt(), identity });
  });

  // ------------------------------------------------------------------ Twilio webhooks

  const twilioOnly = (req: Request, res: Response, next: NextFunction) => {
    if (!twilioEnabled()) return void res.status(404).end();
    if (!config.twilio.validateSignatures) return next();
    const url = `${config.publicUrl}${req.originalUrl}`;
    if (validTwilioSignature(req.header("x-twilio-signature"), [url], (req.body ?? {}) as Record<string, string>)) return next();
    console.warn(`[twilio] bad signature on ${req.originalUrl}`);
    res.status(403).end();
  };

  /** Voice URL for the phone number and for the browser TwiML App. */
  app.post("/twiml/inbound", twilioOnly, async (req, res) => {
    const b = req.body as Record<string, string>;
    const from = String(b.From ?? "");
    let key: string;
    let route: string | null;
    let tz: string;
    if (from.startsWith(`client:${IDENTITY_PREFIX}`)) {
      const v = from.slice(`client:${IDENTITY_PREFIX}`.length);
      if (!VISITOR.test(v)) return void res.type("text/xml").send(sayTwiml("Sorry, this call could not be connected."));
      key = visitorKey(v);
      route = `client:${IDENTITY_PREFIX}${v}`;
      tz = validTz(b.tz) ?? DEFAULT_TZ;
    } else if (/^\+[1-9]\d{7,14}$/.test(from)) {
      key = `phone:${from}`;
      route = phoneProblem(from) ? null : `phone:${from}`;
      tz = tzForPhone(from);
    } else {
      key = `anon:${String(b.CallSid ?? randomUUID()).slice(0, 40)}`;
      route = null;
      tz = DEFAULT_TZ;
    }
    const memory = await store.getMemory(key);
    const lang: Lang = memory?.lang ?? "en";
    const greeting = greetingFor(memory, { returning: Boolean(memory && memory.calls > 0), lang });
    res.type("text/xml").send(relayTwiml({ greeting, lang, params: { key, route: route ?? "", tz } }));
  });

  /** Outbound calls (call-me and callbacks) report how they ended. */
  app.post("/twiml/status", twilioOnly, async (req, res) => {
    const b = req.body as Record<string, string>;
    const job = String(req.query.job ?? "");
    const status = String(b.CallStatus ?? "");
    if (job && ["completed", "no-answer", "busy", "failed", "canceled"].includes(status)) await scheduler.callEnded(job, status);
    res.status(204).end();
  });

  /** ConversationRelay finished (Kobe sent "end"): hang up. */
  app.post("/twiml/relay-ended", twilioOnly, (_req, res) => void res.type("text/xml").send(hangupTwiml()));

  /** Fallback URL for the number and TwiML App, if the main webhook fails. */
  app.post("/twiml/fallback", (_req, res) => {
    res.type("text/xml").send(sayTwiml("Babu Kobe is fast asleep under his baobab right now. Please call him again a little later. Kwaheri!"));
  });

  // Every other path: the in-character 404 page.
  app.use((_req, res) => {
    res.status(404).sendFile(path.join(publicDir, "404.html"), (err) => {
      if (err) res.status(404).type("text/plain").send("Not found");
    });
  });

  // ------------------------------------------------------------------ sockets

  const server = createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  let simSessions = 0;

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://local");
    const reject = (code: number, why: string) => {
      socket.write(`HTTP/1.1 ${code} ${why}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (url.pathname === "/relay") {
      if (!twilioEnabled()) return reject(404, "Not Found");
      if (config.twilio.validateSignatures) {
        const wss = config.publicUrl.replace(/^http/, "ws");
        const sig = req.headers["x-twilio-signature"];
        if (!validTwilioSignature(Array.isArray(sig) ? sig[0] : sig, [`${wss}${req.url}`, `${config.publicUrl}${req.url}`], {})) {
          console.warn("[relay] rejected socket: bad or missing X-Twilio-Signature (TWILIO_VALIDATE_SIGNATURES=0 turns the check off for debugging)");
          return reject(403, "Forbidden");
        }
      }
      return wss.handleUpgrade(req, socket, head, (ws) => attachRelay(ws));
    }
    if (url.pathname === "/sim") {
      if (simSessions >= config.limits.maxSimSessions) return reject(503, "Busy");
      const ip = upgradeClientIp(req, proxyHops);
      if (!simIpLimit(ip)) return reject(429, "Too Many Requests");
      return wss.handleUpgrade(req, socket, head, (ws) => attachSim(ws, ip));
    }
    reject(404, "Not Found");
  });

  const transportFor = (ws: WebSocket): Transport => ({
    send: (msg: OutboundMessage) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
    close: () => ws.close(),
  });

  const newSession = (ws: WebSocket, brain: Llm | null = llm) => {
    const session = new KobeSession({
      store,
      bus,
      scheduler,
      llm: brain,
      offline,
      transport: transportFor(ws),
      clock,
      wordDelayMs: deps.wordDelayMs,
      firstWordTimeoutMs: deps.firstWordTimeoutMs,
      ...deps.timing,
      allowClaude: () => budget.take(),
    });
    sessions.add(session);
    return session;
  };

  /** Twilio ConversationRelay. Parameters come from our own TwiML, never from the caller. */
  function attachRelay(ws: WebSocket) {
    const session = newSession(ws);
    let started = false;
    const limit = setTimeout(() => {
      transportFor(ws).send({ type: "end", handoffData: JSON.stringify({ reason: "time limit" }) });
      ws.close();
    }, (config.limits.maxCallSeconds + 30) * 1000);
    ws.on("message", async (data) => {
      const msg = parseInbound(data.toString());
      if (!msg) return;
      if (!started) {
        if (msg.type !== "setup") return;
        started = true;
        const p = msg.customParameters;
        const key = p.key || `anon:${msg.callSid}`;
        const answering = p.callbackId ? await scheduler.answer(p.callbackId, key) : null;
        const setup: CallSetup = {
          callId: msg.callSid || `call_${randomUUID().slice(0, 8)}`,
          channel: msg.from.startsWith("client:") || p.route?.startsWith("client:") ? "browser" : "phone",
          direction: msg.direction.startsWith("outbound") ? "outbound" : "inbound",
          memoryKey: key,
          tz: validTz(p.tz),
          callbackRoute: p.route || null,
          answeringCallback: answering,
          greeting: p.greeting,
          sendGreeting: false,
        };
        void session.begin(setup);
        return;
      }
      session.handle(msg);
    });
    const done = () => {
      clearTimeout(limit);
      session.close();
      sessions.delete(session);
    };
    ws.on("close", done);
    ws.on("error", done);
  }

  /**
   * Simulator: the demo page, the CLI and the tests speak the same protocol as
   * Twilio. The first message is a setup naming the visitor; the server
   * decides everything else.
   */
  function attachSim(ws: WebSocket, ip: string) {
    simSessions++;
    const transport = transportFor(ws);
    // The simulator is open to anyone, and every Claude turn costs money. Past
    // these limits a call still works, on the offline brain.
    const open = (simOpenByIp.get(ip) ?? 0) + 1;
    simOpenByIp.set(ip, open);
    const claudeOk = llm !== null && open <= config.limits.simClaudeConcurrentPerIp && simClaudeIpLimit(ip);
    if (llm && !claudeOk) console.warn(`[sim] ${open} open calls or too many this hour from one address: this call uses the offline brain`);
    const session = newSession(ws, claudeOk ? llm : null);
    let started = false;
    const limit = setTimeout(() => ws.close(4000, "time limit"), config.limits.maxCallSeconds * 1000);
    const fail = (why: string) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "error", description: why }));
      ws.close(4001, why.slice(0, 100));
    };
    ws.on("message", async (data) => {
      const msg = parseInbound(data.toString());
      if (!msg) return;
      if (!started) {
        if (msg.type !== "setup") return fail("send setup first");
        started = true;
        const p = msg.customParameters;
        if (!VISITOR.test(p.visitor ?? "")) return fail("setup needs a visitor id");
        const key = visitorKey(p.visitor!);
        let answering = null;
        if (p.callbackId) {
          answering = await scheduler.answer(p.callbackId, key);
          if (!answering) return fail("that callback is no longer ringing");
        }
        void session.begin({
          callId: `sim_${randomUUID().slice(0, 8)}`,
          channel: "sim",
          direction: answering ? "outbound" : "inbound",
          memoryKey: key,
          tz: validTz(p.tz),
          callbackRoute: `sim:${p.visitor}`,
          answeringCallback: answering,
          sendGreeting: true,
        });
        return;
      }
      session.handle(msg);
    });
    const done = () => {
      clearTimeout(limit);
      simSessions = Math.max(0, simSessions - 1);
      const left = (simOpenByIp.get(ip) ?? 1) - 1;
      if (left > 0) simOpenByIp.set(ip, left);
      else simOpenByIp.delete(ip);
      session.close();
      sessions.delete(session);
    };
    ws.once("close", done);
    ws.on("error", () => transport.close());
  }

  return {
    server,
    bus,
    scheduler,
    sessions,
    close: async () => {
      scheduler.stop();
      bus.closeAll();
      for (const c of wss.clients) c.terminate();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
