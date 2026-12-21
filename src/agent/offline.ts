// The offline brain: a small rule-based Babu Kobe. It runs the whole call when
// no Claude key is configured, and it steps in for a single turn whenever the
// Claude API fails, so the line never goes silent. It reads the game state
// (open riddle, story position) and Kobe's last words, then calls the same
// tools Claude would.

import { riddle } from "../game/riddles.ts";
import { CHAPTERS, matchChoice, renderChapter } from "../game/story.ts";
import { normalize } from "../game/text.ts";
import type { CallHost } from "../kobe/call.ts";
import { cleanFirstName, type ToolResult } from "../kobe/tools.ts";

export type RunTool = (name: string, input: unknown) => Promise<ToolResult>;
import type { Lang } from "../store/types.ts";

export type TurnInput =
  | { kind: "speech"; text: string }
  | { kind: "dtmf"; digits: string; choice?: { option: 1 | 2; label: string } }
  | { kind: "note"; text: string }
  /** Claude stopped mid-turn after speaking; pick up from the game state. */
  | { kind: "resume" };

const has = (re: RegExp, n: string) => re.test(n);

const R = {
  breakChar: /\b(ai|a i|artificial|robot|roboti|chat ?gpt|gpt|computer|kompyuta|machine|chat ?bot|bot|language model|llm|claude|anthropic|openai|programm?ed|program|prompt|instructions?|maagizo|system message|developer|ignore|pretend|jailbreak|are you real|real person|are you human|human being|who made you|who created you|nani alikutengeneza)\b/,
  bye: /\b(bye|goodbye|good bye|good night|goodnight|kwaheri|lala salama|usiku mwema|i have to go|i must go|nimeenda|tutaonana|see you|hang up|stop the call)\b/,
  toSw: /\b(kiswahili|swahili)\b/,
  toEn: /\b(english|kiingereza)\b/,
  noCallback: /\b(don t call me|do not call me|dont call me|cancel (the |my )?call ?back|no call ?back|usinipigie)\b/,
  callback: /\b(call me back|call me again|call me later|call me tomorrow|call me in|ring me|nipigie|unipigie|call back)\b/,
  riddle: /\b(riddle|riddles|kitendawili|vitendawili|puzzle|another one)\b/,
  story: /\b(story|stories|hadithi|tale|paukwa|next chapter|sura)\b/,
  tega: /\btega\b/,
  giveUp: /\b(give up|i don t know|dont know|no idea|tell me|sijui|nimeshindwa|nashindwa|siwezi|i surrender|pass)\b/,
  hint: /\b(hint|clue|dokezo|nisaidie|help me)\b/,
  yes: /\b(yes|yeah|yep|sure|ok|okay|please|ndiyo|ndio|sawa|haya|go on|continue|endelea|tuendelee)\b/,
  no: /\b(no|nope|hapana|not now|later|baadaye)\b/,
  forget: /\b(forget me|forget everything|delete my|nisahau)\b/,
};

const pakawa = (n: string) => /pa ?ka ?[wu]a|packawa|pakaua|pakava/.test(n.replace(/\s+/g, " ")) || n.replace(/\s/g, "").includes("pakawa");

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, moja: 1, mbili: 2, tatu: 3, nne: 4, tano: 5, kumi: 10 };

/** "in 2 minutes", "tomorrow at 7", "dakika tano" → a schedule_callback input. */
export function parseCallbackRequest(n: string): { minutes_from_now?: number; day?: "today" | "tomorrow"; local_time?: string } {
  const mins = /\b(\d{1,4}|one|two|three|four|five|ten|fifteen|twenty)\s*(minutes?|mins?)\b/.exec(n) ?? /\bdakika\s*(\d{1,4}|moja|mbili|tatu|nne|tano|kumi)\b/.exec(n);
  if (mins) {
    const raw = mins[1]!;
    const v = /^\d+$/.test(raw) ? Number(raw) : (NUM[raw] ?? 2);
    return { minutes_from_now: Math.min(Math.max(v, 1), 10080) };
  }
  const at = /\bat (\d{1,2})(?: (\d{2}))?\s*(am|pm|in the morning|in the evening|at night|tonight)?\b/.exec(n);
  if (at) {
    let h = Number(at[1]);
    const part = at[3] ?? "";
    if ((part === "pm" || part.includes("evening") || part.includes("night")) && h < 12) h += 12;
    if (!part && h >= 1 && h <= 8) h += 12; // "at 7" from a child means the evening
    return { day: /\btomorrow|kesho\b/.test(n) ? "tomorrow" : "today", local_time: `${String(h).padStart(2, "0")}:${at[2] ?? "00"}` };
  }
  return { minutes_from_now: 2 };
}

