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
