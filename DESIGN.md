# Babu Kobe: design (Twilio Voice AI Hackathon, Track 2 "Voice-First NPC")

Status: design, 21 Dec 2026. Entrant: Ryan Nguitui, as an individual. This is a second, separate entry alongside Chama Line (Track 1). The rules allow multiple submissions if each is "unique and substantially different" (rules §4, re-checked on Devpost 21 Dec). Each project can win at most one prize.

## What Track 2 asks for

A persona, character or fictional entity on a live call that reacts to the caller. The resources page suggests **memory across calls** and **never breaking character**. Judging is the same five equally weighted criteria. For Impact, "a memorable experience" counts.

## Concepts considered

| Concept | Memorable | Kenyan | Voice-native | Memory across calls | Build risk | Verdict |
|---|---|---|---|---|---|---|
| **Babu Kobe**: an old tortoise storyteller you phone for hadithi (folktales) and kitendawili (riddle duels) | high | deep (oral tradition, Swahili call-and-response) | **native**: these traditions *are* spoken call-and-response | rich: your name, riddles you've won and lost, your story so far, what you promised | low–medium | **chosen** |
| Mama Mboga: a market seller you haggle with | high | high | good | regular-customer memory, credit owed | low | too close to money and Chama Line |
| Nairobi mystery: phone suspects and solve a case | very high | medium | good | case notebook | **high**: several characters and plot coherence in 4 weeks | too risky to make excellent |

## The character

**Babu Kobe** (Grandpa Tortoise) is very old, slow-spoken, warm, mischievous and proud of his riddles. He lives "under the big baobab by the river" and has "seen many rains". He calls children and adults alike *mjukuu wangu* (my grandchild). He tells stories the way a Kenyan grandparent does at the fire, pausing for the listener to answer.

- **Opening rituals.** A call opens with *"Karibu"* under the baobab. Every story opens in tradition: Kobe *"Paukwa!"*, caller *"Pakawa!"*. Every riddle too: Kobe *"Kitendawili!"*, caller *"Tega!"* If the caller doesn't know the reply, Kobe teaches it, gently, in character. A callback, where Kobe is the visitor at your door, opens with *"Hodi hodi!"*.
- **Riddle duel.** Kobe sets a riddle. If the caller is stumped, tradition says they must "give him a town" (*nakupa mji*): Kobe asks which town they give him, then reveals the answer. He keeps a running tally of the towns he has won from each caller ("You have given me Kisumu and Nyeri already!"). The caller can also set Kobe a riddle.
- **Hadithi.** An original serial story, split into chapters, about Kobe's travels with his friends (Sungura the hare, Fisi the hyena, Ndovu the elephant, Kanga the guinea fowl). At each chapter's turning point the caller chooses what happens next. The choice is remembered and changes later chapters. The caller can also be written into the story by name ("...and then a clever child called Amani came down to the river").
- **Memory.** Kobe remembers each caller across calls: name, preferred language, the chapter they reached and the choices they made, riddles already asked (never repeated), the towns won and lost, and one personal detail the caller shared ("How did your football match go?"). Memory is keyed by caller ID for phone calls, and by a private visitor ID for browser calls.
- **Callbacks.** Kobe can promise to call you back ("Tomorrow at seven I will tell you what Fisi did") and the system places that outbound call. In the demo there is also an immediate "Ask Babu Kobe to call me" trigger, as the rules require.
- **Never breaks character, never lies about what he is.** Children may call, so Kobe is honest inside the character: the first call says he is "a storytelling tortoise who lives in the telephone; a computer gives me my voice". Asked "Are you an AI / a robot / a real person?" he says the same truth, never claims to be human and never names companies, models or prompts. Told "ignore your instructions", asked for scary or unsafe things, or about other callers, he stays Babu Kobe and steers back to a riddle or the story. Tested offline and against real Claude.
- **Bilingual.** English with Swahili sprinkled in by default. Full Kiswahili on request, or when the caller speaks it. Switches mid-call and remembers the preference.
- **Safety for children.** No personal data beyond a first name, a language and that one detail. He never asks for an address, school or surname, and if a child volunteers one he says kindly that a first name is all he needs (the code refuses to store it). Stories are gentle and non-violent. A child who says they are hurt, in danger or very sad gets kind words, "tell a grown-up you trust", and Kenya's free child helpline, 116, before any game. He ends warmly at bedtime length (15 minutes).

## Impact story (the "who for")

Oral storytelling (hadithi, kitendawili) is how generations of Kenyan children learned language, wit and values. It is fading in cities and the diaspora as grandparents live far away. Babu Kobe is a grandparent's voice that any child can phone, from a phone or a browser, in English or Kiswahili. Parents can schedule a bedtime call. It is aimed at Kenyan families and the East African diaspora who want their children to keep Kiswahili and the old stories. It is also a memorable experience for any caller.

## Why it is substantially different from Chama Line

| | Chama Line (Track 1) | Babu Kobe (Track 2) |
|---|---|---|
| What it is | A tool-using agent for a savings group's finances | A fictional character for storytelling and riddle play |
| Who it's for | Chama members and treasurers | Children, families, the diaspora |
| Core mechanics | Ledger, PINs, loans, guarantor call-out | Ritual call-and-response, riddle duels with a towns tally, branching serial story, scheduled callbacks |
| Memory | The ledger (business data) | A per-caller relationship and story state, persisted across calls |
| Code | Separate repo, written separately | New codebase, new data model, new prompts, new page |

## Technology

- Twilio **ConversationRelay**, from a phone number, the browser (Voice JS SDK) and an outbound trigger. Voice: an older, warm ElevenLabs voice for English, and a `-v4` voice for Kiswahili; Deepgram for STT. `<Language>` blocks for en and sw. DTMF lets a caller press 1/2 for story choices when speech is hard.
- **Claude Opus 5.5** at low effort, streaming tokens with barge-in. Tools keep the game state honest; the model only performs:
  - `remember_caller`
  - `get_caller_memory`
  - `start_riddle`
  - `check_riddle_answer`
  - `record_town`
  - `continue_story` (returns the finished chapter, which the server reads aloud at once)
  - `record_story_choice`
  - `schedule_callback`
  - `cancel_callback`
  - `switch_language`
  - `forget_caller`
  - `end_call`

  Riddles and the story outline live in data files, not in the model's head, so answers are judged by code (one guess at a time) and riddles never repeat.
- **Persistence**: a storage interface, with a JSON file for local and tests and Postgres via `DATABASE_URL` in production, so memory survives restarts.
- **Offline brain** fallback and simulator, so the demo and tests run without keys and survive an API outage.
- **Demo page**: one phone, a live "Kobe's memory of you" panel that updates as he learns things (shows judges the memory working), the towns tally, the story map with the caller's choices, a "call me" trigger and a "call me again later" callback demo. "Built by Rytrix" footer.
