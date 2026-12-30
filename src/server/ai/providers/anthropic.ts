import Anthropic from "@anthropic-ai/sdk";
import { codeFromStatus, ProviderError, type AiProvider, type ChatRequest, type ProviderConfig, type ProviderEvent } from "./types";

export class AnthropicProvider implements AiProvider {
  private client: Anthropic;
  constructor(cfg: ProviderConfig) {
    this.client = new Anthropic({ apiKey: cfg.apiKey ?? "", baseURL: cfg.baseUrl, timeout: cfg.timeoutMs, maxRetries: cfg.retry.retries });
  }

  async *stream(req: ChatRequest): AsyncGenerator<ProviderEvent> {
    const messages: Anthropic.MessageParam[] = req.turns.map((t) => ({
      role: t.role,
      content: t.images?.length
        ? [...t.images.map((i): Anthropic.ImageBlockParam => ({ type: "image", source: { type: "base64", media_type: i.mime as "image/jpeg", data: i.base64 } })), { type: "text", text: t.text }]
        : t.text,
    }));
    try {
      const stream = this.client.messages.stream({
        model: req.model,
        max_tokens: req.maxTokens,
        system: [
          { type: "text", text: req.system.stable, cache_control: { type: "ephemeral" } },
          ...(req.system.dynamic ? [{ type: "text" as const, text: req.system.dynamic }] : []),
        ],
        messages,
        ...(req.temperature === null ? {} : { temperature: req.temperature }),
      }, { signal: req.signal });
      for await (const e of stream) if (e.type === "content_block_delta" && e.delta.type === "text_delta") yield { type: "text", text: e.delta.text };
      const m = await stream.finalMessage();
      const u = m.usage;
      yield {
        type: "end",
        usage: { inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), outputTokens: u.output_tokens, cost: null, neurons: null },
        stop: m.stop_reason === "end_turn" || m.stop_reason === "stop_sequence" ? "end" : m.stop_reason === "max_tokens" ? "length" : m.stop_reason === "refusal" ? "refusal" : "other",
      };
    } catch (e) { throw this.wrap(e); }
  }

  async listModels(): Promise<string[]> {
    try {
      const out: string[] = [];
      for await (const m of this.client.models.list({ limit: 100 })) out.push(m.id);
      return out;
    } catch (e) { throw this.wrap(e); }
  }

  async embed(): Promise<never> { throw new ProviderError("unsupported", "Anthropic has no embeddings endpoint."); }

  private wrap(e: unknown): unknown {
    if (e instanceof ProviderError || e instanceof Anthropic.APIUserAbortError) return e;
    if (e instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError("timeout", "Request timed out.");
    if (e instanceof Anthropic.APIConnectionError) return new ProviderError("network", "Could not reach the endpoint.");
    if (e instanceof Anthropic.APIError) return new ProviderError(codeFromStatus(e.status ?? 0), e.message.slice(0, 400));
    return new ProviderError("unknown", (e as Error)?.message?.slice(0, 400) ?? "unknown");
  }
}
