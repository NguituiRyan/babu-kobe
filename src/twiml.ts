// TwiML that connects a call to Babu Kobe over ConversationRelay.
// https://www.twilio.com/docs/voice/twiml/connect/conversationrelay

import { config } from "./config.ts";
import type { Lang } from "./store/types.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const attrs = (o: Record<string, string | undefined>) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}="${esc(v!)}"`)
    .join(" ");

/** Words the speech recogniser should expect on Kobe's line. */
export const SPEECH_HINTS = [
  "Babu Kobe", "Kobe", "Paukwa", "Pakawa", "Kitendawili", "Tega", "nakupa mji", "nipe mji", "hadithi", "Kiswahili",
  "Sungura", "Fisi", "Ndovu", "Kanga", "Pimbi", "Samaki", "Kisumu", "Mombasa", "Nairobi", "Nakuru", "Eldoret", "Nyeri", "Lamu", "Malindi",
];

export const wsRelayUrl = () => `${config.publicUrl.replace(/^http/, "ws")}/relay`;

export interface RelayTwiml {
  greeting: string;
  lang: Lang;
  /** Passed back to /relay in the setup message. Only server-derived values go here. */
  params: Record<string, string>;
}

export function relayTwiml(o: RelayTwiml): string {
  const v = config.voice;
  const lang = v[o.lang];
  const relay = attrs({
    url: wsRelayUrl(),
    welcomeGreeting: o.greeting,
    welcomeGreetingInterruptible: "any",
    language: lang.code,
    ttsProvider: v.ttsProvider,
    voice: lang.voice,
    transcriptionProvider: lang.transcriptionProvider,
    speechModel: lang.speechModel,
    interruptible: "any",
    dtmfDetection: "true",
    hints: SPEECH_HINTS.join(","),
    // speaker-events tell the server when Kobe's audio stops, for the silence nudge and the goodbye.
    events: config.call.relayEvents || undefined,
  });
  const languages = (["en", "sw"] as const)
    .map((l) =>
      `<Language ${attrs({
        code: v[l].code,
        ttsProvider: v.ttsProvider,
        voice: v[l].voice,
        transcriptionProvider: v[l].transcriptionProvider,
        speechModel: v[l].speechModel,
      })}/>`,
    )
    .join("");
  const params = Object.entries({ ...o.params, greeting: o.greeting, lang: o.lang })
    .map(([name, value]) => `<Parameter ${attrs({ name, value })}/>`)
    .join("");
  const action = attrs({ action: `${config.publicUrl}/twiml/relay-ended` });
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect ${action}><ConversationRelay ${relay}>${languages}${params}</ConversationRelay></Connect></Response>`;
}

export function sayTwiml(text: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${esc(text)}</Say><Hangup/></Response>`;
}

export const hangupTwiml = () => `<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`;
