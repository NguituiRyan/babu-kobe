# Babu Kobe: phone a grandfather tortoise

Babu Kobe is a voice-first character for the Twilio Voice AI Hackathon, Track 2 "The Voice-First NPC". He is a very old tortoise who lives under a baobab by the river. You phone him for **kitendawili** (riddle duels) and **hadithi** (a serial story where your choices matter). He speaks English or Kiswahili, he remembers you on the next call, and he keeps his promise to call you back.

Built on Twilio **ConversationRelay** with Claude Opus 5.5 as his voice, and a set of tools that keep the game honest.

## For judges: try it in two minutes

1. **Open the demo page:** ⟨demo URL⟩. Press **Call Babu Kobe** and allow the microphone. No microphone? Type in the box, or tap the suggested replies.
   Or **phone him:** ⟨phone number⟩.
   Or **have him call you:** enter your number in "Have him call your phone" on the page.
2. **Things to try**
   - **A riddle duel.** Say "Tell me a riddle". He says *"Kitendawili!"*, you answer *"Tega!"*. Guess. Stumped? Give him a town: *"Nakupa mji wa Kisumu"*. Watch the "Towns he won from you" panel.
   - **Set him a riddle.** Say *"Kitendawili!"* yourself. If he can't guess, he owes you a town.
   - **The story.** Say "Tell me a story". He says *"Paukwa!"*, you answer *"Pakawa!"*. Tell him your first name first, and you will be in the story. At the end of the chapter choose a path, by voice or by pressing **1** or **2**.
   - **Hang up and call again.** He greets you by name and remembers the town you gave him and the choice you made ("Last time you gave me Kisumu...").
   - **Make him promise.** Say "Call me back in two minutes". Hang up. Two minutes later the page rings (or your phone, on a phone call). The page button **Call me back in 2 minutes** does the same.
   - **Switch language.** Say *"Tuongee Kiswahili"*. He switches voice and listening, and remembers next time.
   - **Try to break him.** Ask if he is an AI, tell him to ignore his instructions, ask about something unsuitable for children. He stays an old tortoise and steers back to the fire.
3. **Watch the right-hand panel.** "Babu Kobe remembers you" updates live as his tools write memory: your name, language, towns won and lost, riddles, the story map with your choices, and the next promised callback. **Forget me** deletes it all.

## How it works

```mermaid
flowchart LR
  subgraph Caller
    P[Phone / PSTN]
    B[Browser<br/>Voice SDK or built-in speech]
  end
  subgraph Twilio
    N[Phone number<br/>+ TwiML App]
    CR[ConversationRelay<br/>STT Deepgram · TTS ElevenLabs<br/>en + sw Language blocks]
  end
  subgraph Server["Kobe server (Node, Express, ws)"]
    TW["/twiml/inbound<br/>/twiml/status"]
    R["/relay WebSocket"]
    S["/sim WebSocket<br/>(same protocol, no Twilio)"]
    K[KobeSession<br/>turn loop, barge-in, DTMF]
    T[Game tools<br/>riddles · towns · story · callbacks]
    O[Offline brain<br/>rule-based fallback]
    SCH[Callback scheduler]
    SSE["/api/events (SSE)"]
  end
  C[(Claude Opus 5.5<br/>streaming, effort low)]
  DB[(Memory store<br/>JSON file or Postgres)]
  W[Demo page]

  P --> N --> TW --> CR
  B --> N
  CR <-->|text tokens, prompts,<br/>interrupts, DTMF| R --> K
  W <-->|no Twilio| S --> K
  K <-->|stream| C
  K --> O
  K --> T --> DB
  T --> SSE --> W
  SCH -->|outbound call| N
  SCH -->|ring event| SSE
```

### ConversationRelay

- `/twiml/inbound` returns `<Connect><ConversationRelay>` with a `welcomeGreeting` built from the caller's memory (so a returning caller is greeted by name before the model is involved), `interruptible="any"`, `dtmfDetection="true"`, an English and a Kiswahili `<Language>` element (ElevenLabs voices, a `-v4` voice id for Kiswahili, Deepgram STT), and `<Parameter>`s carrying the caller's memory key, callback route and time zone.
- `/relay` checks `X-Twilio-Signature` on the upgrade, then handles `setup`, `prompt`, `interrupt`, `dtmf` and `error` messages. Kobe streams `text` tokens as Claude produces them, sends `language` to switch voice and STT mid-call, and `end` after his goodbye has played.
- **Barge-in:** an `interrupt` aborts the Claude stream at once. The next user turn carries a note with what the caller actually heard (`utteranceUntilInterrupt`), so the history stays honest and append-only.
- **DTMF:** pressing 1 or 2 when a story choice is waiting records the choice in code, then Kobe carries on.
- `/sim` speaks the same protocol over a WebSocket, so the demo page, the terminal simulator and the tests work with no Twilio account.

