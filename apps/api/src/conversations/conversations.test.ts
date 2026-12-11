import { describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import { db } from "../db";
import { type Citation, messages } from "../db/schema";
import { signup, startTestServer } from "../test-server";

const base = await startTestServer();

function call(cookie: string, method: string, path = "", body?: unknown) {
  return fetch(`${base}/conversations${path}`, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function create(cookie: string, title?: string) {
  const res = await call(cookie, "POST", "", title === undefined ? undefined : { title });

  return (await res.json()).conversation;
}

async function uploadText(cookie: string, name: string) {
  const form = new FormData();

  form.append("file", new Blob(["Some text."]), name);

  const res = await fetch(`${base}/documents`, { method: "POST", headers: { cookie }, body: form });

  return (await res.json()).document.id as string;
}

function cite(n: number, documentId: string): Citation {
  return { n, documentId, name: "doc.txt", pageStart: 1, pageEnd: 1, heading: null, text: `secret snippet ${n}` };
}

describe("conversations", async () => {
  const owner = await signup(base);
  const stranger = await signup(base);

  test("create, list, get, rename and delete", async () => {
    const first = await create(owner);
    const second = await create(owner, "  Budget questions  ");

    expect(first.title).toBe("New chat");
    expect(second.title).toBe("Budget questions");

    const listed = await (await call(owner, "GET")).json();

    expect(listed.conversations.map((c: { id: string }) => c.id).slice(0, 2)).toEqual([second.id, first.id]);

    await db.insert(messages).values([
      { conversationId: first.id, role: "user", content: "Q", createdAt: new Date(Date.now() - 1000) },
      { conversationId: first.id, role: "assistant", content: "A", citations: [cite(1, crypto.randomUUID())] },
    ]);

    const got = await (await call(owner, "GET", `/${first.id}`)).json();

    expect(got.conversation.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
    expect(got.conversation.messages[1].citations[0].n).toBe(1);

    const renamed = await (await call(owner, "PATCH", `/${first.id}`, { title: "Renamed" })).json();

    expect(renamed.conversation.title).toBe("Renamed");
    expect((await call(owner, "DELETE", `/${first.id}`)).status).toBe(204);
    expect((await call(owner, "GET", `/${first.id}`)).status).toBe(404);
    expect(await db.select().from(messages).where(eq(messages.conversationId, first.id))).toEqual([]);
  });

  test("bad titles are a 400", async () => {
    const conversation = await create(owner);

    expect((await call(owner, "POST", "", { title: "   " })).status).toBe(400);
    expect((await call(owner, "PATCH", `/${conversation.id}`, { title: "x".repeat(201) })).status).toBe(400);
    expect((await call(owner, "PATCH", `/${conversation.id}`, {})).status).toBe(400);
  });

  test("another user's conversation is a 404", async () => {
    const conversation = await create(owner);

    expect((await call(stranger, "GET", `/${conversation.id}`)).status).toBe(404);
    expect((await call(stranger, "PATCH", `/${conversation.id}`, { title: "Mine" })).status).toBe(404);
    expect((await call(stranger, "DELETE", `/${conversation.id}`)).status).toBe(404);
    expect((await call(owner, "GET", "/not-a-uuid")).status).toBe(404);
    expect((await call("", "GET")).status).toBe(401);

    const theirs = await (await call(stranger, "GET")).json();

    expect(theirs.conversations.some((c: { id: string }) => c.id === conversation.id)).toBe(false);
    expect((await call(owner, "GET", `/${conversation.id}`)).status).toBe(200);
  });

  test("deleting a document strips its cited snippets", async () => {
    const conversation = await create(owner);
    const gone = await uploadText(owner, "gone.txt");
    const kept = await uploadText(owner, "kept.txt");

    const [message] = await db
      .insert(messages)
      .values({ conversationId: conversation.id, role: "assistant", content: "A [1][2][3]", citations: [cite(1, gone), cite(2, kept), cite(3, gone)] })
      .returning({ id: messages.id });

    expect((await fetch(`${base}/documents/${gone}`, { method: "DELETE", headers: { cookie: owner } })).status).toBe(204);

    const [saved] = await db.select().from(messages).where(eq(messages.id, message!.id));

    expect(saved!.citations).toEqual([{ n: 1, removed: true }, cite(2, kept), { n: 3, removed: true }]);
    expect(JSON.stringify(saved!.citations)).not.toContain(gone);
  });
});
