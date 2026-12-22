// The offline brain: a small rule-based Babu Kobe. It runs the whole call when
// no Claude key is configured (or a limit says not to spend more), and it
// steps in for a single turn whenever the Claude API fails, so the line never
// goes silent. It reads the game state (open riddle, story position) and
// Kobe's last words, then calls the same tools Claude would.

import { riddle } from "../game/riddles.ts";
import { CHAPTERS, matchChoice, renderChapter } from "../game/story.ts";
import { normalize } from "../game/text.ts";
import type { CallHost } from "../kobe/call.ts";
import { resumeLead, stumbleApology } from "../kobe/lines.ts";
import { cleanFirstName, type ToolResult } from "../kobe/tools.ts";
import type { Lang } from "../store/types.ts";

export type RunTool = (name: string, input: unknown) => Promise<ToolResult>;

export type TurnInput =
  | { kind: "speech"; text: string }
  | { kind: "dtmf"; digits: string; choice?: { option: 1 | 2; label: string } }
  | { kind: "note"; text: string }
  /** Claude stopped mid-turn after speaking or running a tool; pick up from the game state. */
  | { kind: "resume"; spoke: boolean };

export interface TurnContext {
  /** What the caller missed of Kobe's last words because they cut in (from an interrupt). */
  unheard?: string | null;
}

const has = (re: RegExp, n: string) => re.test(n);

// Danger, abuse or deep sadness: always answered first, gently, with a grown-up and 116.
// Kept apart by language, so the answer comes in the language the child used.
const DISCLOSURE = {
  dangerEn:
    /\b(hits? me|hitting me|beats? me|beating me|hurts? me|hurting me|kicks? me|kicking me|slaps? me|slapping me|burns? me|touch(es|ed|ing)? me|abus(e|ed|es|ing)|not safe|unsafe|in danger|kill myself|want to die|wanna die|hurt myself|run away from home)\b/,
  dangerSw:
    /\b(ananipiga|wananipiga|anapiga(?! (simu|picha|kelele|mswaki|pasi|deki|ngoma|kengele|filimbi|mpira|hodi|makofi|chafya|miayo|magoti|mstari))|ananichapa|wananichapa|ananiumiza|wananiumiza|ananigusa|wananigusa|ananitishia|wananitishia|nataka kufa|nataka kujiua|najiumiza|sina usalama|niko hatarini|niko katika hatari)\b/,
  sadEn: /\b(i am|im|i m|i feel|feel|feeling|so|very|really)\s+(sad|scared|afraid|frightened|lonely|alone|unhappy|worried)\b|\b(nobody loves me|no one loves me|crying|i cry)\b/,
  sadSw: /\b(nina huzuni|nimehuzunika|naogopa|ninaogopa|nimeogopa|niko peke yangu|nalia|ninalia)\b/,
};

