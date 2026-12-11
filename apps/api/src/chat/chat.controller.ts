import { and, desc, eq, inArray } from "drizzle-orm";
import type { Request, Response } from "express";
import { z } from "zod";

import { notFound, ownedBy } from "../conversations/conversations.controller";
import { db } from "../db";
import { type Citation, conversations, documents, messages } from "../db/schema";
import { GroqBusyError, GroqUnavailableError } from "../groq";
import { logError } from "../log-error";
import { cite, type Hit, isGrounded, NOT_FOUND, startAnswer } from "./answer";
import { HISTORY_MESSAGES, standaloneQuestion } from "./rewrite";
import { search } from "./search";

const bodySchema = z.object({
  question: z.string().trim().min(1).max(2000),
  documentIds: z.array(z.uuid()).max(100).optional(),
});

const messageFields = {
  id: messages.id,
  role: messages.role,
  content: messages.content,
  citations: messages.citations,
  createdAt: messages.createdAt,
};

async function save(userId: string, conversationId: string, question: string, askedAt: Date, answer: { text: string; citations: Citation[] }) {
  return db.transaction(async (tx) => {
    const cited = [...new Set(answer.citations.flatMap((c) => ("documentId" in c ? [c.documentId] : [])))];

    const alive = cited.length
      ? await tx
          .select({ id: documents.id })
          .from(documents)
          .where(and(inArray(documents.id, cited), eq(documents.userId, userId)))
          .for("share")
      : [];

    const kept = new Set(alive.map((row) => row.id));
    const citations = answer.citations.map((c) => ("documentId" in c && !kept.has(c.documentId) ? { n: c.n, removed: true as const } : c));

    return tx
      .insert(messages)
      .values([
        { conversationId, role: "user", content: question, createdAt: askedAt },
        { conversationId, role: "assistant", content: answer.text, citations, createdAt: new Date() },
      ])
      .returning(messageFields);
  });
}

function startEvents(res: Response) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" });

  return (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function groqError(error: unknown, res: Response) {
  if (error instanceof GroqBusyError) {
    res.set("retry-after", String(error.retryAfter)).status(429).json({ error: `The AI is busy, try again in ${error.retryAfter}s`, retryAfter: error.retryAfter });

    return true;
  }

  if (error instanceof GroqUnavailableError) {
    res.status(503).json({ error: "Answers are not available right now" });

    return true;
  }

  return false;
}

export async function sendMessage(req: Request, res: Response) {
  const askedAt = new Date();
  const where = ownedBy(req);
  const [conversation] = where ? await db.select({ id: conversations.id }).from(conversations).where(where) : [];

  if (!conversation) return notFound(res);

  const body = bodySchema.safeParse(req.body);

  if (!body.success) {
    res.status(400).json({ error: "Ask a question of 1 to 2000 characters" });

    return;
  }

  const { question, documentIds } = body.data;
  const userId = req.userId!;

  const recent = await db
    .select({ role: messages.role, content: messages.content })
    .from(messages)
    .where(eq(messages.conversationId, conversation.id))
    .orderBy(desc(messages.createdAt))
    .limit(HISTORY_MESSAGES);

  const abort = new AbortController();

  res.on("close", () => abort.abort());

  let hits: Hit[] = [];
  let tokens: AsyncIterable<string> | undefined;

  try {
    const query = await standaloneQuestion(question, recent.reverse());

    hits = await search(userId, query, documentIds);
    tokens = isGrounded(hits) ? await startAnswer(query, hits, abort.signal) : undefined;
  } catch (error) {
    if (groqError(error, res)) return;

    throw error;
  }

  const send = startEvents(res);

  try {
    let text = NOT_FOUND;

    if (tokens) {
      text = "";

      for await (const token of tokens) {
        text += token;
        send("delta", { text: token });
      }
    }

    const [asked, answered] = await save(userId, conversation.id, question, askedAt, tokens ? cite(text, hits) : { text, citations: [] });

    send("done", { question: asked, answer: answered });
  } catch (error) {
    if (!abort.signal.aborted) {
      logError(error);
      send("error", { error: "Something went wrong while answering" });
    }
  }

  res.end();
}
