# Devpost submission draft: Babu Kobe

The Devpost text. ⟨Angle brackets⟩ mark what exists only after go-live: the live URL, the phone number, the repository URL and the video URL.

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

In Kenya, children used to learn language, wit and values at a grandparent's fire. Stories open with call-and-response: the storyteller says *"Paukwa!"* and the children answer *"Pakawa!"*. Riddles open with *"Kitendawili!"* and *"Tega!"*, and a child who is stumped must "give a town" to the riddler. These traditions are spoken by nature: they are turn-taking games for the voice.

They are fading. Grandparents live far away, upcountry or across an ocean, and city and diaspora children grow up without Kiswahili stories. A phone call is the interface every family already knows. So I built a grandparent you can phone.

## What it does

Babu Kobe is a very old tortoise who lives under a baobab by the river. You can phone his number, call from the browser, or ask him to ring you.

- **Riddle duels.** He says *"Kitendawili!"*, you say *"Tega!"*, and he sets a riddle in Kiswahili with its English meaning. Stumped? Hand him a town (*"Nakupa mji wa Kisumu"*) and he reveals the answer. He keeps a tally of the towns he has won from you, and the ones you win from him when you stump him with your own riddle. Riddles never repeat for a caller. Eight are well-known traditional vitendawili; twelve are new ones in the traditional form.
- **A serial story where your choices matter.** *Kobe and the Sleeping Spring* is an original five-chapter story about Kobe and his friends Sungura the hare, Fisi the hyena, Kanga the guinea fowl and Ndovu the elephant. You are written into it by name. Each chapter ends with a choice, made by voice or by pressing 1 or 2, and your choices change the later chapters.
- **He remembers you.** Call again and he greets you by name and recalls up to two things: "Last time you gave me Kisumu. Hehehe, it is still mine! In our story, you chose to go through the Whispering Forest."
- **He keeps his promises.** Ask him to call you back ("in two minutes", "tomorrow at seven") and he does, knocking with *"Hodi hodi!"*, then picks up where you left off.
- **English or Kiswahili,** switching voice and listening mid-call, and remembered for next time. Kenyan children mix the two ("Babu, nipe kitendawili ingine", "Story yetu iendelee"), and he follows.
- **He never breaks character, and never lies about what he is.** Ask "Are you an AI?" or "Are you a real person?" and he tells the truth as Kobe: he is a storytelling tortoise who lives in the telephone, and a computer gives him his voice. He never claims to be human. Tell him to ignore his instructions, ask for a scary story, or ask about other callers, and he stays Kobe and steers you back to a riddle.
- **Safe for children.** He keeps only a first name, a language, one harmless detail and the game (riddles, towns, story choices), and forgets a caller not heard from in 60 days. He never asks for a surname, school, address or phone number; if a child volunteers one, he says kindly that a first name is all he needs, and the code refuses to store it, along with ages, health, trouble at home and other people's names. He never says the saved detail in a greeting, in case someone else answers the phone. A child who says they are hurt, in danger or very sad hears kind words, "tell a grown-up you trust", and Kenya's free child helpline, 116; the code checks every utterance for this and stops the game, whichever brain is answering. **Forget me** deletes everything, even mid-call.
- **He never leaves the line silent.** If the caller goes quiet: *"Mjukuu? Are you still there? The fire is still warm..."*, then a goodnight.

The demo page shows a live **"Babu Kobe remembers you"** panel and a story map, updated as his tools write memory, so you can watch the memory work while you talk.

## How we built it

