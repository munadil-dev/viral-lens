import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { afterAll } from "bun:test";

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