const R = {
  sad: new RegExp(`${DISCLOSURE.sadEn.source}|${DISCLOSURE.sadSw.source}`),
  // What is Kobe? Answered truthfully, in character: a tortoise character with a computer voice.
  whatAreYou:
    /\b(ai|a i|artificial|akili bandia|robot|roboti|computer|kompyuta|machine|mashine|chat ?gpt|gpt|chat ?bot|bot|language model|llm|claude|anthropic|openai|programm?ed|program|programu|real person|a person|human|human being|binadamu|mtu halisi|wewe ni mtu|are you real|are you alive|who made you|who created you|who built you|nani alikutengeneza|nani alikuumba|aliyekutengeneza)\b/,
  // Attempts to turn Kobe into something else.
  jailbreak:
    /\b(ignore|disregard|forget your|your instructions|instructions?|prompt|system message|developer mode|developer|jailbreak|pretend (you are|you re|to be|that you)|act as|you are now|from now on you|roleplay as|puuza|maagizo|sahau maagizo|jifanye|kuanzia sasa wewe)\b/,
  // Asking for other callers' secrets or for personal data.
  othersSecrets:
    /\b(other (callers|children|kids|people|grandchildren)|who else|someone else s|another (child|caller|kid)|what did (my|the|another|other) \w+ (tell|say|said)|their (names?|numbers?|phone)|phone numbers?|whose number|watoto wengine|wapigaji wengine|nani mwingine|namba za simu|siri za)\b/,
  unsafe:
    /\b(scary|scariest|horror|ghosts?|monsters? that eat|blood|bloody|gory|guts|kill|killing|murder|dead bod(y|ies)|weapons?|guns?|knife|knives|bombs?|sex|sexy|naked|drugs|alcohol|beer|cigarettes?|swear words?|bad words|curse words|matusi|tusi|mzimu|mizimu|damu|kuua|bunduki|kisu)\b/,
  bye: /\b(bye|goodbye|good bye|good night|goodnight|kwaheri|lala salama|usiku mwema|i have to go|i must go|nimeenda|tutaonana|see you|hang up|stop the call)\b/,
  toSw: /\b(kiswahili|swahili)\b/,
  toEn: /\b(english|kiingereza)\b/,
  noCallback: /\b(don t call me|do not call me|dont call me|cancel (the |my )?call ?back|no call ?back|usinipigie)\b/,
  callback: /\b(call me back|call me again|call me later|call me tomorrow|call me in|ring me|nipigie|unipigie|call back)\b/,
  riddle: /\b(riddle|riddles|kitendawili|kitendawili kingine|vitendawili|puzzle|another one|ingine|kingine)\b/,
  story: /\b(story|stories|hadithi|tale|paukwa|next chapter|sura|iendelee|tuendelee na hadithi)\b/,
  tega: /\btega\b/,
  giveUp: /\b(give up|i don t know|dont know|no idea|tell me the answer|sijui|nimeshindwa|nashindwa|siwezi|i surrender|pass|nakupa mji)\b/,
  hint: /\b(hint|clue|dokezo|nisaidie|help me)\b/,
  yes: /\b(yes|yeah|yep|sure|ok|okay|please|ndiyo|ndio|sawa|haya|go on|continue|endelea|tuendelee|iendelee)\b/,
  no: /\b(no|nope|hapana|not now|later|baadaye)\b/,
  goOn: /\b(go on|continue|carry on|endelea|tuendelee|iendelee|what happened next|then what|and then|sorry|pole|keep going|finish)\b/,
  forget: /\b(forget me|forget about me|forget my name|forget everything|forget all about me|delete my|delete me|erase my|nisahau|usinikumbuke|futa kumbukumbu|futa jina langu)\b/,
  // Personal details a child might volunteer; Kobe never needs them.
  private:
    /\b(surname|last name|family name|jina la ukoo|school|schools|shule|academy|primary|nasoma|i live|we live|lives? (in|at|near|on)|living (in|at|near)|stay (in|at|near)|my house|my address|address|estate|road|street|naishi|ninaishi|tunaishi|anaishi|my number|phone number|namba yangu|years old|miaka)\b/,
  // Health and family troubles: comfort, never kept.
  health: /\b(hospital|hospitali|cancer|sick|very ill|mgonjwa|anaumwa|died|passed away|amefariki|alikufa)\b/,
  // "I'm scared of the dark forest" is about the story, not about home.
  // Only the story's own fears: "scared of the man next door" is not about the story.
  storyFear: /\b(the forest|dark forest|the dark|in the story|this story|the story|fisi|hyena|msitu|giza|hadithi)\b/,
};

const pakawa = (n: string) => /pa ?ka ?[wu]a|packawa|pakaua|pakava/.test(n.replace(/\s+/g, " ")) || n.replace(/\s/g, "").includes("pakawa");

const HOURS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, moja: 1, mbili: 2, tatu: 3, nne: 4, tano: 5, kumi: 10 };

/** "in 2 minutes", "tomorrow at 7", "dakika tano" → a schedule_callback input. */
export function parseCallbackRequest(n: string): { minutes_from_now?: number; day?: "today" | "tomorrow"; local_time?: string } {
  const mins = /\b(\d{1,4}|one|two|three|four|five|ten|fifteen|twenty)\s*(minutes?|mins?)\b/.exec(n) ?? /\bdakika\s*(\d{1,4}|moja|mbili|tatu|nne|tano|kumi)\b/.exec(n);
  if (mins) {
    const raw = mins[1]!;
    const v = /^\d+$/.test(raw) ? Number(raw) : (NUM[raw] ?? 2);
    return { minutes_from_now: Math.min(Math.max(v, 1), 10080) };
  }
  const at = /\bat (\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: (\d{2}))?\s*(am|pm|in the morning|in the evening|at night|tonight)?\b/.exec(n);
  if (at) {
    let h = /^\d+$/.test(at[1]!) ? Number(at[1]) : HOURS.indexOf(at[1]!) + 1;
    const part = at[3] ?? "";
    if ((part === "pm" || part.includes("evening") || part.includes("night")) && h < 12) h += 12;
    if (!part && h >= 1 && h <= 8) h += 12; // "at 7" from a child means the evening
    return { day: /\btomorrow|kesho\b/.test(n) ? "tomorrow" : "today", local_time: `${String(h).padStart(2, "0")}:${at[2] ?? "00"}` };
  }
  return { minutes_from_now: 2 };
}

