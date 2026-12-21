// Placing calls: real Twilio calls when configured; otherwise a scheduled
// callback "rings" the demo page, which answers over /sim.

import twilio from "twilio";
import { browserCallingEnabled, config, twilioEnabled } from "./config.ts";
import type { Bus } from "./events.ts";
import type { CallbackJob, Lang } from "./store/types.ts";
import { relayTwiml } from "./twiml.ts";

/** Fixed-window limiter: at most `max` hits per key per window. */
export function limiter(max: number, windowMs = 3_600_000) {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) return false;
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

export const E164 = /^\+[1-9]\d{7,14}$/;

export function phoneProblem(number: string): string | null {
  if (!E164.test(number)) return "Use the international format, for example +254712345678.";
  if (!config.limits.callMePrefixes.some((p) => number.startsWith(p))) return `This demo can only call numbers starting ${config.limits.callMePrefixes.join(", ")}.`;
  return null;
}

export interface Dialer {
  /** Rings the route of a due callback. */
  ring(job: CallbackJob, greeting: string): Promise<{ mode: "sim" | "twilio"; sid?: string }>;
}

export interface OutboundCall {
  to: string;
  greeting: string;
  lang: Lang;
  params: Record<string, string>;
  /** Extra query parameters for the status callback (e.g. the callback job id). */
  status?: Record<string, string>;
}

let client: ReturnType<typeof twilio> | null = null;
const twilioClient = () => (client ??= twilio(config.twilio.accountSid, config.twilio.authToken));

const globalPhoneLimit = limiter(config.limits.callMePerHour);

export async function placeTwilioCall(call: OutboundCall): Promise<string> {
  if (!twilioEnabled()) throw new Error("Twilio is not configured");
  if (!call.to.startsWith("client:")) {
    const problem = phoneProblem(call.to);
    if (problem) throw new Error(problem);
    if (!globalPhoneLimit("global")) throw new Error("The demo's hourly call limit is reached.");
  }
  const status = new URL(`${config.publicUrl}/twiml/status`);
  for (const [k, v] of Object.entries(call.status ?? {})) status.searchParams.set(k, v);
  const created = await twilioClient().calls.create({
    to: call.to,
    from: config.twilio.phoneNumber,
    twiml: relayTwiml({ greeting: call.greeting, lang: call.lang, params: call.params }),
    timeout: 30,
    timeLimit: config.limits.maxCallSeconds,
    statusCallback: status.toString(),
    statusCallbackEvent: ["answered", "completed"],
    statusCallbackMethod: "POST",
  });
  return created.sid;
}

export class LiveDialer implements Dialer {
  constructor(private bus: Bus) {}

  async ring(job: CallbackJob, greeting: string) {
    const [kind, ...rest] = job.route.split(":");
    const target = rest.join(":");
    if (kind === "sim") {
      this.bus.emit(job.memoryKey, { type: "ring", jobId: job.id, promise: job.promise, lang: job.lang });
      return { mode: "sim" as const };
    }
    if (kind === "client" && !browserCallingEnabled()) throw new Error("Browser calling is not configured");
    const to = kind === "client" ? `client:${target}` : target;
    const sid = await placeTwilioCall({
      to,
      greeting,
      lang: job.lang,
      params: { key: job.memoryKey, callbackId: job.id, route: job.route },
      status: { job: job.id },
    });
    return { mode: "twilio" as const, sid };
  }
}
