# Babu Kobe (Twilio Voice AI Hackathon, Track 2)

A voice-first NPC: Babu Kobe, an old tortoise you phone for riddle duels (kitendawili) and a branching serial story (hadithi). English or Kiswahili, memory across calls, scheduled callbacks, never breaks character. Spec: `DESIGN.md`. Devpost draft and video plan: `SUBMISSION.md`. Deadline Tue 26 Jan 2027 04:00 EAT; keep it callable until 17 Feb.

This is a separate entry from Chama Line (`../twilio-voice/`, Track 1). The rules require it to be substantially different: never copy code, prompts or page design from there, and never edit that folder.

## Commands

- `npm run build`: typecheck, then esbuild bundles (`dist/server.js`, `public/app.js`).
- `npm test`: offline unit and end-to-end tests over `/sim` (offline brain plus a scripted fake Claude). No keys.
- `npm run smoke`: real Claude, two calls plus eight jailbreak and safety attempts, prints first-word latency, exits non-zero on a failed check. Uses `.env`. Costs cents.
- `npm run live:sw`: real Claude, a Kiswahili-English code-mixed call with first-word latency. Costs cents.
- `npm run package:azure`: build and pack `deploy/babukobe.zip` for Azure App Service. Hosting: `DEPLOY.md`; go-live steps: `GO-LIVE.md`.
- `npm run sim -- <name>`: terminal simulator.
- `npm start` (after build) or `npm run dev`. Default port 8080 (`PORT`). Node 22.9+.

## Layout

- `src/server.ts` entry; `src/app.ts` routes, SSE, `/relay` and `/sim` upgrades.
- `src/relay/session.ts` the per-call turn loop (Claude stream, tools, barge-in, DTMF, fallback).
- `src/agent/llm.ts` Claude client; `src/agent/offline.ts` rule-based Kobe.
- `src/kobe/` persona (static system prompt), tools (zod schemas), memory and greetings.
- `src/game/` riddles, story and time parsing; `src/content/*.json` riddle bank and story.
- `src/store/` storage interface: JSON file (default) or Postgres (`DATABASE_URL`).
- `src/callbacks.ts` scheduler; `src/telephony.ts` Twilio calls and limits; `src/twiml.ts`.
- `public/` page, styles, 404; `web/app.ts` page script (bundled to `public/app.js`, git-ignored).

## Conventions

- Config comes from `LLM_MODEL`, `LLM_EFFORT`, `LLM_FAST`, never `CLAUDE_*` (Claude Code exports `CLAUDE_EFFORT`, and `--env-file` does not override it).
- Claude: `claude-opus-5-5`, adaptive thinking, effort `low`, `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta, `eager_input_streaming` on tools, zod-validate every tool input, handle `refusal` and `max_tokens`.
- Message history is append-only. Never edit or trim past turns; pass thinking blocks back unchanged. Corrections (barge-in, fallbacks) go in a note on the next user turn.
- The system prompt stays static so it caches. Per-call context goes in the first user turn.
- Game state is decided by code, never by the model: answers, towns, choices, callbacks. Riddles, verdicts, towns and chapters are spoken from the tool result (`ToolResult.speak`), not retold by the model.
- Never leave the line silent: fillers after `FILLER_AFTER_MS`, offline brain on stalls, errors and wordless rounds, idle nudge then goodbye.
- Kobe is honest inside the character: a storytelling tortoise whose voice comes from a computer. Never claims to be human, never denies the computer voice.
- Children may call: keep only a first name, a language and one volunteered detail. Never ask for surname, school, address or phone number.
- Original stories only; traditional riddles are fine; no real people or brands.
- Everything must work without Twilio (simulator mode). Twilio switches on when its env vars are set.
- Every page carries the "Built by Rytrix" footer link (`https://rytrix.co.ke`, `target="_blank" rel="noopener"`).
- Check the page at 375px with no horizontal overflow.
- Never commit `.env` or anything that looks like an API key (grep the staged diff for the Anthropic key prefix first). Commit as NguituiRyan with the `Co-Authored-By` line.
