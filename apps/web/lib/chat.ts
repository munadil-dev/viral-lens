import { apiError } from "./api";

export type Citation =
  | { n: number; documentId: string; name: string; pageStart: number | null; pageEnd: number | null; heading: string | null; text: string }
  | { n: number; removed: true };

export type Message = { id: string; role: "user" | "assistant"; content: string; citations: Citation[] };

export type Conversation = { id: string; title: string };

export const DEFAULT_TITLE = "New chat";

export async function ask(conversationId: string, question: string, documentIds: string[], onDelta: (text: string) => void) {
  const res = await fetch(`/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question, documentIds: documentIds.length ? documentIds : undefined }),
  }).catch(() => null);

  if (!res?.ok || !res.body) throw new Error(await apiError(res));

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";

  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    buffer += chunk.value;

    const blocks = buffer.split("\n\n");

    buffer = blocks.pop()!;

    for (const block of blocks) {
      const event = block.match(/^event: (.*)$/m)?.[1];
      const data = JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? "null");

      if (event === "delta") onDelta(data.text);
      if (event === "done") return data as { question: Message; answer: Message };
      if (event === "error") throw new Error(data.error);
    }
  }

  throw new Error("The answer was cut off, try again");
}