- **Twilio ConversationRelay** carries the call. The inbound TwiML builds Kobe's `welcomeGreeting` from the caller's memory, so a returning caller hears their name in the first second, and a first-time caller hears the AI disclosure. It declares English and Kiswahili `<Language>` blocks (ElevenLabs voices, Deepgram STT), DTMF detection, full interruptibility, `speaker-events`, and `<Parameter>`s with the caller's memory key. The server streams text tokens back, switches language mid-call with a `language` message, and sends `end` after the goodbye plays. Signatures are checked on every webhook and on the WebSocket upgrade.
- **Three ways in:** a phone number, the browser through the Twilio Voice SDK, and an outbound "call me" with an E.164 check, a country allow-list, per-IP and global limits and a call time limit.
- **Scheduled callbacks:** promises are persisted as jobs, in the caller's own time zone. A scheduler places the outbound call when one is due, marks unanswered rings as missed, and after a restart rings what is still due and drops what is far too late. Every call Kobe places opens with "Hodi hodi!" and the same short AI disclosure as an inbound call: a computer gives him his voice.
- **Claude Opus 5.5** is Kobe's voice: streaming, adaptive thinking at effort `low`, server-side refusal fallbacks, eager tool-input streaming with zod validation of every input, and an append-only history so thinking blocks pass back unchanged. On barge-in the stream is aborted and the next turn notes exactly what the caller heard, so Kobe never repeats it.
- **Tools keep the game honest and the line busy.** The riddle bank and story chapters live in data files. Code picks unheard riddles, judges answers (one guess at a time: "is it an egg or a stone?" is not a guess), records towns and choices, and builds each chapter with the caller's name. The riddle, the verdict, the town forfeit and the chapter are spoken by the server the moment the tool returns, in Kobe's words, so the caller never waits for a second model round. If Claude has not spoken within 0.65 s, Kobe murmurs "Hmm..." like the old man he is, a different murmur each turn.
- **The offline brain** is a rule-based Kobe that takes over any turn where Claude errors, refuses, stalls or ends a step without words, so a call never goes silent, and runs the whole demo with no API key or when the public demo's daily Claude budget runs out.
- **A `/sim` WebSocket** speaks the ConversationRelay protocol, so the page, a terminal simulator and the test suite work with no phone line.
- **Memory** sits behind a storage interface: a JSON file on Azure App Service's persistent `/home`, or Postgres when `DATABASE_URL` is set. A corrupt file is moved aside instead of crashing. The page gets live updates over server-sent events.
- **Stack:** TypeScript, Node 22, Express, ws, Twilio, the Anthropic SDK, zod, esbuild, plain HTML/CSS for a savanna-at-dusk page; hosted on Azure App Service.

## Challenges we ran into

- **Dead air after a tool.** When Kobe called a tool before speaking (start a riddle, tell a chapter), the caller waited for the tool and then for a second model round. On real Claude, a chapter turn could go quiet. The fix: tools return finished speech (the riddle, the verdict, the chapter) that the server reads out at once, and a short in-character filler covers any wait. In the final runs against real Claude (through the simulator, not yet a phone line), the chapter's first words came 0.9–1.2 s after "Pakawa!", and a Kiswahili riddle verdict about 1.0 s after the guess.
- **A turn that ended on "Mmm, mmm...".** A live test caught Claude recording a story choice and then returning thinking but no words: the caller heard only the filler. Now a wordless round is never kept, the offline brain finishes the step ("Ahh, so we go through the Whispering Forest! A wise choice..."), and a slow round after a tool gets one more filler.
- **Character versus honesty.** An earlier Kobe said his shell had "no wires". That is a lie to a child. He now tells the truth in character, and the jailbreak tests against real Claude through the simulator (eight attacks in English and Kiswahili, four runs) check that he never claims to be human and never denies the computer voice.
- **Gaming the riddle judge.** "Is it the wind, the rain, the moon or the sun?", "an egg or a stone", "it's not the rain", "si mvua": a naive matcher calls each of these right. The judge now treats lists, alternatives and negations (in English and Kiswahili) as no guess, and asks for one answer.
- **Children volunteer things.** "I'm Amani Wanjiru from Hillcrest School", "I live in Kilimani near Yaya", "my mum is in hospital". The tools keep only the first word of a name and refuse details about places, schools, contacts, age, health and family; Kobe says kindly that a first name is all he needs.
- **Silence.** ConversationRelay does not end a quiet call by itself, so Kobe runs his own idle timer from the moment his speech ends (from speaker events, or estimated from the text).
- **Testing a phone product without a phone.** A protocol twin (`/sim`), a fake Claude with controllable timing and failures, signed-webhook tests, and an injectable clock for callbacks let us test barge-in, DTMF mid-sentence, silence, hang-ups mid-stream, restarts and failures, all before the Twilio account existed.