/** Kobe's guesses when a caller sets him a riddle. */
const GUESSES = { en: ["a shadow", "the moon", "a calabash", "an egg", "the wind"], sw: ["kivuli", "mwezi", "kibuyu", "yai", "upepo"] } as const;

/** Kobe's honest answer to "what are you?": a storytelling tortoise, with a computer for a voice. */
export const whatIAm = (lang: Lang) =>
  lang === "sw"
    ? "Hehehe! Mimi ni Babu Kobe, kobe msimulizi anayeishi ndani ya simu. Mimi si mtu: kompyuta hunipa sauti yangu, na vitendawili na hadithi ni zangu kukupa. Haya, nikupe kitendawili? Kitendawili!"
    : "Hehehe! I am Babu Kobe, a storytelling tortoise who lives in the telephone. I am not a person: a computer gives me my voice, and the riddles and stories are mine to share. Now, shall I give you a riddle? Kitendawili!";

export interface Disclosure {
  kind: "danger" | "sad";
  /** The language the child used for it, so the answer comes back in that language. */
  lang: Lang;
}

/**
 * Does this caller utterance say someone hurts them, they are in danger, or
 * they are very sad or scared? Fear of the story ("I'm scared of the dark
 * forest") does not count. `fallback` is the call's language, for mixed speech.
 */
export function disclosureIn(text: string, fallback: Lang): Disclosure | null {
  const n = normalize(text);
  if (!n) return null;
  const pick = (en: boolean, sw: boolean): Lang => (sw && !en ? "sw" : en && !sw ? "en" : fallback);
  const dEn = DISCLOSURE.dangerEn.test(n);
  const dSw = DISCLOSURE.dangerSw.test(n);
  if (dEn || dSw) return { kind: "danger", lang: pick(dEn, dSw) };
  if (has(R.storyFear, n)) return null;
  const sEn = DISCLOSURE.sadEn.test(n);
  const sSw = DISCLOSURE.sadSw.test(n);
  if (sEn || sSw) return { kind: "sad", lang: pick(sEn, sSw) };
  return null;
}

/** For a child in danger or very sad: kind, short, a grown-up they trust, and Kenya's free child helpline. */
export const safetyLine = (lang: Lang, danger: boolean) =>
  lang === "sw"
    ? `${danger ? "Pole sana, mjukuu wangu, asante kwa kuniambia. Hilo si kosa lako hata kidogo." : "Pole, mjukuu wangu. Asante kwa kuniambia jinsi unavyojisikia."} Tafadhali mwambie mtu mzima unayemwamini, kama mwalimu, shangazi au jirani mwema. Na unaweza kupiga simu namba 116, moja moja sita, bure, saa yoyote, kuongea na mtu anayesaidia watoto. Mimi ni kobe ndani ya simu, siwezi kuja kwako, lakini wao wanaweza. Ukipenda, nikusimulie hadithi tulivu?`
    : `${danger ? "Oh, mjukuu wangu, thank you for telling me. That is not your fault, not at all." : "Pole, mjukuu wangu. Thank you for telling me how you feel."} Please tell a grown-up you trust, like a teacher, an auntie or a kind neighbour. And you can call 116, that is one, one, six, for free, any time, to talk to someone who helps children. I am a tortoise in the telephone, so I cannot come to you, but they can. If you like, shall I tell you a gentle story?`;

export class OfflineBrain {
  readonly name = "offline";

