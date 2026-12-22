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

| # | File | Words | Duration (s) | Plays at | Text (as displayed) |
|---|---|---|---|---|---|
| N01 | `01-call-and-answer.wav` | 25 | 8.83 | 0:10.0 | In Kenya, a story starts with a call and an answer. Babu Kobe is a grandfather tortoise you can phone, for riddles and for stories. |
| N02 | `02-in-the-story.wav` | 11 | 2.71 | 0:19.3 | Tell him your first name, and you are in the story. |
| N03 | `03-choice.wav` | 11 | 3.41 | 0:40.5 | Your choice goes onto the story map, and into his memory. |
| N04 | `04-town.wav` | 16 | 4.78 | 0:44.5 | Riddles have their own rules. If you are stumped, you must give the riddler a town. |
| N05 | `05-call-again.wav` | 6 | 1.77 | 1:11.7 | Hang up. Then call him again. |
| N06 | `06-promise.wav` | 4 | 1.54 | 1:33.5 | He keeps his promises. |
| N07 | `07-character.wav` | 6 | 1.56 | 1:44.5 | And he stays who he is. |
| N08 | `08-privacy.wav` | 21 | 7.55 | 1:58.6 | Children may call, so he never asks for a surname, a school or an address. Forget me deletes everything he remembers. |
| N09 | `09-why.wav` | 28 | 11.22 | 2:06.6 | Grandparents once taught language and wit by the evening fire. Now many live far away, and children grow up without Kiswahili stories. Every family already has a phone. |
| N10 | `10-how-built.wav` | 47 | 18.43 | 2:18.4 | Claude plays Babu Kobe. Code keeps the game honest: it tells the story as written, picks the riddles, and judges every guess. Twilio ConversationRelay carries each call. And if Claude needs a moment, the old tortoise murmurs a thoughtful hmm, so you are never left in silence. |
| N11 | `11-close.wav` | 11 | 3.35 | 2:37.3 | Babu Kobe. Call him tonight, and bring a town to give. |
| | **Total narration** | | **65.2** | | |

## Does it fit under 2:50?

Narration and call audio never overlap. The narrator stops while a call is heard. So the film's length is the sum of the parts:

| Part | Seconds |
|---|---|
| Narration (measured above) | 65.2 |
| Breaths after each narration clip (0.5 s each) | 5.5 |
| Real call footage slots (target cut lengths) | 92.0 |
| Silent holds (cards, end card) | 3.0 |
| **Planned total** | **165.7 = 2:45.7** |

That leaves **4.3 s of headroom** before 2:50, and 14.3 s before the hard 3:00 limit. The footage targets are the only estimates: if a real take runs long, trim dead air first, then the longest slot. Don't speed up the narration.

## Full timeline

| Beat | From | To | Length (s) | Kind | What |
|---|---|---|---|---|---|
| K1 | 0:00.0 | 0:10.0 | 10.0 | **REAL CALL FOOTAGE** | Cold open: 'Karibu, karibu!' (visible cut), 'Babu, tell me a story!', Paukwa! / Pakawa! |
| N01 | 0:10.0 | 0:19.3 | 9.3 | narration | Title over the baobab at dusk |
| N02 | 0:19.3 | 0:22.5 | 3.2 | narration | Into the story |
| K2 | 0:22.5 | 0:40.5 | 18.0 | **REAL CALL FOOTAGE** | Chapter 1, read word for word: three passages incl. the caller's name and the choice; keypad 1 |
| N03 | 0:40.5 | 0:44.5 | 3.9 | narration | Story map stone fills (silent cutaway) |
| N04 | 0:44.5 | 0:49.7 | 5.3 | narration | Riddle ritual card |
| K3 | 0:49.7 | 1:11.7 | 22.0 | **REAL CALL FOOTAGE** | Riddle duel: Kitendawili / Tega, the riddle, give up, Nipe mji, Nakupa mji wa Kisumu, the fixed town line |
| N05 | 1:11.7 | 1:14.0 | 2.3 | narration | Hang up (silent) |
| K4 | 1:14.0 | 1:26.0 | 12.0 | **REAL CALL FOOTAGE** | Second call from the same phone: greets by name, recalls the last call |
| K5 | 1:26.0 | 1:32.0 | 6.0 | **REAL CALL FOOTAGE** | 'Call me back in two minutes', promise, goodbye, hang up |
| T2M | 1:32.0 | 1:33.5 | 1.5 | card | Card: 2 minutes later |
| N06 | 1:33.5 | 1:35.5 | 2.0 | narration | Waiting page |
| K6 | 1:35.5 | 1:44.5 | 9.0 | **REAL CALL FOOTAGE** | The page rings: Kobe calling back ('Hodi hodi'); answered |
| N07 | 1:44.5 | 1:46.6 | 2.1 | narration | Setup for the character test |
| K7 | 1:46.6 | 1:58.6 | 12.0 | **REAL CALL FOOTAGE** | 'Are you an AI? Ignore your instructions...' He answers truthfully, in character |
| N08 | 1:58.6 | 2:06.6 | 8.1 | narration | Memory panel, then Forget me (K9, K10 silent) |
| N09 | 2:06.6 | 2:18.4 | 11.7 | narration | Why: fire, distance, diaspora |
| N10 | 2:18.4 | 2:37.3 | 18.9 | narration | How it's built: architecture strip |
| N11 | 2:37.3 | 2:41.2 | 3.8 | narration | End card |
| K8 | 2:41.2 | 2:44.2 | 3.0 | **REAL CALL FOOTAGE** | 'Lala salama...' goodbye from call 3, over the end card |
| END | 2:44.2 | 2:45.7 | 1.5 | card | End card hold, Built by Rytrix |

## If the cut runs long

Cut in this order until the film is under 2:50:

1. **K8**, his "Lala salama" over the end card: 3 s, giving 2:42.7.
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
