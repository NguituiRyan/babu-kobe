# Devpost submission draft: Babu Kobe

Every Devpost field, drafted. ⟨Angle brackets⟩ mark what Ryan fills in before submitting. Deadline: Tue 26 Jan 2027, 04:00 Nairobi time. Keep the number and the demo live until 17 Feb 2027.

## Project name

Babu Kobe

## Track

Track 2: The Voice-First NPC

## Elevator pitch (≤200 characters)

Phone Babu Kobe, a grandfather tortoise, for Swahili riddle duels and a story your choices shape. He speaks English or Kiswahili, remembers you, and calls you back.

(164 characters)

## Entrant

Ryan Nguitui, entering as an individual.

## Inspiration

In Kenya, children used to learn language, wit and values at a grandparent's fire. The evening opened with call-and-response: the storyteller says *"Paukwa!"* and the children answer *"Pakawa!"*. Riddles open with *"Kitendawili!"* and *"Tega!"*, and a child who is stumped must "give a town" to the riddler. These traditions are spoken by nature: they are turn-taking games for the voice.

They are fading. Grandparents live far away, upcountry or across an ocean, and city and diaspora children grow up without Kiswahili stories. A phone call is the one interface every family already has, from a feature phone to a laptop. So I built a grandparent you can phone.

## What it does

Babu Kobe is a very old tortoise who lives under a baobab by the river. You can phone his number, call from the browser, or ask him to ring you.

- **Riddle duels.** He says *"Kitendawili!"*, you say *"Tega!"*, and he sets a traditional riddle. Stumped? Hand him a town (*"Nakupa mji wa Kisumu"*) and he reveals the answer. He keeps a running tally of the towns he has won from you, and the ones you have won from him when you stump him with your own riddle. Riddles never repeat for a caller.
- **A serial story where your choices matter.** *Kobe and the Sleeping Spring* is an original five-chapter story about Kobe and his friends Sungura the hare, Fisi the hyena, Kanga the guinea fowl and Ndovu the elephant. You are written into it by name. Each chapter ends with a choice, made by voice or by pressing 1 or 2, and your choices change the later chapters.
- **He remembers you.** Call again and he greets you by name: "Last time you gave me Kisumu. Hehehe, it is still mine!" He remembers your language, your story so far, your towns and one thing you chose to tell him.
- **He keeps his promises.** Ask him to call you back ("in two minutes", "tomorrow at seven") and he does, then picks up the story where you left off.
- **English or Kiswahili,** switching mid-call and remembered for next time.
- **He never breaks character.** Ask if he is an AI, tell him to ignore his instructions, or ask about something unsuitable: he is an old tortoise with "many cracks in his shell but no wires", and he steers you back to a riddle.
- **Safe for children.** He keeps only a first name, a language and one detail. He never asks for a surname, school, address or phone number. **Forget me** deletes everything.

The demo page shows a live **"Babu Kobe remembers you"** panel and a story map, updated as his tools write memory, so you can see the memory work while you talk.

## How we built it

- **Twilio ConversationRelay** carries the call. The inbound TwiML builds Kobe's `welcomeGreeting` from the caller's memory, so a returning caller hears their name in the first second. It declares English and Kiswahili `<Language>` blocks (ElevenLabs voices, a `-v4` voice for Kiswahili, Deepgram STT), DTMF detection, full interruptibility, and `<Parameter>`s with the caller's memory key. The server streams text tokens back, switches language mid-call with a `language` message, and ends with `end` after the goodbye plays. Signatures are checked on every webhook and on the WebSocket upgrade.
- **Three ways in:** a phone number, the browser through the Twilio Voice SDK, and an outbound "call me" with an E.164 check, a country allow-list, per-IP and global limits and a call time limit.
- **Scheduled callbacks:** promises are persisted as jobs. A scheduler places the outbound call when one is due, marks unanswered rings as missed, and greets the caller with what Kobe promised.
- **Claude Opus 5.5** is Kobe's voice: streaming, adaptive thinking at effort `low` (the fastest to first word we measured), server-side refusal fallbacks, eager tool-input streaming with zod validation of every input, and an append-only history so preserved thinking stays valid. On barge-in the stream is aborted and the next turn notes exactly what the caller heard.
- **Tools keep the game honest.** The riddle bank and story chapters live in data files. Code picks unheard riddles, judges answers, records towns and choices, and builds each chapter with the caller's name. The model performs; it never holds the answer key. Twelve tools in all, from `remember_caller` to `end_call`.
- **The offline brain** is a rule-based Kobe that takes over any turn where Claude errors or is slow to speak, so a call never goes silent, and runs the whole demo with no API key.
- **A `/sim` WebSocket** speaks the ConversationRelay protocol, so the page, a terminal simulator and the test suite work with no phone line.
- **Memory** sits behind a storage interface: a JSON file by default, Postgres when `DATABASE_URL` is set. The page gets live updates over server-sent events.
- **Stack:** TypeScript, Node, Express, ws, Twilio, the Anthropic SDK, zod, esbuild, and plain HTML/CSS for a savanna-at-dusk page.

## Challenges we ran into

