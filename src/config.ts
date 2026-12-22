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
    /** Give up on a Claude request (and let the offline brain answer) if the stream shows no sign of life by then. */
    firstWordTimeoutMs: num("LLM_FIRST_WORD_TIMEOUT_MS", 3000),
    /** Once the stream is going, give up if it then goes quiet this long. */
    stallTimeoutMs: num("LLM_STALL_TIMEOUT_MS", 8000),
    /** Say a short "Hmm..." if nothing has been heard on this turn after this long (0 = never). */
    fillerAfterMs: num("FILLER_AFTER_MS", 650),
    /** Log one latency line per Claude turn (first sound, Claude's first word, each round's timing and cache use). */
    logLatency: env("LOG_LATENCY", "0") === "1",
    /** At most this many Claude turns per UTC day across all calls; after that the offline brain answers. */
    dailyTurnCap: num("LLM_DAILY_TURN_CAP", 3000),
  },

  call: {
    /** Caller silent this long after Kobe stops talking: an in-character nudge (0 = never). */
    idleNudgeMs: num("IDLE_NUDGE_SECONDS", 20) * 1000,
    /** Still silent this long after the nudge: a warm goodbye and hang up. */
    idleGoodbyeMs: num("IDLE_GOODBYE_SECONDS", 25) * 1000,
    /** Rough speaking pace of the TTS voice, to guess when Kobe's words finish playing. */
    speechMsPerChar: num("SPEECH_MS_PER_CHAR", 70),
    /** ConversationRelay `events` attribute; speaker-events tells us when Kobe's audio stops. Empty = off. */
    relayEvents: env("RELAY_EVENTS", "speaker-events"),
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
    /** Simulator calls from one IP that may use Claude at once; more get the offline brain. */
    simClaudeConcurrentPerIp: num("SIM_CLAUDE_CONCURRENT_PER_IP", 3),
    /** Simulator calls per IP per hour that may use Claude; more get the offline brain. */
    simClaudePerIpPerHour: num("SIM_CLAUDE_PER_IP_PER_HOUR", 20),
    /** Simulator calls per IP per hour at all (a hard limit). */
    simPerIpPerHour: num("SIM_MAX_PER_IP_PER_HOUR", 60),
    maxPendingCallbacks: num("CALLBACK_MAX_PENDING", 200),
    /** A caller not heard from for this many days is forgotten (memory and callbacks). Checked at start-up and daily. */
    memoryRetentionDays: Math.max(1, num("MEMORY_RETENTION_DAYS", 60)),
    /**
     * Reverse proxies in front of the app that each add one X-Forwarded-For entry
     * (Azure App Service and Render: 1; with Cloudflare in front as well: 2; none: 0).
     * Per-IP limits trust only that many entries from the right; the rest can be forged.
     */
    trustProxyHops: Math.max(0, Math.floor(num("TRUST_PROXY_HOPS", 1))),
  },
};

export const twilioEnabled = () => Boolean(config.twilio.accountSid && config.twilio.authToken && config.publicUrl);
export const browserCallingEnabled = () =>
  twilioEnabled() && Boolean(config.twilio.apiKeySid && config.twilio.apiKeySecret && config.twilio.twimlAppSid);
export const phoneNumberShown = () => (twilioEnabled() ? config.twilio.phoneNumber : "");