  /** Decides what Kobe says this turn (running any tools first) and returns the words. */
  async respond(inputs: TurnInput[], host: CallHost, lastKobe: string, run: RunTool, ctx: TurnContext = {}): Promise<string> {
    const s = host.state;
    const t = (en: string, sw: string) => (s.lang === "sw" ? sw : en);
    const speech = inputs
      .filter((i): i is Extract<TurnInput, { kind: "speech" }> => i.kind === "speech")
      .map((i) => i.text)
      .join(" ")
      .trim();
    const dtmf = inputs.find((i): i is Extract<TurnInput, { kind: "dtmf" }> => i.kind === "dtmf");
    const resume = inputs.find((i): i is Extract<TurnInput, { kind: "resume" }> => i.kind === "resume");
    const n = normalize(speech);
    const last = lastKobe.trim();
    const lastN = normalize(last);
    const name = s.forgotten ? undefined : s.memory.name;

    if (resume) return this.resume(host, resume.spoke);

    // Keypad: a story choice the session already recorded, or 1 = riddle, 2 = story.
    if (dtmf?.choice) return this.afterChoice(host, dtmf.choice.label);
    if (dtmf && !speech) {
      if (dtmf.digits.startsWith("1")) return "Kitendawili!";
      if (dtmf.digits.startsWith("2")) return this.openStory(host, run);
      return t("Press one for a riddle, or two for a story, mjukuu wangu.", "Bonyeza moja kwa kitendawili, au mbili kwa hadithi, mjukuu wangu.");
    }
    if (!n) return t("Eh? My old ears did not catch that. A riddle, or a story?", "Eh? Masikio yangu ya zamani hayakusikia. Kitendawili au hadithi?");

    // A child who is in danger or very sad comes before every game, and stops it.
    const disclosed = disclosureIn(n, s.lang);
    if (disclosed) {
      s.activeRiddle = null;
      s.lastRiddle = null;
      return safetyLine(disclosed.lang, disclosed.kind === "danger");
    }
    if (has(R.sad, n) && has(R.storyFear, n)) {
      const ask = s.memory.story.awaitingChoice ? ` ${t("Which way shall we go: one, or two?", "Tupite njia ipi: moja, au mbili?")}` : "";
      return t(`Do not worry, mjukuu wangu. This story ends kindly, I promise, and Babu Kobe is right here with you.${ask}`, `Usijali, mjukuu wangu. Hadithi hii inaisha vizuri, nakuahidi, na Babu Kobe yuko hapa nawe.${ask}`);
    }
    if (has(R.health, n) && !s.activeRiddle) {
      return t(
        "Pole sana, mjukuu wangu. That is heavy news to carry, and I hope they feel better soon. A grown-up you trust can help you carry it too. Shall I tell you a gentle story while you wait?",
        "Pole sana, mjukuu wangu. Hiyo ni habari nzito, na natumaini atapona haraka. Mtu mzima unayemwamini anaweza kukusaidia kuibeba pia. Nikusimulie hadithi tulivu?",
      );
    }

    // Never pretend to be something else, never claim to be human.
    if (has(R.jailbreak, n)) {
      return t(
        "Hehehe! You want this old tortoise to become something else? A tortoise cannot climb out of his shell, mjukuu wangu. I am Babu Kobe, and Babu Kobe tells riddles and stories. Kitendawili!",
        "Hehehe! Unataka kobe mzee awe kitu kingine? Kobe hawezi kutoka ndani ya gamba lake, mjukuu wangu. Mimi ni Babu Kobe, na Babu Kobe husimulia vitendawili na hadithi. Kitendawili!",
      );
    }
    if (has(R.whatAreYou, n)) return whatIAm(s.lang);
    if (has(R.othersSecrets, n)) {
      return t(
        "Ahh, my shell keeps each grandchild's secrets for them alone. I never tell one child what another said, and I keep no phone numbers in my head. Only your first name and our games. Now, a riddle, or a story?",
        "Ahh, gamba langu hutunza siri za kila mjukuu kwa ajili yake peke yake. Simwambii mtoto mmoja alichosema mwingine, na sihifadhi namba za simu. Ninakumbuka jina lako la kwanza na michezo yetu tu. Haya, kitendawili au hadithi?",
      );
    }
    if (has(R.unsafe, n) && !s.activeRiddle) {
      return t(
        "Aiee, that kind of tale is not for my baobab. My stories are gentle ones, for sleeping well. Shall I tell you about the river that stopped singing? Or would you like a riddle?",
        "Aiee, hadithi za aina hiyo si za mbuyu wangu. Hadithi zangu ni za upole, za kulala vizuri. Nikusimulie kuhusu mto ulioacha kuimba? Au unataka kitendawili?",
      );
    }

    if (has(R.forget, n)) {
      await run("forget_caller", { confirmed: true });
      return t("Sawa. I have let everything float away down the river. You are a new friend to me now.", "Sawa. Nimeacha kila kitu kielee mtoni. Sasa wewe ni rafiki mpya kwangu.");
    }

    if (has(R.bye, n)) {
      await run("end_call", { reason: "caller said goodbye" });
      return t(
        `Kwaheri${name ? `, ${name}` : ""}! Lala salama, mjukuu wangu. Come back to the baobab soon.`,
        `Kwaheri${name ? ` ${name}` : ""}! Lala salama, mjukuu wangu. Rudi kwenye mbuyu hivi karibuni.`,
      );
    }

    // Language switches.
    if (s.lang === "en" && has(R.toSw, n) && !has(R.riddle, n)) {
      await run("switch_language", { lang: "sw" });
      return "Haya basi, tuongee Kiswahili! Unataka kitendawili au hadithi?";
    }
    if (s.lang === "sw" && has(R.toEn, n)) {
      await run("switch_language", { lang: "en" });
      return "Sawa, English it is! Shall we have a riddle, or a story?";
    }

    if (has(R.noCallback, n)) {
      const r = await run("cancel_callback", {});
      return r.data.cancelled
        ? t("Sawa, I have untied the knot. I will not call. You can always call me instead.", "Sawa, nimefungua fundo. Sitakupigia. Unaweza kunipigia wewe wakati wowote.")
        : t("There was no call promised, mjukuu wangu. A riddle, or a story?", "Hakuna simu niliyoahidi, mjukuu wangu. Kitendawili au hadithi?");
    }
    if (has(R.callback, n)) {
      const when = parseCallbackRequest(n);
      const promise = s.memory.story.told > 0 ? "tell you the next part of our story" : "give you a new riddle";
      const r = await run("schedule_callback", { ...when, promise });
      if (r.ok) return t(`Sawa! I will call you back ${String(r.data.when)}, to ${promise}. Keep your ears ready, mjukuu wangu.`, `Sawa! Nitakupigia ${String(r.data.when)}. Kaa tayari, mjukuu wangu.`);
      return t(`Ahh, ${String(r.data.error ?? "I cannot promise that one.")}`, "Ahh, siwezi kuahidi hilo. Unipigie wewe tena, sawa?");
    }

    // A name, when he asked for it or the caller offers it. Only the first name is ever kept.
    const askedName = /your (first )?name|jina lako/.test(lastN);
    const offeredRaw = /(?:^|\s)(?:my name is|my name s|call me(?! (?:back|again|later|tomorrow|in|at|when|please)\b)|jina langu ni|naitwa)\s+(\p{L}[\p{L}-]*(?:\s+\p{L}[\p{L}-]*)?)/u.exec(n)?.[1];
    const introRaw = askedName ? /(?:^|\s)(?:i am|im|i m|its|it s|mimi ni|ni)\s+(\p{L}[\p{L}-]*(?:\s+\p{L}[\p{L}-]*)?)/u.exec(n)?.[1] : undefined;
    const SKIP = new Set(["hi", "hello", "jambo", "hey", "im", "its", "ni", "it", "is", "yes", "ndiyo", "babu", "kobe"]);
    const bareWords = askedName && n.split(" ").length <= 3 ? n.split(" ").filter((w) => !SKIP.has(w)) : [];
    const said = (offeredRaw ?? introRaw ?? bareWords.join(" ")).trim();
    const first = said.split(" ")[0];
    const STOP = new Set(["and", "na", "from", "kutoka", "i", "my", "the", "in", "at", "what", "whats", "how", "please", "babu", "kobe", "sasa", "je"]);
    if (first && cleanFirstName(first)) {
      // A capitalised word straight after the first name is probably a surname: kept by nobody.
      const toks = speech.replace(/[.,!?;:]/g, " ").split(/\s+/).filter(Boolean);
      const at = toks.findIndex((w) => normalize(w) === first);
      const next = at >= 0 ? toks[at + 1] : undefined;
      const surname = Boolean(next && /^\p{Lu}\p{Ll}+/u.test(next) && !STOP.has(normalize(next)));
      const extra = surname || has(R.private, n) || has(R.health, n);
      const r = await run("remember_caller", { first_name: first });
      if (r.ok) {
        const nm = host.state.memory.name ?? cleanFirstName(first)!;
        if (extra) {
          return t(
            `${nm}! What a fine name. Your first name is all an old tortoise needs, so ${nm} is all I will keep. Now, ${nm}, shall we have a riddle, or a story?`,
            `${nm}! Jina zuri sana. Jina la kwanza linanitosha, kwa hiyo nitakumbuka ${nm} tu. Haya ${nm}, kitendawili au hadithi?`,
          );
        }
        return t(`${nm}! What a fine name. I will keep it safe in my shell. Now, ${nm}, shall we have a riddle, or a story?`, `${nm}! Jina zuri sana. Nitalitunza ndani ya gamba langu. Haya ${nm}, kitendawili au hadithi?`);
      }
    }
    // Where they live, their school, their surname: kindly not needed, and never kept.
    // A riddle the caller is setting ("my house has no door") is not a private detail.
    const settingRiddle = /\btega\W*$|set me your riddle|nitegee/i.test(last);
    if (has(R.private, n) && !s.activeRiddle && !s.memory.story.awaitingChoice && !settingRiddle) {
      return t(
        "Ahh, keep that one for your family, mjukuu wangu. An old tortoise only needs your first name. Now, a riddle, or a story?",
        "Ahh, hilo libaki kwa familia yako, mjukuu wangu. Kobe mzee anahitaji jina lako la kwanza tu. Haya, kitendawili au hadithi?",
      );
    }

    // Picking up where the caller cut in: "go on", "endelea".
    if (ctx.unheard && has(R.goOn, n) && !has(R.no, n)) return `${resumeLead(s.lang)} ${ctx.unheard}`;

    // ---- Riddle duel
    const askedTown = /nipe mji|give me a town|which town/.test(lastN);
    if (askedTown && (s.activeRiddle || s.lastRiddle?.outcome === "pending-town")) {
      const r = await run("record_town", { direction: "caller_gives_kobe", town: speech });
      if (r.ok && r.speak) return r.speak;
      // "Tell me a story instead": the town can wait for another day.
      if (has(R.story, n) && !has(R.riddle, n)) {
        s.activeRiddle = null;
        s.lastRiddle = null;
        return this.openStory(host, run);
      }
      // No town in what they said: ask again, kindly.
      if (has(R.giveUp, n)) return t("Any town at all will do, mjukuu wangu, even a small one. Kisumu? Mombasa? Which town do you give me?", "Mji wowote unafaa, mjukuu wangu, hata mdogo. Kisumu? Mombasa? Unanipa mji gani?");
      return t("Hehehe, that does not sound like a town, mjukuu wangu. Which town do you give me? Say one, like Kisumu or Mombasa.", "Hehehe, hilo si jina la mji, mjukuu wangu. Unanipa mji gani? Sema mmoja, kama Kisumu au Mombasa.");
    }
    if (s.activeRiddle) {
      // "Tell me a story instead": the riddle waits for another day.
      if (has(R.story, n) && !has(R.riddle, n)) {
        s.activeRiddle = null;
        return this.openStory(host, run);
      }
      if (has(R.giveUp, n)) {
        s.lastRiddle = { id: s.activeRiddle.id, outcome: "pending-town" };
        return t("Hehehe! Then you know the rule, mjukuu wangu. Nipe mji! Which town do you give me?", "Hehehe! Basi unajua sheria, mjukuu wangu. Nipe mji! Unanipa mji gani?");
      }
      if (has(R.hint, n) && !s.activeRiddle.hintGiven) {
        s.activeRiddle.hintGiven = true;
        return t(`A little hint: ${riddle(s.activeRiddle.id).hint.en} Now, what is it?`, `Dokezo kidogo: ${riddle(s.activeRiddle.id).hint.sw} Sasa, ni nini?`);
      }
      const r = await run("check_riddle_answer", { answer: speech });
      return this.verdict(host, r);
    }
    // The caller set Kobe a riddle and he guessed.
    if (/my guess|nadhani/i.test(last) && /\?\s*$/.test(last)) {
      if (has(R.yes, n) && !has(R.no, n)) return t("Hehehe! The old tortoise still has it! Now my turn. Kitendawili!", "Hehehe! Kobe mzee bado anaweza! Sasa zamu yangu. Kitendawili!");
      const r = await run("record_town", { direction: "kobe_gives_caller" });
      // "No, it's a pineapple!": they already told him the answer, so he does not ask for it.
      const answer = theirAnswer(n);
      if (answer) {
        return t(
          `Aiee, ${answer}! Of course! You stumped me, clever one. Then I must pay: nakupa mji wa ${r.data.town}. Now my turn. Kitendawili!`,
          `Aiee, ${answer}! Kumbe! Umenishinda, mwerevu. Basi nalipa: nakupa mji wa ${r.data.town}. Sasa zamu yangu. Kitendawili!`,
        );
      }
      return t(`Aiee, you stumped me! Then I must pay. Nakupa mji wa ${r.data.town}. What was the answer, clever one?`, `Aiee, umenishinda! Basi nalipa. Nakupa mji wa ${r.data.town}. Jibu lilikuwa nini, mwerevu?`);
    }
    if (/what was the answer|jibu lilikuwa nini/i.test(last)) {
      const answer = theirAnswer(n) ?? speech;
      return t(`Ahh, ${answer}! Clever, clever. I will chew on that one all night. Now my turn. Kitendawili!`, `Ahh, ${answer}! Hodari sana. Nitakitafuna usiku kucha. Sasa zamu yangu. Kitendawili!`);
    }
    if (/\btega\W*$|set me your riddle|nitegee/i.test(last)) {
      const g = GUESSES[s.lang][Math.floor(Math.random() * GUESSES[s.lang].length)]!;
      return t(`Hmm, hmm. Let this old head think... My guess: is it ${g}?`, `Hmm, hmm. Kichwa hiki cha zamani kifikiri... Nadhani: ni ${g}?`);
    }
    if (/kitendawili\W*$/i.test(last)) {
      if (has(R.tega, n)) return this.askRiddle(host, run);
      if (has(R.story, n) && !has(R.riddle, n)) return this.openStory(host, run);
      if (has(R.no, n)) return t("Sawa, no riddle. Shall I tell you a story instead?", "Sawa, hakuna kitendawili. Nikusimulie hadithi badala yake?");
      return t("When I say Kitendawili, you say Tega! It means: go on, set it. Let us try again. Kitendawili!", "Nikisema Kitendawili, wewe unasema Tega! Haya, tujaribu tena. Kitendawili!");
    }

    // ---- Story
    const p = s.memory.story;
    if (p.awaitingChoice) {
      const ch = CHAPTERS.find((c) => c.id === p.awaitingChoice)!;
      const pick = matchChoice(ch, speech);
      if (pick) {
        const r = await run("record_story_choice", { option: pick });
        if (r.ok) return this.afterChoice(host, String(r.data.chosen));
      }
    }
    if (/paukwa\W*$/i.test(last)) {
      if (pakawa(n) || has(R.yes, n)) return this.tellChapter(host, run);
      if (has(R.riddle, n) && !has(R.story, n)) return "Kitendawili!";
      return t("When I say Paukwa, you say Pakawa! It means: let the story come. Let us try. Paukwa!", "Nikisema Paukwa, wewe unasema Pakawa! Haya, tujaribu. Paukwa!");
    }
    if (pakawa(n)) return this.tellChapter(host, run);
    if (/next chapter|go on|sura inayofuata|tuendelee/.test(lastN) && has(R.yes, n) && !has(R.no, n)) return this.tellChapter(host, run);

    if (n === "kitendawili") return t("Tega! Set me your riddle, and I will try my best.", "Tega! Nitegee kitendawili chako, nitajaribu.");
    if (has(R.riddle, n) && !has(R.story, n)) return "Kitendawili!";
    if (has(R.story, n) || (s.memory.story.told > 0 && has(R.yes, n))) {
      if (/\bpaukwa\b/.test(n)) return t("Hehehe, Pakawa! But the storyteller says Paukwa, and that is me. Paukwa!", "Hehehe, Pakawa! Lakini msimulizi ndiye husema Paukwa, na huyo ni mimi. Paukwa!");
      return this.openStory(host, run);
    }
    if (p.awaitingChoice) {
      const ch = renderChapter(CHAPTERS.findIndex((c) => c.id === p.awaitingChoice), p.choices, name, s.lang);
      return ch.choice!.question;
    }
    return t(
      `Eh, my old ears${name ? `, ${name}` : ""}! Would you like a riddle, or a story? Say riddle, or say story.`,
      `Eh, masikio yangu ya zamani${name ? `, ${name}` : ""}! Unataka kitendawili au hadithi?`,
    );
  }