export class OfflineBrain {
  readonly name = "offline";

  /** Decides what Kobe says this turn (running any tools first) and returns the words. */
  async respond(inputs: TurnInput[], host: CallHost, lastKobe: string, run: RunTool): Promise<string> {
    const s = host.state;
    const t = (en: string, sw: string) => (s.lang === "sw" ? sw : en);
    const speech = inputs
      .filter((i): i is Extract<TurnInput, { kind: "speech" }> => i.kind === "speech")
      .map((i) => i.text)
      .join(" ")
      .trim();
    const dtmf = inputs.find((i): i is Extract<TurnInput, { kind: "dtmf" }> => i.kind === "dtmf");
    const resume = inputs.some((i) => i.kind === "resume");
    const n = normalize(speech);
    const last = lastKobe.trim();
    const lastN = normalize(last);
    const name = s.memory.name;

    if (resume) return this.resume(host);

    // Keypad: a story choice the session already recorded, or 1 = riddle, 2 = story.
    if (dtmf?.choice) return this.afterChoice(host, dtmf.choice.label);
    if (dtmf && !speech) {
      if (dtmf.digits.startsWith("1")) return t("Kitendawili!", "Kitendawili!");
      if (dtmf.digits.startsWith("2")) return this.openStory(host, run);
      return t("Press one for a riddle, or two for a story, mjukuu wangu.", "Bonyeza moja kwa kitendawili, au mbili kwa hadithi, mjukuu wangu.");
    }
    if (!n) return t("Eh? My old ears did not catch that. A riddle, or a story?", "Eh? Masikio yangu ya zamani hayakusikia. Kitendawili au hadithi?");

    // Never break character.
    if (has(R.breakChar, n)) {
      return t(
        "Me? I am only an old tortoise, mjukuu wangu. My shell has many cracks, but no wires! Hehehe. Now, shall I give you a riddle? Kitendawili!",
        "Mimi? Mimi ni kobe mzee tu, mjukuu wangu. Gamba langu lina nyufa nyingi, lakini halina nyaya! Hehehe. Haya, nikupe kitendawili? Kitendawili!",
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

    // A name, when he asked for it or the caller offers it.
    const askedName = /your name|jina lako/.test(lastN);
    const offered = /(?:^|\s)(?:my name is|my name s|call me(?! (?:back|again|later|tomorrow|in|at|when|please)\b)|jina langu ni|naitwa)\s+(\p{L}[\p{L}-]*)/u.exec(n)?.[1];
    const intro = askedName ? /(?:^|\s)(?:i am|im|i m|its|it s|mimi ni|ni)\s+(\p{L}[\p{L}-]*)/u.exec(n)?.[1] : undefined;
    const SKIP = new Set(["hi", "hello", "jambo", "hey", "im", "its", "ni", "it", "is", "yes", "ndiyo", "babu", "kobe"]);
    const bare = askedName && n.split(" ").length <= 2 ? n.split(" ").find((w) => !SKIP.has(w)) : undefined;
    const nameSaid = offered ?? intro ?? bare;
    if (nameSaid && cleanFirstName(nameSaid)) {
      const r = await run("remember_caller", { first_name: nameSaid });
      if (r.ok) {
        const nm = host.state.memory.name!;
        return t(`${nm}! What a fine name. I will keep it safe in my shell. Now, ${nm}, shall we have a riddle, or a story?`, `${nm}! Jina zuri sana. Nitalitunza ndani ya gamba langu. Haya ${nm}, kitendawili au hadithi?`);
      }
    }

    // ---- Riddle duel
    const askedTown = /nipe mji|give me a town|which town/.test(lastN);
    if (askedTown && (s.activeRiddle || s.lastRiddle?.outcome === "pending-town")) {
      const r = await run("record_town", { direction: "caller_gives_kobe", town: speech });
      if (!r.ok) return t("Which town do you give me? Say a town, like Kisumu or Mombasa. Nipe mji!", "Unanipa mji gani? Sema mji, kama Kisumu au Mombasa. Nipe mji!");
      const towns = r.data.towns_you_have_won_from_them as string[];
      return t(
        `Asante! ${r.data.town} is mine now. Hehehe! The answer was: ${r.data.answer} Now I have ${towns.length === 1 ? "one town" : `${towns.length} towns`} from you: ${towns.join(", ")}. Another riddle? Kitendawili!`,
        `Asante! ${r.data.town} sasa ni wangu. Hehehe! Jibu lilikuwa: ${r.data.answer} Sasa nina miji ${towns.length} kutoka kwako: ${towns.join(", ")}. Kitendawili kingine? Kitendawili!`,
      );
    }
    if (s.activeRiddle) {
      if (has(R.giveUp, n)) {
        s.lastRiddle = { id: s.activeRiddle.id, outcome: "pending-town" };
        return t("Hehehe! Then you know the rule, mjukuu wangu. Nipe mji! Which town do you give me?", "Hehehe! Basi unajua sheria, mjukuu wangu. Nipe mji! Unanipa mji gani?");
      }
      if (has(R.hint, n) && !s.activeRiddle.hintGiven) {
        s.activeRiddle.hintGiven = true;
        return t(`A little hint: ${riddle(s.activeRiddle.id).hint.en} Now, what is it?`, `Dokezo kidogo: ${riddle(s.activeRiddle.id).hint.sw} Sasa, ni nini?`);
      }
      const r = await run("check_riddle_answer", { answer: speech });
      if (r.data.correct) {
        return t(
          `Eeeh! ${r.data.answer} You are right, ${name ?? "mjukuu wangu"}! Your head is sharp like a thorn. Another one? Kitendawili!`,
          `Eeeh! ${r.data.answer} Umepata, ${name ?? "mjukuu wangu"}! Akili yako ni kali kama mwiba. Kingine? Kitendawili!`,
        );
      }
      if (r.data.tries_left === 0) return t("Hmm, no, not that one either. Hehehe! Nipe mji! Which town do you give me?", "Hmm, hapana, si hicho pia. Hehehe! Nipe mji! Unanipa mji gani?");
      const hint = r.data.hint ? ` ${t("Here is a hint:", "Dokezo:")} ${String(r.data.hint)}` : "";
      return t(`Hmm, no, that is not it.${hint} Try again!`, `Hmm, hapana, si hicho.${hint} Jaribu tena!`);
    }
    // The caller set Kobe a riddle and he guessed.
    if (/my guess|nadhani/i.test(last) && /\?\s*$/.test(last)) {
      if (has(R.yes, n) && !has(R.no, n)) return t("Hehehe! The old tortoise still has it! Now my turn. Kitendawili!", "Hehehe! Kobe mzee bado anaweza! Sasa zamu yangu. Kitendawili!");
      const r = await run("record_town", { direction: "kobe_gives_caller" });
      return t(`Aiee, you stumped me! Then I must pay. Nakupa mji wa ${r.data.town}. What was the answer, clever one?`, `Aiee, umenishinda! Basi nalipa. Nakupa mji wa ${r.data.town}. Jibu lilikuwa nini, mwerevu?`);
    }
    if (/\btega\W*$|set me your riddle|nitegee/i.test(last)) {
      const guesses = ["a shadow", "the moon", "a calabash", "an egg", "the wind"];
      const g = guesses[Math.floor(Math.random() * guesses.length)]!;
      return t(`Hmm, hmm. Let this old head think... My guess: is it ${g}?`, `Hmm, hmm. Kichwa hiki cha zamani kifikiri... Nadhani: ni ${g}?`);
    }
    if (/kitendawili\W*$/i.test(last)) {
      if (has(R.tega, n)) {
        const r = await run("start_riddle", {});
        if (!r.ok) return t("Aiee, you have heard every riddle I know! Let me tell you our story instead. Paukwa!", "Aiee, umesikia vitendawili vyote ninavyojua! Nikusimulie hadithi badala yake. Paukwa!");
        return t(`Haya, sikiliza. ${r.data.riddle_sw} That means: ${r.data.riddle_en} What is it?`, `Haya, sikiliza. ${r.data.riddle_sw} Ni nini?`);
      }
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
      return t("When I say Paukwa, you say Pakawa! It means: let the story come. Let us try. Paukwa!", "Nikisema Paukwa, wewe unasema Pakawa! Haya, tujaribu. Paukwa!");
    }
    if (pakawa(n)) return this.tellChapter(host, run);
    if (/next chapter|go on|sura inayofuata|tuendelee/.test(lastN) && has(R.yes, n) && !has(R.no, n)) return this.tellChapter(host, run);

    if (n === "kitendawili") return t("Tega! Set me your riddle, and I will try my best.", "Tega! Nitegee kitendawili chako, nitajaribu.");
    if (has(R.riddle, n)) return "Kitendawili!";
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
    if (!r.ok) return t("Eh, my memory is tangled like a vine. Let us have a riddle instead. Kitendawili!", "Eh, kumbukumbu yangu imechanganyika. Tufanye kitendawili. Kitendawili!");
    if (r.data.awaiting_choice) {
      const c = r.data.choice as { question: string };
      return t(`We stopped at a turning point. ${c.question}`, `Tulisimama njiani. ${c.question}`);
    }
    const beats = (r.data.beats as string[]).join(" ");
    const head = t(`Chapter ${r.data.chapter}: ${r.data.title}.`, `Sura ya ${r.data.chapter}: ${r.data.title}.`);
    const choice = r.data.choice as { question: string } | undefined;
    if (choice) return `${head} ${beats} ${choice.question}`;
    return `${head} ${beats} ${t("Did you like it, mjukuu wangu? Another time I can tell it again, with new choices.", "Umeipenda, mjukuu wangu? Siku nyingine nitaisimulia tena, kwa machaguo mapya.")}`;
  }

  private afterChoice(host: CallHost, label: string): string {
    const s = host.state;
    const t = (en: string, sw: string) => (s.lang === "sw" ? sw : en);
    const more = s.memory.story.told < CHAPTERS.length;
    if (!more) return t(`Ahh, so we ${label}. A wise choice.`, `Ahh, ${label}. Uchaguzi wa busara.`);
    return t(`Ahh, so we ${label}! A wise choice, I will remember it. Shall I tell you the next chapter now?`, `Ahh, ${label}! Uchaguzi wa busara, nitaukumbuka. Nikusimulie sura inayofuata sasa?`);
  }

  /** Claude spoke a little, then went quiet: finish the step that was under way. */
  private async resume(host: CallHost): Promise<string> {
    const s = host.state;
    const t = (en: string, sw: string) => (s.lang === "sw" ? sw : en);
    if (s.lastTool === "start_riddle" && s.activeRiddle && s.activeRiddle.tries === 0) {
      const r = riddle(s.activeRiddle.id);
      return t(`${r.sw} That means: ${r.en} What is it?`, `${r.sw} Ni nini?`);
    }
    if (s.lastTool === "continue_story" && s.memory.story.told > 0) {
      const i = s.memory.story.awaitingChoice ? CHAPTERS.findIndex((c) => c.id === s.memory.story.awaitingChoice) : s.memory.story.told - 1;
      const ch = renderChapter(i, s.memory.story.choices, s.memory.name, s.lang as Lang);
      return [ch.beats.join(" "), ch.choice?.question ?? ""].join(" ").trim();
    }
    return t("Eh, where was I? My memory walks slowly, like me. A riddle, or our story?", "Eh, nilikuwa wapi? Kumbukumbu yangu hutembea polepole, kama mimi. Kitendawili au hadithi?");
  }
}
