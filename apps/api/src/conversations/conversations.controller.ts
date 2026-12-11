import { and, asc, desc, eq } from "drizzle-orm";
import type { Request, Response } from "express";
import { z } from "zod";

import { db } from "../db";
import { conversations, messages } from "../db/schema";

const titleSchema = z.object({ title: z.string().trim().min(1).max(200) });

const fields = { id: conversations.id, title: conversations.title, createdAt: conversations.createdAt };

export function ownedBy(req: Request) {
  const id = z.uuid().safeParse(req.params.id);

  return id.success ? and(eq(conversations.id, id.data), eq(conversations.userId, req.userId!)) : undefined;
}

export function notFound(res: Response) {
  res.status(404).json({ error: "Not found" });
}

function parseTitle(req: Request, res: Response) {
  const parsed = titleSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: "Title must be 1 to 200 characters" });

    return undefined;
  }

  return parsed.data.title;
}

export async function listConversations(req: Request, res: Response) {
  const rows = await db
    .select(fields)
    .from(conversations)
    .where(eq(conversations.userId, req.userId!))
    .orderBy(desc(conversations.createdAt));

  res.json({ conversations: rows });
}

export async function createConversation(req: Request, res: Response) {
  const title = req.body?.title === undefined ? "New chat" : parseTitle(req, res);

  if (!title) return;

  const [conversation] = await db.insert(conversations).values({ userId: req.userId!, title }).returning(fields);

  res.status(201).json({ conversation });
}

export async function getConversation(req: Request, res: Response) {
  const where = ownedBy(req);
  const [conversation] = where ? await db.select(fields).from(conversations).where(where) : [];

  if (!conversation) return notFound(res);

  const rows = await db
    .select({ id: messages.id, role: messages.role, content: messages.content, citations: messages.citations, createdAt: messages.createdAt })
    .from(messages)
    .where(eq(messages.conversationId, conversation.id))
    .orderBy(asc(messages.createdAt));

  res.json({ conversation: { ...conversation, messages: rows } });
}

export async function renameConversation(req: Request, res: Response) {
  const title = parseTitle(req, res);

  if (!title) return;

  const where = ownedBy(req);
  const [conversation] = where ? await db.update(conversations).set({ title }).where(where).returning(fields) : [];

  if (!conversation) return notFound(res);

  res.json({ conversation });
}

export async function deleteConversation(req: Request, res: Response) {
  const where = ownedBy(req);
  const [deleted] = where ? await db.delete(conversations).where(where).returning({ id: conversations.id }) : [];

  if (!deleted) return notFound(res);

  res.status(204).end();
}