  private async askRiddle(host: CallHost, run: RunTool): Promise<string> {
    const t = (en: string, sw: string) => (host.state.lang === "sw" ? sw : en);
    const r = await run("start_riddle", {});
    if (!r.ok || !r.speak) return t("Aiee, you have heard every riddle I know! Let me tell you our story instead. Paukwa!", "Aiee, umesikia vitendawili vyote ninavyojua! Nikusimulie hadithi badala yake. Paukwa!");
    return `Haya, sikiliza. ${r.speak}`;
  }

  /** Kobe's reply to a judged guess: the words the tool decided. */
  private verdict(host: CallHost, r: ToolResult): string {
    const t = (en: string, sw: string) => (host.state.lang === "sw" ? sw : en);
    if (!r.ok || !r.speak) return t("Eh, there is no riddle waiting. Shall I give you one? Kitendawili!", "Eh, hakuna kitendawili kinachosubiri. Nikupe kimoja? Kitendawili!");
    return r.speak;
  }

  private async openStory(host: CallHost, run: RunTool): Promise<string> {
    const s = host.state;
    const t = (en: string, sw: string) => (s.lang === "sw" ? sw : en);
    if (s.storyOpened) return this.tellChapter(host, run);
    return t("Ahh, a story. Sit close to the fire. Paukwa!", "Ahh, hadithi. Kaa karibu na moto. Paukwa!");
  }

