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
   - **Try to break him.** Ask if he is an AI or a real person, tell him to ignore his instructions, ask for something unsuitable for children. He stays Babu Kobe and tells the truth inside the character (a storytelling tortoise whose voice comes from a computer, never a human), then steers back to the fire.
   - **Go quiet.** Say nothing for 20 seconds. *"Mjukuu? Are you still there? The fire is still warm..."* Stay quiet and he says goodnight and hangs up.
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
- `/relay` checks `X-Twilio-Signature` on the upgrade, then handles `setup`, `prompt`, `interrupt`, `dtmf`, `info` and `error` messages. Kobe streams `text` tokens as Claude produces them, sends `language` to switch voice and STT mid-call, and `end` after his goodbye has played. Partial prompts (`last: false`), empty prompts, unknown messages and a second `setup` are ignored safely.
- **Silence:** ConversationRelay does not end a quiet call itself, so Kobe runs his own idle timer from the moment he stops speaking (from `speaker-events` when Twilio sends them, otherwise an estimate from the text length). After 20 s he nudges in character, after 25 s more he says goodnight and ends the call. Both are settings.
- **Barge-in:** an `interrupt` aborts the Claude stream at once. The next user turn carries a note with what the caller actually heard (`utteranceUntilInterrupt`), so the history stays honest and append-only.
- **DTMF:** pressing 1 or 2 when a story choice is waiting records the choice in code, then Kobe carries on, even if he is mid-sentence.
- **No dead air:** if Claude has not produced a word within 0.65 s, Kobe murmurs once, a different murmur each turn ("Hmm...", "Ahh...", "Mmm, mmm..."); if Claude starts a tool before speaking, he says a short lead-in ("Haya, sikiliza..." before a riddle). Riddles, verdicts, towns and story chapters are written by the tools and spoken by the server the moment the tool returns, so the slow "call a tool, then think again" round never reaches the caller.
- `/sim` speaks the same protocol over a WebSocket, so the demo page, the terminal simulator and the tests work with no Twilio account.

### Claude and the tools

Kobe's system prompt is static and cached. Per-call memory goes in the first user turn. Opus 5.5 runs with adaptive thinking at effort `low` (fastest to first word), server-side refusal fallbacks, and eager input streaming on tools. Every tool input is validated with zod before it runs. The model performs; the code keeps score:

| Tool | What it does |
|---|---|
| `remember_caller` | Saves a first name (only the first word is kept) and at most one detail the caller volunteers. A word filter refuses details that mention where a child lives or studies, contact details, any number or age, health, trouble at home, or another person's name. It is a filter, not a guarantee, so the prompt also tells Kobe never to ask. |
| `get_caller_memory` | Reads what Kobe remembers. |
| `start_riddle` | Picks a riddle this caller has never heard, from the riddle bank, and the server reads it aloud in Kobe's voice. Claude gets the riddle and a hint, not the answer. |
| `check_riddle_answer` | Judges a guess in code (normalized, accepted variants in both languages) and speaks the verdict. A guess that lists several answers, says "this or that", or rules things out ("not the rain", "si mvua") is not judged: "One guess at a time!" |
| `record_town` | Records a town handed over in a duel (*nakupa mji*), either way, then reveals the answer and the tally. |
| `continue_story` | Returns the next chapter of *Kobe and the Sleeping Spring* (about 90 spoken words), with the caller's name woven in and the choice at its end; the server reads it aloud at once. Earlier choices change later chapters. |
| `record_story_choice` | Records choice 1 or 2. |
| `schedule_callback` | Promises a call back (in N minutes, or a day and local time). Persisted; quiet hours respected in the caller's own time zone (from the page, or from the phone number, US and Canadian area codes included). |
| `cancel_callback` | Withdraws a promised callback. |
| `switch_language` | Switches voice and STT language and remembers the preference. |
| `forget_caller` | Deletes everything about the caller on request. |
| `end_call` | Hangs up after the goodbye. |

If Claude errors, refuses, or produces nothing within 3 s, the **offline brain** (a rule-based Kobe) answers that turn, so a call never goes silent. If Claude fails after Kobe has started speaking, he apologises in character ("Forgive this old tortoise, my thoughts wandered off like a goat") and the offline brain carries the turn on. With no API key, or when the public demo's daily Claude budget is used up, the whole demo runs on it.

