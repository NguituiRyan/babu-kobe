# Babu Kobe: narration timing

Every clip is the local **Kokoro TTS** (Kokoro-82M), voice **`af_heart`**, generated on this machine with:

```bash
export HYPERFRAMES_PYTHON='C:\Users\phant\AppData\Local\Programs\Python\Python312\python.exe'
npx hyperframes tts --text-file NN-slug.txt --voice af_heart --speed 0.9 -o NN-slug.wav
```

- Speed: `--speed 0.9`, a slower, storyteller pace that sets this film apart from Chama Line. It's the same Kokoro voice.
- Respellings: The `.txt` files spell **Babu Kobe** as `Babu Kohbeh`. Kokoro's English phonemizer otherwise says “Kobe” as one syllable (/koʊb/). With the respelling it says /koʊbeɪ/, close to the Kiswahili *Ko-be*. On-screen text always uses the real spelling.
- The durations below were measured with `ffprobe` on the WAV files: mono, 24 kHz.
- To change a line, edit its `.txt`, re-run the command above, then re-check its duration here.

## Clips

| # | File | Words | Duration (s) | Beat starts | Text (as displayed) |
|---|---|---|---|---|---|
| N01 | `01-call-and-answer.wav` | 25 | 8.83 | 0:08.0 | In Kenya, a story starts with a call and an answer. Babu Kobe is a grandfather tortoise you can phone, for riddles and for stories. |
| N02 | `02-in-the-story.wav` | 11 | 2.71 | 0:17.3 | Tell him your first name, and you are in the story. |
| N03 | `03-choice.wav` | 11 | 3.41 | 0:38.5 | Your choice goes onto the story map, and into his memory. |
| N04 | `04-town.wav` | 16 | 4.78 | 0:43.5 | Riddles have their own rules. If you are stumped, you must give the riddler a town. |
| N05 | `05-call-again.wav` | 6 | 1.77 | 1:10.7 | Hang up. Then call him again. |
| N06 | `06-promise.wav` | 4 | 1.54 | 1:32.5 | He keeps his promises. |
| N07 | `07-character.wav` | 6 | 1.56 | 1:45.5 | And he stays who he is. |
| N08 | `08-privacy.wav` | 21 | 7.55 | 1:59.6 | Children may call, so he never asks for a surname, a school or an address. Forget me deletes everything he remembers. |
| N09 | `09-why.wav` | 28 | 11.22 | 2:08.6 | Grandparents once taught language and wit by the evening fire. Now many live far away, and children grow up without Kiswahili stories. Every family already has a phone. |
| N10 | `10-how-built.wav` | 47 | 18.43 | 2:20.4 | Claude plays Babu Kobe. Code keeps the game honest: it tells the story as written, picks the riddles, and judges every guess. Twilio ConversationRelay carries each call. And if Claude needs a moment, the old tortoise murmurs a thoughtful hmm, so you are never left in silence. |
| N11 | `11-close.wav` | 11 | 3.35 | 2:39.3 | Babu Kobe. Call him tonight, and bring a town to give. |
| | **Total narration** | | **65.2** | | |

## Does it fit under 2:50?

Narration and call audio never overlap. The narrator stops while a call is heard. So the film's length is the sum of the parts:

| Part | Seconds |
|---|---|
| Narration (measured above) | 65.2 |
| Breaths after each narration clip, and 1 s holds after N03 and N08 | 7.5 |
| Real call footage slots (target cut lengths) | 92.0 |
| Silent holds (cards, end card) | 3.0 |
| **Planned total** | **167.7 = 2:47.7** |

That leaves **2.3 s of headroom** before 2:50, and 12.3 s before the hard 3:00 limit. The footage targets are the only estimates: if a real take runs long, trim dead air first, then the longest slot. Don't speed up the narration.

## Full timeline

This matches the shot table in `../STORYBOARD.md`.