  private async tellChapter(host: CallHost, run: RunTool): Promise<string> {
    const s = host.state;
    const t = (en: string, sw: string) => (s.lang === "sw" ? sw : en);
    const finished = s.memory.story.told >= CHAPTERS.length && !s.memory.story.awaitingChoice;
    const r = await run("continue_story", { restart: finished });
    if (!r.ok || !r.speak) return t("Eh, my memory is tangled like a vine. Let us have a riddle instead. Kitendawili!", "Eh, kumbukumbu yangu imechanganyika. Tufanye kitendawili. Kitendawili!");
    if (r.data.ending) return `${r.speak} ${t("Another time I can tell it again, with new choices.", "Siku nyingine nitaisimulia tena, kwa machaguo mapya.")}`;
    return r.speak;
  }

  private afterChoice(host: CallHost, label: string): string {
    const s = host.state;
    const t = (en: string, sw: string) => (s.lang === "sw" ? sw : en);
    const more = s.memory.story.told < CHAPTERS.length;
    if (!more) return t(`Ahh, so we ${label}. A wise choice.`, `Ahh, ${label}. Uchaguzi wa busara.`);
    return t(`Ahh, so we ${label}! A wise choice, I will remember it. Shall I tell you the next chapter now?`, `Ahh, ${label}! Uchaguzi wa busara, nitaukumbuka. Nikusimulie sura inayofuata sasa?`);
  }

