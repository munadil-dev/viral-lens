import { afterAll, describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import { db } from "../db";
import { documentVersions, messages } from "../db/schema";
import { groqBusy, groqJson, groqStream, restoreKey, signup, startTestServer, withGroq } from "../test-server";
import { NOT_FOUND } from "./answer";

const base = await startTestServer();

type Event = { event: string; data: any };

async function ask(cookie: string, conversationId: string, body: unknown) {
  const res = await fetch(`${base}/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.headers.get("content-type")?.startsWith("text/event-stream")) return { res, events: [] as Event[] };

  const events = (await res.text())
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const [event, data] = block.split("\n").map((line) => line.slice(line.indexOf(": ") + 2));

      return { event: event!, data: JSON.parse(data!) };
    });

  return { res, events };
}

async function newConversation(cookie: string) {
  const res = await fetch(`${base}/conversations`, { method: "POST", headers: { cookie } });

  return (await res.json()).conversation.id as string;
}

async function uploadReady(cookie: string, name: string, text: string) {
  const form = new FormData();

  form.append("file", new Blob([text]), name);

  const { document } = await (await fetch(`${base}/documents`, { method: "POST", headers: { cookie }, body: form })).json();

  for (let attempt = 0; attempt < 120; attempt++) {
    const [version] = await db.select().from(documentVersions).where(eq(documentVersions.id, document.versionId));

    if (version!.status === "ready") return document.id as string;

    await Bun.sleep(250);
  }

  throw new Error("ingestion timed out");
}

const savedMessages = (conversationId: string) =>
  db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(messages.createdAt);

const handbook = [
  "# Leave policy",
  "",
  "Employees receive 25 days of paid annual leave each calendar year. Up to five unused days carry over to the next year.",
  "",
  "# Expenses",
  "",
  "Travel expenses must be submitted within 30 days, with receipts attached.",
].join("\n");

describe("chat", async () => {
  const previousKey = process.env.GROQ_API_KEY;

  afterAll(() => {
    restoreKey(previousKey);
  });

  const owner = await signup(base);
  const stranger = await signup(base);

  delete process.env.GROQ_API_KEY;

  const handbookId = await uploadReady(owner, "handbook.md", handbook);
  const conversation = await newConversation(owner);

  test("an answerable question streams, keeps valid citations and is saved", () =>
    withGroq(
      (body) => (body.stream ? groqStream("You get 25 days", " of paid leave [1].", " Bonus fact [9].") : groqJson("unused")),
      async (calls) => {
        const { res, events } = await ask(owner, conversation, { question: "How much vacation do I get?" });

        expect(res.status).toBe(200);
        expect(calls).toHaveLength(1);
        expect(events.filter((e) => e.event === "delta").map((e) => e.data.text)).toEqual([
          "You get 25 days",
          " of paid leave [1].",
          " Bonus fact [9].",
        ]);

        const done = events.at(-1)!;

        expect(done.event).toBe("done");
        expect(done.data.question.content).toBe("How much vacation do I get?");
        expect(done.data.answer.content).toBe("You get 25 days of paid leave [1]. Bonus fact.");
        expect(done.data.answer.citations).toEqual([expect.objectContaining({ n: 1, documentId: handbookId, name: "handbook.md" })]);
        expect(done.data.answer.citations[0].text).toContain("25 days");

        const saved = await savedMessages(conversation);

        expect(saved.map((m) => m.role)).toEqual(["user", "assistant"]);
        expect(saved[1]!.citations).toEqual(done.data.answer.citations);
      },
    ), 60_000);

  test("a follow-up is rewritten into a standalone question before search", () =>
    withGroq(
      (body) => (body.stream ? groqStream("Up to five days carry over [1].") : groqJson("How many unused leave days carry over?")),
      async (calls) => {
        const { events } = await ask(owner, conversation, { question: "And how many carry over?" });

        const [rewrite, answer] = calls.map((call) => JSON.parse(call.body as string));

        expect(rewrite.stream).toBe(false);
        expect(rewrite.model).toBe("openai/gpt-oss-20b");
        expect(rewrite.messages[1].content).toContain("user: How much vacation do I get?");
        expect(rewrite.messages[1].content).toContain("Latest question: And how many carry over?");
        expect(answer.messages[1].content).toEndWith("Question: How many unused leave days carry over?");
        expect(events.at(-1)!.data.question.content).toBe("And how many carry over?");
        expect(events.at(-1)!.data.answer.citations[0].n).toBe(1);
        expect(await savedMessages(conversation)).toHaveLength(4);
      },
    ), 60_000);

  test("an off-topic question refuses without calling Groq", () =>
    withGroq(
      () => groqStream("Paris [1]."),
      async (calls) => {
        const fresh = await newConversation(owner);
        const { events } = await ask(owner, fresh, { question: "Who won the 2018 football World Cup?" });

        expect(calls).toHaveLength(0);
        expect(events.map((e) => e.event)).toEqual(["done"]);
        expect(events[0]!.data.answer).toMatchObject({ content: NOT_FOUND, citations: [] });
        expect(await savedMessages(fresh)).toHaveLength(2);
      },
    ), 60_000);

  test("busy models give a 429 with retry-after and save nothing", () =>
    withGroq(
      () => groqBusy(12),
      async () => {
        const fresh = await newConversation(owner);
        const { res } = await ask(owner, fresh, { question: "How much vacation do I get?" });

        expect(res.status).toBe(429);
        expect(res.headers.get("retry-after")).toBe("12");
        expect((await res.json()).retryAfter).toBe(12);
        expect(await savedMessages(fresh)).toHaveLength(0);
      },
    ), 60_000);

  test("a missing Groq key gives a 503", async () => {
    const fresh = await newConversation(owner);
    const { res } = await ask(owner, fresh, { question: "How much vacation do I get?" });

    expect(res.status).toBe(503);
    expect(await savedMessages(fresh)).toHaveLength(0);
  }, 60_000);

  test("bad input is a 400 and another user's conversation is a 404", async () => {
    expect((await ask(owner, conversation, { question: "  " })).res.status).toBe(400);
    expect((await ask(owner, conversation, { question: "x".repeat(2001) })).res.status).toBe(400);
    expect((await ask(owner, conversation, { question: "Hi?", documentIds: ["not-a-uuid"] })).res.status).toBe(400);
    expect((await ask(stranger, conversation, { question: "How much vacation do I get?" })).res.status).toBe(404);
    expect((await ask(owner, "not-a-uuid", { question: "Hi?" })).res.status).toBe(404);
    expect((await ask("", conversation, { question: "Hi?" })).res.status).toBe(401);
  });

  test("a document deleted while answering loses its citation", async () => {
    const temp = await uploadReady(owner, "parking.md", "# Parking\n\nStaff parking is in garage B, level 3, spaces 40 to 80.");
    const fresh = await newConversation(owner);

    await withGroq(
      async (body) => {
        if (!body.stream) return groqJson("unused");

        await fetch(`${base}/documents/${temp}`, { method: "DELETE", headers: { cookie: owner } });

        return groqStream("Parking is in garage B [1].");
      },
      async () => {
        const { events } = await ask(owner, fresh, { question: "Where is staff parking?", documentIds: [temp] });
        const done = events.at(-1)!;

        expect(done.data.answer.citations).toEqual([{ n: 1, removed: true }]);
        expect((await savedMessages(fresh))[1]!.citations).toEqual([{ n: 1, removed: true }]);
        expect(JSON.stringify(await savedMessages(fresh))).not.toContain("garage B, level 3");
      },
    );
  }, 60_000);

  test("another user's document ids find nothing and reach no model", () =>
    withGroq(
      () => groqStream("You get 25 days [1]."),
      async (calls) => {
        const theirs = await newConversation(stranger);
        const { events } = await ask(stranger, theirs, { question: "How much paid annual leave do employees get?", documentIds: [handbookId] });

        expect(calls).toHaveLength(0);
        expect(events.at(-1)!.data.answer).toMatchObject({ content: NOT_FOUND, citations: [] });
      },
    ), 60_000);

  test("after a v2 upload the answer uses v2 values only", async () => {
    const policy = (days: number) => `# Remote work\n\nStaff may work remotely up to ${days} days per month with manager approval.`;
    const v1 = await uploadReady(owner, "remote.md", policy(4));
    const v2 = await uploadReady(owner, "remote.md", policy(8));

    expect(v2).toBe(v1);

    await withGroq(
      (body) => (body.stream ? groqStream("Up to 8 days per month [1].") : groqJson("unused")),
      async (calls) => {
        const fresh = await newConversation(owner);
        const { events } = await ask(owner, fresh, { question: "How many remote work days per month?", documentIds: [v2] });
        const prompt = JSON.parse(calls[0]!.body as string).messages[1].content as string;

        expect(prompt).toContain("up to 8 days");
        expect(prompt).not.toContain("up to 4 days");
        expect(events.at(-1)!.data.answer.citations[0].text).toContain("up to 8 days");
      },
    );
  }, 60_000);
});
