const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const TIMEOUT_MS = 30_000;

export const SUMMARY_MODEL = "openai/gpt-oss-20b";

type Message = { role: "system" | "user" | "assistant"; content: string };

export async function complete(model: string, messages: Message[], maxTokens: number) {
  const key = process.env.GROQ_API_KEY;

  if (!key) return undefined;

  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, messages, max_completion_tokens: maxTokens, reasoning_effort: "low", temperature: 0.2 }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) throw new Error(`Groq request failed with status ${res.status}`);

  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };

  return data.choices?.[0]?.message?.content?.trim() || undefined;
}