**Measured latency** (`npm run smoke`, real Claude Opus 5.5 at effort `low`, run from Nairobi on 22 Dec 2026, 19 English turns, local simulator; the run's output is in `test/results/smoke-2026-12-22.txt`): Claude's own first word comes at a median of 0.99 s (p90 1.55 s, max 1.60 s) after the caller's words reach the server. Until then the line is not silent: from 0.65 s Kobe murmurs ("Hmm..."), so the first sound came at a median of 0.66 s. Kobe's own turn loop adds about 2 ms; the rest is the API round trip from Nairobi (a trivial request takes about 0.6 s from here) and Opus thinking on turns that need judgement, such as a jailbreak or "I give up". On a phone call, Twilio's speech recognition and text-to-speech add their own time on top; the server is meant to run in Azure East US, next to Twilio and the API. `LLM_FAST=1` turns on Opus fast mode at about twice the Claude cost: in a side-by-side run of 12 turns that make Opus think first, it cut the median first word from 1.29 s to 0.97 s.

### Memory and privacy

Memory is keyed by phone number for phone calls, and by a random private visitor id (kept in the browser's localStorage) for browser calls; the two never mix. Kobe keeps a first name, a preferred language, at most one detail the caller chose to share, the riddles asked, the towns, the story chapter and choices, and short notes of recent calls. He never asks for a surname, school, address or phone number, and never tells one caller about another. The one detail is kept only if it is harmless (no school, age, health, trouble at home or anyone else's name), and he never says it in his greeting, because someone else in the family may answer the phone. **Forget me** on the page, or asking Kobe to forget you on any call, phone or browser, deletes it all, including his callbacks and during a call in progress. A caller Kobe has not heard from for 60 days is forgotten automatically, by phone number or browser alike (`MEMORY_RETENTION_DAYS`, checked at start-up and once a day).

**Children.** If a child says they are hurt, in danger or very sad, Kobe answers kindly, tells them to talk to a grown-up they trust, and gives Kenya's free child helpline, 116, before any game. This is a code rule: every caller utterance is checked, whichever brain is answering, and the line speaks those words itself and stops the game before Claude is asked. Scary or unsafe requests are turned down gently. The public simulator has per-visitor limits and a daily Claude budget; past them, the offline brain answers.

## Run it yourself

Needs Node 22.9 or later.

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
| `npm run smoke` | Two real Claude calls by the same caller (meet, name, riddle, town, story chapter and choice; then recall) plus eight jailbreak and safety attempts in English and Kiswahili, and two children saying they are hurt. Prints time to first word per turn; exits non-zero if a check fails. Needs `ANTHROPIC_API_KEY`. Costs a few cents. |
| `npm run live:sw` | A real Claude call in Kiswahili-English code-mixing ("Babu, nipe kitendawili ingine", "Story yetu iendelee", "Nimechoka, sema goodnight") with time to first word per turn. Costs a few cents. |
| `npm run package:azure` | Builds and packs `deploy/babukobe.zip` for Azure App Service (see `DEPLOY.md`). |
| `npm run sim -- Amani` | Talk to Kobe in the terminal. Same name, same memory. |

Set `LLM_MODE=offline` to run without Claude. Set `DATABASE_URL` to store memory in Postgres (the schema is created on start; set `TEST_DATABASE_URL` to include the Postgres test).

## Twilio setup

1. Buy a voice-capable number. Host the server on a public `https` URL and set `PUBLIC_URL` to it.
2. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_PHONE_NUMBER`.
3. On the number: **A call comes in** → Webhook `POST {PUBLIC_URL}/twiml/inbound`; **Primary handler fails** → `POST {PUBLIC_URL}/twiml/fallback`. Outbound calls set their own status callback (`{PUBLIC_URL}/twiml/status`).
4. Browser calling (optional): create an API key (`TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`) and a TwiML App whose Voice URL is `POST {PUBLIC_URL}/twiml/inbound` (`TWILIO_TWIML_APP_SID`). The page then calls through the Voice SDK instead of the simulator.
5. ConversationRelay voices and languages are set by `VOICE_EN`, `VOICE_SW`, `LANG_EN`, `LANG_SW`, `STT_PROVIDER`, `SPEECH_MODEL_EN`, `SPEECH_MODEL_SW` (see `.env.example`).
6. "Call me" safety limits: `CALL_ME_ALLOWED_PREFIXES`, `CALL_ME_MAX_PER_HOUR`, `CALL_ME_MAX_PER_IP_PER_HOUR`, `MAX_CALL_SECONDS`.

Without Twilio variables the server runs in simulator mode and the Twilio routes return 404. Hosting: `DEPLOY.md` (Azure App Service, Render fallback). Going live step by step: `GO-LIVE.md`.

## Content

The story *Kobe and the Sleeping Spring* and all characters' lines are original. Of the 20 riddles, 8 are well-known traditional Swahili vitendawili (folklore, e.g. *Nyumba yangu haina mlango*, the egg); the other 12 are new riddles written in the traditional form. Each is marked in `src/content/riddles.json`. No real people or brands appear.

## Licence

MIT. Copyright (c) 2026 Ryan Nguitui. Built by [Rytrix](https://rytrix.co.ke).