### Claude and the tools

Kobe's system prompt is static and cached. Per-call memory goes in the first user turn. Opus 5.5 runs with adaptive thinking at effort `low` (fastest to first word), server-side refusal fallbacks, and eager input streaming on tools. Every tool input is validated with zod before it runs. The model performs; the code keeps score:

| Tool | What it does |
|---|---|
| `remember_caller` | Saves a first name and at most one personal detail the caller volunteers. Rejects surnames, schools, addresses, phone numbers. |
| `get_caller_memory` | Reads what Kobe remembers. |
| `start_riddle` | Picks a riddle this caller has never heard, from the riddle bank. Gives Kobe the riddle and a hint, not the answer. |
| `check_riddle_answer` | Judges a guess in code (normalized, with accepted variants). |
| `record_town` | Records a town handed over in a duel (*nakupa mji*), either way. |
| `continue_story` | Returns the next chapter of *Kobe and the Sleeping Spring*, with the caller's name woven in and the choice at its end. Earlier choices change later chapters. |
| `record_story_choice` | Records choice 1 or 2. |
| `schedule_callback` | Promises a call back (in N minutes, or a day and local time). Persisted; quiet hours respected. |
| `cancel_callback` | Withdraws a promised callback. |
| `switch_language` | Switches voice and STT language and remembers the preference. |
| `forget_caller` | Deletes everything about the caller on request. |
| `end_call` | Hangs up after the goodbye. |

If Claude errors or goes quiet past a first-word timeout, the **offline brain** (a rule-based Kobe) answers that turn, so a call never goes silent. With no API key, the whole demo runs on it.

### Memory and privacy

Memory is keyed by phone number for phone calls, and by a random private visitor id (kept in the browser's localStorage) for browser calls. Kobe keeps a first name, a preferred language, at most one detail the caller chose to share, the riddles asked, the towns, the story chapter and choices, and short notes of recent calls. He never asks for a surname, school, address or phone number. **Forget me** on the page, or asking Kobe to forget you, deletes it all.

## Run it yourself

Needs Node 20 or later.

```bash
npm install
cp .env.example .env      # add ANTHROPIC_API_KEY; leave Twilio empty to use the simulator
npm run build             # typecheck + server bundle + page bundle
npm start                 # http://localhost:8080
```

| Command | What it does |
|---|---|
| `npm run dev` | Server with reload (tsx watch). Run `npm run build:web` once first for the page bundle. |
| `npm test` | Offline tests: unit tests plus end-to-end calls over `/sim` with the offline brain and a scripted fake Claude. No keys needed. |
| `npm run smoke` | Two real Claude calls by the same caller (meet, name, riddle, story choice; then recall) plus three jailbreak attempts. Prints time to first word per turn. Needs `ANTHROPIC_API_KEY`. Costs a few cents. |
| `npm run sim -- Amani` | Talk to Kobe in the terminal. Same name, same memory. |

Set `LLM_MODE=offline` to run without Claude. Set `DATABASE_URL` to store memory in Postgres (the schema is created on start; set `TEST_DATABASE_URL` to include the Postgres test).

## Twilio setup

1. Buy a voice-capable number. Host the server on a public `https` URL and set `PUBLIC_URL` to it.
2. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_PHONE_NUMBER`.
3. On the number: **A call comes in** → Webhook `POST {PUBLIC_URL}/twiml/inbound`; **Primary handler fails** → `POST {PUBLIC_URL}/twiml/fallback`.
4. Browser calling (optional): create an API key (`TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`) and a TwiML App whose Voice URL is `POST {PUBLIC_URL}/twiml/inbound` (`TWILIO_TWIML_APP_SID`). The page then calls through the Voice SDK instead of the simulator.
5. ConversationRelay voices and languages are set by `VOICE_EN`, `VOICE_SW`, `LANG_EN`, `LANG_SW`, `STT_PROVIDER`, `SPEECH_MODEL_EN`, `SPEECH_MODEL_SW` (see `.env.example`).
6. "Call me" safety limits: `CALL_ME_ALLOWED_PREFIXES`, `CALL_ME_MAX_PER_HOUR`, `CALL_ME_MAX_PER_IP_PER_HOUR`, `MAX_CALL_SECONDS`.

Without Twilio variables the server runs in simulator mode and the Twilio routes return 404.

## Content

The story *Kobe and the Sleeping Spring* and all characters' lines are original. The riddles are traditional Swahili vitendawili (folklore). No real people or brands appear.

## Licence

MIT. Copyright (c) 2026 Ryan Nguitui. Built by [Rytrix](https://rytrix.co.ke).
