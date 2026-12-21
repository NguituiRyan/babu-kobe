// Runtime configuration, read once from the environment. See .env.example.
//
// LLM settings use LLM_* names on purpose: Claude Code and other tools export
// CLAUDE_* variables (CLAUDE_EFFORT=xhigh, for one), and `node --env-file`
// never overrides a variable that is already set.

const env = (k: string, d = "") => (process.env[k] ?? d).trim();
const num = (k: string, d: number) => {
  const v = Number(env(k));
  return Number.isFinite(v) && env(k) !== "" ? v : d;
};

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];
const effortFrom = (v: string): Effort => ((EFFORTS as readonly string[]).includes(v) ? (v as Effort) : "low");

const hasAnthropicCreds = () => Boolean(env("ANTHROPIC_API_KEY") || env("ANTHROPIC_AUTH_TOKEN") || env("ANTHROPIC_PROFILE"));

export const config = {
  port: num("PORT", 8080),
  /** Public https origin that Twilio can reach, e.g. https://kobe.example.com */
  publicUrl: env("PUBLIC_URL").replace(/\/$/, ""),

  llm: {
    /** "claude" = Anthropic API (with the offline brain as a per-turn fallback); "offline" = rule-based only. */
    mode: (env("LLM_MODE") === "offline" || env("LLM_MODE") === "scripted" || !hasAnthropicCreds() ? "offline" : "claude") as "claude" | "offline",
    model: env("LLM_MODEL", "claude-opus-5-5"),
    effort: effortFrom(env("LLM_EFFORT", "low")),
    fast: env("LLM_FAST") === "1",
    /** Give up on a Claude turn (and let the offline brain answer) if nothing audible arrives by then. */
    firstWordTimeoutMs: num("LLM_FIRST_WORD_TIMEOUT_MS", 9000),
  },

  storage: {
    databaseUrl: env("DATABASE_URL"),
    dataFile: env("DATA_FILE", "data/kobe.json"),
  },

  twilio: {
    accountSid: env("TWILIO_ACCOUNT_SID"),
    authToken: env("TWILIO_AUTH_TOKEN"),
    apiKeySid: env("TWILIO_API_KEY_SID"),
    apiKeySecret: env("TWILIO_API_KEY_SECRET"),
    twimlAppSid: env("TWILIO_TWIML_APP_SID"),
    phoneNumber: env("TWILIO_PHONE_NUMBER"),
    validateSignatures: env("TWILIO_VALIDATE_SIGNATURES", "1") !== "0",
  },

  voice: {
    // ElevenLabs voice ids. The default is "Bill", an older, warm premade voice;
    // the -v4 suffix selects the ElevenLabs model that speaks Kiswahili.
    // If a voice is rejected on a live call, try Twilio's documented default UgBBYS2sOqTuMpoF3BR0.
    en: {
      code: env("LANG_EN", "en-US"),
      voice: env("VOICE_EN", "pqHfZKP75CvOlQylNhV4"),
      transcriptionProvider: env("STT_PROVIDER_EN", env("STT_PROVIDER", "Deepgram")),
      speechModel: env("SPEECH_MODEL_EN", "nova-3-general"),
    },
    sw: {
      code: env("LANG_SW", "sw-KE"),
      voice: env("VOICE_SW", "pqHfZKP75CvOlQylNhV4-v4"),
      transcriptionProvider: env("STT_PROVIDER_SW", env("STT_PROVIDER", "Deepgram")),
      speechModel: env("SPEECH_MODEL_SW", "nova-3-general"),
    },
    ttsProvider: env("TTS_PROVIDER", "ElevenLabs"),
  },

  limits: {
    callMePrefixes: env("CALL_ME_ALLOWED_PREFIXES", "+1,+44,+254")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    callMePerHour: num("CALL_ME_MAX_PER_HOUR", 20),
    callMePerIpPerHour: num("CALL_ME_MAX_PER_IP_PER_HOUR", 3),
    maxCallSeconds: num("MAX_CALL_SECONDS", 900),
    maxSimSessions: num("MAX_SIM_SESSIONS", 16),
    maxPendingCallbacks: num("CALLBACK_MAX_PENDING", 200),
  },
};

export const twilioEnabled = () => Boolean(config.twilio.accountSid && config.twilio.authToken && config.publicUrl);
export const browserCallingEnabled = () =>
  twilioEnabled() && Boolean(config.twilio.apiKeySid && config.twilio.apiKeySecret && config.twilio.twimlAppSid);
export const phoneNumberShown = () => (twilioEnabled() ? config.twilio.phoneNumber : "");
