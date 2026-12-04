import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";
import type { ModelConfig } from "./model-config.js";
import { providerFailure, toPiModel } from "./pi-model.js";

export interface TextCompletionRequest {
  config: ModelConfig;
  instructions: string;
  prompt: string;
  signal?: AbortSignal;
  fetch?: typeof globalThis.fetch;
  json?: boolean;
}

export async function streamTextCompletion(
  { config, instructions, prompt, signal, fetch, json }: TextCompletionRequest,
  onDelta: (delta: string) => void,
): Promise<string> {
  signal?.throwIfAborted();
  const timestamp = Date.now();
  const stream = streamSimple(toPiModel(config), normalizeContext({
    messages: [
      { role: "system", content: instructions, timestamp },
      { role: "user", content: prompt, timestamp },
    ],
  }), {
    apiKey: config.apiKey,
    reasoning: config.reasoning,
    signal,
    fetch,
    maxRetries: 0,
    ...(json && { onPayload: (payload: unknown) => ({
      ...(typeof payload === "object" && payload !== null ? payload : {}),
      response_format: { type: "json_object" },
    }) }),
  });

  let output = "";
  let pending = "";
  let thinking = false;

  function emit(text: string) {
    if (!text || thinking) return;
    output += text;
    onDelta(text);
  }

  for await (const event of stream) {
    signal?.throwIfAborted();
    if (event.type !== "text_delta") continue;
    pending += event.delta;
    while (pending) {
      const tag = thinking ? "</think>" : "<think>";
      const lower = pending.toLowerCase();
      const position = lower.indexOf(tag);
      if (position >= 0) {
        emit(pending.slice(0, position));
        pending = pending.slice(position + tag.length);
        thinking = !thinking;
        continue;
      }

      let tail = Math.min(tag.length - 1, pending.length);
      while (tail > 0 && !tag.startsWith(lower.slice(-tail))) tail--;
      emit(pending.slice(0, pending.length - tail));
      pending = pending.slice(pending.length - tail);
      break;
    }
  }

  signal?.throwIfAborted();
  const response = await stream.result();
  if (response.stopReason !== "stop") throw new Error(providerFailure(response));
  if (response.content.some((part) => part.type === "toolCall")) throw new Error("记忆整理模型返回了工具调用");
  emit(pending);
  return output;
}
