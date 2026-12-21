// Twilio ConversationRelay WebSocket messages.
// https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
// The simulator (/sim) speaks exactly the same messages, so one code path
// serves real calls, the demo page and the tests.

import { z } from "zod";

const Setup = z.object({
  type: z.literal("setup"),
  sessionId: z.string().default(""),
  callSid: z.string().default(""),
  from: z.string().default(""),
  to: z.string().default(""),
  direction: z.string().default("inbound"),
  customParameters: z.record(z.string(), z.string()).default({}),
});
const Prompt = z.object({ type: z.literal("prompt"), voicePrompt: z.string().default(""), lang: z.string().optional(), last: z.boolean().optional() });
const Interrupt = z.object({ type: z.literal("interrupt"), utteranceUntilInterrupt: z.string().optional(), durationUntilInterruptMs: z.number().optional() });
const Dtmf = z.object({ type: z.literal("dtmf"), digit: z.string() });
const Err = z.object({ type: z.literal("error"), description: z.string().default("") });
const Info = z.object({ type: z.literal("info") }).loose();

export const Inbound = z.discriminatedUnion("type", [Setup, Prompt, Interrupt, Dtmf, Err, Info]);
export type InboundMessage = z.infer<typeof Inbound>;
export type SetupMessage = z.infer<typeof Setup>;

export type OutboundMessage =
  | { type: "text"; token: string; last: boolean; lang?: string; interruptible?: boolean; preemptible?: boolean }
  | { type: "language"; ttsLanguage: string; transcriptionLanguage: string }
  | { type: "sendDigits"; digits: string }
  | { type: "end"; handoffData?: string };

export function parseInbound(raw: string): InboundMessage | null {
  try {
    const r = Inbound.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}