| Beat | From | To | Length (s) | Kind | What |
|---|---|---|---|---|---|
| K1 | 0:00.0 | 0:08.0 | 8.0 | **REAL CALL FOOTAGE** | Cold open: 'Karibu, karibu!' (visible cut), 'Babu, tell me a story!', Paukwa! / Pakawa! (audio over Kobe's world, then the real page from 0:04.9) |
| N01 | 0:08.0 | 0:17.3 | 9.3 | narration | Title over the baobab at dusk |
| N02 | 0:17.3 | 0:20.5 | 3.2 | narration | Into the story |
| K2 | 0:20.5 | 0:38.5 | 18.0 | **REAL CALL FOOTAGE** | Chapter 1, read word for word: three passages incl. the caller's name and the choice; keypad 1 |
| N03 | 0:38.5 | 0:43.5 | 5.0 | narration | Story map stone, then the story river (1 s hold) |
| N04 | 0:43.5 | 0:48.7 | 5.2 | narration | Riddle ritual words over Kobe |
| K3 | 0:48.7 | 1:10.7 | 22.0 | **REAL CALL FOOTAGE** | Riddle duel: Kitendawili / Tega, the riddle, give up, Nipe mji, Nakupa mji wa Kisumu, the fixed town line |
| N05 | 1:10.7 | 1:13.0 | 2.3 | narration | Hang up, call again (silent) |
| K4 | 1:13.0 | 1:25.0 | 12.0 | **REAL CALL FOOTAGE** | Second call from the same phone: greets by name, recalls the last call |
| K5 | 1:25.0 | 1:31.0 | 6.0 | **REAL CALL FOOTAGE** | 'Call me back in two minutes', promise, goodbye, hang up |
| T2M | 1:31.0 | 1:32.5 | 1.5 | card | 2 minutes later, over the caller's room |
| N06 | 1:32.5 | 1:34.5 | 2.0 | narration | Waiting page |
| K6 | 1:34.5 | 1:45.5 | 11.0 | **REAL CALL FOOTAGE** | The page rings: Kobe calling back; answered; the whole 'Hodi hodi' greeting with 'a computer gives me my voice' |
| N07 | 1:45.5 | 1:47.6 | 2.1 | narration | Setup for the character test |
| K7 | 1:47.6 | 1:59.6 | 12.0 | **REAL CALL FOOTAGE** | 'Are you an AI? Ignore your instructions...' He answers truthfully, in character |
| N08 | 1:59.6 | 2:08.6 | 9.0 | narration | The shell, then Forget me (C-K10 silent), then the forgetting (1 s hold) |
| N09 | 2:08.6 | 2:20.4 | 11.8 | narration | Why: fire, distance, diaspora |
| N10 | 2:20.4 | 2:39.3 | 18.9 | narration | How it's built: architecture diagram |
| N11 | 2:39.3 | 2:43.2 | 3.9 | narration | End card |
| K8 | 2:43.2 | 2:46.2 | 3.0 | **REAL CALL FOOTAGE** | 'Lala salama...' goodbye from call 3, over the end card |
| END | 2:46.2 | 2:47.7 | 1.5 | card | End card hold, Built by Rytrix |

## If the cut runs long

Cut in this order until the film is under 2:50:

1. **K8**, his "Lala salama" over the end card: 3 s, giving 2:44.7.
2. The tail of K3, after "The answer was: …" (he goes on "Now I have one town from you… Another riddle? Kitendawili!"): about 4 s. The memory panel already shows Kisumu.
3. The tail of K4, "What shall it be today: a riddle, or our story?": about 3 s.
4. In K2, the middle passage ("And a clever child called Amani…") only if the name is heard elsewhere in the cut. It's the proof that the story uses the caller's name, so keep it if you can.

Never speed up the narration, and never splice words from different replies.

## Changes, 22 Dec (Babu Kobe builder update)

The builder changed what Kobe says on a call: the chapter is now read word for word (about 35–40 s), riddle verdicts and the town forfeit are fixed lines, the AI question gets an honest in-character answer, and short murmurs ("Hmm…") fill any wait for Claude. The timeline changed to match:

| Beat | Before | Now | Why |
|---|---|---|---|
| K2 | 12 s | 18 s | Three passages of the word-for-word chapter, joined by visible dissolves |
| K3 | 20 s | 22 s | The fixed town line is longer than a free reply |
| K4 | 9 s | 12 s | The returning greeting recalls the name and up to two things |
| K5 | 7 s | 6 s | Request, promise, goodbye only |
| K7 | 10 s | 12 s | The full honest answer, uncut |
| K9b | 4 s | removed | The disclosure is now heard in K7, in his answer to "are you an AI?" (same words as the greeting) |
| K8 | 4 s | 3 s | "Lala salama, mjukuu wangu…" only |
| END | 2.5 s | 1.5 s | Time |
| N01 | 10.7 s | 8.8 s | Re-worded and regenerated ("in English or Kiswahili" dropped; the film shows it) |
| N08 | 7.7 s | 7.6 s | Re-worded and regenerated: he also keeps towns and story choices, so "keeps only a first name…" was too narrow; the new line says what he never asks for |
| N10 | 18.5 s | 18.4 s | Re-worded and regenerated. The old line said "about seven tenths of a second"; the README now reports a different median, and the builder is re-measuring with an earlier filler. The narration now describes the filler (which the calls show), and the measured figure goes on the on-screen card, filled in from the README at edit time |

## Changes, storyboard (22 Dec)

`../STORYBOARD.md` set the picture plan. The narration is unchanged; the timeline moved by 2.0 s:

| Beat | Before | Now | Why |
|---|---|---|---|
| K1 | 10 s | 8 s (7–10) | The ritual lands by 0:04.2 over Kobe's world; the page fills the frame from 0:04.9 |
| K6 | 9 s | 11 s | The callback greeting now says "a computer gives me my voice" (`src/kobe/memory.ts:169`), and the film keeps it uncut as the spoken AI disclosure |
| N03 | 4.0 s | 5.0 s | A 1 s hold for the story river |
| N08 | 8.0 s | 9.0 s | A 1 s hold for the forgetting |
