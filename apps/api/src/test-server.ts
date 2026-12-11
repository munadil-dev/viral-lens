import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { afterAll, spyOn } from "bun:test";

import { app } from "./app";

export async function startTestServer() {
  const server = app.listen(0);

  await once(server, "listening");

  afterAll(() => {
    server.close();
  });

  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

export async function signup(base: string) {
  const res = await fetch(`${base}/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: `test-${crypto.randomUUID()}@example.com`, password: "correct-horse-battery" }),
  });

  return res.headers.get("set-cookie")!.split(";")[0]!;
}

type GroqBody = { model: string; messages: { content: string }[] };

export async function withGroq(reply: (body: GroqBody) => Response, run: (calls: RequestInit[]) => Promise<void>) {
  const realFetch = globalThis.fetch;
  const calls: RequestInit[] = [];
  const previousKey = process.env.GROQ_API_KEY;

  process.env.GROQ_API_KEY = "test-key";

  const spy = spyOn(globalThis, "fetch").mockImplementation((async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).startsWith("https://api.groq.com/")) return realFetch(input, init);

    calls.push(init!);

    return reply(JSON.parse(init!.body as string));
  }) as typeof fetch);

  try {
    await run(calls);
  } finally {
    spy.mockRestore();
    process.env.GROQ_API_KEY = previousKey;
  }
}
