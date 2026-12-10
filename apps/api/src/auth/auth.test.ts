import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { app } from "../app";
import { client } from "../db";

let server: Server;
let base: string;
let cookie = "";

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", cookie },
    body: body ? JSON.stringify(body) : undefined,
  });

  const setCookie = res.headers.get("set-cookie") ?? "";

  if (setCookie) {
    cookie = setCookie.split(";")[0]!;
  }

  return { res, setCookie };
}

beforeAll(() => {
  server = app.listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.close();
  await client.end();
});

describe("auth", () => {
  const email = `Test-${crypto.randomUUID()}@Example.com`;
  const password = "correct-horse-battery";

  test("signup sets an httpOnly, SameSite=Lax session cookie", async () => {
    const { res, setCookie } = await call("POST", "/auth/signup", { email, password });

    expect(res.status).toBe(201);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
  });

  test("me returns the user with a lowercased email", async () => {
    const { res } = await call("GET", "/auth/me");

    expect(res.status).toBe(200);
    expect((await res.json()).user.email).toBe(email.toLowerCase());
  });

  test("signup with the same email in another case is rejected", async () => {
    const { res } = await call("POST", "/auth/signup", { email: email.toUpperCase(), password });

    expect(res.status).toBe(409);
  });

  test("logout ends the session", async () => {
    expect((await call("POST", "/auth/logout")).res.status).toBe(204);
    expect((await call("GET", "/auth/me")).res.status).toBe(401);
  });

  test("wrong password and unknown email get the same 401", async () => {
    const wrongPassword = await call("POST", "/auth/login", { email, password: "wrong-password" });
    const unknownEmail = await call("POST", "/auth/login", { email: "nobody@example.com", password });

    expect(wrongPassword.res.status).toBe(401);
    expect(await wrongPassword.res.json()).toEqual(await unknownEmail.res.json());
  });

  test("invalid input is a 400", async () => {
    const { res } = await call("POST", "/auth/login", { email: "not-an-email", password: "x" });

    expect(res.status).toBe(400);
  });

  test("login starts a new session", async () => {
    expect((await call("POST", "/auth/login", { email, password })).res.status).toBe(200);
    expect((await call("GET", "/auth/me")).res.status).toBe(200);
  });

  test("a forged cookie is rejected", async () => {
    cookie = "session=forged-token";

    expect((await call("GET", "/auth/me")).res.status).toBe(401);
  });

  test("malformed json is a 400, not a 500", async () => {
    const res = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });

    expect(res.status).toBe(400);
  });

  test("the 6th failed login for one email is rate limited, even with a new session", async () => {
    const target = `target-${crypto.randomUUID()}@example.com`;

    for (let attempt = 1; attempt <= 5; attempt++) {
      cookie = "";

      expect((await call("POST", "/auth/login", { email: target, password: "wrong-password" })).res.status).toBe(401);
    }

    const blocked = await call("POST", "/auth/login", { email: target.toUpperCase(), password: "wrong-password" });

    expect(blocked.res.status).toBe(429);
  });

  test("responses do not reveal the framework", async () => {
    const res = await fetch(`${base}/health`);

    expect(res.headers.get("x-powered-by")).toBeNull();
  });
});
