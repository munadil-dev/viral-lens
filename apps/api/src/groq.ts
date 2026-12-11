const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_SECONDS = 60;

export const SUMMARY_MODEL = "openai/gpt-oss-20b";
export const ANSWER_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];
export const FAST_MODELS = ANSWER_MODELS.slice(1);

export type Message = { role: "system" | "user" | "assistant"; content: string };

export class GroqBusyError extends Error {
  constructor(readonly retryAfter: number) {
    super(`Groq is rate limited, retry in ${retryAfter}s`);
  }
}

export class GroqUnavailableError extends Error {
  constructor() {
    super("GROQ_API_KEY is not set");
  }
}

type Options = { maxTokens: number; stream?: boolean; signal?: AbortSignal };

async function request(models: string | string[], messages: Message[], { maxTokens, stream = false, signal }: Options) {
  const key = process.env.GROQ_API_KEY;

  if (!key) throw new GroqUnavailableError();

  let retryAfter = Infinity;

  for (const model of [models].flat()) {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        stream,
        max_completion_tokens: maxTokens,
        reasoning_effort: "low",
        temperature: 0.2,
      }),
      signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(signal ? [signal] : [])]),
    });

    if (res.status === 429) {
      retryAfter = Math.min(retryAfter, Number(res.headers.get("retry-after")) || DEFAULT_RETRY_SECONDS);

      continue;
    }

    if (!res.ok) throw new Error(`Groq request failed with status ${res.status}`);

    return res;
  }

  throw new GroqBusyError(Math.ceil(retryAfter));
}

export async function complete(models: string | string[], messages: Message[], maxTokens: number) {
  if (!process.env.GROQ_API_KEY) return undefined;

  const res = await request(models, messages, { maxTokens });
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };

  return data.choices?.[0]?.message?.content?.trim() || undefined;
}

async function* deltas(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    buffer += decoder.decode(chunk.value, { stream: true });

    const lines = buffer.split("\n");

    buffer = lines.pop()!;

    for (const line of lines) {
      if (!line.startsWith("data: ") || line === "data: [DONE]") continue;

      const data = JSON.parse(line.slice(6)) as { choices?: { delta?: { content?: string } }[] };
      const text = data.choices?.[0]?.delta?.content;

      if (text) yield text;
    }
  }
}

export async function stream(models: string[], messages: Message[], maxTokens: number, signal?: AbortSignal) {
  const res = await request(models, messages, { maxTokens, stream: true, signal });

  return deltas(res.body!);
}