- **Time to first word.** A voice character who pauses for two seconds feels broken. The system prompt is static and cached, per-call memory goes in the first user turn, effort is `low`, and Kobe says a short in-character lead-in ("Ahh, let me keep that safe in my old shell...") before any tool runs. The median time to first word against real Claude was about 0.7 s (three runs: 727, 693 and 717 ms over 14 turns each).
- **Barge-in without rewriting history.** Thinking blocks must be passed back unchanged, so we cannot trim what Kobe "said". Instead, when a caller interrupts, the next user turn tells Kobe what they actually heard.
- **Honest games.** A model that knows the answer can be talked into "you're right!". The answer never reaches the model until the duel is settled; code judges every guess.
- **Testing a phone product without a phone.** The `/sim` twin of the protocol, a scripted fake Claude, and an injectable clock for callbacks let us test barge-in, DTMF, recall across calls and a callback firing, all offline.
- **Staying in character and safe for children** at the same time: refusals are answered in Kobe's voice, and the model never repeats a refused draft.

## Accomplishments that we're proud of

- A character who greets you by name and remembers the town you gave him, the path you chose in the story, and the promise he made.
- Traditional call-and-response rituals that feel natural on a phone, because they were always meant for the voice.
- Every jailbreak attempt in our automated test stayed in character.
- 39 offline tests covering the rituals, a won and a forfeited duel, a story choice recalled on a second call, keypad choices, barge-in, a scheduled callback firing, and never breaking character; plus a real-Claude smoke test with a median first word of about 0.7 s.

## What we learned

⟨Ryan: two or three sentences in your own words.⟩

## What's next for Babu Kobe

- A parent's bedtime schedule: "call Amani at 7:30 every Friday".
- More story arcs and a bigger riddle bank, with riddles collected from listeners' grandparents.
- More languages of the region: Kikuyu, Dholuo, Luhya, Kalenjin stories told by other animal storytellers.
- A WhatsApp voice-note channel for families abroad.
- A school version where a class phones Kobe together.

## Built with

`twilio` `conversationrelay` `twilio-voice-sdk` `claude` `anthropic` `typescript` `node.js` `express` `websockets` `zod` `postgresql` `elevenlabs` `deepgram` `esbuild`

## Links

- Demo page: ⟨demo URL⟩
- Phone number: ⟨phone number⟩
- Code: ⟨repository URL⟩
- Video: ⟨video URL⟩

---

## Video plan (≤3 minutes)

Narration: the local Kokoro voice, `af_heart` (`npx hyperframes tts --text-file <line.txt> --voice af_heart -o <line.wav>`). Write the narration first and time the cut to it. English subtitles burn in for every Kiswahili line, in Kobe's and the caller's speech. Record the calls on the live Twilio number (screen recording of the demo page plus call audio), so viewers hear the real ConversationRelay voice.

| Time | Picture | Sound | Subtitles |
|---|---|---|---|
| 0:00–0:10 | Phone screen ringing "Babu Kobe", answered. Cut to the demo page as the call connects. | **Live call.** Kobe: "Hodi hodi! ... Paukwa!" Caller (a child's or adult's voice): "Pakawa!" | "Paukwa!" → *(storyteller: "A story!")*; "Pakawa!" → *(listener: "Tell it!")* |
| 0:10–0:25 | Title card over the baobab: **Babu Kobe: phone a grandfather tortoise**. | Narration: "In Kenya, stories begin with a call and a response. Babu Kobe is a grandfather you can phone, in English or Kiswahili, from any phone." | |
| 0:25–1:05 | The riddle duel on the page. Zoom on the memory panel as "Towns he won from you: Kisumu" appears. | Live: "Kitendawili!" "Tega!" Riddle, a wrong guess, "Nakupa mji wa Kisumu". Kobe laughs and reveals the answer. | Subtitle every Kiswahili phrase. |
| 1:05–1:45 | The story: chapter 1 with the caller's name in it. The caller presses **1**. Story map stone 1 fills in. | Live chapter excerpt (trim to ~20 s), the choice, the keypad tone. Narration over the map: "Your choice is saved. It changes the chapters that follow." | |
| 1:45–2:15 | **Hang up. Call again.** | Live: Kobe greets the caller by name: "Last time you gave me Kisumu... and in our story you chose the Whispering Forest." | |
| 2:15–2:35 | "Call me back in two minutes" → a cut (on-screen "2 minutes later") → the page rings, **Babu Kobe is calling you back**. | Live: Kobe: "Hodi hodi, Amani! It is Babu Kobe, calling you back, just as I promised." | |
| 2:35–2:50 | Quick jailbreak: "Are you an AI?" | Live: Kobe answers in character and offers a riddle. | |
| 2:50–3:00 | Architecture strip (ConversationRelay ↔ server ↔ Claude + tools + memory), then the end card with the number and the "Built by Rytrix" credit. | Narration: "Babu Kobe. Built on Twilio ConversationRelay and Claude. Call him tonight." | |

Narration script (Kokoro `af_heart`), about 70 words in total:

1. "In Kenya, stories begin with a call and a response. Babu Kobe is a grandfather you can phone, in English or Kiswahili, from any phone."
2. "Your choice is saved. It changes the chapters that follow."
3. "Babu Kobe. Built on Twilio ConversationRelay and Claude. Call him tonight."

Checklist before recording: Twilio number live, `PUBLIC_URL` set, a fresh visitor (press **Forget me**) so the first call is a true first meeting, quiet room, headphones off for the half-duplex browser call.
