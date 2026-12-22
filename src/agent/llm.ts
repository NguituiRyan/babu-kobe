// The Claude side of Kobe's brain: one streaming Messages API request per
// model round. The session owns the conversation and the tool loop.

import Anthropic from "@anthropic-ai/sdk";
import { config, type Effort } from "../config.ts";

export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;
export type ContentBlock = Anthropic.Beta.Messages.BetaContentBlock;
export type ToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock;
export type ToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;
export type ToolDef = Anthropic.Beta.Messages.BetaTool;

export interface LlmRequest {
  system: string;
  tools: ToolDef[];
  messages: MessageParam[];
}

export interface LlmResult {
  content: ContentBlock[];
  stopReason: string | null;
  usage?: { input: number; cacheRead: number; cacheWrite: number; output: number };
  /** Milliseconds from the request to each first event, for latency logs. */
  timing?: StreamTiming;
}

export interface StreamTiming {
  /** message_start arrived: queueing plus reading the prompt. */
  startMs?: number;
  firstThinkingMs?: number;
  firstTextMs?: number;
  firstToolMs?: number;
  /** Characters of (summarized) thinking streamed before the end. */
  thinkingChars: number;
}

export interface LlmStream {
  /** Spoken text, as it arrives. */
  onText(fn: (delta: string) => void): void;
  /**
   * Any sign of life on the stream (message start, thinking, tool input...).
   * Called with the tool's name when a tool call starts.
   */
  onActivity(fn: (toolName?: string) => void): void;
  final(): Promise<LlmResult>;
  abort(): void;
}

export interface Llm {
  readonly name: string;
  stream(req: LlmRequest): LlmStream;
}

export function isAbort(err: unknown): boolean {
  return err instanceof Anthropic.APIUserAbortError || (err instanceof Error && (err.name === "AbortError" || /aborted/i.test(err.message)));
}

/** Server-side refusal fallbacks exist for these model lines. */
const supportsFallbacks = (model: string) => /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);

export class ClaudeLlm implements Llm {
  readonly name: string;
  // Voice can't wait for long retries: one quick retry, then the offline brain answers.
  private client = new Anthropic({ maxRetries: 1, timeout: 45_000 });

  constructor(
    private model = config.llm.model,
    private effort: Effort = config.llm.effort,
    private fast = config.llm.fast,
  ) {
    this.name = `claude:${model}`;
  }

  stream(req: LlmRequest): LlmStream {
    const fallbacks = supportsFallbacks(this.model);
    const t0 = Date.now();
    const timing: StreamTiming = { thinkingChars: 0 };
    const at = () => Date.now() - t0;
    const stream = this.client.beta.messages.stream({
      model: this.model,
      max_tokens: 16000,
      system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
      tools: req.tools,
      messages: req.messages,
      // Opus 5.5 always thinks; adaptive + low effort is the fastest to first word.
      thinking: { type: "adaptive" },
      output_config: { effort: this.effort },
      // Cache the growing conversation as well as the static prompt.
      cache_control: { type: "ephemeral" },
      ...(fallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      ...(this.fast && this.model === "claude-opus-5-5" ? { speed: "fast" as const } : {}),
    });
    stream.on("streamEvent", (e) => {
      if (e.type === "message_start") timing.startMs ??= at();
      else if (e.type === "content_block_start") {
        if (e.content_block.type === "thinking" || e.content_block.type === "redacted_thinking") timing.firstThinkingMs ??= at();
        if (e.content_block.type === "tool_use") timing.firstToolMs ??= at();
      } else if (e.type === "content_block_delta") {
        if (e.delta.type === "thinking_delta") timing.thinkingChars += e.delta.thinking.length;
        if (e.delta.type === "text_delta" && e.delta.text.trim()) timing.firstTextMs ??= at();
      }
    });
    return {
      onText: (fn) => void stream.on("text", fn),
      onActivity: (fn) =>
        void stream.on("streamEvent", (e) => {
          fn(e.type === "content_block_start" && e.content_block.type === "tool_use" ? e.content_block.name : undefined);
        }),
      final: async () => {
        const msg = await stream.finalMessage();
        const u = msg.usage;
        return {
          content: msg.content,
          stopReason: msg.stop_reason,
          usage: { input: u.input_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens },
          timing,
        };
      },
      abort: () => stream.abort(),
    };
  }
}

/**
 * After a mid-output server-side fallback, the API wants the thinking and
 * tool_use blocks that came before the fallback boundary left out when the
 * turn is echoed back; everything else is kept exactly as returned.
 */
export function echoable(content: ContentBlock[]): ContentBlock[] {
  const lastFallback = content.map((b) => b.type as string).lastIndexOf("fallback");
  if (lastFallback < 0) return content;
  const drop = new Set(["thinking", "redacted_thinking", "tool_use"]);
  return content.filter((b, i) => i >= lastFallback || !drop.has(b.type));
}