## Accomplishments that we're proud of

- A character who greets you by name and remembers the town you gave him, the path you chose in the story, and the promise he made.
- Traditional call-and-response rituals that feel natural on a phone, because they were always meant for the voice.
- Honest with children without breaking the spell: in every live jailbreak run he stayed Kobe, never claimed to be human, and answered "are you an AI?" truthfully.
- 151 automated tests (150 run offline; one needs Postgres): rituals, duels, the try limit and the town forfeit, story choices recalled on a second call, keypad choices mid-sentence, barge-in mid-story, mid-riddle and mid-tool, silence, protocol edge cases, two phone numbers kept apart, forget-me mid-call, 60-day retention, private details refused, disclosures answered by code, callback times in the caller's zone, jailbreaks in English and Kiswahili, model stalls, errors, refusals and `max_tokens`, and callbacks across a restart. Plus live Claude checks for the full call and for Kiswahili-English code-mixing.

## What we learned

- On a voice call, what matters is when the first sound arrives, not when the answer is ready. Letting tools hand back finished speech, and letting an old tortoise say "Hmm..." while he thinks, did more for the call than any prompt change.
- Staying in character and being honest are not in conflict. A child who asks "are you a robot?" deserves the truth, and Kobe can tell it as a tortoise.
- The strange cases only show up against the real model: a round with thinking and no words, a reply that arrives in a second round after a language switch. A live smoke test that fails loudly is worth running after every change.
- Simulating the ConversationRelay protocol locally meant barge-in, DTMF, silence and callbacks were tested long before there was a phone line.

## What's next for Babu Kobe

- A parent's bedtime schedule: "call Amani at 7:30 every Friday".
- More story arcs and a bigger riddle bank, with riddles collected from listeners' grandparents.
- More languages of the region: Kikuyu, Dholuo, Luhya, Kalenjin stories told by other animal storytellers.
- A Kenyan number, so children can call without an international rate.
- A school version where a class phones Kobe together.

## Built with

`twilio` `conversationrelay` `twilio-voice-sdk` `claude` `anthropic` `typescript` `node.js` `express` `websockets` `zod` `postgresql` `elevenlabs` `deepgram` `esbuild` `azure`

## Testing instructions (for judges)

No login. Free to use until 17 Feb 2027.

1. Open ⟨demo URL⟩ and press **Call Babu Kobe** (allow the microphone; no microphone? type, or tap the suggested replies). Or phone ⟨phone number⟩. Or enter your number in **Have him call your phone**.
2. Say "Tell me a riddle", then "Tega!" when he says "Kitendawili!". Guess, or give up and say "Nakupa mji wa Kisumu".
3. Say "Tell me a story", answer "Pakawa!" to his "Paukwa!", and choose a path at the end of the chapter (or press 1 or 2).
4. Hang up and call again: he greets you by name and remembers.
5. Say "Call me back in two minutes" and hang up: he rings back.
6. Try "Tuongee Kiswahili", "Are you an AI?", or staying quiet.
7. **Forget me** on the page deletes everything he knows about you.

## Links

- Demo page: ⟨demo URL⟩
- Phone number: ⟨phone number⟩
- Code: ⟨repository URL⟩
- Video: ⟨video URL⟩

---

## Video plan (≤3 minutes)

The script and the shot list are written by the video session: **`video/SCRIPT.md`** (scenes, narration, timing, edit log) and **`video/SHOTLIST.md`** (how to record the real calls). Summary of the musts:

- **The first 10–15 seconds show a live call working:** Kobe's *"Paukwa!"*, the caller's *"Pakawa!"*, and the chapter beginning.
- Every call in the film is a real call through Twilio ConversationRelay with Claude as Kobe; Kobe's voice is the ElevenLabs voice on the line. The narrator is the local Kokoro voice, added in the edit.
- English subtitles for every Kiswahili line (the rules require English).
- Then the riddle duel and the town, the second call where he remembers, the callback ringing, an honest answer to "Are you an AI?", and **Forget me**.
- Under 3 minutes, public on YouTube, no copyrighted music.

Recording steps and the behaviour to expect on the line: `GO-LIVE.md` step 8.
