const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_SECONDS = 60;

export const SUMMARY_MODEL = "openai/gpt-oss-20b";
export const ANSWER_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];

export type Message = { role: "system" | "user" | "assistant"; content: string };

export class GroqBusyError extends Error {
  constructor(readonly retryAfter: number) {
    super(`Groq is rate limited, retry in ${retryAfter}s`);
  }
}

export async function complete(models: string | string[], messages: Message[], maxTokens: number) {
  const key = process.env.GROQ_API_KEY;

  if (!key) return undefined;

  let retryAfter = Infinity;

  for (const model of [models].flat()) {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model, messages, max_completion_tokens: maxTokens, reasoning_effort: "low", temperature: 0.2 }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (res.status === 429) {
      retryAfter = Math.min(retryAfter, Number(res.headers.get("retry-after")) || DEFAULT_RETRY_SECONDS);

      continue;
    }

    if (!res.ok) throw new Error(`Groq request failed with status ${res.status}`);

    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };

    return data.choices?.[0]?.message?.content?.trim() || undefined;
  }

  throw new GroqBusyError(Math.ceil(retryAfter));
}