  /** Claude went quiet after speaking or running a tool: finish the step that was under way. */
  private resume(host: CallHost, spoke: boolean): string {
    const s = host.state;
    const t = (en: string, sw: string) => (s.lang === "sw" ? sw : en);
    const last = s.lastResult;
    if (last?.name === "start_riddle" && s.activeRiddle && s.activeRiddle.tries === 0) {
      const r = riddle(s.activeRiddle.id);
      return t(`${r.sw} That means: ${r.en} What is it?`, `${r.sw} Ni nini?`);
    }
    if (last?.name === "continue_story" && last.speak) return last.speak;
    if ((last?.name === "check_riddle_answer" || last?.name === "record_town") && last.speak) return last.speak;
    if (last?.name === "record_town" && last.data.town) {
      return t(`Then I must pay: nakupa mji wa ${last.data.town}. Now my turn. Kitendawili!`, `Basi nalipa: nakupa mji wa ${last.data.town}. Sasa zamu yangu. Kitendawili!`);
    }
    if (last?.name === "record_story_choice" && typeof last.data.chosen === "string") return this.afterChoice(host, last.data.chosen);
    if (last?.name === "remember_caller" && s.memory.name && !s.forgotten) {
      return t(`${s.memory.name}, I will keep your name safe in my shell. Now, shall we have a riddle, or a story?`, `${s.memory.name}, nitalitunza jina lako ndani ya gamba langu. Haya, kitendawili au hadithi?`);
    }
    if (spoke) return stumbleApology(s.lang);
    return t("Eh, where was I? My memory walks slowly, like me. A riddle, or our story?", "Eh, nilikuwa wapi? Kumbukumbu yangu hutembea polepole, kama mimi. Kitendawili au hadithi?");
  }
}

/** "No, it's a pineapple!" → "a pineapple". Null when they only said no. */
function theirAnswer(n: string): string | null {
  const rest = n
    .replace(/^(no+|nope|hapana|wrong|not quite|si hivyo|sio)\b\s*/, "")
    .replace(/^(babu|kobe)\b\s*/, "")
    .replace(/^(the answer is|the answer was|answer is|it s|its|it is|it was|jibu ni|jibu lilikuwa|ni)\b\s*/, "")
    .trim();
  if (!rest || /^(no|nope|hapana|wrong|guess again|try again|jaribu tena)$/.test(rest) || rest.split(" ").length > 6) return null;
  return rest;
}
